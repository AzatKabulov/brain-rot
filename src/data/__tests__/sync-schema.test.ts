import { migrate, SCHEMA_VERSION } from '../migrations';
import { setMeta, setPreferences } from '../repos/basics';
import { saveCustomRoutine, saveSession } from '../repos/focus';
import { buyItem, equip, getEquipped, insertGrants } from '../repos/rewards';
import { clearOutbox, enqueueAll, outboxSize, setSyncEnabled, withoutQueueing } from '../repos/sync';
import { appendIntervals, latestSnapshot, replaceSummariesFrom, saveSnapshot } from '../repos/usage';
import { BUILTIN_ROUTINES } from '../../domain/focus/routines';
import { startSession } from '../../domain/focus/session';
import { computeGrants } from '../../domain/rewards/coins';
import { createTestDb, type TestDb } from './nodeDb';

const SELF = 'dev-self';
const OTHER = 'dev-other';
const T0 = new Date(2026, 9, 11, 10, 0, 0).getTime();
const MIN = 60_000;

let db: TestDb;
afterEach(() => db.close());

const queued = async () =>
  (await db.all<{ tbl: string; pk: string }>('SELECT tbl, pk FROM outbox ORDER BY tbl, pk')).map(
    (r) => `${r.tbl}:${r.pk}`,
  );

async function linked() {
  db = await createTestDb();
  await setMeta(db, 'device_id', SELF);
  await setSyncEnabled(db, true);
}

const grants = (sessionId: string) =>
  computeGrants({
    settlement: {
      id: sessionId,
      qualified: true,
      blocks: [{ eligibleMs: 25 * MIN, useMs: 0, gapMs: 0, completed: true, bonus: 0 }],
    } as never,
    sessionStart: T0,
    grantedToday: 0,
    now: T0,
  });

describe('upgrading from schema 1 (a Phase 3 database)', () => {
  test('keeps every row and fills in what sync needs', async () => {
    db = await createTestDb(1);
    expect((await db.get<{ user_version: number }>('PRAGMA user_version'))?.user_version).toBe(1);
    await setMeta(db, 'device_id', SELF);
    await db.run('INSERT INTO condition_snapshot (at, engine_version, fog, buildup) VALUES (?, ?, ?, ?)', [
      T0,
      'v2',
      3,
      4,
    ]);
    await db.run(
      'INSERT INTO focus_routine (id, name, work_min, short_break_min, long_break_min, blocks, long_break_every, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ['r1', 'Deep', 40, 8, 20, 3, 0, T0],
    );
    await db.run('INSERT INTO equipped (slot, item_id, updated_at) VALUES (?, ?, ?)', ['hat', 'hat-party', T0]);
    await db.run('INSERT INTO purchase (item_id, price, purchased_at) VALUES (?, ?, ?)', ['hat-party', 40, T0]);

    expect(await migrate(db)).toBe(SCHEMA_VERSION);

    // The snapshot now belongs to this device.
    expect(await latestSnapshot(db, SELF)).toEqual({ at: T0, engineVersion: 'v2', fog: 3, buildup: 4 });
    // Routines carry a change time and are not deleted; equipped items are not deleted.
    expect(await db.get('SELECT updated_at, deleted FROM focus_routine WHERE id = ?', ['r1'])).toEqual({
      updated_at: T0,
      deleted: 0,
    });
    expect(await getEquipped(db)).toEqual({ hat: 'hat-party' });
    expect(await db.get('SELECT COUNT(*) AS n FROM purchase')).toEqual({ n: 1 });
    // Nothing was queued: the device is still a guest.
    expect(await outboxSize(db)).toBe(0);
  });
});

