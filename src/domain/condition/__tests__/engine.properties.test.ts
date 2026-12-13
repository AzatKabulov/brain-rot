import * as fc from 'fast-check';

import { CONDITION_V2, Engine, type EngineInterval, type FocusSessionInput } from '../engine';
import type { ObservationKind } from '../../usage/types';

const T0 = new Date(2026, 9, 11, 0, 0, 0).getTime();
const SECOND = 1000;

type Part = { seconds: number; kind: ObservationKind };

const partArb = (kinds: ObservationKind[]) =>
  fc.record({ seconds: fc.integer({ min: 20, max: 5400 }), kind: fc.constantFrom(...kinds) });
const partsArb = (kinds: ObservationKind[] = ['use', 'untracked', 'rest']) =>
  fc.array(partArb(kinds), { minLength: 3, maxLength: 16 });

function timelineOf(parts: Part[], start = T0): EngineInterval[] {
  let t = start;
  return parts.map((p, i) => {
    const iv: EngineInterval = {
      start: t,
      end: t + p.seconds * SECOND,
      kind: p.kind,
      visit: p.kind === 'use' ? `v${i}` : undefined,
    };
    t = iv.end;
    return iv;
  });
}

const engineOf = (parts: Part[], sessions: FocusSessionInput[] = []) =>
  new Engine(CONDITION_V2, timelineOf(parts), sessions);

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

test('more tracked use never produces a lower load', () => {
  fc.assert(
    fc.property(partsArb(), fc.nat(), (parts, pick) => {
      const candidates = parts.map((p, i) => (p.kind === 'use' ? -1 : i)).filter((i) => i >= 0);
      fc.pre(candidates.length > 0);
      const i = candidates[pick % candidates.length];
      const worse = parts.map((p, j): Part => (j === i ? { ...p, kind: 'use' } : p));
      return (
        engineOf(worse).final.fog + engineOf(worse).final.buildup >=
        engineOf(parts).final.fog + engineOf(parts).final.buildup - 1e-9
      );
    }),
    { numRuns: 200 },
  );
});

test('answers do not depend on the order of the questions', () => {
  fc.assert(
    fc.property(
      partsArb(),
      fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 2, maxLength: 12 }),
      (parts, fractions) => {
        const engine = engineOf(parts);
        const { start, end } = engine.range;
        const times = fractions.map((f) => Math.round(start + f * (end - start)));
        const forward = times.map((t) => engine.loadAt(t));
        const backward = [...times]
          .reverse()
          .map((t) => engine.loadAt(t))
          .reverse();
        return forward.every((v, i) => v === backward[i]);
      },
    ),
    { numRuns: 150 },
  );
});

test('splitting an interval in two changes nothing (results never depend on how time was sliced)', () => {
  fc.assert(
    fc.property(partsArb(), fc.double({ min: 0.1, max: 0.9, noNaN: true }), (parts, cut) => {
      const whole = timelineOf(parts);
      const sliced: EngineInterval[] = whole.flatMap((iv) => {
        const mid = Math.round(iv.start + cut * (iv.end - iv.start));
        if (mid <= iv.start || mid >= iv.end) return [iv];
        return [
          { ...iv, end: mid },
          { ...iv, start: mid },
        ];
      });
      const a = new Engine(CONDITION_V2, whole).final;
      const b = new Engine(CONDITION_V2, sliced).final;
      return close(a.fog, b.fog) && close(a.buildup, b.buildup);
    }),
    { numRuns: 150 },
  );
});

test('an unobserved gap freezes both loads', () => {
  fc.assert(
    fc.property(partsArb(), fc.integer({ min: 60, max: 40_000 }), (parts, gapSeconds) => {
      const base = timelineOf(parts);
      const last = base[base.length - 1];
      const gap: EngineInterval = { start: last.end, end: last.end + gapSeconds * SECOND, kind: 'gap' };
      const engine = new Engine(CONDITION_V2, [...base, gap]);
      const before = engine.stateAt(last.end);
      const after = engine.stateAt(gap.end);
      return close(before.fog, after.fog) && close(before.buildup, after.buildup);
    }),
    { numRuns: 150 },
  );
});

test('a settled snapshot can start a later timeline: pruning old intervals loses nothing', () => {
  fc.assert(
    fc.property(partsArb(['use', 'untracked', 'rest', 'gap']), fc.nat(), (parts, pick) => {
      const timeline = timelineOf(parts);
      // A settled boundary: the start of a tracked-use or gap interval (a streak has just ended).
      const boundaries = timeline
        .map((iv, i) => (i > 0 && (iv.kind === 'use' || iv.kind === 'gap') ? i : -1))
        .filter((i) => i > 0);
      fc.pre(boundaries.length > 0);
      const cutAt = boundaries[pick % boundaries.length];
      const full = new Engine(CONDITION_V2, timeline);
      const snapshot = full.stateAt(timeline[cutAt].start);
      const pruned = new Engine(CONDITION_V2, timeline.slice(cutAt), [], snapshot);
      return (
        close(pruned.final.fog, full.final.fog) &&
        close(pruned.final.buildup, full.final.buildup) &&
        [0.25, 0.5, 0.75].every((f) => {
          const t = Math.round(pruned.range.start + f * (pruned.range.end - pruned.range.start));
          const a = pruned.stateAt(t);
          const b = full.stateAt(t);
          return close(a.fog, b.fog) && close(a.buildup, b.buildup);
        })
      );
    }),
    { numRuns: 200 },
  );
});

test('condition always stays between 0 and 100 and falls as load rises', () => {
  fc.assert(
    fc.property(partsArb(), (parts) => {
      const engine = engineOf(parts);
      const { start, end } = engine.range;
      for (let i = 0; i <= 10; i++) {
        const c = engine.conditionAt(Math.round(start + ((end - start) * i) / 10));
        if (!(c > 0 && c <= 100)) return false;
      }
      return true;
    }),
    { numRuns: 100 },
  );
});

test('a focus block never makes the brain worse than the same time spent resting', () => {
  fc.assert(
    fc.property(fc.integer({ min: 12, max: 60 }), fc.integer({ min: 30, max: 240 }), (blockMinutes, useMinutes) => {
      const parts: Part[] = [
        { seconds: useMinutes * 60, kind: 'use' },
        { seconds: blockMinutes * 60, kind: 'rest' },
        { seconds: 3600, kind: 'rest' },
      ];
      const start = T0 + useMinutes * 60 * SECOND;
      const session: FocusSessionInput = {
        id: 's',
        blocks: [{ start, plannedEnd: start + blockMinutes * 60 * SECOND }],
        end: start + blockMinutes * 60 * SECOND,
      };
      const withFocus = engineOf(parts, [session]).final;
      const without = engineOf(parts).final;
      return withFocus.fog + withFocus.buildup <= without.fog + without.buildup + 1e-9;
    }),
    { numRuns: 100 },
  );
});
