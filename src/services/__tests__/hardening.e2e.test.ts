/**
 * Phase 7 end-to-end hardening suite (PLAN.md Phase 7 task 5):
 * exercises fresh install, gathering -> live transition, mid-focus restart, device reboot gaps,
 * usage-access revocation & restoration, multi-day retention pruning, and log ring-buffer bounds.
 */
import { createTestDb } from '../../data/__tests__/nodeDb';
import { ensureDeviceId, readLog } from '../../data/repos/basics';
import { loadIntervals } from '../../data/repos/usage';
import { BUILTIN_ROUTINES } from '../../domain/focus/routines';
import { endFocus, reconcileFocus, startFocus } from '../focus';
import { loadHome, todayTotals } from '../home';
import { ingest } from '../ingest';
import { buyCosmetic, clearHistory, completeSetup, wearCosmetic } from '../setup';
import type { Deps } from '../types';
import {
  at,
  DAY,
  dayStart,
  ev,
  FakeMonitor,
  FakeSource,
  HOUR,
  INSTAGRAM,
  leaveApp,
  MIN,
  openApp,
  screenOff,
  TIKTOK,
  typicalDay,
  unlock,
} from './testing';

const T0 = at(0, 8);
const pomodoro = BUILTIN_ROUTINES.find((r) => r.id === 'pomodoro')!;

async function freshPhone(startAt: number) {
  const db = await createTestDb();
  const deviceId = await ensureDeviceId(db);
  const source = new FakeSource();
  const monitor = new FakeMonitor();
  const clock = { now: startAt };
  const deps: Deps = { db, deviceId, source, monitor, now: () => clock.now };
  return { db, deviceId, source, monitor, clock, deps, close: () => db.close() };
}

