/** Daily usage summaries per app and for the whole tracked group, by local date. Pure TypeScript. */
import { localDateOf } from '../rewards/coins';
import type { ObservationInterval } from '../usage/types';
import { assignVisits, type VisitOptions } from '../usage/visits';

/** The package name used for the group row (all tracked apps together). */
export const GROUP = '*';

export type DailySummaryRow = {
  localDate: string;
  packageName: string;
  activeMs: number;
  visits: number;
  openings: number;
  /** Observed (non-gap) time on that date. Missing coverage is never read as zero usage. */
  coveredMs: number;
};

/** Splits [start, end) at local midnights, so a session across midnight is counted on both days. */
export function splitByLocalDay(start: number, end: number): { date: string; start: number; end: number }[] {
  const parts: { date: string; start: number; end: number }[] = [];
  let cursor = start;
  while (cursor < end) {
    const next = new Date(cursor);
    next.setHours(24, 0, 0, 0);
    const stop = Math.min(end, next.getTime());
    parts.push({ date: localDateOf(cursor), start: cursor, end: stop });
    cursor = stop;
  }
  return parts;
}

export function summarizeDays(
  intervals: readonly ObservationInterval[],
  options: VisitOptions = {},
): DailySummaryRow[] {
  const rows = new Map<string, DailySummaryRow>();
  const row = (localDate: string, packageName: string): DailySummaryRow => {
    const key = `${localDate}|${packageName}`;
    let r = rows.get(key);
    if (!r) {
      r = { localDate, packageName, activeMs: 0, visits: 0, openings: 0, coveredMs: 0 };
      rows.set(key, r);
    }
    return r;
  };

  for (const iv of intervals) {
    for (const part of splitByLocalDay(iv.start, iv.end)) {
      const length = part.end - part.start;
      const group = row(part.date, GROUP);
      if (iv.kind !== 'gap') group.coveredMs += length;
      if (iv.kind === 'use' && iv.packageName) {
        group.activeMs += length;
        row(part.date, iv.packageName).activeMs += length;
      }
    }
  }
  for (const visit of assignVisits(intervals, options).visits) {
    const date = localDateOf(visit.start);
    for (const r of [row(date, GROUP), row(date, visit.packageName)]) {
      r.visits += 1;
      r.openings += visit.isOpening ? 1 : 0;
    }
  }
  for (const r of rows.values()) r.coveredMs = rows.get(`${r.localDate}|${GROUP}`)?.coveredMs ?? 0;
  return [...rows.values()].sort(
    (a, b) => a.localDate.localeCompare(b.localDate) || a.packageName.localeCompare(b.packageName),
  );
}
