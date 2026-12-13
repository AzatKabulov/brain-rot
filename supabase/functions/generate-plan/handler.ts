/**
 * `POST /functions/v1/generate-plan`, free of Deno and Supabase imports so it can be tested in Node.
 *
 * Flow: the caller must be a signed-in user; the body must be valid facts; there must be seven observed days; the user
 * may not exceed five generations in 24 hours; then the model writes a plan, which is parsed, checked against the
 * facts and the product's rules, and, if it fails, retried once with the reasons. Invalid output is never returned.
 */
import {
  DAILY_PLAN_LIMIT,
  PLAN_DAYS,
  PlanDraft,
  PlanRequest,
  PlanV1,
  hashFacts,
  type PlanErrorKind,
} from '../_shared/plan-schema.ts';
import { verifyPlanDraft } from '../_shared/verify.ts';
import { buildMessages, type Message } from './prompt.ts';
import { ProviderError, type PlanProvider } from './provider.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

export type RequestOutcome = 'ok' | 'invalid_output' | 'provider_unavailable';

export type GenerateDeps = {
  /** The user a bearer token belongs to, or null. */
  verifyUser(token: string): Promise<{ id: string } | null>;
  /** When this user's requests since `sinceMs` were made (epoch milliseconds). */
  recentRequests(userId: string, sinceMs: number): Promise<number[]>;
  /** Records that a generation started, before the provider is called, so a crash cannot make it free. */
  startRequest(userId: string, model: string): Promise<string>;
  finishRequest(id: string, outcome: RequestOutcome): Promise<void>;
  provider: PlanProvider;
  now(): number;
};

const HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: HEADERS });

const fail = (status: number, error: PlanErrorKind, extra: Record<string, unknown> = {}) =>
  reply(status, { error, ...extra });

/** The first JSON object in the model's text (models sometimes wrap it in fences or a sentence). */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON object in the reply');
  return JSON.parse(text.slice(start, end + 1));
}

export async function handleGeneratePlan(request: Request, deps: GenerateDeps): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
  if (request.method !== 'POST') return fail(405, 'invalid_request');

  const header = request.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
  if (!token) return fail(401, 'unauthorized');
  const user = await deps.verifyUser(token).catch(() => null);
  if (!user) return fail(401, 'unauthorized');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(400, 'invalid_request');
  }
  const parsed = PlanRequest.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`);
    return fail(400, 'invalid_request', { issues });
  }
  const { facts, intensity } = parsed.data;
  if (facts.observedDays < PLAN_DAYS || facts.days.length < PLAN_DAYS) return fail(422, 'insufficient_history');

  const now = deps.now();
  const recent = (await deps.recentRequests(user.id, now - DAY_MS)).sort((a, b) => a - b);
  if (recent.length >= DAILY_PLAN_LIMIT) {
    const retryAfterSeconds = Math.max(1, Math.ceil((recent[recent.length - DAILY_PLAN_LIMIT] + DAY_MS - now) / 1000));
    return fail(429, 'quota_exceeded', { limit: DAILY_PLAN_LIMIT, retryAfterSeconds });
  }

  const requestId = await deps.startRequest(user.id, deps.provider.model);
  const finish = (outcome: RequestOutcome) => deps.finishRequest(requestId, outcome).catch(() => undefined);

  let messages: Message[] = buildMessages(facts, intensity);
  for (let attempt = 1; attempt <= 2; attempt++) {
    let issues: string[];
    try {
      const text = await deps.provider.complete(messages);
      const draft = PlanDraft.safeParse(extractJson(text));
      issues = draft.success
        ? verifyPlanDraft(draft.data, facts, intensity)
        : draft.error.issues.slice(0, 6).map((i) => `${i.path.join('.') || 'the plan'}: ${i.message}`);
      if (draft.success && issues.length === 0) {
        const plan = PlanV1.parse({
          ...draft.data,
          days: [...draft.data.days].sort((a, b) => a.day - b.day),
          version: 1,
          intensity,
          generatedAt: now,
          model: deps.provider.model,
          factsHash: hashFacts(facts),
        });
        await finish('ok');
        return reply(200, { plan });
      }
    } catch (error) {
      if (error instanceof ProviderError && error.kind !== 'empty') {
        await finish('provider_unavailable');
        return fail(503, 'provider_unavailable');
      }
      issues = [error instanceof Error ? error.message : 'the reply could not be read as a plan'];
    }
    messages = buildMessages(facts, intensity, issues);
  }

  await finish('invalid_output');
  return fail(502, 'invalid_output');
}
