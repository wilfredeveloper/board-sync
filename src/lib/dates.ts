const DAY_MS = 86_400_000;

export const isDateOnly = (v: string) => v.length === 10;

function safeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone }).format(new Date());
    return timeZone;
  } catch {
    return "UTC";
  }
}

/** Calendar day YYYY-MM-DD of an instant in the board's time zone. Date-only values stay as written. */
export function zonedDay(v: string | number, timeZone: string): string {
  if (typeof v === "string" && isDateOnly(v)) return v;
  const ms = typeof v === "number" ? v : Date.parse(v);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: safeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY_MS);
}

export function formatWhen(v: string, timeZone: string, short = false): string {
  const zone = safeZone(timeZone);
  if (isDateOnly(v)) {
    const ms = Date.parse(v + "T00:00:00Z");
    return new Intl.DateTimeFormat("en-GB", {
      weekday: short ? undefined : "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(ms);
  }
  const formatted = new Intl.DateTimeFormat("en-GB", {
    weekday: short ? undefined : "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: zone,
  }).format(Date.parse(v));
  return `${formatted} ${zone}`;
}

export function deadlineInstant(v: string, timeZone: string): number {
  if (!isDateOnly(v)) return Date.parse(v);
  // End of that calendar day in the board zone: walk forward from UTC midnight until the zone day changes.
  const zone = safeZone(timeZone);
  let ms = Date.parse(v + "T00:00:00Z") + 36 * 3600_000;
  while (zonedDay(ms, zone) > v) ms -= 60_000;
  while (zonedDay(ms + 60_000, zone) === v) ms += 60_000;
  return ms + 59_999;
}

export function eventInstant(v: string, timeZone: string): number {
  if (!isDateOnly(v)) return Date.parse(v);
  const zone = safeZone(timeZone);
  let ms = Date.parse(v + "T00:00:00Z") - 14 * 3600_000;
  while (zonedDay(ms, zone) < v) ms += 60_000;
  return ms;
}

export type DeadlineTone = "overdue" | "soon" | "upcoming" | "later";

export interface DeadlineState {
  tone: DeadlineTone;
  label: string;
  days: number;
}

export const DUE_SOON_DAYS = 3;

export function deadlineState(v: string, now: number, timeZone: string): DeadlineState {
  const days = dayDiff(zonedDay(now, timeZone), zonedDay(v, timeZone));
  const passed = now > deadlineInstant(v, timeZone);
  if (passed) {
    const late = Math.max(0, -days);
    return { tone: "overdue", days, label: late === 0 ? "Overdue (today)" : `Overdue by ${late} day${late === 1 ? "" : "s"}` };
  }
  if (days === 0) return { tone: "soon", days, label: isDateOnly(v) ? "Due today" : `Due today, ${timeOnly(v, timeZone)}` };
  if (days === 1) return { tone: "soon", days, label: "Due tomorrow" };
  if (days <= DUE_SOON_DAYS) return { tone: "soon", days, label: `Due in ${days} days` };
  if (days <= 14) return { tone: "upcoming", days, label: `In ${days} days` };
  return { tone: "later", days, label: `In ${days} days` };
}

function timeOnly(v: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: safeZone(timeZone),
  }).format(Date.parse(v));
}

export function relativeTime(v: string, now: number, timeZone: string): string {
  if (isDateOnly(v)) {
    const d = dayDiff(v, zonedDay(now, timeZone));
    if (d === 0) return "today";
    if (d === 1) return "yesterday";
    return d > 0 ? `${d} days ago` : `in ${-d} days`;
  }
  const s = Math.round((now - Date.parse(v)) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

export function nowIso(): string {
  return new Date().toISOString();
}
