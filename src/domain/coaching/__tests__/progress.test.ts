import { activityById } from '../../alternatives/catalog';
import { hashFacts, PlanV1 } from '../plan-schema';
import { editPlanDay, EDITED_REASON, minutesRange, planClock } from '../progress';
import { sampleFacts, samplePlanDraft } from './fixtures';

const DAY = 24 * 60 * 60 * 1000;
const at = (day: number, hour = 12) => new Date(2026, 9, day, hour, 0, 0).getTime();

const plan = (intensity: PlanV1['intensity'] = 'balanced'): PlanV1 => ({
  ...samplePlanDraft(),
  version: 1,
  intensity,
  generatedAt: at(12),
  model: 'test-model',
  factsHash: hashFacts(sampleFacts()),
});

describe('planClock', () => {
  const accepted = { status: 'active' as const, acceptedAt: at(12, 15), pausedAt: null };

  test('a draft or archived plan has no day', () => {
    expect(planClock({ status: 'draft', acceptedAt: null, pausedAt: null }, at(12))).toEqual({ state: 'draft' });
    expect(planClock({ ...accepted, status: 'archived' }, at(13))).toEqual({ state: 'archived' });
  });

  test('day 1 is the calendar day it was accepted, day 2 starts at midnight', () => {
    expect(planClock(accepted, at(12, 23))).toEqual({ state: 'running', day: 1 });
    expect(planClock(accepted, new Date(2026, 9, 13, 0, 5).getTime())).toEqual({ state: 'running', day: 2 });
    expect(planClock(accepted, at(18, 8))).toEqual({ state: 'running', day: 7 });
  });

  test('after day 7 the plan is finished', () => {
    expect(planClock(accepted, at(19, 8))).toEqual({ state: 'finished' });
    expect(planClock(accepted, at(30))).toEqual({ state: 'finished' });
  });

  test('a clock that jumps back never shows day 0', () => {
    expect(planClock(accepted, at(11))).toEqual({ state: 'running', day: 1 });
  });

  test('a paused plan is frozen on the day it was paused', () => {
    const paused = { status: 'paused' as const, acceptedAt: accepted.acceptedAt, pausedAt: at(14, 9) };
    expect(planClock(paused, at(14, 10))).toEqual({ state: 'paused', day: 3 });
    expect(planClock(paused, at(25))).toEqual({ state: 'paused', day: 3 });
  });

  test('the day count survives a change of clocks (daylight saving) in either direction', () => {
    const start = new Date(2026, 2, 28, 12).getTime(); // the evening before the spring-forward weekend in Europe
    const p = { status: 'active' as const, acceptedAt: start, pausedAt: null };
    expect(planClock(p, new Date(2026, 2, 29, 12).getTime())).toEqual({ state: 'running', day: 2 });
    expect(planClock(p, new Date(2026, 3, 3, 12).getTime())).toEqual({ state: 'running', day: 7 });
    expect(planClock(p, new Date(2026, 3, 4, 12).getTime())).toEqual({ state: 'finished' });
    expect(DAY).toBe(86_400_000);
  });
});

describe('minutesRange', () => {
  test('is the activity range capped by the intensity', () => {
    const walk = activityById('walk-block');
    expect(walk).toBeDefined();
    expect(minutesRange('read-classic', { intensity: 'gentle' })).toEqual({ min: 10, max: 20 });
    expect(minutesRange('read-classic', { intensity: 'balanced' })).toEqual({ min: 10, max: 35 });
    expect(minutesRange('read-classic', { intensity: 'challenging' })).toEqual({ min: 10, max: 60 });
  });

  test('an unknown activity has none', () => {
    expect(minutesRange('made-up', { intensity: 'balanced' })).toBeNull();
  });
});

describe('editPlanDay', () => {
  test('replaces the day with the chosen activity and drops the model’s reasoning', () => {
    const result = editPlanDay(plan(), 3, { activityId: 'read-classic', minutes: 25 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const day = result.plan.days.find((d) => d.day === 3);
    expect(day).toMatchObject({
      activity: { id: 'read-classic', minutes: 25 },
      action: activityById('read-classic')?.title,
      why: EDITED_REASON,
      edited: true,
    });
    // The other days are untouched and the result is still a valid stored plan.
    expect(result.plan.days.filter((d) => d.day !== 3)).toEqual(plan().days.filter((d) => d.day !== 3));
    expect(PlanV1.safeParse(result.plan).success).toBe(true);
  });

  test('refuses an activity that is not on the list', () => {
    expect(editPlanDay(plan(), 1, { activityId: 'bungee', minutes: 15 })).toEqual({
      ok: false,
      reason: 'That activity is not on the list.',
    });
  });

  test('refuses minutes outside the activity or the intensity, including fractions', () => {
    for (const minutes of [1, 9, 36, 200, 12.5]) {
      expect(editPlanDay(plan('balanced'), 1, { activityId: 'read-classic', minutes }).ok).toBe(false);
    }
    expect(editPlanDay(plan('gentle'), 1, { activityId: 'read-classic', minutes: 30 }).ok).toBe(false);
    expect(editPlanDay(plan('challenging'), 1, { activityId: 'read-classic', minutes: 30 }).ok).toBe(true);
  });

  test('refuses a day that is not in the plan', () => {
    expect(editPlanDay(plan(), 8, { activityId: 'read-classic', minutes: 15 }).ok).toBe(false);
  });

  test('the user may pick the same thing all week: it is their plan', () => {
    let current = plan();
    for (let d = 1; d <= 7; d++) {
      const result = editPlanDay(current, d, { activityId: 'rest-stretch', minutes: 10 });
      expect(result.ok).toBe(true);
      if (result.ok) current = result.plan;
    }
    expect(current.days.every((d) => d.edited)).toBe(true);
  });
});
