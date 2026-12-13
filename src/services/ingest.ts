/**
 * Ingestion: reads new usage events, turns them into observation intervals, and stores them with the saved
 * normalizer state, so the next run continues exactly where this one stopped.
 *
 * Runs on app open, from the periodic background job, and at the end of a focus session. Re-running over the
 * same time never duplicates anything: the cursor only moves forward.
 */
import { summarizeDays } from '../domain/insights/daily';
import { localDateOf } from '../domain/rewards/coins';
import { EMPTY_STATE, normalizeUsage } from '../domain/usage/normalize';
import type { ObservationInterval } from '../domain/usage/types';
import { writeLog } from '../data/repos/basics';
import {
  appendIntervals,
  getCursor,
  loadIntervals,
  replaceSummariesFrom,
  saveCursor,
  trackedSelection,
} from '../data/repos/usage';
import { createQueue } from './mutex';
import { pruneOldHistory } from './retention';
import type { Deps } from './types';

/**
 * How far back Android keeps events. When the app was away for longer, the span beyond this became unknowable
 * and is recorded as a gap, never as rest. Phase 1 evidence (U16) measures the real value; this is the safe guess.
 */
export const EVENT_RETENTION_MS = 6 * 24 * 60 * 60 * 1000;

export type IngestResult =
  /** This device cannot observe other apps. */
  | { status: 'unavailable' }
  /** Setup has not finished: tracking has not started. */
  | { status: 'not-started' }
  /** Access is missing, so the span since the last run was recorded as a gap. */
  | { status: 'denied'; from: number; to: number }
  | { status: 'ok'; from: number; to: number; intervals: number; gapMs: number };

const queue = createQueue();

export function ingest(deps: Deps): Promise<IngestResult> {
  return queue(() => ingestOnce(deps));
}

async function ingestOnce(deps: Deps): Promise<IngestResult> {
  const { db, deviceId, source } = deps;
  const now = deps.now();
  const access = source.access();
  if (access === 'unavailable') return { status: 'unavailable' };

  const result = await db.transaction(async (tx): Promise<IngestResult> => {
    const cursor = await getCursor(tx, deviceId);
    if (!cursor) return { status: 'not-started' };
    const to = now;
    let from = cursor.queriedUntil;
    if (to <= from) return { status: 'ok', from, to: from, intervals: 0, gapMs: 0 };

    const intervals: ObservationInterval[] = [];
    let state = cursor.state;
    let outcome: IngestResult;

    if (access === 'denied') {
      intervals.push({ start: from, end: to, kind: 'gap' });
      state = EMPTY_STATE;
      outcome = { status: 'denied', from, to };
    } else {
      const oldest = to - EVENT_RETENTION_MS;
      if (from < oldest) {
        intervals.push({ start: from, end: oldest, kind: 'gap' });
        from = oldest;
        state = EMPTY_STATE;
      }
      const events = await source.queryEvents(from, to);
      const normalized = normalizeUsage(events, { from, to, tracked: await trackedSelection(tx), initialState: state });
      intervals.push(...normalized.intervals);
      state = normalized.finalState;
      outcome = {
        status: 'ok',
        from: cursor.queriedUntil,
        to,
        intervals: intervals.length,
        gapMs: intervals.filter((i) => i.kind === 'gap').reduce((n, i) => n + i.end - i.start, 0),
      };
    }

    await appendIntervals(tx, deviceId, intervals);
    await saveCursor(tx, deviceId, { queriedUntil: to, state }, now);
    await refreshSummaries(tx, deviceId, cursor.queriedUntil);
    return outcome;
  });

  try {
    if (result.status === 'ok' || result.status === 'denied') {
      await writeLog(
        db,
        now,
        result.status === 'ok' ? 'info' : 'warn',
        'ingest',
        result.status === 'ok' ? 'ingested' : 'usage access missing: recorded a gap',
        result,
      );
      await pruneOldHistory(db, deviceId, now);
    }
  } catch {
    // Logging and pruning are best effort; ingestion itself already succeeded.
  }
  return result;
}

/** Recomputes the daily rows from the start of the first affected day, from the stored intervals. */
async function refreshSummaries(db: Deps['db'], deviceId: string, firstChangedAt: number): Promise<void> {
  const dayStart = new Date(firstChangedAt);
  dayStart.setHours(0, 0, 0, 0);
  const margin = 2 * 60 * 60 * 1000; // so a visit that began just before midnight is seen whole
  const intervals = await loadIntervals(db, deviceId, dayStart.getTime() - margin);
  await replaceSummariesFrom(db, deviceId, localDateOf(firstChangedAt), summarizeDays(intervals));
}
