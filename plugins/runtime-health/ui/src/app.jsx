import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { summarizeTrajectory, UNLABELED_MODEL } from "./trajectory.mjs";
import { buildViewModel } from "./analytics.mjs";
import { pickText, fill } from "./i18n.mjs";
import { ensureStyle } from "./styles.js";
import {
  firstLine,
  fmtDateTime,
  fmtDateTimeSec,
  fmtHour,
  fmtInt,
  fmtMs,
  fmtPct,
  fmtPreview,
  rawValue,
} from "./format.mjs";

const WINDOWS = [
  { key: "today", label: "today" },
  { key: "last_7d", label: "last7" },
  { key: "last_30d", label: "last30" },
];
const THREAD_LIST_LIMIT = 100;
const THREAD_SAMPLE = 30;
const THREAD_BATCH = 6;
const EVENT_PAGE_LIMIT = 200;
const MAX_PAGES = 3;
const PARTIAL_SHOWN = 12;

const REASON_KEYS = Object.assign(Object.create(null), {
  user_cancelled: "reasonUserCancelled",
  recursion_limit: "reasonRecursionLimit",
  provider_error: "reasonProviderError",
  stream_chunk_timeout: "reasonStreamChunkTimeout",
  connection_error: "reasonConnectionError",
  execution_error: "reasonExecutionError",
});

const CATEGORY_KEYS = Object.assign(Object.create(null), {
  security: "catSecurity",
  timeout: "catTimeout",
  connection: "catConnection",
  unavailable: "catUnavailable",
  args: "catArgs",
  limit: "catLimit",
  path: "catPath",
  other: "catOther",
});

function reasonLabel(reason, providerStatus, t) {
  const text = String(reason);
  const key = REASON_KEYS[text];
  const base = key ? t[key] : text;
  if (text !== "provider_error") return base;
  let statuses = [];
  if (Array.isArray(providerStatus)) statuses = providerStatus;
  else if (providerStatus !== null && providerStatus !== undefined && providerStatus !== "") {
    statuses = [providerStatus];
  }
  return statuses.length ? `${base} (${statuses.join(", ")})` : base;
}

function categoryLabel(key, t) {
  const name = CATEGORY_KEYS[key];
  return name ? t[name] : String(key);
}

const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);

function oldestTs(events) {
  let oldest = null;
  for (const event of events) {
    const ts = Number(event && event.ts);
    if (!Number.isFinite(ts)) continue;
    if (oldest === null || ts < oldest) oldest = ts;
  }
  return oldest;
}

function labelOfThread(thread) {
  return thread.title || thread.thread_id;
}

/** Read one conversation's trajectory, paging back until the window start. */
async function readThread(host, thread, cutoff, isAdmin) {
  const ownerQuery =
    isAdmin && thread.owner_user_id !== null && thread.owner_user_id !== undefined
      ? `&as_user=${encodeURIComponent(thread.owner_user_id)}`
      : "";
  const path = `/agents/${encodeURIComponent(thread.agent_id)}/threads/${encodeURIComponent(
    thread.thread_id,
  )}/trajectory?limit=${EVENT_PAGE_LIMIT}&kinds=tool%2Cturn%2Cassistant${ownerQuery}`;

  const bySeq = new Map();
  let before = null;
  let incompleteReason = null;
  try {
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url = before === null ? path : `${path}&before_seq=${before}`;
      const result = await host.request(url);
      const events = (result && Array.isArray(result.events) ? result.events : []);
      for (const event of events) {
        if (!event || typeof event !== "object") continue;
        bySeq.set(Number(event.seq || 0), event);
      }
      if (!result || !result.has_more) break;
      const oldest = oldestTs(events);
      if (oldest !== null && oldest < cutoff) break; // reached events before the window
      if (page + 1 >= MAX_PAGES) {
        incompleteReason = "truncated";
        break;
      }
      const next = result.next_before_seq;
      if (next === null || next === undefined) {
        incompleteReason = "cursor";
        break;
      }
      before = Number(next);
    }
  } catch (err) {
    return {
      entry: null,
      problem: { kind: "thread", label: labelOfThread(thread), reason: "failed" },
    };
  }

  const summary = summarizeTrajectory(Array.from(bySeq.values()), cutoff);
  return {
    entry: {
      thread_id: thread.thread_id,
      agent_id: thread.agent_id,
      agent_name: thread.agent_name,
      title: thread.title,
      summary,
    },
    problem: incompleteReason
      ? { kind: "thread", label: labelOfThread(thread), reason: incompleteReason }
      : null,
  };
}

/** Load the trajectory sample for one time window. */
async function loadSample(host, isAdmin, win) {
  const base = isAdmin ? "/admin/usage" : "/usage";
  const overview = await host.request(`${base}/overview?window=${win}&split_by=model`);
  const cutoff = Number(overview && overview.range_start);
  if (!Number.isFinite(cutoff) || cutoff <= 0) {
    throw new Error("overview response has no positive range_start");
  }
  const timezone = (overview && overview.timezone) || "UTC";

  const agentsRaw = await host.request(isAdmin ? "/agents?scope=all" : "/agents");
  const agents = Array.isArray(agentsRaw) ? agentsRaw : (agentsRaw && agentsRaw.agents) || [];

  const disabledAgents = [];
  const active = [];
  for (const agent of agents) {
    if (!agent || typeof agent !== "object") continue;
    const id = String(agent.agent_id || agent.id || "");
    if (!id) continue;
    const name = String(agent.name || id);
    const config = agent.config && typeof agent.config === "object" ? agent.config : {};
    if (config.enable_trajectory === false) {
      disabledAgents.push({ id, name });
      continue;
    }
    active.push({ id, name, user_id: agent.user_id });
  }

  const partial = [];
  const threads = [];
  await Promise.all(
    active.map(async (agent) => {
      const ownerQuery =
        isAdmin && agent.user_id !== null && agent.user_id !== undefined
          ? `&as_user=${encodeURIComponent(agent.user_id)}`
          : "";
      try {
        const rows = await host.request(
          `/agents/${encodeURIComponent(agent.id)}/threads?limit=${THREAD_LIST_LIMIT}${ownerQuery}`,
        );
        for (const row of Array.isArray(rows) ? rows : []) {
          if (!row || !row.thread_id) continue;
          const lastActive = Number(row.last_active || 0);
          const createdAt = Number(row.created_at || 0);
          if (lastActive >= cutoff || createdAt >= cutoff) {
            threads.push({
              thread_id: String(row.thread_id),
              title: String(row.title || ""),
              agent_id: agent.id,
              agent_name: agent.name,
              owner_user_id: agent.user_id,
              last_active: lastActive,
            });
          }
        }
      } catch (err) {
        partial.push({ kind: "agent", label: agent.name, reason: "failed" });
      }
    }),
  );

  threads.sort((a, b) => b.last_active - a.last_active);
  const sample = threads.slice(0, THREAD_SAMPLE);

  const entries = [];
  for (let i = 0; i < sample.length; i += THREAD_BATCH) {
    const batch = sample.slice(i, i + THREAD_BATCH);
    const results = await Promise.all(batch.map((thread) => readThread(host, thread, cutoff, isAdmin)));
    for (const result of results) {
      if (result.entry) entries.push(result.entry);
      if (result.problem) partial.push(result.problem);
    }
  }

  return { entries, cutoff, timezone, disabledAgents, partial, threadCount: sample.length };
}

