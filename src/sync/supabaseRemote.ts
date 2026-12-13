/** The sync `Remote` on Supabase: PostgREST upserts and "changed since" reads, plus the two database functions. */
import type { SupabaseClient } from '@supabase/supabase-js';

import { toSyncError } from './errors';
import { remoteConflictKey } from './tables';
import type { ConflictMode, Remote, RemoteRow, SyncTableName } from './types';

export class SupabaseRemote implements Remote {
  constructor(
    private readonly client: SupabaseClient,
    readonly userId: string,
  ) {}

  async upsert(table: SyncTableName, rows: readonly RemoteRow[], mode: ConflictMode): Promise<void> {
    if (rows.length === 0) return;
    const { error, status } = await this.client.from(table).upsert(rows as RemoteRow[], {
      onConflict: remoteConflictKey(table).join(','),
      ignoreDuplicates: mode === 'ignore',
    });
    if (error) throw toSyncError(error, status);
  }

  async pull(table: SyncTableName, since: string | null, limit: number): Promise<RemoteRow[]> {
    let query = this.client.from(table).select('*');
    if (since) query = query.gte('updated_at', since);
    // Oldest first, with the key as a tiebreaker so the order is stable when rows share a timestamp.
    query = query.order('updated_at', { ascending: true });
    for (const column of remoteConflictKey(table)) {
      if (column !== 'user_id') query = query.order(column, { ascending: true });
    }
    const { data, error, status } = await query.limit(limit);
    if (error) throw toSyncError(error, status);
    return (data ?? []) as RemoteRow[];
  }

  async resetHistory(deviceId: string, epoch: number): Promise<void> {
    const { error, status } = await this.client.rpc('reset_device_history', { p_device_id: deviceId, p_epoch: epoch });
    if (error) throw toSyncError(error, status);
  }

  async prune(nowMs: number): Promise<void> {
    const { error, status } = await this.client.rpc('prune_account_data', { p_now_ms: nowMs });
    if (error) throw toSyncError(error, status);
  }
}
