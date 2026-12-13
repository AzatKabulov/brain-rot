import { CONDITION_V2, Engine, type EngineInterval } from '../engine';
import { projectedMs, projectTimeline } from '../projection';

const MIN = 60_000;
const T0 = new Date(2026, 9, 11, 10, 0, 0).getTime();
const m = (minutes: number) => T0 + minutes * MIN;

describe('projectTimeline', () => {
  test('there is nothing to project when no span reaches past coverage', () => {
    expect(projectTimeline(m(60), m(120), [])).toEqual([]);
    expect(projectTimeline(m(60), m(120), [{ start: m(10), end: m(50) }])).toEqual([]);
    expect(projectTimeline(m(60), m(60), [{ start: m(50), end: m(90) }])).toEqual([]);
  });

  test('a session that began before coverage is projected only for the part after it', () => {
    const tail = projectTimeline(m(60), m(100), [{ start: m(50), end: m(90) }]);
    expect(tail).toEqual([{ start: m(60), end: m(90), kind: 'rest' }]);
  });

  test('time between sessions after coverage stays frozen as a gap', () => {
    const tail = projectTimeline(m(60), m(200), [
      { start: m(70), end: m(95) },
      { start: m(120), end: m(145) },
    ]);
    expect(tail).toEqual([
      { start: m(60), end: m(70), kind: 'gap' },
      { start: m(70), end: m(95), kind: 'rest' },
      { start: m(95), end: m(120), kind: 'gap' },
      { start: m(120), end: m(145), kind: 'rest' },
    ]);
  });

  test('a running session is projected only up to now', () => {
    const tail = projectTimeline(m(60), m(80), [{ start: m(70), end: m(95) }]);
    expect(tail).toEqual([
      { start: m(60), end: m(70), kind: 'gap' },
      { start: m(70), end: m(80), kind: 'rest' },
    ]);
  });

  test('overlapping spans merge and the tail is contiguous', () => {
    const tail = projectTimeline(m(0), m(100), [
      { start: m(10), end: m(40) },
      { start: m(30), end: m(60) },
    ]);
    expect(tail).toEqual([
      { start: m(0), end: m(10), kind: 'gap' },
      { start: m(10), end: m(60), kind: 'rest' },
    ]);
    for (let i = 1; i < tail.length; i++) expect(tail[i].start).toBe(tail[i - 1].end);
  });

  test('projectedMs counts only the rest', () => {
    expect(projectedMs(projectTimeline(m(0), m(100), [{ start: m(10), end: m(40) }]))).toBe(30 * MIN);
  });

  test('projected focus lowers fog like real rest would, and a gap before it changes nothing', () => {
    const observed: EngineInterval[] = [
      { start: m(-120), end: m(-60), kind: 'use', visit: 'v1' },
      { start: m(-60), end: m(0), kind: 'untracked' },
    ];
    const session = { id: 's', blocks: [{ start: m(10), plannedEnd: m(35) }], end: m(35) };
    const without = new Engine(CONDITION_V2, observed, []).final;
    const tail = projectTimeline(m(0), m(35), [{ start: m(10), end: m(35) }]);
    const withProjection = new Engine(CONDITION_V2, [...observed, ...tail], [session]).final;
    expect(withProjection.fog).toBeLessThan(without.fog);
    // The gap at the start of the tail froze the loads, so nothing else moved.
    const gapOnly = new Engine(CONDITION_V2, [...observed, { start: m(0), end: m(10), kind: 'gap' }], []).final;
    expect(gapOnly).toEqual(without);
  });
});
