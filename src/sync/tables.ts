/**
 * What each synced table looks like locally and on the server, and how pulled rows are applied.
 *
 * Three ownership shapes (docs/ARCHITECTURE.md §9):
 *  - observations and sessions have one writing device; the other devices only receive them (`replace`);
 *  - coins are insert-only, the first row for a key wins everywhere (`ignore`);
 *  - settings, routines, and cosmetics are last-writer-wins by the writer's own clock (`lww`), with soft deletes.
 */
import type { Db } from '../data/db';
import { SYNCED_PREFERENCES } from '../data/migrations';
import type { ConflictMode, RemoteRow, SyncContext, SyncTableName } from './types';

type ColumnSpec = {
  /** Column name on this device. */
  local: string;
  /** Column name on the server when it differs (the writer's clock is `client_updated_at` there). */
  remote?: string;
  /** `json`: text locally, JSON on the server. `bool`: 0/1 locally, boolean on the server. */
  type?: 'json' | 'bool';
  /** The server allows null where this device does not; store this instead. */
  nullAs?: string;
};

type KeySpec = { column: string; integer?: boolean };

type TableSpec = {
  name: Exclude<SyncTableName, 'device'>;
  keys: readonly KeySpec[];
  columns: readonly ColumnSpec[];
  /** Server-side conflict handling for uploads. */
  mode: ConflictMode;
  /** How a pulled row lands locally. */
  apply: 'replace' | 'ignore' | 'lww';
  /** Pulled rows written by this device are skipped: it is the single writer of those. */
  ownerColumn?: string;
  /** Pulled rows this device does not sync are skipped. */
  accepts?: (row: RemoteRow) => boolean;
};

const key = (column: string, integer = false): KeySpec => ({ column, integer });
const col = (local: string, extra: Omit<ColumnSpec, 'local'> = {}): ColumnSpec => ({ local, ...extra });

export const TABLES: readonly TableSpec[] = [
  {
    name: 'condition_snapshot',
    keys: [key('device_id'), key('at', true)],
    columns: [col('device_id'), col('at'), col('engine_version'), col('fog'), col('buildup')],
    mode: 'merge',
    apply: 'replace',
    ownerColumn: 'device_id',
  },
  {
    name: 'usage_interval',
    keys: [key('device_id'), key('start_at', true)],
    columns: [col('device_id'), col('start_at'), col('end_at'), col('kind'), col('package')],
    mode: 'merge',
    apply: 'replace',
    ownerColumn: 'device_id',
  },
  {
    name: 'daily_summary',
    keys: [key('device_id'), key('local_date'), key('package')],
    columns: [
      col('device_id'),
      col('local_date'),
      col('package'),
      col('active_ms'),
      col('visits'),
      col('openings'),
      col('covered_ms'),
    ],
    mode: 'merge',
    apply: 'replace',
    ownerColumn: 'device_id',
  },
  {
    name: 'focus_session',
    keys: [key('id')],
    columns: [
      col('id'),
      col('device_id'),
      col('routine_json', { type: 'json' }),
      col('intention'),
      col('started_at'),
      col('blocks_json', { type: 'json' }),
      col('breaks_json', { type: 'json' }),
      col('ended_at'),
      col('end_reason'),
      col('basis'),
      col('settled_at'),
      col('focus_ms'),
    ],
    mode: 'merge',
    apply: 'replace',
    ownerColumn: 'device_id',
  },
  {
    name: 'reward_grant',
    keys: [key('id')],
    columns: [
      col('id'),
      col('session_id'),
      col('block_idx'),
      col('kind'),
      col('coins'),
      col('local_date'),
      col('basis'),
      col('granted_at'),
    ],
    mode: 'ignore',
    apply: 'ignore',
  },
  {
    name: 'purchase',
    keys: [key('item_id')],
    columns: [col('item_id'), col('price'), col('purchased_at')],
    mode: 'ignore',
    // The server holds the winning purchase when two devices bought the same item: converge to it.
    apply: 'replace',
  },
  {
    name: 'equipped',
    keys: [key('slot')],
    columns: [
      col('slot'),
      col('item_id', { nullAs: '' }),
      col('deleted', { type: 'bool' }),
      col('updated_at', { remote: 'client_updated_at' }),
    ],
    mode: 'merge',
    apply: 'lww',
  },
  {
    name: 'focus_routine',
    keys: [key('id')],
    columns: [
      col('id'),
      col('name'),
      col('work_min'),
      col('short_break_min'),
      col('long_break_min'),
      col('blocks'),
      col('long_break_every'),
      col('created_at'),
      col('deleted', { type: 'bool' }),
      col('updated_at', { remote: 'client_updated_at' }),
    ],
    mode: 'merge',
    apply: 'lww',
  },
  {
    name: 'plan',
    keys: [key('id')],
    columns: [
      col('id'),
      col('created_at'),
      col('intensity'),
      col('facts_hash'),
      col('facts_json', { type: 'json' }),
      col('plan_json', { type: 'json' }),
      col('model'),
      col('status'),
      col('accepted_at'),
      col('paused_at'),
      col('updated_at', { remote: 'client_updated_at' }),
    ],
    mode: 'merge',
    apply: 'lww',
  },
  {
    name: 'plan_feedback',
    keys: [key('id')],
    columns: [
      col('id'),
      col('plan_id'),
      col('day'),
      col('rating'),
      col('note'),
      col('updated_at', { remote: 'client_updated_at' }),
    ],
    mode: 'merge',
    apply: 'lww',
  },
  {
    name: 'preference',
    keys: [key('key')],
    columns: [col('key'), col('value_json', { type: 'json' }), col('updated_at', { remote: 'client_updated_at' })],
    mode: 'merge',
    apply: 'lww',
    accepts: (row) => (SYNCED_PREFERENCES as readonly string[]).includes(String(row.key)),
  },
];