function Icon({ name, size = 16 }) {
  const paths = {
    spark: <path d="M8 1.5 9.6 6.4 14.5 8l-4.9 1.6L8 14.5 6.4 9.6 1.5 8l4.9-1.6L8 1.5Z" />,
    gauge: (
      <>
        <path d="M2.5 12a5.5 5.5 0 1 1 11 0" />
        <path d="M8 11.5 10.8 6.8" />
        <circle cx="8" cy="12" r="1" />
      </>
    ),
    clock: (
      <>
        <circle cx="8" cy="8" r="5.8" />
        <path d="M8 4.5V8l2.4 1.5" />
      </>
    ),
    refresh: (
      <>
        <path d="M13 5.5A5.5 5.5 0 1 0 13.2 10" />
        <path d="M13 2v3.5H9.5" />
      </>
    ),
    arrow: <path d="M6 3.5 10.5 8 6 12.5" />,
    check: <path d="m3.2 8.2 3 3 6.6-6.6" />,
    alert: (
      <>
        <circle cx="8" cy="8" r="6" />
        <path d="M8 4.5v4.2M8 11.2v.1" />
      </>
    ),
    layers: (
      <>
        <path d="M8 2.5 14 5.5 8 8.5 2 5.5 8 2.5Z" />
        <path d="M2 8.5 8 11.5 14 8.5" />
        <path d="M2 11.5 8 14.5 14 11.5" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] || paths.spark}
    </svg>
  );
}

function Kpi({ label, icon, value, raw, sub, testId }) {
  return (
    <div className="ui-usage-kpi">
      <div className="ui-usage-kpi-top">
        <span className="ui-usage-kpi-label">{label}</span>
        <span className="ui-usage-kpi-icon">
          <Icon name={icon} size={17} />
        </span>
      </div>
      <div className="ui-usage-kpi-value" data-testid={testId} data-value={raw}>
        {value}
      </div>
      <div className="ui-usage-kpi-sub">{sub}</div>
    </div>
  );
}

function subValue(testId, raw, text) {
  return (
    <span data-testid={testId} data-value={rawValue(raw)}>
      {text}
    </span>
  );
}

