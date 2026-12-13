/**
 * Builds the facts a plan is made from (PRODUCT_SPEC §5.9). Everything the model sees is computed here, from days the
 * phone observed properly. A day with missing observation is left out, never counted as zero, and there is no plan at
 * all until seven days qualify.
 */
import { displayName } from '../catalog/catalog';
import { GROUP, type DailySummaryRow } from '../insights/daily';
import type { DayStats } from '../insights/rollup';
import { windowTotals, WINDOWS } from '../insights/windows';
import type { ObservationInterval } from '../usage/types';
import { PLAN_DAYS, PlanFactsV1 } from './plan-schema';

const MIN = 60_000;
/** Windows are only reported when this many of the days could be read for them. */
const MIN_WINDOW_DATES = 5;
const MAX_APPS = 5;

export type FeedbackSummary = { useful: number; tooHard: number; tooHardActivityIds: string[] };

export type FactsInput = {
  /** Candidate days, oldest first, ending yesterday: the last two weeks is plenty. */
  days: readonly DayStats[];
  /** Per-app summary rows for those days (group rows are ignored). */
  appRows: readonly DailySummaryRow[];
  /** Stored observations, for the checking windows. */
  intervals: readonly ObservationInterval[];
  /** Names the phone gave its apps, falling back to the starter catalog. */
  names: ReadonlyMap<string, string>;
  feedback: FeedbackSummary;
};

export type FactsResult =
  | { ok: true; facts: PlanFactsV1 }
  /** Not enough fully observed days yet. */
  | { ok: false; observedDays: number; needed: number };

/** A name from the device is untrusted text: keep letters, digits, and a few marks, and cap its length. */
export function cleanName(name: string): string {
  const cleaned = name
    .normalize('NFKC')
    .replace(/\s+/g, ' ') // line breaks become spaces first, so words never run together
    .replace(/[^\p{L}\p{N} .&'+_-]/gu, '')
    .replace(/ +/g, ' ')
    .trim()
    .slice(0, 40)
    .trim();
  return cleaned || 'An app';
}

const round = (n: number) => Math.round(n);

export function buildFacts(input: FactsInput): FactsResult {
  const complete = input.days.filter((d) => d.complete);
  if (complete.length < PLAN_DAYS) return { ok: false, observedDays: complete.length, needed: PLAN_DAYS };
  const days = complete.slice(-PLAN_DAYS);
  const dates = days.map((d) => d.date);
  const dateSet = new Set(dates);

  // Per app, summed over the seven observed days.
  const perApp = new Map<string, { ms: number; openings: number }>();
  for (const r of input.appRows) {
    if (r.packageName === GROUP || !dateSet.has(r.localDate)) continue;
    const name = cleanName(displayName(r.packageName, input.names));
    const current = perApp.get(name) ?? { ms: 0, openings: 0 };
    perApp.set(name, { ms: current.ms + r.activeMs, openings: current.openings + r.openings });
  }
  const ranked = [...perApp.entries()]
    .map(([name, v]) => ({ name, ...v }))
    .filter((a) => a.ms > 0)
    .sort((a, b) => b.ms - a.ms || a.name.localeCompare(b.name));
  const apps = ranked
    .slice(0, MAX_APPS)
    .map((a) => ({ name: a.name, avgMinutes: round(a.ms / PLAN_DAYS / MIN), avgOpenings: round(a.openings / PLAN_DAYS) }));

  // Checking windows, only from days the stored observations fully cover.
  const w = windowTotals(input.intervals, dates);
  const windows =
    w.usableDates.length >= MIN_WINDOW_DATES
      ? WINDOWS.map((window) => ({ window, avgMinutes: round(w.totalMs[window] / w.usableDates.length / MIN) }))
      : [];

  const totalMs = days.reduce((n, d) => n + d.activeMs, 0);
  const sessions = days.reduce((n, d) => n + d.sessions, 0);
  const focusMs = days.reduce((n, d) => n + d.focusMs, 0);
  const top = ranked[0];

  const facts: PlanFactsV1 = {
    version: 1,
    observedDays: PLAN_DAYS,
    days: days.map((d) => ({
      date: d.date,
      trackedMinutes: round(d.activeMs / MIN),
      openings: d.openings,
      focusMinutes: round(d.focusMs / MIN),
    })),
    metrics: {
      avg_tracked_minutes: round(totalMs / PLAN_DAYS / MIN),
      avg_openings: round(days.reduce((n, d) => n + d.openings, 0) / PLAN_DAYS),
      avg_visits: round(days.reduce((n, d) => n + d.visits, 0) / PLAN_DAYS),
      top_app_minutes: top ? round(top.ms / PLAN_DAYS / MIN) : null,
      top_app_share_percent: top && totalMs > 0 ? round((100 * top.ms) / totalMs) : null,
      peak_window_minutes: windows.length > 0 ? Math.max(...windows.map((x) => x.avgMinutes)) : null,
      late_night_minutes: windows.find((x) => x.window === 'late_night')?.avgMinutes ?? null,
      focus_sessions: sessions,
      focus_minutes: round(focusMs / MIN),
      observed_days: PLAN_DAYS,
    },
    apps,
    windows,
    focus: {
      sessions,
      completedSessions: days.reduce((n, d) => n + d.completedSessions, 0),
      minutes: round(focusMs / MIN),
    },
    feedback: {
      useful: input.feedback.useful,
      tooHard: input.feedback.tooHard,
      tooHardActivityIds: [...new Set(input.feedback.tooHardActivityIds)].slice(0, 10),
    },
  };
  // The facts must satisfy their own contract, or the function will refuse them.
  return { ok: true, facts: PlanFactsV1.parse(facts) };
}
