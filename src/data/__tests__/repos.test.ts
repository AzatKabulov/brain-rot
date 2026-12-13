import { BUILTIN_ROUTINES } from '../../domain/focus/routines';
import { endSession, startSession } from '../../domain/focus/session';
import { computeGrants } from '../../domain/rewards/coins';
import { EMPTY_STATE } from '../../domain/usage/normalize';
import { migrate, SCHEMA_VERSION } from '../migrations';
import {
  DEFAULT_PREFERENCES,
  ensureDeviceId,
  getMeta,
  getPreferences,
  readLog,
  setMeta,
  setPreferences,
  writeLog,
} from '../repos/basics';
import {
  deleteCustomRoutine,
  getActiveSession,
  getSession,
  listCustomRoutines,
  listOpenSessionsElsewhere,
  listRecentSessions,
  listSessionsSince,
  listUnsettledSessions,
  saveCustomRoutine,
  saveSession,
} from '../repos/focus';
import {
  buyItem,
  coinBalance,
  coinsGrantedOn,
  equip,
  getEquipped,
  insertGrants,
  listGrants,
  ownedItemIds,
  totalEarned,
} from '../repos/rewards';
import {
  appendIntervals,
  clearUsageHistory,
  currentTracked,
  deleteSnapshotsBefore,
  getCursor,
  listTrackedChanges,
  loadIntervals,
  loadSummaries,
  pruneIntervalsBefore,
  replaceSummariesFrom,
  saveCursor,
  saveSnapshot,
  setTracked,
  latestSnapshot,
  trackedSelection,
} from '../repos/usage';
import { createTestDb, type TestDb } from './nodeDb';

const DEVICE = 'dev1';
const T0 = new Date(2026, 9, 11, 12, 0, 0).getTime();
const MIN = 60_000;

let db: TestDb;
beforeEach(async () => {
  db = await createTestDb();
});
afterEach(() => db.close());

test('migrations bring a fresh database to the current version and can be re-run safely', async () => {
  expect((await db.get<{ user_version: number }>('PRAGMA user_version'))?.user_version).toBe(SCHEMA_VERSION);
  await migrate(db);
  expect(await migrate(db)).toBe(SCHEMA_VERSION);
  const tables = (
    await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
  ).map((t) => t.name);
  expect(tables).toEqual(
    expect.arrayContaining([
      'meta',
      'preference',
      'tracked_app_change',
      'ingest_cursor',
      'usage_interval',
      'daily_summary',
      'focus_session',
      'reward_grant',
      'purchase',
      'equipped',
      'condition_snapshot',
      'log_entry',
    ]),
  );
});

test('a failed transaction rolls everything back', async () => {
  await expect(
    db.transaction(async (tx) => {
      await tx.run('INSERT INTO meta (key, value) VALUES (?, ?)', ['a', '1']);
      throw new Error('boom');
    }),
  ).rejects.toThrow('boom');
  expect(await getMeta(db, 'a')).toBeNull();
});

test('the device id is created once and stays', async () => {
  const first = await ensureDeviceId(db);
  expect(first).toMatch(/^dev_/);
  expect(await ensureDeviceId(db)).toBe(first);
  await setMeta(db, 'k', 'v');
  await setMeta(db, 'k', 'w');
  expect(await getMeta(db, 'k')).toBe('w');
});

test('preferences default, update in part, and ignore unknown keys', async () => {
  expect(await getPreferences(db)).toEqual(DEFAULT_PREFERENCES);
  await setPreferences(db, { name: 'Pip', onboarded: true }, T0);
  await setPreferences(db, { reminders: false }, T0);
  expect(await getPreferences(db)).toEqual({ ...DEFAULT_PREFERENCES, name: 'Pip', onboarded: true, reminders: false });
  await setPreferences(db, { bogus: 1 } as never, T0);
  expect((await db.all('SELECT key FROM preference WHERE key = ?', ['bogus'])).length).toBe(0);
});

test('the log keeps only the newest entries', async () => {
  for (let i = 0; i < 2010; i++)
    await writeLog(db, T0 + i, i % 2 ? 'warn' : 'info', 'test', `m${i}`, i === 5 ? { a: 1 } : undefined);
  const entries = await readLog(db, 5000);
  expect(entries).toHaveLength(2000);
  expect(entries[0].message).toBe('m2009');
  expect(entries[entries.length - 1].message).toBe('m10');
});

