import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyToolFailure,
  isToolError,
  parsePayload,
  repeatArgsKey,
  summarizeTrajectory,
  toolResultText,
  UNLABELED_MODEL,
} from "./trajectory.mjs";

const turn = (seq, payload, ts = seq, extra = {}) => ({ seq, kind: "turn", ts, payload, ...extra });
const tool = (seq, payload, ts = seq, extra = {}) => ({ seq, kind: "tool", ts, payload, ...extra });
const assistant = (seq, payload, ts = seq, extra = {}) => ({ seq, kind: "assistant", ts, payload, ...extra });

test("merges the several rows of one turn and takes the last status", () => {
  const summary = summarizeTrajectory([
    turn(1, { id: "t1", status: "running", started_at: 100, resume_count: 0 }, 100),
    turn(2, { id: "t1", status: "running", phase: "resuming", resume_count: 1 }, 120),
    turn(3, { id: "t1", status: "failed", reason: "provider_error", provider_status: 502, ended_at: 130, resume_count: 1 }, 130),
  ]);
  assert.equal(summary.turns.length, 1);
  const [only] = summary.turns;
  assert.equal(only.key, "t1");
  assert.equal(only.rows, 3);
  assert.equal(only.status, "failed");
  assert.equal(only.outcome, "failed");
  assert.equal(only.reason, "provider_error");
  assert.equal(only.provider_status, 502);
  assert.equal(only.resume_count, 1);
  assert.equal(only.duration_ms, 30000);
});

test("a turn without a terminal row stays unfinished and has no duration", () => {
  const summary = summarizeTrajectory([
    turn(1, { id: "t1", status: "running", started_at: 100 }, 100),
    tool(2, { call_id: "c1", name: "ls", result: "ok", tool_duration_ms: 10 }, 105),
  ]);
  assert.equal(summary.turns.length, 1);
  assert.equal(summary.turns[0].outcome, "unfinished");
  assert.equal(summary.turns[0].duration_ms, null);
  assert.equal(summary.toolCalls[0].status, "success");
});

test("turn keys fall back from payload.id to turn_id to t{seq}", () => {
  const byId = summarizeTrajectory([turn(4, { id: "abc", status: "done" })]);
  assert.equal(byId.turns[0].key, "abc");

  const byTurnId = summarizeTrajectory([turn(4, { status: "done" }, 4, { turn_id: "xyz" })]);
  assert.equal(byTurnId.turns[0].key, "xyz");

  const bySeq = summarizeTrajectory([turn(4, { status: "done" })]);
  assert.equal(bySeq.turns[0].key, "t4");
});

test("turn duration rejects missing, negative and over-24h spans", () => {
  const base = { id: "t1", status: "done" };
  const cases = [
    [{ ...base, started_at: 100, ended_at: 100 }, 0],
    [{ ...base, started_at: 100, ended_at: 130 }, 30000],
    [{ ...base, started_at: 100, ended_at: 100 + 86400 }, 86400000],
    [{ ...base, started_at: 100, ended_at: 100 + 86401 }, null],
    [{ ...base, started_at: 130, ended_at: 100 }, null],
    [{ ...base, started_at: 100 }, null],
    [{ ...base, ended_at: 130 }, null],
    [{ ...base, started_at: "100", ended_at: "130" }, null],
    [{ ...base, started_at: Number.NaN, ended_at: 130 }, null],
  ];
  for (const [payload, expected] of cases) {
    const summary = summarizeTrajectory([turn(1, payload)]);
    assert.equal(summary.turns[0].duration_ms, expected, JSON.stringify(payload));
  }
});

test("folds numeric continuation rows into the real call without counting them", () => {
  const summary = summarizeTrajectory([
    turn(1, { id: "t1", status: "running", started_at: 100 }),
    tool(2, { call_id: "call_a", name: "ls", args: '{"path":"/tmp"}' }),
    tool(3, { call_id: "0", name: "tool", args: '{"path":"/tmp"}' }),
    tool(4, { call_id: "call_a", name: "ls", result: "ok", tool_duration_ms: 120 }),
    tool(5, { call_id: "0", name: "tool", tool_duration_ms: 9999 }),
    turn(6, { id: "t1", status: "done", ended_at: 110 }),
  ]);
  assert.equal(summary.toolCalls.length, 1);
  const [call] = summary.toolCalls;
  assert.equal(call.name, "ls");
  assert.equal(call.args, '{"path":"/tmp"}');
  assert.equal(call.duration, 120, "the continuation row must not overwrite the real duration");
  assert.equal(call.status, "success");
  assert.equal(call.syntheticRows, 2);
});

