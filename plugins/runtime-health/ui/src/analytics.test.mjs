import assert from "node:assert/strict";
import test from "node:test";
import { summarizeTrajectory } from "./trajectory.mjs";
import {
  buildViewModel,
  dayKeyOf,
  dayLabel,
  durationBucket,
  hourInTimezone,
  mean,
  quantile,
  sortNumbers,
} from "./analytics.mjs";

const turn = (seq, payload, ts = seq) => ({ seq, kind: "turn", ts, payload });
const tool = (seq, payload, ts = seq) => ({ seq, kind: "tool", ts, payload });
const assistant = (seq, payload, ts = seq) => ({ seq, kind: "assistant", ts, payload });

const entry = (thread_id, agent_id, agent_name, events, cutoff = 0) => ({
  thread_id,
  agent_id,
  agent_name,
  title: `title-${thread_id}`,
  summary: summarizeTrajectory(events, cutoff),
});

const THREAD_A = [
  turn(1, { id: "t1", status: "running", started_at: 100 }, 100),
  assistant(2, { model: "gpt", llm_duration_ms: 500 }, 101),
  tool(3, { call_id: "c1", name: "ls", args: '{"path":"/a"}' }, 102),
  tool(4, { call_id: "c2", name: "read_file", args: '{"path":"/missing"}' }, 103),
  tool(5, { call_id: "c1", name: "ls", result: "ok", tool_duration_ms: 100 }, 104),
  tool(6, { call_id: "c2", name: "read_file", result: "Error: ENOENT: no such file or directory, open '/missing'", tool_duration_ms: 300 }, 105),
  turn(7, { id: "t1", status: "done", ended_at: 160 }, 160),
  turn(8, { id: "t2", status: "running", started_at: 200 }, 200),
  assistant(9, { model: "gpt", llm_duration_ms: 1500 }, 201),
  tool(10, { call_id: "c3", name: "ls", args: '{"path":"/a"}' }, 202),
  tool(11, { call_id: "c4", name: "ls", args: '{"path":"/a"}' }, 203),
  tool(12, { call_id: "c3", name: "ls", result: "ok", tool_duration_ms: 200 }, 204),
  tool(13, { call_id: "c4", name: "ls", result: "ok", tool_duration_ms: 200 }, 205),
  turn(14, { id: "t2", status: "failed", reason: "provider_error", provider_status: 502, ended_at: 260, resume_count: 1, can_resume: true }, 260),
];

const THREAD_B = [
  turn(1, { id: "t3", status: "running", started_at: 300 }, 300),
  tool(2, { call_id: "c5", name: "shell", args: '{"cmd":"ls"}…' }, 301),
  tool(3, { call_id: "c5", name: "shell", result: "Error executing tool", tool_duration_ms: 50 }, 302),
];

const fixture = () => [
  entry("th-a", "alpha", "Alpha", THREAD_A),
  entry("th-b", "beta", "Beta", THREAD_B),
];

test("quantile uses the nearest rank and sortNumbers ignores non-numbers", () => {
  assert.equal(quantile([], 0.5), null);
  assert.equal(quantile([5], 0.5), 5);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2);
  assert.equal(quantile([1, 2, 3, 4], 0.9), 4);
  assert.equal(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9), 9);
  assert.equal(quantile([10, 3, 7], 0.5), 7);
  assert.deepEqual(sortNumbers([3, Number.NaN, 1, "2", 2]), [1, 2, 3]);
  assert.equal(mean([1, 2, 3]), 2);
  assert.equal(mean([]), null);
});

test("duration buckets and hour conversion", () => {
  assert.equal(durationBucket(0), 0);
  assert.equal(durationBucket(4999.9), 0);
  assert.equal(durationBucket(5000), 1);
  assert.equal(durationBucket(15000), 2);
  assert.equal(durationBucket(60000), 3);
  assert.equal(durationBucket(300000), 4);
  assert.equal(durationBucket(null), null);
  assert.equal(hourInTimezone(0, "UTC"), 0);
  assert.equal(hourInTimezone(0, "Asia/Shanghai"), 8);
  assert.equal(hourInTimezone(0, "America/New_York"), 19);
});

