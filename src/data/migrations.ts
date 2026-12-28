import type { Db } from './db';

/** The settings the first sync release carried. Frozen: migration 2 is built from it and must never change. */
const PREFERENCES_V2 = ['name', 'reminders', 'motion'] as const;

/** Frozen for the same reason: migration 3 is built from it. A later change needs a new list and a new migration. */
const PREFERENCES_V3 = [...PREFERENCES_V2, 'aiSharing', 'coachIntensity'] as const;

/** The preferences that follow the account to other devices. `onboarded` stays on each device. */
export const SYNCED_PREFERENCES = PREFERENCES_V3;

const quoted = (keys: readonly string[]) => keys.map((k) => `'${k}'`).join(', ');

/** Only rows this device wrote are queued: it is the single writer of its own observations and sessions. */
const OWN_DEVICE = `NEW.device_id = (SELECT value FROM meta WHERE key = 'device_id')`;

/**
 * Queues a changed row for upload. Active only while the device is linked to an account (`sync_enabled`) and not
 * while a pulled row is being applied (`sync_suppress`), so nothing is queued for guests and nothing echoes back.
 * Repeated changes to one row share one queue entry. The trigger deletes the old entry and adds a new one rather
 * than using `INSERT OR REPLACE`: SQLite lets the statement that fired the trigger override the trigger's conflict
 * policy, which turns a repeated upsert into a UNIQUE error.
 */
function outboxTriggers(table: string, pk: string, condition?: string): string {
  const when = [
    condition,
    `(SELECT value FROM meta WHERE key = 'sync_enabled') = '1'`,
    `(SELECT value FROM meta WHERE key = 'sync_suppress') IS NOT '1'`,
  ]
    .filter(Boolean)
    .join(' AND ');
  return ['INSERT', 'UPDATE']
    .map(
      (op) => `
  CREATE TRIGGER outbox_${table}_${op.toLowerCase()} AFTER ${op} ON ${table}
  WHEN ${when}
  BEGIN
    DELETE FROM outbox WHERE tbl = '${table}' AND pk = ${pk};
    INSERT INTO outbox (tbl, pk) VALUES ('${table}', ${pk});
  END;`,
    )
    .join('\n');
}

/**
 * Forward-only migrations, applied in order and tracked with SQLite's `user_version`. Never edit a migration
 * that has shipped: add a new one. (docs/ARCHITECTURE.md §6.1 describes the tables.)
 */