test("keeps parallel tool indexes separate and ignores orphan continuation rows", () => {
  const summary = summarizeTrajectory([
    turn(1, { id: "t1", status: "running" }),
    tool(2, { call_id: "call_a", name: "search_a", args: "{}" }),
    tool(3, { call_id: "call_b", name: "search_b", args: "{}" }),
    tool(4, { call_id: "0", name: "tool", args: '{"q":"a"}' }),
    tool(5, { call_id: "1", name: "tool", args: '{"q":"b"}' }),
    tool(6, { call_id: "call_a", name: "search_a", result: "A", tool_duration_ms: 10 }),
    tool(7, { call_id: "call_b", name: "search_b", result: "B", tool_duration_ms: 20 }),
    tool(8, { call_id: "7", name: "tool", args: "{}" }),
  ]);
  assert.deepEqual(
    summary.toolCalls.map((call) => [call.name, call.args, call.duration]),
    [
      ["search_a", '{"q":"a"}', 10],
      ["search_b", '{"q":"b"}', 20],
    ],
  );
});

test("tool status is error first, then result, then incomplete", () => {
  const failed = summarizeTrajectory([
    turn(1, { id: "t1", status: "running" }),
    tool(2, { call_id: "c1", name: "ls", result: "Error: nope", tool_duration_ms: 5 }),
  ]);
  assert.equal(failed.toolCalls[0].status, "failed");
  assert.equal(failed.toolCalls[0].errorReason, "other");

  const incomplete = summarizeTrajectory([
    turn(1, { id: "t1", status: "running" }),
    tool(2, { call_id: "c1", name: "ls" }),
    turn(3, { id: "t1", status: "aborted" }),
  ]);
  assert.equal(incomplete.toolCalls[0].status, "incomplete");

  const stillRunning = summarizeTrajectory([
    turn(1, { id: "t1", status: "running" }),
    tool(2, { call_id: "c1", name: "ls" }),
  ]);
  assert.equal(stillRunning.toolCalls[0].status, "incomplete");
});

test("keeps the three new failure rules on result text only", () => {
  assert.equal(isToolError({ is_error: false, payload: { result: "Tool call blocked by policy" } }), true);
  assert.equal(isToolError({ is_error: false, payload: { result: "  Tool call rejected: no" } }), true);
  assert.equal(isToolError({ is_error: false, payload: { result: "Tool `shell` is not allowed here" } }), true);
  assert.equal(isToolError({ is_error: false, payload: { result: "Error executing tool ls" } }), true);
  // names and args never trigger the new rules
  assert.equal(isToolError({ is_error: false, payload: { name: "Tool call blocked", args: "Error executing tool" } }), false);
  // the new rules are case sensitive and do not widen the existing ones
  assert.equal(isToolError({ is_error: false, payload: { result: "tool call blocked" } }), false);
  assert.equal(isToolError({ is_error: false, payload: { result: "tool `shell` is not allowed here" } }), false);
  // "Error executing the tool" is caught by the 0.1.0 leading-error rule, not by the new one
  assert.equal(isToolError({ is_error: false, payload: { result: "Error executing the tool" } }), true);
});

