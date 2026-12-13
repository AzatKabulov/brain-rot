import type { ObservationInterval } from '../../usage/types';
import { pickCardSource } from '../cardSource';
import { GROUP, type DailySummaryRow } from '../daily';
import {
  buildDayStats,
  compareWeeks,
  dateStart,
  datesEndingAt,
  describeComparison,
  summarizeWeek,
  type DayStats,
  type FocusDay,
} from '../rollup';
import { windowOfHour, windowTotals } from '../windows';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = new Date(2026, 9, 11, 15, 0, 0).getTime(); // 11 October 2026, 15:00
const TRACKING_SINCE = new Date(2026, 8, 1, 8, 0, 0).getTime();

const row = (date: string, packageName: string, activeMin: number, covered = 24 * HOUR, openings = 3, visits = 5): DailySummaryRow => ({
  localDate: date,
  packageName,
  activeMs: activeMin * MIN,
  openings,
  visits,
  coveredMs: covered,
});

describe('dates', () => {
  test('a window of dates ends at the given date, oldest first, across month and year edges', () => {
    expect(datesEndingAt('2026-10-11', 3)).toEqual(['2026-10-09', '2026-10-10', '2026-10-11']);
    expect(datesEndingAt('2026-10-02', 4)).toEqual(['2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02']);
    expect(datesEndingAt('2027-01-02', 3)).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
    expect(datesEndingAt('2026-10-11', 1)).toEqual(['2026-10-11']);
  });

  test('dateStart is local midnight', () => {
    expect(dateStart('2026-10-11')).toBe(new Date(2026, 9, 11, 0, 0, 0, 0).getTime());
  });
});

describe('day statistics', () => {
  const dates = datesEndingAt('2026-10-11', 7);
  const complete = (date: string, minutes: number) => row(date, GROUP, minutes);

  test('a fully observed past day is complete; today never is; its coverage is of the time so far', () => {
    const rows = [complete('2026-10-10', 120), row('2026-10-11', GROUP, 40, 7 * HOUR)];
    const stats = buildDayStats({ dates: ['2026-10-10', '2026-10-11'], rows, focus: [], now: NOW, trackingSince: TRACKING_SINCE });
    expect(stats[0]).toMatchObject({ complete: true, untracked: false, coverage: 1, activeMs: 120 * MIN });
    expect(stats[1].complete).toBe(false);
    expect(stats[1].coverage).toBeCloseTo(7 / 15, 5); // 7 observed hours of the 15 so far
  });

  test('days before tracking began are "untracked", not zero use, and the first partial day is not complete', () => {
    const since = new Date(2026, 9, 9, 18, 0, 0).getTime();
    const stats = buildDayStats({
      dates: ['2026-10-08', '2026-10-09', '2026-10-10'],
      rows: [row('2026-10-09', GROUP, 30, 6 * HOUR), complete('2026-10-10', 60)],
      focus: [],
      now: NOW,
      trackingSince: since,
    });
    expect(stats[0]).toMatchObject({ untracked: true, complete: false, coverage: 0 });
    expect(stats[1]).toMatchObject({ untracked: false, complete: false, coverage: 1 }); // all of what could be seen was seen, but not the whole day
    expect(stats[2].complete).toBe(true);
  });

  test('a day with little observation does not count, and a day with no row is not "zero usage"', () => {
    const stats = buildDayStats({
      dates: ['2026-10-08', '2026-10-09', '2026-10-10'],
      rows: [row('2026-10-08', GROUP, 0, 10 * HOUR), row('2026-10-09', GROUP, 0, 20 * HOUR)],
      focus: [],
      now: NOW,
      trackingSince: TRACKING_SINCE,
    });
    expect(stats.map((s) => s.complete)).toEqual([false, true, false]); // 10 h < 80%; 20 h ≥ 80%; no row at all
    expect(stats[2]).toMatchObject({ coverage: 0, activeMs: 0, untracked: false });
  });

  test('nothing is observable before tracking starts, or when it never has', () => {
    const stats = buildDayStats({ dates, rows: [], focus: [], now: NOW, trackingSince: null });
    expect(stats.every((s) => s.untracked && !s.complete)).toBe(true);
  });

  test('focus is attached by date', () => {
    const focus: FocusDay[] = [{ date: '2026-10-10', focusMs: 50 * MIN, sessions: 2, completedSessions: 1 }];
    const stats = buildDayStats({ dates: ['2026-10-09', '2026-10-10'], rows: [], focus, now: NOW, trackingSince: TRACKING_SINCE });
    expect(stats[0]).toMatchObject({ focusMs: 0, sessions: 0 });
    expect(stats[1]).toMatchObject({ focusMs: 50 * MIN, sessions: 2, completedSessions: 1 });
  });
});

