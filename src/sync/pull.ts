/**
 * Downloads changes made on the account since the last pull. Each table keeps a cursor: the server `updated_at`
 * (raw text, microsecond precision) of the newest row seen. A pull starts a few seconds before the cursor, because a
 * row can become visible slightly after a newer one was committed, and applying a row twice changes nothing.
 */
import type { Db } from '../data/db';
import { applyRemoteDevice, getPullCursor, setPullCursor, withoutQueueing, type DeviceRow } from '../data/repos/sync';
import { applyRows, dropDeviceHistory, PULL_ORDER } from './tables';
import { PAGE_SIZE, type Remote, type RemoteRow, type SyncContext, type SyncTableName } from './types';

/** How far before the cursor a pull starts. */
export const PULL_OVERLAP_MS = 5000;
const MAX_PAGE = 8000;

const stamp = (row: RemoteRow): string => String(row.updated_at);

function startAfter(cursor: string | null): string | null {
  if (!cursor) return null;
  const at = Date.parse(cursor);
  return Number.isNaN(at) ? null : new Date(at - PULL_OVERLAP_MS).toISOString();
}

/**
 * Pages through a table. `apply` and the cursor move together in one transaction, so an interrupted pull resumes
 * where it stopped. Returns how many rows were read.
 */
async function pullPages(
  db: Db,
  remote: Remote,
  table: SyncTableName,
  apply: (tx: Db, rows: readonly RemoteRow[]) => Promise<void>,
): Promise<number> {
  const cursor = await getPullCursor(db, table);
  let newest = cursor;
  let since = startAfter(cursor);
  let limit = PAGE_SIZE;
  let read = 0;
  for (;;) {
    const rows = await remote.pull(table, since, limit);
    if (rows.length === 0) break;
    read += rows.length;
    const last = stamp(rows[rows.length - 1]);
    if (newest === null || last > newest) newest = last;
    const done = newest;
    await withoutQueueing(db, async (tx) => {
      await apply(tx, rows);
      if (done !== null) await setPullCursor(tx, table, done);
    });
    if (rows.length < limit) break;
    // A full page: continue from its last row (inclusive, so rows sharing that timestamp are not skipped). If the
    // whole page shares one timestamp there is no progress, so ask for a bigger page instead.
    if (last === since) {
      if (limit >= MAX_PAGE) break;
      limit = Math.min(limit * 2, MAX_PAGE);
    }
    since = last;
  }
  return read;
}

const fromRemoteDevice = (r: RemoteRow): DeviceRow => ({
  id: String(r.id),
  platform: String(r.platform),
  name: (r.name as string | null) ?? null,
  coveredUntil: r.covered_until === null || r.covered_until === undefined ? null : Number(r.covered_until),
  historyEpoch: Number(r.history_epoch ?? 0),
  updatedAt: Number(r.client_updated_at),
});

/** Pulls the account's devices. Returns the devices whose history was cleared, whose copies were dropped. */
export async function pullDevices(
  db: Db,
  remote: Remote,
  ctx: SyncContext,
): Promise<{ read: number; cleared: string[] }> {
  const cleared: string[] = [];
  const read = await pullPages(db, remote, 'device', async (tx, rows) => {
    for (const raw of rows) {
      const device = fromRemoteDevice(raw);
      if (device.id === ctx.deviceId) continue; // this device's own row is authoritative locally
      const { previousEpoch } = await applyRemoteDevice(tx, device);
      if (previousEpoch !== null && device.historyEpoch > previousEpoch) {
        await dropDeviceHistory(tx, device.id);
        cleared.push(device.id);
      }
    }
  });
  return { read, cleared };
}

export async function pullTables(db: Db, remote: Remote, ctx: SyncContext): Promise<number> {
  let read = 0;
  for (const table of PULL_ORDER) {
    if (table === 'device') continue;
    read += await pullPages(db, remote, table, async (tx, rows) => {
      await applyRows(tx, table, rows, ctx);
    });
  }
  return read;
}
