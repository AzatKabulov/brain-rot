import { MINUTE_MS } from '../../usage/types';
import {
  BUILTIN_ROUTINES,
  buildSchedule,
  FLEXIBLE_CAP_MIN,
  ROUTINE_BOUNDS,
  validateRoutine,
  type Routine,
} from '../routines';
import { endSession, isOverdue, phaseAt, reminderWindows, startSession, toEngineSession } from '../session';

const T0 = new Date(2026, 9, 11, 14, 0, 0).getTime();
const min = (n: number) => n * MINUTE_MS;
const pomodoro = BUILTIN_ROUTINES.find((r) => r.id === 'pomodoro') as Routine;
const flexible = BUILTIN_ROUTINES.find((r) => r.id === 'flexible') as Routine;

test('the Pomodoro routine schedules four 25-minute blocks with 5-minute breaks and no trailing break', () => {
  const s = buildSchedule(pomodoro, T0);
  expect(s.blocks).toHaveLength(4);
  expect(s.blocks[0]).toEqual({ start: T0, plannedEnd: T0 + min(25) });
  expect(s.blocks[1].start).toBe(T0 + min(30));
  expect(s.breaks).toEqual([
    { minutes: 5, long: false },
    { minutes: 5, long: false },
    { minutes: 5, long: false },
  ]);
  expect(s.plannedEnd).toBe(T0 + min(25 * 4 + 5 * 3));
});

test('a long break replaces the short one after every N blocks', () => {
  const custom: Routine = { ...pomodoro, id: 'c', kind: 'custom', blocks: 8, longBreakEvery: 4, builtin: false };
  const s = buildSchedule(custom, T0);
  expect(s.breaks.map((b) => b.long)).toEqual([false, false, false, true, false, false, false]);
  expect(s.blocks[4].start - s.blocks[3].plannedEnd).toBe(min(15));
});

test('a flexible routine is one open block with a cap', () => {
  const s = buildSchedule(flexible, T0);
  expect(s.blocks).toEqual([{ start: T0, plannedEnd: T0 + min(FLEXIBLE_CAP_MIN) }]);
  expect(s.breaks).toEqual([]);
});

test('custom routines are bounded', () => {
  const ok = { name: 'Deep work', workMin: 50, shortBreakMin: 10, longBreakMin: 20, blocks: 3 };
  expect(validateRoutine(ok)).toEqual([]);
  const bad = validateRoutine({ name: ' ', workMin: 5, shortBreakMin: 0, longBreakMin: 31, blocks: 9 });
  expect(bad.map((e) => e.field).sort()).toEqual(['blocks', 'longBreakMin', 'name', 'shortBreakMin', 'workMin']);
  expect(validateRoutine({ ...ok, workMin: 12.5 }).map((e) => e.field)).toEqual(['workMin']);
  expect(ROUTINE_BOUNDS.workMin).toEqual({ min: 10, max: 90 });
});

test('the phase comes only from saved timestamps', () => {
  const s = startSession({ id: 's1', routine: pomodoro, now: T0, basis: 'observed' });
  expect(phaseAt(s, T0)).toMatchObject({ phase: 'work', block: 0, endsAt: T0 + min(25) });
  expect(phaseAt(s, T0 + min(25))).toMatchObject({ phase: 'break', block: 0, endsAt: T0 + min(30), long: false });
  expect(phaseAt(s, T0 + min(31))).toMatchObject({ phase: 'work', block: 1 });
  expect(phaseAt(s, T0 + min(25 * 4 + 15))).toEqual({ phase: 'done', reason: 'completed' });
});

test('a clock set earlier than the session start is still the first block, never a break before it', () => {
  const s = startSession({ id: 's1', routine: pomodoro, now: T0, basis: 'observed' });
  for (const skew of [1, 1000, min(5), min(90)]) {
    const phase = phaseAt(s, T0 - skew);
    expect(phase).toMatchObject({ phase: 'work', block: 0, endsAt: T0 + min(25) });
  }
  // and a flexible session behaves the same
  const flexible = startSession({ id: 's2', routine: BUILTIN_ROUTINES.find((r) => r.kind === 'flexible')!, now: T0, basis: 'timer' });
  expect(phaseAt(flexible, T0 - min(3))).toMatchObject({ phase: 'work', block: 0 });
});

test('running past the end completes at the planned end, stopping sooner is an early end', () => {
  const s = startSession({ id: 's1', routine: pomodoro, now: T0, basis: 'observed' });
  const end = T0 + min(25 * 4 + 5 * 3);
  expect(isOverdue(s, end - 1)).toBe(false);
  expect(isOverdue(s, end)).toBe(true);
  expect(endSession(s, end + min(300))).toMatchObject({ endedAt: end, endReason: 'completed' });
  const early = endSession(s, T0 + min(12));
  expect(early).toMatchObject({ endedAt: T0 + min(12), endReason: 'early' });
  expect(phaseAt(early, T0 + min(13))).toEqual({ phase: 'done', reason: 'early' });
  expect(endSession(early, T0 + min(40))).toBe(early);
});

test('stopping a flexible block is a deliberate finish that closes the block there', () => {
  const s = startSession({ id: 's2', routine: flexible, now: T0, basis: 'observed' });
  const done = endSession(s, T0 + min(32));
  expect(done.endReason).toBe('completed');
  expect(done.blocks[0].plannedEnd).toBe(T0 + min(32));
  expect(toEngineSession(done)).toEqual({
    id: 's2',
    blocks: [{ start: T0, plannedEnd: T0 + min(32) }],
    end: T0 + min(32),
  });
});

test('an unfinished session is assumed to run to its planned end for the engine', () => {
  const s = startSession({ id: 's3', routine: pomodoro, intention: '  Revise chapter 3  ', now: T0, basis: 'timer' });
  expect(s.intention).toBe('Revise chapter 3');
  expect(s.basis).toBe('timer');
  expect(toEngineSession(s).end).toBe(T0 + min(25 * 4 + 15));
  expect(startSession({ id: 's4', routine: pomodoro, intention: '   ', now: T0, basis: 'timer' }).intention).toBeNull();
});

test('reminders cover the work blocks still ahead, never the breaks', () => {
  const s = startSession({ id: 's1', routine: pomodoro, now: T0, basis: 'observed' });
  const windows = reminderWindows(s, T0 + min(10));
  expect(windows[0]).toEqual([T0 + min(10), T0 + min(25)]);
  expect(windows).toHaveLength(4);
  expect(reminderWindows(s, T0 + min(27))[0]).toEqual([T0 + min(30), T0 + min(55)]);
  expect(reminderWindows(s, T0 + min(500))).toEqual([]);
});

test('the routine is copied into the session, so later edits do not change history', () => {
  const mutable = { ...pomodoro };
  const s = startSession({ id: 's5', routine: mutable, now: T0, basis: 'observed' });
  mutable.workMin = 90;
  expect(s.routine.workMin).toBe(25);
});