test("aggregates the fixture into the documented numbers", () => {
  const view = buildViewModel(fixture(), { timezone: "UTC", cutoff: 0 });

  assert.equal(view.sample.threads, 2);
  assert.equal(view.sample.events, 17);
  assert.equal(view.sample.turns, 3);
  assert.equal(view.sample.toolCalls, 5);

  assert.deepEqual(view.outcomes, { done: 1, failed: 1, aborted: 0, limit: 0, unfinished: 1 });
  assert.equal(view.kpi.turnSuccessRate, 0.5);
  assert.equal(view.kpi.turnP50, 60000);
  assert.equal(view.kpi.turnP90, 60000);
  assert.equal(view.kpi.turnMax, 60000);

  assert.equal(view.kpi.modelSamples, 2);
  assert.equal(view.kpi.modelP50, 500);
  assert.equal(view.kpi.modelP90, 1500);

  assert.equal(view.kpi.toolErrors, 2);
  assert.equal(view.kpi.toolCalls, 5);
  assert.equal(view.kpi.toolFailureRate, 0.4);
  assert.equal(view.kpi.toolP50, 200);
  assert.equal(view.kpi.toolP90, 300);
  assert.equal(view.kpi.toolMax, 300);
  assert.equal(view.toolStats.avg, 170);

  assert.equal(view.kpi.toolsPerTurn, 5 / 3);
  assert.equal(view.kpi.chainShare, 0.8);

  assert.deepEqual(view.turnReasons, [{ reason: "provider_error", count: 1, providerStatuses: [502] }]);
  assert.equal(view.retriedTurns, 1);
  assert.equal(view.resumableTurns, 1);
  assert.deepEqual(view.buckets, [0, 0, 0, 2, 0]);
  assert.equal(view.slowTurnsEnabled, false);
  assert.deepEqual(view.slowestTurns.map((item) => item.key), ["t2", "t1"]);
  assert.deepEqual(view.abnormalTurns.map((item) => item.key), ["t3", "t2", "t1"]);

  assert.deepEqual(view.composition, {
    model_ms: 2000,
    tool_ms: 800,
    other_ms: 117200,
    total_ms: 120000,
  });

  assert.equal(view.modelRows.length, 1);
  assert.deepEqual(
    {
      model: view.modelRows[0].model,
      count: view.modelRows[0].count,
      p50: view.modelRows[0].p50,
      p90: view.modelRows[0].p90,
      avg: view.modelRows[0].avg,
      max: view.modelRows[0].max,
    },
    { model: "gpt", count: 2, p50: 500, p90: 1500, avg: 1000, max: 1500 },
  );

  assert.deepEqual(
    view.toolRows.map((row) => ({
      name: row.name,
      calls: row.calls,
      errors: row.errors,
      pending: row.pending,
      p50: row.p50,
      p90: row.p90,
      max: row.max,
      share: row.share,
    })),
    [
      { name: "ls", calls: 3, errors: 0, pending: 0, p50: 200, p90: 200, max: 200, share: 0.6 },
      { name: "read_file", calls: 1, errors: 1, pending: 0, p50: 300, p90: 300, max: 300, share: 0.2 },
      { name: "shell", calls: 1, errors: 1, pending: 0, p50: 50, p90: 50, max: 50, share: 0.2 },
    ],
  );
  assert.equal(view.toolRows[0].avg, 500 / 3);
  assert.equal(view.slowCallsEnabled, false);

  assert.deepEqual(
    view.toolChains.map((row) => [row.a, row.b, row.count, row.share]),
    [
      ["ls", "ls", 1, 0.5],
      ["ls", "read_file", 1, 0.5],
    ],
  );

  assert.equal(view.runs.total, 2);
  assert.equal(view.runs.chainRuns, 2);
  assert.equal(view.runs.chainMax, 2);
  assert.equal(view.runs.callsInChains, 4);
  assert.equal(view.runs.share, 0.8);

  assert.equal(view.repeats.total, 1);
  assert.deepEqual(
    view.repeats.groups.map((group) => [group.name, group.count, group.repeats]),
    [["ls", 2, 1]],
  );

  assert.equal(view.hours[0], 3);
  assert.equal(view.busiestHour, 0);
  assert.equal(view.hours.reduce((sum, value) => sum + value, 0), 3);

  assert.deepEqual(
    view.recentCalls.map((call) => call.call_id),
    ["c5", "c4", "c3", "c2", "c1"],
  );
  assert.equal(view.recentCalls.find((call) => call.call_id === "c2").errorReason, "path");
  assert.equal(view.recentCalls.find((call) => call.call_id === "c5").errorReason, "other");

  assert.deepEqual(view.failureCategories, [
    { key: "path", count: 1 },
    { key: "other", count: 1 },
  ]);

  assert.deepEqual(
    view.expertRows.map((row) => ({
      id: row.agent_id,
      turns: row.turns,
      successRate: row.successRate,
      turnP50: row.turnP50,
      toolCalls: row.toolCalls,
      toolErrors: row.toolErrors,
      toolFailureRate: row.toolFailureRate,
      toolP50: row.toolP50,
      top: row.topTools.map((item) => [item.name, item.calls]),
    })),
    [
      {
        id: "alpha",
        turns: 2,
        successRate: 0.5,
        turnP50: 60000,
        toolCalls: 4,
        toolErrors: 1,
        toolFailureRate: 0.25,
        toolP50: 200,
        top: [
          ["ls", 3],
          ["read_file", 1],
        ],
      },
      {
        id: "beta",
        turns: 1,
        successRate: null,
        turnP50: null,
        toolCalls: 1,
        toolErrors: 1,
        toolFailureRate: 1,
        toolP50: 50,
        top: [["shell", 1]],
      },
    ],
  );
});

