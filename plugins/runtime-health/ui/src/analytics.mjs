/**
 * Cross-conversation aggregation: per-thread trajectory summaries -> the view
 * model the page renders. Pure functions only.
 *
 * Every map keyed by a user-controlled string (tool name, model name, agent
 * id, turn reason) is a null-prototype object so `__proto__`, `constructor`
 * and friends behave like ordinary keys.
 */

import { FAILURE_CATEGORY_KEYS, OTHER_FAILURE, repeatArgsKey, UNLABELED_MODEL } from "./trajectory.mjs";

const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);

export function sortNumbers(values) {
  return (Array.isArray(values) ? values : []).filter(isFiniteNumber).slice().sort((a, b) => a - b);
}

/** Nearest-rank quantile: idx = max(0, ceil(q * n) - 1) over ascending values. */
export function quantile(values, q) {
  const sorted = sortNumbers(values);
  if (!sorted.length) return null;
  const idx = Math.max(0, Math.ceil(q * sorted.length) - 1);
  return sorted[Math.min(idx, sorted.length - 1)];
}

export function mean(values) {
  const list = (Array.isArray(values) ? values : []).filter(isFiniteNumber);
  if (!list.length) return null;
  let total = 0;
  for (const value of list) total += value;
  return total / list.length;
}

/** Hour of day (0-23) for an epoch-seconds timestamp in the server timezone. */
export function hourInTimezone(ts, timezone) {
  const seconds = Number(ts);
  if (!Number.isFinite(seconds)) return null;
  try {
    const text = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "UTC",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date(seconds * 1000));
    const hour = Number.parseInt(text, 10);
    if (Number.isFinite(hour) && hour >= 0 && hour <= 23) return hour;
  } catch (err) {
    /* fall through to UTC */
  }
  const hour = new Date(seconds * 1000).getUTCHours();
  return Number.isFinite(hour) ? hour : null;
}

/** ISO day key (YYYY-MM-DD) for an epoch-seconds timestamp in the server timezone. */
export function dayKeyOf(ts, timezone) {
  const seconds = Number(ts);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(seconds * 1000));
    const map = {};
    for (const part of parts) {
      if (part.type !== "literal") map[part.type] = part.value;
    }
    if (map.year && map.month && map.day) return `${map.year}-${map.month}-${map.day}`;
  } catch (err) {
    /* fall through to UTC */
  }
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

/** Display label (MM-DD) for an ISO day key. */
export function dayLabel(key) {
  return typeof key === "string" && key.length >= 10 ? key.slice(5, 10) : "";
}

const BUCKET_LIMITS_MS = [5000, 15000, 60000, 300000];

export function durationBucket(ms) {
  if (!isFiniteNumber(ms)) return null;
  for (let i = 0; i < BUCKET_LIMITS_MS.length; i += 1) {
    if (ms < BUCKET_LIMITS_MS[i]) return i;
  }
  return BUCKET_LIMITS_MS.length;
}

function copyTurn(turn, ctx, timezone) {
  return {
    day: dayKeyOf(turn.lastTs, timezone),
    key: turn.key,
    id: turn.id,
    status: turn.status,
    outcome: turn.outcome,
    reason: turn.reason,
    provider_status: turn.provider_status,
    phase: turn.phase,
    resume_count: turn.resume_count,
    can_resume: turn.can_resume,
    usage_state: turn.usage_state,
    started_at: turn.started_at,
    ended_at: turn.ended_at,
    duration_ms: turn.duration_ms,
    rows: turn.rows,
    firstTs: turn.firstTs,
    lastTs: turn.lastTs,
    synthetic: turn.synthetic,
    tools: turn.tools || [],
    modelSamples: turn.modelSamples || [],
    modelMs: turn.modelMs || 0,
    toolMs: turn.toolMs || 0,
    toolErrors: turn.toolErrors || 0,
    ...ctx,
  };
}

