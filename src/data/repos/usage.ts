/** Tracked-app history, observation intervals, the ingestion cursor, daily summaries, and condition snapshots. */
import {
  EMPTY_STATE,
  selectionFromChanges,
  type NormalizerState,
  type SelectionChange,
  type TrackedSelection,
} from '../../domain/usage/normalize';
import type { DailySummaryRow } from '../../domain/insights/daily';
import type { ObservationInterval, ObservationKind } from '../../domain/usage/types';
import type { Db } from '../db';

// ---------------------------------------------------------------- tracked apps (selection history)

export async function listTrackedChanges(db: Db): Promise<SelectionChange[]> {
  const rows = await db.all<{ package: string; action: 'add' | 'remove'; effective_at: number }>(
    'SELECT package, action, effective_at FROM tracked_app_change ORDER BY effective_at, id',
  );
  return rows.map((r) => ({ packageName: r.package, action: r.action, effectiveAt: r.effective_at }));
}

export async function trackedSelection(db: Db): Promise<TrackedSelection> {
  return selectionFromChanges(await listTrackedChanges(db));
}

/** The apps that are tracked right now (the last change for each app was an add). */
export async function currentTracked(db: Db): Promise<string[]> {
  const rows = await db.all<{ package: string }>(
    `SELECT package FROM tracked_app_change c
     WHERE action = 'add' AND id = (SELECT MAX(id) FROM tracked_app_change WHERE package = c.package)
     ORDER BY package`,
  );
  return rows.map((r) => r.package);
}

/** Starts or stops tracking apps from `now` on. Apps already in the requested state are left alone. */
export async function setTracked(
  db: Db,
  packages: readonly string[],
  action: 'add' | 'remove',
  now: number,
  source: string,
): Promise<number> {
  return db.transaction(async (tx) => {
    const current = new Set(await currentTracked(tx));
    let changed = 0;
    for (const pkg of new Set(packages)) {
      const alreadyDone = action === 'add' ? current.has(pkg) : !current.has(pkg);
      if (alreadyDone) continue;
      await tx.run('INSERT INTO tracked_app_change (package, action, effective_at, source) VALUES (?, ?, ?, ?)', [
        pkg,
        action,
        now,
        source,
      ]);
      changed += 1;
    }
    return changed;
  });
}

// ---------------------------------------------------------------- ingestion cursor

export type Cursor = { queriedUntil: number; state: NormalizerState };

export async function getCursor(db: Db, deviceId: string): Promise<Cursor | null> {
  const row = await db.get<{ queried_until: number; state_json: string }>(
    'SELECT queried_until, state_json FROM ingest_cursor WHERE device_id = ?',
    [deviceId],
  );
  return row ? { queriedUntil: row.queried_until, state: JSON.parse(row.state_json) as NormalizerState } : null;
}

export async function saveCursor(db: Db, deviceId: string, cursor: Cursor, now: number): Promise<void> {
  await db.run(
    `INSERT INTO ingest_cursor (device_id, queried_until, state_json, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (device_id) DO UPDATE SET queried_until = excluded.queried_until, state_json = excluded.state_json, updated_at = excluded.updated_at`,
    [deviceId, cursor.queriedUntil, JSON.stringify(cursor.state), now],
  );
}

/** Where tracking begins: the moment setup finished, with nothing known about the phone yet. */
export function startingCursor(at: number): Cursor {
  return { queriedUntil: at, state: EMPTY_STATE };
}

// ---------------------------------------------------------------- intervals

type IntervalRow = { start_at: number; end_at: number; kind: ObservationKind; package: string | null };

export async function loadIntervals(db: Db, deviceId: string, from = 0): Promise<ObservationInterval[]> {
  const rows = await db.all<IntervalRow>(
    'SELECT start_at, end_at, kind, package FROM usage_interval WHERE device_id = ? AND end_at > ? ORDER BY start_at',
    [deviceId, from],
  );
  return rows.map((r) =>
    r.package
      ? { start: r.start_at, end: r.end_at, kind: r.kind, packageName: r.package }
      : { start: r.start_at, end: r.end_at, kind: r.kind },
  );
}

/**
 * Adds intervals that follow the stored ones. If the first new interval continues the last stored one (same kind
 * and app, touching), it extends it instead of adding a row.
 */
export async function appendIntervals(
  db: Db,
  deviceId: string,
  intervals: readonly ObservationInterval[],
): Promise<void> {
  if (intervals.length === 0) return;
  await db.transaction(async (tx) => {
    const last = await tx.get<IntervalRow>(
      'SELECT start_at, end_at, kind, package FROM usage_interval WHERE device_id = ? ORDER BY start_at DESC LIMIT 1',
      [deviceId],
    );
    let rest = intervals;
    const first = intervals[0];
    if (
      last &&
      last.end_at === first.start &&
      last.kind === first.kind &&
      (last.package ?? undefined) === first.packageName
    ) {
      await tx.run('UPDATE usage_interval SET end_at = ? WHERE device_id = ? AND start_at = ?', [
        first.end,
        deviceId,
        last.start_at,
      ]);
      rest = intervals.slice(1);
    } else if (last && last.end_at > first.start) {
      throw new Error(`New observations overlap stored ones (${last.end_at} > ${first.start})`);
    }
    for (const iv of rest) {
      await tx.run('INSERT INTO usage_interval (device_id, start_at, end_at, kind, package) VALUES (?, ?, ?, ?, ?)', [
        deviceId,
        iv.start,
        iv.end,
        iv.kind,
        iv.packageName ?? null,
      ]);
    }
  });
}