test("empty input yields nulls instead of NaN", () => {
  const view = buildViewModel([], { timezone: "UTC" });
  assert.equal(view.sample.turns, 0);
  assert.equal(view.kpi.turnSuccessRate, null);
  assert.equal(view.kpi.turnP50, null);
  assert.equal(view.kpi.modelP50, null);
  assert.equal(view.kpi.modelSamples, 0);
  assert.equal(view.kpi.toolFailureRate, null);
  assert.equal(view.kpi.toolCalls, 0);
  assert.equal(view.kpi.toolP90, null);
  assert.equal(view.kpi.toolsPerTurn, null);
  assert.equal(view.kpi.chainShare, null);
  assert.equal(view.modelRows.length, 0);
  assert.equal(view.toolRows.length, 0);
  assert.equal(view.toolChains.length, 0);
  assert.equal(view.repeats.total, 0);
  assert.equal(view.busiestHour, null);
  assert.equal(view.runs.chainRuns, 0);
  assert.equal(view.runs.chainMax, 0);
  assert.equal(view.failureCategories.length, 0);
  assert.equal(view.composition.total_ms, 0);
  assert.equal(view.expertRows.length, 0);
  assert.equal(view.abnormalTurns.length, 0);
});

test("the slow tag only turns on with at least 8 timed turns", () => {
  const makeTurns = (count) => {
    const events = [];
    for (let i = 1; i <= count; i += 1) {
      events.push(turn(i * 2 - 1, { id: `t${i}`, status: "running", started_at: i * 10 }, i * 10));
      events.push(turn(i * 2, { id: `t${i}`, status: "done", ended_at: i * 10 + i }, i * 10 + i));
    }
    return events;
  };

  const seven = buildViewModel([entry("th", "a", "A", makeTurns(7))], { timezone: "UTC" });
  assert.equal(seven.slowTurnsEnabled, false);
  assert.equal(seven.abnormalTurns.length, 0);

  const eight = buildViewModel([entry("th", "a", "A", makeTurns(8))], { timezone: "UTC" });
  assert.equal(eight.slowTurnsEnabled, true);
  assert.equal(eight.turnStats.p90, 8000);
  assert.deepEqual(eight.abnormalTurns.map((item) => item.key), ["t8"]);
});

