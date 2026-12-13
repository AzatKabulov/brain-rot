/**
 * The seven-day plan (PRODUCT_SPEC §5.9): what the page shows, asking the plan writer, and the user's actions on a plan.
 *
 * The app builds every fact; the writer only chooses catalog activities and cites facts by key. Whatever comes back is
 * checked again here, and nothing that fails the checks is ever saved or shown.
 */
import { getPreferences, writeLog } from '../data/repos/basics';
import { dateStart } from '../domain/insights/rollup';
import {
  activatePlan,
  archivePlan,
  feedbackSummary,
  getPlan,
  insertPlan,
  listFeedback,
  listPlans,
  pausePlanRow,
  restartPlan,
  resumePlanRow,
  saveFeedback,
  updatePlanContent,
  type PlanFeedback,
  type StoredPlan,
} from '../data/repos/plans';
import { buildFacts } from '../domain/coaching/facts';
import {
  DAILY_PLAN_LIMIT,
  hashFacts,
  PlanV1,
  type FeedbackRating,
  type Intensity,
  type PlanFactsV1,
} from '../domain/coaching/plan-schema';
import { editPlanDay, planClock, type EditResult, type PlanClock } from '../domain/coaching/progress';
import { verifyPlanDraft } from '../domain/coaching/verify';
import { localDateOf } from '../domain/rewards/coins';
import { newId } from '../lib/id';
import { accountInfo } from './account';
import { collectDays, intervalsFor } from './insights';
import { PlanError } from './planError';
import type { Deps } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How many days back the facts look for fully observed ones. */
const FACT_WINDOW_DAYS = 14;

export type PlanReadiness =
  /** No phone is reporting usage (an iPhone with no linked Android phone). */
  | { kind: 'no-source' }
  /** Fewer than seven fully observed days so far. */
  | { kind: 'gathering'; observedDays: number; needed: number }
  | { kind: 'ready'; facts: PlanFactsV1 };

/** The facts a plan would be made from, or how far away they are. Nothing is sent. */
export async function planReadiness(deps: Deps, names: ReadonlyMap<string, string>): Promise<PlanReadiness> {
  const now = deps.now();
  const yesterday = localDateOf(dateStart(localDateOf(now)) - 12 * 60 * 60 * 1000);
  const collected = await collectDays(deps, yesterday, FACT_WINDOW_DAYS);
  if (!collected) return { kind: 'no-source' };
  const built = buildFacts({
    days: collected.stats,
    appRows: collected.rows,
    intervals: await intervalsFor(deps, collected.usage, collected.dates),
    names,
    feedback: await feedbackSummary(deps.db, now),
  });
  return built.ok
    ? { kind: 'ready', facts: built.facts }
    : { kind: 'gathering', observedDays: built.observedDays, needed: built.needed };
}

export type PlanPage = {
  readiness: PlanReadiness;
  /** The user agreed to send their facts to the plan writer. */
  sharing: boolean;
  intensity: Intensity;
  configured: boolean;
  signedIn: boolean;
  /** A new plan waiting to be accepted or discarded. */
  draft: StoredPlan | null;
  /** The accepted plan (running, paused, or finished). */
  running: StoredPlan | null;
  /** Where the accepted plan is, or null when there is none. */
  clock: PlanClock | null;
  /** Feedback on the accepted plan's days. */
  feedback: PlanFeedback[];
  /** Plans made in the last 24 hours, against the daily limit of `DAILY_PLAN_LIMIT`. */
  madeToday: number;
};

export async function loadPlanPage(deps: Deps, names: ReadonlyMap<string, string>): Promise<PlanPage> {
  const { db } = deps;
  const now = deps.now();
  const prefs = await getPreferences(db);
  const account = await accountInfo(deps);
  const plans = await listPlans(db, 50);
  const running = plans.find((p) => p.status === 'active' || p.status === 'paused') ?? null;
  return {
    readiness: await planReadiness(deps, names),
    sharing: prefs.aiSharing,
    intensity: prefs.coachIntensity,
    configured: account.configured,
    signedIn: account.signedIn,
    draft: plans.find((p) => p.status === 'draft') ?? null,
    running,
    clock: running ? planClock(running, now) : null,
    feedback: running ? await listFeedback(db, running.id) : [],
    madeToday: plans.filter((p) => p.createdAt > now - DAY_MS).length,
  };
}