test('tracked apps keep a history; changes are idempotent and apply from their moment', async () => {
  expect(await setTracked(db, ['tiktok', 'insta', 'tiktok'], 'add', T0, 'setup')).toBe(2);
  expect(await setTracked(db, ['tiktok'], 'add', T0 + MIN, 'sheet')).toBe(0);
  expect(await currentTracked(db)).toEqual(['insta', 'tiktok']);
  expect(await setTracked(db, ['insta', 'never-added'], 'remove', T0 + 5 * MIN, 'sheet')).toBe(1);
  expect(await currentTracked(db)).toEqual(['tiktok']);
  expect(await setTracked(db, ['insta'], 'add', T0 + 10 * MIN, 'sheet')).toBe(1);
  expect(await listTrackedChanges(db)).toHaveLength(4);
  const selection = await trackedSelection(db);
  expect(selection.isTracked('insta', T0 + 2 * MIN)).toBe(true);
  expect(selection.isTracked('insta', T0 + 6 * MIN)).toBe(false);
  expect(selection.isTracked('insta', T0 + 11 * MIN)).toBe(true);
});

test('intervals append, merge when they continue the last one, and refuse overlaps', async () => {
  await appendIntervals(db, DEVICE, [
    { start: T0, end: T0 + 10 * MIN, kind: 'rest' },
    { start: T0 + 10 * MIN, end: T0 + 20 * MIN, kind: 'use', packageName: 'tiktok' },
  ]);
  await appendIntervals(db, DEVICE, [
    { start: T0 + 20 * MIN, end: T0 + 25 * MIN, kind: 'use', packageName: 'tiktok' }, // continues the last interval
    { start: T0 + 25 * MIN, end: T0 + 30 * MIN, kind: 'use', packageName: 'insta' }, // a different app
    { start: T0 + 30 * MIN, end: T0 + 40 * MIN, kind: 'gap' },
  ]);
  expect(await loadIntervals(db, DEVICE)).toEqual([
    { start: T0, end: T0 + 10 * MIN, kind: 'rest' },
    { start: T0 + 10 * MIN, end: T0 + 25 * MIN, kind: 'use', packageName: 'tiktok' },
    { start: T0 + 25 * MIN, end: T0 + 30 * MIN, kind: 'use', packageName: 'insta' },
    { start: T0 + 30 * MIN, end: T0 + 40 * MIN, kind: 'gap' },
  ]);
  await expect(
    appendIntervals(db, DEVICE, [{ start: T0 + 35 * MIN, end: T0 + 50 * MIN, kind: 'rest' }]),
  ).rejects.toThrow(/overlap/);
  expect((await loadIntervals(db, DEVICE, T0 + 26 * MIN)).map((i) => i.kind)).toEqual(['use', 'gap']);
  expect(await pruneIntervalsBefore(db, DEVICE, T0 + 25 * MIN)).toBe(2);
  expect(await loadIntervals(db, 'other-device')).toEqual([]);
});

test('the ingestion cursor round-trips the normalizer state', async () => {
  expect(await getCursor(db, DEVICE)).toBeNull();
  const state = {
    ...EMPTY_STATE,
    screenOn: true,
    resumed: [['tiktok', ['Main']]] as [string, string[]][],
    order: ['tiktok'],
  };
  await saveCursor(db, DEVICE, { queriedUntil: T0, state }, T0);
  await saveCursor(db, DEVICE, { queriedUntil: T0 + MIN, state }, T0 + MIN);
  expect(await getCursor(db, DEVICE)).toEqual({ queriedUntil: T0 + MIN, state });
});

test('daily summaries are replaced from a date on and keep earlier days', async () => {
  const row = (localDate: string, packageName: string, activeMs: number) => ({
    localDate,
    packageName,
    activeMs,
    visits: 1,
    openings: 1,
    coveredMs: 1000,
  });
  await replaceSummariesFrom(db, DEVICE, '2026-10-10', [row('2026-10-10', '*', 5), row('2026-10-11', '*', 6)]);
  await replaceSummariesFrom(db, DEVICE, '2026-10-11', [
    row('2026-10-09', '*', 99),
    row('2026-10-11', '*', 7),
    row('2026-10-11', 'tiktok', 3),
  ]);
  const rows = await loadSummaries(db, DEVICE, '2026-10-01', '2026-10-31');
  expect(rows.map((r) => [r.localDate, r.packageName, r.activeMs])).toEqual([
    ['2026-10-10', '*', 5],
    ['2026-10-11', '*', 7],
    ['2026-10-11', 'tiktok', 3],
  ]);
});