function Bars({ items, testIdOf, valueOf, labelOf, labelClassOf, ariaOf, showCounts = true, tall = false }) {
  const [active, setActive] = useState(null);
  const max = Math.max(1, ...items.map((item) => Number(valueOf(item)) || 0));
  return (
    <>
      <div className={`ui-usage-bars${tall ? " ui-usage-bars-tall" : ""}`}>
        {items.map((item, index) => {
          const value = Number(valueOf(item)) || 0;
          const pct = value > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
          return (
            <div
              key={testIdOf(item)}
              className="ui-usage-bar-col"
              tabIndex={0}
              role="img"
              aria-label={ariaOf(item)}
              data-testid={testIdOf(item)}
              data-value={rawValue(value)}
              onPointerEnter={() => setActive(index)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(index)}
              onBlur={() => setActive(null)}
            >
              {active === index ? (
                <div className="ui-usage-tooltip">
                  <div className="ui-usage-tooltip-value">{ariaOf(item)}</div>
                </div>
              ) : null}
              {showCounts && value > 0 ? <span className="ui-usage-bar-count">{fmtInt(value)}</span> : null}
              <div className="ui-usage-bar-track">
                <div className="ui-usage-bar-mark" style={{ height: `${pct}%`, minHeight: value > 0 ? 2 : 0 }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="ui-usage-bar-labels">
        {items.map((item) => (
          <span
            key={testIdOf(item)}
            className={`ui-usage-bar-label${labelClassOf && labelClassOf(item) ? ` ${labelClassOf(item)}` : ""}`}
          >
            {labelOf(item)}
          </span>
        ))}
      </div>
    </>
  );
}

function Card({ title, children, right }) {
  return (
    <section className="ui-usage-card">
      <div className="ui-usage-card-head">
        <div className="ui-usage-card-head-text">
          <span className="ui-usage-card-title">{title}</span>
        </div>
        {right || null}
      </div>
      {children}
    </section>
  );
}

function Select({ label, value, onChange, options, allLabel }) {
  return (
    <select
      className="ui-usage-select"
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{allLabel}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function Empty({ title, body }) {
  return (
    <div className="ui-usage-empty">
      {title ? <div className="ui-usage-empty-title">{title}</div> : null}
      {body ? <div>{body}</div> : null}
    </div>
  );
}

function ScrollBody({ tag: Tag = "div", className = "", children }) {
  const ref = useRef(null);
  const [fade, setFade] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const update = () => {
      const overflowing = node.scrollHeight > node.clientHeight + 1;
      const atBottom = node.scrollTop + node.clientHeight >= node.scrollHeight - 1;
      setFade(overflowing && !atBottom);
    };
    update();
    node.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    let observer = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(update);
      observer.observe(node);
    }
    return () => {
      node.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      if (observer) observer.disconnect();
    };
  });
  return (
    <div className="ui-usage-scroll-wrap">
      <Tag ref={ref} className={`ui-usage-scroll ${className}`.trim()}>
        {children}
      </Tag>
      {fade ? <div className="ui-usage-scroll-fade" aria-hidden="true" /> : null}
    </div>
  );
}

function outcomeBadge(outcome, t) {
  if (outcome === "done") return { cls: "ui-usage-badge ui-usage-badge-ok", text: t.outcomeDone };
  if (outcome === "failed") return { cls: "ui-usage-badge ui-usage-badge-err", text: t.outcomeFailed };
  if (outcome === "aborted") return { cls: "ui-usage-badge ui-usage-badge-warn", text: t.outcomeAborted };
  if (outcome === "limit") return { cls: "ui-usage-badge ui-usage-badge-info", text: t.outcomeLimit };
  return { cls: "ui-usage-badge ui-usage-badge-kind", text: t.outcomeUnfinished };
}

function ChatLink({ onClick, label }) {
  return (
    <button type="button" className="ui-usage-link" onClick={onClick}>
      {label}
      <Icon name="arrow" size={12} />
    </button>
  );
}

export function setup(host) {
  ensureStyle();

  return function RuntimeHealthApp() {
    const [ctx, setCtx] = useState(() => host.getContext());
    useEffect(() => host.subscribeContext((next) => setCtx(next)), [host]);
    const [win, setWin] = useState("last_30d");
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [toolFilter, setToolFilter] = useState("");
    const [callFilter, setCallFilter] = useState("all");
    const [daySlowest, setDaySlowest] = useState("");
    const [dayAbnormal, setDayAbnormal] = useState("");
    const [dayRecent, setDayRecent] = useState("");
    const [dayChains, setDayChains] = useState("");
    const loadSeq = useRef(0);
    const sections = useRef({});
    const rootRef = useRef(null);
    const [activeSection, setActiveSection] = useState("turns");

    const t = pickText(ctx && ctx.locale);
    const isAdmin = !!(ctx && ctx.user && (ctx.user.role === "admin" || ctx.user.is_admin));

    const load = useCallback(async () => {
      const seq = ++loadSeq.current;
      setLoading(true);
      setError("");
      try {
        const result = await loadSample(host, isAdmin, win);
        if (seq !== loadSeq.current) return;
        setData(result);
        setLoading(false);
      } catch (err) {
        if (seq !== loadSeq.current) return;
        setData(null);
        setError(err && err.message ? err.message : String(err));
        setLoading(false);
      }
    }, [host, isAdmin, win]);

    useEffect(() => {
      load();
    }, [load]);

    const startLoad = () => {
      setLoading(true);
      setData(null);
      setError("");
      load();
    };

    const view = useMemo(() => {
      if (!data) return null;
      return buildViewModel(data.entries, {
        timezone: data.timezone,
        cutoff: data.cutoff,
        disabledAgents: data.disabledAgents,
      });
    }, [data]);

    useEffect(() => {
      if (view && callFilter === "slow" && !view.slowCallsEnabled) setCallFilter("all");
    }, [view, callFilter]);

    useEffect(() => {
      if (!view) return;
      const knownDay = (key) => !key || view.days.some((day) => day.key === key);
      if (!knownDay(daySlowest)) setDaySlowest("");
      if (!knownDay(dayAbnormal)) setDayAbnormal("");
      if (!knownDay(dayRecent)) setDayRecent("");
      if (!knownDay(dayChains)) setDayChains("");
      if (toolFilter && !view.toolRows.some((row) => row.name === toolFilter)) setToolFilter("");
    }, [view, daySlowest, dayAbnormal, dayRecent, dayChains, toolFilter]);

    const scrollTo = (key) => {
      setActiveSection(key);
      const node = sections.current[key];
      if (node && node.scrollIntoView) node.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    useEffect(() => {
      const node = rootRef.current;
      if (!node || !view) return undefined;
      const keys = ["turns", "durations", "tools", "behaviour"];
      let frame = 0;
      const update = () => {
        frame = 0;
        const rootTop = node.getBoundingClientRect().top;
        let current = keys[0];
        for (const key of keys) {
          const section = sections.current[key];
          if (section && section.getBoundingClientRect().top - rootTop <= 64) current = key;
        }
        setActiveSection(current);
      };
      const onScroll = () => {
        if (frame) return;
        frame = window.requestAnimationFrame(update);
      };
      node.addEventListener("scroll", onScroll, { passive: true });
      update();
      return () => {
        node.removeEventListener("scroll", onScroll);
        if (frame) window.cancelAnimationFrame(frame);
      };
    }, [view]);

    if (loading) {
      return (
        <div className="ui-usage-root" ref={rootRef}>
          <div className="ui-usage-inner">
            <div className="ui-usage-loading">
              <span className="ui-usage-spin" />
              <span>{t.loading}</span>
            </div>
          </div>
        </div>
      );
    }

    const header = (
      <div className="ui-usage-head">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h1 className="ui-usage-title">{t.title}</h1>
            <span className="ui-usage-scope">{isAdmin ? t.scopeAll : t.scopeOwn}</span>
          </div>
        </div>
        <div className="ui-usage-head-actions">
          <div className="ui-usage-seg">
            {WINDOWS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`ui-usage-seg-btn${win === item.key ? " ui-usage-seg-btn-active" : ""}`}
                onClick={() => {
                  if (item.key === win) return;
                  setToolFilter("");
                  setCallFilter("all");
                  setDaySlowest("");
                  setDayAbnormal("");
                  setDayRecent("");
                  setDayChains("");
                  setLoading(true);
                  setData(null);
                  setError("");
                  setWin(item.key);
                }}
              >
                {t[item.label]}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ui-usage-btn ui-usage-icon-btn"
            onClick={startLoad}
            title={t.refresh}
            aria-label={t.refresh}
          >
            <Icon name="refresh" size={14} />
          </button>
          <button type="button" className="ui-usage-link" onClick={() => host.navigate("/token-usage")}>
            {t.officialLink}
            <Icon name="arrow" size={12} />
          </button>
        </div>
      </div>
    );

    if (!view) {
      return (
        <div className="ui-usage-root" ref={rootRef}>
          <div className="ui-usage-inner">
            {header}
            <div className="ui-usage-note ui-usage-note-warn" role="alert">
              <div className="ui-usage-note-title">{t.loadFailedTitle}</div>
              <div>
                {t.loadFailedBody}
                {error ? ` (${error})` : ""}
              </div>
              <div style={{ marginTop: 10 }}>
                <button type="button" className="ui-usage-btn" onClick={startLoad}>
                  {t.retry}
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    const kpi = view.kpi;
    const partial = data.partial || [];

    const dayOptions = view.days.map((day) => ({ value: day.key, label: day.label }));
    const toolOptions = view.toolRows.map((row) => ({ value: row.name, label: row.name }));
    const daySlice = (key) => (key && view.byDay[key] ? view.byDay[key] : null);
    const slowestList = daySlice(daySlowest) ? daySlice(daySlowest).slowestTurns : view.slowestTurns;
    const abnormalList = daySlice(dayAbnormal) ? daySlice(dayAbnormal).abnormalTurns : view.abnormalTurns;
    const recentSource = daySlice(dayRecent) ? daySlice(dayRecent).recentCalls : view.recentCalls;
    const chainsView = daySlice(dayChains) || view;
    const chainsHaveCalls = daySlice(dayChains) ? chainsView.runs.totalCalls > 0 : view.sample.toolCalls > 0;
    let filteredCalls = recentSource;
    if (toolFilter) filteredCalls = filteredCalls.filter((call) => call.name === toolFilter);
    if (callFilter === "failed") filteredCalls = filteredCalls.filter((call) => call.status === "failed");
    else if (callFilter === "slow" && view.slowCallsEnabled) {
      filteredCalls = filteredCalls.filter(
        (call) => isFiniteNumber(call.duration) && call.duration >= view.toolStats.p90,
      );
    }
    filteredCalls = filteredCalls.slice(0, 30);

    const outcomeItems = [
      { key: "done", label: t.outcomeDone, count: view.outcomes.done },
      { key: "failed", label: t.outcomeFailed, count: view.outcomes.failed },
      { key: "aborted", label: t.outcomeAborted, count: view.outcomes.aborted },
      { key: "limit", label: t.outcomeLimit, count: view.outcomes.limit },
      { key: "unfinished", label: t.outcomeUnfinished, count: view.outcomes.unfinished },
    ];
    const outcomeTotal = outcomeItems.reduce((sum, item) => sum + item.count, 0);

    const compositionItems = [
      { key: "model", label: t.compModel, ms: view.composition.model_ms, cls: "ui-usage-seg-model" },
      { key: "tool", label: t.compTool, ms: view.composition.tool_ms, cls: "ui-usage-seg-tool" },
      { key: "other", label: t.compOther, ms: view.composition.other_ms, cls: "ui-usage-seg-other" },
    ];

    const bucketItems = view.buckets.map((count, index) => ({ index, count, label: t[`bucket${index}`] }));
    const hourItems = view.hours.map((count, hour) => ({
      hour,
      count,
      label: hour % 3 === 0 ? String(hour).padStart(2, "0") : "",
      minor: hour % 3 === 0 && hour % 6 !== 0,
    }));

    const turnSection = (
      <div className="ui-usage-section" ref={(node) => { sections.current.turns = node; }} id="turns">
        <div className="ui-usage-section-head">
          <span className="ui-usage-section-title">{t.sectionTurns}</span>
        </div>
        <div className="ui-usage-grid-2">
          <Card title={t.turnOutcome}>
            {outcomeTotal ? (
              <>
                <div className="ui-usage-stack">
                  {outcomeItems
                    .filter((item) => item.count > 0)
                    .map((item) => (
                      <div
                        key={item.key}
                        className={`ui-usage-stack-seg ui-usage-seg-${item.key}`}
                        style={{ width: `${(item.count / outcomeTotal) * 100}%` }}
                        title={`${item.label}: ${fmtInt(item.count)}`}
                      />
                    ))}
                </div>
                <div className="ui-usage-legend">
                  {outcomeItems.map((item) => (
                    <span
                      key={item.key}
                      className={`ui-usage-legend-item${item.count ? "" : " ui-usage-legend-item-zero"}`}
                    >
                      <span className={`ui-usage-dot ui-usage-seg-${item.key}`} />
                      {item.label}
                      <span
                        className="ui-usage-legend-count"
                        data-testid={`turn-outcome-${item.key}`}
                        data-value={rawValue(item.count)}
                      >
                        {fmtInt(item.count)}
                      </span>
                      <span className="ui-usage-sub2">{fmtPct(item.count / outcomeTotal)}</span>
                    </span>
                  ))}
                </div>
                <div className="ui-usage-divider" />
                <div className="ui-usage-card-title" style={{ fontSize: 13, marginBottom: 8 }}>
                  {t.turnReasons}
                </div>
                {view.turnReasons.length ? (
                  <ul className="ui-usage-list">
                    {view.turnReasons.map((item) => (
                      <li
                        key={item.reason}
                        className="ui-usage-list-row"
                        data-testid={`turn-reason-${item.reason}`}
                        data-value={rawValue(item.count)}
                      >
                        <span className="ui-usage-name" title={item.reason}>
                          {reasonLabel(item.reason, item.providerStatuses, t)}
                        </span>
                        <span className="ui-usage-num ui-usage-sub2" style={{ marginLeft: "auto" }}>
                          {fmtInt(item.count)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="ui-usage-sub2">{t.noReasons}</div>
                )}
                <div className="ui-usage-divider" />
                <div className="ui-usage-inline-stats">
                  <span>
                    {t.retriedTurns} <b>{fmtInt(view.retriedTurns)}</b>
                  </span>
                  <span>
                    {t.resumableTurns} <b>{fmtInt(view.resumableTurns)}</b>
                  </span>
                </div>
              </>
            ) : (
              <Empty body={t.noTurns} />
            )}
          </Card>

          <Card
            title={t.abnormalTurns}
            right={
              <Select
                label={t.filterDate}
                value={dayAbnormal}
                onChange={setDayAbnormal}
                options={dayOptions}
                allLabel={t.filterAllDates}
              />
            }
          >
            {abnormalList.length ? (
              <ScrollBody tag="ul" className="ui-usage-list">
                {abnormalList.map((turn, index) => {
                  const badge = outcomeBadge(turn.outcome, t);
                  const slow =
                    view.slowTurnsEnabled &&
                    isFiniteNumber(turn.duration_ms) &&
                    turn.duration_ms >= view.turnStats.p90;
                  return (
                    <li
                      key={`${turn.agent_id}-${turn.thread_id}-${turn.key}-${index}`}
                      className="ui-usage-turn-row"
                    >
                      <span className="ui-usage-turn-time">{fmtDateTime(turn.lastTs, view.sample.timezone)}</span>
                      <span className="ui-usage-turn-badge">
                        <span className={badge.cls}>{badge.text}</span>
                      </span>
                      <span className="ui-usage-turn-reason" title={turn.reason ? String(turn.reason) : ""}>
                        {turn.reason ? reasonLabel(turn.reason, turn.provider_status, t) : ""}
                      </span>
                      <span className="ui-usage-turn-expert" title={turn.agent_name}>
                        {turn.agent_name}
                      </span>
                      <span className="ui-usage-turn-dur">{fmtMs(turn.duration_ms)}</span>
                      <span className="ui-usage-turn-tags">
                        {turn.toolErrors > 0 ? <span className="ui-usage-tag">{t.tagToolFailure}</span> : null}
                        {slow ? <span className="ui-usage-tag">{t.tagSlow}</span> : null}
                        {turn.resume_count > 0 ? <span className="ui-usage-tag">{t.tagRetried}</span> : null}
                      </span>
                      <span className="ui-usage-turn-link">
                        {turn.thread_id ? (
                          <ChatLink
                            onClick={() => host.navigate(`/chat/${turn.agent_id}/${turn.thread_id}`)}
                            label={t.chat}
                          />
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ScrollBody>
            ) : (
              <Empty body={t.noAbnormal} />
            )}
          </Card>
        </div>
      </div>
    );

    const durationSection = (
      <div className="ui-usage-section" ref={(node) => { sections.current.durations = node; }} id="durations">
        <div className="ui-usage-section-head">
          <span className="ui-usage-section-title">{t.sectionDurations}</span>
        </div>
        <div className="ui-usage-grid-2">
          <Card title={t.turnDuration}>
            {view.turnStats.count ? (
              <>
                <Bars
                  items={bucketItems}
                  testIdOf={(item) => `turn-duration-bucket-${item.index}`}
                  valueOf={(item) => item.count}
                  labelOf={(item) => item.label}
                  ariaOf={(item) => `${item.label}: ${fmtInt(item.count)}`}
                />
                <div className="ui-usage-divider" />
                <div className="ui-usage-card-head" style={{ marginBottom: 8 }}>
                  <div className="ui-usage-card-title" style={{ fontSize: 13 }}>
                    {t.slowestTurns}
                  </div>
                  <Select
                    label={t.filterDate}
                    value={daySlowest}
                    onChange={setDaySlowest}
                    options={dayOptions}
                    allLabel={t.filterAllDates}
                  />
                </div>
                {slowestList.length ? (
                  <ScrollBody tag="ul" className="ui-usage-list">
                    {slowestList.map((turn, index) => (
                    <li
                      key={`${turn.agent_id}-${turn.thread_id}-${turn.key}-${index}`}
                      className="ui-usage-slow-row"
                      data-testid={`slow-turn-${index + 1}`}
                      data-value={rawValue(turn.duration_ms)}
                    >
                      <span className="ui-usage-rank">{index + 1}</span>
                      <span className="ui-usage-turn-time">{fmtDateTime(turn.lastTs, view.sample.timezone)}</span>
                      <span className="ui-usage-slow-expert" title={turn.agent_name}>
                        {turn.agent_name}
                      </span>
                      <span className="ui-usage-turn-dur">{fmtMs(turn.duration_ms)}</span>
                        <span className="ui-usage-turn-link">
                          {turn.thread_id ? (
                            <ChatLink
                              onClick={() => host.navigate(`/chat/${turn.agent_id}/${turn.thread_id}`)}
                              label={t.chat}
                            />
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ScrollBody>
                ) : (
                  <div className="ui-usage-sub2">{t.noDurations}</div>
                )}
              </>
            ) : (
              <Empty body={t.noDurations} />
            )}
          </Card>

          <Card title={t.composition}>
            {view.composition.total_ms > 0 ? (
              <>
                <div className="ui-usage-stack">
                  {compositionItems
                    .filter((item) => item.ms > 0)
                    .map((item) => (
                      <div
                        key={item.key}
                        className={`ui-usage-stack-seg ${item.cls}`}
                        style={{ width: `${(item.ms / view.composition.total_ms) * 100}%` }}
                        title={`${item.label}: ${fmtMs(item.ms)}`}
                      />
                    ))}
                </div>
                <div className="ui-usage-legend">
                  {compositionItems.map((item) => (
                    <span
                      key={item.key}
                      className={`ui-usage-legend-item${item.ms > 0 ? "" : " ui-usage-legend-item-zero"}`}
                    >
                      <span className={`ui-usage-dot ${item.cls}`} />
                      {item.label}
                      <span
                        className="ui-usage-legend-count"
                        data-testid={`composition-${item.key}-ms`}
                        data-value={rawValue(item.ms)}
                      >
                        {fmtMs(item.ms)}
                      </span>
                    </span>
                  ))}
                  <span className="ui-usage-legend-item">
                    {t.compTotal}
                    <span
                      className="ui-usage-legend-count"
                      data-testid="composition-total-ms"
                      data-value={rawValue(view.composition.total_ms)}
                    >
                      {fmtMs(view.composition.total_ms)}
                    </span>
                  </span>
                </div>
              </>
            ) : (
              <Empty body={t.noDurations} />
            )}
          </Card>
        </div>

        <Card title={t.modelLatency}>
          {view.modelRows.length ? (
            <div className="ui-usage-table-wrap">
              <table className="ui-usage-table ui-usage-table-cards">
                <thead>
                  <tr>
                    <th scope="col">{t.colModel}</th>
                    <th scope="col" className="ui-usage-num">{t.colSamples}</th>
                    <th scope="col" className="ui-usage-num">{t.subP50}</th>
                    <th scope="col" className="ui-usage-num">{t.subP90}</th>
                    <th scope="col" className="ui-usage-num">{t.colAvg}</th>
                    <th scope="col" className="ui-usage-num">{t.subMax}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.modelRows.map((row) => (
                    <tr
                      key={row.model}
                      data-testid={`model-latency-${row.model}`}
                      data-count={rawValue(row.count)}
                      data-p50={rawValue(row.p50)}
                      data-p90={rawValue(row.p90)}
                      data-avg={rawValue(row.avg)}
                      data-max={rawValue(row.max)}
                    >
                      <td>
                        <span className="ui-usage-name">
                          {row.model === UNLABELED_MODEL ? t.unlabeledModel : row.model}
                        </span>
                      </td>
                      <td className="ui-usage-num" data-label={t.colSamples}>{fmtInt(row.count)}</td>
                      <td className="ui-usage-num" data-label={t.subP50}>{fmtMs(row.p50)}</td>
                      <td className="ui-usage-num" data-label={t.subP90}>{fmtMs(row.p90)}</td>
                      <td className="ui-usage-num" data-label={t.colAvg}>{fmtMs(row.avg)}</td>
                      <td className="ui-usage-num" data-label={t.subMax}>{fmtMs(row.max)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty body={t.noModelRows} />
          )}
        </Card>
      </div>
    );

    const toolSection = (
      <div className="ui-usage-section" ref={(node) => { sections.current.tools = node; }} id="tools">
        <div className="ui-usage-section-head">
          <span className="ui-usage-section-title">{t.sectionTools}</span>
        </div>
        <Card title={t.toolBoard}>
            {view.toolRows.length ? (
              <ScrollBody className="ui-usage-table-wrap">
                <table className="ui-usage-table ui-usage-table-cards">
                  <thead>
                    <tr>
                      <th scope="col">{t.colTool}</th>
                      <th scope="col" className="ui-usage-num">{t.colCalls}</th>
                      <th scope="col" className="ui-usage-num">{t.colErrors}</th>
                      <th scope="col" className="ui-usage-num">{t.colErrRate}</th>
                      <th scope="col" className="ui-usage-num">{t.subP50}</th>
                      <th scope="col" className="ui-usage-num">{t.subP90}</th>
                      <th scope="col" className="ui-usage-num">{t.subMax}</th>
                      <th scope="col" className="ui-usage-num">{t.colPending}</th>
                      <th scope="col">{t.colShare}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.toolRows.map((row, index) => {
                      const active = toolFilter === row.name;
                      return (
                        <tr
                          key={row.name}
                          className={`ui-usage-row-click${active ? " ui-usage-row-active" : ""}`}
                          tabIndex={0}
                          aria-label={`${row.name}: ${fmtInt(row.calls)} ${t.colCalls}`}
                          data-testid={`tool-row-${row.name}`}
                          data-calls={rawValue(row.calls)}
                          data-errors={rawValue(row.errors)}
                          data-pending={rawValue(row.pending)}
                          data-p50={rawValue(row.p50)}
                          data-p90={rawValue(row.p90)}
                          data-max={rawValue(row.max)}
                          data-avg={rawValue(row.avg)}
                          onClick={() => setToolFilter(active ? "" : row.name)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setToolFilter(active ? "" : row.name);
                            }
                          }}
                        >
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <span className="ui-usage-rank">{index + 1}</span>
                              <span className="ui-usage-name">{row.name}</span>
                            </div>
                          </td>
                          <td className="ui-usage-num" data-label={t.colCalls}>{fmtInt(row.calls)}</td>
                          <td className="ui-usage-num" data-label={t.colErrors}>{fmtInt(row.errors)}</td>
                          <td className="ui-usage-num" data-label={t.colErrRate}>
                            {row.errors ? (
                              <span className="ui-usage-badge ui-usage-badge-err">{fmtPct(row.errors / row.calls)}</span>
                            ) : (
                              <span className="ui-usage-sub2">0%</span>
                            )}
                          </td>
                          <td className="ui-usage-num" data-label={t.subP50}>{fmtMs(row.p50)}</td>
                          <td className="ui-usage-num" data-label={t.subP90}>{fmtMs(row.p90)}</td>
                          <td className="ui-usage-num" data-label={t.subMax}>{fmtMs(row.max)}</td>
                          <td className="ui-usage-num" data-label={t.colPending}>{fmtInt(row.pending)}</td>
                          <td data-label={t.colShare}>
                            <div className="ui-usage-share-cell">
                              <span className="ui-usage-sub2">{fmtPct(row.share)}</span>
                              <div className="ui-usage-bar">
                                <div
                                  className="ui-usage-bar-fill"
                                  style={{ width: `${Math.max(2, Math.round((row.share || 0) * 100))}%` }}
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </ScrollBody>
            ) : (
              <Empty body={t.noTools} />
            )}
          </Card>

          <Card
            title={t.recentCalls}
            right={
              <div className="ui-usage-card-tools">
                <Select
                  label={t.filterDate}
                  value={dayRecent}
                  onChange={setDayRecent}
                  options={dayOptions}
                  allLabel={t.filterAllDates}
                />
                <Select
                  label={t.filterTool}
                  value={toolFilter}
                  onChange={setToolFilter}
                  options={toolOptions}
                  allLabel={t.filterAllTools}
                />
                <div className="ui-usage-seg">
                  {[
                    ["all", t.filterAll],
                    ["failed", t.filterFailed],
                    ["slow", t.filterSlow],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`ui-usage-seg-btn${callFilter === key ? " ui-usage-seg-btn-active" : ""}`}
                      disabled={key === "slow" && !view.slowCallsEnabled}
                      title={key === "slow" && !view.slowCallsEnabled ? t.filterSlowHint : undefined}
                      onClick={() => setCallFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            }
          >
            {view.failureCategories.length ? (
              <div
                className={`ui-usage-cats${toolFilter ? " ui-usage-cats-dim" : ""}`}
                title={t.failureCatsHint}
                aria-label={t.failureCatsHint}
              >
                <span className="ui-usage-cats-label">{t.failureCats}</span>
                {view.failureCategories.map((cat) => (
                  <span
                    key={cat.key}
                    className="ui-usage-tag ui-usage-tag-err"
                    data-testid={`tool-failure-cat-${cat.key}`}
                    data-value={rawValue(cat.count)}
                  >
                    {categoryLabel(cat.key, t)} {fmtInt(cat.count)}
                  </span>
                ))}
              </div>
            ) : null}
            {filteredCalls.length ? (
              <ScrollBody tag="ul" className="ui-usage-list">
                {filteredCalls.map((call, index) => (
                  <li
                    key={`${call.agent_id}-${call.thread_id}-${call.call_id}-${index}`}
                    className="ui-usage-recent-row"
                  >
                    <span className="ui-usage-recent-main">
                      <span className="ui-usage-recent-time">{fmtDateTimeSec(call.lastTs, view.sample.timezone)}</span>
                      <span className="ui-usage-recent-name" title={call.name}>
                        {call.name}
                      </span>
                      <span className="ui-usage-recent-meta" title={call.agent_name}>
                        {call.agent_name}
                      </span>
                      <span className="ui-usage-recent-status">
                        {call.status === "failed" ? (
                          <span className="ui-usage-badge ui-usage-badge-err">
                            <Icon name="alert" size={11} />
                            {t.statusFailed}
                          </span>
                        ) : call.status === "success" ? (
                          <span className="ui-usage-badge ui-usage-badge-ok">
                            <Icon name="check" size={11} />
                            {t.statusOk}
                          </span>
                        ) : (
                          <span className="ui-usage-badge ui-usage-badge-kind">{t.statusIncomplete}</span>
                        )}
                        <span className="ui-usage-recent-dur">{fmtMs(call.duration)}</span>
                      </span>
                      {call.status === "failed" ? (
                        <span className="ui-usage-recent-detail">
                          <span className="ui-usage-tag ui-usage-tag-err">
                            {categoryLabel(call.errorReason || "other", t)}
                          </span>
                          {call.resultText ? (
                            <span className="ui-usage-err-text" title={firstLine(call.resultText, 400)}>
                              {firstLine(call.resultText, 120)}
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </span>
                    {call.thread_id ? (
                      <ChatLink
                        onClick={() => host.navigate(`/chat/${call.agent_id}/${call.thread_id}`)}
                        label={t.chat}
                      />
                    ) : null}
                  </li>
                ))}
              </ScrollBody>
            ) : (
              <Empty body={t.noRecent} />
            )}
        </Card>
      </div>
    );

    const behaviourSection = (
      <div className="ui-usage-section" ref={(node) => { sections.current.behaviour = node; }} id="behaviour">
        <div className="ui-usage-section-head">
          <span className="ui-usage-section-title">{t.sectionBehaviour}</span>
        </div>
        <div className="ui-usage-grid-2">
          <Card
            title={t.chains}
            right={
              <Select
                label={t.filterDate}
                value={dayChains}
                onChange={setDayChains}
                options={dayOptions}
                allLabel={t.filterAllDates}
              />
            }
          >
            {chainsHaveCalls ? (
              <ScrollBody>
                {chainsView.toolChains.length ? (
                  <ul className="ui-usage-list">
                    {chainsView.toolChains.map((row) => (
                      <li
                        key={`${row.a}-${row.b}`}
                        className="ui-usage-chain-row"
                        data-testid={`seq-${row.a}-${row.b}`}
                        data-count={rawValue(row.count)}
                        data-share={rawValue(row.share)}
                      >
                        <span className="ui-usage-chain">
                          <span className="ui-usage-tool-chip">{row.a}</span>
                          <span className="ui-usage-arrow">→</span>
                          <span className="ui-usage-tool-chip">{row.b}</span>
                        </span>
                        <span className="ui-usage-sub2">
                          {fmtInt(row.count)} · {fmtPct(row.share)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="ui-usage-sub2">{t.noChains}</div>
                )}
                <div className="ui-usage-divider" />
                <div className="ui-usage-inline-stats">
                  <span>
                    {t.chainRuns}{" "}
                    <b data-testid="chain-runs" data-value={rawValue(chainsView.runs.chainRuns)}>
                      {fmtInt(chainsView.runs.chainRuns)}
                    </b>
                  </span>
                  <span>
                    {t.chainMax}{" "}
                    <b data-testid="chain-max" data-value={rawValue(chainsView.runs.chainMax)}>
                      {fmtInt(chainsView.runs.chainMax)}
                    </b>
                  </span>
                  <span>
                    {t.chainShare} <b>{fmtPct(chainsView.runs.share)}</b>
                  </span>
                </div>
                <div className="ui-usage-divider" />
                <div className="ui-usage-inline-stats">
                  <span>
                    {t.repeats}{" "}
                    <b data-testid="repeat-count" data-value={rawValue(chainsView.repeats.total)}>
                      {fmtInt(chainsView.repeats.total)}
                    </b>
                  </span>
                </div>
                {chainsView.repeats.groups.length ? (
                  <ul className="ui-usage-list" style={{ marginTop: 4 }}>
                    {chainsView.repeats.groups.map((group, index) => (
                      <li
                        key={`${group.name}-${index}`}
                        className="ui-usage-list-row"
                        data-testid={`repeat-${index}`}
                        data-name={group.name}
                        data-count={rawValue(group.repeats)}
                        data-size={rawValue(group.count)}
                      >
                        <span className="ui-usage-recent-name" title={group.name}>
                          {group.name}
                        </span>
                        <span className="ui-usage-recent-meta" title={group.args}>
                          {fmtPreview(group.args, 80)}
                        </span>
                        <span className="ui-usage-sub2" style={{ marginLeft: "auto" }}>
                          {fill(t.repeatGroup, { n: group.count })} · {fmtInt(group.repeats)} {t.repeatUnit}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="ui-usage-sub2" style={{ marginTop: 6 }}>
                    {t.noRepeats}
                  </div>
                )}
              </ScrollBody>
            ) : (
              <Empty body={t.noTools} />
            )}
          </Card>

          <Card title={t.hours}>
            {view.hours.some((count) => count > 0) ? (
              <>
                <Bars
                  items={hourItems}
                  testIdOf={(item) => `hour-${item.hour}`}
                  valueOf={(item) => item.count}
                  labelOf={(item) => item.label}
                  labelClassOf={(item) => (item.minor ? "ui-usage-bar-label-minor" : "")}
                  ariaOf={(item) => `${fmtHour(item.hour)}: ${fmtInt(item.count)}`}
                  showCounts={false}
                  tall
                />
                <div className="ui-usage-inline-stats" style={{ marginTop: 10 }}>
                  <span className="ui-usage-nowrap">
                    {t.busiestHour}{" "}
                    <b>{view.busiestHour === null ? t.dash : fmtHour(view.busiestHour)}</b>
                  </span>
                </div>
              </>
            ) : (
              <Empty body={t.noHours} />
            )}
          </Card>
        </div>

        <Card title={t.byExpert}>
          {view.expertRows.length ? (
            <ScrollBody className="ui-usage-table-wrap">
              <table className="ui-usage-table ui-usage-table-cards">
                <thead>
                  <tr>
                    <th scope="col">{t.colExpert}</th>
                    <th scope="col" className="ui-usage-num">{t.colTurns}</th>
                    <th scope="col" className="ui-usage-num">{t.colSuccessRate}</th>
                    <th scope="col" className="ui-usage-num">{t.colTurnP50}</th>
                    <th scope="col" className="ui-usage-num">{t.colToolCalls}</th>
                    <th scope="col" className="ui-usage-num">{t.colToolFailRate}</th>
                    <th scope="col" className="ui-usage-num">{t.colToolP50}</th>
                    <th scope="col">{t.colTopTools}</th>
                    <th scope="col">{t.colChat}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.expertRows.map((row) => (
                    <tr
                      key={row.agent_id}
                      className={ctx.agentId === row.agent_id ? "ui-usage-row-active" : undefined}
                      data-testid={`expert-row-${row.agent_id}`}
                      data-turns={rawValue(row.turns)}
                      data-success-rate={rawValue(row.successRate)}
                      data-turn-p50={rawValue(row.turnP50)}
                      data-tool-calls={rawValue(row.toolCalls)}
                      data-tool-errors={rawValue(row.toolErrors)}
                      data-tool-p50={rawValue(row.toolP50)}
                    >
                      <td>
                        <span className="ui-usage-name">{row.name}</span>
                        {ctx.agentId === row.agent_id ? (
                          <span className="ui-usage-sub2"> · {t.current}</span>
                        ) : null}
                        <div className="ui-usage-sub2">{row.agent_id}</div>
                      </td>
                      <td className="ui-usage-num" data-label={t.colTurns}>{fmtInt(row.turns)}</td>
                      <td className="ui-usage-num" data-label={t.colSuccessRate}>{fmtPct(row.successRate)}</td>
                      <td className="ui-usage-num" data-label={t.colTurnP50}>{fmtMs(row.turnP50)}</td>
                      <td className="ui-usage-num" data-label={t.colToolCalls}>{fmtInt(row.toolCalls)}</td>
                      <td className="ui-usage-num" data-label={t.colToolFailRate}>{fmtPct(row.toolFailureRate)}</td>
                      <td className="ui-usage-num" data-label={t.colToolP50}>{fmtMs(row.toolP50)}</td>
                      <td data-label={t.colTopTools} data-span="full">
                        {row.topTools.length ? (
                          <div className="ui-usage-tools-inline">
                            {row.topTools.map((tool) => (
                              <span key={tool.name} className="ui-usage-tool-chip">
                                {tool.name} ×{fmtInt(tool.calls)}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="ui-usage-sub2">{t.dash}</span>
                        )}
                      </td>
                      <td data-span="full" data-nolabel="true">
                        <ChatLink onClick={() => host.navigate(`/chat/${row.agent_id}`)} label={t.chat} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollBody>
          ) : (
            <Empty body={t.noExperts} />
          )}
        </Card>
      </div>
    );

    return (
      <div className="ui-usage-root" ref={rootRef}>
        <div className="ui-usage-inner">
          {header}
          {partial.length ? (
            <div className="ui-usage-note ui-usage-note-warn">
              <div className="ui-usage-note-title">{t.partialTitle}</div>
              <div>{t.partialBody}</div>
              <ul className="ui-usage-note-list">
                {partial.slice(0, PARTIAL_SHOWN).map((item, index) => (
                  <li key={`${item.kind}-${item.label}-${index}`}>
                    {item.kind === "agent" ? t.partialAgent : t.partialThread}
                    {t.labelSep}
                    {item.label} —{" "}
                    {item.reason === "truncated"
                      ? t.partialTruncated
                      : item.reason === "cursor"
                        ? t.partialCursor
                        : t.partialFailed}
                  </li>
                ))}
              </ul>
              {partial.length > PARTIAL_SHOWN ? (
                <div className="ui-usage-sub2">{fill(t.moreItems, { n: partial.length - PARTIAL_SHOWN })}</div>
              ) : null}
            </div>
          ) : null}
          {view.sample.disabledAgents.length ? (
            <div className="ui-usage-note">
              <div>{fill(t.disabledAgents, { n: view.sample.disabledAgents.length })}</div>
              <div className="ui-usage-sub2">
                {view.sample.disabledAgents.map((agent) => agent.name).join(t.joinWith)}
              </div>
            </div>
          ) : null}

          <div className="ui-usage-kpis">
            <Kpi
              label={t.kpiTurnSuccess}
              icon="check"
              testId="kpi-turn-success-rate"
              value={fmtPct(kpi.turnSuccessRate)}
              raw={rawValue(kpi.turnSuccessRate)}
              sub={`${t.subFailed} ${fmtInt(view.outcomes.failed)} · ${t.subAborted} ${fmtInt(
                view.outcomes.aborted,
              )} · ${t.subLimit} ${fmtInt(view.outcomes.limit)}`}
            />
            <Kpi
              label={t.kpiTurnP50}
              icon="clock"
              testId="kpi-turn-p50-ms"
              value={fmtMs(kpi.turnP50)}
              raw={rawValue(kpi.turnP50)}
              sub={
                <>
                  {subValue("kpi-turn-p90-ms", kpi.turnP90, `${t.subP90} ${fmtMs(kpi.turnP90)}`)} ·{" "}
                  {subValue("kpi-turn-max-ms", kpi.turnMax, `${t.subMax} ${fmtMs(kpi.turnMax)}`)}
                </>
              }
            />
            <Kpi
              label={t.kpiModelP50}
              icon="spark"
              testId="kpi-model-p50-ms"
              value={fmtMs(kpi.modelP50)}
              raw={rawValue(kpi.modelP50)}
              sub={
                <>
                  {subValue("kpi-model-p90-ms", kpi.modelP90, `${t.subP90} ${fmtMs(kpi.modelP90)}`)} ·{" "}
                  {subValue("kpi-model-samples", kpi.modelSamples, `${fmtInt(kpi.modelSamples)} ${t.subSamples}`)}
                </>
              }
            />
            <Kpi
              label={t.kpiToolFailRate}
              icon="alert"
              testId="kpi-tool-failure-rate"
              value={fmtPct(kpi.toolFailureRate)}
              raw={rawValue(kpi.toolFailureRate)}
              sub={
                <>
                  {subValue("kpi-tool-errors", kpi.toolErrors, `${t.subFailed} ${fmtInt(kpi.toolErrors)}`)} /{" "}
                  {subValue("kpi-tool-calls", kpi.toolCalls, `${t.subCalls} ${fmtInt(kpi.toolCalls)}`)}
                </>
              }
            />
            <Kpi
              label={t.kpiToolP90}
              icon="gauge"
              testId="kpi-tool-p90-ms"
              value={fmtMs(kpi.toolP90)}
              raw={rawValue(kpi.toolP90)}
              sub={
                <>
                  {subValue("kpi-tool-p50-ms", kpi.toolP50, `${t.subP50} ${fmtMs(kpi.toolP50)}`)} ·{" "}
                  {subValue("kpi-tool-max-ms", kpi.toolMax, `${t.subMax} ${fmtMs(kpi.toolMax)}`)}
                </>
              }
            />
            <Kpi
              label={t.kpiToolsPerTurn}
              icon="layers"
              testId="kpi-tools-per-turn"
              value={isFiniteNumber(kpi.toolsPerTurn) ? kpi.toolsPerTurn.toFixed(2) : t.dash}
              raw={rawValue(kpi.toolsPerTurn)}
              sub={subValue("kpi-chain-share", kpi.chainShare, `${t.subChainShare} ${fmtPct(kpi.chainShare)}`)}
            />
          </div>

          <nav className="ui-usage-nav" aria-label={t.title}>
            {[
              ["turns", t.navTurns],
              ["durations", t.navDurations],
              ["tools", t.navTools],
              ["behaviour", t.navBehaviour],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`ui-usage-nav-btn${activeSection === key ? " ui-usage-nav-btn-active" : ""}`}
                aria-current={activeSection === key ? "true" : undefined}
                onClick={() => scrollTo(key)}
              >
                {label}
              </button>
            ))}
          </nav>

          {turnSection}
          {durationSection}
          {toolSection}
          {behaviourSection}

        </div>
      </div>
    );
  };
}
