/** Storage for sync: known devices, pull cursors, the upload queue, and the switches that control queueing. */
import { SYNCED_PREFERENCES } from '../migrations';
import type { Db } from '../db';
import { getMeta, setMeta } from './basics';

// ---------------------------------------------------------------- devices

export type DeviceRow = {
  id: string;
  platform: string;
  name: string | null;
  /** How far the device's usage observations reach, or null if it cannot observe. */
  coveredUntil: number | null;
  /** Raised when the device clears its history; other devices drop their copy when it grows. */
  historyEpoch: number;
  updatedAt: number;
};

type DeviceRecord = {
  id: string;
  platform: string;
  name: string | null;
  covered_until: number | null;
  history_epoch: number;
  updated_at: number;
};

const toDevice = (r: DeviceRecord): DeviceRow => ({
  id: r.id,
  platform: r.platform,
  name: r.name,
  coveredUntil: r.covered_until,
  historyEpoch: r.history_epoch,
  updatedAt: r.updated_at,
});

export async function getDevice(db: Db, id: string): Promise<DeviceRow | null> {
  const row = await db.get<DeviceRecord>(
    'SELECT id, platform, name, covered_until, history_epoch, updated_at FROM device WHERE id = ?',
    [id],
  );
  return row ? toDevice(row) : null;
}

export async function listDevices(db: Db): Promise<DeviceRow[]> {
  const rows = await db.all<DeviceRecord>(
    'SELECT id, platform, name, covered_until, history_epoch, updated_at FROM device ORDER BY updated_at DESC, id',
  );
  return rows.map(toDevice);
}

/** Writes this device's own row. */
export async function saveOwnDevice(db: Db, d: DeviceRow): Promise<void> {
  await db.run(
    `INSERT INTO device (id, platform, name, covered_until, history_epoch, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET platform = excluded.platform, name = excluded.name,
       covered_until = excluded.covered_until, history_epoch = excluded.history_epoch, updated_at = excluded.updated_at`,
    [d.id, d.platform, d.name, d.coveredUntil, d.historyEpoch, d.updatedAt],
  );
}

/**
 * Applies a device row pulled from the account (last writer wins). Returns the history epoch this device held
 * before, so the caller can tell when the other device cleared its history.
 */
export async function applyRemoteDevice(db: Db, d: DeviceRow): Promise<{ previousEpoch: number | null }> {
  const existing = await getDevice(db, d.id);
  if (existing && existing.updatedAt > d.updatedAt) return { previousEpoch: existing.historyEpoch };
  await saveOwnDevice(db, { ...d, historyEpoch: Math.max(d.historyEpoch, existing?.historyEpoch ?? 0) });
  return { previousEpoch: existing?.historyEpoch ?? null };
}

// ---------------------------------------------------------------- pull cursors

/** The server timestamp (raw ISO text, microsecond precision) up to which a table has been pulled. */
export async function getPullCursor(db: Db, table: string): Promise<string | null> {
  const row = await db.get<{ pulled_until: string }>('SELECT pulled_until FROM sync_cursor WHERE tbl = ?', [table]);
  return row?.pulled_until ?? null;
}

export async function setPullCursor(db: Db, table: string, value: string): Promise<void> {
  await db.run(
    'INSERT INTO sync_cursor (tbl, pulled_until) VALUES (?, ?) ON CONFLICT (tbl) DO UPDATE SET pulled_until = excluded.pulled_until',
    [table, value],
  );
}

export async function clearPullCursors(db: Db): Promise<void> {
  await db.run('DELETE FROM sync_cursor');
}

// ---------------------------------------------------------------- the upload queue

export type OutboxEntry = { seq: number; pk: string };

export async function readOutbox(db: Db, table: string, limit: number): Promise<OutboxEntry[]> {
  return db.all<OutboxEntry>('SELECT seq, pk FROM outbox WHERE tbl = ? ORDER BY seq LIMIT ?', [table, limit]);
}