test('snapshots store the settled state that starts a timeline, per device', async () => {
  await saveSnapshot(db, DEVICE, { at: T0, engineVersion: 'condition-v2', fog: 12.5, buildup: 3 });
  await saveSnapshot(db, DEVICE, { at: T0, engineVersion: 'condition-v2', fog: 13, buildup: 4 });
  expect(await latestSnapshot(db, DEVICE)).toEqual({ at: T0, engineVersion: 'condition-v2', fog: 13, buildup: 4 });
  await saveSnapshot(db, DEVICE, { at: T0 + 5, engineVersion: 'condition-v2', fog: 1, buildup: 1 });
  expect((await latestSnapshot(db, DEVICE))?.at).toBe(T0 + 5);
  expect(await latestSnapshot(db, 'other-device')).toBeNull();
  await deleteSnapshotsBefore(db, DEVICE, T0 + 1);
  expect((await latestSnapshot(db, DEVICE))?.at).toBe(T0 + 5);
  await deleteSnapshotsBefore(db, DEVICE, T0 + 10);
  expect(await latestSnapshot(db, DEVICE)).toBeNull();
});

test('focus sessions save, update, and are found as active or unsettled', async () => {
  const routine = BUILTIN_ROUTINES[0];
  const a = startSession({ id: 'a', routine, intention: 'Revise', now: T0, basis: 'observed' });
  await saveSession(db, DEVICE, a);
  expect(await getActiveSession(db, DEVICE)).toEqual(a);
  const ended = endSession(a, T0 + 12 * MIN);
  await saveSession(db, DEVICE, ended);
  expect(await getActiveSession(db, DEVICE)).toBeNull();
  expect((await listUnsettledSessions(db, DEVICE)).map((s) => s.id)).toEqual(['a']);
  await saveSession(db, DEVICE, { ...ended, settledAt: T0 + 13 * MIN });
  expect(await listUnsettledSessions(db, DEVICE)).toEqual([]);
  expect(await getSession(db, 'a')).toMatchObject({
    endReason: 'early',
    settledAt: T0 + 13 * MIN,
    intention: 'Revise',
  });
  const b = startSession({ id: 'b', routine, now: T0 + 60 * MIN, basis: 'timer' });
  await saveSession(db, DEVICE, b);
  expect((await listSessionsSince(db, T0 + 30 * MIN)).map((s) => s.id)).toEqual(['b']);
  expect((await listSessionsSince(db, T0)).map((s) => s.id)).toEqual(['a', 'b']);
  expect((await listRecentSessions(db, 1)).map((r) => r.session.id)).toEqual(['b']);
  expect((await listRecentSessions(db, 5, DEVICE)).map((r) => r.deviceId)).toEqual([DEVICE, DEVICE]);
  expect(await listRecentSessions(db, 5, 'other-device')).toEqual([]);
});

test('sessions of every device feed the engine, and open sessions elsewhere are found', async () => {
  const routine = BUILTIN_ROUTINES[0];
  await saveSession(db, DEVICE, startSession({ id: 'mine', routine, now: T0, basis: 'observed' }));
  await saveSession(db, 'iphone', startSession({ id: 'theirs', routine, now: T0 + 5 * MIN, basis: 'timer' }));
  expect((await listSessionsSince(db, T0)).map((s) => s.id)).toEqual(['mine', 'theirs']);
  expect((await listOpenSessionsElsewhere(db, DEVICE)).map((r) => [r.session.id, r.deviceId])).toEqual([
    ['theirs', 'iphone'],
  ]);
  expect(await getActiveSession(db, DEVICE)).toMatchObject({ id: 'mine' });
});

test('saved routines can be created, changed, and deleted', async () => {
  const custom = {
    ...BUILTIN_ROUTINES[0],
    id: 'r1',
    name: ' Deep work ',
    kind: 'custom' as const,
    builtin: false,
    workMin: 50,
  };
  await saveCustomRoutine(db, custom, T0);
  await saveCustomRoutine(db, { ...custom, workMin: 60 }, T0);
  const list = await listCustomRoutines(db);
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ id: 'r1', name: 'Deep work', workMin: 60, kind: 'custom', builtin: false });
  await deleteCustomRoutine(db, 'r1', T0 + 1);
  expect(await listCustomRoutines(db)).toEqual([]);
  // The row stays as a tombstone, so the deletion can reach the account's other devices.
  expect(await db.get('SELECT deleted, updated_at FROM focus_routine WHERE id = ?', ['r1'])).toEqual({
    deleted: 1,
    updated_at: T0 + 1,
  });
  await saveCustomRoutine(db, { ...custom, workMin: 70 }, T0 + 2);
  expect((await listCustomRoutines(db)).map((r) => r.workMin)).toEqual([70]);
});

