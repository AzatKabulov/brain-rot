/**
 * The sync `Remote`, implemented on the test Postgres. It issues the same statements PostgREST would for the
 * app's upserts and "changed since" reads, as the signed-in user, so the real migration (row-level security,
 * last-writer-wins triggers, constraints) is what the sync code runs against.
 */
import { remoteConflictKey } from '../../../src/sync/tables';
import { SyncError, type ConflictMode, type Remote, type RemoteRow, type SyncTableName } from '../../../src/sync/types';
import type { Connection, TestServer } from './server';

/** Columns that are `jsonb` on the server: always sent as JSON text, even for a plain string value. */
const JSON_COLUMNS = new Set(['routine_json', 'blocks_json', 'breaks_json', 'value_json']);

const encode = (column: string, value: unknown): unknown => {
  if (JSON_COLUMNS.has(column)) return JSON.stringify(value);
  return value;
};

function mapError(error: unknown): SyncError {
  const message = error instanceof Error ? error.message : String(error);
  if (/foreign key/i.test(message)) return new SyncError('account-gone', 'The account no longer exists.', error);
  if (/row-level security|permission denied|jwt/i.test(message)) return new SyncError('auth', message, error);
  return new SyncError('server', message, error);
}

export class PgRemote implements Remote {
  private readonly conn: Connection;
  readonly calls = { upsert: 0, pull: 0, reset: 0, prune: 0 };
  /** Rows sent in each upsert, for assertions about batching and replays. */
  readonly sent: { table: SyncTableName; rows: number }[] = [];

  constructor(
    server: TestServer,
    readonly userId: string,
  ) {
    this.conn = server.as(userId);
  }

  async upsert(table: SyncTableName, rows: readonly RemoteRow[], mode: ConflictMode): Promise<void> {
    if (rows.length === 0) return;
    this.calls.upsert += 1;
    this.sent.push({ table, rows: rows.length });
    const columns = Object.keys(rows[0]);
    const params: unknown[] = [];
    const tuples = rows.map(
      (row) =>
        `(${columns
          .map((c) => {
            params.push(encode(c, row[c]));
            return `$${params.length}`;
          })
          .join(', ')})`,
    );
    const key = remoteConflictKey(table);
    const updatable = columns.filter((c) => !key.includes(c));
    const conflict =
      mode === 'ignore' || updatable.length === 0
        ? 'do nothing'
        : `do update set ${updatable.map((c) => `${c} = excluded.${c}`).join(', ')}`;
    try {
      await this.conn.query(
        `insert into public.${table} (${columns.join(', ')}) values ${tuples.join(', ')}
           on conflict (${key.join(', ')}) ${conflict}`,
        params,
      );
    } catch (error) {
      throw mapError(error);
    }
  }

  async pull(table: SyncTableName, since: string | null, limit: number): Promise<RemoteRow[]> {
    this.calls.pull += 1;
    const order = ['updated_at', ...remoteConflictKey(table).filter((k) => k !== 'user_id')].map((c) => `t.${c}`);
    try {
      const rows = await this.conn.query<{ r: RemoteRow }>(
        `select (to_jsonb(t) - 'updated_at') || jsonb_build_object(
                  'updated_at', to_char(t.updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"+00:00"')) as r
           from public.${table} t
          where ($1::timestamptz is null or t.updated_at >= $1::timestamptz)
          order by ${order.join(', ')}
          limit $2`,
        [since, limit],
      );
      return rows.map((row) => row.r);
    } catch (error) {
      throw mapError(error);
    }
  }

  async resetHistory(deviceId: string, epoch: number): Promise<void> {
    this.calls.reset += 1;
    try {
      await this.conn.query('select public.reset_device_history($1, $2)', [deviceId, epoch]);
    } catch (error) {
      throw mapError(error);
    }
  }

  async prune(nowMs: number): Promise<void> {
    this.calls.prune += 1;
    try {
      await this.conn.query('select public.prune_account_data($1)', [nowMs]);
    } catch (error) {
      throw mapError(error);
    }
  }
}

/** Fails like a dropped connection after a number of calls, to test interrupted syncs. */
export class FlakyRemote implements Remote {
  private budget: number;

  constructor(
    private readonly inner: Remote,
    failAfterCalls: number,
  ) {
    this.budget = failAfterCalls;
  }

  get userId() {
    return this.inner.userId;
  }

  /** Lets the connection recover. */
  heal() {
    this.budget = Infinity;
  }

  private tick() {
    if (this.budget-- <= 0) throw new SyncError('offline', 'The connection dropped.');
  }

  async upsert(table: SyncTableName, rows: readonly RemoteRow[], mode: ConflictMode) {
    this.tick();
    return this.inner.upsert(table, rows, mode);
  }

  async pull(table: SyncTableName, since: string | null, limit: number) {
    this.tick();
    return this.inner.pull(table, since, limit);
  }

  async resetHistory(deviceId: string, epoch: number) {
    this.tick();
    return this.inner.resetHistory(deviceId, epoch);
  }

  async prune(nowMs: number) {
    this.tick();
    return this.inner.prune(nowMs);
  }
}