/** Upload and download order: observations before the sessions and coins that refer to them. */
export const PUSH_ORDER: readonly SyncTableName[] = TABLES.map((t) => t.name);
export const PULL_ORDER: readonly SyncTableName[] = TABLES.map((t) => t.name);

export function specFor(name: SyncTableName): TableSpec {
  const spec = TABLES.find((t) => t.name === name);
  if (!spec) throw new Error(`No sync table ${name}`);
  return spec;
}

/** The server-side conflict key for a table (what PostgREST's `on_conflict` takes). */
export function remoteConflictKey(name: SyncTableName): string[] {
  if (name === 'device') return ['user_id', 'id'];
  const spec = specFor(name);
  const remoteName = (column: string) => spec.columns.find((c) => c.local === column)?.remote ?? column;
  return ['user_id', ...spec.keys.map((k) => remoteName(k.column))];
}

// ---------------------------------------------------------------- uploads

const remoteName = (c: ColumnSpec) => c.remote ?? c.local;

function toRemoteRow(spec: TableSpec, record: Record<string, unknown>, userId: string): RemoteRow {
  const out: RemoteRow = { user_id: userId };
  for (const c of spec.columns) {
    const value = record[c.local];
    if (c.type === 'json') out[remoteName(c)] = typeof value === 'string' ? JSON.parse(value) : value;
    else if (c.type === 'bool') out[remoteName(c)] = Boolean(value);
    else out[remoteName(c)] = value ?? null;
  }
  return out;
}

const splitPk = (spec: TableSpec, pk: string): string[] => {
  const parts = pk.split('|');
  // A key column that itself contains the separator (the last one) takes the rest.
  return parts.length <= spec.keys.length
    ? parts
    : [...parts.slice(0, spec.keys.length - 1), parts.slice(spec.keys.length - 1).join('|')];
};

const keyValue = (k: KeySpec, text: string): string | number => (k.integer ? Number(text) : text);

