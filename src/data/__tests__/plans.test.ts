import { sampleFacts, samplePlanDraft } from '../../domain/coaching/__tests__/fixtures';
import { hashFacts, type PlanV1 } from '../../domain/coaching/plan-schema';
import { BUILTIN_ROUTINES } from '../../domain/focus/routines';
import { startSession } from '../../domain/focus/session';
import { migrate, SCHEMA_VERSION, SYNCED_PREFERENCES } from '../migrations';
import { getPreferences, setMeta, setPreferences } from '../repos/basics';
import { saveSession } from '../repos/focus';
import {
  activatePlan,
  archivePlan,
  currentPlan,
  feedbackSummary,
  getPlan,
  insertPlan,
  listFeedback,
  listPlans,
  pausePlanRow,
  resumePlanRow,
  saveFeedback,
  updatePlanContent,
  type StoredPlan,
} from '../repos/plans';
import { clearOutbox, enqueueAll, outboxSize, setSyncEnabled } from '../repos/sync';
import { createTestDb, type TestDb } from './nodeDb';

const SELF = 'dev-self';
const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date(2026, 9, 12, 10, 0, 0).getTime();

let db: TestDb;
afterEach(() => db.close());

const plan = (over: Partial<PlanV1> = {}): PlanV1 => ({
  ...samplePlanDraft(),
  version: 1,
  intensity: 'balanced',
  generatedAt: T0,
  model: 'openai/gpt-oss-20b',
  factsHash: hashFacts(sampleFacts()),
  ...over,
});

const stored = (id: string, over: Partial<StoredPlan> = {}): StoredPlan => ({
  id,
  createdAt: T0,
  plan: plan(),
  facts: sampleFacts(),
  status: 'draft',
  acceptedAt: null,
  pausedAt: null,
  updatedAt: T0,
  ...over,
});

const queued = async () =>
  (await db.all<{ tbl: string; pk: string }>('SELECT tbl, pk FROM outbox ORDER BY tbl, pk')).map(
    (r) => `${r.tbl}:${r.pk}`,
  );

describe('upgrading from schema 2', () => {
  test('keeps data, adds the plan tables and focus time, and starts syncing the two new settings', async () => {
    db = await createTestDb(2);
    expect((await db.get<{ user_version: number }>('PRAGMA user_version'))?.user_version).toBe(2);
    await setMeta(db, 'device_id', SELF);
    // Raw SQL: the repository already writes focus_ms, which this old database does not have yet.
    await db.run(
      `INSERT INTO focus_session (id, device_id, routine_json, started_at, blocks_json, breaks_json, basis, settled_at)
       VALUES ('s1', ?, '{}', ?, '[]', '[]', 'observed', ?)`,
      [SELF, T0, T0 + 1],
    );
    await db.run(`INSERT INTO preference (key, value_json, updated_at) VALUES ('name', '"Pip"', ?)`, [T0]);

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(3);
    expect(await db.get('SELECT settled_at, focus_ms FROM focus_session WHERE id = ?', ['s1'])).toEqual({
      settled_at: T0 + 1,
      focus_ms: null,
    });
    expect((await getPreferences(db)).name).toBe('Pip');
    expect(await db.get('SELECT COUNT(*) AS n FROM plan')).toEqual({ n: 0 });
    expect(await db.get('SELECT COUNT(*) AS n FROM plan_feedback')).toEqual({ n: 0 });

    // The settings trigger was rebuilt: the new settings now queue, the setup flag still does not.
    await setSyncEnabled(db, true);
    await setPreferences(db, { aiSharing: true, coachIntensity: 'gentle', onboarded: true }, T0 + 2);
    expect(await queued()).toEqual(['preference:aiSharing', 'preference:coachIntensity']);
  });

  test('the new settings default to private and balanced', async () => {
    db = await createTestDb();
    expect(await getPreferences(db)).toMatchObject({ aiSharing: false, coachIntensity: 'balanced' });
    expect([...SYNCED_PREFERENCES]).toEqual(['name', 'reminders', 'motion', 'aiSharing', 'coachIntensity']);
  });
});

describe('plans in the upload queue', () => {
  test('a guest queues nothing; a linked phone queues plans, feedback, and focus time', async () => {
    db = await createTestDb();
    await setMeta(db, 'device_id', SELF);
    await insertPlan(db, stored('guest-plan'));
    await saveFeedback(db, 'guest-plan', 2, 'useful', null, T0);
    expect(await outboxSize(db)).toBe(0);

    await setSyncEnabled(db, true);
    await insertPlan(db, stored('p1'));
    await saveFeedback(db, 'p1', 3, 'too_hard', 'long day', T0);
    await saveSession(db, SELF, {
      ...startSession({ id: 's2', routine: BUILTIN_ROUTINES[0], now: T0, basis: 'observed' }),
      focusMs: 25 * 60_000,
    });
    expect(await queued()).toEqual(['focus_session:s2', 'plan:p1', 'plan_feedback:p1:3']);
  });

  test('linking queues exactly what the triggers would have', async () => {
    db = await createTestDb();
    await setMeta(db, 'device_id', SELF);
    await setSyncEnabled(db, true);
    await insertPlan(db, stored('p1', { status: 'active', acceptedAt: T0 }));
    await insertPlan(db, stored('p2', { createdAt: T0 - DAY }));
    await saveFeedback(db, 'p1', 1, 'useful', null, T0);
    await saveFeedback(db, 'p1', 2, 'too_hard', null, T0);
    const byTriggers = await queued();
    await clearOutbox(db);
    await enqueueAll(db, SELF);
    expect(await queued()).toEqual(byTriggers);
    expect(byTriggers).toEqual(['plan:p1', 'plan:p2', 'plan_feedback:p1:1', 'plan_feedback:p1:2']);
  });
});

