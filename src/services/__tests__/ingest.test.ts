import { getCursor, loadIntervals, loadSummaries, setTracked, latestSnapshot } from '../../data/repos/usage';
import { readLog } from '../../data/repos/basics';
import { GROUP } from '../../domain/insights/daily';
import { readBrain } from '../condition';
import { EVENT_RETENTION_MS, ingest } from '../ingest';
import { pruneOldHistory } from '../retention';
import {
  at,
  DAY,
  dayStart,
  harness,
  HOUR,
  leaveApp,
  MIN,
  openApp,
  TIKTOK,
  typicalDay,
  unlock,
  type Harness,
} from './testing';

let h: Harness;
afterEach(() => h?.db.close());

test('nothing happens before setup, and nothing is stored on a device that cannot observe', async () => {
  h = await harness(at(0, 8), { tracking: false });
  h.clock.now = at(0, 9);
  expect(await ingest(h.deps)).toEqual({ status: 'unavailable' });
  expect(await loadIntervals(h.db, h.deviceId)).toEqual([]);

  const fresh = await harness(at(0, 8));
  await fresh.db.run('DELETE FROM ingest_cursor');
  fresh.clock.now = at(0, 9);
  expect(await ingest(fresh.deps)).toEqual({ status: 'not-started' });
  fresh.db.close();
});

test('ingestion stores contiguous intervals, carries state forward, and builds the daily rows', async () => {
  h = await harness(at(0, 8));
  h.source.add(...unlock(at(0, 8, 0, 5)), ...openApp(at(0, 8, 20), TIKTOK), ...leaveApp(at(0, 8, 23), TIKTOK));
  h.clock.now = at(0, 9);
  const first = await ingest(h.deps);
  expect(first).toMatchObject({ status: 'ok', from: at(0, 8), to: at(0, 9) });

  const intervals = await loadIntervals(h.db, h.deviceId);
  expect(intervals[0]).toEqual({ start: at(0, 8), end: at(0, 8, 0, 5), kind: 'gap' }); // nothing was known yet
  expect(intervals[intervals.length - 1].end).toBe(at(0, 9));
  intervals.slice(1).forEach((iv, i) => expect(iv.start).toBe(intervals[i].end));
  expect(intervals.find((iv) => iv.kind === 'use')).toMatchObject({
    packageName: TIKTOK,
    start: at(0, 8, 20),
    end: at(0, 8, 23),
  });

  const summaries = await loadSummaries(h.db, h.deviceId, '2026-10-11', '2026-10-11');
  expect(summaries.find((r) => r.packageName === GROUP)).toMatchObject({ activeMs: 3 * MIN, visits: 1, openings: 1 });
  expect(summaries.find((r) => r.packageName === TIKTOK)).toMatchObject({ activeMs: 3 * MIN });

  // The saved state means a quiet hour later is simply untracked time, not an unknown gap.
  h.clock.now = at(0, 10);
  await ingest(h.deps);
  const after = await loadIntervals(h.db, h.deviceId);
  expect(after[after.length - 1]).toMatchObject({ kind: 'untracked', end: at(0, 10) });
  expect((await getCursor(h.db, h.deviceId))?.queriedUntil).toBe(at(0, 10));
  expect((await readLog(h.db, 5)).some((l) => l.area === 'ingest')).toBe(true);
});

test('ingesting again at the same moment changes nothing', async () => {
  h = await harness(at(0, 8));
  h.source.add(...typicalDay(dayStart(0)));
  h.clock.now = at(0, 21);
  await ingest(h.deps);
  const before = JSON.stringify(await loadIntervals(h.db, h.deviceId));
  const again = await ingest(h.deps);
  expect(again).toMatchObject({ status: 'ok', intervals: 0 });
  expect(JSON.stringify(await loadIntervals(h.db, h.deviceId))).toBe(before);
});

test('ingesting in many small steps gives exactly the same result as in one go', async () => {
  const run = async (stops: number[]) => {
    const harnessed = await harness(at(0, 8));
    harnessed.source.add(...typicalDay(dayStart(0)));
    for (const t of stops) {
      harnessed.clock.now = t;
      await ingest(harnessed.deps);
    }
    const result = {
      intervals: await loadIntervals(harnessed.db, harnessed.deviceId),
      summaries: await loadSummaries(harnessed.db, harnessed.deviceId, '2026-10-11', '2026-10-12'),
      brain: (await readBrain(harnessed.db, harnessed.deviceId, at(0, 23, 59))).fog,
    };
    harnessed.db.close();
    return result;
  };
  const once = await run([at(0, 23, 59)]);
  const steps = await run([
    at(0, 8, 7),
    at(0, 9, 15),
    at(0, 9, 26),
    at(0, 12, 2),
    at(0, 13),
    at(0, 20, 13),
    at(0, 20, 41),
    at(0, 23, 59),
  ]);
  expect(steps.intervals).toEqual(once.intervals);
  expect(steps.summaries).toEqual(once.summaries);
  expect(steps.brain).toBeCloseTo(once.brain, 9);
});

