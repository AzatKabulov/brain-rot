/**
 * Where the account server is. Expo inlines `EXPO_PUBLIC_*` variables at build time (they come from `.env`, which is
 * never committed; `.env.example` shows the names). Both values are safe to ship in the app: the publishable key only
 * lets a signed-in user reach their own rows, because row-level security does the protecting.
 *
 * With nothing configured the app is a pure local app: no account section, no network.
 */
export type SupabaseConfig = { url: string; key: string };

export function readSupabaseConfig(
  env: Record<string, string | undefined> = {
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  },
): SupabaseConfig | null {
  const url = env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  // The legacy name still works for projects that have not moved to publishable keys.
  const key = (env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env.EXPO_PUBLIC_SUPABASE_ANON_KEY)?.trim();
  if (!url || !key) return null;
  if (!/^https?:\/\//.test(url)) return null;
  return { url: url.replace(/\/+$/, ''), key };
}
