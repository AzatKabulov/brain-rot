/** The focus session record and its lifecycle: phase at a moment, early ending, and conversion for the engine. */
import type { FocusSessionInput } from '../condition/engine';
import { buildSchedule, type Routine, type ScheduledBlock } from './routines';

export type EndReason = 'completed' | 'early';

export type FocusSessionRecord = {
  id: string;
  /** A copy of the routine as it was when the session started, so later edits never change history. */
  routine: Routine;
  intention: string | null;
  startedAt: number;
  blocks: ScheduledBlock[];
  /** Planned break lengths between blocks, in minutes. */
  breaks: { minutes: number; long: boolean }[];
  endedAt: number | null;
  endReason: EndReason | null;
  /** `timer` when the device cannot observe other apps (the iPhone), `observed` on Android with usage access. */
  basis: 'observed' | 'timer';
  /** When rewards for this session were settled, or null while they are not. */
  settledAt: number | null;
  /**
   * Time in the session spent away from tracked apps (observed, or counted on the timer), set when it settles. Insights
   * add it up; null until then.
   */
  focusMs: number | null;
};

export function startSession(input: {
  id: string;
  routine: Routine;
  intention?: string | null;
  now: number;
  basis: 'observed' | 'timer';
}): FocusSessionRecord {
  const schedule = buildSchedule(input.routine, input.now);
  const intention = input.intention?.trim();
  return {
    id: input.id,
    routine: { ...input.routine },
    intention: intention ? intention : null,
    startedAt: input.now,
    blocks: schedule.blocks,
    breaks: schedule.breaks,
    endedAt: null,
    endReason: null,
    basis: input.basis,
    settledAt: null,
    focusMs: null,
  };
}

export const lastPlannedEnd = (session: FocusSessionRecord): number =>
  session.blocks[session.blocks.length - 1].plannedEnd;

export type FocusPhase =
  | { phase: 'work'; block: number; blocks: number; blockStart: number; endsAt: number }
  | { phase: 'break'; block: number; blocks: number; endsAt: number; long: boolean }
  | { phase: 'done'; reason: EndReason };

/** What the session is doing at `now`, derived only from saved timestamps. */
export function phaseAt(session: FocusSessionRecord, now: number): FocusPhase {
  if (session.endedAt !== null && now >= session.endedAt) {
    return { phase: 'done', reason: session.endReason ?? 'completed' };
  }
  const blocks = session.blocks;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (now < b.start) {
      // A clock set earlier than the start (or corrected by the network) is still the first block, not a "break"
      // before it: there is no block -1 to have finished.
      if (i === 0) return { phase: 'work', block: 0, blocks: blocks.length, blockStart: b.start, endsAt: b.plannedEnd };
      const previous = session.breaks[i - 1];
      return { phase: 'break', block: i - 1, blocks: blocks.length, endsAt: b.start, long: previous?.long ?? false };
    }
    if (now < b.plannedEnd) {
      return { phase: 'work', block: i, blocks: blocks.length, blockStart: b.start, endsAt: b.plannedEnd };
    }
  }
  return { phase: 'done', reason: 'completed' };
}

/** True when the schedule has run out but the session was never closed (the app was away when it ended). */
export function isOverdue(session: FocusSessionRecord, now: number): boolean {
  return session.endedAt === null && now >= lastPlannedEnd(session);
}

/**
 * Closes the session at `now`. Running past the planned end completes it at the planned end. Stopping a flexible
 * block is a deliberate finish, so it counts as completed. Stopping a planned routine sooner is an early end.
 */
export function endSession(session: FocusSessionRecord, now: number): FocusSessionRecord {
  if (session.endedAt !== null) return session;
  const last = lastPlannedEnd(session);
  if (now >= last) return { ...session, endedAt: last, endReason: 'completed' };
  if (session.routine.kind === 'flexible') {
    const blocks = session.blocks.map((b, i) => (i === session.blocks.length - 1 ? { ...b, plannedEnd: now } : b));
    return { ...session, blocks, endedAt: now, endReason: 'completed' };
  }
  return { ...session, endedAt: now, endReason: 'early' };
}

/**
 * The engine's view of a session. A session that is still running is assumed to go on until its planned end, but
 * never past `asOf` (how far observations reach), so the engine does not reason about time it has not seen.
 * Its blocks are not complete yet, so no completion bonus appears until the session really ends.
 */
export function toEngineSession(session: FocusSessionRecord, asOf = Infinity): FocusSessionInput {
  return {
    id: session.id,
    blocks: session.blocks.map((b) => ({ start: b.start, plannedEnd: b.plannedEnd })),
    end: session.endedAt ?? Math.min(lastPlannedEnd(session), asOf),
  };
}

/** Windows during which tracked-app use deserves a reminder: the work blocks that still lie ahead of `now`. */
export function reminderWindows(session: FocusSessionRecord, now: number): [number, number][] {
  return session.blocks
    .filter((b) => b.plannedEnd > now)
    .map((b): [number, number] => [Math.max(b.start, now), b.plannedEnd]);
}