test("keeps every 0.1.0 failure rule", () => {
  assert.equal(isToolError({ is_error: false, payload: { result: "Error: nope" } }), true);
  assert.equal(isToolError({ is_error: false, payload: { result: [{ type: "text", text: "Error: nested" }] } }), true);
  assert.equal(isToolError({ is_error: false, payload: { result: "MCP tool `search` failed: connection refused" } }), true);
  assert.equal(isToolError({ is_error: false, payload: { result: "Tool call limit exceeded. Do not repeat this tool call with the same arguments." } }), true);
  assert.equal(isToolError({ is_error: false, payload: { result: "The request timed out" } }), true);
  assert.equal(isToolError({ is_error: false, payload: { result: "The timeout is configured to 30 seconds" } }), false);
  assert.equal(isToolError({ is_error: false, payload: { result: "Access denied: private resource" } }), true);
  assert.equal(isToolError({ is_error: false, payload: { result: { ok: false, error: "denied" } } }), true);
  assert.equal(isToolError({ is_error: true, payload: { result: "ok" } }), true);
  assert.equal(isToolError({ is_error: false, payload: { result: "ok" } }), false);
  assert.equal(isToolError({ is_error: false, payload: {} }), false);
  assert.equal(isToolError(null), false);
});

test("classifies failures with the first matching rule", () => {
  assert.equal(classifyToolFailure("Tool call blocked: permission denied"), "security");
  assert.equal(classifyToolFailure("Access denied"), "security");
  assert.equal(classifyToolFailure("The request timed out"), "timeout");
  assert.equal(classifyToolFailure("connect ECONNREFUSED 127.0.0.1:80"), "connection");
  assert.equal(classifyToolFailure("connection reset by peer"), "connection");
  assert.equal(classifyToolFailure("unknown tool foo"), "unavailable");
  assert.equal(classifyToolFailure("ls is not a valid tool"), "unavailable");
  assert.equal(classifyToolFailure("Please fix your mistakes and try again"), "args");
  assert.equal(classifyToolFailure("Tool call limit exceeded"), "limit");
  assert.equal(classifyToolFailure("ENOENT: no such file or directory, open '/x'"), "path");
  assert.equal(classifyToolFailure("Error: config file /etc/octop not found"), "path");
  assert.equal(classifyToolFailure("Error executing tool ls"), "other");
  assert.equal(classifyToolFailure(""), "other");
  assert.equal(classifyToolFailure(null), "other");
});

test("a consecutive run is the tool calls between two assistant rows", () => {
  const summary = summarizeTrajectory([
    turn(1, { id: "t1", status: "running" }),
    tool(2, { call_id: "c0", name: "before", result: "ok" }),
    assistant(3, { model: "m", llm_duration_ms: 100 }),
    tool(4, { call_id: "c1", name: "ls", result: "ok" }),
    tool(5, { call_id: "c2", name: "read", result: "ok" }),
    assistant(6, { model: "m", llm_duration_ms: 50 }),
    tool(7, { call_id: "c3", name: "ls", result: "ok" }),
    turn(8, { id: "t1", status: "done" }),
  ]);
  assert.equal(summary.runs.length, 2);
  assert.deepEqual(
    summary.runs.map((run) => run.calls.map((call) => call.name)),
    [
      ["ls", "read"],
      ["ls"],
    ],
  );
  assert.equal(summary.modelSamples.length, 2);
  assert.equal(summary.turns[0].modelMs, 150);
});

test("a turn boundary ends the current run so the next turn does not join it", () => {
  const summary = summarizeTrajectory([
    turn(1, { id: "t1", status: "running" }),
    assistant(2, { model: "m", llm_duration_ms: 100 }),
    tool(3, { call_id: "c1", name: "ls", result: "ok" }),
    turn(4, { id: "t1", status: "done" }),
    turn(5, { id: "t2", status: "running" }),
    tool(6, { call_id: "c2", name: "read", result: "ok" }),
    tool(7, { call_id: "c3", name: "grep", result: "ok" }),
    turn(8, { id: "t2", status: "done" }),
  ]);
  assert.equal(summary.runs.length, 1);
  assert.deepEqual(
    summary.runs[0].calls.map((call) => call.name),
    ["ls"],
  );
  assert.equal(summary.toolCalls.length, 3);
});

