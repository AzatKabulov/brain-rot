import { setPreferences } from '../../data/repos/basics';
import { listPlans } from '../../data/repos/plans';
import { setSyncEnabled } from '../../data/repos/sync';
import { hashFacts, PlanV1, type Intensity, type PlanRequest } from '../../domain/coaching/plan-schema';
import { samplePlanDraft } from '../../domain/coaching/__tests__/fixtures';
import { ingest } from '../ingest';
import { focusByDay, loadInsights } from '../insights';
import {
  acceptPlan,
  discardPlan,
  editDay,
  generatePlan,
  loadPlanPage,
  pausePlan,
  planReadiness,
  rateDay,
  repeatPlan,
  resumePlan,
} from '../plan';
import { PlanError, planErrorMessage } from '../planError';
import { endFocus, startFocus } from '../focus';
import { BUILTIN_ROUTINES } from '../../domain/focus/routines';
import {
  dayStart,
  ev,
  harness,
  HOUR,
  MIN,
  StubAccount,
  typicalDay,
  type Harness,
} from './testing';

const NAMES = new Map<string, string>();

/** A plan the writer could plausibly return: valid, varied, and quoting none of the user's numbers. */
function plainPlan(request: PlanRequest, over: Partial<PlanV1> = {}): PlanV1 {
  const draft = samplePlanDraft();
  return {
    summary: 'A calm week of small swaps, built around the apps you open most often.',
    days: draft.days.map((d) => ({
      ...d,
      action: d.action,
      why: 'Your tracked apps take a steady share of the day, so this is an easy swap.',
      cites: ['avg_tracked_minutes'],
    })),
    version: 1,
    intensity: request.intensity,
    generatedAt: Date.now(),
    model: 'test-model',
    factsHash: hashFacts(request.facts),
    ...over,
  };
}

type Phone = Harness & { account: StubAccount };

/** An Android phone tracking since the start of day 0, with `days` ordinary days of use already read. */
async function phoneWith(days: number, { linked = true, sharing = true }: { linked?: boolean; sharing?: boolean } = {}) {
  const h = await harness(dayStart(0));
  const account = new StubAccount();
  h.deps.account = account;
  h.source.add(ev(dayStart(0), 'screen_non_interactive'));
  for (let d = 0; d < days; d++) h.source.add(...typicalDay(dayStart(d)));
  // The phone reads each day as it passes (events older than a few days are no longer available to read).
  for (let d = 1; d <= days; d++) {
    h.clock.now = dayStart(d);
    await ingest(h.deps);
  }
  h.clock.now = dayStart(days) + 10 * HOUR; // the morning after the last day
  await ingest(h.deps);
  if (linked) {
    await setSyncEnabled(h.db, true);
    await h.db.run(`INSERT OR REPLACE INTO meta (key, value) VALUES ('account_email', 'me@example.com')`);
  }
  if (sharing) await setPreferences(h.db, { aiSharing: true }, h.clock.now);
  return { ...h, account } as Phone;
}

describe('what the plan is made from', () => {
  test('days count only when they were observed in full: seven of them, none of them today', async () => {
    const p = await phoneWith(8);
    const readiness = await planReadiness(p.deps, NAMES);
    expect(readiness.kind).toBe('ready');
    if (readiness.kind !== 'ready') return;
    const { facts } = readiness;
    expect(facts.observedDays).toBe(7);
    expect(facts.days.map((d) => d.date)).toEqual([
      '2026-10-12',
      '2026-10-13',
      '2026-10-14',
      '2026-10-15',
      '2026-10-16',
      '2026-10-17',
      '2026-10-18',
    ]);
    // 15 + 3 + 40 minutes a day, in two apps
    expect(facts.metrics.avg_tracked_minutes).toBe(58);
    expect(facts.apps.map((a) => a.name)).toEqual(['TikTok', 'Instagram']);
    expect(JSON.stringify(facts)).not.toMatch(/com\.|musically/);
    p.db.close();
  });

  test('with fewer than seven observed days it says how many, and nothing is made up', async () => {
    const p = await phoneWith(4);
    expect(await planReadiness(p.deps, NAMES)).toEqual({ kind: 'gathering', observedDays: 4, needed: 7 });
    p.db.close();
  });

  test('a day the phone only half saw is left out instead of counted as quiet', async () => {
    const p = await phoneWith(7);
    expect((await planReadiness(p.deps, NAMES)).kind).toBe('ready');
    await p.db.run(
      `UPDATE daily_summary SET covered_ms = covered_ms / 3 WHERE package = '*' AND local_date = '2026-10-14'`,
    );
    expect(await planReadiness(p.deps, NAMES)).toEqual({ kind: 'gathering', observedDays: 6, needed: 7 });
    p.db.close();
  });

  test('an iPhone with no linked Android phone has nothing to base a plan on', async () => {
    const h = await harness(dayStart(0), { tracking: false });
    expect(await planReadiness(h.deps, NAMES)).toEqual({ kind: 'no-source' });
    h.db.close();
  });
});

