/**
 * Runs a sync round for a linked device. A guest (no account, or no server configured) does nothing and touches
 * nothing on the network.
 */
import { getMeta, setMeta, writeLog } from '../data/repos/basics';
import { isSyncEnabled } from '../data/repos/sync';
import { getCursor } from '../data/repos/usage';
import { synchronize, type SyncReport } from '../sync/run';
import { SyncError, type SyncErrorKind } from '../sync/types';
import { leaveAccount } from './accountData';
import { ownDevice } from './devices';
import { createQueue } from './mutex';
import type { Deps } from './types';

export type SyncOutcome =
  | { status: 'skipped'; reason: 'guest' | 'not-configured' }
  | { status: 'ok'; report: SyncReport }
  | { status: 'failed'; kind: SyncErrorKind; message: string };

const queue = createQueue();

/** One sync round, one at a time. Safe to call from anywhere and as often as you like. */
export function syncNow(deps: Deps): Promise<SyncOutcome> {
  return queue(() => syncOnce(deps));
}

function asSyncError(error: unknown): SyncError {
  if (error instanceof SyncError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new SyncError('server', message, error);
}

async function syncOnce(deps: Deps): Promise<SyncOutcome> {
  const { db, deviceId, source } = deps;
  if (!(await isSyncEnabled(db))) return { status: 'skipped', reason: 'guest' };
  if (!deps.account) return { status: 'skipped', reason: 'not-configured' };
  const now = deps.now();
  try {
    const remote = await deps.account.remote();
    if (!remote) throw new SyncError('auth', 'You are signed out. Sign in again to keep syncing.');
    const info = ownDevice(deps);
    const cursor = source.access() === 'unavailable' ? null : await getCursor(db, deviceId);
    const report = await synchronize(
      db,
      remote,
      { userId: remote.userId, deviceId, now },
      { platform: info.platform, name: info.name, coveredUntil: cursor?.queriedUntil ?? null },
    );
    await setMeta(db, 'last_sync_error', '');
    if (report.pushed + report.pulled > 0) {
      await writeLog(db, now, 'info', 'sync', 'synced', report).catch(() => undefined);
    }
    return { status: 'ok', report };
  } catch (error) {
    const failure = asSyncError(error);
    await setMeta(db, 'last_sync_error', failure.message).catch(() => undefined);
    await writeLog(db, now, 'warn', 'sync', 'sync failed', { kind: failure.kind, message: failure.message }).catch(
      () => undefined,
    );
    // The account was deleted somewhere else: this phone must not bring its data back.
    if (failure.kind === 'account-gone') await leaveAccount(deps, 'The account was deleted on another device.');
    return { status: 'failed', kind: failure.kind, message: failure.message };
  }
}

/** When sync last succeeded, or null. */
export async function lastSyncAt(deps: Pick<Deps, 'db'>): Promise<number | null> {
  const value = await getMeta(deps.db, 'last_sync_at');
  return value ? Number(value) : null;
}