describe('Phase 7 local hardening end-to-end', () => {
  test('fresh install -> gathering -> tracking -> focus surviving app kill -> shop -> clear history', async () => {
    const phone = await freshPhone(T0);
    try {
      await completeSetup(phone.deps, { name: 'Nori', packages: [TIKTOK, INSTAGRAM] });

      // Right after setup: honest gathering state (no fake 100/100 live claim).
      expect((await loadHome(phone.deps)).brain).toBe('gathering');

      // User scrolls TikTok for 30 minutes.
      phone.source.add(...unlock(T0 + 1 * MIN), ...openApp(T0 + 5 * MIN, TIKTOK), ...leaveApp(T0 + 35 * MIN, TIKTOK));
      phone.clock.now = T0 + 40 * MIN;
      await ingest(phone.deps);

      const afterScroll = await loadHome(phone.deps);
      expect(afterScroll.brain).toBe('live');
      expect(afterScroll.fog).toBeGreaterThan(25);
      expect(todayTotals(afterScroll.today)).toMatchObject({ activeMs: 30 * MIN, visits: 1, openings: 1 });

      // Start a 1-block 25-min focus session, then simulate app process death & relaunch 10 min in.
      const single = { ...pomodoro, blocks: 1 };
      const session = await startFocus(phone.deps, single, 'Finish chapter 2');
      phone.clock.now += 10 * MIN;
      await ingest(phone.deps);
      await reconcileFocus(phone.deps);

      // Relaunch reads active session from SQLite with exact remaining time (15 min left).
      const midSession = await loadHome(phone.deps);
      expect(midSession.session?.id).toBe(session.id);
      expect(midSession.session?.blocks[0].plannedEnd).toBe(session.startedAt + 25 * MIN);

      // Finish the block cleanly (+30 coins: 25 eligible + 5 completion bonus), plus another 15-min block (+18 coins).
      phone.clock.now = session.startedAt + 25 * MIN + 1000;
      await ingest(phone.deps);
      const settled = await reconcileFocus(phone.deps);
      expect(settled.settled[0]?.coins).toBe(30);

      const shortRoutine = BUILTIN_ROUTINES.find((r) => r.id === 'short')!;
      const s2 = await startFocus(phone.deps, { ...shortRoutine, blocks: 1 }, null);
      phone.clock.now = s2.startedAt + 12 * MIN;
      await endFocus(phone.deps, s2.id);

      expect((await loadHome(phone.deps)).balance).toBe(44); // 30 + 12 + 2

      // Buy and wear a cosmetic, then clear history: coins and cosmetics survive, brain returns to gathering.
      expect(await buyCosmetic(phone.deps, 'hat-party')).toMatchObject({ ok: true });
      expect(await wearCosmetic(phone.deps, 'hat', 'hat-party')).toBe(true);

      await clearHistory(phone.deps);
      const reset = await loadHome(phone.deps);
      expect(reset).toMatchObject({
        brain: 'gathering',
        balance: 4,
        owned: ['hat-party'],
        equipped: { hat: 'hat-party' },
        recentSessions: [],
      });
    } finally {
      phone.close();
    }
  });

  test('device reboot (shutdown -> startup) records a gap that freezes fog and buildup rather than counting as rest', async () => {
    const phone = await freshPhone(T0);
    try {
      await completeSetup(phone.deps, { name: 'Nori', packages: [TIKTOK] });
      phone.source.add(...unlock(T0 + MIN), ...openApp(T0 + 2 * MIN, TIKTOK), ...leaveApp(T0 + 47 * MIN, TIKTOK));
      phone.clock.now = T0 + 50 * MIN;
      await ingest(phone.deps);
      const beforeReboot = await loadHome(phone.deps);
      expect(beforeReboot.fog).toBeGreaterThan(40);

      // Phone shuts down for 4 hours, then starts up again.
      phone.source.add(
        ev(T0 + 51 * MIN, 'device_shutdown'),
        ev(T0 + 51 * MIN + 4 * HOUR, 'device_startup'),
        ...unlock(T0 + 52 * MIN + 4 * HOUR),
      );
      phone.clock.now = T0 + 55 * MIN + 4 * HOUR;
      await ingest(phone.deps);

      const intervals = await loadIntervals(phone.db, phone.deviceId);
      const gapMs = intervals.filter((i) => i.kind === 'gap').reduce((sum, i) => sum + (i.end - i.start), 0);
      expect(gapMs).toBeGreaterThanOrEqual(4 * HOUR);

      // Fog did not decay over the 4-hour unverified shutdown gap (would have halved if treated as rest!).
      const afterReboot = await loadHome(phone.deps);
      expect(afterReboot.fog).toBeGreaterThan(beforeReboot.fog - 2);
      expect(afterReboot.buildup).toBeCloseTo(beforeReboot.buildup, 1);
    } finally {
      phone.close();
    }
  });

  test('revoking usage access pauses the brain, preserves coins/history, records a gap, and resumes cleanly on re-grant', async () => {
    const phone = await freshPhone(T0);
    try {
      await completeSetup(phone.deps, { name: 'Nori', packages: [TIKTOK] });
      phone.source.add(...unlock(T0 + MIN), ...openApp(T0 + 5 * MIN, TIKTOK), ...leaveApp(T0 + 25 * MIN, TIKTOK));
      phone.clock.now = T0 + 30 * MIN;
      await ingest(phone.deps);
      expect((await loadHome(phone.deps)).brain).toBe('live');

      // User revokes usage access for 2 hours.
      phone.source.state = 'denied';
      phone.clock.now = T0 + 150 * MIN;
      await ingest(phone.deps);
      const paused = await loadHome(phone.deps);
      expect(paused.tracking).toBe('limited');
      expect(paused.brain).toBe('paused');
      expect(todayTotals(paused.today).activeMs).toBe(20 * MIN); // earlier history preserved

      // User re-grants access and uses phone normally.
      phone.source.state = 'granted';
      phone.source.add(...unlock(T0 + 151 * MIN), ...screenOff(T0 + 155 * MIN));
      phone.clock.now = T0 + 180 * MIN;
      await ingest(phone.deps);
      const resumed = await loadHome(phone.deps);
      expect(resumed.tracking).toBe('active');
      expect(resumed.brain).toBe('live');
      expect((await loadIntervals(phone.db, phone.deviceId)).some((i) => i.kind === 'gap')).toBe(true);
    } finally {
      phone.close();
    }
  });

  test('two weeks of daily ingestion keeps local storage pruned, logs bounded, and state healthy', async () => {
    const phone = await freshPhone(dayStart(0));
    try {
      await completeSetup(phone.deps, { name: 'Nori', packages: [TIKTOK, INSTAGRAM] });
      for (let day = 0; day < 14; day++) {
        phone.source.add(...typicalDay(dayStart(day)));
        phone.clock.now = dayStart(day) + 23 * HOUR + 50 * MIN;
        await ingest(phone.deps);
      }

      const home = await loadHome(phone.deps);
      expect(home.brain).toBe('live');
      expect(home.condition).toBeGreaterThan(0);
      expect(home.condition).toBeLessThan(100);

      // Retention pruned intervals older than ~7 days instead of growing forever.
      const intervals = await loadIntervals(phone.db, phone.deviceId);
      const oldest = intervals[0]?.start ?? 0;
      expect(phone.clock.now - oldest).toBeLessThan(9 * DAY);

      // Local log stayed well within the 2,000-entry ring buffer.
      const logs = await readLog(phone.db, 5000);
      expect(logs.length).toBeGreaterThan(0);
      expect(logs.length).toBeLessThanOrEqual(2000);
    } finally {
      phone.close();
    }
  });
});