describe('asking for a plan', () => {
  test('it needs the user’s yes, an account, and enough history, and sends nothing without them', async () => {
    const noShare = await phoneWith(8, { sharing: false });
    await expect(generatePlan(noShare.deps, NAMES)).rejects.toMatchObject({ kind: 'sharing_off' });
    expect(noShare.account.requests).toEqual([]);
    noShare.db.close();

    const unlinked = await phoneWith(8, { linked: false });
    await expect(generatePlan(unlinked.deps, NAMES)).rejects.toMatchObject({ kind: 'not_available' });
    unlinked.db.close();

    const noServer = await phoneWith(8);
    noServer.deps.account = null;
    await expect(generatePlan(noServer.deps, NAMES)).rejects.toMatchObject({ kind: 'not_available' });
    noServer.db.close();

    const early = await phoneWith(4);
    early.account.writer = async (r) => plainPlan(r);
    await expect(generatePlan(early.deps, NAMES)).rejects.toMatchObject({ kind: 'insufficient_history' });
    expect(early.account.requests).toEqual([]);
    early.db.close();
  });

  test('a good plan is saved as a draft with the facts it was made from, at the chosen intensity', async () => {
    const p = await phoneWith(8);
    await setPreferences(p.db, { coachIntensity: 'gentle' }, p.clock.now);
    p.account.writer = async (r) => plainPlan(r);
    // gentle caps a day at 20 minutes: the sample plan fits
    const stored = await generatePlan(p.deps, NAMES);
    expect(p.account.requests).toHaveLength(1);
    expect(p.account.requests[0].intensity).toBe('gentle');
    expect(stored).toMatchObject({ status: 'draft', acceptedAt: null });
    expect(stored.plan.factsHash).toBe(hashFacts(stored.facts));
    expect(stored.facts).toEqual(p.account.requests[0].facts);
    expect((await listPlans(p.db)).map((x) => x.id)).toEqual([stored.id]);
    p.db.close();
  });

  test.each([
    ['one that quotes a number that is not the user’s', (r: PlanRequest) => {
      const plan = plainPlan(r);
      plan.days[0].why = 'You spend 999 minutes in your tracked apps, so this helps.';
      return plan;
    }],
    ['one made from different facts', (r: PlanRequest) => plainPlan(r, { factsHash: '0123456789abcdef' })],
    ['one for a different intensity', (r: PlanRequest) => plainPlan(r, { intensity: 'challenging' })],
    ['one with an activity that is not on the list', (r: PlanRequest) => {
      const plan = plainPlan(r);
      plan.days[2].activity.id = 'skydiving';
      return plan;
    }],
    ['one with medical wording', (r: PlanRequest) => {
      const plan = plainPlan(r);
      plan.summary = 'A week to treat your scrolling addiction, one small step at a time.';
      return plan;
    }],
    ['something that is not a plan at all', () => ({ plan: 'nope' })],
  ])('%s is never saved or shown', async (_name, make) => {
    const p = await phoneWith(8);
    p.account.writer = async (r) => make(r);
    await expect(generatePlan(p.deps, NAMES)).rejects.toMatchObject({ kind: 'invalid_output' });
    expect(await listPlans(p.db)).toEqual([]);
    p.db.close();
  });

  test('the writer’s own failures come through as they are, and leave no plan behind', async () => {
    const p = await phoneWith(8);
    p.account.writer = async () => {
      throw new PlanError('quota_exceeded', 3 * 3600);
    };
    await expect(generatePlan(p.deps, NAMES)).rejects.toMatchObject({ kind: 'quota_exceeded', retryAfterSeconds: 10800 });
    p.account.writer = async () => {
      throw new Error('socket hang up');
    };
    await expect(generatePlan(p.deps, NAMES)).rejects.toMatchObject({ kind: 'provider_unavailable' });
    expect(await listPlans(p.db)).toEqual([]);
    p.db.close();
  });

  test('a new draft replaces an unaccepted one; the old one stays in history', async () => {
    const p = await phoneWith(8);
    p.account.writer = async (r) => plainPlan(r);
    const first = await generatePlan(p.deps, NAMES);
    const second = await generatePlan(p.deps, NAMES);
    const plans = await listPlans(p.db);
    expect(plans.find((x) => x.id === first.id)?.status).toBe('archived');
    expect(plans.find((x) => x.id === second.id)?.status).toBe('draft');
    expect((await loadPlanPage(p.deps, NAMES)).madeToday).toBe(2);
    p.db.close();
  });
});

