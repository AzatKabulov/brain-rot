/**
 * Day and week views of tracked use (PRODUCT_SPEC §5.10). Pure TypeScript.
 *
 * The rule that runs through all of it: missing observation is never zero. A day only counts toward an average or a
 * comparison when it was observed for the whole day, and incomplete days are marked rather than hidden.
 */
import { localDateOf } from '../rewards/coins';
import { GROUP, type DailySummaryRow } from './daily';

/** A day needs at least this share of its length observed to count (and a comparison needs `MIN_COMPLETE_DAYS`). */
export const MIN_DAY_COVERAGE = 0.8;
export const MIN_COMPLETE_DAYS = 5;

export type FocusDay = { date: string; focusMs: number; sessions: number; completedSessions: number };

export type DayStats = {
  date: string;
  /** Nothing could have been observed: before tracking began, or in the future. */
  untracked: boolean;
  activeMs: number;
  openings: number;
  visits: number;
  /** Observed (non-gap) time that day. */
  coveredMs: number;
  /** The observed share of the time that could have been observed (for today, of the time so far). */
  coverage: number;
  /** The whole day was observed well enough to count in averages and comparisons. */
  complete: boolean;
  focusMs: number;
  sessions: number;
  completedSessions: number;
};

/** Local midnight at the start of a `YYYY-MM-DD` date. */
export function dateStart(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

/** The `count` local dates ending at `endDate` (inclusive), oldest first. */
export function datesEndingAt(endDate: string, count: number): string[] {
  const end = dateStart(endDate);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(end);
    d.setDate(d.getDate() - (count - 1 - i));
    return localDateOf(d.getTime());
  });
}

export function buildDayStats(input: {
  dates: readonly string[];
  /** Summary rows for those dates; only the group rows (`*`) are used. */
  rows: readonly DailySummaryRow[];
  focus: readonly FocusDay[];
  now: number;
  /** When tracking began, or null if it has not. */
  trackingSince: number | null;
}): DayStats[] {
  const today = localDateOf(input.now);
  return input.dates.map((date) => {
    const start = dateStart(date);
    const next = new Date(start);
    next.setDate(next.getDate() + 1);
    const end = Math.min(next.getTime(), input.now);
    const observableStart = input.trackingSince === null ? Infinity : Math.max(start, input.trackingSince);
    const observable = end - observableStart;
    const group = input.rows.find((r) => r.localDate === date && r.packageName === GROUP);
    const focus = input.focus.find((f) => f.date === date);
    const untracked = !(observable > 0);
    const coveredMs = group?.coveredMs ?? 0;
    const coverage = untracked ? 0 : Math.min(1, coveredMs / observable);
    return {
      date,
      untracked,
      activeMs: group?.activeMs ?? 0,
      openings: group?.openings ?? 0,
      visits: group?.visits ?? 0,
      coveredMs,
      coverage,
      complete: !untracked && date !== today && observableStart === start && coverage >= MIN_DAY_COVERAGE,
      focusMs: focus?.focusMs ?? 0,
      sessions: focus?.sessions ?? 0,
      completedSessions: focus?.completedSessions ?? 0,
    };
  });
}

export type WeekSummary = {
  days: DayStats[];
  /** Days observed for the whole day: the only ones in the averages. */
  completeDays: number;
  avgActiveMs: number | null;
  avgOpenings: number | null;
  avgVisits: number | null;
  /** Focus counts every day, observed or not: focus is what you did, not what the phone saw. */
  focusMs: number;
  sessions: number;
  completedSessions: number;
};

export function summarizeWeek(days: readonly DayStats[]): WeekSummary {
  const complete = days.filter((d) => d.complete);
  const mean = (pick: (d: DayStats) => number) =>
    complete.length === 0 ? null : complete.reduce((n, d) => n + pick(d), 0) / complete.length;
  return {
    days: [...days],
    completeDays: complete.length,
    avgActiveMs: mean((d) => d.activeMs),
    avgOpenings: mean((d) => d.openings),
    avgVisits: mean((d) => d.visits),
    focusMs: days.reduce((n, d) => n + d.focusMs, 0),
    sessions: days.reduce((n, d) => n + d.sessions, 0),
    completedSessions: days.reduce((n, d) => n + d.completedSessions, 0),
  };
}

export type Comparison =
  | { kind: 'enough'; deltaMsPerDay: number; ratio: number | null; direction: 'less' | 'same' | 'more' }
  | { kind: 'not-enough'; need: number; current: number; previous: number };

/** A comparison with your own previous week, only when both weeks have enough fully observed days. */
export function compareWeeks(current: WeekSummary, previous: WeekSummary): Comparison {
  if (
    current.completeDays < MIN_COMPLETE_DAYS ||
    previous.completeDays < MIN_COMPLETE_DAYS ||
    current.avgActiveMs === null ||
    previous.avgActiveMs === null
  ) {
    return { kind: 'not-enough', need: MIN_COMPLETE_DAYS, current: current.completeDays, previous: previous.completeDays };
  }
  const delta = current.avgActiveMs - previous.avgActiveMs;
  const ratio = previous.avgActiveMs > 0 ? delta / previous.avgActiveMs : null;
  const small = Math.abs(delta) < 5 * 60_000 || (ratio !== null && Math.abs(ratio) < 0.05);
  return { kind: 'enough', deltaMsPerDay: delta, ratio, direction: small ? 'same' : delta < 0 ? 'less' : 'more' };
}

/** Encouraging and plain: no ranking, no praise or blame for a number. */
export function describeComparison(c: Comparison): string {
  if (c.kind === 'not-enough') {
    return `Not enough fully observed days yet to compare with the week before (${c.current} of ${c.need} needed this week, ${c.previous} of ${c.need} the week before).`;
  }
  if (c.direction === 'same') return 'About the same as the week before.';
  const minutes = Math.round(Math.abs(c.deltaMsPerDay) / 60_000);
  return c.direction === 'less'
    ? `About ${minutes} min a day less than the week before.`
    : `About ${minutes} min a day more than the week before.`;
}
