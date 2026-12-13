/**
 * SAMPLE plan pages for looking at the plan screen in each of its states: the design page (/dev/plan) and the
 * accessibility tests use it. None of it is anyone's usage, and it is never stored or sent.
 */
import type { StoredPlan } from '../../data/repos/plans';
import { hashFacts, type PlanV1 } from '../../domain/coaching/plan-schema';
import { planClock } from '../../domain/coaching/progress';
import { sampleFacts, samplePlanDraft } from '../../domain/coaching/sample';
import type { PlanPage } from '../../services/plan';
import { PlanError, planErrorMessage } from '../../services/planError';

const DAY = 24 * 60 * 60 * 1000;

/** The sample's clock, fixed when the module loads, so what you look at holds still. */
export const SAMPLE_NOW = Date.now();
const FACTS = sampleFacts();

export const SAMPLE_PLAN: PlanV1 = {
  ...samplePlanDraft(),
  version: 1,
  intensity: 'balanced',
  generatedAt: SAMPLE_NOW,
  model: 'openai/gpt-oss-20b',
  factsHash: hashFacts(FACTS),
};

export const sampleStored = (over: Partial<StoredPlan> = {}): StoredPlan => ({
  id: 'sample',
  createdAt: SAMPLE_NOW - 3_600_000,
  plan: SAMPLE_PLAN,
  facts: FACTS,
  status: 'draft',
  acceptedAt: null,
  pausedAt: null,
  updatedAt: SAMPLE_NOW,
  ...over,
});

export const SAMPLE_BASE: PlanPage = {
  readiness: { kind: 'ready', facts: FACTS },
  sharing: true,
  intensity: 'balanced',
  configured: true,
  signedIn: true,
  draft: null,
  running: null,
  clock: null,
  feedback: [],
  madeToday: 1,
};

const running = (acceptedAt: number, pausedAt: number | null = null): Partial<PlanPage> => {
  const plan = sampleStored({ status: pausedAt === null ? 'active' : 'paused', acceptedAt, pausedAt });
  return { running: plan, clock: planClock(plan, SAMPLE_NOW) };
};

export type PlanSampleState = { id: string; label: string; page: PlanPage; error?: string };

export const PLAN_STATES: PlanSampleState[] = [
  { id: 'gathering', label: 'Gathering', page: { ...SAMPLE_BASE, readiness: { kind: 'gathering', observedDays: 3, needed: 7 } } },
  { id: 'no-source', label: 'No Android', page: { ...SAMPLE_BASE, readiness: { kind: 'no-source' }, signedIn: false } },
  { id: 'signed-out', label: 'Signed out', page: { ...SAMPLE_BASE, signedIn: false } },
  { id: 'ready', label: 'Ready', page: SAMPLE_BASE },
  { id: 'sharing-off', label: 'Sharing off', page: { ...SAMPLE_BASE, sharing: false } },
  { id: 'draft', label: 'Draft', page: { ...SAMPLE_BASE, draft: sampleStored() } },
  {
    id: 'running',
    label: 'Day 3',
    page: {
      ...SAMPLE_BASE,
      ...running(SAMPLE_NOW - 2 * DAY),
      feedback: [
        { planId: 'sample', day: 1, rating: 'useful', note: null, updatedAt: SAMPLE_NOW },
        { planId: 'sample', day: 2, rating: 'too_hard', note: null, updatedAt: SAMPLE_NOW },
      ],
    },
  },
  { id: 'paused', label: 'Paused', page: { ...SAMPLE_BASE, ...running(SAMPLE_NOW - 2 * DAY, SAMPLE_NOW - DAY) } },
  { id: 'finished', label: 'Finished', page: { ...SAMPLE_BASE, ...running(SAMPLE_NOW - 9 * DAY) } },
  {
    id: 'replace',
    label: 'New over old',
    page: { ...SAMPLE_BASE, ...running(SAMPLE_NOW - DAY), draft: sampleStored({ id: 'sample-new' }) },
  },
  { id: 'quota', label: 'Quota used', page: { ...SAMPLE_BASE, madeToday: 5 } },
  { id: 'offline', label: 'Offline', page: SAMPLE_BASE, error: planErrorMessage(new PlanError('offline')) },
  {
    id: 'quota-error',
    label: 'Quota error',
    page: { ...SAMPLE_BASE, madeToday: 5 },
    error: planErrorMessage(new PlanError('quota_exceeded', 3 * 3600)),
  },
  { id: 'invalid', label: 'Bad output', page: SAMPLE_BASE, error: planErrorMessage(new PlanError('invalid_output')) },
];
