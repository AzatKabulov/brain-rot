/** The short "why" line on Home: one honest sentence about what is happening to the brain right now. */
import type { BrainState } from './curve';
import { MINUTE_MS, type ObservationInterval } from '../usage/types';

export type WhyFacts = {
  /** What the phone is doing right now, or null when nothing is known. */
  nowKind: ObservationInterval['kind'] | null;
  /** Minutes since tracked use last ended, or null if there has been none in the window. */
  awayMin: number | null;
  /** Tracked minutes in the last three hours. */
  usedLast3hMin: number;
  /** Whether the current break has lasted long enough to count (10 minutes). */
  breakCounted: boolean;
  focusActive: boolean;
};

const BREAK_MIN = 10;

/** Derives the facts from the interval list at `now`. */
export function whyFacts(intervals: readonly ObservationInterval[], now: number, focusActive: boolean): WhyFacts {
  const last = intervals[intervals.length - 1];
  let nowKind: WhyFacts['nowKind'] = null;
  if (last && now - last.end < 5 * MINUTE_MS) nowKind = last.kind;
  let awayMin: number | null = null;
  let usedMs = 0;
  const windowStart = now - 3 * 60 * MINUTE_MS;
  for (let i = intervals.length - 1; i >= 0; i--) {
    const iv = intervals[i];
    if (iv.kind === 'use') {
      if (awayMin === null) awayMin = Math.max(0, (now - iv.end) / MINUTE_MS);
      usedMs += Math.max(0, Math.min(iv.end, now) - Math.max(iv.start, windowStart));
    }
    if (iv.end < windowStart) break;
  }
  if (nowKind === 'use') awayMin = 0;
  return {
    nowKind,
    awayMin,
    usedLast3hMin: usedMs / MINUTE_MS,
    breakCounted: awayMin !== null && awayMin >= BREAK_MIN,
    focusActive,
  };
}

export function whyLine(state: BrainState, f: WhyFacts): string {
  if (f.focusActive) return 'Focus session on. Time away from tracked apps clears the fog fastest.';
  if (f.nowKind === 'use') return 'You are in a tracked app. The fog builds while you scroll.';
  if (f.awayMin !== null && f.awayMin < BREAK_MIN) {
    const left = Math.max(1, Math.ceil(BREAK_MIN - f.awayMin));
    return `Stay away ${left} more minute${left === 1 ? '' : 's'} and the fog starts to clear.`;
  }
  if (f.breakCounted) return 'Nice break. The fog is clearing.';
  if (state === 'thriving') return 'Wide awake and well rested.';
  if (state === 'calm') return 'Calm and steady.';
  if (state === 'exhausted') return 'A lot of scrolling lately. A 10-minute break would start clearing the fog.';
  return 'Some build-up from recent days. Lighter days and focus blocks clear it.';
}
