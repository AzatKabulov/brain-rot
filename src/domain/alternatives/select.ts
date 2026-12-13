/**
 * Picks the one card to show (PRODUCT_SPEC §5.8): an activity that fits the observed time, in a repeatable order that
 * changes with the day and the app. "Show another" moves to the next one. The cards are alternatives, never
 * achievements, and no card is made without observed time.
 */
import { ACTIVITIES, activityById, type Activity, type Resource } from './catalog';
import { ASSUMPTIONS, estimateFor, type Estimate } from './estimate';

/** The period and app a card talks about. */
export type CardSource = {
  /** An app's display name, or "your tracked apps" for the whole group. */
  label: string;
  /** Observed minutes in tracked apps for the period. */
  minutes: number;
  /** The local date the minutes belong to (`YYYY-MM-DD`); part of the rotation seed. */
  date: string;
  /** True when the period is still running (today so far). */
  partial: boolean;
};

export type Card = {
  /** For example "45 MIN ON INSTAGRAM". */
  header: string;
  /** For example "That is about 3 short lessons. Just maths." */
  body: string;
  activity: Activity;
  estimate: Estimate;
  resource?: Resource;
  /** The assumptions behind the estimate, for the info sheet. */
  assumptions: string;
  /** Changes whenever the card does. */
  key: string;
  /** True when the minutes are for a period that is still running. */
  partial: boolean;
};

/** Below this there is nothing worth comparing, so there is no card. */
export const MIN_CARD_MINUTES = 10;

/** Small, stable string hash (FNV-1a, 32 bit). */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Playful and lightly teasing; never an insult, a lecture, or a call to action. */
const TEMPLATES: readonly ((estimate: string, title: string) => string)[] = [
  (e, t) => `That is enough time for ${e} of this instead: ${t}. Just maths.`,
  (e, t) => `Fun fact: those minutes could have been ${e}. ${t}, if you are ever curious.`,
  (e, t) => `Same minutes, different universe: ${e}. ${t}.`,
  (e, t) => `For scale, that is ${e}. ${t}. No pressure, just a thought.`,
];

/** Activities that fit the time, in this source's repeatable order. */
export function candidatesFor(source: CardSource): Activity[] {
  return ACTIVITIES.filter((a) => source.minutes >= a.minutes.min && estimateFor(a, source.minutes) !== null).sort(
    (a, b) =>
      hashString(`${source.date}|${source.label}|${a.id}`) - hashString(`${source.date}|${source.label}|${b.id}`) ||
      a.id.localeCompare(b.id),
  );
}

export function selectCard(source: CardSource | null, offset = 0): Card | null {
  if (!source || !Number.isFinite(source.minutes) || source.minutes < MIN_CARD_MINUTES) return null;
  const candidates = candidatesFor(source);
  if (candidates.length === 0) return null;
  const index = ((offset % candidates.length) + candidates.length) % candidates.length;
  const activity = candidates[index];
  const estimate = estimateFor(activity, source.minutes);
  if (!estimate) return null;
  const template = TEMPLATES[(hashString(`${source.date}|${source.label}`) + index) % TEMPLATES.length];
  return {
    header: `${Math.round(source.minutes)} MIN ON ${source.label.toUpperCase()}`,
    body: template(estimate.phrase, activity.title),
    activity,
    estimate,
    ...(activity.resource ? { resource: activity.resource } : {}),
    assumptions: ASSUMPTIONS[activity.kind],
    key: `${source.date}|${source.label}|${activity.id}`,
    partial: source.partial,
  };
}

export { activityById };
