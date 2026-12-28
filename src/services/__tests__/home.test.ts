import { createTestDb } from '../../data/__tests__/nodeDb';
import { ensureDeviceId, getPreferences } from '../../data/repos/basics';
import { currentTracked, getCursor, loadIntervals } from '../../data/repos/usage';
import { insertGrants } from '../../data/repos/rewards';
import { BUILTIN_ROUTINES } from '../../domain/focus/routines';
import { computeGrants } from '../../domain/rewards/coins';
import { loadHome, todayTotals } from '../home';
import { ingest } from '../ingest';
import { endFocus, startFocus } from '../focus';
import {
  applyTrackedSelection,
  buyCosmetic,
  clearHistory,
  completeSetup,
  removeRoutine,
  saveRoutine,
  updatePreferences,
  wearCosmetic,
} from '../setup';
import {
  at,
  FakeMonitor,
  FakeSource,
  harness,
  HOUR,
  INSTAGRAM,
  leaveApp,
  MIN,
  openApp,
  TIKTOK,
  unlock,
  type Harness,
} from './testing';
import type { Deps } from '../types';

const T0 = at(0, 9);

async function blank(
  source = new FakeSource(),
): Promise<{ deps: Deps; clock: { now: number }; source: FakeSource; monitor: FakeMonitor; close(): void }> {
  const db = await createTestDb();
  const deviceId = await ensureDeviceId(db);
  const monitor = new FakeMonitor();
  const clock = { now: T0 };
  return {
    deps: { db, deviceId, source, monitor, now: () => clock.now },
    clock,
    source,
    monitor,
    close: () => db.close(),
  };
}

test('setup saves the name, tracks the chosen apps from now, and starts observing', async () => {
  const app = await blank();
  await completeSetup(app.deps, { name: '  Pip  ', packages: [TIKTOK, INSTAGRAM] });
  expect(await getPreferences(app.deps.db)).toMatchObject({ name: 'Pip', onboarded: true });
  expect(await currentTracked(app.deps.db)).toEqual([INSTAGRAM, TIKTOK].sort());
  expect(await getCursor(app.deps.db, app.deps.deviceId)).toMatchObject({ queriedUntil: T0 });

  // Before any real observation arrives, Home shows the honest gathering-data state rather than pretending 100/100.
  const initial = await loadHome(app.deps);
  expect(initial).toMatchObject({ tracking: 'active', brain: 'gathering' });
  expect(initial.why).toMatch(/started watching/i);

  // Observation then proceeds; the very first moments are unknown until the phone reports in.
  app.source.add(...unlock(T0 + MIN), ...openApp(T0 + 5 * MIN, TIKTOK), ...leaveApp(T0 + 8 * MIN, TIKTOK));
  app.clock.now = T0 + 30 * MIN;
  await ingest(app.deps);
  const home = await loadHome(app.deps);
  expect(home).toMatchObject({ tracking: 'active', brain: 'live', trackingSince: T0, state: 'thriving' });
  expect(todayTotals(home.today)).toMatchObject({ activeMs: 3 * MIN, visits: 1, openings: 1 });
  expect(home.fog).toBeLessThan(5);
  app.close();
});

test('a blank name falls back to the default, and setup is safe to run on a device that cannot observe', async () => {
  const source = new FakeSource();
  source.state = 'unavailable';
  const app = await blank(source);
  await completeSetup(app.deps, { name: '   ', packages: [] });
  expect((await getPreferences(app.deps.db)).name).toBe('Brainy');
  expect(await getCursor(app.deps.db, app.deps.deviceId)).toBeNull();
  const home = await loadHome(app.deps);
  expect(home).toMatchObject({ tracking: 'unavailable', coveredUntil: null, condition: 100 });
  expect(home.why).toMatch(/cannot see other apps/);
  app.close();
});

test('without usage access the brain says it is paused instead of inventing numbers', async () => {
  const source = new FakeSource();
  source.state = 'denied';
  const app = await blank(source);
  await completeSetup(app.deps, { name: 'Pip', packages: [TIKTOK] });
  app.clock.now = T0 + HOUR;
  await ingest(app.deps);
  const home = await loadHome(app.deps);
  expect(home.tracking).toBe('limited');
  expect(home.why).toMatch(/paused/);
  const intervals = await loadIntervals(app.deps.db, app.deps.deviceId);
  expect(intervals.every((i) => i.kind === 'gap')).toBe(true);
  expect(todayTotals(home.today)).toMatchObject({ activeMs: 0, coveredMs: 0 });
  app.close();
});

