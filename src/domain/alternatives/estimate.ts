/**
 * The arithmetic behind "enough time for about N …". Every estimate is approximate and says so. The assumptions are
 * written down here and shown behind the card's info control; nothing here is a claim that anything happened.
 */
import type { Activity, ActivityKind } from './catalog';

export type Estimate = {
  /** For example "about 3 short lessons". Always starts with "about". */
  phrase: string;
  /** Whole units (or a rounded distance), never below one. */
  amount: number;
};

/** Documented assumptions per kind, shown in the info sheet. */
export const ASSUMPTIONS: Record<ActivityKind, string> = {
  reading:
    'Silent reading runs about 240 words a minute, and a typical book page holds about 275 words, so roughly 0.9 pages a minute. Real pace varies a lot with the book.',
  learning: 'Short lessons and videos usually take 6 to 10 minutes. The estimate divides your time by that length.',
  music: 'A beginner lesson is usually 10 to 15 minutes, a song about 4. The estimate divides your time by that length.',
  coding: 'A small exercise or bite-size lesson usually takes 7 to 15 minutes. Harder ones take longer.',
  walk: 'An easy walk covers about 80 metres a minute (4.8 km/h), or roughly 100 steps a minute. Hills, crossings, and shoes change that.',
  rest: 'A stretch or breathing break is about 5 minutes, a warm drink about 10, and a power nap about 20.',
};

const WALK_METRES_PER_MINUTE = 80;

function plural(count: number, singular: string, pluralWord: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${pluralWord}`;
}

/** "about 3 short lessons" for the given minutes. Returns null when the time is shorter than one unit. */
export function estimateFor(activity: Activity, minutes: number): Estimate | null {
  if (!Number.isFinite(minutes) || minutes <= 0) return null;

  if (activity.kind === 'walk' && activity.id !== 'walk-call') {
    const km = Math.round(((minutes * WALK_METRES_PER_MINUTE) / 1000) * 10) / 10;
    if (km < 0.1) return null;
    return { phrase: `about ${km} km on foot`, amount: km };
  }

  const units = Math.floor(minutes / activity.unit.minutes);
  if (units < 1) return null;
  // Reading is counted in pages, which are small enough that rounding to the nearest page is the honest answer.
  const amount = activity.kind === 'reading' && activity.unit.singular === 'page' ? Math.max(1, Math.round(minutes / activity.unit.minutes)) : units;
  return { phrase: `about ${plural(amount, activity.unit.singular, activity.unit.plural)}`, amount };
}
