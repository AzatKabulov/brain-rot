import { localDateOf } from '../../rewards/coins';
import { MINUTE_MS, type ObservationInterval } from '../../usage/types';
import { whyFacts, whyLine } from '../../condition/why';
import { GROUP, splitByLocalDay, summarizeDays } from '../daily';

const at = (d: number, h: number, m = 0, s = 0) => new Date(2026, 9, d, h, m, s).getTime();
const iv = (
  start: number,
  end: number,
  kind: ObservationInterval['kind'],
  packageName?: string,
): ObservationInterval => (packageName ? { start, end, kind, packageName } : { start, end, kind });
const TIKTOK = 'com.tiktok';
const INSTA = 'com.insta';

test('a session across midnight is split between the two local days', () => {
  const parts = splitByLocalDay(at(11, 23, 40), at(12, 0, 50));
  expect(parts.map((p) => [p.date, (p.end - p.start) / MINUTE_MS])).toEqual([
    ['2026-10-11', 20],
    ['2026-10-12', 50],
  ]);
  expect(splitByLocalDay(at(11, 8), at(11, 9))).toHaveLength(1);
});

test('daily rows count minutes, visits, and openings per app and for the group', () => {
  const rows = summarizeDays([
    iv(at(11, 9), at(11, 9, 30), 'rest'),
    iv(at(11, 9, 30), at(11, 9, 32), 'use', TIKTOK), // 2 min: an opening
    iv(at(11, 9, 32), at(11, 10), 'untracked'),
    iv(at(11, 10), at(11, 10, 0, 30), 'use', TIKTOK), // 30 s: a visit, not an opening
    iv(at(11, 10, 0, 30), at(11, 11), 'untracked'),
    iv(at(11, 11), at(11, 11, 5), 'use', INSTA),
    iv(at(11, 11, 5), at(11, 12), 'rest'),
  ]);
  const get = (pkg: string) => rows.find((r) => r.packageName === pkg);
  expect(get(TIKTOK)).toMatchObject({ localDate: '2026-10-11', activeMs: 2.5 * MINUTE_MS, visits: 2, openings: 1 });
  expect(get(INSTA)).toMatchObject({ activeMs: 5 * MINUTE_MS, visits: 1, openings: 1 });
  expect(get(GROUP)).toMatchObject({
    activeMs: 7.5 * MINUTE_MS,
    visits: 3,
    openings: 2,
    coveredMs: 3 * 60 * MINUTE_MS,
  });
});

test('gaps are not coverage and never become zero usage', () => {
  const rows = summarizeDays([iv(at(11, 9), at(11, 15), 'gap'), iv(at(11, 15), at(11, 16), 'rest')]);
  const group = rows.find((r) => r.packageName === GROUP);
  expect(group).toMatchObject({ activeMs: 0, coveredMs: 60 * MINUTE_MS });
  expect(rows.every((r) => r.coveredMs === 60 * MINUTE_MS)).toBe(true);
});

test('usage across midnight is counted on both days but the visit belongs to the day it started', () => {
  const rows = summarizeDays([iv(at(10, 23, 30), at(11, 0, 30), 'use', TIKTOK), iv(at(11, 0, 30), at(11, 8), 'rest')]);
  const day = (date: string) => rows.find((r) => r.localDate === date && r.packageName === TIKTOK);
  expect(day('2026-10-10')).toMatchObject({ activeMs: 30 * MINUTE_MS, visits: 1, openings: 1 });
  expect(day('2026-10-11')).toMatchObject({ activeMs: 30 * MINUTE_MS, visits: 0, openings: 0 });
  expect(localDateOf(at(10, 23, 30))).toBe('2026-10-10');
});

describe('the why line', () => {
  const now = at(11, 20);
  const facts = (intervals: ObservationInterval[], focus = false) => whyFacts(intervals, now, focus);

  test('says so when a tracked app is in front', () => {
    const f = facts([iv(now - 10 * MINUTE_MS, now, 'use', TIKTOK)]);
    expect(f.nowKind).toBe('use');
    expect(whyLine('tired', f)).toMatch(/tracked app/);
  });

  test('counts down the minutes until a break starts to count', () => {
    const f = facts([
      iv(now - 20 * MINUTE_MS, now - 4 * MINUTE_MS, 'use', TIKTOK),
      iv(now - 4 * MINUTE_MS, now, 'untracked'),
    ]);
    expect(f.awayMin).toBeCloseTo(4);
    expect(f.breakCounted).toBe(false);
    expect(whyLine('tired', f)).toBe('Stay away 6 more minutes and the fog starts to clear.');
  });

  test('celebrates a break that counts, and falls back to the state when nothing is recent', () => {
    const counted = facts([
      iv(now - 60 * MINUTE_MS, now - 15 * MINUTE_MS, 'use', TIKTOK),
      iv(now - 15 * MINUTE_MS, now, 'rest'),
    ]);
    expect(whyLine('calm', counted)).toBe('Nice break. The fog is clearing.');
    const quiet = facts([iv(now - 10 * 60 * MINUTE_MS, now, 'rest')]);
    expect(whyLine('thriving', quiet)).toBe('Wide awake and well rested.');
    expect(whyLine('exhausted', quiet)).toMatch(/10-minute break/);
    expect(whyLine('frazzled', quiet)).toMatch(/build-up/i);
  });

  test('a focus session takes priority and used minutes are totaled over three hours', () => {
    const f = facts(
      [iv(now - 100 * MINUTE_MS, now - 70 * MINUTE_MS, 'use', TIKTOK), iv(now - 70 * MINUTE_MS, now, 'untracked')],
      true,
    );
    expect(f.usedLast3hMin).toBeCloseTo(30);
    expect(whyLine('tired', f)).toMatch(/Focus session/);
  });
});