describe('living with a plan', () => {
  async function withDraft() {
    const p = await phoneWith(8);
    p.account.writer = async (r) => plainPlan(r);
    const draft = await generatePlan(p.deps, NAMES);
    return { p, draft };
  }

  test('accept, follow the days, pause, resume, finish, and repeat', async () => {
    const { p, draft } = await withDraft();
    expect((await loadPlanPage(p.deps, NAMES)).draft?.id).toBe(draft.id);

    await acceptPlan(p.deps, draft.id);
    let page = await loadPlanPage(p.deps, NAMES);
    expect(page.draft).toBeNull();
    expect(page.running?.id).toBe(draft.id);
    expect(page.clock).toEqual({ state: 'running', day: 1 });

    p.clock.now += 2 * 24 * HOUR;
    expect((await loadPlanPage(p.deps, NAMES)).clock).toEqual({ state: 'running', day: 3 });

    await pausePlan(p.deps, draft.id);
    p.clock.now += 10 * 24 * HOUR;
    expect((await loadPlanPage(p.deps, NAMES)).clock).toEqual({ state: 'paused', day: 3 });

    await resumePlan(p.deps, draft.id); // ten days later: the plan carries on from day 3
    expect((await loadPlanPage(p.deps, NAMES)).clock).toEqual({ state: 'running', day: 3 });

    p.clock.now += 6 * 24 * HOUR;
    expect((await loadPlanPage(p.deps, NAMES)).clock).toEqual({ state: 'finished' });

    await repeatPlan(p.deps, draft.id);
    page = await loadPlanPage(p.deps, NAMES);
    expect(page.clock).toEqual({ state: 'running', day: 1 });
    p.db.close();
  });

  test('accepting a new plan archives the one in use', async () => {
    const { p, draft } = await withDraft();
    await acceptPlan(p.deps, draft.id);
    const next = await generatePlan(p.deps, NAMES);
    const page = await loadPlanPage(p.deps, NAMES);
    expect(page.running?.id).toBe(draft.id);
    expect(page.draft?.id).toBe(next.id);
    await acceptPlan(p.deps, next.id);
    const after = await loadPlanPage(p.deps, NAMES);
    expect(after.running?.id).toBe(next.id);
    expect((await listPlans(p.db)).find((x) => x.id === draft.id)?.status).toBe('archived');
    p.db.close();
  });

  test('discarding a draft keeps the plan in use', async () => {
    const { p, draft } = await withDraft();
    await acceptPlan(p.deps, draft.id);
    const next = await generatePlan(p.deps, NAMES);
    await discardPlan(p.deps, next.id);
    const page = await loadPlanPage(p.deps, NAMES);
    expect(page.draft).toBeNull();
    expect(page.running?.id).toBe(draft.id);
    p.db.close();
  });

  test('editing a day is checked, saved, and marked as the user’s own', async () => {
    const { p, draft } = await withDraft();
    const refused = await editDay(p.deps, draft.id, 2, { activityId: 'read-classic', minutes: 500 });
    expect(refused.ok).toBe(false);
    const done = await editDay(p.deps, draft.id, 2, { activityId: 'rest-stretch', minutes: 10 });
    expect(done.ok).toBe(true);
    const day = (await loadPlanPage(p.deps, NAMES)).draft?.plan.days.find((d) => d.day === 2);
    expect(day).toMatchObject({ activity: { id: 'rest-stretch', minutes: 10 }, edited: true });
    p.db.close();
  });

  test('feedback is kept per day, and "too hard" steers the next plan away from that activity', async () => {
    const { p, draft } = await withDraft();
    await acceptPlan(p.deps, draft.id);
    await rateDay(p.deps, draft.id, 1, 'useful');
    await rateDay(p.deps, draft.id, 2, 'too_hard');
    await rateDay(p.deps, draft.id, 2, 'useful');
    await rateDay(p.deps, draft.id, 5, 'too_hard');
    const page = await loadPlanPage(p.deps, NAMES);
    expect(page.feedback.map((f) => [f.day, f.rating])).toEqual([
      [1, 'useful'],
      [2, 'useful'],
      [5, 'too_hard'],
    ]);
    const readiness = await planReadiness(p.deps, NAMES);
    expect(readiness.kind === 'ready' && readiness.facts.feedback).toEqual({
      useful: 2,
      tooHard: 1,
      tooHardActivityIds: ['code-fcc'],
    });
    p.db.close();
  });
});

