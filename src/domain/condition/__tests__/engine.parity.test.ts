import { CONDITION_V2, Engine, type EngineInterval, type EngineParams, type FocusSessionInput } from '../engine';
import type { ObservationKind } from '../../usage/types';
import fixture from '../../../../tests/fixtures/condition/engine-parity.json';

type Scenario = (typeof fixture.scenarios)[number];

const TOLERANCE = 1e-9;
const close = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= TOLERANCE * Math.max(1, Math.abs(actual), Math.abs(expected));

function build(scenario: Scenario) {
  const params: EngineParams = { ...CONDITION_V2, ...(scenario.params as Partial<EngineParams>) };
  const intervals = scenario.intervals.map(([start, end, kind, visit]): EngineInterval => ({
    start: start as number,
    end: end as number,
    kind: kind as ObservationKind,
    visit: visit === null ? undefined : `v${visit}`,
  }));
  const sessions = scenario.sessions.map((s): FocusSessionInput => ({
    id: s.id,
    blocks: s.blocks.map(([start, plannedEnd]) => ({ start, plannedEnd })),
    end: s.endMs,
  }));
  const [fog, buildup] = scenario.initial;
  return new Engine(params, intervals, sessions, { fog, buildup });
}

test('the fixtures come from the simulator and cover every scenario family', () => {
  expect(fixture.version).toBe(1);
  expect(fixture.scenarios.length).toBeGreaterThanOrEqual(15);
  expect(fixture.scenarios.reduce((n, s) => n + s.queries.length, 0)).toBeGreaterThan(1500);
});

describe.each(fixture.scenarios.map((s) => [s.name, s] as const))(
  'parity with the Python reference: %s',
  (_name, scenario) => {
    const engine = build(scenario);

    test('every queried state matches', () => {
      scenario.queries.forEach((t, i) => {
        const [fog, buildup] = scenario.expected.states[i];
        const actual = engine.stateAt(t);
        expect(close(actual.fog, fog)).toBe(true);
        expect(close(actual.buildup, buildup)).toBe(true);
      });
    });

    test('the settled end state matches', () => {
      const [fog, buildup] = scenario.expected.final;
      expect(close(engine.final.fog, fog)).toBe(true);
      expect(close(engine.final.buildup, buildup)).toBe(true);
    });

    test('focus settlements match', () => {
      expect(engine.settlements).toHaveLength(scenario.expected.sessions.length);
      scenario.expected.sessions.forEach((expected, i) => {
        const actual = engine.settlements[i];
        expect(actual.id).toBe(expected.id);
        if (expected.qualifiedAtMs === null) expect(actual.qualifiedAtMs).toBeNull();
        else expect(close(actual.qualifiedAtMs as number, expected.qualifiedAtMs)).toBe(true);
        expect(actual.blocks).toHaveLength(expected.blocks.length);
        expected.blocks.forEach((block, j) => {
          const got = actual.blocks[j];
          expect(close(got.eligibleMs, block.eligibleMs)).toBe(true);
          expect(close(got.useMs, block.useMs)).toBe(true);
          expect(close(got.gapMs, block.gapMs)).toBe(true);
          expect(got.completed).toBe(block.completed);
          if (block.bonus === null) expect(got.bonus).toBeNull();
          else {
            expect(close(got.bonus?.[0] as number, block.bonus[0])).toBe(true);
            expect(close(got.bonus?.[1] as number, block.bonus[1])).toBe(true);
          }
        });
      });
    });
  },
);
