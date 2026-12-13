/** Forgetting an account on this phone: used after deletion and when the server says the account is gone. */
import type { Db } from '../data/db';
import { writeLog } from '../data/repos/basics';
import { setSyncEnabled, withoutQueueing } from '../data/repos/sync';
import { saveCursor, startingCursor } from '../data/repos/usage';
import type { Deps } from './types';

/** Everything the account syncs. Preferences and the tracked-app list stay: they are this phone's own settings. */
const SYNCED_TABLES = [
  'usage_interval',
  'daily_summary',
  'condition_snapshot',
  'focus_session',
  'reward_grant',
  'purchase',
  'equipped',
  'focus_routine',
  'plan',
  'plan_feedback',
  'device',
  'outbox',
  'sync_cursor',
] as const;

const ACCOUNT_META = [
  'account_id',
  'account_email',
  'last_sync_at',
  'last_sync_error',
  'device_pushed_at',
  'pending_reset_epoch',
  'last_remote_prune',
] as const;

/**
 * Forgets the account on this phone: removes everything that was synced (history, coins, purchases, cosmetics,
 * routines), restarts tracking from now, and signs out. Used after the account is deleted, and when the server says
 * it no longer exists, so a stale phone cannot upload old data again.
 */
export async function leaveAccount(deps: Deps, reason: string): Promise<void> {
  await wipeSyncedData(deps.db, deps.deviceId, deps.now(), deps.source.access() !== 'unavailable');
  await deps.account?.signOut().catch(() => undefined);
  await writeLog(deps.db, deps.now(), 'warn', 'account', 'left account', { reason });
}

async function wipeSyncedData(db: Db, deviceId: string, now: number, observes: boolean): Promise<void> {
  await withoutQueueing(db, async (tx) => {
    for (const table of SYNCED_TABLES) await tx.run(`DELETE FROM ${table}`);
    for (const key of ACCOUNT_META) await tx.run('DELETE FROM meta WHERE key = ?', [key]);
    await setSyncEnabled(tx, false);
    if (observes) await saveCursor(tx, deviceId, startingCursor(now), now);
  });
}
