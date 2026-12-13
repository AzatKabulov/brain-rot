/**
 * The optional account: sign in with an emailed code, link this phone's data, sign out, and delete the account.
 * The app is fully usable without any of it, and nothing here runs unless the user starts it.
 */
import { getMeta, setMeta, writeLog } from '../data/repos/basics';
import { clearOutbox, enqueueAll, isSyncEnabled, outboxSize, setSyncEnabled } from '../data/repos/sync';
import { SyncError } from '../sync/types';
import { leaveAccount } from './accountData';
import { syncNow, type SyncOutcome } from './sync';
import type { Deps } from './types';

export type AccountInfo = {
  /** The app has a server to talk to. When false, the account section is not shown. */
  configured: boolean;
  /** This phone is linked: its changes are queued and synced. */
  signedIn: boolean;
  email: string | null;
  lastSyncAt: number | null;
  lastError: string | null;
  /** Changes waiting to upload. */
  pending: number;
};

export async function accountInfo(deps: Deps): Promise<AccountInfo> {
  const { db } = deps;
  const signedIn = await isSyncEnabled(db);
  const lastSync = await getMeta(db, 'last_sync_at');
  return {
    configured: Boolean(deps.account?.configured),
    signedIn,
    email: signedIn ? await getMeta(db, 'account_email') : null,
    lastSyncAt: lastSync ? Number(lastSync) : null,
    lastError: (await getMeta(db, 'last_sync_error')) || null,
    pending: signedIn ? await outboxSize(db) : 0,
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requireAccount(deps: Deps) {
  if (!deps.account?.configured) throw new SyncError('server', 'This build has no account server configured.');
  return deps.account;
}

/** Emails a sign-in code. */
export async function requestCode(deps: Deps, email: string): Promise<void> {
  const account = requireAccount(deps);
  const clean = email.trim().toLowerCase();
  if (!EMAIL.test(clean)) throw new SyncError('server', 'That does not look like an email address.');
  await account.sendCode(clean);
}

export type ConfirmResult =
  | { ok: true; outcome: SyncOutcome }
  /** This phone already belongs to a different account. */
  | { ok: false; reason: 'other-account' };

/** Checks the code, links this phone to the account, uploads its data, and downloads the account's. */
export async function confirmCode(deps: Deps, email: string, code: string): Promise<ConfirmResult> {
  const account = requireAccount(deps);
  const session = await account.verifyCode(email.trim().toLowerCase(), code.trim());
  const { db, deviceId } = deps;
  const existing = await getMeta(db, 'account_id');
  if (existing && existing !== session.userId) {
    await account.signOut();
    return { ok: false, reason: 'other-account' };
  }
  await db.transaction(async (tx) => {
    await setMeta(tx, 'account_id', session.userId);
    await setMeta(tx, 'account_email', session.email ?? email.trim().toLowerCase());
    await setSyncEnabled(tx, true);
    await enqueueAll(tx, deviceId); // linking uploads everything this phone already has
  });
  await writeLog(db, deps.now(), 'info', 'account', 'linked');
  return { ok: true, outcome: await syncNow(deps) };
}

/** Signs out. The phone keeps all its data and simply stops syncing; signing back in resumes. */
export async function signOut(deps: Deps): Promise<void> {
  const { db } = deps;
  await deps.account?.signOut().catch(() => undefined);
  await db.transaction(async (tx) => {
    await setSyncEnabled(tx, false);
    await clearOutbox(tx);
  });
  await writeLog(db, deps.now(), 'info', 'account', 'signed out');
}

/** Deletes the account on the server, then forgets it here. The server is told first: if it fails, nothing is lost. */
export async function deleteAccount(deps: Deps): Promise<void> {
  const account = requireAccount(deps);
  await account.deleteAccount();
  await leaveAccount(deps, 'account deleted');
}