test("the slow tool filter only turns on with at least 8 timed calls", () => {
  const makeCalls = (count) => {
    const events = [turn(1, { id: "t1", status: "running", started_at: 1 }, 1)];
    for (let i = 1; i <= count; i += 1) {
      events.push(tool(i + 1, { call_id: `c${i}`, name: "ls", result: "ok", tool_duration_ms: i * 10 }, i + 1));
    }
    events.push(turn(count + 2, { id: "t1", status: "done", ended_at: 2 }, count + 2));
    return events;
  };

  const seven = buildViewModel([entry("th", "a", "A", makeCalls(7))], { timezone: "UTC" });
  assert.equal(seven.slowCallsEnabled, false);
  assert.equal(seven.kpi.toolP90, 70);

  const eight = buildViewModel([entry("th", "a", "A", makeCalls(8))], { timezone: "UTC" });
  assert.equal(eight.slowCallsEnabled, true);
  assert.equal(eight.kpi.toolP90, 80);
  const slow = eight.recentCalls.filter((call) => call.duration >= eight.toolStats.p90);
  assert.deepEqual(slow.map((call) => call.call_id), ["c8"]);
});

test("prototype-like tool, model, reason and agent names stay ordinary keys", () => {
  const events = [
    turn(1, { id: "__proto__", status: "running", started_at: 1 }, 1),
    assistant(2, { model: "__proto__", llm_duration_ms: 20 }, 2),
    tool(3, { call_id: "c1", name: "__proto__", args: '{"a":1}' }, 3),
    tool(4, { call_id: "c2", name: "constructor", args: '{"a":1}' }, 4),
    tool(5, { call_id: "c3", name: "toString", result: "Error: nope", tool_duration_ms: 10 }, 5),
    tool(6, { call_id: "c4", name: "__proto__", args: '{"a":1}', result: "ok", tool_duration_ms: 30 }, 6),
    turn(7, { id: "__proto__", status: "failed", reason: "constructor", ended_at: 4 }, 7),
  ];
  const view = buildViewModel([entry("th", "__proto__", "Proto", events)], { timezone: "UTC" });

  assert.deepEqual(view.toolRows.map((row) => row.name).sort(), ["__proto__", "constructor", "toString"]);
  const protoRow = view.toolRows.find((row) => row.name === "__proto__");
  assert.equal(protoRow.calls, 2);
  assert.equal(protoRow.p50, 30);
  assert.equal(protoRow.share, 0.5);

  assert.equal(view.modelRows.length, 1);
  assert.equal(view.modelRows[0].model, "__proto__");
  assert.equal(view.modelRows[0].p50, 20);

  assert.deepEqual(view.turnReasons, [{ reason: "constructor", count: 1, providerStatuses: [] }]);
  assert.equal(view.expertRows.length, 1);
  assert.equal(view.expertRows[0].agent_id, "__proto__");
  assert.equal(view.expertRows[0].turns, 1);

  const chainKeys = view.toolChains.map((row) => `${row.a}→${row.b}`);
  assert.deepEqual(chainKeys, ["__proto__→constructor", "constructor→toString", "toString→__proto__"]);
  assert.equal(view.repeats.total, 1);
  assert.equal(view.repeats.groups[0].name, "__proto__");
  assert.equal({}.polluted, undefined);
});

test("truncated arguments never count as a repeat", () => {
  const events = [
    turn(1, { id: "t1", status: "running", started_at: 1 }, 1),
    tool(2, { call_id: "c1", name: "write", args: '{"text":"aaaa…' }, 2),
    tool(3, { call_id: "c2", name: "write", args: '{"text":"aaaa…' }, 3),
    tool(4, { call_id: "c3", name: "write", args: "not-json" }, 4),
    tool(5, { call_id: "c4", name: "write", args: "not-json" }, 5),
    turn(6, { id: "t1", status: "done", ended_at: 2 }, 6),
  ];
  const view = buildViewModel([entry("th", "a", "A", events)], { timezone: "UTC" });
  assert.equal(view.repeats.total, 0);
  assert.equal(view.repeats.groups.length, 0);
});

