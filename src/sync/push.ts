/** Uploads queued changes, table by table, in batches. An entry leaves the queue only after the server accepted it. */
import type { Db } from '../data/db';
import { getDevice, readOutbox, removeOutbox } from '../data/repos/sync';
import { getMeta, setMeta } from '../data/repos/basics';
import { loadRows, PUSH_ORDER, specFor } from './tables';
import { PAGE_SIZE, type Remote, type SyncContext } from './types';

export async function pushOutbox(db: Db, remote: Remote, ctx: SyncContext): Promise<number> {
  let pushed = 0;
  for (const table of PUSH_ORDER) {
    if (table === 'device') continue;
    for (;;) {
      const entries = await readOutbox(db, table, PAGE_SIZE);
      if (entries.length === 0) break;
      const rows = await loadRows(
        db,
        table,
        entries.map((e) => e.pk),
        ctx,
      );
      if (rows.length > 0) await remote.upsert(table, rows, specFor(table).mode);
      // Entries queued again while the request was in flight have a newer `seq` and stay for the next round.
      await removeOutbox(
        db,
        entries.map((e) => e.seq),
      );
      pushed += rows.length;
      if (entries.length < PAGE_SIZE) break;
    }
  }
  return pushed;
}

/** Uploads this device's own row when it changed since the last upload. */
export async function pushOwnDevice(db: Db, remote: Remote, ctx: SyncContext): Promise<boolean> {
  const device = await getDevice(db, ctx.deviceId);
  if (!device) return false;
  const pushedAt = Number((await getMeta(db, 'device_pushed_at')) ?? -1);
  if (device.updatedAt <= pushedAt) return false;
  await remote.upsert(
    'device',
    [
      {
        user_id: ctx.userId,
        id: device.id,
        platform: device.platform,
        name: device.name,
        covered_until: device.coveredUntil,
        history_epoch: device.historyEpoch,
        client_updated_at: device.updatedAt,
      },
    ],
    'merge',
  );
  await setMeta(db, 'device_pushed_at', String(device.updatedAt));
  return true;
}
