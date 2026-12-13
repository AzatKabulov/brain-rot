/**
 * Retention: keeps about a week of observation intervals. Before old ones are deleted, the engine's settled state
 * at the cut is saved as a snapshot, so the brain's long-term build-up carries on exactly as if nothing was deleted.
 */
import { CONDITION_VERSION } from '../domain/condition/engine';
import { lastPlannedEnd } from '../domain/focus/session';
import { assignVisits } from '../domain/usage/visits';
import { getMeta, setMeta } from '../data/repos/basics';
import { listSessionsSince } from '../data/repos/focus';
import { deleteSnapshotsBefore, pruneIntervalsBefore, saveSnapshot } from '../data/repos/usage';
import type { Db } from '../data/db';
import { buildEngine } from './condition';

export const KEEP_INTERVALS_MS = 7 * 24 * 60 * 60 * 1000;
const PRUNE_EVERY_MS = 12 * 60 * 60 * 1000;

export type PruneResult = { ran: boolean; boundary: number | null; removed: number };

export async function pruneOldHistory(db: Db, deviceId: string, now: number, force = false): Promise<PruneResult> {
  const last = Number((await getMeta(db, 'last_prune_at')) ?? 0);
  if (!force && now - last < PRUNE_EVERY_MS) return { ran: false, boundary: null, removed: 0 };

  const built = await buildEngine(db, deviceId);
  if (!built) return { ran: false, boundary: null, removed: 0 };

  // A settled cut: the start of a tracked visit or of an unobserved gap, not inside a focus session. We cut at the
  // last such moment that is at or before the keep window, so everything newer than the window is kept whole.
  const keepFrom = now - KEEP_INTERVALS_MS;
  const visitStarts = new Set(assignVisits(built.intervals).visits.map((v) => v.start));
  const sessions = await listSessionsSince(db, built.rangeStart);
  const insideSession = (t: number) => sessions.some((s) => s.startedAt < t && t < (s.endedAt ?? lastPlannedEnd(s)));
  const boundary = built.intervals
    .filter(
      (iv, i) =>
        i > 0 &&
        iv.start <= keepFrom &&
        (iv.kind === 'gap' || (iv.kind === 'use' && visitStarts.has(iv.start))) &&
        !insideSession(iv.start),
    )
    .pop()?.start;

  if (boundary === undefined) {
    await setMeta(db, 'last_prune_at', String(now));
    return { ran: true, boundary: null, removed: 0 };
  }
  const state = built.engine.stateAt(boundary);
  let removed = 0;
  await db.transaction(async (tx) => {
    await saveSnapshot(tx, deviceId, {
      at: boundary,
      engineVersion: CONDITION_VERSION,
      fog: state.fog,
      buildup: state.buildup,
    });
    removed = await pruneIntervalsBefore(tx, deviceId, boundary);
    await deleteSnapshotsBefore(tx, deviceId, boundary);
    await setMeta(tx, 'last_prune_at', String(now));
  });
  return { ran: true, boundary, removed };
}
