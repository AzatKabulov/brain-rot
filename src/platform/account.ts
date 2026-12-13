import type { AccountPort } from '../services/types';
import { readSupabaseConfig } from '../sync/config';
import { createSupabaseAccount } from '../sync/supabaseAccount';

/** The account on Supabase, or null when this build has no server configured (then the app is purely local). */
export function createAccount(): AccountPort | null {
  const config = readSupabaseConfig();
  return config ? createSupabaseAccount(config) : null;
}