describe('with an observing phone', () => {
  let h: Harness;
  beforeEach(async () => {
    h = await harness(T0);
    h.source.add(...unlock(T0 + MIN));
  });
  afterEach(() => h.db.close());

  test('home shows the focus session while it runs and the history after it ends', async () => {
    h.clock.now = T0 + HOUR;
    const routine = { ...BUILTIN_ROUTINES[0], blocks: 1 };
    const session = await startFocus(h.deps, routine, 'Read');
    expect((await loadHome(h.deps)).session?.id).toBe(session.id);
    expect((await loadHome(h.deps)).why).toMatch(/Focus session on/);
    h.clock.now += 25 * MIN;
    await endFocus(h.deps, session.id);
    const home = await loadHome(h.deps);
    expect(home.session).toBeNull();
    expect(home.balance).toBe(30);
    expect(home.recentSessions).toHaveLength(1);
    expect(home.recentSessions[0]).toMatchObject({ coins: 30 });
    expect(home.routines.length).toBeGreaterThanOrEqual(3);
  });

  test('changing the tracked apps applies from now: nothing earlier is rewritten', async () => {
    h.source.add(...openApp(T0 + 10 * MIN, 'com.example.game'), ...leaveApp(T0 + 20 * MIN, 'com.example.game'));
    h.clock.now = T0 + 30 * MIN;
    const result = await applyTrackedSelection(h.deps, [TIKTOK, 'com.example.game']);
    expect(result).toEqual({ added: 1, removed: 1 });
    expect(await currentTracked(h.db)).toEqual(['com.example.game', TIKTOK].sort());
    // The game was untracked while it was used, so that time is still untracked, not usage.
    expect((await loadIntervals(h.db, h.deviceId)).some((i) => i.kind === 'use')).toBe(false);
    h.source.add(...openApp(T0 + 40 * MIN, 'com.example.game'), ...leaveApp(T0 + 45 * MIN, 'com.example.game'));
    h.clock.now = T0 + HOUR;
    await ingest(h.deps);
    expect((await loadIntervals(h.db, h.deviceId)).filter((i) => i.kind === 'use')).toHaveLength(1);
    expect(await applyTrackedSelection(h.deps, [TIKTOK, 'com.example.game'])).toEqual({ added: 0, removed: 0 });
  });

  test('routines are validated and can be saved, changed, and removed', async () => {
    const bad = await saveRoutine(h.deps, {
      name: '',
      workMin: 5,
      shortBreakMin: 5,
      longBreakMin: 15,
      blocks: 2,
      longBreakEvery: 0,
    });
    expect(bad).toMatchObject({ ok: false });
    const saved = await saveRoutine(h.deps, {
      name: ' Deep work ',
      workMin: 50,
      shortBreakMin: 10,
      longBreakMin: 20,
      blocks: 3,
      longBreakEvery: 2,
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.routine).toMatchObject({ name: 'Deep work', kind: 'custom', builtin: false });
    expect((await loadHome(h.deps)).routines.map((r) => r.name)).toContain('Deep work');
    const changed = await saveRoutine(h.deps, { ...saved.routine, workMin: 60 });
    expect(changed.ok && changed.routine.id).toBe(saved.routine.id);
    await removeRoutine(h.deps, saved.routine.id);
    expect((await loadHome(h.deps)).routines.map((r) => r.name)).not.toContain('Deep work');
  });

  test('buying and wearing cosmetics goes through the same rules as the database', async () => {
    expect(await buyCosmetic(h.deps, 'hat-party')).toEqual({ ok: false, reason: 'not-enough-coins' });
    await insertGrants(
      h.db,
      computeGrants({
        settlement: {
          id: 'x',
          qualifiedAtMs: 1,
          blocks: [{ eligibleMs: 50 * MIN, useMs: 0, gapMs: 0, completed: true, bonus: [1, 1] }],
        },
        sessionStart: T0,
        grantedToday: 0,
        now: T0,
      }),
    );
    expect(await buyCosmetic(h.deps, 'hat-party')).toMatchObject({ ok: true });
    expect(await wearCosmetic(h.deps, 'hat', 'hat-party')).toBe(true);
    const home = await loadHome(h.deps);
    expect(home.owned).toEqual(['hat-party']);
    expect(home.equipped).toEqual({ hat: 'hat-party' });
    expect(home.balance).toBe(55 - 40);
  });

  test('preferences update, and clearing history restarts the brain but keeps coins and cosmetics', async () => {
    await updatePreferences(h.deps, { reminders: false, motion: 'still' });
    expect(await getPreferences(h.db)).toMatchObject({ reminders: false, motion: 'still' });

    h.source.add(...openApp(T0 + 5 * MIN, TIKTOK), ...leaveApp(T0 + 50 * MIN, TIKTOK));
    h.clock.now = T0 + HOUR;
    await ingest(h.deps);
    await insertGrants(h.db, [
      {
        id: 'g',
        sessionId: 's',
        blockIndex: 0,
        kind: 'focus',
        coins: 70,
        localDate: '2026-10-11',
        basis: 'observed',
        grantedAt: T0,
      },
    ]);
    await buyCosmetic(h.deps, 'hat-party');
    expect((await loadHome(h.deps)).condition).toBeLessThan(85); // 45 minutes of use is visible but gentle at this curve

    h.clock.now = T0 + 2 * HOUR;
    await clearHistory(h.deps);
    const home = await loadHome(h.deps);
    expect(home).toMatchObject({ brain: 'gathering', condition: 100, balance: 30, owned: ['hat-party'], trackingSince: T0 + 2 * HOUR });
    expect(h.monitor.stops).toBeGreaterThan(0);
    expect(await loadIntervals(h.db, h.deviceId)).toEqual([]);
  });
});
