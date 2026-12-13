// Supabase Edge Function (Deno): POST /functions/v1/generate-plan
// Turns the app's facts into a validated seven-day plan with a model on Groq. The decisions live in handler.ts (tested
// in Node); this file connects them to Supabase and Groq. Secrets (set with `supabase secrets set`):
//   GROQ_API_KEY   required
//   GROQ_MODEL     optional, defaults to openai/gpt-oss-20b
import { createClient } from 'npm:@supabase/supabase-js@2';

import { handleGeneratePlan } from './handler.ts';
import { groqProvider } from './provider.ts';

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
const admin = createClient(url, secretKey, { auth: { persistSession: false } });

const provider = groqProvider({ apiKey: Deno.env.get('GROQ_API_KEY') ?? '', model: Deno.env.get('GROQ_MODEL') ?? undefined });

Deno.serve((request: Request) =>
  handleGeneratePlan(request, {
    provider,
    now: () => Date.now(),
    async verifyUser(token: string) {
      const { data, error } = await createClient(url, publishableKey, { auth: { persistSession: false } }).auth.getUser(token);
      return error || !data.user ? null : { id: data.user.id };
    },
    async recentRequests(userId: string, sinceMs: number) {
      const { data, error } = await admin
        .from('ai_request')
        .select('at')
        .eq('user_id', userId)
        .gte('at', new Date(sinceMs).toISOString());
      if (error) throw new Error(error.message);
      return (data ?? []).map((row: { at: string }) => Date.parse(row.at));
    },
    async startRequest(userId: string, model: string) {
      const { data, error } = await admin.from('ai_request').insert({ user_id: userId, model }).select('id').single();
      if (error) throw new Error(error.message);
      return data.id as string;
    },
    async finishRequest(id: string, outcome: string) {
      await admin.from('ai_request').update({ outcome }).eq('id', id);
    },
  }),
);
