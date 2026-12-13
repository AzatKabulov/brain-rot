/** Why a plan could not be made, in words fit to show (PRODUCT_SPEC §5.9: failing gracefully is part of the feature). */
import type { PlanErrorKind } from '../domain/coaching/plan-schema';

export type PlanFailure =
  | PlanErrorKind
  /** No connection to the server. */
  | 'offline'
  /** This build has no server, or nobody is signed in. */
  | 'not_available'
  /** The plan is off until the user opts in to sharing the facts. */
  | 'sharing_off';

export class PlanError extends Error {
  constructor(
    readonly kind: PlanFailure,
    readonly retryAfterSeconds?: number,
  ) {
    super(kind);
    this.name = 'PlanError';
  }
}

/** "in about 3 hours" for a wait in seconds. */
export function waitPhrase(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `in about ${Math.max(1, minutes)} ${minutes <= 1 ? 'minute' : 'minutes'}`;
  const hours = Math.ceil(minutes / 60);
  return `in about ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

/** What to tell the user. Never blames them, never invents a plan, always says what to do next. */
export function planErrorMessage(error: unknown): string {
  if (!(error instanceof PlanError)) return 'Something went wrong making the plan. Try again in a moment.';
  switch (error.kind) {
    case 'offline':
      return 'Could not reach the server. Check your connection and try again. Your last plan is still here.';
    case 'quota_exceeded':
      return error.retryAfterSeconds
        ? `You have made all 5 plans for today. You can make another ${waitPhrase(error.retryAfterSeconds)}.`
        : 'You have made all 5 plans for today. Try again tomorrow.';
    case 'provider_unavailable':
      return 'The plan writer is busy or unavailable right now. Wait a few minutes before trying again: every attempt counts toward the 5 a day.';
    case 'invalid_output':
      return 'The plan writer did not produce a plan that passed the app’s checks, so nothing was saved. Try again, or pick a different intensity.';
    case 'insufficient_history':
      return 'There are not seven fully observed days yet, so there is nothing to base a plan on.';
    case 'unauthorized':
      return 'You are signed out. Sign in again to make a plan.';
    case 'invalid_request':
      return 'The app sent something the plan writer could not read. Update the app and try again.';
    case 'sharing_off':
      return 'Turn on “Use AI for plans” first. Nothing is sent until you do.';
    case 'not_available':
      return 'Plans need an account. Sign in from Settings.';
  }
}
