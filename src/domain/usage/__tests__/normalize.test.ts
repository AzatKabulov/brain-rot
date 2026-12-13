import { EMPTY_STATE, normalizeUsage, selectionFromChanges, type RawUsageEvent } from '../normalize';
import { assignVisits } from '../visits';

const T0 = Date.UTC(2026, 9, 11, 12, 0, 0);
const at = (seconds: number) => T0 + seconds * 1000;
const event = (seconds: number, type: string, packageName = '', className = ''): RawUsageEvent => ({
  timestamp: at(seconds),
  type,
  packageName,
  className,
});

const TIKTOK = 'com.zhiliaoapp.musically';
const INSTAGRAM = 'com.instagram.android';
const LAUNCHER = 'com.android.launcher3';
const NOTES = 'com.example.notes';
const tracked = new Set([TIKTOK, INSTAGRAM]);

function run(events: RawUsageEvent[], fromSeconds: number, toSeconds: number) {
  return normalizeUsage(events, { from: at(fromSeconds), to: at(toSeconds), tracked });
}

/** Screen on at 0 s with the launcher in front. */
const unlocked = [event(0, 'screen_interactive'), event(0, 'activity_resumed', LAUNCHER, 'Home')];

const open = (seconds: number, pkg: string, cls = 'Main') => [
  event(seconds, 'activity_paused', LAUNCHER, 'Home'),
  event(seconds, 'activity_resumed', pkg, cls),
];
const leave = (seconds: number, pkg: string, cls = 'Main') => [
  event(seconds, 'activity_paused', pkg, cls),
  event(seconds, 'activity_resumed', LAUNCHER, 'Home'),
];

test('a 90-second visit counts its time and one opening', () => {
  const result = run([...unlocked, ...open(10, TIKTOK), ...leave(100, TIKTOK)], 0, 200);
  expect(result.visits).toHaveLength(1);
  expect(result.visits[0]).toMatchObject({ packageName: TIKTOK, activeMs: 90_000, isOpening: true });
  expect(result.totals).toEqual({ use: 90_000, untracked: 110_000, rest: 0, gap: 0 });
});

test('a 30-second visit counts its time but is not an opening', () => {
  const result = run([...unlocked, ...open(10, TIKTOK), ...leave(40, TIKTOK)], 0, 100);
  expect(result.visits[0]).toMatchObject({ activeMs: 30_000, isOpening: false });
  expect(result.perApp[TIKTOK]).toEqual({ activeMs: 30_000, visits: 1, openings: 0 });
});

test('59 seconds is not an opening and 60 seconds is', () => {
  const short = run([...unlocked, ...open(0, TIKTOK), ...leave(59, TIKTOK)], 0, 100);
  const exact = run([...unlocked, ...open(0, TIKTOK), ...leave(60, TIKTOK)], 0, 100);
  expect(short.visits[0].isOpening).toBe(false);
  expect(exact.visits[0].isOpening).toBe(true);
});

test('moving between screens inside one app stays one visit', () => {
  const events = [
    ...unlocked,
    ...open(10, TIKTOK, 'Feed'),
    event(40, 'activity_paused', TIKTOK, 'Feed'),
    event(40.2, 'activity_resumed', TIKTOK, 'Profile'),
    event(80, 'activity_paused', TIKTOK, 'Profile'),
    event(80.3, 'activity_resumed', TIKTOK, 'Feed'),
    ...leave(120, TIKTOK, 'Feed'),
  ];
  const result = run(events, 0, 200);
  expect(result.visits).toHaveLength(1);
  expect(result.visits[0].activeMs).toBeCloseTo(109_500, -1);
  expect(result.perApp[TIKTOK].openings).toBe(1);
});

test('switching between two tracked apps makes two visits', () => {
  const events = [
    ...unlocked,
    ...open(10, TIKTOK),
    event(50, 'activity_paused', TIKTOK, 'Main'),
    event(50, 'activity_resumed', INSTAGRAM, 'Main'),
    ...leave(130, INSTAGRAM),
  ];
  const result = run(events, 0, 200);
  expect(result.visits.map((v) => [v.packageName, v.activeMs])).toEqual([
    [TIKTOK, 40_000],
    [INSTAGRAM, 80_000],
  ]);
});

