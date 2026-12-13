import { setPreferences } from '../../data/repos/basics';
import { getActiveSession, getSession } from '../../data/repos/focus';
import { coinBalance, listGrants, totalEarned } from '../../data/repos/rewards';
import { BUILTIN_ROUTINES, type Routine } from '../../domain/focus/routines';
import { COIN_RULES } from '../../domain/rewards/coins';
import { readBrain } from '../condition';
import { endFocus, reconcileFocus, startFocus } from '../focus';
import { ingest } from '../ingest';
import { at, harness, HOUR, leaveApp, MIN, openApp, TIKTOK, unlock, type Harness } from './testing';

const T0 = at(0, 14);

const oneBlock = (workMin = 25, extra: Partial<Routine> = {}): Routine => ({
  id: 'one',
  name: 'One block',
  kind: 'custom',
  workMin,
  shortBreakMin: 5,
  longBreakMin: 15,
  blocks: 1,
  longBreakEvery: 0,
  builtin: false,
  ...extra,
});

let h: Harness;
beforeEach(async () => {
  h = await harness(T0 - 2 * HOUR);
  h.source.add(...unlock(T0 - 90 * MIN)); // the phone has been on, in the launcher
});
afterEach(() => h.db.close());

const begin = async (routine: Routine, intention: string | null = null) => {
  h.clock.now = T0;
  return startFocus(h.deps, routine, intention);
};

test('starting a session saves it and arms the monitor for the work blocks only', async () => {
  const session = await begin(BUILTIN_ROUTINES[0], 'Revise chapter 3');
  expect(session).toMatchObject({ intention: 'Revise chapter 3', basis: 'observed', endedAt: null });
  expect(await getActiveSession(h.db, h.deviceId)).toEqual(session);
  expect(h.monitor.started).toHaveLength(1);
  const config = h.monitor.started[0];
  expect(config).toMatchObject({
    sessionId: session.id,
    packages: [INSTAGRAM_PKG, TIKTOK].sort(),
    remind: true,
    cooldownMs: 5 * MIN,
  });
  expect(config.windows).toEqual([
    T0,
    T0 + 25 * MIN,
    T0 + 30 * MIN,
    T0 + 55 * MIN,
    T0 + 60 * MIN,
    T0 + 85 * MIN,
    T0 + 90 * MIN,
    T0 + 115 * MIN,
  ]);
  expect(config.untilMs).toBe(T0 + 115 * MIN);
});

const INSTAGRAM_PKG = 'com.instagram.android';

test('only one session can run at a time', async () => {
  const first = await begin(oneBlock());
  const second = await startFocus(h.deps, oneBlock(50), null);
  expect(second.id).toBe(first.id);
  expect(h.monitor.started).toHaveLength(1);
});

test('a clean 25-minute block earns 25 coins and a bonus of 5, once', async () => {
  const session = await begin(oneBlock());
  h.clock.now = T0 + 25 * MIN;
  const result = await endFocus(h.deps, session.id);
  expect(result).toMatchObject({ fresh: true, coins: 30 });
  expect(result.session).toMatchObject({ endReason: 'completed', endedAt: T0 + 25 * MIN });
  expect(result.settlement?.blocks[0]).toMatchObject({ completed: true });
  expect(result.settlement?.qualifiedAtMs).not.toBeNull();
  expect(h.monitor.stops).toBeGreaterThan(0);
  expect(await coinBalance(h.db)).toBe(30);

  // Settling again, by any route, grants nothing new.
  h.clock.now = T0 + 40 * MIN;
  const again = await endFocus(h.deps, session.id);
  expect(again).toMatchObject({ fresh: false, coins: 30 });
  await reconcileFocus(h.deps);
  expect(await totalEarned(h.db)).toBe(30);
  expect(await listGrants(h.db, session.id)).toHaveLength(2);
});

test('tracked-app minutes inside the block are excluded: 25 minutes with 5 tracked earns 20 coins and a bonus of 4', async () => {
  const session = await begin(oneBlock());
  h.source.add(...openApp(T0 + 8 * MIN, TIKTOK), ...leaveApp(T0 + 13 * MIN, TIKTOK));
  h.clock.now = T0 + 25 * MIN;
  const result = await endFocus(h.deps, session.id);
  expect(result.coins).toBe(24);
  expect(result.settlement?.blocks[0].useMs).toBeCloseTo(5 * MIN, 0);
  expect(result.settlement?.blocks[0].eligibleMs).toBeCloseTo(20 * MIN, 0);
});

test('ending early needs 10 eligible minutes: 9 earn nothing, 10 earn coins without a bonus', async () => {
  const nine = await begin(oneBlock());
  h.source.add(...openApp(T0 + 4 * MIN, TIKTOK), ...leaveApp(T0 + 7 * MIN, TIKTOK)); // 3 tracked minutes
  h.clock.now = T0 + 12 * MIN;
  const none = await endFocus(h.deps, nine.id);
  expect(none.session.endReason).toBe('early');
  expect(none.coins).toBe(0);
  expect(await coinBalance(h.db)).toBe(0);

  // The same shape with 2 tracked minutes leaves exactly 10 eligible.
  const later = T0 + 3 * HOUR;
  h.clock.now = later;
  const ten = await startFocus(h.deps, oneBlock(), null);
  h.source.add(...openApp(later + 4 * MIN, TIKTOK), ...leaveApp(later + 6 * MIN, TIKTOK));
  h.clock.now = later + 12 * MIN;
  const some = await endFocus(h.deps, ten.id);
  expect(some.session.endReason).toBe('early');
  expect(some.settlement?.blocks[0].eligibleMs).toBeCloseTo(10 * MIN, 0);
  expect(some.grants.map((g) => [g.kind, g.coins])).toEqual([['focus', 10]]);
});

