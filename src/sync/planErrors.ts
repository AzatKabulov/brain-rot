/** Turns what `functions.invoke('generate-plan')` fails with into a `PlanError`. */
import { PLAN_ERROR_KINDS, type PlanErrorKind } from '../domain/coaching/plan-schema';
import { PlanError } from '../services/planError';

const known = (value: unknown): value is PlanErrorKind =>
  typeof value === 'string' && (PLAN_ERROR_KINDS as readonly string[]).includes(value);

type ErrorBody = { error?: unknown; retryAfterSeconds?: unknown };

/** The failure the status code alone implies, for replies that are not the function's own JSON. */
function fromStatus(status: number | undefined): PlanErrorKind {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 400) return 'invalid_request';
  if (status === 422) return 'insufficient_history';
  if (status === 429) return 'quota_exceeded';
  if (status === 502) return 'invalid_output';
  return 'provider_unavailable';
}

export async function toPlanError(error: unknown): Promise<PlanError> {
  if (error instanceof PlanError) return error;
  const e = error as { name?: string; message?: string; context?: unknown } | null;
  if (e?.name === 'FunctionsFetchError') return new PlanError('offline');
  if (e?.name === 'FunctionsRelayError') return new PlanError('provider_unavailable');
  if (e?.name === 'FunctionsHttpError') {
    const response = e.context as Response | undefined;
    let body: ErrorBody | null = null;
    try {
      body = (await response?.json()) as ErrorBody;
    } catch {
      body = null;
    }
    const kind = known(body?.error) ? body.error : fromStatus(response?.status);
    const retry = typeof body?.retryAfterSeconds === 'number' ? body.retryAfterSeconds : undefined;
    return new PlanError(kind, retry);
  }
  // Anything else that smells like a lost connection is offline; the rest is the writer's problem, not the user's.
  return /network|fetch|timed? ?out|offline/i.test(e?.message ?? '')
    ? new PlanError('offline')
    : new PlanError('provider_unavailable');
}
