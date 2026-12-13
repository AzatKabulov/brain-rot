/**
 * Where a saved plan is in its seven days, and what editing a day does. Pure TypeScript.
 *
 * Day 1 is the local calendar day the plan was accepted. Pausing stops the clock; resuming moves the start forward by
 * the time spent paused (the repository does that), so no day is lost. Nothing here scores the user: a day passing
 * without the activity is just a day.
 */
import { activityById } from '../alternatives/catalog';
import { dateStart } from '../insights/rollup';
import { localDateOf } from '../rewards/coins';
import { INTENSITY_LIMITS, PLAN_DAYS, PlanV1 } from './plan-schema';

export type PlanStatus = 'draft' | 'active' | 'paused' | 'archived';

export type PlanClock =
  /** Not accepted yet. */
  | { state: 'draft' }
  /** Running: today is day `day` of seven. */
  | { state: 'running'; day: number }
  /** Paused on day `day`. */
  | { state: 'paused'; day: number }
  /** All seven days have passed. */
  | { state: 'finished' }
  | { state: 'archived' };

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole local calendar days from `fromMs` to `toMs` (daylight saving does not shift the count). */
function calendarDaysBetween(fromMs: number, toMs: number): number {
  return Math.round((dateStart(localDateOf(toMs)) - dateStart(localDateOf(fromMs))) / DAY_MS);
}

export function planClock(
  plan: { status: PlanStatus; acceptedAt: number | null; pausedAt: number | null },
  now: number,
): PlanClock {
  if (plan.status === 'archived') return { state: 'archived' };
  if (plan.status === 'draft' || plan.acceptedAt === null) return { state: 'draft' };
  const at = plan.status === 'paused' && plan.pausedAt !== null ? plan.pausedAt : now;
  const day = Math.max(0, calendarDaysBetween(plan.acceptedAt, at)) + 1;
  if (plan.status === 'paused') return { state: 'paused', day: Math.min(day, PLAN_DAYS) };
  return day > PLAN_DAYS ? { state: 'finished' } : { state: 'running', day };
}

/** The minutes a day of this activity may take at this intensity, or null for an unknown activity. */
export function minutesRange(activityId: string, plan: Pick<PlanV1, 'intensity'>): { min: number; max: number } | null {
  const activity = activityById(activityId);
  if (!activity) return null;
  const max = Math.min(activity.minutes.max, INTENSITY_LIMITS[plan.intensity].maxMinutes);
  return { min: activity.minutes.min, max: Math.max(activity.minutes.min, max) };
}

/** What a day says once the user has changed it: the model's reasoning no longer applies, so it is not shown. */
export const EDITED_REASON = 'You chose this one yourself.';
const EDITED_FALLBACK = 'Do just the first few minutes, or half of it.';

export type EditResult = { ok: true; plan: PlanV1 } | { ok: false; reason: string };

/**
 * Replaces one day's activity and minutes with the user's own choice. The activity must be on the list and the minutes
 * within what it allows at the plan's intensity; beyond that it is their plan, so variety and earlier "too hard"
 * ratings are not enforced. The day's wording comes from the catalog, never from free text.
 */
export function editPlanDay(plan: PlanV1, day: number, change: { activityId: string; minutes: number }): EditResult {
  const activity = activityById(change.activityId);
  if (!activity) return { ok: false, reason: 'That activity is not on the list.' };
  const range = minutesRange(change.activityId, plan);
  if (!range || !Number.isInteger(change.minutes) || change.minutes < range.min || change.minutes > range.max) {
    return { ok: false, reason: `${activity.title} takes ${range?.min}–${range?.max} minutes at this intensity.` };
  }
  if (!plan.days.some((d) => d.day === day)) return { ok: false, reason: 'That day is not in the plan.' };

  const parsed = PlanV1.safeParse({
    ...plan,
    days: plan.days.map((d) =>
      d.day === day
        ? {
            ...d,
            action: activity.title,
            activity: { id: activity.id, minutes: change.minutes },
            why: EDITED_REASON,
            easierFallback: EDITED_FALLBACK,
            edited: true,
          }
        : d,
    ),
  });
  return parsed.success ? { ok: true, plan: parsed.data } : { ok: false, reason: 'That change does not fit the plan.' };
}
