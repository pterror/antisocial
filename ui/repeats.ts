/**
 * How something repeats: the part of iCalendar's RRULE (RFC 5545, 3.3.10) that events here are made
 * with. Its times of day hold where it is (`zone`, an IANA name), across clock changes too.
 */

/** Days are Monday 0 to Sunday 6; months 1 to 12. */
export interface Rule {
  every: "day" | "week" | "month" | "year";
  interval: number;
  /** Only on these; in a month, the `nth` of it, from its end where negative. */
  days: readonly { nth: number | null; day: number }[];
  month: number | null;
  /** The day of the month. */
  date: number | null;
}

const FREQ = { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" } as const;
const DAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

/** Null for a rule with a part not known here, which would be drawn as something it isn't. */
export function readRule(text: string): Rule | null {
  const rule: { -readonly [K in keyof Rule]: Rule[K] } = { every: "day", interval: 1, days: [], month: null, date: null };
  let every = false;
  for (const part of text.replace(/^RRULE:/, "").split(";")) {
    const [name = "", value = ""] = part.split("=");
    const n = Number(value);
    if (name === "FREQ" && Object.hasOwn(FREQ, value)) {
      rule.every = FREQ[value as keyof typeof FREQ];
      every = true;
    } else if (name === "INTERVAL" && Number.isInteger(n) && n > 0) rule.interval = n;
    else if (name === "BYMONTH" && Number.isInteger(n) && n >= 1 && n <= 12) rule.month = n;
    else if (name === "BYMONTHDAY" && Number.isInteger(n) && n >= 1 && n <= 31) rule.date = n;
    else if (name === "BYDAY") {
      const days = value.split(",").map((d) => {
        const m = /^([+-]?\d)?([A-Z]{2})$/.exec(d);
        return { nth: m?.[1] === undefined ? null : Number(m[1]), day: DAY_CODES.indexOf(m?.[2] ?? "") };
      });
      if (days.some((d) => d.day < 0 || d.nth === 0)) return null;
      rule.days = days.sort((a, b) => a.day - b.day);
    } else if (name !== "WKST") return null;
  }
  return every ? rule : null;
}

export function writeRule(r: Rule): string {
  const freq = Object.entries(FREQ).find(([, every]) => every === r.every)?.[0] ?? "";
  return [
    `FREQ=${freq}`,
    ...(r.interval === 1 ? [] : [`INTERVAL=${String(r.interval)}`]),
    ...(r.month === null ? [] : [`BYMONTH=${String(r.month)}`]),
    ...(r.date === null ? [] : [`BYMONTHDAY=${String(r.date)}`]),
    ...(r.days.length === 0 ? [] : [`BYDAY=${r.days.map((d) => `${d.nth === null ? "" : String(d.nth)}${DAY_CODES[d.day] ?? ""}`).join(",")}`]),
  ].join(";");
}

const DAY = 86_400_000;
const formats = new Map<string, Intl.DateTimeFormat>();

/** What clocks in a zone say at a time, as the time UTC's would say that; both in ms. */
function clockIn(zone: string, at: number): number {
  let f = formats.get(zone);
  if (f === undefined) formats.set(zone, (f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })));
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year ?? 0, (p.month ?? 1) - 1, p.day, p.hour, p.minute, p.second);
}

/** When clocks in a zone say that. */
function atClock(zone: string, clock: number): number {
  const near = clock - (clockIn(zone, clock) - clock);
  return clock - (clockIn(zone, near) - near);
}

/** Monday 0 to Sunday 6, of a day given as its midnight in UTC. */
const weekday = (day: number): number => (new Date(day).getUTCDay() + 6) % 7;

/** Rules that never come (February 30) end the search rather than run on. */
const MOST = 20_000;

/** The days a rule names from `first` on, in order, each as its midnight in UTC. */
function* daysOf(r: Rule, first: number): Generator<number> {
  const f = new Date(first);
  const [y, m, d] = [f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate()];
  const inMonth = (year: number, month: number): number[] => {
    const start = Date.UTC(year, month, 1);
    const length = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    if (r.days.length === 0) return (r.date ?? d) <= length ? [start + ((r.date ?? d) - 1) * DAY] : [];
    const on = Array.from({ length }, (_, i) => start + i * DAY);
    return on.filter((x, i) => r.days.some((c) => c.day === weekday(x) && (c.nth === null || (c.nth > 0 ? Math.floor(i / 7) + 1 === c.nth : Math.floor((length - 1 - i) / 7) + 1 === -c.nth))));
  };
  for (let i = 0; i < MOST; i++) {
    const n = i * r.interval;
    const days =
      r.every === "day" ? [first + n * DAY].filter((x) => r.days.length === 0 || r.days.some((c) => c.day === weekday(x)))
      : r.every === "week" ? (r.days.length === 0 ? [{ day: weekday(first) }] : r.days).map((c) => first + (n * 7 + c.day - weekday(first)) * DAY)
      : r.every === "month" ? inMonth(new Date(Date.UTC(y, m + n, 1)).getUTCFullYear(), (m + n) % 12)
      : inMonth(y + n, r.month === null ? m : r.month - 1);
    for (const day of days) if (day >= first) yield day;
  }
}