test('a quick lock and unlock back into the same app continues the visit', () => {
  const events = [
    ...unlocked,
    ...open(10, TIKTOK),
    event(40, 'screen_non_interactive'),
    event(40, 'activity_paused', TIKTOK, 'Main'),
    event(45, 'screen_interactive'),
    event(45, 'activity_resumed', TIKTOK, 'Main'),
    ...leave(80, TIKTOK),
  ];
  const result = run(events, 0, 100);
  expect(result.visits).toHaveLength(1);
  expect(result.visits[0]).toMatchObject({ activeMs: 65_000, isOpening: true });
  expect(result.totals.rest).toBe(5_000);
});

test('a long lock ends the visit; returning starts a new one', () => {
  const events = [
    ...unlocked,
    ...open(10, TIKTOK),
    event(40, 'screen_non_interactive'),
    event(40, 'activity_paused', TIKTOK, 'Main'),
    event(160, 'screen_interactive'),
    event(160, 'activity_resumed', TIKTOK, 'Main'),
    ...leave(200, TIKTOK),
  ];
  const result = run(events, 0, 300);
  expect(result.visits).toHaveLength(2);
  expect(result.totals.rest).toBe(120_000);
});

test('the lock screen with the screen on is untracked time, not tracked use', () => {
  const events = [...unlocked, ...open(10, TIKTOK), event(40, 'keyguard_shown'), event(70, 'keyguard_hidden')];
  const result = run(events, 0, 100);
  expect(result.totals.use).toBe(30_000 + 30_000);
  expect(result.totals.untracked).toBe(10_000 + 30_000);
});

test('shutdown until the screen reports in is a gap', () => {
  const events = [
    ...unlocked,
    event(100, 'device_shutdown'),
    event(1000, 'device_startup'),
    event(1030, 'screen_interactive'),
  ];
  const result = run(events, 0, 1100);
  expect(result.totals.gap).toBe(930_000);
  expect(result.totals.untracked).toBe(100_000 + 70_000);
});

test('time before any evidence is a gap, and events before the window still set the state', () => {
  const noEvidence = run([event(50, 'screen_non_interactive')], 0, 100);
  expect(noEvidence.totals.gap).toBe(50_000);

  const lookback = normalizeUsage([...unlocked, ...open(10, TIKTOK)], {
    from: at(60),
    to: at(120),
    tracked,
  });
  expect(lookback.intervals).toEqual([{ start: at(60), end: at(120), kind: 'use', packageName: TIKTOK }]);
});

test('duplicate events from overlapping queries are counted once', () => {
  const events = [...unlocked, ...open(10, TIKTOK), ...leave(100, TIKTOK)];
  const result = run([...events, ...events], 0, 200);
  expect(result.visits).toHaveLength(1);
  expect(result.totals.use).toBe(90_000);
});

test('untracked apps are untracked time; in split screen the last resumed app counts', () => {
  const events = [
    ...unlocked,
    ...open(10, NOTES),
    event(30, 'activity_resumed', TIKTOK, 'Main'), // split screen: TikTok resumed beside Notes
    event(50, 'activity_resumed', NOTES, 'Main'), // focus back to Notes, TikTok still visible
  ];
  const result = run(events, 0, 100);
  expect(result.totals.use).toBe(20_000);
  expect(result.totals.untracked).toBe(80_000);
});

test('intervals are contiguous and cover the whole window', () => {
  const events = [
    ...unlocked,
    ...open(10, TIKTOK),
    event(40, 'screen_non_interactive'),
    event(70, 'screen_interactive'),
  ];
  const { intervals } = run(events, 0, 100);
  expect(intervals[0].start).toBe(at(0));
  expect(intervals[intervals.length - 1].end).toBe(at(100));
  for (let i = 1; i < intervals.length; i++) expect(intervals[i].start).toBe(intervals[i - 1].end);
});

test('an interval whose pause event was lost is healed when the screen turns off', () => {
  const events = [
    ...unlocked,
    ...open(10, TIKTOK),
    event(40, 'screen_non_interactive'),
    event(100, 'screen_interactive'),
  ];
  const result = run(events, 0, 200);
  // After unlock nothing is resumed again until a new resume event, so the app is not still "in front".
  expect(result.totals.use).toBe(30_000);
  expect(result.totals.rest).toBe(60_000);
});