describe('the plan repository', () => {
  test('a plan round-trips with its facts, and a damaged one is skipped instead of shown', async () => {
    db = await createTestDb();
    await insertPlan(db, stored('ok'));
    expect(await getPlan(db, 'ok')).toEqual(stored('ok'));
    await db.run(`UPDATE plan SET plan_json = '{"days":[]}' WHERE id = 'ok'`);
    expect(await getPlan(db, 'ok')).toBeNull();
    await db.run(`UPDATE plan SET plan_json = 'not json' WHERE id = 'ok'`);
    expect(await listPlans(db)).toEqual([]);
  });

  test('only one plan is in use: accepting one archives the others', async () => {
    db = await createTestDb();
    await insertPlan(db, stored('a', { createdAt: T0 - 2 * DAY }));
    await activatePlan(db, 'a', T0);
    await insertPlan(db, stored('b', { createdAt: T0 - DAY }));
    await insertPlan(db, stored('c'));
    expect((await currentPlan(db))?.id).toBe('a'); // the active plan wins over newer drafts
    await activatePlan(db, 'c', T0 + 1000);
    const byId = Object.fromEntries((await listPlans(db)).map((p) => [p.id, p.status]));
    expect(byId).toEqual({ a: 'archived', b: 'archived', c: 'active' });
    expect((await getPlan(db, 'c'))?.acceptedAt).toBe(T0 + 1000);
    expect((await currentPlan(db))?.id).toBe('c');
  });

  test('with nothing active, the page shows the newest draft; archived plans are history only', async () => {
    db = await createTestDb();
    await insertPlan(db, stored('old', { createdAt: T0 - DAY }));
    await insertPlan(db, stored('new'));
    expect((await currentPlan(db))?.id).toBe('new');
    await archivePlan(db, 'new', T0 + 1);
    expect((await currentPlan(db))?.id).toBe('old');
    await archivePlan(db, 'old', T0 + 1);
    expect(await currentPlan(db)).toBeNull();
  });

  test('pausing freezes the days, and resuming shifts the start by the time it was paused', async () => {
    db = await createTestDb();
    await insertPlan(db, stored('p'));
    await activatePlan(db, 'p', T0); // day 1 begins at T0
    await pausePlanRow(db, 'p', T0 + 2 * DAY);
    expect(await getPlan(db, 'p')).toMatchObject({ status: 'paused', pausedAt: T0 + 2 * DAY, acceptedAt: T0 });
    await resumePlanRow(db, 'p', T0 + 5 * DAY); // paused for three days
    expect(await getPlan(db, 'p')).toMatchObject({ status: 'active', pausedAt: null, acceptedAt: T0 + 3 * DAY });
    await resumePlanRow(db, 'p', T0 + 6 * DAY); // not paused: nothing happens
    expect((await getPlan(db, 'p'))?.acceptedAt).toBe(T0 + 3 * DAY);
  });

  test('editing replaces the content and keeps the status', async () => {
    db = await createTestDb();
    await insertPlan(db, stored('p'));
    await activatePlan(db, 'p', T0);
    const edited = plan();
    edited.days[0].action = 'Read a chapter instead';
    await updatePlanContent(db, 'p', edited, T0 + 5);
    expect(await getPlan(db, 'p')).toMatchObject({ status: 'active', updatedAt: T0 + 5 });
    expect((await getPlan(db, 'p'))?.plan.days[0].action).toBe('Read a chapter instead');
  });

  test('feedback is one rating per day and can be changed', async () => {
    db = await createTestDb();
    await insertPlan(db, stored('p'));
    await saveFeedback(db, 'p', 2, 'useful', null, T0);
    await saveFeedback(db, 'p', 2, 'too_hard', 'ran out of time', T0 + 1);
    await saveFeedback(db, 'p', 5, 'useful', null, T0 + 2);
    expect(await listFeedback(db, 'p')).toEqual([
      { planId: 'p', day: 2, rating: 'too_hard', note: 'ran out of time', updatedAt: T0 + 1 },
      { planId: 'p', day: 5, rating: 'useful', note: null, updatedAt: T0 + 2 },
    ]);
  });

  test('the feedback summary counts ratings and names the activities that were too hard', async () => {
    db = await createTestDb();
    await insertPlan(db, stored('p'));
    await saveFeedback(db, 'p', 1, 'useful', null, T0);
    await saveFeedback(db, 'p', 2, 'too_hard', null, T0); // day 2 is walk-block
    await saveFeedback(db, 'p', 5, 'too_hard', null, T0); // day 5 is code-fcc
    await saveFeedback(db, 'p', 6, 'useful', null, T0);
    expect(await feedbackSummary(db, T0 + DAY)).toEqual({
      useful: 2,
      tooHard: 2,
      tooHardActivityIds: ['walk-block', 'code-fcc'],
    });
  });

  test('feedback on plans older than 60 days no longer counts', async () => {
    db = await createTestDb();
    await insertPlan(db, stored('ancient', { createdAt: T0 - 90 * DAY }));
    await saveFeedback(db, 'ancient', 2, 'too_hard', null, T0 - 89 * DAY);
    expect(await feedbackSummary(db, T0)).toEqual({ useful: 0, tooHard: 0, tooHardActivityIds: [] });
  });
});