describe('the upload queue', () => {
  test('a guest queues nothing, whatever it writes', async () => {
    db = await createTestDb();
    await setMeta(db, 'device_id', SELF);
    await appendIntervals(db, SELF, [{ start: T0, end: T0 + MIN, kind: 'untracked' }]);
    await insertGrants(db, grants('s1'));
    await buyItem(db, 'hat-party', T0);
    await setPreferences(db, { name: 'Pip' }, T0);
    await saveCustomRoutine(db, { ...BUILTIN_ROUTINES[0], id: 'r1', kind: 'custom', builtin: false }, T0);
    expect(await outboxSize(db)).toBe(0);
  });

  test('a linked device queues its own observations, sessions, coins, purchases, cosmetics, routines, and synced settings', async () => {
    await linked();
    await appendIntervals(db, SELF, [{ start: T0, end: T0 + MIN, kind: 'untracked' }]);
    await replaceSummariesFrom(db, SELF, '2026-10-11', [
      { localDate: '2026-10-11', packageName: '*', activeMs: 1, visits: 0, openings: 0, coveredMs: 1 },
    ]);
    await saveSnapshot(db, SELF, { at: T0, engineVersion: 'v', fog: 1, buildup: 1 });
    await saveSession(db, SELF, startSession({ id: 's1', routine: BUILTIN_ROUTINES[0], now: T0, basis: 'observed' }));
    await insertGrants(db, grants('s1'));
    await insertGrants(db, grants('s2'));
    expect(await buyItem(db, 'hat-party', T0)).toMatchObject({ ok: true });
    await equip(db, 'hat', 'hat-party', T0);
    await saveCustomRoutine(db, { ...BUILTIN_ROUTINES[0], id: 'r1', kind: 'custom', builtin: false }, T0);
    await setPreferences(db, { name: 'Pip', reminders: false, motion: 'still', onboarded: true }, T0);

    const entries = await queued();
    expect(entries).toEqual(
      expect.arrayContaining([
        `usage_interval:${SELF}|${T0}`,
        `daily_summary:${SELF}|2026-10-11|*`,
        `condition_snapshot:${SELF}|${T0}`,
        'focus_session:s1',
        'reward_grant:s1:0:focus',
        'reward_grant:s1:0:completion',
        'purchase:hat-party',
        'equipped:hat',
        'focus_routine:r1',
        'preference:name',
        'preference:reminders',
        'preference:motion',
      ]),
    );
    expect(entries.some((e) => e === 'preference:onboarded')).toBe(false); // setup state stays on the device
  });

  test('changes to one row share one entry', async () => {
    await linked();
    await appendIntervals(db, SELF, [{ start: T0, end: T0 + MIN, kind: 'untracked' }]);
    await appendIntervals(db, SELF, [{ start: T0 + MIN, end: T0 + 2 * MIN, kind: 'untracked' }]); // extends the row
    await setPreferences(db, { name: 'A' }, T0);
    await setPreferences(db, { name: 'B' }, T0 + 1);
    expect(await queued()).toEqual([`preference:name`, `usage_interval:${SELF}|${T0}`]);
  });

  test('rows written by another device are never queued: it is the single writer of its own', async () => {
    await linked();
    await appendIntervals(db, OTHER, [{ start: T0, end: T0 + MIN, kind: 'untracked' }]);
    await saveSession(db, OTHER, startSession({ id: 'theirs', routine: BUILTIN_ROUTINES[0], now: T0, basis: 'timer' }));
    await saveSnapshot(db, OTHER, { at: T0, engineVersion: 'v', fog: 1, buildup: 1 });
    expect(await outboxSize(db)).toBe(0);
  });

  test('rows applied from the account do not bounce back, and the switch is restored afterwards', async () => {
    await linked();
    await withoutQueueing(db, async (tx) => {
      await insertGrants(tx, grants('from-server'));
      await setPreferences(tx, { name: 'FromServer' }, T0);
    });
    expect(await outboxSize(db)).toBe(0);
    await setPreferences(db, { name: 'Mine' }, T0 + 1);
    expect(await queued()).toEqual(['preference:name']);
  });

  test('a failed apply leaves the switch off nowhere: later writes are queued again', async () => {
    await linked();
    await expect(
      withoutQueueing(db, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    await setPreferences(db, { name: 'After' }, T0);
    expect(await queued()).toEqual(['preference:name']);
  });

  test('unequipping and deleting a routine are queued as soft deletes', async () => {
    await linked();
    await buyItem(db, 'hat-party', T0).catch(() => undefined);
    await db.run('INSERT INTO purchase (item_id, price, purchased_at) VALUES (?, ?, ?)', ['hat-party', 40, T0]);
    await equip(db, 'hat', 'hat-party', T0);
    await clearOutbox(db);
    await equip(db, 'hat', null, T0 + 5);
    expect(await queued()).toEqual(['equipped:hat']);
    expect(await db.get('SELECT deleted, updated_at FROM equipped WHERE slot = ?', ['hat'])).toEqual({
      deleted: 1,
      updated_at: T0 + 5,
    });
  });

  test('linking queues exactly what the triggers would have queued, so nothing is missed or invented', async () => {
    await linked();
    await appendIntervals(db, SELF, [
      { start: T0, end: T0 + MIN, kind: 'untracked' },
      { start: T0 + MIN, end: T0 + 2 * MIN, kind: 'use', packageName: 'com.example.app' },
    ]);
    await appendIntervals(db, OTHER, [{ start: T0, end: T0 + MIN, kind: 'untracked' }]);
    await replaceSummariesFrom(db, SELF, '2026-10-11', [
      { localDate: '2026-10-11', packageName: '*', activeMs: 1, visits: 0, openings: 0, coveredMs: 1 },
      { localDate: '2026-10-11', packageName: 'com.example.app', activeMs: 1, visits: 1, openings: 0, coveredMs: 1 },
    ]);
    await saveSnapshot(db, SELF, { at: T0, engineVersion: 'v', fog: 1, buildup: 1 });
    await saveSession(db, SELF, startSession({ id: 's1', routine: BUILTIN_ROUTINES[0], now: T0, basis: 'observed' }));
    await saveSession(db, OTHER, startSession({ id: 's2', routine: BUILTIN_ROUTINES[0], now: T0, basis: 'timer' }));
    await insertGrants(db, grants('s1'));
    await buyItem(db, 'hat-party', T0).catch(() => undefined);
    await db.run('INSERT OR IGNORE INTO purchase (item_id, price, purchased_at) VALUES (?, ?, ?)', [
      'hat-party',
      40,
      T0,
    ]);
    await equip(db, 'hat', 'hat-party', T0);
    await saveCustomRoutine(db, { ...BUILTIN_ROUTINES[0], id: 'r1', kind: 'custom', builtin: false }, T0);
    await setPreferences(db, { name: 'Pip', onboarded: true }, T0);

    const byTriggers = await queued();
    await clearOutbox(db);
    await enqueueAll(db, SELF);
    expect(await queued()).toEqual(byTriggers);
  });
});
