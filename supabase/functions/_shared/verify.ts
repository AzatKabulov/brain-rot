// GENERATED from src/domain/coaching/verify.ts by tools/sync-shared.ts. Do not edit: change the source, then run `npm run sync:shared`.
/**
 * Decides whether a plan from the model may be shown (PRODUCT_SPEC §5.9: "invalid output is never shown").
 *
 * Passing the schema is not enough. A plan must only use catalog activities within the intensity's limits, only cite
 * facts that exist, only quote numbers that come from the user's own facts, avoid wording the product promises never
 * to use (medical claims, shaming, quotas), and not be seven copies of one idea. The function runs this before it
 * answers, and the app runs it again before it saves anything.
 *
 * Copied into the Edge Function (`tools/sync-shared.mjs`).
 */
import { activityById } from './catalog.ts';
import {
  FACT_KEYS,
  INTENSITY_LIMITS,
  PLAN_DAYS,
  type FactKey,
  type Intensity,
  type PlanDraft,
  type PlanFactsV1,
} from './plan-schema.ts';

/** Wording a plan must never contain, with what to tell the model when it does. */
export const FORBIDDEN: readonly { why: string; pattern: RegExp }[] = [
  {
    why: 'medical or diagnostic wording (the app makes no health claims)',
    pattern:
      /\b(addict\w*|disorder|diagnos\w*|depress\w*|anxiety|anxious|adhd|therap\w*|treatment|clinical\w*|disease|illness|symptom\w*|medicat\w*|detox\w*)\b/i,
  },
  {
    why: 'shaming wording',
    pattern: /\b(lazy|pathetic|wasted?|failure|failing|stupid|shameful|guilty|disgust\w*|junkie|hooked|sloppy)\b/i,
  },
  {
    why: 'a quota, limit, or target (plans are advice, never limits)',
    pattern:
      /\b(limit\w*|quota|budget|allowance|at most|no more than|not more than|stay (?:under|below)|target|(?:reduce|cut) (?:your|the|down|back)|screen[- ]time (?:goal|cap))\b/i,
  },
  {
    why: 'an instruction to block, delete, or stop using apps',
    pattern: /\b(you must|you have to|never open|stop using|delete (?:the|your) apps?|uninstall|(?:block|lock) (?:the|your) apps?)\b/i,
  },
];

/** A number, and the unit word right after it when it is a quantity ("40 minutes", "3 hours", "55%", "9 times"). */
const QUANTITY =
  /(\d+(?:[.,]\d+)?)(\s*(?:%|percent\b|min\w*|hours?\b|hrs?\b|times\b|openings?\b|visits?\b|sessions?\b))?/gi;

type Mention = { value: number; quantity: boolean; hours: boolean };

function numbersIn(text: string): Mention[] {
  return [...text.matchAll(QUANTITY)].map((m) => ({
    value: Number(m[1].replace(',', '.')),
    quantity: Boolean(m[2]),
    hours: /hours?|hrs?/i.test(m[2] ?? ''),
  }));
}

/** Numbers that come from the user's own facts. */
function factNumbers(facts: PlanFactsV1): Set<number> {
  const set = new Set<number>([facts.observedDays]);
  for (const key of FACT_KEYS) {
    const value = facts.metrics[key];
    if (value !== null) set.add(value);
  }
  for (const d of facts.days) [d.trackedMinutes, d.openings, d.focusMinutes].forEach((n) => set.add(n));
  for (const a of facts.apps) [a.avgMinutes, a.avgOpenings].forEach((n) => set.add(n));
  for (const w of facts.windows) set.add(w.avgMinutes);
  [facts.focus.sessions, facts.focus.completedSessions, facts.focus.minutes].forEach((n) => set.add(n));
  [facts.feedback.useful, facts.feedback.tooHard].forEach((n) => set.add(n));
  return set;
}

/** Every reason this plan must not be shown. An empty list means it may be. */
export function verifyPlanDraft(draft: PlanDraft, facts: PlanFactsV1, intensity: Intensity): string[] {
  const issues: string[] = [];
  const known = factNumbers(facts);
  const maxMinutes = INTENSITY_LIMITS[intensity].maxMinutes;

  const days = [...draft.days].sort((a, b) => a.day - b.day);
  if (days.length !== PLAN_DAYS || days.some((d, i) => d.day !== i + 1)) {
    issues.push('the plan must have exactly seven days numbered 1 to 7, once each');
  }

  const checkText = (label: string, text: string, extraAllowed: (n: number) => boolean) => {
    for (const rule of FORBIDDEN) {
      if (rule.pattern.test(text)) issues.push(`${label} uses ${rule.why}: "${text}"`);
    }
    for (const { value, quantity, hours } of numbersIn(text)) {
      // The facts are in minutes, so a number of hours can never be one of the user's numbers.
      if (hours) {
        issues.push(`${label} quotes ${value} hours; the user's numbers are in minutes, so use minutes: "${text}"`);
        continue;
      }
      // A bare small number ("day 3", "3 steps") is ordinary counting. A quantity must be the user's own number.
      const counting = !quantity && Number.isInteger(value) && value >= 1 && value <= PLAN_DAYS;
      if (!counting && !known.has(value) && !extraAllowed(value)) {
        issues.push(`${label} quotes ${value}, which is not one of the user's numbers: "${text}"`);
      }
    }
  };

  checkText('the summary', draft.summary, () => false);

  for (const day of days) {
    const label = `day ${day.day}`;
    const activity = activityById(day.activity.id);
    if (!activity) {
      issues.push(`${label} uses "${day.activity.id}", which is not in the activity list`);
    } else {
      const lowest = activity.minutes.min;
      const highest = Math.min(activity.minutes.max, maxMinutes);
      if (day.activity.minutes < lowest || day.activity.minutes > highest) {
        issues.push(
          `${label}: ${activity.id} must take between ${lowest} and ${highest} minutes at ${intensity} intensity, not ${day.activity.minutes}`,
        );
      }
      if (facts.feedback.tooHardActivityIds.includes(activity.id)) {
        issues.push(`${label} uses ${activity.id}, which the user marked "too hard" last time`);
      }
    }
    for (const key of day.cites) {
      if (facts.metrics[key as FactKey] === null || facts.metrics[key as FactKey] === undefined) {
        issues.push(`${label} cites "${key}", which has no value in the user's facts`);
      }
    }
    const minutes = day.activity.minutes;
    checkText(`${label} action`, day.action, (n) => n === minutes);
    checkText(`${label} reason`, day.why, (n) => n === minutes);
    checkText(`${label} easier fallback`, day.easierFallback, (n) => Number.isInteger(n) && n >= 1 && n <= minutes);
  }

  const ids = new Set(days.map((d) => d.activity.id));
  const kinds = new Set(days.map((d) => activityById(d.activity.id)?.kind).filter(Boolean));
  if (ids.size < 3) issues.push('the plan needs at least three different activities across the week');
  if (kinds.size < 2) issues.push('the plan needs activities of at least two different kinds across the week');

  return issues;
}

/** The value a cited fact shows, taken from the app's own facts (never from the model). */
export function citedValue(facts: PlanFactsV1, key: FactKey): number | null {
  return facts.metrics[key];
}