test("a new turn starting ends the previous run even without a terminal row", () => {
  const summary = summarizeTrajectory([
    turn(1, { id: "t1", status: "running" }),
    assistant(2, { model: "m", llm_duration_ms: 100 }),
    tool(3, { call_id: "c1", name: "ls", result: "ok" }),
    turn(4, { id: "t2", status: "running" }),
    tool(5, { call_id: "c2", name: "read", result: "ok" }),
  ]);
  assert.equal(summary.runs.length, 1);
  assert.deepEqual(
    summary.runs[0].calls.map((call) => call.name),
    ["ls"],
  );
});

test("progress rows of the same open turn keep the run alive", () => {
  const summary = summarizeTrajectory([
    turn(1, { id: "t1", status: "running" }),
    assistant(2, { model: "m", llm_duration_ms: 100 }),
    tool(3, { call_id: "c1", name: "ls", result: "ok" }),
    turn(4, { id: "t1", status: "running", phase: "resuming", resume_count: 1 }),
    tool(5, { call_id: "c2", name: "read", result: "ok" }),
    turn(6, { id: "t1", status: "done" }),
  ]);
  assert.equal(summary.runs.length, 1);
  assert.deepEqual(
    summary.runs[0].calls.map((call) => call.name),
    ["ls", "read"],
  );
});

test("orphan events attach to a turn but belong to no run", () => {
  const summary = summarizeTrajectory([
    turn(1, { id: "t1", status: "done" }, 1),
    assistant(2, { model: "m", llm_duration_ms: 100 }, 2, { turn_id: "t1" }),
    tool(3, { call_id: "c1", name: "ls", result: "ok" }, 3, { turn_id: "t1" }),
    tool(4, { call_id: "c2", name: "read", result: "ok" }, 4, { turn_id: "t1" }),
  ]);
  assert.equal(summary.runs.length, 0);
  assert.equal(summary.toolCalls.length, 2);
});

test("synthetic turns take their time range from assistant and tool events", () => {
  const summary = summarizeTrajectory([
    tool(1, { call_id: "c1", name: "ls", result: "ok" }, 100, { turn_id: "t9" }),
    assistant(2, { model: "m", llm_duration_ms: 20 }, 250, { turn_id: "t9" }),
    tool(3, { call_id: "c2", name: "read", result: "ok" }, 300, { turn_id: "t9" }),
  ]);
  assert.equal(summary.turns.length, 1);
  assert.equal(summary.turns[0].synthetic, true);
  assert.equal(summary.turns[0].firstTs, 100);
  assert.equal(summary.turns[0].lastTs, 300);
});

test("tool events without an open turn fall back to turn_id, then to a synthetic turn", () => {
  const byTurnId = summarizeTrajectory([
    tool(1, { call_id: "c1", name: "ls", result: "ok" }, 1, { turn_id: "t9" }),
    turn(2, { id: "t9", status: "done", started_at: 1, ended_at: 2 }, 2),
  ]);
  assert.equal(byTurnId.turns.length, 1);
  assert.equal(byTurnId.turns[0].key, "t9");
  assert.equal(byTurnId.turns[0].outcome, "done");
  assert.equal(byTurnId.turns[0].tools.length, 1);

  const synthetic = summarizeTrajectory([tool(1, { call_id: "c1", name: "ls", result: "ok" })]);
  assert.equal(synthetic.turns.length, 1);
  assert.equal(synthetic.turns[0].key, "t1");
  assert.equal(synthetic.turns[0].synthetic, true);
  assert.equal(synthetic.turns[0].outcome, "unfinished");
});

test("only positive finite assistant durations become model samples", () => {
  const summary = summarizeTrajectory([
    turn(1, { id: "t1", status: "running" }),
    assistant(2, { model: "m", llm_duration_ms: 0 }),
    assistant(3, { model: "m", llm_duration_ms: -5 }),
    assistant(4, { model: "m", llm_duration_ms: "50" }),
    assistant(5, { model: "m", llm_duration_ms: 40 }),
    assistant(6, { llm_duration_ms: 60 }),
    turn(7, { id: "t1", status: "done" }),
  ]);
  assert.deepEqual(
    summary.modelSamples.map((sample) => [sample.model, sample.duration]),
    [
      ["m", 40],
      [UNLABELED_MODEL, 60],
    ],
  );
});

