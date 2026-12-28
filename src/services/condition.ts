/** Builds the condition engine from stored data and reads the brain's state. */
import {
  CONDITION_V2,
  CONDITION_VERSION,
  Engine,
  type EngineInterval,
  type EngineParams,
} from '../domain/condition/engine';
import { stateFor, type BrainState } from '../domain/condition/curve';
import { projectedMs as sumProjected, projectTimeline, type ProjectedSpan } from '../domain/condition/projection';
import { resolveOverlaps } from '../domain/focus/overlap';
import { lastPlannedEnd, toEngineSession } from '../domain/focus/session';
import { assignVisits } from '../domain/usage/visits';
import type { ObservationInterval } from '../domain/usage/types';
import type { Db } from '../data/db';
import { listSessionsSince } from '../data/repos/focus';
import { latestSnapshot, loadIntervals } from '../data/repos/usage';

export { CONDITION_VERSION };

/**
 * A timer-based session waits this long for Android's observations to arrive. After that it is settled as timer-based
 * and its time counts as unobserved, so it is no longer projected as rest (the brain never credits unobserved time).
 */
export const PROJECTION_WINDOW_MS = 24 * 60 * 60 * 1000;

export type BuildOptions = {
  now?: number;
  /** Show timer-based focus after the observations end as projected rest (the iPhone, whose usage comes from Android). */
  project?: boolean;
};

export type BuiltEngine = {
  engine: Engine;
  /** The real observations the engine runs over, contiguous. */
  intervals: ObservationInterval[];
  rangeStart: number;
  /** Where real observations end. */
  coverageEnd: number;
  /** Where the engine's timeline ends: coverage, plus any projected tail. */
  rangeEnd: number;
  /** Projected rest in the tail, in milliseconds. */
  projectedMs: number;
  /** True when synced data had a hole or an overlap that had to be bridged conservatively with a gap. */
  repaired: boolean;
  /** True once at least one non-gap observation or settled snapshot exists for this device. */
  hasObserved: boolean;
};

/**
 * Makes stored intervals one contiguous sequence. A hole (data that has not arrived yet) becomes a gap, which freezes
 * the brain rather than inventing rest; an overlap is clipped. Both only happen transiently on a device that is
 * mid-way through pulling another device's observations.
 */
function contiguous(
  stored: readonly ObservationInterval[],
  from: number | undefined,
): { intervals: ObservationInterval[]; repaired: boolean } {
  const out: ObservationInterval[] = [];
  let repaired = false;
  let cursor = from ?? stored[0].start;
  for (const iv of stored) {
    let next = iv;
    if (iv.start > cursor) {
      out.push({ start: cursor, end: iv.start, kind: 'gap' });
      repaired = true;
    } else if (iv.start < cursor) {
      if (iv.end <= cursor) continue;
      next = { ...iv, start: cursor };
      repaired = true;
    }
    out.push(next);
    cursor = next.end;
  }
  return { intervals: out, repaired };
}

/** The engine over everything stored for a device, or null when nothing has been observed yet. */
export async function buildEngine(
  db: Db,
  deviceId: string,
  params: EngineParams = CONDITION_V2,
  options: BuildOptions = {},
): Promise<BuiltEngine | null> {
  // The newest snapshot already holds the effect of everything before it, so start there.
  const snapshot = await latestSnapshot(db, deviceId);
  const stored = await loadIntervals(db, deviceId, snapshot?.at ?? 0);
  if (stored.length === 0) return null;
  const { intervals, repaired } = contiguous(stored, snapshot?.at);
  const rangeStart = intervals[0].start;
  const coverageEnd = intervals[intervals.length - 1].end;

  const sessions = await listSessionsSince(db, rangeStart);
  let tail: EngineInterval[] = [];
  if (options.project && options.now !== undefined) {
    const now = options.now;
    const spans: ProjectedSpan[] = sessions
      .filter((s) => s.basis === 'timer')
      .map((s) => ({ start: s.startedAt, end: s.endedAt ?? Math.min(lastPlannedEnd(s), now) }))
      .filter((span) => now - span.end < PROJECTION_WINDOW_MS);
    tail = projectTimeline(coverageEnd, now, spans);
  }
  const rangeEnd = tail.length > 0 ? tail[tail.length - 1].end : coverageEnd;

  const timeline: EngineInterval[] = [
    ...assignVisits(intervals).intervals.map((iv) => ({
      start: iv.start,
      end: iv.end,
      kind: iv.kind,
      visit: iv.visit,
    })),
    ...tail,
  ];
  const inputs = resolveOverlaps(
    sessions
      .filter((s) => s.startedAt >= rangeStart && s.startedAt < rangeEnd)
      .map((s) => toEngineSession(s, rangeEnd)),
  );
  const engine = new Engine(
    params,
    timeline,
    inputs,
    snapshot ? { fog: snapshot.fog, buildup: snapshot.buildup } : undefined,
  );
  return {
    engine,
    intervals,
    rangeStart,
    coverageEnd,
    rangeEnd,
    projectedMs: sumProjected(tail),
    repaired,
    hasObserved: snapshot !== null || intervals.some((i) => i.kind !== 'gap'),
  };
}

export type BrainReading = {
  fog: number;
  buildup: number;
  /** 0–100. */
  condition: number;
  state: BrainState;
  /** The moment the reading describes: now, or the last known instant if that is earlier. */
  asOf: number;
  /** How far real observations reach, or null before anything has been observed. */
  coveredUntil: number | null;
  /** True when the reading includes projected recovery that real observations have not confirmed yet. */
  projected: boolean;
  /** True once at least one non-gap observation or settled snapshot exists. */
  hasObserved: boolean;
  intervals: ObservationInterval[];
};

export async function readBrain(
  db: Db,
  deviceId: string,
  now: number,
  params: EngineParams = CONDITION_V2,
  options: Omit<BuildOptions, 'now'> = {},
): Promise<BrainReading> {
  const built = await buildEngine(db, deviceId, params, { ...options, now });
  if (!built) {
    return {
      fog: 0,
      buildup: 0,
      condition: 100,
      state: 'thriving',
      asOf: now,
      coveredUntil: null,
      projected: false,
      hasObserved: false,
      intervals: [],
    };
  }
  const asOf = Math.min(now, built.rangeEnd);
  const { fog, buildup } = built.engine.stateAt(asOf);
  const condition = 100 * 0.5 ** (Math.max(fog + buildup, 0) / params.halvingLoad);
  return {
    fog,
    buildup,
    condition,
    state: stateFor(condition),
    asOf,
    coveredUntil: built.coverageEnd,
    projected: built.projectedMs > 0 && asOf > built.coverageEnd,
    hasObserved: built.hasObserved,
    intervals: built.intervals,
  };
}