const grantsFor = (sessionId: string, minutes: number, now = T0) =>
  computeGrants({
    settlement: {
      id: sessionId,
      qualifiedAtMs: 1,
      blocks: [{ eligibleMs: minutes * MIN, useMs: 0, gapMs: 0, completed: true, bonus: [1, 1] }],
    },
    sessionStart: now,
    grantedToday: 0,
    now,
  });

test('grants are idempotent: inserting the same session twice adds nothing', async () => {
  const grants = grantsFor('s1', 25);
  expect(await insertGrants(db, grants)).toBe(2);
  expect(await insertGrants(db, grants)).toBe(0);
  expect(await totalEarned(db)).toBe(30);
  expect(await listGrants(db, 's1')).toHaveLength(2);
  await insertGrants(db, grantsFor('s2', 12));
  const date = grants[0].localDate;
  expect(await coinsGrantedOn(db, date)).toBe(30 + 12 + 2);
  expect(await coinsGrantedOn(db, date, 's2')).toBe(30);
});

test('purchases are atomic and checked against the balance', async () => {
  await insertGrants(db, grantsFor('s1', 25)); // 30 coins
  expect(await buyItem(db, 'hat-party', T0)).toEqual({ ok: false, reason: 'not-enough-coins' });
  await insertGrants(db, grantsFor('s2', 25)); // 60 coins
  expect(await buyItem(db, 'hat-party', T0)).toEqual({ ok: true, balance: 20 });
  expect(await buyItem(db, 'hat-party', T0)).toEqual({ ok: false, reason: 'already-owned' });
  expect(await buyItem(db, 'nope', T0)).toEqual({ ok: false, reason: 'unknown-item' });
  expect(await coinBalance(db)).toBe(20);
  expect(await ownedItemIds(db)).toEqual(['hat-party']);
});

test('only owned items of the right slot can be worn, and a slot can be emptied', async () => {
  await insertGrants(db, grantsFor('s1', 25));
  await insertGrants(db, grantsFor('s2', 25));
  await buyItem(db, 'hat-party', T0);
  expect(await equip(db, 'hat', 'hat-beanie', T0)).toBe(false); // not owned
  expect(await equip(db, 'tint', 'hat-party', T0)).toBe(false); // wrong slot
  expect(await equip(db, 'hat', 'hat-party', T0)).toBe(true);
  expect(await getEquipped(db)).toEqual({ hat: 'hat-party' });
  expect(await equip(db, 'hat', null, T0)).toBe(true);
  expect(await getEquipped(db)).toEqual({});
});

test('clearing history keeps coins, purchases, and cosmetics and restarts tracking now', async () => {
  await insertGrants(db, grantsFor('s1', 25));
  await insertGrants(db, grantsFor('s2', 25));
  await buyItem(db, 'hat-party', T0);
  await appendIntervals(db, DEVICE, [{ start: T0, end: T0 + 10 * MIN, kind: 'rest' }]);
  await replaceSummariesFrom(db, DEVICE, '2026-10-11', [
    { localDate: '2026-10-11', packageName: '*', activeMs: 1, visits: 0, openings: 0, coveredMs: 1 },
  ]);
  await saveSnapshot(db, DEVICE, { at: T0, engineVersion: 'v', fog: 1, buildup: 1 });
  await saveSnapshot(db, 'other-device', { at: T0, engineVersion: 'v', fog: 1, buildup: 1 });
  await saveSession(db, DEVICE, startSession({ id: 'a', routine: BUILTIN_ROUTINES[0], now: T0, basis: 'observed' }));
  await clearUsageHistory(db, DEVICE, T0 + 20 * MIN);
  expect(await loadIntervals(db, DEVICE)).toEqual([]);
  expect(await loadSummaries(db, DEVICE, '2000-01-01', '2100-01-01')).toEqual([]);
  expect(await getActiveSession(db, DEVICE)).toBeNull();
  expect(await getCursor(db, DEVICE)).toEqual({ queriedUntil: T0 + 20 * MIN, state: EMPTY_STATE });
  expect(await latestSnapshot(db, DEVICE)).toBeNull();
  expect(await latestSnapshot(db, 'other-device')).not.toBeNull(); // another device's snapshots are not ours to clear
  expect(await coinBalance(db)).toBe(20);
  expect(await ownedItemIds(db)).toEqual(['hat-party']);
});
