import type { AppUsage, ObservationInterval, Visit, VisitInterval } from './types';

export type VisitOptions = {
  /** An interruption of the same app up to this long continues the visit (proposed 10 s; Phase 1 evidence confirms it). */
  mergeToleranceMs?: number;
  /** A visit becomes an opening once its foreground time reaches this long (decided: 60 s). */
  openingMs?: number;
};

export const DEFAULT_MERGE_TOLERANCE_MS = 10_000;
export const DEFAULT_OPENING_MS = 60_000;

export type VisitAssignment = {
  intervals: VisitInterval[];
  visits: Visit[];
  perApp: Record<string, AppUsage>;
};

/**
 * Groups `use` intervals into visits, deterministically, from the whole interval list.
 *
 * A visit continues across a short interruption only if it is the same app, the break is within the
 * tolerance, no other tracked app was used meanwhile, and no unobserved gap lies between. The visit id is
 * `package@firstStart`, so it stays the same however the intervals were ingested.
 */
export function assignVisits(intervals: readonly ObservationInterval[], options: VisitOptions = {}): VisitAssignment {
  const tolerance = options.mergeToleranceMs ?? DEFAULT_MERGE_TOLERANCE_MS;
  const openingMs = options.openingMs ?? DEFAULT_OPENING_MS;

  const out: VisitInterval[] = [];
  const visits: Visit[] = [];
  let current: Visit | null = null;
  let gapSince = false;

  for (const iv of intervals) {
    if (iv.kind === 'gap') {
      gapSince = true;
      out.push({ ...iv });
      continue;
    }
    if (iv.kind !== 'use' || !iv.packageName) {
      out.push({ ...iv });
      continue;
    }
    const continues =
      current !== null && current.packageName === iv.packageName && !gapSince && iv.start - current.end <= tolerance;
    if (continues && current) {
      current.end = iv.end;
      current.activeMs += iv.end - iv.start;
    } else {
      current = {
        id: `${iv.packageName}@${iv.start}`,
        packageName: iv.packageName,
        start: iv.start,
        end: iv.end,
        activeMs: iv.end - iv.start,
        isOpening: false,
      };
      visits.push(current);
    }
    gapSince = false;
    out.push({ ...iv, visit: current.id });
  }

  const perApp: Record<string, AppUsage> = {};
  for (const visit of visits) {
    visit.isOpening = visit.activeMs >= openingMs;
    const app = (perApp[visit.packageName] ??= { activeMs: 0, visits: 0, openings: 0 });
    app.activeMs += visit.activeMs;
    app.visits += 1;
    app.openings += visit.isOpening ? 1 : 0;
  }
  return { intervals: out, visits, perApp };
}
