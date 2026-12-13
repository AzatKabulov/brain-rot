/**
 * When in the day tracked use happens: the "checking windows". Only whole days that the stored observations fully
 * cover are used; a day the observations do not reach is skipped, never counted as zero.
 */
import type { ObservationInterval } from '../usage/types';
import { dateStart } from './rollup';

export const WINDOWS = ['morning', 'afternoon', 'evening', 'late_night'] as const;
export type Window = (typeof WINDOWS)[number];

export const WINDOW_LABELS: Record<Window, string> = {
  morning: 'Morning (06:00–12:00)',
  afternoon: 'Afternoon (12:00–18:00)',
  evening: 'Evening (18:00–23:00)',
  late_night: 'Late night (23:00–06:00)',
};

export function windowOfHour(hour: number): Window {
  if (hour >= 6 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 23) return 'evening';
  return 'late_night';
}

export type WindowTotals = {
  /** Tracked milliseconds per window, summed over the usable dates. */
  totalMs: Record<Window, number>;
  /** The dates whose whole 24 hours lie inside the stored observations. */
  usableDates: string[];
};

export function windowTotals(intervals: readonly ObservationInterval[], dates: readonly string[]): WindowTotals {
  const totalMs: Record<Window, number> = { morning: 0, afternoon: 0, evening: 0, late_night: 0 };
  if (intervals.length === 0) return { totalMs, usableDates: [] };
  const rangeStart = intervals[0].start;
  const rangeEnd = intervals[intervals.length - 1].end;

  const usable = new Map<string, number>();
  for (const date of dates) {
    const start = dateStart(date);
    const next = new Date(start);
    next.setDate(next.getDate() + 1);
    if (start >= rangeStart && next.getTime() <= rangeEnd) usable.set(date, start);
  }
  if (usable.size === 0) return { totalMs, usableDates: [] };

  const bounds = [...usable.entries()].map(([, start]) => {
    const next = new Date(start);
    next.setDate(next.getDate() + 1);
    return { start, end: next.getTime() };
  });
  for (const iv of intervals) {
    if (iv.kind !== 'use') continue;
    for (const day of bounds) {
      const from = Math.max(iv.start, day.start);
      const to = Math.min(iv.end, day.end);
      if (to <= from) continue;
      // Walk hour by hour so the split follows the local clock, daylight saving included.
      let cursor = from;
      while (cursor < to) {
        const hour = new Date(cursor);
        const top = new Date(cursor);
        top.setMinutes(60, 0, 0);
        const stop = Math.min(to, top.getTime());
        totalMs[windowOfHour(hour.getHours())] += stop - cursor;
        cursor = stop;
      }
    }
  }
  return { totalMs, usableDates: [...usable.keys()] };
}