export async function pruneIntervalsBefore(db: Db, deviceId: string, boundary: number): Promise<number> {
  const result = await db.run('DELETE FROM usage_interval WHERE device_id = ? AND start_at < ?', [deviceId, boundary]);
  return result.changes;
}

// ---------------------------------------------------------------- daily summaries

/** Replaces every summary row from `fromDate` (inclusive) on with `rows`. */
export async function replaceSummariesFrom(
  db: Db,
  deviceId: string,
  fromDate: string,
  rows: readonly DailySummaryRow[],
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM daily_summary WHERE device_id = ? AND local_date >= ?', [deviceId, fromDate]);
    for (const r of rows) {
      if (r.localDate < fromDate) continue;
      await tx.run(
        'INSERT INTO daily_summary (device_id, local_date, package, active_ms, visits, openings, covered_ms) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [deviceId, r.localDate, r.packageName, Math.round(r.activeMs), r.visits, r.openings, Math.round(r.coveredMs)],
      );
    }
  });
}

export async function loadSummaries(
  db: Db,
  deviceId: string,
  fromDate: string,
  toDate: string,
): Promise<DailySummaryRow[]> {
  const rows = await db.all<{
    local_date: string;
    package: string;
    active_ms: number;
    visits: number;
    openings: number;
    covered_ms: number;
  }>(
    'SELECT local_date, package, active_ms, visits, openings, covered_ms FROM daily_summary WHERE device_id = ? AND local_date BETWEEN ? AND ? ORDER BY local_date, package',
    [deviceId, fromDate, toDate],
  );
  return rows.map((r) => ({
    localDate: r.local_date,
    packageName: r.package,
    activeMs: r.active_ms,
    visits: r.visits,
    openings: r.openings,
    coveredMs: r.covered_ms,
  }));
}

/**
 * The first date this device has any summary row for, or null. Observation intervals are pruned after about a week but
 * summaries are kept for months, so this (not the oldest stored interval) says when tracking began.
 */
export async function firstSummaryDate(db: Db, deviceId: string): Promise<string | null> {
  const row = await db.get<{ first: string | null }>(
    'SELECT MIN(local_date) AS first FROM daily_summary WHERE device_id = ?',
    [deviceId],
  );
  return row?.first ?? null;
}

// ---------------------------------------------------------------- condition snapshots

export type Snapshot = { at: number; engineVersion: string; fog: number; buildup: number };

/** A settled state of a device's timeline. Snapshots belong to the device whose observations they summarize. */
export async function saveSnapshot(db: Db, deviceId: string, snapshot: Snapshot): Promise<void> {
  await db.run(
    `INSERT INTO condition_snapshot (device_id, at, engine_version, fog, buildup) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (device_id, at) DO UPDATE SET engine_version = excluded.engine_version, fog = excluded.fog, buildup = excluded.buildup`,
    [deviceId, snapshot.at, snapshot.engineVersion, snapshot.fog, snapshot.buildup],
  );
}

/**
 * The newest snapshot for a device: the state its stored timeline starts from. A snapshot already holds the effect
 * of everything before it, so older intervals (which another device may still hold) are not needed.
 */
export async function latestSnapshot(db: Db, deviceId: string): Promise<Snapshot | null> {
  const row = await db.get<{ at: number; engine_version: string; fog: number; buildup: number }>(
    'SELECT at, engine_version, fog, buildup FROM condition_snapshot WHERE device_id = ? ORDER BY at DESC LIMIT 1',
    [deviceId],
  );
  return row ? { at: row.at, engineVersion: row.engine_version, fog: row.fog, buildup: row.buildup } : null;
}

export async function deleteSnapshotsBefore(db: Db, deviceId: string, at: number): Promise<void> {
  await db.run('DELETE FROM condition_snapshot WHERE device_id = ? AND at < ?', [deviceId, at]);
}

/**
 * On a device that only holds a copy of another device's observations (the iPhone): drops what the newest snapshot
 * already covers. The original device cuts at the same snapshot, so the copy never grows without bound.
 */
export async function pruneCopiedHistory(db: Db, deviceId: string): Promise<number> {
  const snapshot = await latestSnapshot(db, deviceId);
  if (!snapshot) return 0;
  return db.transaction(async (tx) => {
    const removed = await pruneIntervalsBefore(tx, deviceId, snapshot.at);
    await deleteSnapshotsBefore(tx, deviceId, snapshot.at);
    return removed;
  });
}

// ---------------------------------------------------------------- clearing

/** Clears usage history and restarts tracking at `now`. Coins, purchases, and cosmetics are untouched. */
export async function clearUsageHistory(db: Db, deviceId: string, now: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM usage_interval WHERE device_id = ?', [deviceId]);
    await tx.run('DELETE FROM daily_summary WHERE device_id = ?', [deviceId]);
    await tx.run('DELETE FROM condition_snapshot WHERE device_id = ?', [deviceId]);
    await tx.run('DELETE FROM focus_session WHERE device_id = ?', [deviceId]);
    await saveCursor(tx, deviceId, startingCursor(now), now);
  });
}
