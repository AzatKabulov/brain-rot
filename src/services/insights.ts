/**
 * Day and week views of tracked use for the insights sheet (PRODUCT_SPEC §5.10), and the day-by-day data the plan
 * facts are built from. A day that was not observed well enough is marked, never counted as zero.
 */
import { listSettledSessionsSince } from '../data/repos/focus';
import { firstSummaryDate, loadIntervals, loadSummaries } from '../data/repos/usage';
import { GROUP, type DailySummaryRow } from '../domain/insights/daily';
import {
  buildDayStats,
  compareWeeks,
  dateStart,
  datesEndingAt,
  describeComparison,
  summarizeWeek,
  type Comparison,
  type DayStats,
  type FocusDay,
  type WeekSummary,
} from '../domain/insights/rollup';
import { windowTotals, WINDOWS, type Window } from '../domain/insights/windows';
import type { FocusSessionRecord } from '../domain/focus/session';
import { localDateOf } from '../domain/rewards/coins';
import type { ObservationInterval } from '../domain/usage/types';
import { usageDevice, type UsageDevice } from './devices';
import type { Deps } from './types';

/** Insights need this many checked days in the windows view; fewer than this and the view says so. */
export const MIN_WINDOW_DAYS = 5;

/** Settled focus sessions grouped by the local date they started on. */
export function focusByDay(sessions: readonly FocusSessionRecord[]): FocusDay[] {
  const days = new Map<string, FocusDay>();
  for (const s of sessions) {
    if (s.focusMs === null) continue;
    const date = localDateOf(s.startedAt);
    const day = days.get(date) ?? { date, focusMs: 0, sessions: 0, completedSessions: 0 };
    day.focusMs += s.focusMs;
    day.sessions += 1;
    day.completedSessions += s.endReason === 'completed' ? 1 : 0;
    days.set(date, day);
  }
  return [...days.values()];
}

export type Collected = {
  usage: UsageDevice;
  /** The local dates, oldest first, ending at the date asked for. */
  dates: string[];
  stats: DayStats[];
  /** Summary rows (group and per app) for those dates. */
  rows: DailySummaryRow[];
  /** When tracking began: the start of the first date with any summary. Null before anything was observed. */
  trackingSince: number | null;
};

/** The observed days ending at `endDate`, from whichever phone observes (this one, or the Android phone's copy). */
export async function collectDays(deps: Deps, endDate: string, count: number): Promise<Collected | null> {
  const usage = await usageDevice(deps);
  if (!usage) return null;
  const { db } = deps;
  const dates = datesEndingAt(endDate, count);
  const rows = await loadSummaries(db, usage.id, dates[0], endDate);
  const first = await firstSummaryDate(db, usage.id);
  const trackingSince = first ? dateStart(first) : null;
  const focus = focusByDay(await listSettledSessionsSince(db, dateStart(dates[0])));
  const stats = buildDayStats({ dates, rows, focus, now: deps.now(), trackingSince });
  return { usage, dates, stats, rows, trackingSince };
}

/** The stored observations that cover these dates, for the checking windows. */
export async function intervalsFor(deps: Deps, usage: UsageDevice, dates: readonly string[]): Promise<ObservationInterval[]> {
  if (dates.length === 0) return [];
  return loadIntervals(deps.db, usage.id, dateStart(dates[0]));
}

export type AppAverage = { packageName: string; avgMs: number; avgOpenings: number; share: number };
export type WindowAverage = { window: Window; avgMs: number };

export type InsightsData =
  | { available: false }
  | {
      available: true;
      /** The numbers come from another phone (the iPhone shows Android's). */
      fromAndroid: boolean;
      today: string;
      /** The last 14 days, oldest first, today last. */
      days: DayStats[];
      thisWeek: WeekSummary;
      previousWeek: WeekSummary;
      comparison: Comparison;
      comparisonText: string;
      /** Averages over this week's fully observed days; empty when there are none. */
      apps: AppAverage[];
      /** Average tracked time in each part of the day, or null when fewer than `MIN_WINDOW_DAYS` days could be read. */
      windows: WindowAverage[] | null;
      windowDays: number;
    };

export async function loadInsights(deps: Deps): Promise<InsightsData> {
  const now = deps.now();
  const today = localDateOf(now);
  const collected = await collectDays(deps, today, 14);
  if (!collected) return { available: false };

  const { stats, rows, usage } = collected;
  const thisWeek = summarizeWeek(stats.slice(7));
  const previousWeek = summarizeWeek(stats.slice(0, 7));
  const comparison = compareWeeks(thisWeek, previousWeek);

  const completeDates = thisWeek.days.filter((d) => d.complete).map((d) => d.date);
  const completeSet = new Set(completeDates);
  const perApp = new Map<string, { ms: number; openings: number }>();
  for (const r of rows) {
    if (r.packageName === GROUP || !completeSet.has(r.localDate)) continue;
    const current = perApp.get(r.packageName) ?? { ms: 0, openings: 0 };
    perApp.set(r.packageName, { ms: current.ms + r.activeMs, openings: current.openings + r.openings });
  }
  const groupMs = thisWeek.avgActiveMs ?? 0;
  const apps: AppAverage[] =
    completeDates.length === 0
      ? []
      : [...perApp.entries()]
          .map(([packageName, v]) => ({
            packageName,
            avgMs: v.ms / completeDates.length,
            avgOpenings: v.openings / completeDates.length,
            share: groupMs > 0 ? v.ms / completeDates.length / groupMs : 0,
          }))
          .filter((a) => a.avgMs > 0)
          .sort((a, b) => b.avgMs - a.avgMs || a.packageName.localeCompare(b.packageName));

  const intervals = await intervalsFor(deps, usage, completeDates);
  const totals = windowTotals(intervals, completeDates);
  const windows =
    totals.usableDates.length >= MIN_WINDOW_DAYS
      ? WINDOWS.map((window) => ({ window, avgMs: totals.totalMs[window] / totals.usableDates.length }))
      : null;

  return {
    available: true,
    fromAndroid: usage.remote,
    today,
    days: stats,
    thisWeek,
    previousWeek,
    comparison,
    comparisonText: describeComparison(comparison),
    apps,
    windows,
    windowDays: totals.usableDates.length,
  };
}
