import type { PlanDay, PlanDraft, PlanFactsV1 } from './plan-schema';

/**
 * A week of SAMPLE facts shaped as the app builds them, and a plan that passes every check. Used by tests and by the
 * plan design page (/dev/plan), where it is labelled as sample data. It is never anyone's usage.
 */
export function sampleFacts(overrides: Partial<PlanFactsV1> = {}): PlanFactsV1 {
  return {
    version: 1,
    observedDays: 7,
    days: [
      { date: '2026-10-04', trackedMinutes: 80, openings: 18, focusMinutes: 0 },
      { date: '2026-10-05', trackedMinutes: 110, openings: 25, focusMinutes: 25 },
      { date: '2026-10-06', trackedMinutes: 90, openings: 21, focusMinutes: 0 },
      { date: '2026-10-07', trackedMinutes: 100, openings: 24, focusMinutes: 25 },
      { date: '2026-10-08', trackedMinutes: 85, openings: 20, focusMinutes: 0 },
      { date: '2026-10-09', trackedMinutes: 105, openings: 23, focusMinutes: 20 },
      { date: '2026-10-10', trackedMinutes: 95, openings: 23, focusMinutes: 0 },
    ],
    metrics: {
      avg_tracked_minutes: 95,
      avg_openings: 22,
      avg_visits: 38,
      top_app_minutes: 48,
      top_app_share_percent: 51,
      peak_window_minutes: 40,
      late_night_minutes: 12,
      focus_sessions: 3,
      focus_minutes: 70,
      observed_days: 7,
    },
    apps: [
      { name: 'Instagram', avgMinutes: 48, avgOpenings: 12 },
      { name: 'TikTok', avgMinutes: 30, avgOpenings: 6 },
      { name: 'YouTube', avgMinutes: 17, avgOpenings: 4 },
    ],
    windows: [
      { window: 'morning', avgMinutes: 15 },
      { window: 'afternoon', avgMinutes: 25 },
      { window: 'evening', avgMinutes: 40 },
      { window: 'late_night', avgMinutes: 12 },
    ],
    focus: { sessions: 3, completedSessions: 2, minutes: 70 },
    feedback: { useful: 0, tooHard: 0, tooHardActivityIds: [] },
    ...overrides,
  };
}

const day = (n: number, extra: Partial<PlanDay> & Pick<PlanDay, 'activity'>): PlanDay => ({
  day: n,
  action: 'Try this before you open anything else',
  why: 'Your evenings are the busiest part of the day, at 40 minutes.',
  cites: ['peak_window_minutes'],
  easierFallback: 'Do just a little of it instead',
  ...extra,
});

/** A valid balanced plan: seven days, several activities and kinds, only the user's own numbers. */
export function samplePlanDraft(): PlanDraft {
  return {
    summary: 'A gentle week of small swaps for your busiest hours, starting with your evenings.',
    days: [
      day(1, { action: 'Read a few pages before opening your top app', activity: { id: 'read-classic', minutes: 15 } }),
      day(2, {
        action: 'Take a short walk when you notice your first opening',
        why: 'You open your tracked apps about 22 times a day, so a walk is an easy swap.',
        cites: ['avg_openings'],
        activity: { id: 'walk-block', minutes: 15 },
      }),
      day(3, { action: 'Do one short lesson in the evening', activity: { id: 'learn-khan', minutes: 15 } }),
      day(4, {
        action: 'Stretch slowly after lunch',
        why: 'About 25 minutes of your afternoon goes to tracked apps, so a stretch fits.',
        cites: ['avg_tracked_minutes'],
        activity: { id: 'rest-stretch', minutes: 10 },
      }),
      day(5, { action: 'Solve one small coding exercise', activity: { id: 'code-fcc', minutes: 20 } }),
      day(6, {
        action: 'Make a tune before you scroll',
        why: 'Your top app takes 48 minutes a day, which is the biggest slice of your time.',
        cites: ['top_app_minutes'],
        activity: { id: 'music-lab', minutes: 15 },
      }),
      day(7, {
        action: 'Practice a language for a few minutes',
        why: 'You did 3 focus sessions this week, so a small round keeps that going.',
        cites: ['focus_sessions'],
        activity: { id: 'learn-language', minutes: 10 },
      }),
    ],
  };
}
