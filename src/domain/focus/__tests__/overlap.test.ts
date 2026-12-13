import { Engine, CONDITION_V2, type EngineInterval, type FocusSessionInput } from '../../condition/engine';
import { resolveOverlaps } from '../overlap';

const MIN = 60_000;
const T0 = new Date(2026, 9, 11, 10, 0, 0).getTime();
const m = (minutes: number) => T0 + minutes * MIN;

const session = (id: string, start: number, ...blockMinutes: number[]): FocusSessionInput => {
  let cursor = start;
  const blocks = blockMinutes.map((len) => {
    const block = { start: cursor, plannedEnd: cursor + len * MIN };
    cursor = block.plannedEnd + 5 * MIN;
    return block;
  });
  return { id, blocks, end: blocks[blocks.length - 1].plannedEnd };
};

describe('resolveOverlaps', () => {
  test('sessions that do not overlap pass through unchanged, ordered by start', () => {
    const a = session('a', m(0), 25);
    const b = session('b', m(60), 25);
    expect(resolveOverlaps([b, a])).toEqual([a, b]);
  });

  test('the earlier session keeps the shared minutes; the later one starts when the earlier one ends', () => {
    const a = session('a', m(0), 25); // 0–25
    const b = session('b', m(10), 25); // 10–35 overlaps 10–25
    const out = resolveOverlaps([a, b]);
    expect(out.map((s) => s.id)).toEqual(['a', 'b']);
    expect(out[1].blocks).toEqual([{ start: m(25), plannedEnd: m(35) }]);
    expect(out[1].end).toBe(m(35));
  });

  test('a session entirely inside an earlier one is dropped', () => {
    const a = session('a', m(0), 60);
    const b = session('b', m(10), 20);
    expect(resolveOverlaps([a, b]).map((s) => s.id)).toEqual(['a']);
  });

  test('blocks of a later session that are fully covered are dropped, the rest are trimmed', () => {
    const a = session('a', m(0), 30); // 0–30
    const b = session('b', m(5), 10, 25); // blocks 5–15 and 20–45
    const out = resolveOverlaps([a, b]);
    expect(out[1].blocks).toEqual([{ start: m(30), plannedEnd: m(45) }]);
  });

  test('a block that would start after the session was ended early is dropped', () => {
    const a = session('a', m(0), 40); // 0–40
    const b: FocusSessionInput = { ...session('b', m(10), 20, 20), end: m(30) }; // ended early at 30
    const out = resolveOverlaps([a, b]);
    expect(out.map((s) => s.id)).toEqual(['a']);
  });

  test('the result is a valid, non-overlapping input for the engine, and minutes are never counted twice', () => {
    const timeline: EngineInterval[] = [{ start: m(-10), end: m(120), kind: 'untracked' }];
    const a = session('a', m(0), 25);
    const b = session('b', m(10), 25);
    const engine = new Engine(CONDITION_V2, timeline, resolveOverlaps([a, b]));
    const eligible = engine.settlements.reduce((n, s) => n + s.blocks.reduce((k, blk) => k + blk.eligibleMs, 0), 0);
    expect(eligible).toBeCloseTo(35 * MIN, -1); // 0–35 once, not 25 + 25 (the engine works in hours, so allow float noise)
  });
});