const MIGRATIONS: string[] = [
  // 1 — core local data
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE preference (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at INTEGER NOT NULL);

  CREATE TABLE tracked_app_change (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    package TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('add', 'remove')),
    effective_at INTEGER NOT NULL,
    source TEXT NOT NULL
  );
  CREATE INDEX idx_tracked_change_time ON tracked_app_change (effective_at);

  CREATE TABLE ingest_cursor (
    device_id TEXT PRIMARY KEY,
    queried_until INTEGER NOT NULL,
    state_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE usage_interval (
    device_id TEXT NOT NULL,
    start_at INTEGER NOT NULL,
    end_at INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('use', 'untracked', 'rest', 'gap')),
    package TEXT,
    PRIMARY KEY (device_id, start_at)
  );
  CREATE INDEX idx_interval_end ON usage_interval (device_id, end_at);

  CREATE TABLE daily_summary (
    device_id TEXT NOT NULL,
    local_date TEXT NOT NULL,
    package TEXT NOT NULL,
    active_ms INTEGER NOT NULL,
    visits INTEGER NOT NULL,
    openings INTEGER NOT NULL,
    covered_ms INTEGER NOT NULL,
    PRIMARY KEY (device_id, local_date, package)
  );

  CREATE TABLE focus_routine (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    work_min INTEGER NOT NULL,
    short_break_min INTEGER NOT NULL,
    long_break_min INTEGER NOT NULL,
    blocks INTEGER NOT NULL,
    long_break_every INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE focus_session (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    routine_json TEXT NOT NULL,
    intention TEXT,
    started_at INTEGER NOT NULL,
    blocks_json TEXT NOT NULL,
    breaks_json TEXT NOT NULL,
    ended_at INTEGER,
    end_reason TEXT,
    basis TEXT NOT NULL CHECK (basis IN ('observed', 'timer')),
    settled_at INTEGER
  );
  CREATE INDEX idx_session_started ON focus_session (started_at);

  CREATE TABLE reward_grant (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    block_idx INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('focus', 'completion')),
    coins INTEGER NOT NULL CHECK (coins > 0),
    local_date TEXT NOT NULL,
    basis TEXT NOT NULL CHECK (basis IN ('observed', 'timer')),
    granted_at INTEGER NOT NULL
  );
  CREATE INDEX idx_grant_date ON reward_grant (local_date);

  CREATE TABLE purchase (item_id TEXT PRIMARY KEY, price INTEGER NOT NULL, purchased_at INTEGER NOT NULL);

  CREATE TABLE equipped (slot TEXT PRIMARY KEY, item_id TEXT NOT NULL, updated_at INTEGER NOT NULL);

  CREATE TABLE condition_snapshot (
    at INTEGER PRIMARY KEY,
    engine_version TEXT NOT NULL,
    fog REAL NOT NULL,
    buildup REAL NOT NULL
  );

  CREATE TABLE log_entry (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    level TEXT NOT NULL,
    area TEXT NOT NULL,
    message TEXT NOT NULL,
    data_json TEXT
  );
  `,

  // 2 — sync: known devices, the upload queue, pull cursors, soft deletes, and device-scoped snapshots
  `
  CREATE TABLE device (
    id TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    name TEXT,
    covered_until INTEGER,
    history_epoch INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    tbl TEXT NOT NULL,
    pk TEXT NOT NULL,
    UNIQUE (tbl, pk)
  );

  CREATE TABLE sync_cursor (tbl TEXT PRIMARY KEY, pulled_until TEXT NOT NULL);

  ALTER TABLE focus_routine ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE focus_routine ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
  UPDATE focus_routine SET updated_at = created_at;
  ALTER TABLE equipped ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;

  CREATE TABLE condition_snapshot_v2 (
    device_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    engine_version TEXT NOT NULL,
    fog REAL NOT NULL,
    buildup REAL NOT NULL,
    PRIMARY KEY (device_id, at)
  );
  INSERT INTO condition_snapshot_v2 (device_id, at, engine_version, fog, buildup)
    SELECT COALESCE((SELECT value FROM meta WHERE key = 'device_id'), ''), at, engine_version, fog, buildup
    FROM condition_snapshot;
  DROP TABLE condition_snapshot;
  ALTER TABLE condition_snapshot_v2 RENAME TO condition_snapshot;

  ${outboxTriggers('usage_interval', `NEW.device_id || '|' || NEW.start_at`, OWN_DEVICE)}
  ${outboxTriggers('daily_summary', `NEW.device_id || '|' || NEW.local_date || '|' || NEW.package`, OWN_DEVICE)}
  ${outboxTriggers('condition_snapshot', `NEW.device_id || '|' || NEW.at`, OWN_DEVICE)}
  ${outboxTriggers('focus_session', 'NEW.id', OWN_DEVICE)}
  ${outboxTriggers('reward_grant', 'NEW.id')}
  ${outboxTriggers('purchase', 'NEW.item_id')}
  ${outboxTriggers('equipped', 'NEW.slot')}
  ${outboxTriggers('focus_routine', 'NEW.id')}
  ${outboxTriggers('preference', 'NEW.key', `NEW.key IN (${quoted(PREFERENCES_V2)})`)}
  `,

  // 3 — the AI plan, focus time per session (for insights), and two more settings that sync
  `
  ALTER TABLE focus_session ADD COLUMN focus_ms INTEGER;

  CREATE TABLE plan (
    id TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    intensity TEXT NOT NULL CHECK (intensity IN ('gentle', 'balanced', 'challenging')),
    facts_hash TEXT NOT NULL,
    facts_json TEXT NOT NULL,
    plan_json TEXT NOT NULL,
    model TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'paused', 'archived')),
    accepted_at INTEGER,
    paused_at INTEGER,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX idx_plan_status ON plan (status, created_at);

  CREATE TABLE plan_feedback (
    id TEXT PRIMARY KEY,
    plan_id TEXT NOT NULL,
    day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 7),
    rating TEXT NOT NULL CHECK (rating IN ('useful', 'too_hard')),
    note TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX idx_plan_feedback_plan ON plan_feedback (plan_id);

  DROP TRIGGER outbox_preference_insert;
  DROP TRIGGER outbox_preference_update;
  ${outboxTriggers('preference', 'NEW.key', `NEW.key IN (${quoted(PREFERENCES_V3)})`)}
  ${outboxTriggers('plan', 'NEW.id')}
  ${outboxTriggers('plan_feedback', 'NEW.id')}
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export type MigrateOptions = {
  /** Called before applying pending migrations to an existing database (current > 0), so the caller can back it up. */
  onBeforeUpgrade?: (fromVersion: number, toVersion: number) => Promise<void>;
  /** Called if a migration fails after `onBeforeUpgrade`, so the caller can restore the pre-migration backup. */
  onUpgradeFailed?: (fromVersion: number, toVersion: number, error: unknown) => Promise<void>;
  /** Called after an upgrade finishes cleanly, so temporary backup files can be removed. */
  onAfterUpgrade?: (fromVersion: number, toVersion: number) => Promise<void>;
};

export async function currentSchemaVersion(db: Db): Promise<number> {
  const row = await db.get<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

/** Applies pending migrations up to `target` (the latest by default). Tests use a lower target to start from an older schema. */
export async function migrate(
  db: Db,
  target: number = SCHEMA_VERSION,
  options: MigrateOptions = {},
): Promise<number> {
  const current = await currentSchemaVersion(db);
  if (current > SCHEMA_VERSION) {
    throw new Error(
      `The database is from a newer version of the app (schema ${current}, this app knows ${SCHEMA_VERSION}).`,
    );
  }
  const goal = Math.min(target, SCHEMA_VERSION);
  if (current >= goal) return current;

  const upgrading = current > 0;
  if (upgrading && options.onBeforeUpgrade) {
    await options.onBeforeUpgrade(current, goal);
  }

  try {
    for (let version = current; version < goal; version++) {
      await db.transaction(async (tx) => {
        await tx.exec(MIGRATIONS[version]);
        await tx.exec(`PRAGMA user_version = ${version + 1}`);
      });
    }
  } catch (error) {
    if (upgrading && options.onUpgradeFailed) {
      await options.onUpgradeFailed(current, goal, error);
    }
    throw error;
  }

  if (upgrading && options.onAfterUpgrade) {
    await options.onAfterUpgrade(current, goal);
  }
  return goal;
}