test("applies the cutoff and keeps the last row of a duplicated seq", () => {
  const summary = summarizeTrajectory(
    [
      turn(1, { id: "old", status: "done" }, 1),
      tool(2, { call_id: "old", name: "ls", result: "ok" }, 2),
      turn(3, { id: "new", status: "running" }, 20),
      tool(4, { call_id: "new", name: "ls", args: "{}" }, 21),
      tool(4, { call_id: "new", name: "ls", result: "ok", tool_duration_ms: 7 }, 22),
      turn(5, { id: "new", status: "done" }, 23),
    ],
    20,
  );
  assert.equal(summary.turns.length, 1);
  assert.equal(summary.turns[0].key, "new");
  assert.equal(summary.toolCalls.length, 1);
  assert.equal(summary.toolCalls[0].duration, 7);
  assert.equal(summary.eventCount, 3, "the duplicated seq is counted once");
});

test("tolerates payload type drift and truncated fields", () => {
  const summary = summarizeTrajectory([
    { seq: 1, kind: "turn", ts: 10, payload: '{"id":"t1","status":"done","started_at":1,"ended_at":2}' },
    { seq: 2, kind: "turn", ts: 11, payload: "not json at all", summary: "failed" },
    { seq: 3, kind: "tool", ts: 12, payload: '{"call_id":"c1","name":"ls","args":"{\\"path\\":\\"/a\\"}…"}' },
    { seq: 4, kind: "tool", ts: 13, payload: null },
    { seq: 5, kind: "assistant", ts: 14, payload: [] },
  ]);
  assert.equal(summary.turns[0].key, "t1");
  assert.equal(summary.turns[0].outcome, "done");
  assert.equal(summary.turns[0].duration_ms, 1000);
  // an unparseable payload has no id and no turn_id, so it becomes its own turn
  // and falls back to the row summary for the status
  assert.equal(summary.turns.length, 5);
  assert.equal(summary.turns[1].key, "t2");
  assert.equal(summary.turns[1].outcome, "failed");
  // the unreadable tool row still counts as a call, exactly like 0.1.0 did
  assert.equal(summary.toolCalls.length, 2);
  assert.equal(summary.toolCalls[0].call_id, "c1");
  assert.equal(summary.toolCalls[0].args, '{"path":"/a"}…');
  assert.equal(summary.toolCalls[1].name, "tool");
  assert.equal(summary.modelSamples.length, 0);
});

test("repeatArgsKey only accepts untruncated parseable JSON", () => {
  assert.equal(repeatArgsKey('{"a":1}'), '{"a":1}');
  assert.equal(repeatArgsKey('  {"a":1}  '), '{"a":1}');
  assert.equal(repeatArgsKey('{"a":1}…'), null);
  assert.equal(repeatArgsKey("not json"), null);
  assert.equal(repeatArgsKey(""), null);
  assert.equal(repeatArgsKey(null), null);
  assert.equal(repeatArgsKey(undefined), null);
  assert.equal(repeatArgsKey({ a: 1 }), null);
});

test("prototype-like tool and model names are ordinary keys", () => {
  const summary = summarizeTrajectory([
    turn(1, { id: "__proto__", status: "running" }),
    tool(2, { call_id: "c1", name: "__proto__", result: "ok", tool_duration_ms: 5 }),
    tool(3, { call_id: "c2", name: "constructor", result: "ok", tool_duration_ms: 6 }),
    tool(4, { call_id: "c3", name: "toString", result: "ok", tool_duration_ms: 7 }),
    assistant(5, { model: "__proto__", llm_duration_ms: 20 }),
    turn(6, { id: "__proto__", status: "done" }),
  ]);
  assert.equal(summary.turns.length, 1);
  assert.deepEqual(summary.toolCalls.map((call) => call.name), ["__proto__", "constructor", "toString"]);
  assert.equal(summary.modelSamples[0].model, "__proto__");
  assert.equal(parsePayload({ payload: { a: 1 } }).a, 1);
  assert.deepEqual(parsePayload({ payload: "[1,2]" }), {});
  assert.equal(toolResultText([{ text: "a" }, { text: "b" }]), "a\nb");
});
