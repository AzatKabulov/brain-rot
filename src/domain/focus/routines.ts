/** Focus routines: the built-in ones, custom bounds, and the schedule a routine produces. Pure TypeScript. */
import { MINUTE_MS } from '../usage/types';

export type RoutineKind = 'pomodoro' | 'short' | 'flexible' | 'custom';

export type Routine = {
  id: string;
  name: string;
  kind: RoutineKind;
  /** Minutes of work per block. For flexible routines this is the suggestion shown to the user. */
  workMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  /** Number of work blocks in the session. */
  blocks: number;
  /** A long break replaces the short one after every this many blocks (0 = never). */
  longBreakEvery: number;
  builtin: boolean;
};

/** Custom routine bounds (docs/DECISIONS.md E14): prevent bonus farming and nonsense routines. */
export const ROUTINE_BOUNDS = {
  workMin: { min: 10, max: 90 },
  shortBreakMin: { min: 1, max: 15 },
  longBreakMin: { min: 5, max: 30 },
  blocks: { min: 1, max: 8 },
} as const;

/** A flexible block ends when the user says so; this caps how long the service watches and the block can run. */
export const FLEXIBLE_CAP_MIN = 90;

export const BUILTIN_ROUTINES: readonly Routine[] = [
  {
    id: 'pomodoro',
    name: 'Pomodoro',
    kind: 'pomodoro',
    workMin: 25,
    shortBreakMin: 5,
    longBreakMin: 15,
    blocks: 4,
    longBreakEvery: 4,
    builtin: true,
  },
  {
    id: 'short',
    name: 'Short blocks',
    kind: 'short',
    workMin: 12,
    shortBreakMin: 3,
    longBreakMin: 10,
    blocks: 4,
    longBreakEvery: 4,
    builtin: true,
  },
  {
    id: 'flexible',
    name: 'Flexible',
    kind: 'flexible',
    workMin: 25,
    shortBreakMin: 5,
    longBreakMin: 15,
    blocks: 1,
    longBreakEvery: 0,
    builtin: true,
  },
];

export type RoutineError = { field: keyof typeof ROUTINE_BOUNDS | 'name'; message: string };

export function validateRoutine(
  routine: Pick<Routine, 'name' | 'workMin' | 'shortBreakMin' | 'longBreakMin' | 'blocks'>,
): RoutineError[] {
  const errors: RoutineError[] = [];
  if (routine.name.trim().length === 0) errors.push({ field: 'name', message: 'Give the routine a name.' });
  if (routine.name.trim().length > 40) errors.push({ field: 'name', message: 'Keep the name under 40 characters.' });
  const labels = {
    workMin: 'Work time',
    shortBreakMin: 'Short break',
    longBreakMin: 'Long break',
    blocks: 'Blocks',
  } as const;
  for (const key of Object.keys(ROUTINE_BOUNDS) as (keyof typeof ROUTINE_BOUNDS)[]) {
    const value = routine[key];
    const { min, max } = ROUTINE_BOUNDS[key];
    if (!Number.isInteger(value) || value < min || value > max) {
      errors.push({ field: key, message: `${labels[key]} must be a whole number from ${min} to ${max}.` });
    }
  }
  return errors;
}

export type ScheduledBlock = { start: number; plannedEnd: number };

export type Schedule = {
  blocks: ScheduledBlock[];
  /** Break after block i (not after the last block): its length in minutes and whether it is the long one. */
  breaks: { minutes: number; long: boolean }[];
  plannedEnd: number;
};

/** The blocks and breaks a routine produces when started at `startAt`. */
export function buildSchedule(routine: Routine, startAt: number): Schedule {
  if (routine.kind === 'flexible') {
    const plannedEnd = startAt + FLEXIBLE_CAP_MIN * MINUTE_MS;
    return { blocks: [{ start: startAt, plannedEnd }], breaks: [], plannedEnd };
  }
  const blocks: ScheduledBlock[] = [];
  const breaks: Schedule['breaks'] = [];
  let t = startAt;
  for (let i = 0; i < routine.blocks; i++) {
    blocks.push({ start: t, plannedEnd: t + routine.workMin * MINUTE_MS });
    t += routine.workMin * MINUTE_MS;
    if (i < routine.blocks - 1) {
      const long = routine.longBreakEvery > 0 && (i + 1) % routine.longBreakEvery === 0;
      const minutes = long ? routine.longBreakMin : routine.shortBreakMin;
      breaks.push({ minutes, long });
      t += minutes * MINUTE_MS;
    }
  }
  return { blocks, breaks, plannedEnd: blocks[blocks.length - 1].plannedEnd };
}

/** Total planned minutes of work in a routine (for labels). */
export function plannedWorkMinutes(routine: Routine): number {
  return routine.kind === 'flexible' ? routine.workMin : routine.workMin * routine.blocks;
}

export function describeRoutine(routine: Routine): string {
  if (routine.kind === 'flexible') return `Start now, stop when you choose (up to ${FLEXIBLE_CAP_MIN} min).`;
  const breakText = routine.blocks > 1 ? `, ${routine.shortBreakMin} min breaks` : '';
  return `${routine.blocks} × ${routine.workMin} min${breakText}`;
}