test('missing usage access records a gap, and the state starts fresh when access returns', async () => {
  h = await harness(at(0, 8));
  h.source.add(...unlock(at(0, 8, 1)));
  h.clock.now = at(0, 9);
  await ingest(h.deps);

  h.source.state = 'denied';
  h.clock.now = at(0, 12);
  expect(await ingest(h.deps)).toMatchObject({ status: 'denied', from: at(0, 9), to: at(0, 12) });
  let intervals = await loadIntervals(h.db, h.deviceId);
  expect(intervals[intervals.length - 1]).toEqual({ start: at(0, 9), end: at(0, 12), kind: 'gap' });

  h.source.state = 'granted';
  h.source.add(...openApp(at(0, 13), TIKTOK), ...leaveApp(at(0, 13, 5), TIKTOK));
  h.clock.now = at(0, 14);
  await ingest(h.deps);
  intervals = await loadIntervals(h.db, h.deviceId);
  const gapMs = intervals.filter((i) => i.kind === 'gap').reduce((n, i) => n + i.end - i.start, 0);
  expect(gapMs).toBeGreaterThan(3 * HOUR); // 09:00–12:00 plus the unknown stretch until the first event
  expect(intervals.find((i) => i.kind === 'use')).toMatchObject({ start: at(0, 13), end: at(0, 13, 5) });
  // Unobserved time never counts as usage or as rest.
  const brain = await readBrain(h.db, h.deviceId, at(0, 14));
  // 5 minutes of use plus the opening, then 55 minutes of untracked time (a counted break) at a 4-hour half-life.
  expect(brain.fog).toBeCloseTo((5 + 0.5) * Math.exp(-(Math.LN2 / 4) * (55 / 60)), 6);
});

test('a span older than the phone keeps events becomes a gap, never rest', async () => {
  h = await harness(at(0, 8));
  h.source.add(...unlock(at(0, 8, 1)));
  h.clock.now = at(0, 8, 30);
  await ingest(h.deps);
  h.clock.now = at(0, 8, 30) + EVENT_RETENTION_MS + 2 * DAY;
  await ingest(h.deps);
  const intervals = await loadIntervals(h.db, h.deviceId);
  const lost = intervals.find((i) => i.kind === 'gap' && i.start === at(0, 8, 30));
  expect(lost?.end).toBe(h.clock.now - EVENT_RETENTION_MS);
});

test('changing tracked apps applies from that moment, so history is not rewritten', async () => {
  h = await harness(at(0, 8));
  h.source.add(
    ...unlock(at(0, 8, 1)),
    ...openApp(at(0, 8, 10), 'com.example.game'),
    ...leaveApp(at(0, 8, 20), 'com.example.game'),
  );
  h.clock.now = at(0, 8, 30);
  await ingest(h.deps);
  expect((await loadIntervals(h.db, h.deviceId)).some((i) => i.kind === 'use')).toBe(false);
  await setTracked(h.db, ['com.example.game'], 'add', at(0, 8, 31), 'sheet');
  h.source.add(...openApp(at(0, 8, 40), 'com.example.game'), ...leaveApp(at(0, 8, 50), 'com.example.game'));
  h.clock.now = at(0, 9);
  await ingest(h.deps);
  const uses = (await loadIntervals(h.db, h.deviceId)).filter((i) => i.kind === 'use');
  expect(uses).toEqual([{ start: at(0, 8, 40), end: at(0, 8, 50), kind: 'use', packageName: 'com.example.game' }]);
});

describe('retention', () => {
  const buildTenDays = async () => {
    h = await harness(at(0, 7, 59));
    for (let d = 0; d < 10; d++) h.source.add(...typicalDay(dayStart(d)));
    for (let d = 0; d < 10; d++) {
      for (const hour of [10, 13, 21, 23.9]) {
        h.clock.now = at(d, Math.floor(hour), Math.round((hour % 1) * 60));
        await ingest(h.deps);
      }
    }
  };

  test('pruning old intervals keeps the brain exactly as it was', async () => {
    await buildTenDays();
    const now = at(9, 23, 59);
    const before = await readBrain(h.db, h.deviceId, now);
    const intervalsBefore = (await loadIntervals(h.db, h.deviceId)).length;
    const result = await pruneOldHistory(h.db, h.deviceId, now, true);
    expect(result.removed).toBeGreaterThan(0);
    expect(result.boundary).not.toBeNull();
    expect((await loadIntervals(h.db, h.deviceId)).length).toBeLessThan(intervalsBefore);
    expect((await latestSnapshot(h.db, h.deviceId))?.fog).toBeGreaterThan(0);
    const after = await readBrain(h.db, h.deviceId, now);
    expect(after.fog).toBeCloseTo(before.fog, 9);
    expect(after.buildup).toBeCloseTo(before.buildup, 9);
    // Earlier days' summaries are kept even though their intervals are gone.
    expect((await loadSummaries(h.db, h.deviceId, '2026-10-11', '2026-10-11')).length).toBeGreaterThan(0);
    // The cut leaves at least a week.
    const kept = await loadIntervals(h.db, h.deviceId);
    expect(now - kept[0].start).toBeGreaterThanOrEqual(7 * DAY);
  });

  test('pruning twice, and pruning with nothing old, is harmless', async () => {
    await buildTenDays();
    const now = at(9, 23, 59);
    await pruneOldHistory(h.db, h.deviceId, now, true);
    const once = await readBrain(h.db, h.deviceId, now);
    expect(await pruneOldHistory(h.db, h.deviceId, now, true)).toMatchObject({ removed: 0 }); // nothing more to cut
    const twice = await readBrain(h.db, h.deviceId, now);
    expect(twice.fog).toBeCloseTo(once.fog, 9);
    const young = await harness(at(0, 8));
    young.source.add(...unlock(at(0, 8, 1)));
    young.clock.now = at(0, 9);
    await ingest(young.deps);
    expect(await pruneOldHistory(young.db, young.deviceId, at(0, 9), true)).toMatchObject({
      boundary: null,
      removed: 0,
    });
    young.db.close();
  });
});
