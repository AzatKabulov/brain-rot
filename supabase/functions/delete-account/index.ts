// Supabase Edge Function (Deno): POST /functions/v1/delete-account
// Deletes the signed-in user's account and, through `on delete cascade`, everything stored for it.
// The decision logic lives in handler.ts (tested in Node); this file only connects it to Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { handleDeleteAccount } from './handler.ts';

const url = Deno.env.get('SUPABASE_URL')!;

/** Newer projects expose keys as a JSON dictionary (`{"default": "..."}`); older ones as a single legacy variable. */
function key(dictionary: string, legacy: string): string {
  const raw = Deno.env.get(dictionary);
  if (raw) {
    try {
      const keys = JSON.parse(raw) as Record<string, string>;
      const value = keys.default ?? Object.values(keys)[0];
      if (value) return value;
    } catch {
      // fall through to the legacy variable
    }
  }
  return Deno.env.get(legacy)!;
}

const publishableKey = key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
const secretKey = key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');

Deno.serve((request: Request) =>
  handleDeleteAccount(request, {
    async verifyUser(token: string) {
      // Ask the auth server, so a token for a user who no longer exists is refused.
      const { data, error } = await createClient(url, publishableKey, {
        auth: { persistSession: false },
      }).auth.getUser(token);
      return error || !data.user ? null : { id: data.user.id };
    },
    async deleteUser(id: string) {
      const admin = createClient(url, secretKey, { auth: { persistSession: false } });
      const { error } = await admin.auth.admin.deleteUser(id);
      return { error: error ? { message: error.message } : null };
    },
  }),
);