test('a window can start from the saved state of the previous one, and the two halves equal one pass', () => {
  const events = [
    ...unlocked,
    ...open(10, TIKTOK),
    event(40, 'activity_paused', TIKTOK, 'Main'),
    event(40, 'activity_resumed', INSTAGRAM, 'Main'),
    event(95, 'screen_non_interactive'),
    event(300, 'screen_interactive'),
    event(300, 'activity_resumed', LAUNCHER, 'Home'),
    ...open(320, TIKTOK),
    ...leave(400, TIKTOK),
  ];
  const whole = run(events, 0, 500);
  for (const split of [20, 40, 95, 150, 300, 330]) {
    const first = normalizeUsage(events, { from: at(0), to: at(split), tracked });
    const second = normalizeUsage(events, { from: at(split), to: at(500), tracked, initialState: first.finalState });
    const joined = [...first.intervals];
    for (const iv of second.intervals) {
      const last = joined[joined.length - 1];
      if (last && last.end === iv.start && last.kind === iv.kind && last.packageName === iv.packageName)
        last.end = iv.end;
      else joined.push({ ...iv });
    }
    expect(joined).toEqual(whole.intervals);
  }
});

test('with a saved state, events before the window are ignored and an idle phone stays at rest', () => {
  const restState = normalizeUsage([...unlocked, event(50, 'screen_non_interactive')], {
    from: at(0),
    to: at(60),
    tracked,
  }).finalState;
  expect(restState.screenOn).toBe(false);
  const idle = normalizeUsage([event(10, 'activity_resumed', TIKTOK, 'Main')], {
    from: at(60),
    to: at(8 * 3600),
    tracked,
    initialState: restState,
  });
  expect(idle.intervals).toEqual([{ start: at(60), end: at(8 * 3600), kind: 'rest' }]);
  expect(normalizeUsage([], { from: at(0), to: at(100), tracked, initialState: EMPTY_STATE }).totals.gap).toBe(100_000);
});

test('changing the tracked apps applies from that moment on, not backward', () => {
  const events = [...unlocked, ...open(10, TIKTOK), ...leave(100, TIKTOK)];
  const added = selectionFromChanges([{ packageName: TIKTOK, action: 'add', effectiveAt: at(50) }]);
  const lateAdd = normalizeUsage(events, { from: at(0), to: at(200), tracked: added });
  expect(lateAdd.totals.use).toBe(50_000); // only the part after the app was added counts
  const removed = selectionFromChanges([
    { packageName: TIKTOK, action: 'add', effectiveAt: at(0) },
    { packageName: TIKTOK, action: 'remove', effectiveAt: at(70) },
  ]);
  const lateRemove = normalizeUsage(events, { from: at(0), to: at(200), tracked: removed });
  expect(lateRemove.totals.use).toBe(60_000);
  expect(lateRemove.intervals.map((i) => i.kind)).toEqual(['untracked', 'use', 'untracked']);
});

test('visits are assigned from the whole interval list: short interruptions merge, other cases do not', () => {
  const iv = (start: number, end: number, kind: 'use' | 'untracked' | 'rest' | 'gap', pkg?: string) => ({
    start: at(start),
    end: at(end),
    kind,
    packageName: pkg,
  });
  const merged = assignVisits([iv(0, 40, 'use', TIKTOK), iv(40, 45, 'untracked'), iv(45, 75, 'use', TIKTOK)]);
  expect(merged.visits).toHaveLength(1);
  expect(merged.visits[0]).toMatchObject({ activeMs: 70_000, isOpening: true, id: `${TIKTOK}@${at(0)}` });
  expect(merged.intervals.filter((i) => i.visit).every((i) => i.visit === merged.visits[0].id)).toBe(true);

  const tooLong = assignVisits([iv(0, 40, 'use', TIKTOK), iv(40, 60, 'untracked'), iv(60, 90, 'use', TIKTOK)]);
  expect(tooLong.visits).toHaveLength(2);
  const gapBetween = assignVisits([iv(0, 40, 'use', TIKTOK), iv(40, 44, 'gap'), iv(44, 80, 'use', TIKTOK)]);
  expect(gapBetween.visits).toHaveLength(2);
  const otherApp = assignVisits([iv(0, 40, 'use', TIKTOK), iv(40, 44, 'use', INSTAGRAM), iv(44, 80, 'use', TIKTOK)]);
  expect(otherApp.visits.map((v) => v.packageName)).toEqual([TIKTOK, INSTAGRAM, TIKTOK]);
  expect(merged.perApp[TIKTOK]).toEqual({ activeMs: 70_000, visits: 1, openings: 1 });
});