function statOf(samples) {
  const sorted = sortNumbers(samples);
  if (!sorted.length) return { count: 0, p50: null, p90: null, max: null, avg: null };
  return {
    count: sorted.length,
    p50: quantile(sorted, 0.5),
    p90: quantile(sorted, 0.9),
    max: sorted[sorted.length - 1],
    avg: mean(sorted),
  };
}

function sortRecent(list) {
  return list
    .slice()
    .sort((a, b) => b.lastTs - a.lastTs || (a.call_id < b.call_id ? 1 : a.call_id > b.call_id ? -1 : 0));
}

/** Transitions and repeat groups for all turns, optionally restricted to one day. */
function computeChains(turns, timezone, dayFilter) {
  const transitionMap = Object.create(null);
  const afterMap = Object.create(null);
  let repeatTotal = 0;
  const repeatGroups = [];

  for (const turn of turns) {
    const tools = (turn.tools || []).filter(
      (call) => !dayFilter || dayKeyOf(call.lastTs, timezone) === dayFilter,
    );
    const names = tools.map((call) => String(call.name || "tool"));
    for (let i = 0; i + 1 < names.length; i += 1) {
      const a = names[i];
      const b = names[i + 1];
      const key = `${a}\u0000${b}`;
      const row = transitionMap[key] || (transitionMap[key] = { a, b, count: 0 });
      row.count += 1;
      afterMap[a] = (afterMap[a] || 0) + 1;
    }

    const groupMap = Object.create(null);
    for (const call of tools) {
      const args = repeatArgsKey(call.args);
      if (args === null) continue;
      const key = `${String(call.name || "tool")}\u0000${args}`;
      const group = groupMap[key] || (groupMap[key] = { name: String(call.name || "tool"), args, count: 0 });
      group.count += 1;
    }
    for (const key of Object.keys(groupMap)) {
      const group = groupMap[key];
      if (group.count >= 2) {
        repeatTotal += group.count - 1;
        repeatGroups.push(group);
      }
    }
  }

  const toolChains = Object.keys(transitionMap)
    .map((key) => {
      const row = transitionMap[key];
      const after = afterMap[row.a] || 0;
      return { a: row.a, b: row.b, count: row.count, share: after ? row.count / after : null };
    })
    .sort((a, b) => b.count - a.count || (a.a < b.a ? -1 : a.a > b.a ? 1 : 0) || (a.b < b.b ? -1 : a.b > b.b ? 1 : 0))
    .slice(0, 8);

  const repeats = repeatGroups
    .slice()
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, 3)
    .map((group) => ({ name: group.name, args: group.args, count: group.count, repeats: group.count - 1 }));

  return { toolChains, repeats: { total: repeatTotal, groups: repeats } };
}

/** Consecutive-run stats for the given calls, optionally restricted to one day. */
function computeRuns(runs, timezone, dayFilter, totalCalls) {
  let chainRuns = 0;
  let callsInChains = 0;
  let chainMax = 0;
  let total = 0;
  for (const run of runs) {
    const calls = (run.calls || []).filter(
      (call) => !dayFilter || dayKeyOf(call.lastTs, timezone) === dayFilter,
    );
    const length = calls.length;
    if (length > 0) total += 1;
    if (length > chainMax) chainMax = length;
    if (length >= 2) {
      chainRuns += 1;
      callsInChains += length;
    }
  }
  return {
    total,
    chainRuns,
    chainMax,
    callsInChains,
    totalCalls,
    share: totalCalls ? callsInChains / totalCalls : null,
  };
}

/**
 * @param {Array<{thread_id, agent_id, agent_name, title, summary}>} entries
 * @param {{timezone?: string, cutoff?: number, disabledAgents?: Array}} options
 */