test('a session that ran out while the app was away is closed at its planned end and settled on return', async () => {
  const session = await begin(oneBlock());
  h.clock.now = T0 + 5 * HOUR; // the app was not opened until much later
  const { settled, active } = await reconcileFocus(h.deps);
  expect(active).toBeNull();
  expect(settled).toHaveLength(1);
  expect(settled[0].session).toMatchObject({ id: session.id, endReason: 'completed', endedAt: T0 + 25 * MIN });
  expect(settled[0].coins).toBe(30);
  expect(h.monitor.stops).toBeGreaterThan(0);
  expect((await getSession(h.db, session.id))?.settledAt).not.toBeNull();
  expect((await reconcileFocus(h.deps)).settled).toEqual([]);
});

test('a session still in progress is picked up again and the monitor restarted', async () => {
  const session = await begin(oneBlock());
  h.monitor.running = false; // for example the phone restarted
  h.clock.now = T0 + 10 * MIN;
  const { active, settled } = await reconcileFocus(h.deps);
  expect(settled).toEqual([]);
  expect(active?.id).toBe(session.id);
  expect(h.monitor.started).toHaveLength(2);
  expect(h.monitor.started[1].windows).toEqual([T0 + 10 * MIN, T0 + 25 * MIN]);
});

test('with reminders turned off the monitor still watches but does not remind', async () => {
  await setPreferences(h.db, { reminders: false }, T0);
  await begin(oneBlock());
  expect(h.monitor.started[0].remind).toBe(false);
});

test('a flexible block that you stop yourself counts as completed', async () => {
  const flexible = BUILTIN_ROUTINES.find((r) => r.kind === 'flexible') as Routine;
  const session = await begin(flexible);
  h.clock.now = T0 + 32 * MIN;
  const result = await endFocus(h.deps, session.id);
  expect(result.session.endReason).toBe('completed');
  expect(result.coins).toBe(32 + 5);
});

test('coins stop at the daily cap, counted in block order', async () => {
  const marathon = oneBlock(25, { blocks: 8, shortBreakMin: 1, longBreakEvery: 0 });
  const session = await begin(marathon);
  h.clock.now = T0 + 4 * HOUR; // still the same local day, so the cap applies across both sessions
  const result = await endFocus(h.deps, session.id);
  expect(result.coins).toBe(COIN_RULES.dailyCap);
  expect(result.grants[result.grants.length - 1].coins).toBeGreaterThan(0);
  // A second session the same day earns nothing more.
  const second = await startFocus(h.deps, oneBlock(), null);
  h.clock.now += 25 * MIN;
  expect((await endFocus(h.deps, second.id)).coins).toBe(0);
  expect(await totalEarned(h.db)).toBe(COIN_RULES.dailyCap);
});

test('a focus block makes the brain better than the same time without one', async () => {
  const session = await begin(oneBlock());
  h.clock.now = T0 + 25 * MIN;
  await endFocus(h.deps, session.id);
  const withFocus = await readBrain(h.db, h.deviceId, T0 + 25 * MIN);

  const twin = await harness(T0 - 2 * HOUR);
  twin.source.add(...unlock(T0 - 90 * MIN));
  twin.clock.now = T0 + 25 * MIN;
  await ingest(twin.deps);
  const without = await readBrain(twin.db, twin.deviceId, T0 + 25 * MIN);
  twin.db.close();
  expect(withFocus.fog).toBeLessThanOrEqual(without.fog + 1e-9);
});

test('a device that cannot observe settles on the timer and labels the coins timer-based', async () => {
  const phone = await harness(T0, { tracking: false });
  phone.clock.now = T0;
  const session = await startFocus(phone.deps, oneBlock(), null);
  expect(session.basis).toBe('timer');
  expect(phone.monitor.started).toEqual([]);
  phone.clock.now = T0 + 25 * MIN;
  const result = await endFocus(phone.deps, session.id);
  expect(result.coins).toBe(30);
  expect(result.grants.every((g) => g.basis === 'timer')).toBe(true);
  expect(result.settlement?.qualifiedAtMs).toBeNull(); // the brain is never credited for unobserved time
  phone.db.close();
});

test('missing usage access during a session also falls back to the timer', async () => {
  h.source.state = 'denied';
  const session = await begin(oneBlock());
  expect(session.basis).toBe('timer');
  h.clock.now = T0 + 25 * MIN;
  const result = await endFocus(h.deps, session.id);
  expect(result.grants.every((g) => g.basis === 'timer')).toBe(true);
  expect(result.coins).toBe(30);
});