/** Removes entries that were sent. An entry queued again meanwhile has a newer `seq` and stays. */
export async function removeOutbox(db: Db, seqs: readonly number[]): Promise<void> {
  for (let i = 0; i < seqs.length; i += 500) {
    const chunk = seqs.slice(i, i + 500);
    await db.run(`DELETE FROM outbox WHERE seq IN (${chunk.map(() => '?').join(', ')})`, chunk);
  }
}

export async function outboxSize(db: Db): Promise<number> {
  return (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM outbox'))?.n ?? 0;
}

export async function clearOutbox(db: Db, tables?: readonly string[]): Promise<void> {
  if (!tables) return void (await db.run('DELETE FROM outbox'));
  await db.run(`DELETE FROM outbox WHERE tbl IN (${tables.map(() => '?').join(', ')})`, [...tables]);
}

/**
 * Queues everything this device owns, for the first upload after linking (and after any re-link). Uploads are
 * idempotent, so queueing rows that already exist remotely is harmless.
 */
export async function enqueueAll(db: Db, deviceId: string): Promise<void> {
  const prefs = SYNCED_PREFERENCES.map((k) => `'${k}'`).join(', ');
  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT OR REPLACE INTO outbox (tbl, pk) SELECT 'usage_interval', device_id || '|' || start_at FROM usage_interval WHERE device_id = ?`,
      [deviceId],
    );
    await tx.run(
      `INSERT OR REPLACE INTO outbox (tbl, pk) SELECT 'daily_summary', device_id || '|' || local_date || '|' || package FROM daily_summary WHERE device_id = ?`,
      [deviceId],
    );
    await tx.run(
      `INSERT OR REPLACE INTO outbox (tbl, pk) SELECT 'condition_snapshot', device_id || '|' || at FROM condition_snapshot WHERE device_id = ?`,
      [deviceId],
    );
    await tx.run(
      `INSERT OR REPLACE INTO outbox (tbl, pk) SELECT 'focus_session', id FROM focus_session WHERE device_id = ?`,
      [deviceId],
    );
    await tx.run(`INSERT OR REPLACE INTO outbox (tbl, pk) SELECT 'reward_grant', id FROM reward_grant`);
    await tx.run(`INSERT OR REPLACE INTO outbox (tbl, pk) SELECT 'purchase', item_id FROM purchase`);
    await tx.run(`INSERT OR REPLACE INTO outbox (tbl, pk) SELECT 'equipped', slot FROM equipped`);
    await tx.run(`INSERT OR REPLACE INTO outbox (tbl, pk) SELECT 'focus_routine', id FROM focus_routine`);
    await tx.run(`INSERT OR REPLACE INTO outbox (tbl, pk) SELECT 'plan', id FROM plan`);
    await tx.run(`INSERT OR REPLACE INTO outbox (tbl, pk) SELECT 'plan_feedback', id FROM plan_feedback`);
    await tx.run(
      `INSERT OR REPLACE INTO outbox (tbl, pk) SELECT 'preference', key FROM preference WHERE key IN (${prefs})`,
    );
  });
}

// ---------------------------------------------------------------- switches

/** Whether changes are being queued for upload: true while this device is linked to an account. */
export async function isSyncEnabled(db: Db): Promise<boolean> {
  return (await getMeta(db, 'sync_enabled')) === '1';
}

export async function setSyncEnabled(db: Db, enabled: boolean): Promise<void> {
  await setMeta(db, 'sync_enabled', enabled ? '1' : '0');
}

/**
 * Runs `fn` so that its writes are not queued for upload: used when applying rows that came from the account
 * (they must not bounce back) and when clearing or wiping data that the account must not be told about.
 */
export async function withoutQueueing<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await setMeta(tx, 'sync_suppress', '1');
    try {
      return await fn(tx);
    } finally {
      await setMeta(tx, 'sync_suppress', '0');
    }
  });
}
