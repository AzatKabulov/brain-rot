import { BUILTIN_ROUTINES } from '../../focus/routines';
import { endSession, startSession } from '../../focus/session';
import { BREAK_MINUTES, deriveMoment, type MomentInput } from '../moments';

const MIN = 60_000;
const T0 = new Date(2026, 9, 12, 10, 0, 0).getTime();
const pomodoro = BUILTIN_ROUTINES.find((r) => r.id === 'pomodoro')!;

const session = (basis: 'observed' | 'timer' = 'observed') =>
  startSession({ id: 's1', routine: pomodoro, now: T0, basis });

const base: MomentInput = { brain: 'live', now: T0, session: null, awayMin: null, breakCounted: false, inTrackedApp: false };
const at = (minutes: number, over: Partial<MomentInput> = {}): MomentInput => ({ ...base, now: T0 + minutes * MIN, ...over });

describe('during a focus session', () => {
  test('a running work block says focus is counting, and is a steady state, not an event', () => {
    const moment = deriveMoment(at(5, { session: session() }));
    expect(moment).toMatchObject({ kind: 'focus-counting', title: 'Focus counting', celebrate: false });
    expect(moment?.detail).toMatch(/being counted/);
    expect(moment?.key).toBe('focus:s1:0');
  });

  test('on a phone that cannot see other apps it says the timer is counting', () => {
    const moment = deriveMoment(at(5, { session: session('timer') }));
    expect(moment?.title).toBe('Focus counting on the timer');
    expect(moment?.detail).toMatch(/cannot see other apps/);
  });

  test('the first break after a block says the block is done, once per block', () => {
    const s = session();
    const afterFirst = deriveMoment(at(26, { session: s }));
    expect(afterFirst).toMatchObject({ kind: 'block-done', title: 'Block 1 done', celebrate: true, key: 'block:s1:0' });
    // still the same occurrence a minute later, so the recovery moment can play only once for it
    expect(deriveMoment(at(28, { session: s }))?.key).toBe('block:s1:0');
    // the next block, and the next break, are new occurrences
    expect(deriveMoment(at(31, { session: s }))?.key).toBe('focus:s1:1');
    expect(deriveMoment(at(57, { session: s }))?.key).toBe('block:s1:1');
  });

  test('a long break is named as one', () => {
    const routine = { ...pomodoro, blocks: 2, longBreakEvery: 1, longBreakMin: 15 };
    const s = startSession({ id: 's2', routine, now: T0, basis: 'observed' });
    expect(deriveMoment(at(26, { session: s }))).toMatchObject({ kind: 'block-done', title: 'Long break' });
  });

  test('a finished or ended session has no moment: the result sheet speaks for it', () => {
    const s = session();
    expect(deriveMoment(at(200, { session: s }))).toBeNull();
    expect(deriveMoment(at(12, { session: endSession(s, T0 + 12 * MIN) }))).toBeNull();
  });
});

describe('a break outside focus', () => {
  test('counts only after the full ten minutes, and says so once', () => {
    expect(BREAK_MINUTES).toBe(10);
    expect(deriveMoment(at(0, { awayMin: 9.5, breakCounted: false }))).toBeNull();
    const moment = deriveMoment(at(0, { awayMin: 10, breakCounted: true }));
    expect(moment).toMatchObject({ kind: 'break-counted', title: 'Break counted', celebrate: true });
    expect(moment?.detail).toMatch(/10 minutes away/);
  });

  test('the same break keeps the same key as time passes, and the next break has another', () => {
    // tracked use ended at T0 + 5 min
    const first = deriveMoment({ ...base, now: T0 + 15 * MIN, awayMin: 10, breakCounted: true });
    const later = deriveMoment({ ...base, now: T0 + 30 * MIN, awayMin: 25, breakCounted: true });
    const another = deriveMoment({ ...base, now: T0 + 90 * MIN, awayMin: 12, breakCounted: true });
    expect(later?.key).toBe(first?.key);
    expect(another?.key).not.toBe(first?.key);
  });

  test('it fades after 45 minutes; the usual line says enough from then on', () => {
    expect(deriveMoment(at(0, { awayMin: 44, breakCounted: true }))).not.toBeNull();
    expect(deriveMoment(at(0, { awayMin: 46, breakCounted: true }))).toBeNull();
  });

  test('being in a tracked app, or never having used one, is no moment', () => {
    expect(deriveMoment(at(0, { awayMin: 0, breakCounted: false, inTrackedApp: true }))).toBeNull();
    expect(deriveMoment(at(0, { awayMin: null, breakCounted: false }))).toBeNull();
  });
});

describe('never claims recovery from time that was not observed', () => {
  test.each(['paused', 'stale', 'gathering'] as const)('a %s brain has no moments, in a session or out of one', (brain) => {
    expect(deriveMoment(at(5, { brain, session: session() }))).toBeNull();
    expect(deriveMoment(at(26, { brain, session: session() }))).toBeNull();
    expect(deriveMoment(at(0, { brain, awayMin: 30, breakCounted: true }))).toBeNull();
  });
});
