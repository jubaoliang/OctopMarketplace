/** Display formatting helpers. Pure functions, no React, no DOM. */

/** Raw number for `data-value` / `data-*` attributes; "" when not applicable. */
export function rawValue(value) {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

export function fmtInt(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n).toLocaleString("en-US") : "—";
}

export function fmtMs(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  let minutes = Math.floor(ms / 60000);
  let seconds = Math.round((ms - minutes * 60000) / 1000);
  if (seconds === 60) {
    minutes += 1;
    seconds = 0;
  }
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

/** rate is a 0..1 fraction; null renders as an em dash. */
export function fmtPct(rate) {
  if (typeof rate !== "number" || !Number.isFinite(rate)) return "—";
  return `${(rate * 100).toFixed(1)}%`;
}

function timeParts(seconds, timezone) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const options = {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  };
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat("en-GB", { timeZone: timezone || "UTC", ...options });
  } catch (err) {
    formatter = new Intl.DateTimeFormat("en-GB", options);
  }
  const parts = formatter.formatToParts(new Date(seconds * 1000));
  const map = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  if (!map.month || !map.day || !map.hour || !map.minute) return null;
  return map;
}

/** `MM-DD HH:MM` in the server timezone. */
export function fmtDateTime(ts, timezone) {
  const parts = timeParts(Number(ts), timezone);
  if (!parts) return "—";
  return `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** `MM-DD HH:MM:SS` in the server timezone. */
export function fmtDateTimeSec(ts, timezone) {
  const parts = timeParts(Number(ts), timezone);
  if (!parts || !parts.second) return "—";
  return `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

/** One-line preview of tool arguments / result text for dense rows. */
export function fmtPreview(text, max = 120) {
  if (typeof text !== "string") return "";
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, Math.max(0, max - 1))}…`;
}

export function firstLine(text, max = 160) {
  if (typeof text !== "string" || !text) return "";
  const line = text.split("\n")[0];
  return fmtPreview(line, max);
}

export function fmtHour(hour) {
  if (!Number.isFinite(hour)) return "—";
  return `${String(hour).padStart(2, "0")}:00`;
}