/**
 * Makes a plan. Throws a `PlanError` when it cannot: sharing is off, nobody is signed in, history is short, the server
 * is unreachable, the daily limit is reached, or the writer's answer did not pass the checks.
 */
export async function generatePlan(deps: Deps, names: ReadonlyMap<string, string>): Promise<StoredPlan> {
  const { db } = deps;
  const prefs = await getPreferences(db);
  if (!prefs.aiSharing) throw new PlanError('sharing_off');
  const account = deps.account;
  if (!account?.configured || !(await accountInfo(deps)).signedIn) throw new PlanError('not_available');

  const readiness = await planReadiness(deps, names);
  if (readiness.kind !== 'ready') throw new PlanError('insufficient_history');
  const { facts } = readiness;
  const intensity = prefs.coachIntensity;

  let raw: unknown;
  try {
    raw = await account.generatePlan({ facts, intensity });
  } catch (error) {
    const failure = error instanceof PlanError ? error : new PlanError('provider_unavailable');
    await writeLog(db, deps.now(), 'warn', 'plan', `generation failed: ${failure.kind}`);
    throw failure;
  }

  const parsed = PlanV1.safeParse(raw);
  const issues = parsed.success
    ? [
        ...(parsed.data.factsHash === hashFacts(facts) ? [] : ['the plan was made from different facts']),
        ...(parsed.data.intensity === intensity ? [] : ['the plan has a different intensity']),
        ...verifyPlanDraft(parsed.data, facts, intensity),
      ]
    : ['the plan does not match the contract'];
  if (!parsed.success || issues.length > 0) {
    await writeLog(db, deps.now(), 'warn', 'plan', 'rejected a plan that failed the app’s checks', { issues: issues.slice(0, 5) });
    throw new PlanError('invalid_output');
  }

  const now = deps.now();
  // A draft that was never accepted is replaced: the newest plan is the one on the page.
  for (const old of (await listPlans(db, 50)).filter((p) => p.status === 'draft')) await archivePlan(db, old.id, now);
  const stored: StoredPlan = {
    id: newId('plan'),
    createdAt: now,
    plan: parsed.data,
    facts,
    status: 'draft',
    acceptedAt: null,
    pausedAt: null,
    updatedAt: now,
  };
  await insertPlan(db, stored);
  await writeLog(db, now, 'info', 'plan', 'generated', { intensity, model: parsed.data.model });
  return stored;
}

/** Whether another plan may be asked for now, going by the plans this account made in the last 24 hours. */
export const planQuotaLeft = (madeToday: number) => Math.max(0, DAILY_PLAN_LIMIT - madeToday);

export async function acceptPlan(deps: Deps, id: string): Promise<void> {
  await activatePlan(deps.db, id, deps.now());
}

/** Drops a draft without using it. The plan stays in history. */
export async function discardPlan(deps: Deps, id: string): Promise<void> {
  await archivePlan(deps.db, id, deps.now());
}

export async function pausePlan(deps: Deps, id: string): Promise<void> {
  await pausePlanRow(deps.db, id, deps.now());
}

export async function resumePlan(deps: Deps, id: string): Promise<void> {
  await resumePlanRow(deps.db, id, deps.now());
}

/** Runs the same plan again from day 1. */
export async function repeatPlan(deps: Deps, id: string): Promise<void> {
  await restartPlan(deps.db, id, deps.now());
}

export async function editDay(
  deps: Deps,
  id: string,
  day: number,
  change: { activityId: string; minutes: number },
): Promise<EditResult> {
  const stored = await getPlan(deps.db, id);
  if (!stored) return { ok: false, reason: 'That plan is no longer here.' };
  const result = editPlanDay(stored.plan, day, change);
  if (result.ok) await updatePlanContent(deps.db, id, result.plan, deps.now());
  return result;
}

/** One rating per day; rating again replaces it. */
export async function rateDay(deps: Deps, id: string, day: number, rating: FeedbackRating): Promise<void> {
  await saveFeedback(deps.db, id, day, rating, null, deps.now());
}