test("unfinished turns are excluded from the success-rate denominator", () => {
  const events = [
    turn(1, { id: "a", status: "done", started_at: 1, ended_at: 2 }, 1),
    turn(2, { id: "b", status: "running", started_at: 3 }, 3),
    turn(3, { id: "c", status: "limit_reached", reason: "recursion_limit", started_at: 4, ended_at: 5 }, 5),
  ];
  const view = buildViewModel([entry("th", "a", "A", events)], { timezone: "UTC" });
  assert.deepEqual(view.outcomes, { done: 1, failed: 0, aborted: 0, limit: 1, unfinished: 1 });
  assert.equal(view.kpi.turnSuccessRate, 0.5);
  assert.equal(view.turnReasons[0].reason, "recursion_limit");
});

test("consecutive runs never cross a turn boundary", () => {
  const events = [
    turn(1, { id: "t1", status: "running", started_at: 1 }, 1),
    assistant(2, { model: "m", llm_duration_ms: 100 }, 2),
    tool(3, { call_id: "c1", name: "ls", result: "ok", tool_duration_ms: 10 }, 3),
    turn(4, { id: "t1", status: "done", ended_at: 2 }, 4),
    turn(5, { id: "t2", status: "running", started_at: 3 }, 5),
    tool(6, { call_id: "c2", name: "read", result: "ok", tool_duration_ms: 10 }, 6),
    tool(7, { call_id: "c3", name: "grep", result: "ok", tool_duration_ms: 10 }, 7),
    turn(8, { id: "t2", status: "done", ended_at: 4 }, 8),
  ];
  const view = buildViewModel([entry("th", "a", "A", events)], { timezone: "UTC" });
  assert.equal(view.runs.total, 1);
  assert.equal(view.runs.chainRuns, 0);
  assert.equal(view.runs.chainMax, 1);
  assert.equal(view.runs.callsInChains, 0);
  assert.equal(view.kpi.chainShare, 0);
  assert.equal(view.kpi.toolCalls, 3);
});

test("failure categories are ordered and only list categories with failures", () => {
  const events = [
    turn(1, { id: "t1", status: "running", started_at: 1 }, 1),
    tool(2, { call_id: "c1", name: "ls", result: "Error: ENOENT: no such file or directory", tool_duration_ms: 5 }, 2),
    tool(3, { call_id: "c2", name: "ls", result: "Tool call blocked by policy", tool_duration_ms: 5 }, 3),
    tool(4, { call_id: "c3", name: "ls", result: "Error: something else", tool_duration_ms: 5 }, 4),
    tool(5, { call_id: "c4", name: "ls", result: "ok", tool_duration_ms: 5 }, 5),
    turn(6, { id: "t1", status: "done", ended_at: 2 }, 6),
  ];
  const view = buildViewModel([entry("th", "a", "A", events)], { timezone: "UTC" });
  assert.deepEqual(view.failureCategories, [
    { key: "security", count: 1 },
    { key: "path", count: 1 },
    { key: "other", count: 1 },
  ]);
  assert.equal(view.kpi.toolErrors, 3);
  assert.equal(view.kpi.toolFailureRate, 0.75);
});

test("provider statuses are collected per failure reason", () => {
  const events = [
    turn(1, { id: "a", status: "failed", reason: "provider_error", provider_status: 502, started_at: 1, ended_at: 2 }, 1),
    turn(2, { id: "b", status: "failed", reason: "provider_error", provider_status: 503, started_at: 1, ended_at: 2 }, 2),
    turn(3, { id: "c", status: "failed", reason: "provider_error", provider_status: 502, started_at: 1, ended_at: 2 }, 3),
    turn(4, { id: "d", status: "aborted", reason: "user_cancelled", started_at: 1, ended_at: 2 }, 4),
  ];
  const view = buildViewModel([entry("th", "a", "A", events)], { timezone: "UTC" });
  assert.deepEqual(view.turnReasons, [
    { reason: "provider_error", count: 3, providerStatuses: [502, 503] },
    { reason: "user_cancelled", count: 1, providerStatuses: [] },
  ]);
});

const at = (iso) => Date.parse(iso) / 1000;