describe('insights', () => {
  test('a fortnight of days, a week against the week before, and averages from observed days only', async () => {
    const p = await phoneWith(14);
    const data = await loadInsights(p.deps);
    expect(data.available).toBe(true);
    if (!data.available) return;
    expect(data.days).toHaveLength(14);
    expect(data.today).toBe('2026-10-25');
    expect(data.days[13].date).toBe('2026-10-25');
    expect(data.days[13].complete).toBe(false); // today is never complete
    expect(data.thisWeek.completeDays).toBe(6);
    expect(data.previousWeek.completeDays).toBe(7);
    expect(data.comparison).toMatchObject({ kind: 'enough', direction: 'same' });
    expect(data.comparisonText).toBe('About the same as the week before.');
    expect(data.apps.map((a) => [a.packageName, Math.round(a.avgMs / MIN)])).toEqual([
      ['com.zhiliaoapp.musically', 55],
      ['com.instagram.android', 3],
    ]);
    expect(data.windows?.map((w) => [w.window, Math.round(w.avgMs / MIN)])).toEqual([
      ['morning', 15],
      ['afternoon', 3],
      ['evening', 40],
      ['late_night', 0],
    ]);
    p.db.close();
  });

  test('when the previous week was not observed there is no comparison, only an honest message', async () => {
    const p = await phoneWith(8);
    const data = await loadInsights(p.deps);
    if (!data.available) throw new Error('expected data');
    expect(data.comparison.kind).toBe('not-enough');
    expect(data.comparisonText).toMatch(/Not enough fully observed days yet/);
    p.db.close();
  });

  test('an iPhone with nobody reporting has no insights', async () => {
    const h = await harness(dayStart(0), { tracking: false });
    expect(await loadInsights(h.deps)).toEqual({ available: false });
    h.db.close();
  });

  test('focus time counts the minutes spent away from tracked apps, by day, and skips unsettled sessions', async () => {
    const p = await phoneWith(8);
    const started = await startFocus(p.deps, BUILTIN_ROUTINES[0], null);
    expect(started.id).toBeTruthy();
    p.clock.now += 25 * MIN;
    await endFocus(p.deps, started.id);
    const data = await loadInsights(p.deps);
    if (!data.available) throw new Error('expected data');
    const today = data.days[data.days.length - 1];
    expect(today.sessions).toBe(1);
    expect(today.focusMs).toBeGreaterThan(0);
    expect(focusByDay([])).toEqual([]);
    p.db.close();
  });
});

test('every failure has words for the user, and none of them blames the user', () => {
  const kinds = [
    'invalid_request',
    'unauthorized',
    'insufficient_history',
    'quota_exceeded',
    'provider_unavailable',
    'invalid_output',
    'offline',
    'not_available',
    'sharing_off',
  ] as const;
  for (const kind of kinds) {
    const message = planErrorMessage(new PlanError(kind));
    expect(message.length).toBeGreaterThan(20);
    expect(message).not.toMatch(/your fault|you failed|lazy/i);
  }
  expect(planErrorMessage(new PlanError('quota_exceeded', 3 * 3600 + 10))).toBe(
    'You have made all 5 plans for today. You can make another in about 4 hours.',
  );
  expect(planErrorMessage(new Error('boom'))).toMatch(/Something went wrong/);
  const _intensity: Intensity = 'balanced';
  expect(_intensity).toBe('balanced');
});