describe('weeks', () => {
  const day = (date: string, complete: boolean, activeMin: number, focusMin = 0, sessions = 0): DayStats => ({
    date,
    untracked: false,
    activeMs: activeMin * MIN,
    openings: 4,
    visits: 6,
    coveredMs: 24 * HOUR,
    coverage: complete ? 1 : 0.3,
    complete,
    focusMs: focusMin * MIN,
    sessions,
    completedSessions: sessions,
  });
  const week = (activeMins: (number | null)[]) =>
    summarizeWeek(activeMins.map((m, i) => day(`2026-10-0${i + 1}`, m !== null, m ?? 999)));

  test('averages count only complete days; incomplete days are not zeros and not in the mean', () => {
    const w = week([60, 120, null, 90, null, 30, 60]);
    expect(w.completeDays).toBe(5);
    expect(w.avgActiveMs).toBe(72 * MIN);
    expect(w.days).toHaveLength(7);
  });

  test('with no complete day there is no average at all', () => {
    const w = week([null, null, null]);
    expect(w).toMatchObject({ completeDays: 0, avgActiveMs: null, avgOpenings: null, avgVisits: null });
  });

  test('focus time and sessions are totals over every day', () => {
    const w = summarizeWeek([day('2026-10-01', false, 0, 25, 1), day('2026-10-02', true, 30, 50, 2)]);
    expect(w).toMatchObject({ focusMs: 75 * MIN, sessions: 3, completedSessions: 3 });
  });

  test('compares with the previous week only when both have five complete days', () => {
    const current = week([60, 60, 60, 60, 60, null, null]);
    expect(compareWeeks(current, week([90, 90, 90, 90, 90, 90, 90]))).toMatchObject({ kind: 'enough', direction: 'less' });
    expect(compareWeeks(current, week([90, 90, 90, 90, null, null, null]))).toEqual({
      kind: 'not-enough',
      need: 5,
      current: 5,
      previous: 4,
    });
    expect(compareWeeks(week([60, 60, 60, 60, null, null, null]), week([90, 90, 90, 90, 90, 90, 90])).kind).toBe('not-enough');
  });

  test('a small change is "about the same"; bigger ones say how much, per day', () => {
    const base = week([100, 100, 100, 100, 100, 100, 100]);
    expect(compareWeeks(week([103, 103, 103, 103, 103, 103, 103]), base)).toMatchObject({ direction: 'same' });
    const less = compareWeeks(week([70, 70, 70, 70, 70, 70, 70]), base);
    const more = compareWeeks(week([130, 130, 130, 130, 130, 130, 130]), base);
    expect(describeComparison(less)).toBe('About 30 min a day less than the week before.');
    expect(describeComparison(more)).toBe('About 30 min a day more than the week before.');
    expect(describeComparison(compareWeeks(week([101, 101, 101, 101, 101, 101, 101]), base))).toBe('About the same as the week before.');
  });

  test('the explanation when there is not enough data says what is missing, without blame', () => {
    const text = describeComparison(compareWeeks(week([60, 60, null, null, null, null, null]), week([60, 60, 60, 60, 60, 60, 60])));
    expect(text).toContain('Not enough fully observed days');
    expect(text).toContain('2 of 5');
    expect(text).not.toMatch(/\b(bad|worse|better|great|lazy)\b/);
  });
});

describe('checking windows', () => {
  const at = (day: number, h: number, m = 0) => new Date(2026, 9, day, h, m, 0).getTime();
  const use = (start: number, end: number): ObservationInterval => ({ start, end, kind: 'use', packageName: 'com.x' });
  const rest = (start: number, end: number): ObservationInterval => ({ start, end, kind: 'rest' });

  test('hours fall into four windows', () => {
    expect([5, 6, 11, 12, 17, 18, 22, 23, 0].map(windowOfHour)).toEqual([
      'late_night',
      'morning',
      'morning',
      'afternoon',
      'afternoon',
      'evening',
      'evening',
      'late_night',
      'late_night',
    ]);
  });

  test('tracked use is split at the hour boundaries into the right windows; other time is ignored', () => {
    const intervals = [
      rest(at(9, 0), at(9, 8)),
      use(at(9, 8), at(9, 8, 30)), // 30 min morning
      rest(at(9, 8, 30), at(9, 11, 50)),
      use(at(9, 11, 50), at(9, 12, 20)), // 10 morning + 20 afternoon
      rest(at(9, 12, 20), at(9, 22, 30)),
      use(at(9, 22, 30), at(9, 23, 30)), // 30 evening + 30 late night
      rest(at(9, 23, 30), at(10, 0)),
    ];
    const t = windowTotals(intervals, ['2026-10-09']);
    expect(t.usableDates).toEqual(['2026-10-09']);
    expect(t.totalMs).toEqual({ morning: 40 * MIN, afternoon: 20 * MIN, evening: 30 * MIN, late_night: 30 * MIN });
  });

  test('a date the observations do not fully cover is skipped, not counted as zero', () => {
    const intervals = [use(at(9, 20), at(9, 21)), rest(at(9, 21), at(11, 0))];
    const t = windowTotals(intervals, ['2026-10-08', '2026-10-09', '2026-10-10']);
    expect(t.usableDates).toEqual(['2026-10-10']); // 9 Oct starts before the data does; 8 Oct is not covered
    expect(t.totalMs).toEqual({ morning: 0, afternoon: 0, evening: 0, late_night: 0 });
  });

  test('use across midnight lands in the late-night window of both days', () => {
    const intervals = [rest(at(9, 0), at(9, 23, 30)), use(at(9, 23, 30), at(10, 0, 30)), rest(at(10, 0, 30), at(11, 0))];
    const t = windowTotals(intervals, ['2026-10-09', '2026-10-10']);
    expect(t.totalMs.late_night).toBe(60 * MIN);
    expect(t.usableDates).toHaveLength(2);
  });

  test('no intervals means no usable dates', () => {
    expect(windowTotals([], ['2026-10-09']).usableDates).toEqual([]);
  });
});

