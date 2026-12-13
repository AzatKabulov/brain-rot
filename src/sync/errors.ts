/** Turns what Supabase throws or returns into the few failures the app reacts to. */
import { SyncError } from './types';

type Loose = { name?: string; message?: string; code?: string; status?: number; details?: string } | null | undefined;

const OFFLINE =
  /network request failed|failed to fetch|fetch failed|network error|timed? ?out|econnrefused|enotfound|offline/i;

/**
 * - `offline`: the server could not be reached; try again later.
 * - `auth`: the session is missing or expired (or the code was wrong); the user signs in again.
 * - `account-gone`: the account no longer exists, so this phone must forget it.
 * - `server`: anything else, with a message fit to show.
 */
export function toSyncError(error: unknown, status?: number): SyncError {
  if (error instanceof SyncError) return error;
  const e = (typeof error === 'object' ? error : { message: String(error) }) as Loose;
  const message = e?.message ?? String(error);
  const code = e?.code;
  const http = status ?? e?.status;

  if (code === 'user_not_found' || code === '23503' || /user from sub claim in jwt does not exist/i.test(message)) {
    return new SyncError('account-gone', 'This account no longer exists.', error);
  }
  if (e?.name === 'AuthRetryableFetchError' || OFFLINE.test(message) || http === 0) {
    return new SyncError(
      'offline',
      'Could not reach the server. Check your connection and try again. Your data is safe on this phone and syncs when you are back online.',
      error,
    );
  }
  if (
    code === 'otp_expired' ||
    code === 'invalid_credentials' ||
    /token has expired or is invalid|invalid.*(code|token)/i.test(message)
  ) {
    return new SyncError('auth', 'That code did not work. Check it, or ask for a new one.', error);
  }
  if (
    code === 'session_not_found' ||
    code === 'refresh_token_not_found' ||
    code === 'refresh_token_already_used' ||
    code === 'PGRST301' ||
    code === 'PGRST303' ||
    http === 401 ||
    /jwt expired|invalid jwt|not authenticated|auth session missing/i.test(message)
  ) {
    return new SyncError('auth', 'You are signed out. Sign in again to keep syncing.', error);
  }
  if (code === 'over_email_send_rate_limit') {
    return new SyncError(
      'server',
      'Too many sign-in emails. Supabase’s built-in email sends only 2 an hour, so wait a while or set up your own email sender (see supabase/README.md).',
      error,
    );
  }
  if (http === 429 || code === 'over_request_rate_limit' || /rate limit/i.test(message)) {
    return new SyncError('server', 'Too many requests. Wait a minute and try again.', error);
  }
  return new SyncError('server', message || 'The server rejected the request.', error);
}
