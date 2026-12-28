import { currentSchemaVersion, migrate, SCHEMA_VERSION } from '../migrations';
import { getPreferences, readLog, setMeta, setPreferences } from '../repos/basics';
import { listCustomRoutines, listRecentSessions } from '../repos/focus';
import { coinBalance, getEquipped, ownedItemIds } from '../repos/rewards';
import { outboxSize, setSyncEnabled } from '../repos/sync';
import { currentTracked, latestSnapshot, loadIntervals, loadSummaries } from '../repos/usage';
import { createTestDb, type TestDb } from './nodeDb';

const SELF = 'dev-upgrade';
const T0 = new Date(2026, 9, 11, 9, 0, 0).getTime();
const MIN = 60_000;

let db: TestDb;
afterEach(() => db.close());

describe('schema upgrade and rollback guarantees', () => {
  test('upgrading a populated v1 database to latest keeps every record and invokes backup lifecycle hooks', async () => {
    db = await createTestDb(1);
    await setMeta(db, 'device_id', SELF);
    await db.run('INSERT INTO preference (key, value_json, updated_at) VALUES (?, ?, ?)', ['name', '"Mochi"', T0]);
    await db.run('INSERT INTO preference (key, value_json, updated_at) VALUES (?, ?, ?)', ['onboarded', 'true', T0]);
    await db.run(
      'INSERT INTO tracked_app_change (package, action, effective_at, source) VALUES (?, ?, ?, ?)',
      ['com.zhiliaoapp.musically', 'add', T0, 'setup'],
    );
    await db.run(
      'INSERT INTO usage_interval (device_id, start_at, end_at, kind, package) VALUES (?, ?, ?, ?, ?)',
      [SELF, T0, T0 + 15 * MIN, 'use', 'com.zhiliaoapp.musically'],
    );
    await db.run(
      'INSERT INTO daily_summary (device_id, local_date, package, active_ms, visits, openings, covered_ms) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [SELF, '2026-10-11', '*', 15 * MIN, 1, 1, 60 * MIN],
    );
    await db.run(
      'INSERT INTO focus_routine (id, name, work_min, short_break_min, long_break_min, blocks, long_break_every, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ['rt-1', 'Study Sprint', 30, 5, 15, 2, 0, T0],
    );
    await db.run(
      'INSERT INTO focus_session (id, device_id, routine_json, intention, started_at, blocks_json, breaks_json, ended_at, end_reason, basis, settled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        'sess-1',
        SELF,
        JSON.stringify({ id: 'rt-1', name: 'Study Sprint', kind: 'custom', builtin: false, workMin: 30, shortBreakMin: 5, longBreakMin: 15, blocks: 2, longBreakEvery: 0 }),
        'Notes',
        T0 + 20 * MIN,
        JSON.stringify([{ start: T0 + 20 * MIN, end: T0 + 50 * MIN }]),
        JSON.stringify([]),
        T0 + 50 * MIN,
        'completed',
        'observed',
        T0 + 50 * MIN,
      ],
    );
    await db.run(
      'INSERT INTO reward_grant (id, session_id, block_idx, kind, coins, local_date, basis, granted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ['sess-1:0:focus', 'sess-1', 0, 'focus', 65, '2026-10-11', 'observed', T0 + 50 * MIN],
    );
    await db.run('INSERT INTO purchase (item_id, price, purchased_at) VALUES (?, ?, ?)', ['hat-party', 40, T0 + 55 * MIN]);
    await db.run('INSERT INTO equipped (slot, item_id, updated_at) VALUES (?, ?, ?)', ['hat', 'hat-party', T0 + 55 * MIN]);
    await db.run('INSERT INTO condition_snapshot (at, engine_version, fog, buildup) VALUES (?, ?, ?, ?)', [
      T0,
      'condition-v2',
      12,
      8,
    ]);
    await db.run('INSERT INTO log_entry (at, level, area, message, data_json) VALUES (?, ?, ?, ?, ?)', [
      T0,
      'info',
      'setup',
      'v1 install',
      null,
    ]);

    const events: string[] = [];
    const version = await migrate(db, SCHEMA_VERSION, {
      onBeforeUpgrade: async (from, to) => {
        events.push(`before:${from}->${to}`);
      },
      onAfterUpgrade: async (from, to) => {
        events.push(`after:${from}->${to}`);
      },
      onUpgradeFailed: async () => {
        events.push('failed');
      },
    });

    expect(version).toBe(SCHEMA_VERSION);
    expect(await currentSchemaVersion(db)).toBe(SCHEMA_VERSION);
    expect(events).toEqual([`before:1->${SCHEMA_VERSION}`, `after:1->${SCHEMA_VERSION}`]);

    // Every piece of user data survived intact.
    expect(await getPreferences(db)).toMatchObject({ name: 'Mochi', onboarded: true, aiSharing: false });
    expect(await currentTracked(db)).toEqual(['com.zhiliaoapp.musically']);
    expect(await loadIntervals(db, SELF)).toHaveLength(1);
    expect(await loadSummaries(db, SELF, '2026-10-11', '2026-10-11')).toHaveLength(1);
    expect(await listCustomRoutines(db)).toHaveLength(1);
    expect(await listRecentSessions(db, 10)).toHaveLength(1);
    expect(await coinBalance(db)).toBe(25);
    expect(await ownedItemIds(db)).toEqual(['hat-party']);
    expect(await getEquipped(db)).toEqual({ hat: 'hat-party' });
    expect(await latestSnapshot(db, SELF)).toEqual({ at: T0, engineVersion: 'condition-v2', fog: 12, buildup: 8 });
    expect((await readLog(db, 10)).map((l) => l.message)).toEqual(['v1 install']);

    // Post-upgrade v3 triggers work cleanly once linked.
    await setSyncEnabled(db, true);
    await setPreferences(db, { aiSharing: true, coachIntensity: 'gentle' }, T0 + 60 * MIN);
    expect(await outboxSize(db)).toBe(2);
  });

  test('fresh install (version 0) does not invoke upgrade backup hooks', async () => {
    db = await createTestDb(0);
    const events: string[] = [];
    await migrate(db, SCHEMA_VERSION, {
      onBeforeUpgrade: async () => {
        events.push('before');
      },
      onAfterUpgrade: async () => {
        events.push('after');
      },
    });
    expect(events).toEqual([]);
  });

  test('a database from a newer schema version is refused without modifying it', async () => {
    db = await createTestDb();
    await db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 5}`);
    await expect(migrate(db)).rejects.toThrow(/newer version of the app/);
    expect(await currentSchemaVersion(db)).toBe(SCHEMA_VERSION + 5);
  });

  test('a failed upgrade calls onUpgradeFailed so the backup can be restored', async () => {
    db = await createTestDb(1);
    // Deliberately create a conflicting table so migration 2 fails inside its transaction.
    await db.exec('CREATE TABLE device (id TEXT PRIMARY KEY)');
    const events: string[] = [];
    await expect(
      migrate(db, SCHEMA_VERSION, {
        onBeforeUpgrade: async (from, to) => {
          events.push(`before:${from}->${to}`);
        },
        onUpgradeFailed: async (from, to) => {
          events.push(`failed:${from}->${to}`);
        },
        onAfterUpgrade: async () => {
          events.push('after');
        },
      }),
    ).rejects.toThrow();

    expect(events).toEqual([`before:1->${SCHEMA_VERSION}`, `failed:1->${SCHEMA_VERSION}`]);
    // Transaction rolled back cleanly, leaving schema version at 1.
    expect(await currentSchemaVersion(db)).toBe(1);
  });
});