describe('the source of a comparison card', () => {
  const todayRows = (appMin: number, groupMin: number, covered: number): DailySummaryRow[] => [
    row('2026-10-11', GROUP, groupMin, covered),
    row('2026-10-11', 'com.instagram.android', appMin, covered),
  ];
  const yesterdayRows = (appMin: number, groupMin: number, covered = 24 * HOUR): DailySummaryRow[] => [
    row('2026-10-10', GROUP, groupMin, covered),
    row('2026-10-10', 'com.instagram.android', appMin, covered),
  ];
  const base = { names: new Map<string, string>(), now: NOW, coveredUntil: NOW, trackingSince: TRACKING_SINCE };

  test("today so far is used when it was observed, naming the top app", () => {
    const card = pickCardSource({ ...base, todayRows: todayRows(45, 50, 15 * HOUR), yesterdayRows: yesterdayRows(80, 90) });
    expect(card).toEqual({ label: 'Instagram', minutes: 45, date: '2026-10-11', partial: true });
  });

  test('a small app falls back to the whole group; too little of either gives no card', () => {
    const group = pickCardSource({ ...base, todayRows: [row('2026-10-11', GROUP, 20, 15 * HOUR), row('2026-10-11', 'com.a.b', 6, 15 * HOUR), row('2026-10-11', 'com.c.d', 6, 15 * HOUR)], yesterdayRows: [] });
    expect(group).toMatchObject({ label: 'your tracked apps', minutes: 20 });
    expect(pickCardSource({ ...base, todayRows: todayRows(5, 9, 15 * HOUR), yesterdayRows: [] })).toBeNull();
  });

  test('when today was barely observed, yesterday is used if it was observed all day', () => {
    const card = pickCardSource({ ...base, todayRows: todayRows(45, 50, 3 * HOUR), yesterdayRows: yesterdayRows(80, 90) });
    expect(card).toEqual({ label: 'Instagram', minutes: 80, date: '2026-10-10', partial: false });
  });

  test('no card from a day with gaps: neither today nor yesterday was observed well enough', () => {
    expect(
      pickCardSource({ ...base, todayRows: todayRows(45, 50, 3 * HOUR), yesterdayRows: yesterdayRows(80, 90, 12 * HOUR) }),
    ).toBeNull();
  });

  test('no card before tracking has started or when observations have not reached anything', () => {
    expect(pickCardSource({ ...base, trackingSince: null, todayRows: todayRows(45, 50, 15 * HOUR), yesterdayRows: [] })).toBeNull();
    expect(pickCardSource({ ...base, coveredUntil: null, todayRows: todayRows(45, 50, 15 * HOUR), yesterdayRows: [] })).toBeNull();
  });

  test('yesterday is not used when tracking began part way through it', () => {
    const since = new Date(2026, 9, 10, 12, 0, 0).getTime();
    expect(
      pickCardSource({ ...base, trackingSince: since, todayRows: [], yesterdayRows: yesterdayRows(80, 90, 12 * HOUR) }),
    ).toBeNull();
  });

  test("an observation window that ends hours ago (a stale Android phone) limits what 'today' can claim", () => {
    const staleUntil = new Date(2026, 9, 11, 1, 0, 0).getTime(); // observed only until 01:00
    const card = pickCardSource({ ...base, coveredUntil: staleUntil, todayRows: todayRows(8, 12, 1 * HOUR), yesterdayRows: [] });
    expect(card).toBeNull(); // under 15 minutes of window... and little usage: nothing to say
  });

  test('uses the name the phone gave the app when it has one', () => {
    const names = new Map([['com.instagram.android', 'Insta (work)']]);
    expect(pickCardSource({ ...base, names, todayRows: todayRows(30, 35, 15 * HOUR), yesterdayRows: [] })?.label).toBe('Insta (work)');
  });
});