/** The rows behind queued entries, in their server shape. Entries whose row no longer exists are skipped. */
export async function loadRows(
  db: Db,
  name: Exclude<SyncTableName, 'device'>,
  pks: readonly string[],
  ctx: SyncContext,
): Promise<RemoteRow[]> {
  const spec = specFor(name);
  const columns = spec.columns.map((c) => c.local).join(', ');
  const records: Record<string, unknown>[] = [];

  if (spec.keys.length === 2) {
    // One query per group sharing the first key part: the usage intervals can be thousands of rows.
    const groups = new Map<string, string[]>();
    for (const pk of pks) {
      const [first, second] = splitPk(spec, pk);
      groups.set(first, [...(groups.get(first) ?? []), second]);
    }
    for (const [first, seconds] of groups) {
      for (let i = 0; i < seconds.length; i += 400) {
        const chunk = seconds.slice(i, i + 400);
        records.push(
          ...(await db.all<Record<string, unknown>>(
            `SELECT ${columns} FROM ${spec.name} WHERE ${spec.keys[0].column} = ? AND ${spec.keys[1].column} IN (${chunk.map(() => '?').join(', ')})`,
            [first, ...chunk.map((s) => keyValue(spec.keys[1], s))],
          )),
        );
      }
    }
  } else {
    for (const pk of pks) {
      const parts = splitPk(spec, pk);
      const row = await db.get<Record<string, unknown>>(
        `SELECT ${columns} FROM ${spec.name} WHERE ${spec.keys.map((k) => `${k.column} = ?`).join(' AND ')}`,
        spec.keys.map((k, i) => keyValue(k, parts[i])),
      );
      if (row) records.push(row);
    }
  }
  return records.map((r) => toRemoteRow(spec, r, ctx.userId));
}

// ---------------------------------------------------------------- downloads

function toLocalValues(spec: TableSpec, row: RemoteRow): (string | number | null)[] {
  return spec.columns.map((c) => {
    const value = row[remoteName(c)];
    if (c.type === 'json') return JSON.stringify(value ?? null);
    if (c.type === 'bool') return value ? 1 : 0;
    if (value === null || value === undefined) return c.nullAs ?? null;
    return value as string | number;
  });
}

/** Applies pulled rows. The caller wraps this in `withoutQueueing`, so nothing is queued for upload. */
export async function applyRows(
  db: Db,
  name: Exclude<SyncTableName, 'device'>,
  rows: readonly RemoteRow[],
  ctx: SyncContext,
): Promise<number> {
  const spec = specFor(name);
  const names = spec.columns.map((c) => c.local);
  const keyColumns = spec.keys.map((k) => k.column);
  const updatable = names.filter((n) => !keyColumns.includes(n));
  const marks = names.map(() => '?').join(', ');

  let sql: string;
  if (spec.apply === 'ignore') {
    sql = `INSERT OR IGNORE INTO ${spec.name} (${names.join(', ')}) VALUES (${marks})`;
  } else {
    const set = updatable.map((n) => `${n} = excluded.${n}`).join(', ');
    const guard = spec.apply === 'lww' ? ` WHERE excluded.updated_at > ${spec.name}.updated_at` : '';
    sql = `INSERT INTO ${spec.name} (${names.join(', ')}) VALUES (${marks})
           ON CONFLICT (${keyColumns.join(', ')}) DO UPDATE SET ${set}${guard}`;
  }

  let applied = 0;
  for (const row of rows) {
    if (spec.ownerColumn && row[spec.ownerColumn] === ctx.deviceId) continue; // this device is the writer
    if (spec.accepts && !spec.accepts(row)) continue;
    await db.run(sql, toLocalValues(spec, row));
    applied += 1;
  }
  return applied;
}

/** Removes a device's copied observations and sessions (when that device cleared its history). */
export async function dropDeviceHistory(db: Db, deviceId: string): Promise<void> {
  for (const table of ['usage_interval', 'daily_summary', 'condition_snapshot', 'focus_session']) {
    await db.run(`DELETE FROM ${table} WHERE device_id = ?`, [deviceId]);
  }
}