export interface Repeating {
  /** The first time, in ms. */
  start: number;
  end: number;
  rule: Rule | null;
  /** When it has stopped repeating, in ms; null for never. */
  last: number | null;
  zone: string;
}

/** The time it's at now or next: the first that hasn't ended by `now`, or its last where all have. */
export function occurrenceOf(e: Repeating, now: number): { start: number; end: number } {
  const length = e.end - e.start;
  if (e.rule === null) return { start: e.start, end: e.end };
  const clock = clockIn(e.zone, e.start);
  const first = Math.floor(clock / DAY) * DAY;
  let at = e.start;
  let passed: number | null = null;
  for (const day of daysOf(e.rule, first)) {
    // No zone is a day from UTC, so one this long ago is over without working out just when it was.
    if (day + length + 3 * DAY < now) {
      passed = day;
      continue;
    }
    const start = atClock(e.zone, day + (clock - first));
    if (e.last !== null && start > e.last) break;
    at = start;
    passed = null;
    if (start + length > now) break;
  }
  if (passed !== null) at = atClock(e.zone, passed + (clock - first));
  if (e.last !== null && at > e.last) return occurrenceOf(e, e.last - length);
  return { start: at, end: at + length };
}

/** The ways offered to make something repeat, each worded from its first day. */
export const REPEATS = ["once", "weekly", "biweekly", "monthly", "yearly", "weekdays"] as const;
export type RepeatChoice = (typeof REPEATS)[number];

/** A choice as a rule from the first time, or null for none. */
export function ruleOf(choice: RepeatChoice, start: number, zone: string): Rule | null {
  const day = Math.floor(clockIn(zone, start) / DAY) * DAY;
  const d = new Date(day);
  const base = { interval: 1, days: [], month: null, date: null };
  switch (choice) {
    case "once":
      return null;
    case "weekly":
      return { ...base, every: "week", days: [{ nth: null, day: weekday(day) }] };
    case "biweekly":
      return { ...base, every: "week", interval: 2, days: [{ nth: null, day: weekday(day) }] };
    case "monthly":
      return { ...base, every: "month", days: [{ nth: Math.ceil(d.getUTCDate() / 7), day: weekday(day) }] };
    case "yearly":
      return { ...base, every: "year", month: d.getUTCMonth() + 1, date: d.getUTCDate() };
    case "weekdays":
      return { ...base, every: "week", days: [0, 1, 2, 3, 4].map((x) => ({ nth: null, day: x })) };
  }
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const NTH = ["first", "second", "third", "fourth", "fifth"];

export function ruleWords(r: Rule): string {
  const days = r.days.map((d) => DAYS[d.day] ?? "").join(", ");
  const every = (unit: string) => (r.interval === 2 ? `Every other ${unit}` : `Every ${String(r.interval)} ${unit}s`);
  switch (r.every) {
    case "day":
      return days !== "" ? `Every ${days}` : r.interval === 1 ? "Daily" : every("day");
    case "week":
      if (r.interval === 1) return r.days.map((d) => d.day).join() === "0,1,2,3,4" ? "Every weekday (Monday to Friday)" : days === "" ? "Weekly" : `Weekly on ${days}`;
      return r.interval === 2 && days !== "" ? `Every other ${days}` : `${every("week")}${days === "" ? "" : ` on ${days}`}`;
    case "month": {
      const nth = r.days[0]?.nth ?? null;
      const on = days === "" ? (r.date === null ? "" : ` on day ${String(r.date)}`) : nth === null ? ` on ${days}` : ` on the ${nth < 0 ? "last" : (NTH[nth - 1] ?? "")} ${days}`;
      return `${r.interval === 1 ? "Monthly" : every("month")}${on}`;
    }
    case "year":
      return `${r.interval === 1 ? "Annually" : every("year")}${r.month === null || r.date === null ? "" : ` on ${MONTHS[r.month - 1] ?? ""} ${String(r.date)}`}`;
  }
}
