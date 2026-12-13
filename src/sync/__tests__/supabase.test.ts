import type { SupabaseClient } from '@supabase/supabase-js';

import { chunkedStorage, type Backend } from '../chunkedStorage';
import { readSupabaseConfig } from '../config';
import { toSyncError } from '../errors';
import { SupabaseRemote } from '../supabaseRemote';
import { remoteConflictKey, TABLES } from '../tables';
import { SyncError } from '../types';

describe('configuration', () => {
  test('is absent unless both a project URL and a key are set', () => {
    expect(readSupabaseConfig({})).toBeNull();
    expect(readSupabaseConfig({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co' })).toBeNull();
    expect(readSupabaseConfig({ EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' })).toBeNull();
    expect(
      readSupabaseConfig({ EXPO_PUBLIC_SUPABASE_URL: '  ', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'k' }),
    ).toBeNull();
  });

  test('reads the publishable key, falls back to the legacy anon key, and trims the URL', () => {
    expect(
      readSupabaseConfig({
        EXPO_PUBLIC_SUPABASE_URL: ' https://abc.supabase.co/ ',
        EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1',
      }),
    ).toEqual({ url: 'https://abc.supabase.co', key: 'sb_publishable_1' });
    expect(
      readSupabaseConfig({
        EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
        EXPO_PUBLIC_SUPABASE_ANON_KEY: 'legacy',
      }),
    ).toEqual({ url: 'https://abc.supabase.co', key: 'legacy' });
    expect(
      readSupabaseConfig({
        EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
        EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'new',
        EXPO_PUBLIC_SUPABASE_ANON_KEY: 'old',
      })?.key,
    ).toBe('new');
  });

  test('a URL that is not http(s) is not a server', () => {
    expect(
      readSupabaseConfig({ EXPO_PUBLIC_SUPABASE_URL: 'abc.supabase.co', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'k' }),
    ).toBeNull();
  });
});

describe('toSyncError', () => {
  const kind = (error: unknown, status?: number) => toSyncError(error, status).kind;

  test('a missing network is "offline", whichever way it shows up', () => {
    expect(kind({ name: 'AuthRetryableFetchError', message: 'fetch failed', status: 0 })).toBe('offline');
    expect(kind(new TypeError('Network request failed'))).toBe('offline');
    expect(kind({ message: 'Failed to fetch' })).toBe('offline');
    expect(kind({ message: 'anything' }, 0)).toBe('offline');
  });

  test('a deleted account is "account-gone"', () => {
    expect(kind({ code: 'user_not_found', message: 'User from sub claim in JWT does not exist' })).toBe('account-gone');
    expect(kind({ message: 'User from sub claim in JWT does not exist' })).toBe('account-gone');
    expect(kind({ code: '23503', message: 'insert violates foreign key constraint' })).toBe('account-gone');
  });

  test('a missing or expired session, and a wrong code, are "auth" with a message fit to show', () => {
    expect(kind({ code: 'session_not_found', message: 'x' })).toBe('auth');
    expect(kind({ code: 'refresh_token_not_found', message: 'x' })).toBe('auth');
    expect(kind({ code: 'PGRST301', message: 'JWT expired' })).toBe('auth');
    expect(kind({ message: 'whatever' }, 401)).toBe('auth');
    const wrongCode = toSyncError({ code: 'otp_expired', message: 'Token has expired or is invalid' });
    expect(wrongCode.kind).toBe('auth');
    expect(wrongCode.message).toBe('That code did not work. Check it, or ask for a new one.');
  });

  test('rate limits explain themselves', () => {
    const email = toSyncError({ code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' });
    expect(email.kind).toBe('server');
    expect(email.message).toContain('only 2 an hour');
    expect(email.message).toContain('supabase/README.md');
    expect(toSyncError({ message: 'x' }, 429).message).toBe('Too many requests. Wait a minute and try again.');
  });

  test('anything else is a server error that keeps its message; existing SyncErrors pass through', () => {
    const other = toSyncError({ code: '42P01', message: 'relation does not exist' });
    expect(other.kind).toBe('server');
    expect(other.message).toBe('relation does not exist');
    const already = new SyncError('offline', 'x');
    expect(toSyncError(already)).toBe(already);
    expect(toSyncError('plain text').message).toBe('plain text');
  });
});

describe('chunked secure storage', () => {
  const memory = () => {
    const data = new Map<string, string>();
    const backend: Backend = {
      get: async (k) => data.get(k) ?? null,
      set: async (k, v) => void data.set(k, v),
      delete: async (k) => void data.delete(k),
    };
    return { data, backend };
  };

  test('stores a session larger than one entry and reads it back whole', async () => {
    const { data, backend } = memory();
    const store = chunkedStorage(backend, 100);
    const session = JSON.stringify({
      access_token: 'a'.repeat(450),
      refresh_token: 'r'.repeat(123),
      user: { id: 'u' },
    });
    await store.setItem('sb-project-auth-token', session);
    expect(await store.getItem('sb-project-auth-token')).toBe(session);
    expect([...data.keys()].every((k) => /^[A-Za-z0-9._-]+$/.test(k))).toBe(true); // valid secure-store keys
    expect([...data.values()].every((v) => v.length <= 100)).toBe(true);
  });

  test('replacing a value with a shorter one leaves no stale chunks, and removing clears everything', async () => {
    const { data, backend } = memory();
    const store = chunkedStorage(backend, 10);
    await store.setItem('k', 'x'.repeat(95));
    const before = data.size;
    await store.setItem('k', 'short');
    expect(await store.getItem('k')).toBe('short');
    expect(data.size).toBeLessThan(before);
    await store.removeItem('k');
    expect(data.size).toBe(0);
    expect(await store.getItem('k')).toBeNull();
  });

  test('a write that was interrupted is never read as a session', async () => {
    const { data, backend } = memory();
    const store = chunkedStorage(backend, 10);
    await store.setItem('k', 'y'.repeat(50));
    data.delete('k.2'); // a chunk went missing
    expect(await store.getItem('k')).toBeNull();
    data.clear();
    data.set('k.0', 'orphan'); // chunks without a count were never completed
    expect(await store.getItem('k')).toBeNull();
  });

  test('an empty value round-trips', async () => {
    const { backend } = memory();
    const store = chunkedStorage(backend);
    await store.setItem('k', '');
    expect(await store.getItem('k')).toBe('');
  });
});

describe('SupabaseRemote', () => {
  type Call = [string, ...unknown[]];

  function fakeClient(result: { data?: unknown; error?: unknown; status?: number } = {}) {
    const calls: Call[] = [];
    const finish = () =>
      Promise.resolve({ data: result.data ?? [], error: result.error ?? null, status: result.status ?? 200 });
    const builder = {
      select: (columns: string) => (calls.push(['select', columns]), builder),
      gte: (column: string, value: string) => (calls.push(['gte', column, value]), builder),
      order: (column: string, options: unknown) => (calls.push(['order', column, options]), builder),
      limit: (n: number) => (calls.push(['limit', n]), finish()),
      upsert: (rows: unknown, options: unknown) => (calls.push(['upsert', rows, options]), finish()),
    };
    const client = {
      from: (table: string) => (calls.push(['from', table]), builder),
      rpc: (name: string, args: unknown) => (calls.push(['rpc', name, args]), finish()),
    } as unknown as SupabaseClient;
    return { client, calls };
  }

  test('uploads merge by the table key, and coins ignore duplicates', async () => {
    const { client, calls } = fakeClient();
    const remote = new SupabaseRemote(client, 'user-1');
    await remote.upsert('usage_interval', [{ user_id: 'user-1' }], 'merge');
    await remote.upsert('reward_grant', [{ user_id: 'user-1' }], 'ignore');
    expect(calls.filter((c) => c[0] === 'upsert').map((c) => c[2])).toEqual([
      { onConflict: 'user_id,device_id,start_at', ignoreDuplicates: false },
      { onConflict: 'user_id,id', ignoreDuplicates: true },
    ]);
  });

  test('every synced table has a conflict key that starts with the user', () => {
    for (const table of ['device', ...TABLES.map((t) => t.name)] as const) {
      const key = remoteConflictKey(table);
      expect(key[0]).toBe('user_id');
      expect(key.length).toBeGreaterThan(1);
    }
    expect(remoteConflictKey('equipped')).toEqual(['user_id', 'slot']);
    expect(remoteConflictKey('daily_summary')).toEqual(['user_id', 'device_id', 'local_date', 'package']);
  });

  test('sending nothing sends nothing', async () => {
    const { client, calls } = fakeClient();
    await new SupabaseRemote(client, 'u').upsert('purchase', [], 'ignore');
    expect(calls).toEqual([]);
  });

  test('a pull asks for rows changed since the cursor, oldest first, with the key as a tiebreaker', async () => {
    const { client, calls } = fakeClient({ data: [{ id: 'a', updated_at: '2026-10-11T10:00:00.000001+00:00' }] });
    const rows = await new SupabaseRemote(client, 'u').pull('usage_interval', '2026-10-11T09:59:55.000Z', 500);
    expect(rows).toHaveLength(1);
    expect(calls).toEqual([
      ['from', 'usage_interval'],
      ['select', '*'],
      ['gte', 'updated_at', '2026-10-11T09:59:55.000Z'],
      ['order', 'updated_at', { ascending: true }],
      ['order', 'device_id', { ascending: true }],
      ['order', 'start_at', { ascending: true }],
      ['limit', 500],
    ]);
  });

  test('a first pull has no lower bound', async () => {
    const { client, calls } = fakeClient();
    await new SupabaseRemote(client, 'u').pull('device', null, 10);
    expect(calls.some((c) => c[0] === 'gte')).toBe(false);
  });

  test('history reset and retention call the database functions with their parameter names', async () => {
    const { client, calls } = fakeClient();
    const remote = new SupabaseRemote(client, 'u');
    await remote.resetHistory('dev-1', 123);
    await remote.prune(456);
    expect(calls).toEqual([
      ['rpc', 'reset_device_history', { p_device_id: 'dev-1', p_epoch: 123 }],
      ['rpc', 'prune_account_data', { p_now_ms: 456 }],
    ]);
  });

  test('server errors become sync errors the app understands', async () => {
    const { client } = fakeClient({ error: { code: '23503', message: 'foreign key' }, status: 409 });
    const remote = new SupabaseRemote(client, 'u');
    await expect(remote.upsert('purchase', [{}], 'ignore')).rejects.toMatchObject({ kind: 'account-gone' });
    await expect(remote.pull('purchase', null, 5)).rejects.toMatchObject({ kind: 'account-gone' });
    await expect(remote.prune(1)).rejects.toMatchObject({ kind: 'account-gone' });
  });
});
