/**
 * The account on Supabase: an emailed one-time code, a session kept in the secure store, and the connection that sync
 * uses. Nothing is created or contacted until the user signs in or a linked phone syncs, so a guest never touches the
 * network.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

import { PlanError } from '../services/planError';
import type { AccountPort, AccountSession } from '../services/types';
import type { SupabaseConfig } from './config';
import { toSyncError } from './errors';
import { toPlanError } from './planErrors';
import { secureStorage } from './secureStorage';
import { SupabaseRemote } from './supabaseRemote';
import { SyncError, type Remote } from './types';

/** How often a linked phone re-checks with the server that its account still exists. */
const VERIFY_EVERY_MS = 15 * 60 * 1000;

/** The most a plan request waits: two model calls (the second only after a failed check) plus the network. */
const PLAN_TIMEOUT_MS = 90_000;

function makeClient(config: SupabaseConfig): SupabaseClient {
  const client = createClient(config.url, config.key, {
    auth: {
      storage: secureStorage,
      autoRefreshToken: true,
      persistSession: true,
      // A phone has no URL to read a session from.
      detectSessionInUrl: false,
    },
  });
  // Refresh tokens only while the app is open (Supabase's recommendation for React Native).
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void client.auth.startAutoRefresh();
    else void client.auth.stopAutoRefresh();
  });
  return client;
}

export function createSupabaseAccount(config: SupabaseConfig): AccountPort {
  let client: SupabaseClient | null = null;
  const getClient = () => (client ??= makeClient(config));
  let verifiedAt = 0;

  const toSession = (user: { id: string; email?: string | null }): AccountSession => ({
    userId: user.id,
    email: user.email ?? null,
  });

  return {
    configured: true,

    async session() {
      const { data, error } = await getClient().auth.getSession();
      if (error) throw toSyncError(error);
      return data.session ? toSession(data.session.user) : null;
    },

    async sendCode(email) {
      const { error } = await getClient().auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
      if (error) throw toSyncError(error);
    },

    async verifyCode(email, code) {
      const { data, error } = await getClient().auth.verifyOtp({ email, token: code, type: 'email' });
      if (error) throw toSyncError(error);
      if (!data.user) throw new SyncError('auth', 'That code did not work. Check it, or ask for a new one.');
      verifiedAt = Date.now();
      return toSession(data.user);
    },

    async signOut() {
      // Local only: signing out here must not sign the account's other phones out.
      verifiedAt = 0;
      if (client) await client.auth.signOut({ scope: 'local' });
    },

    async deleteAccount() {
      const { error } = await getClient().functions.invoke('delete-account', { method: 'POST' });
      if (error) {
        const status = (error as { context?: { status?: number } }).context?.status;
        throw toSyncError(error, status);
      }
      verifiedAt = 0;
      await getClient().auth.signOut({ scope: 'local' });
    },

    async generatePlan(request) {
      // The plan writer can take a while (a retry is part of the contract), so wait longer than the default.
      const { data, error } = await getClient().functions.invoke('generate-plan', {
        method: 'POST',
        body: request,
        timeout: PLAN_TIMEOUT_MS,
      });
      if (error) throw await toPlanError(error);
      const plan = (data as { plan?: unknown } | null)?.plan;
      if (!plan) throw new PlanError('invalid_output');
      return plan;
    },

    async remote(): Promise<Remote | null> {
      const supabase = getClient();
      const { data, error } = await supabase.auth.getSession();
      if (error) throw toSyncError(error);
      if (!data.session) return null;
      // A deleted account's token stays valid for up to an hour, so ask the server whether the user still exists.
      if (Date.now() - verifiedAt > VERIFY_EVERY_MS) {
        const { error: userError } = await supabase.auth.getUser();
        if (userError) throw toSyncError(userError);
        verifiedAt = Date.now();
      }
      return new SupabaseRemote(supabase, data.session.user.id);
    },
  };
}