test("day keys follow the server timezone and render as MM-DD", () => {
  assert.equal(dayKeyOf(at("2026-12-22T10:00:00Z"), "UTC"), "2026-12-22");
  assert.equal(dayKeyOf(at("2026-12-23T23:30:00Z"), "Asia/Shanghai"), "2026-12-24");
  assert.equal(dayKeyOf(at("2026-12-23T01:00:00Z"), "America/New_York"), "2026-12-22");
  assert.equal(dayKeyOf(0, "UTC"), null);
  assert.equal(dayKeyOf("nope", "UTC"), null);
  assert.equal(dayLabel("2026-12-22"), "12-22");
  assert.equal(dayLabel(null), "");
});

test("per-day views filter slowest turns, abnormal turns, recent calls, chains and repeats", () => {
  const events = [
    // 2026-12-22: t1 (done, 60s, tool failure), t2 (done, 30s, repeated ls)
    turn(1, { id: "t1", status: "running", started_at: at("2026-12-22T10:00:00Z") }, at("2026-12-22T10:00:00Z")),
    assistant(2, { model: "m", llm_duration_ms: 100 }, at("2026-12-22T10:00:01Z")),
    tool(3, { call_id: "c1", name: "ls", args: '{"a":1}' }, at("2026-12-22T10:00:02Z")),
    tool(4, { call_id: "c2", name: "read", args: '{"b":2}' }, at("2026-12-22T10:00:03Z")),
    tool(5, { call_id: "c1", name: "ls", result: "ok", tool_duration_ms: 10 }, at("2026-12-22T10:00:04Z")),
    tool(6, { call_id: "c2", name: "read", result: "Error: nope", tool_duration_ms: 20 }, at("2026-12-22T10:00:05Z")),
    turn(7, { id: "t1", status: "done", ended_at: at("2026-12-22T10:01:00Z") }, at("2026-12-22T10:01:00Z")),
    turn(8, { id: "t2", status: "running", started_at: at("2026-12-22T11:00:00Z") }, at("2026-12-22T11:00:00Z")),
    assistant(9, { model: "m", llm_duration_ms: 50 }, at("2026-12-22T11:00:01Z")),
    tool(10, { call_id: "c3", name: "ls", args: '{"a":1}' }, at("2026-12-22T11:00:02Z")),
    tool(11, { call_id: "c4", name: "ls", args: '{"a":1}' }, at("2026-12-22T11:00:03Z")),
    tool(12, { call_id: "c3", name: "ls", result: "ok", tool_duration_ms: 30 }, at("2026-12-22T11:00:04Z")),
    tool(13, { call_id: "c4", name: "ls", result: "ok", tool_duration_ms: 40 }, at("2026-12-22T11:00:05Z")),
    turn(14, { id: "t2", status: "done", ended_at: at("2026-12-22T11:00:30Z") }, at("2026-12-22T11:00:30Z")),
    // 2026-12-23: t3 (failed, 10s, repeated grep), t4 (done, 5s, no tools)
    turn(15, { id: "t3", status: "running", started_at: at("2026-12-23T09:00:00Z") }, at("2026-12-23T09:00:00Z")),
    assistant(16, { model: "m", llm_duration_ms: 80 }, at("2026-12-23T09:00:01Z")),
    tool(17, { call_id: "c5", name: "grep", args: '{"q":"x"}' }, at("2026-12-23T09:00:02Z")),
    tool(18, { call_id: "c6", name: "grep", args: '{"q":"x"}' }, at("2026-12-23T09:00:03Z")),
    tool(19, { call_id: "c5", name: "grep", result: "ok", tool_duration_ms: 15 }, at("2026-12-23T09:00:04Z")),
    tool(20, { call_id: "c6", name: "grep", result: "ok", tool_duration_ms: 25 }, at("2026-12-23T09:00:05Z")),
    turn(21, { id: "t3", status: "failed", reason: "execution_error", ended_at: at("2026-12-23T09:00:10Z") }, at("2026-12-23T09:00:10Z")),
    turn(22, { id: "t4", status: "running", started_at: at("2026-12-23T10:00:00Z") }, at("2026-12-23T10:00:00Z")),
    turn(23, { id: "t4", status: "done", ended_at: at("2026-12-23T10:00:05Z") }, at("2026-12-23T10:00:05Z")),
    // 2026-12-24: t5 (done, 2s, no tools) -> empty abnormal / recent / chains
    turn(24, { id: "t5", status: "running", started_at: at("2026-12-24T08:00:00Z") }, at("2026-12-24T08:00:00Z")),
    turn(25, { id: "t5", status: "done", ended_at: at("2026-12-24T08:00:02Z") }, at("2026-12-24T08:00:02Z")),
  ];
  const view = buildViewModel([entry("th", "a", "A", events)], { timezone: "UTC" });

  assert.deepEqual(view.days, [
    { key: "2026-12-24", label: "12-24" },
    { key: "2026-12-23", label: "12-23" },
    { key: "2026-12-22", label: "12-22" },
  ]);

  const day1 = view.byDay["2026-12-22"];
  const day2 = view.byDay["2026-12-23"];
  const day3 = view.byDay["2026-12-24"];

  // slowest turns per day (top 5 of that day)
  assert.deepEqual(day1.slowestTurns.map((t) => t.key), ["t1", "t2"]);
  assert.deepEqual(day1.slowestTurns.map((t) => t.duration_ms), [60000, 30000]);
  assert.deepEqual(day2.slowestTurns.map((t) => t.key), ["t3", "t4"]);
  assert.deepEqual(day3.slowestTurns.map((t) => t.key), ["t5"]);

  // abnormal turns per day
  assert.deepEqual(day1.abnormalTurns.map((t) => t.key), ["t1"]);
  assert.deepEqual(day2.abnormalTurns.map((t) => t.key), ["t3"]);
  assert.deepEqual(day3.abnormalTurns, []);

  // recent calls per day, newest first
  assert.deepEqual(day1.recentCalls.map((c) => c.call_id), ["c4", "c3", "c2", "c1"]);
  assert.deepEqual(day2.recentCalls.map((c) => c.call_id), ["c6", "c5"]);
  assert.deepEqual(day3.recentCalls, []);
  assert.equal(day1.recentCalls[0].day, "2026-12-22");

  // chains, runs and repeats per day
  assert.deepEqual(
    day1.toolChains.map((row) => [row.a, row.b, row.count, row.share]),
    [
      ["ls", "ls", 1, 0.5],
      ["ls", "read", 1, 0.5],
    ],
  );
  assert.deepEqual(day1.repeats, { total: 1, groups: [{ name: "ls", args: '{"a":1}', count: 2, repeats: 1 }] });
  assert.deepEqual(day1.runs, { total: 2, chainRuns: 2, chainMax: 2, callsInChains: 4, totalCalls: 4, share: 1 });

  assert.deepEqual(
    day2.toolChains.map((row) => [row.a, row.b, row.count, row.share]),
    [["grep", "grep", 1, 1]],
  );
  assert.deepEqual(day2.repeats, { total: 1, groups: [{ name: "grep", args: '{"q":"x"}', count: 2, repeats: 1 }] });
  assert.deepEqual(day2.runs, { total: 1, chainRuns: 1, chainMax: 2, callsInChains: 2, totalCalls: 2, share: 1 });

  assert.deepEqual(day3.toolChains, []);
  assert.deepEqual(day3.repeats, { total: 0, groups: [] });
  assert.deepEqual(day3.runs, { total: 0, chainRuns: 0, chainMax: 0, callsInChains: 0, totalCalls: 0, share: null });

  // the unfiltered view still spans the whole window
  assert.equal(view.slowestTurns.length, 5);
  assert.deepEqual(view.slowestTurns.map((t) => t.key), ["t1", "t2", "t3", "t4", "t5"]);
  assert.deepEqual(view.abnormalTurns.map((t) => t.key), ["t3", "t1"]);
  assert.equal(view.recentCalls.length, 6);
  assert.equal(view.repeats.total, 2);
  assert.equal(view.runs.total, 3);
  assert.equal(view.runs.chainRuns, 3);
  assert.equal(view.kpi.chainShare, 1);
});
