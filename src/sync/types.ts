/** The seam between sync and the server, so the same sync code runs against Supabase and against a test database. */

export type SyncTableName =
  | 'device'
  | 'condition_snapshot'
  | 'usage_interval'
  | 'daily_summary'
  | 'focus_session'
  | 'reward_grant'
  | 'purchase'
  | 'equipped'
  | 'focus_routine'
  | 'plan'
  | 'plan_feedback'
  | 'preference';

/** A row as it travels: plain JSON. Pulled rows also carry the server's `updated_at` (raw ISO text). */
export type RemoteRow = Record<string, unknown>;

/**
 * How a conflicting write resolves on the server: `merge` updates the row (the server's last-writer-wins guard
 * ignores stale writes), `ignore` keeps the first row written (coins and purchases).
 */
export type ConflictMode = 'merge' | 'ignore';

export interface Remote {
  /** The signed-in user the rows belong to. */
  readonly userId: string;
  upsert(table: SyncTableName, rows: readonly RemoteRow[], mode: ConflictMode): Promise<void>;
  /** Rows whose server `updated_at` is at or after `since` (everything when null), oldest first, at most `limit`. */
  pull(table: SyncTableName, since: string | null, limit: number): Promise<RemoteRow[]>;
  /** Clears one device's observation history on the server and raises its history epoch. */
  resetHistory(deviceId: string, epoch: number): Promise<void>;
  /** Server-side retention for the signed-in user's rows. */
  prune(nowMs: number): Promise<void>;
}

export type SyncErrorKind =
  /** No network, or the server could not be reached. Try again later. */
  | 'offline'
  /** The session is missing or expired; the user must sign in again. */
  | 'auth'
  /** The server says this account no longer exists (it was deleted on another device). */
  | 'account-gone'
  /** The server rejected the request. */
  | 'server';

export class SyncError extends Error {
  constructor(
    readonly kind: SyncErrorKind,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'SyncError';
  }
}

/** What a sync step needs to know about this device. */
export type SyncContext = {
  userId: string;
  deviceId: string;
  now: number;
};

/** Rows per request. PostgREST returns at most 1,000 rows, so pages stay below that. */
export const PAGE_SIZE = 500;
