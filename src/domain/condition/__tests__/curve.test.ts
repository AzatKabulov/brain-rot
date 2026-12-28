import { conditionFromLoad, HALVING_LOAD, STATE_LABELS, stateFor } from '../curve';

describe('condition curve and state thresholds', () => {
  test('conditionFromLoad halves every HALVING_LOAD and clamps negative loads at 100', () => {
    expect(conditionFromLoad(0)).toBe(100);
    expect(conditionFromLoad(-25)).toBe(100);
    expect(conditionFromLoad(HALVING_LOAD)).toBeCloseTo(50, 9);
    expect(conditionFromLoad(HALVING_LOAD * 2)).toBeCloseTo(25, 9);
  });

  test('stateFor maps exact threshold boundaries to the five states', () => {
    expect(stateFor(100)).toBe('thriving');
    expect(stateFor(80)).toBe('thriving');
    expect(stateFor(79.99)).toBe('calm');
    expect(stateFor(60)).toBe('calm');
    expect(stateFor(59.99)).toBe('tired');
    expect(stateFor(40)).toBe('tired');
    expect(stateFor(39.99)).toBe('frazzled');
    expect(stateFor(20)).toBe('frazzled');
    expect(stateFor(19.99)).toBe('exhausted');
    expect(stateFor(0)).toBe('exhausted');
    expect(Object.keys(STATE_LABELS)).toEqual(['thriving', 'calm', 'tired', 'frazzled', 'exhausted']);
  });
});
