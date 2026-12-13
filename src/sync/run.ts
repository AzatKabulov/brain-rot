/**
 * One sync round for a linked device: finish a pending history reset, upload, download, and tidy up. Every step is
 * idempotent, so a round that fails half way is simply run again.
 */
import type { Db } from '../data/db';
import { getMeta, setMeta } from '../data/repos/basics';
import { pruneCopiedHistory } from '../data/repos/usage';
import { getDevice, listDevices, saveOwnDevice } from '../data/repos/sync';
import { pullDevices, pullTables } from './pull';
import { pushOutbox, pushOwnDevice } from './push';
import type { Remote, SyncContext } from './types';

const REMOTE_PRUNE_EVERY_MS = 24 * 60 * 60 * 1000;

/** What this device reports about itself. */
export type OwnDevice = {
  platform: string;
  name: string;
  /** How far this device's usage observations reach, or null if it cannot observe. */
  coveredUntil: number | null;
};

export type SyncReport = {
  pushed: number;
  pulled: number;
  /** Devices whose history was cleared on another phone; this device dropped its copy. */
  clearedDevices: string[];
};

/** Keeps this device's row up to date locally, bumping its clock only when something changed. */
export async function refreshOwnDevice(db: Db, ctx: SyncContext, own: OwnDevice): Promise<void> {
  const existing = await getDevice(db, ctx.deviceId);
  const changed =
    !existing ||
    existing.platform !== own.platform ||
    existing.name !== own.name ||
    existing.coveredUntil !== own.coveredUntil;
  if (!changed) return;
  await saveOwnDevice(db, {
    id: ctx.deviceId,
    platform: own.platform,
    name: own.name,
    coveredUntil: own.coveredUntil,
    historyEpoch: existing?.historyEpoch ?? 0,
    updatedAt: Math.max(ctx.now, (existing?.updatedAt ?? 0) + 1),
  });
}

export async function synchronize(db: Db, remote: Remote, ctx: SyncContext, own: OwnDevice): Promise<SyncReport> {
  // A history reset made while offline must reach the server before any new rows do.
  const pendingReset = await getMeta(db, 'pending_reset_epoch');
  if (pendingReset) {
    await remote.resetHistory(ctx.deviceId, Number(pendingReset));
    await setMeta(db, 'pending_reset_epoch', '');
  }

  await refreshOwnDevice(db, ctx, own);
  await pushOwnDevice(db, remote, ctx);
  const pushed = await pushOutbox(db, remote, ctx);

  const devices = await pullDevices(db, remote, ctx);
  const pulled = devices.read + (await pullTables(db, remote, ctx));

  // Housekeeping: the observing device trims the server's copy once a day; every device trims its own copy of
  // another device's observations.
  if (own.coveredUntil !== null) {
    const last = Number((await getMeta(db, 'last_remote_prune')) ?? 0);
    if (ctx.now - last >= REMOTE_PRUNE_EVERY_MS) {
      await remote.prune(ctx.now);
      await setMeta(db, 'last_remote_prune', String(ctx.now));
    }
  }
  for (const device of await listDevices(db)) {
    if (device.id !== ctx.deviceId && device.coveredUntil !== null) await pruneCopiedHistory(db, device.id);
  }

  await setMeta(db, 'last_sync_at', String(ctx.now));
  return { pushed, pulled, clearedDevices: devices.cleared };
}
