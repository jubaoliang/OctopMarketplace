/**
 * Event-level projection of Octop trajectory rows.
 *
 * A single turn is written as several rows (opening `running`, retries, HITL
 * pauses and the terminal row), so turns are merged by key and the last row
 * wins for status. Tool calls are merged by `call_id`; the numeric
 * `call_id` + `tool` rows the host projects from streamed argument
 * continuation frames are folded into the real call they belong to instead of
 * being counted as separate calls. Tool calls between two assistant rows form
 * a consecutive run inside one turn.
 *
 * Pure functions only: no I/O, no DOM, no module-level mutable state.
 */

export const TERMINAL_STATUSES = ["done", "failed", "aborted", "limit_reached"];
export const MAX_TURN_DURATION_MS = 24 * 60 * 60 * 1000;
export const UNLABELED_MODEL = "unknown";

const TERMINAL = new Set(TERMINAL_STATUSES);

/** Text rules that mark a tool result as a failure. Rules 1-7 are 0.1.0; the
 *  last three are new in 0.2.0 and are matched against the result text only. */
const ERROR_TEXT_RULES = [
  /^\s*(error|exception|failed|failure|fatal)\b/i,
  /^\s*\{?\s*"error"\s*:/i,
  /\b(access denied|permission denied|unauthorized|forbidden|connection refused|not authorized|unknown tool|is not a valid tool)\b/i,
  /\b(?:connection|request|operation|upstream|tool|mcp)\s+timed out\b/i,
  /\btimeout (?:occurred|exceeded)\b/i,
  /\b(?:mcp\s+)?tool\b[^\n]*\bfailed\b/i,
  /\btool call limit exceeded\b/i,
  /^\s*Tool call (?:blocked|rejected)\b/,
  /^\s*Tool `[^`]+` is not allowed\b/,
  /^\s*Error executing tool\b/,
];

/** Failure reason buckets, first match wins (order is part of the contract). */
export const FAILURE_CATEGORIES = [
  { key: "security", re: /security review|blocked|rejected|not allowed for this invocation|permission denied|access denied|unauthorized|forbidden|not authorized/i },
  { key: "timeout", re: /timed out|timeout/i },
  { key: "connection", re: /connection (?:refused|reset|error|aborted)|ECONNREFUSED|ECONNRESET|network error/i },
  { key: "unavailable", re: /is not a valid tool|unknown tool|is not available/i },
  { key: "args", re: /please fix your mistakes|invalid argument|validation/i },
  { key: "limit", re: /tool call limit exceeded|limit exceeded|too many/i },
  { key: "path", re: /no such file or directory|cannot resolve|is a directory|not a directory|file not found|file[^\n]{0,120}not found|ENOENT|EACCES|EPERM/i },
];
export const OTHER_FAILURE = "other";
export const FAILURE_CATEGORY_KEYS = [...FAILURE_CATEGORIES.map((item) => item.key), OTHER_FAILURE];

const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);

/**
 * Tolerate payload type drift: the host may hand back an object, a JSON string
 * or something unusable. Never throws, always returns a plain object.
 */
export function parsePayload(event) {
  const raw = event ? event.payload : null;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return {};
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch (err) {
      return {};
    }
  }
  return {};
}

/** Flatten a tool result (string, content blocks or object) into matchable text. */
export function toolResultText(result) {
  if (typeof result === "string") return result;
  if (Array.isArray(result)) {
    return result
      .map((block) => (block && typeof block.text === "string" ? block.text : ""))
      .join("\n");
  }
  if (result && typeof result === "object") {
    try {
      return JSON.stringify(result);
    } catch (err) {
      return "";
    }
  }
  return "";
}

/**
 * Failure detection. `is_error` is always false on tool rows, so this is a
 * heuristic over the returned content: the 0.1.0 rules plus three new ones.
 */
export function isToolError(event) {
  if (!event) return false;
  if (event.is_error) return true;
  const payload = parsePayload(event);
  const result = payload.result;
  if (result && typeof result === "object" && !Array.isArray(result)) {
    if (result.status === "error" || result.ok === false || result.error) return true;
  }
  const text = toolResultText(result);
  if (!text) return false;
  return ERROR_TEXT_RULES.some((rule) => rule.test(text));
}

/** Bucket a failed tool result; `other` when no rule matches. */
export function classifyToolFailure(text) {
  const value = typeof text === "string" ? text : "";
  for (const category of FAILURE_CATEGORIES) {
    if (category.re.test(value)) return category.key;
  }
  return OTHER_FAILURE;
}

/** args usable for repeat detection: untruncated, parseable JSON. */
export function repeatArgsKey(args) {
  if (typeof args !== "string") return null;
  const trimmed = args.trim();
  if (!trimmed || trimmed.endsWith("…")) return null;
  try {
    JSON.parse(trimmed);
  } catch (err) {
    return null;
  }
  return trimmed;
}

function turnKeyOf(event, payload) {
  const id = payload.id;
  if (id !== undefined && id !== null && String(id) !== "") return String(id);
  if (event.turn_id) return String(event.turn_id);
  return `t${Number(event.seq || 0)}`;
}

function outcomeOf(status) {
  if (status === "done") return "done";
  if (status === "failed") return "failed";
  if (status === "aborted") return "aborted";
  if (status === "limit_reached") return "limit";
  return "unfinished";
}

function createTurn(key, synthetic) {
  return {
    key,
    id: null,
    status: "",
    outcome: "unfinished",
    reason: null,
    provider_status: null,
    phase: null,
    resume_count: 0,
    can_resume: false,
    usage_state: null,
    started_at: null,
    ended_at: null,
    duration_ms: null,
    rows: 0,
    firstTs: 0,
    lastTs: 0,
    synthetic: !!synthetic,
    tools: [],
    byCallId: new Map(),
    byIndex: new Map(),
    modelSamples: [],
    modelMs: 0,
    toolMs: 0,
    toolErrors: 0,
    runs: [],
  };
}

/**
 * Project raw events into turns, merged tool calls, model latency samples and
 * consecutive tool runs. Only events with `ts >= cutoff` are considered.
 *
 * A run is the set of tool calls inside one open turn between two assistant
 * rows. A turn boundary (a terminal turn row or a new turn starting) ends the
 * current run, and events that attach to a turn without an open turn (orphans)
 * belong to no run.
 */
export function summarizeTrajectory(events, cutoff = 0) {
  const limit = Number.isFinite(Number(cutoff)) ? Number(cutoff) : 0;
  const bySeq = Object.create(null);
  for (const event of Array.isArray(events) ? events : []) {
    if (!event || typeof event !== "object") continue;
    const ts = Number(event.ts || 0);
    if (!Number.isFinite(ts) || ts < limit) continue;
    bySeq[Number(event.seq || 0)] = event; // same-seq upserts: the last row wins
  }
  const ordered = Object.keys(bySeq)
    .map(Number)
    .sort((a, b) => a - b)
    .map((seq) => bySeq[seq]);

  const turnsByKey = Object.create(null);
  const turns = [];
  const toolCalls = [];
  const modelSamples = [];
  const runs = [];
  let openKey = null;
  let currentRun = null;

  const register = (turn) => {
    turns.push(turn);
    return turn;
  };
  // `open` is false for orphan events: they attach by turn_id to an existing
  // turn or create a synthetic one, and they never join a run.
  const resolveTurn = (event) => {
    if (openKey && turnsByKey[openKey]) return { turn: turnsByKey[openKey], open: true };
    const tid = event.turn_id ? String(event.turn_id) : "";
    if (tid && turnsByKey[tid]) return { turn: turnsByKey[tid], open: false };
    const key = tid || `t${Number(event.seq || 0)}`;
    return {
      turn: turnsByKey[key] || (turnsByKey[key] = register(createTurn(key, true))),
      open: false,
    };
  };
  const noteTs = (target, ts) => {
    target.lastTs = Math.max(target.lastTs, ts);
    target.firstTs = target.firstTs ? Math.min(target.firstTs, ts) : ts;
  };

  for (const event of ordered) {
    const ts = Number(event.ts || 0);
    const kind = String(event.kind || "");
    const payload = parsePayload(event);

    if (kind === "turn") {
      const key = turnKeyOf(event, payload);
      const turn = turnsByKey[key] || (turnsByKey[key] = register(createTurn(key, false)));
      turn.rows += 1;
      turn.status = String(payload.status || event.summary || "").toLowerCase();
      if (payload.id !== undefined && payload.id !== null && String(payload.id) !== "") {
        turn.id = String(payload.id);
      } else if (event.turn_id) {
        turn.id = String(event.turn_id);
      }
      for (const field of ["reason", "provider_status", "phase", "usage_state"]) {
        const value = payload[field];
        if (value !== undefined && value !== null && value !== "") turn[field] = value;
      }
      if (isFiniteNumber(payload.resume_count)) turn.resume_count = payload.resume_count;
      if (typeof payload.can_resume === "boolean") turn.can_resume = payload.can_resume;
      if (isFiniteNumber(payload.started_at)) turn.started_at = payload.started_at;
      if (isFiniteNumber(payload.ended_at)) turn.ended_at = payload.ended_at;
      noteTs(turn, ts);
      if (TERMINAL.has(turn.status)) {
        openKey = null;
        currentRun = null;
      } else {
        // A new turn starting ends the previous run; progress rows of the
        // same open turn (resume / HITL pause) keep it alive.
        if (key !== openKey) currentRun = null;
        openKey = key;
      }
      continue;
    }

    if (kind === "assistant") {
      const { turn, open } = resolveTurn(event);
      noteTs(turn, ts);
      if (open) {
        currentRun = { turnKey: turn.key, calls: [] };
        runs.push(currentRun);
        turn.runs.push(currentRun);
      }
      const duration = payload.llm_duration_ms;
      if (isFiniteNumber(duration) && duration > 0) {
        const sample = {
          model: payload.model ? String(payload.model) : UNLABELED_MODEL,
          duration,
          turnKey: turn.key,
          ts,
        };
        modelSamples.push(sample);
        turn.modelSamples.push(sample);
        turn.modelMs += duration;
      }
      continue;
    }

    if (kind !== "tool") continue;

    const { turn, open } = resolveTurn(event);
    noteTs(turn, ts);
    const callId = payload.call_id === undefined || payload.call_id === null ? "" : String(payload.call_id);
    const name = String(payload.name || "tool");
    const synthetic = /^\d+$/.test(callId) && name === "tool";
    let call;

    if (synthetic) {
      call = turn.byIndex.get(Number(callId));
      if (!call) continue; // orphan continuation frame: never invent a call
    } else {
      call = turn.byCallId.get(callId);
      if (!call) {
        call = {
          call_id: callId,
          name,
          index: turn.tools.length,
          args: null,
          result: null,
          resultText: "",
          duration: null,
          error: false,
          errorReason: null,
          status: "incomplete",
          firstTs: ts,
          lastTs: ts,
          turnKey: turn.key,
          syntheticRows: 0,
        };
        turn.tools.push(call);
        turn.byCallId.set(callId, call);
        turn.byIndex.set(call.index, call);
        if (open && currentRun && currentRun.turnKey === turn.key) currentRun.calls.push(call);
      }
    }

    if (payload.args !== undefined && payload.args !== null) {
      let text = "";
      if (typeof payload.args === "string") text = payload.args;
      else {
        try {
          text = JSON.stringify(payload.args);
        } catch (err) {
          text = "";
        }
      }
      if (text && (!call.args || text.length > call.args.length)) call.args = text;
    }
    if (Object.prototype.hasOwnProperty.call(payload, "result") && payload.result != null) {
      call.result = payload.result;
      call.resultText = toolResultText(payload.result);
    }
    // Only the real row carries the execution duration; the numeric
    // continuation row measures the gap between streamed argument frames.
    if (!synthetic) {
      const duration = payload.tool_duration_ms;
      if (isFiniteNumber(duration) && duration > 0) call.duration = duration;
    }
    if (isToolError(event)) call.error = true;
    if (synthetic) call.syntheticRows += 1;
    noteTs(call, ts);
  }

  for (const turn of turns) {
    turn.outcome = outcomeOf(turn.status);
    if (isFiniteNumber(turn.started_at) && isFiniteNumber(turn.ended_at)) {
      const ms = (turn.ended_at - turn.started_at) * 1000;
      if (Number.isFinite(ms) && ms >= 0 && ms <= MAX_TURN_DURATION_MS) turn.duration_ms = ms;
    }
    for (const call of turn.tools) {
      call.status = call.error ? "failed" : call.result != null ? "success" : "incomplete";
      if (call.error) call.errorReason = classifyToolFailure(call.resultText);
      if (isFiniteNumber(call.duration)) turn.toolMs += call.duration;
      if (call.error) turn.toolErrors += 1;
      toolCalls.push(call);
    }
  }

  return { turns, toolCalls, modelSamples, runs, eventCount: ordered.length };
}