export function buildViewModel(entries, options = {}) {
  const timezone = (options && options.timezone) || "UTC";
  const list = Array.isArray(entries) ? entries : [];

  const turns = [];
  const toolCalls = [];
  const modelSamples = [];
  const runs = [];
  let eventCount = 0;

  for (const entry of list) {
    if (!entry || !entry.summary) continue;
    const agentId = String(entry.agent_id || "unknown");
    const ctx = {
      thread_id: String(entry.thread_id || ""),
      agent_id: agentId,
      agent_name: String(entry.agent_name || agentId),
      title: String(entry.title || ""),
    };
    eventCount += Number(entry.summary.eventCount || 0);
    for (const turn of entry.summary.turns || []) turns.push(copyTurn(turn, ctx, timezone));
    for (const call of entry.summary.toolCalls || []) {
      toolCalls.push({ ...call, ...ctx, day: dayKeyOf(call.lastTs, timezone) });
    }
    for (const sample of entry.summary.modelSamples || []) modelSamples.push({ ...sample, ...ctx });
    for (const run of entry.summary.runs || []) runs.push({ ...run, ...ctx });
  }

  // ---- turns -------------------------------------------------------------
  const outcomes = { done: 0, failed: 0, aborted: 0, limit: 0, unfinished: 0 };
  const reasonMap = Object.create(null);
  let retriedTurns = 0;
  let resumableTurns = 0;
  const turnDurations = [];
  const buckets = [0, 0, 0, 0, 0];

  for (const turn of turns) {
    outcomes[turn.outcome] = (outcomes[turn.outcome] || 0) + 1;
    if (turn.reason !== null && turn.reason !== undefined && String(turn.reason) !== "") {
      const reason = String(turn.reason);
      const entry = reasonMap[reason] || (reasonMap[reason] = { count: 0, statuses: Object.create(null) });
      entry.count += 1;
      if (isFiniteNumber(turn.provider_status)) entry.statuses[turn.provider_status] = true;
    }
    if (turn.resume_count > 0) retriedTurns += 1;
    if (turn.can_resume === true) resumableTurns += 1;
    if (isFiniteNumber(turn.duration_ms)) {
      turnDurations.push(turn.duration_ms);
      const bucket = durationBucket(turn.duration_ms);
      if (bucket !== null) buckets[bucket] += 1;
    }
  }

  const turnReasons = Object.keys(reasonMap)
    .map((reason) => ({
      reason,
      count: reasonMap[reason].count,
      providerStatuses: Object.keys(reasonMap[reason].statuses)
        .map(Number)
        .sort((a, b) => a - b),
    }))
    .sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0));

  const finishedTurns = outcomes.done + outcomes.failed + outcomes.aborted + outcomes.limit;
  const turnSuccessRate = finishedTurns ? outcomes.done / finishedTurns : null;
  const turnStats = statOf(turnDurations);
  const slowTurnsEnabled = turnStats.count >= 8;

  const pickSlowest = (list) =>
    list
      .filter((turn) => isFiniteNumber(turn.duration_ms))
      .slice()
      .sort((a, b) => b.duration_ms - a.duration_ms || b.lastTs - a.lastTs)
      .slice(0, 5);

  const isAbnormal = (turn) => {
    if (turn.outcome !== "done") return true;
    if (turn.toolErrors > 0) return true;
    if (slowTurnsEnabled && isFiniteNumber(turn.duration_ms) && turn.duration_ms >= turnStats.p90) return true;
    return false;
  };

  const pickAbnormal = (list) =>
    list
      .filter(isAbnormal)
      .slice()
      .sort((a, b) => b.lastTs - a.lastTs)
      .slice(0, 20);

  const slowestTurns = pickSlowest(turns);
  const abnormalTurns = pickAbnormal(turns);

  // ---- latency composition ----------------------------------------------
  let compositionModel = 0;
  let compositionTool = 0;
  let compositionOther = 0;
  for (const turn of turns) {
    if (!isFiniteNumber(turn.duration_ms)) continue;
    const model = turn.modelMs || 0;
    const tool = turn.toolMs || 0;
    compositionModel += model;
    compositionTool += tool;
    compositionOther += Math.max(0, turn.duration_ms - model - tool);
  }
  const compositionTotal = compositionModel + compositionTool + compositionOther;

  // ---- model latency -----------------------------------------------------
  const modelMap = Object.create(null);
  for (const sample of modelSamples) {
    const model = sample.model ? String(sample.model) : UNLABELED_MODEL;
    const row = modelMap[model] || (modelMap[model] = { model, samples: [] });
    row.samples.push(sample.duration);
  }
  const modelRows = Object.keys(modelMap)
    .map((model) => ({ model, ...statOf(modelMap[model].samples) }))
    .sort((a, b) => b.count - a.count || (a.model < b.model ? -1 : a.model > b.model ? 1 : 0));
  const modelStats = statOf(modelSamples.map((sample) => sample.duration));

  // ---- tools -------------------------------------------------------------
  const toolMap = Object.create(null);
  for (const call of toolCalls) {
    const name = String(call.name || "tool");
    const row = toolMap[name] || (toolMap[name] = { name, calls: 0, errors: 0, pending: 0, samples: [] });
    row.calls += 1;
    if (call.status === "failed") row.errors += 1;
    if (call.status === "incomplete") row.pending += 1;
    if (isFiniteNumber(call.duration)) row.samples.push(call.duration);
  }
  const totalToolCalls = toolCalls.length;
  const totalToolErrors = toolCalls.reduce((sum, call) => sum + (call.status === "failed" ? 1 : 0), 0);
  const toolRows = Object.keys(toolMap)
    .map((name) => {
      const row = toolMap[name];
      return {
        name,
        calls: row.calls,
        errors: row.errors,
        pending: row.pending,
        share: totalToolCalls ? row.calls / totalToolCalls : null,
        ...statOf(row.samples),
      };
    })
    .sort((a, b) => b.calls - a.calls || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const toolStats = statOf(toolCalls.filter((call) => isFiniteNumber(call.duration)).map((call) => call.duration));
  const slowCallsEnabled = toolStats.count >= 8;
  const toolFailureRate = totalToolCalls ? totalToolErrors / totalToolCalls : null;

  const failureMap = Object.create(null);
  for (const call of toolCalls) {
    if (call.status !== "failed") continue;
    const key = call.errorReason ? String(call.errorReason) : OTHER_FAILURE;
    failureMap[key] = (failureMap[key] || 0) + 1;
  }
  const failureCategories = FAILURE_CATEGORY_KEYS.filter((key) => failureMap[key] > 0).map((key) => ({
    key,
    count: failureMap[key],
  }));

  const recentCalls = sortRecent(toolCalls);

  // ---- tool chains, consecutive runs, repeats ---------------------------
  const allChains = computeChains(turns, timezone, null);
  const toolChains = allChains.toolChains;
  const repeats = allChains.repeats;
  const allRuns = computeRuns(runs, timezone, null, totalToolCalls);
  const chainShare = allRuns.share;

  // ---- hour of day -------------------------------------------------------
  const hours = new Array(24).fill(0);
  for (const turn of turns) {
    if (!isFiniteNumber(turn.started_at)) continue;
    const hour = hourInTimezone(turn.started_at, timezone);
    if (hour !== null) hours[hour] += 1;
  }
  let busiestHour = null;
  for (let hour = 0; hour < 24; hour += 1) {
    if (hours[hour] > 0 && (busiestHour === null || hours[hour] > hours[busiestHour])) busiestHour = hour;
  }

  // ---- per expert --------------------------------------------------------
  const expertMap = Object.create(null);
  const expertOf = (agentId, agentName) => {
    const row = expertMap[agentId] || (expertMap[agentId] = {
      agent_id: agentId,
      name: agentName,
      turns: 0,
      successes: 0,
      finished: 0,
      turnSamples: [],
      toolCalls: 0,
      toolErrors: 0,
      toolSamples: [],
      toolNames: Object.create(null),
    });
    return row;
  };

  for (const turn of turns) {
    const row = expertOf(turn.agent_id, turn.agent_name);
    row.turns += 1;
    if (turn.outcome === "done") row.successes += 1;
    if (turn.outcome !== "unfinished") row.finished += 1;
    if (isFiniteNumber(turn.duration_ms)) row.turnSamples.push(turn.duration_ms);
  }
  for (const call of toolCalls) {
    const row = expertOf(call.agent_id, call.agent_name);
    row.toolCalls += 1;
    if (call.status === "failed") row.toolErrors += 1;
    if (isFiniteNumber(call.duration)) row.toolSamples.push(call.duration);
    const name = String(call.name || "tool");
    row.toolNames[name] = (row.toolNames[name] || 0) + 1;
  }

  const expertRows = Object.keys(expertMap)
    .map((agentId) => {
      const row = expertMap[agentId];
      const turnStats2 = statOf(row.turnSamples);
      const toolStats2 = statOf(row.toolSamples);
      const topTools = Object.keys(row.toolNames)
        .map((name) => ({ name, calls: row.toolNames[name] }))
        .sort((a, b) => b.calls - a.calls || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .slice(0, 3);
      return {
        agent_id: row.agent_id,
        name: row.name,
        turns: row.turns,
        successes: row.successes,
        successRate: row.finished ? row.successes / row.finished : null,
        turnP50: turnStats2.p50,
        toolCalls: row.toolCalls,
        toolErrors: row.toolErrors,
        toolFailureRate: row.toolCalls ? row.toolErrors / row.toolCalls : null,
        toolP50: toolStats2.p50,
        topTools,
      };
    })
    .sort((a, b) => b.turns - a.turns || b.toolCalls - a.toolCalls || (a.agent_id < b.agent_id ? -1 : 1));

  const toolsPerTurn = turns.length ? totalToolCalls / turns.length : null;

  // ---- per-day slices ----------------------------------------------------
  const daySet = Object.create(null);
  for (const turn of turns) if (turn.day) daySet[turn.day] = true;
  for (const call of toolCalls) if (call.day) daySet[call.day] = true;
  const days = Object.keys(daySet)
    .sort()
    .reverse()
    .map((key) => ({ key, label: dayLabel(key) }));

  const byDay = Object.create(null);
  for (const { key } of days) {
    const dayTurns = turns.filter((turn) => turn.day === key);
    const dayCalls = toolCalls.filter((call) => call.day === key);
    const dayChains = computeChains(turns, timezone, key);
    byDay[key] = {
      slowestTurns: pickSlowest(dayTurns),
      abnormalTurns: pickAbnormal(dayTurns),
      recentCalls: sortRecent(dayCalls),
      toolChains: dayChains.toolChains,
      repeats: dayChains.repeats,
      runs: computeRuns(runs, timezone, key, dayCalls.length),
    };
  }

  return {
    sample: {
      threads: list.length,
      events: eventCount,
      turns: turns.length,
      toolCalls: totalToolCalls,
      timezone,
      cutoff: options && isFiniteNumber(options.cutoff) ? options.cutoff : null,
      disabledAgents: (options && options.disabledAgents) || [],
    },
    kpi: {
      turnSuccessRate,
      turnP50: turnStats.p50,
      turnP90: turnStats.p90,
      turnMax: turnStats.max,
      modelP50: modelStats.p50,
      modelP90: modelStats.p90,
      modelSamples: modelStats.count,
      toolFailureRate,
      toolErrors: totalToolErrors,
      toolCalls: totalToolCalls,
      toolP90: toolStats.p90,
      toolP50: toolStats.p50,
      toolMax: toolStats.max,
      toolsPerTurn,
      chainShare,
    },
    outcomes,
    turnReasons,
    retriedTurns,
    resumableTurns,
    turnStats,
    buckets,
    slowTurnsEnabled,
    slowestTurns,
    abnormalTurns,
    composition: {
      model_ms: compositionModel,
      tool_ms: compositionTool,
      other_ms: compositionOther,
      total_ms: compositionTotal,
    },
    modelRows,
    toolRows,
    toolStats,
    slowCallsEnabled,
    recentCalls,
    toolChains,
    runs: allRuns,
    failureCategories,
    repeats,
    days,
    byDay,
    hours,
    busiestHour,
    expertRows,
  };
}
