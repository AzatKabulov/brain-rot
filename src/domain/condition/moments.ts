/**
 * The small moments Home calls out, each tied to something that really happened: focus counting, a block finished, a
 * break that counted. Pure TypeScript. The brain's own recovery is the engine's; this only decides what to say and
 * when to play the recovery moment (a hop and a burst of sparkles) for it.
 *
 * Rules the moments keep (docs/CONDITION_MODEL.md §7, PRODUCT_SPEC §5.4):
 *  - nothing is said about a brain that is paused or showing old data: no recovery is claimed from time that was not
 *    observed;
 *  - a break only "counts" once it has lasted the 10 minutes the engine requires;
 *  - focus on a phone that cannot see other apps says it is counting on the timer.
 */
import { phaseAt, type FocusSessionRecord } from '../focus/session';

/** Matches `BREAK_MIN` in why.ts and the engine's qualifying time. */
export const BREAK_MINUTES = 10;
/** A counted break is called out for this long after it qualifies; after that Home's usual line says enough. */
const BREAK_MOMENT_MINUTES = 45;

export type MomentKind = 'focus-counting' | 'block-done' | 'break-counted';

export type Moment = {
  kind: MomentKind;
  /** Stable for one occurrence, so the recovery moment plays once for it. */
  key: string;
  title: string;
  detail: string;
  /** True for something that just happened (play the recovery moment); false for a steady state. */
  celebrate: boolean;
};

export type MomentInput = {
  /** `live` data only: a paused, stale, or gathering brain has no moments. */
  brain: 'live' | 'paused' | 'stale' | 'gathering';
  now: number;
  session: FocusSessionRecord | null;
  /** Minutes since tracked use last ended (null if none lately), and whether that has lasted long enough to count. */
  awayMin: number | null;
  breakCounted: boolean;
  /** Whether a tracked app is in front right now. */
  inTrackedApp: boolean;
};

export function deriveMoment(input: MomentInput): Moment | null {
  if (input.brain !== 'live') return null;

  if (input.session) {
    const phase = phaseAt(input.session, input.now);
    const timer = input.session.basis === 'timer';
    if (phase.phase === 'work') {
      return {
        kind: 'focus-counting',
        key: `focus:${input.session.id}:${phase.block}`,
        title: timer ? 'Focus counting on the timer' : 'Focus counting',
        detail: timer
          ? 'This phone cannot see other apps, so the timer does the counting.'
          : 'Minutes away from your tracked apps are being counted.',
        celebrate: false,
      };
    }
    if (phase.phase === 'break') {
      return {
        kind: 'block-done',
        key: `block:${input.session.id}:${phase.block}`,
        title: phase.long ? 'Long break' : `Block ${phase.block + 1} done`,
        detail: 'Put the phone down. Time away clears the fog.',
        celebrate: true,
      };
    }
    return null;
  }

  if (input.inTrackedApp || input.awayMin === null) return null;
  if (input.breakCounted && input.awayMin < BREAK_MOMENT_MINUTES) {
    // The end of the last tracked use identifies this break, however often Home refreshes.
    const since = Math.round(input.now - input.awayMin * 60_000);
    return {
      kind: 'break-counted',
      key: `break:${Math.round(since / 1000)}`,
      title: 'Break counted',
      detail: `${BREAK_MINUTES} minutes away from your tracked apps. The fog is clearing.`,
      celebrate: true,
    };
  }
  return null;
}
