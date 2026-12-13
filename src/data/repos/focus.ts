/** Focus sessions and saved routines. */
import type { Routine } from '../../domain/focus/routines';
import type { EndReason, FocusSessionRecord } from '../../domain/focus/session';
import type { Db } from '../db';

type SessionRow = {
  id: string;
  routine_json: string;
  intention: string | null;
  started_at: number;
  blocks_json: string;
  breaks_json: string;
  ended_at: number | null;
  end_reason: EndReason | null;
  basis: 'observed' | 'timer';
  settled_at: number | null;
  focus_ms: number | null;
};

const SESSION_COLUMNS =
  'id, routine_json, intention, started_at, blocks_json, breaks_json, ended_at, end_reason, basis, settled_at, focus_ms';

const toSession = (r: SessionRow): FocusSessionRecord => ({
  id: r.id,
  routine: JSON.parse(r.routine_json) as Routine,
  intention: r.intention,
  startedAt: r.started_at,
  blocks: JSON.parse(r.blocks_json),
  breaks: JSON.parse(r.breaks_json),
  endedAt: r.ended_at,
  endReason: r.end_reason,
  basis: r.basis,
  settledAt: r.settled_at,
  focusMs: r.focus_ms,
});

/** Inserts or updates a session (a session changes when it ends and when it is settled). */
export async function saveSession(db: Db, deviceId: string, s: FocusSessionRecord): Promise<void> {
  await db.run(
    `INSERT INTO focus_session (id, device_id, routine_json, intention, started_at, blocks_json, breaks_json, ended_at, end_reason, basis, settled_at, focus_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET blocks_json = excluded.blocks_json, ended_at = excluded.ended_at,
       end_reason = excluded.end_reason, settled_at = excluded.settled_at, focus_ms = excluded.focus_ms`,
    [
      s.id,
      deviceId,
      JSON.stringify(s.routine),
      s.intention,
      s.startedAt,
      JSON.stringify(s.blocks),
      JSON.stringify(s.breaks),
      s.endedAt,
      s.endReason,
      s.basis,
      s.settledAt,
      s.focusMs,
    ],
  );
}

export async function getSession(db: Db, id: string): Promise<FocusSessionRecord | null> {
  const row = await db.get<SessionRow>(`SELECT ${SESSION_COLUMNS} FROM focus_session WHERE id = ?`, [id]);
  return row ? toSession(row) : null;
}

/** The session that has not been closed yet (at most one exists at a time). */
export async function getActiveSession(db: Db, deviceId: string): Promise<FocusSessionRecord | null> {
  const row = await db.get<SessionRow>(
    `SELECT ${SESSION_COLUMNS} FROM focus_session WHERE device_id = ? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1`,
    [deviceId],
  );
  return row ? toSession(row) : null;
}

/** Closed sessions whose rewards were never settled (for example, the app was away when they ended). */
export async function listUnsettledSessions(db: Db, deviceId: string): Promise<FocusSessionRecord[]> {
  const rows = await db.all<SessionRow>(
    `SELECT ${SESSION_COLUMNS} FROM focus_session WHERE device_id = ? AND ended_at IS NOT NULL AND settled_at IS NULL ORDER BY started_at`,
    [deviceId],
  );
  return rows.map(toSession);
}

/**
 * Sessions on any of the account's devices that overlap [from, ∞), oldest first: what the engine needs to settle
 * the stored timeline. Focus on the iPhone counts toward the same brain as focus on the Android phone.
 */
export async function listSessionsSince(db: Db, from: number): Promise<FocusSessionRecord[]> {
  const rows = await db.all<SessionRow>(
    `SELECT ${SESSION_COLUMNS} FROM focus_session WHERE ended_at IS NULL OR ended_at > ? ORDER BY started_at`,
    [from],
  );
  return rows.map(toSession);
}

/**
 * Settled sessions that started at or after `from`, on any of the account's devices, oldest first. Sessions settled
 * before focus time was recorded (`focus_ms` null) are left out: their minutes are unknown, not zero.
 */
export async function listSettledSessionsSince(db: Db, from: number): Promise<FocusSessionRecord[]> {
  const rows = await db.all<SessionRow>(
    `SELECT ${SESSION_COLUMNS} FROM focus_session
     WHERE settled_at IS NOT NULL AND focus_ms IS NOT NULL AND started_at >= ? ORDER BY started_at`,
    [from],
  );
  return rows.map(toSession);
}

export type SessionWithDevice = { session: FocusSessionRecord; deviceId: string };

/** The newest sessions on all devices (or one), newest first, with the device that ran each. */
export async function listRecentSessions(db: Db, limit = 20, deviceId?: string): Promise<SessionWithDevice[]> {
  const rows = await db.all<SessionRow & { device_id: string }>(
    `SELECT ${SESSION_COLUMNS}, device_id FROM focus_session ${deviceId ? 'WHERE device_id = ?' : ''}
     ORDER BY started_at DESC LIMIT ?`,
    deviceId ? [deviceId, limit] : [limit],
  );
  return rows.map((r) => ({ session: toSession(r), deviceId: r.device_id }));
}

/** Sessions still open on other devices (the one-active-session check and the "running on your other phone" card). */
export async function listOpenSessionsElsewhere(db: Db, deviceId: string): Promise<SessionWithDevice[]> {
  const rows = await db.all<SessionRow & { device_id: string }>(
    `SELECT ${SESSION_COLUMNS}, device_id FROM focus_session WHERE device_id <> ? AND ended_at IS NULL ORDER BY started_at DESC`,
    [deviceId],
  );
  return rows.map((r) => ({ session: toSession(r), deviceId: r.device_id }));
}

// ---------------------------------------------------------------- saved routines

type RoutineRow = {
  id: string;
  name: string;
  work_min: number;
  short_break_min: number;
  long_break_min: number;
  blocks: number;
  long_break_every: number;
};

export async function listCustomRoutines(db: Db): Promise<Routine[]> {
  const rows = await db.all<RoutineRow>(
    'SELECT id, name, work_min, short_break_min, long_break_min, blocks, long_break_every FROM focus_routine WHERE deleted = 0 ORDER BY created_at, id',
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: 'custom' as const,
    workMin: r.work_min,
    shortBreakMin: r.short_break_min,
    longBreakMin: r.long_break_min,
    blocks: r.blocks,
    longBreakEvery: r.long_break_every,
    builtin: false,
  }));
}

export async function saveCustomRoutine(db: Db, routine: Routine, now: number): Promise<void> {
  await db.run(
    `INSERT INTO focus_routine (id, name, work_min, short_break_min, long_break_min, blocks, long_break_every, created_at, updated_at, deleted)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
     ON CONFLICT (id) DO UPDATE SET name = excluded.name, work_min = excluded.work_min, short_break_min = excluded.short_break_min,
       long_break_min = excluded.long_break_min, blocks = excluded.blocks, long_break_every = excluded.long_break_every,
       updated_at = excluded.updated_at, deleted = 0`,
    [
      routine.id,
      routine.name.trim(),
      routine.workMin,
      routine.shortBreakMin,
      routine.longBreakMin,
      routine.blocks,
      routine.longBreakEvery,
      now,
      now,
    ],
  );
}

/** Removes a routine. The row stays as a tombstone so the deletion can reach the account's other devices. */
export async function deleteCustomRoutine(db: Db, id: string, now: number): Promise<void> {
  await db.run('UPDATE focus_routine SET deleted = 1, updated_at = ? WHERE id = ?', [now, id]);
}
