/**
 * The Supabase migration, tested for real: row-level security with two users, last-writer-wins, insert-only
 * coins and purchases, history reset, retention, and cascade deletion.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { Connection, TestServer, type Row } from './helpers/server';

let server: TestServer;
before(async () => {
  server = await TestServer.create();
});
after(async () => {
  await server.close();
});

/** One valid row per table (user_id is filled in by the database default, or given explicitly). */
const SAMPLES: Record<string, Row> = {
  device: {
    id: 'dev1',
    platform: 'android',
    name: 'Android phone',
    covered_until: 5,
    history_epoch: 0,
    client_updated_at: 10,
  },
  preference: { key: 'name', value_json: '"Brainy"', client_updated_at: 10 },
  usage_interval: { device_id: 'dev1', start_at: 100, end_at: 200, kind: 'use', package: 'com.example.app' },
  daily_summary: {
    device_id: 'dev1',
    local_date: '2026-10-11',
    package: '*',
    active_ms: 1000,
    visits: 1,
    openings: 0,
    covered_ms: 5000,
  },
  condition_snapshot: { device_id: 'dev1', at: 100, engine_version: 'condition-v2', fog: 1.5, buildup: 0.5 },
  focus_routine: {
    id: 'rt1',
    name: 'Deep work',
    work_min: 40,
    short_break_min: 8,
    long_break_min: 20,
    blocks: 3,
    long_break_every: 0,
    created_at: 1,
    client_updated_at: 10,
  },
  focus_session: {
    id: 'fs1',
    device_id: 'dev1',
    routine_json: '{}',
    started_at: 100,
    blocks_json: '[]',
    breaks_json: '[]',
    basis: 'observed',
  },
  reward_grant: {
    id: 'fs1:0:focus',
    session_id: 'fs1',
    block_idx: 0,
    kind: 'focus',
    coins: 11,
    local_date: '2026-10-11',
    basis: 'observed',
    granted_at: 300,
  },
  purchase: { item_id: 'hat-party', price: 40, purchased_at: 400 },
  equipped: { slot: 'hat', item_id: 'hat-party', client_updated_at: 10 },
  plan: { id: 'plan1', created_at: 1, intensity: 'balanced', facts_hash: 'abcdef0123456789', facts_json: '{}', plan_json: '{}', model: 'openai/gpt-oss-20b', status: 'draft', client_updated_at: 10 },
  plan_feedback: { id: 'plan1:2', plan_id: 'plan1', day: 2, rating: 'useful', client_updated_at: 10 },
};

const KEYS: Record<string, string[]> = {
  device: ['user_id', 'id'],
  preference: ['user_id', 'key'],
  usage_interval: ['user_id', 'device_id', 'start_at'],
  daily_summary: ['user_id', 'device_id', 'local_date', 'package'],
  condition_snapshot: ['user_id', 'device_id', 'at'],
  focus_routine: ['user_id', 'id'],
  focus_session: ['user_id', 'id'],
  reward_grant: ['user_id', 'id'],
  purchase: ['user_id', 'item_id'],
  equipped: ['user_id', 'slot'],
  plan: ['user_id', 'id'],
  plan_feedback: ['user_id', 'id'],
};

const TABLES = Object.keys(SAMPLES);
const INSERT_ONLY = new Set(['reward_grant', 'purchase']);

/**
 * An upsert like PostgREST's: insert, and on conflict either update the given columns or do nothing. Insert-only
 * tables always use "do nothing" (a client has no update privilege there).
 */
async function upsert(
  conn: Connection,
  table: string,
  row: Row,
  mode: 'merge' | 'ignore' = 'merge',
  userId?: string,
): Promise<Row[]> {
  const full: Row = userId ? { user_id: userId, ...row } : row;
  const columns = Object.keys(full);
  const values = columns.map((_, i) => `$${i + 1}`).join(', ');
  const keyColumns = KEYS[table];
  const updatable = columns.filter((c) => !keyColumns.includes(c));
  const conflict =
    mode === 'ignore' || INSERT_ONLY.has(table) || updatable.length === 0
      ? 'do nothing'
      : `do update set ${updatable.map((c) => `${c} = excluded.${c}`).join(', ')}`;
  return conn.query(
    `insert into public.${table} (${columns.join(', ')}) values (${values})
       on conflict (${keyColumns.join(', ')}) ${conflict} returning *`,
    columns.map((c) => full[c]),
  );
}

const count = async (conn: Connection, table: string) =>
  Number((await conn.query<{ n: string }>(`select count(*) as n from public.${table}`))[0].n);

/** Moves a row's server timestamp into the past, bypassing the triggers that would restamp it. */
async function ageRows(table: string, userId: string, where: string, interval: string) {
  await server.pg.exec(`
    set session_replication_role = replica;
    update public.${table} set updated_at = clock_timestamp() - interval '${interval}'
     where user_id = '${userId}' and ${where};
    set session_replication_role = origin;
  `);
}

describe('row-level security', () => {
  for (const table of TABLES) {
    test(`${table}: a second user cannot read, change, or add to the first user's rows`, async () => {
      const alice = await server.addUser(`alice-${table}@example.com`);
      const bob = await server.addUser(`bob-${table}@example.com`);
      await upsert(server.as(alice), table, SAMPLES[table], 'merge', alice);
      assert.equal(await count(server.as(alice), table), 1);

      const asBob = server.as(bob);
      assert.equal(await count(asBob, table), 0, 'bob sees nothing');
      // Writing a row that belongs to alice is refused outright.
      await assert.rejects(upsert(asBob, table, SAMPLES[table], 'merge', alice), /row-level security|violates/i);
      // Bob's own row with the same key is a different row.
      await upsert(asBob, table, SAMPLES[table], 'merge', bob);
      assert.equal(await count(asBob, table), 1);
      assert.equal(await count(server.as(alice), table), 1);
      if (!INSERT_ONLY.has(table)) {
        // Deleting touches only his own row.
        assert.equal((await asBob.query(`delete from public.${table} returning 1`)).length, 1);
        assert.equal(await count(server.as(alice), table), 1, "alice's row survived");
      }
    });

    test(`${table}: an anonymous caller cannot read or write`, async () => {
      const anon = server.anonymous();
      await assert.rejects(anon.query(`select * from public.${table}`), /permission denied/i);
      await assert.rejects(
        anon.query(`insert into public.${table} (user_id) values (gen_random_uuid())`),
        /permission denied/i,
      );
    });
  }

  test('a client cannot rewrite who a row belongs to', async () => {
    const alice = await server.addUser('alice-owner@example.com');
    const bob = await server.addUser('bob-owner@example.com');
    await upsert(server.as(alice), 'device', SAMPLES.device, 'merge', alice);
    await assert.rejects(
      server.as(alice).query('update public.device set user_id = $1', [bob]),
      /row-level security|violates/i,
    );
  });

  test('the user id defaults to the signed-in user when a client leaves it out', async () => {
    const alice = await server.addUser('alice-default@example.com');
    const rows = await upsert(server.as(alice), 'purchase', SAMPLES.purchase);
    assert.equal(rows[0].user_id, alice);
  });
});

describe('insert-only coins and purchases', () => {
  for (const table of INSERT_ONLY) {
    test(`${table}: rows can be added and read, but a client can neither change nor delete them`, async () => {
      const user = await server.addUser(`insert-only-${table}@example.com`);
      const conn = server.as(user);
      await upsert(conn, table, SAMPLES[table], 'ignore', user);
      assert.equal(await count(conn, table), 1);
      await assert.rejects(conn.query(`update public.${table} set updated_at = now()`), /permission denied/i);
      await assert.rejects(conn.query(`delete from public.${table}`), /permission denied/i);
      assert.equal(await count(conn, table), 1);
    });
  }

  test('the first writer wins: a second device buying the same item changes nothing', async () => {
    const user = await server.addUser('first-wins@example.com');
    const conn = server.as(user);
    await upsert(conn, 'purchase', { item_id: 'tint-mint', price: 80, purchased_at: 1000 }, 'ignore', user);
    const second = await upsert(
      conn,
      'purchase',
      { item_id: 'tint-mint', price: 80, purchased_at: 2000 },
      'ignore',
      user,
    );
    assert.equal(second.length, 0, 'nothing was inserted');
    const rows = await conn.query('select purchased_at from public.purchase');
    assert.equal(rows.length, 1);
    assert.equal(Number(rows[0].purchased_at), 1000);
  });

  test('resending a grant is a no-op', async () => {
    const user = await server.addUser('resend@example.com');
    const conn = server.as(user);
    await upsert(conn, 'reward_grant', SAMPLES.reward_grant, 'ignore', user);
    const again = await upsert(conn, 'reward_grant', { ...SAMPLES.reward_grant, coins: 99 }, 'ignore', user);
    assert.equal(again.length, 0);
    assert.equal(Number((await conn.query('select coins from public.reward_grant'))[0].coins), 11);
  });

  test('a grant must carry coins', async () => {
    const user = await server.addUser('zero-coins@example.com');
    await assert.rejects(
      upsert(server.as(user), 'reward_grant', { ...SAMPLES.reward_grant, coins: 0 }, 'ignore', user),
      /check/i,
    );
  });
});

describe('last-writer-wins tables', () => {
  const TEXT_COLUMN: Record<string, string> = {
    device: 'name',
    preference: 'value_json',
    focus_routine: 'name',
    equipped: 'item_id',
    plan: 'model',
    plan_feedback: 'note',
  };

  for (const table of Object.keys(TEXT_COLUMN)) {
    const column = TEXT_COLUMN[table];
    const value = (suffix: string) => (column === 'value_json' ? JSON.stringify(`v-${suffix}`) : `v-${suffix}`);

    test(`${table}: an older write is ignored and a newer one applies`, async () => {
      const user = await server.addUser(`lww-${table}@example.com`);
      const conn = server.as(user);

      await upsert(conn, table, { ...SAMPLES[table], client_updated_at: 50, [column]: value('new') }, 'merge', user);
      const stale = await upsert(
        conn,
        table,
        { ...SAMPLES[table], client_updated_at: 20, [column]: value('old') },
        'merge',
        user,
      );
      assert.equal(stale.length, 0, 'the stale write was skipped');
      const kept = (await conn.query(`select * from public.${table}`))[0];
      assert.equal(Number(kept.client_updated_at), 50);
      assert.equal(kept[column], 'v-new');

      const newest = await upsert(
        conn,
        table,
        { ...SAMPLES[table], client_updated_at: 80, [column]: value('newest') },
        'merge',
        user,
      );
      assert.equal(newest.length, 1);
      const after = (await conn.query(`select * from public.${table}`))[0];
      assert.equal(Number(after.client_updated_at), 80);
      assert.equal(after[column], 'v-newest');
    });

    test(`${table}: an equal timestamp applies and replaying the same write is harmless`, async () => {
      const user = await server.addUser(`replay-${table}@example.com`);
      const conn = server.as(user);
      await upsert(conn, table, SAMPLES[table], 'merge', user);
      await upsert(conn, table, SAMPLES[table], 'merge', user);
      assert.equal(await count(conn, table), 1);
    });
  }

  test('the server stamps updated_at on an applied write and leaves it alone for a skipped one', async () => {
    const user = await server.addUser('stamp@example.com');
    const conn = server.as(user);
    const stamp = async () =>
      (await conn.query<{ t: string }>('select updated_at::text as t from public.preference'))[0].t;

    await upsert(conn, 'preference', { ...SAMPLES.preference, client_updated_at: 50 }, 'merge', user);
    const first = await stamp();
    await upsert(conn, 'preference', { ...SAMPLES.preference, client_updated_at: 10 }, 'merge', user);
    assert.equal(await stamp(), first, 'a skipped write does not move the cursor');
    await upsert(
      conn,
      'preference',
      { ...SAMPLES.preference, client_updated_at: 60, value_json: '"Other"' },
      'merge',
      user,
    );
    const third = await stamp();
    assert.ok(third > first, 'an applied write moves the cursor forward');
  });

  test('a client cannot choose updated_at: the server overrides it', async () => {
    const user = await server.addUser('override@example.com');
    const conn = server.as(user);
    await upsert(
      conn,
      'usage_interval',
      { ...SAMPLES.usage_interval, updated_at: '2000-01-01T00:00:00Z' },
      'merge',
      user,
    );
    const stamped = (await conn.query<{ t: string }>('select updated_at::text as t from public.usage_interval'))[0].t;
    assert.ok(stamped > '2020', `stamped by the server, not 2000: ${stamped}`);
  });
});

describe('observation tables', () => {
  test('resending a batch of intervals leaves one row each, and an extended interval updates in place', async () => {
    const user = await server.addUser('batch@example.com');
    const conn = server.as(user);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < 5; i++) {
        await upsert(
          conn,
          'usage_interval',
          { device_id: 'dev1', start_at: i * 100, end_at: i * 100 + 50, kind: 'untracked' },
          'merge',
          user,
        );
      }
    }
    assert.equal(await count(conn, 'usage_interval'), 5);
    await upsert(
      conn,
      'usage_interval',
      { device_id: 'dev1', start_at: 400, end_at: 480, kind: 'untracked' },
      'merge',
      user,
    );
    const last = (await conn.query('select end_at from public.usage_interval where start_at = 400'))[0];
    assert.equal(Number(last.end_at), 480);
  });

  test('intervals must have a positive length and a known kind', async () => {
    const user = await server.addUser('invalid@example.com');
    const conn = server.as(user);
    await assert.rejects(
      upsert(conn, 'usage_interval', { ...SAMPLES.usage_interval, end_at: 100 }, 'merge', user),
      /check/i,
    );
    await assert.rejects(
      upsert(conn, 'usage_interval', { ...SAMPLES.usage_interval, kind: 'nap' }, 'merge', user),
      /check/i,
    );
  });

  test('pulling "since T" returns exactly the rows written at or after T, oldest first', async () => {
    const user = await server.addUser('pull@example.com');
    const conn = server.as(user);
    for (let i = 0; i < 6; i++) {
      if (i > 0) await new Promise((resolve) => setTimeout(resolve, 2));
      await upsert(
        conn,
        'usage_interval',
        { device_id: 'dev1', start_at: i * 100, end_at: i * 100 + 50, kind: 'untracked' },
        'merge',
        user,
      );
    }
    const all = await conn.query<{ start_at: string; updated_at: string }>(
      'select start_at, updated_at::text as updated_at from public.usage_interval order by updated_at, start_at',
    );
    assert.deepEqual(
      all.map((r) => Number(r.start_at)),
      [0, 100, 200, 300, 400, 500],
    );
    const page = await conn.query<{ start_at: string }>(
      'select start_at from public.usage_interval where updated_at >= $1 order by updated_at, start_at',
      [all[3].updated_at],
    );
    assert.deepEqual(
      page.map((r) => Number(r.start_at)),
      [300, 400, 500],
    );
  });
});

describe('reset_device_history', () => {
  test('clears one device and keeps coins, purchases, cosmetics, and the other devices', async () => {
    const user = await server.addUser('reset@example.com');
    const other = await server.addUser('reset-other@example.com');
    const conn = server.as(user);
    for (const table of [
      'device',
      'usage_interval',
      'daily_summary',
      'condition_snapshot',
      'focus_session',
      'reward_grant',
      'purchase',
      'equipped',
    ]) {
      await upsert(conn, table, SAMPLES[table], 'merge', user);
    }
    await upsert(conn, 'usage_interval', { ...SAMPLES.usage_interval, device_id: 'dev2' }, 'merge', user);
    await upsert(server.as(other), 'usage_interval', SAMPLES.usage_interval, 'merge', other);

    await conn.query('select public.reset_device_history($1, $2)', ['dev1', 12345]);

    assert.equal(await count(conn, 'usage_interval'), 1, 'only dev2 remains');
    assert.equal((await conn.query('select device_id from public.usage_interval'))[0].device_id, 'dev2');
    for (const table of ['daily_summary', 'condition_snapshot', 'focus_session'])
      assert.equal(await count(conn, table), 0, table);
    for (const table of ['reward_grant', 'purchase', 'equipped']) assert.equal(await count(conn, table), 1, table);
    assert.equal(Number((await conn.query('select history_epoch from public.device'))[0].history_epoch), 12345);
    assert.equal(await count(server.as(other), 'usage_interval'), 1, "another user's history is untouched");
  });

  test('the epoch only moves forward', async () => {
    const user = await server.addUser('epoch@example.com');
    const conn = server.as(user);
    await upsert(conn, 'device', SAMPLES.device, 'merge', user);
    await conn.query('select public.reset_device_history($1, $2)', ['dev1', 500]);
    await conn.query('select public.reset_device_history($1, $2)', ['dev1', 100]);
    assert.equal(Number((await conn.query('select history_epoch from public.device'))[0].history_epoch), 500);
  });

  test('anonymous callers cannot run it', async () => {
    await assert.rejects(
      server.anonymous().query('select public.reset_device_history($1, $2)', ['dev1', 1]),
      /permission denied/i,
    );
  });
});

describe('prune_account_data', () => {
  test('drops intervals before the newest snapshot and the snapshots it supersedes', async () => {
    const user = await server.addUser('prune-intervals@example.com');
    const conn = server.as(user);
    for (const start of [0, 100, 200, 300, 400]) {
      await upsert(
        conn,
        'usage_interval',
        { device_id: 'dev1', start_at: start, end_at: start + 50, kind: 'untracked' },
        'merge',
        user,
      );
    }
    await upsert(
      conn,
      'usage_interval',
      { device_id: 'dev-no-snapshot', start_at: 0, end_at: 50, kind: 'untracked' },
      'merge',
      user,
    );
    await upsert(
      conn,
      'condition_snapshot',
      { device_id: 'dev1', at: 100, engine_version: 'v', fog: 1, buildup: 1 },
      'merge',
      user,
    );
    await upsert(
      conn,
      'condition_snapshot',
      { device_id: 'dev1', at: 300, engine_version: 'v', fog: 2, buildup: 2 },
      'merge',
      user,
    );

    await conn.query('select public.prune_account_data($1)', [Date.UTC(2026, 9, 11)]);

    const remaining = await conn.query(
      'select device_id, start_at from public.usage_interval order by device_id, start_at',
    );
    assert.deepEqual(
      remaining.map((r) => `${r.device_id}:${r.start_at}`),
      ['dev-no-snapshot:0', 'dev1:300', 'dev1:400'],
      'a device without a snapshot keeps everything',
    );
    const snapshots = await conn.query('select at from public.condition_snapshot');
    assert.deepEqual(
      snapshots.map((r) => Number(r.at)),
      [300],
    );
  });

  test('daily summaries are kept for 90 days', async () => {
    const user = await server.addUser('prune-summaries@example.com');
    const conn = server.as(user);
    const now = Date.UTC(2026, 9, 11, 12);
    // 2026-07-13 is exactly 90 days before 2026-10-11.
    for (const date of ['2026-07-12', '2026-07-13', '2026-10-10']) {
      await upsert(conn, 'daily_summary', { ...SAMPLES.daily_summary, local_date: date }, 'merge', user);
    }
    await conn.query('select public.prune_account_data($1)', [now]);
    const dates = (await conn.query('select local_date from public.daily_summary order by local_date')).map(
      (r) => r.local_date,
    );
    assert.deepEqual(dates, ['2026-07-13', '2026-10-10']);
  });

  test('tombstones are purged 30 days after they were written, live rows never', async () => {
    const user = await server.addUser('prune-tombstones@example.com');
    const conn = server.as(user);
    await upsert(conn, 'equipped', { slot: 'hat', item_id: null, deleted: true, client_updated_at: 5 }, 'merge', user);
    await upsert(
      conn,
      'equipped',
      { slot: 'tint', item_id: 'tint-mint', deleted: true, client_updated_at: 5 },
      'merge',
      user,
    );
    await upsert(
      conn,
      'equipped',
      { slot: 'room', item_id: 'room-cozy', deleted: false, client_updated_at: 5 },
      'merge',
      user,
    );
    await upsert(conn, 'focus_routine', { ...SAMPLES.focus_routine, deleted: true }, 'merge', user);
    // An admin edit stands in for waiting a month: age the old hat tombstone and the routine tombstone.
    await ageRows('equipped', user, `slot = 'hat'`, '31 days');
    await ageRows('focus_routine', user, 'true', '31 days');

    await conn.query('select public.prune_account_data($1)', [Date.now()]);

    const slots = (await conn.query('select slot from public.equipped order by slot')).map((r) => r.slot);
    assert.deepEqual(slots, ['room', 'tint'], 'the old tombstone is gone; the recent one and the live row stay');
    assert.equal(await count(conn, 'focus_routine'), 0);
  });

  test("it only ever touches the caller's rows", async () => {
    const alice = await server.addUser('prune-alice@example.com');
    const bob = await server.addUser('prune-bob@example.com');
    for (const user of [alice, bob]) {
      const conn = server.as(user);
      await upsert(
        conn,
        'usage_interval',
        { device_id: 'dev1', start_at: 0, end_at: 50, kind: 'untracked' },
        'merge',
        user,
      );
      await upsert(
        conn,
        'condition_snapshot',
        { device_id: 'dev1', at: 100, engine_version: 'v', fog: 1, buildup: 1 },
        'merge',
        user,
      );
    }
    await server.as(alice).query('select public.prune_account_data($1)', [Date.now()]);
    assert.equal(await count(server.as(alice), 'usage_interval'), 0);
    assert.equal(await count(server.as(bob), 'usage_interval'), 1);
  });
});

describe('account deletion', () => {
  test('deleting the auth user removes every row in every table', async () => {
    const user = await server.addUser('delete-me@example.com');
    const survivor = await server.addUser('survivor@example.com');
    for (const table of TABLES) {
      await upsert(server.as(user), table, SAMPLES[table], 'merge', user);
      await upsert(server.as(survivor), table, SAMPLES[table], 'merge', survivor);
    }
    await server.admin('delete from auth.users where id = $1', [user]);
    for (const table of TABLES) {
      const gone = await server.admin<{ n: string }>(`select count(*) as n from public.${table} where user_id = $1`, [
        user,
      ]);
      const kept = await server.admin<{ n: string }>(`select count(*) as n from public.${table} where user_id = $1`, [
        survivor,
      ]);
      assert.equal(Number(gone[0].n), 0, `${table}: deleted user's rows`);
      assert.equal(Number(kept[0].n), 1, `${table}: other user's rows`);
    }
  });

  test('a device that still holds the old session cannot write after the account is gone', async () => {
    const user = await server.addUser('gone@example.com');
    await server.admin('delete from auth.users where id = $1', [user]);
    // The stale device still presents the old user id.
    await assert.rejects(
      upsert(server.as(user), 'usage_interval', SAMPLES.usage_interval, 'merge', user),
      /foreign key|violates/i,
    );
    await assert.rejects(
      upsert(server.as(user), 'purchase', SAMPLES.purchase, 'ignore', user),
      /foreign key|violates/i,
    );
  });
});

describe('plans and the request log', () => {
  test('a plan has one of four statuses and one of three intensities', async () => {
    const user = await server.addUser('plan-status@example.com');
    const conn = server.as(user);
    for (const status of ['draft', 'active', 'paused', 'archived']) {
      await upsert(conn, 'plan', { ...SAMPLES.plan, id: `p-${status}`, status }, 'merge', user);
    }
    assert.equal(await count(conn, 'plan'), 4);
    await assert.rejects(upsert(conn, 'plan', { ...SAMPLES.plan, id: 'x', status: 'deleted' }, 'merge', user), /check/i);
    await assert.rejects(upsert(conn, 'plan', { ...SAMPLES.plan, id: 'y', intensity: 'extreme' }, 'merge', user), /check/i);
  });

  test('an older status cannot undo a newer one: last writer wins', async () => {
    const user = await server.addUser('plan-lww@example.com');
    const conn = server.as(user);
    await upsert(conn, 'plan', { ...SAMPLES.plan, status: 'active', client_updated_at: 200 }, 'merge', user);
    const stale = await upsert(conn, 'plan', { ...SAMPLES.plan, status: 'archived', client_updated_at: 100 }, 'merge', user);
    assert.equal(stale.length, 0);
    assert.equal((await conn.query('select status from public.plan'))[0].status, 'active');
    await upsert(conn, 'plan', { ...SAMPLES.plan, status: 'paused', client_updated_at: 300 }, 'merge', user);
    assert.equal((await conn.query('select status from public.plan'))[0].status, 'paused');
  });

  test('feedback has two ratings and the days 1 to 7', async () => {
    const user = await server.addUser('plan-feedback@example.com');
    const conn = server.as(user);
    await upsert(conn, 'plan_feedback', { ...SAMPLES.plan_feedback, rating: 'too_hard' }, 'merge', user);
    await assert.rejects(upsert(conn, 'plan_feedback', { ...SAMPLES.plan_feedback, id: 'a', rating: 'loved_it' }, 'merge', user), /check/i);
    await assert.rejects(upsert(conn, 'plan_feedback', { ...SAMPLES.plan_feedback, id: 'b', day: 8 }, 'merge', user), /check/i);
    await assert.rejects(upsert(conn, 'plan_feedback', { ...SAMPLES.plan_feedback, id: 'c', day: 0 }, 'merge', user), /check/i);
  });

  test('a session carries the focus time that insights need', async () => {
    const user = await server.addUser('focus-ms@example.com');
    const conn = server.as(user);
    await upsert(conn, 'focus_session', { ...SAMPLES.focus_session, focus_ms: 1500000 }, 'merge', user);
    assert.equal(Number((await conn.query('select focus_ms from public.focus_session'))[0].focus_ms), 1500000);
  });

  test('no client can read, add, change, or delete the request log', async () => {
    const user = await server.addUser('ai-client@example.com');
    const conn = server.as(user);
    await assert.rejects(conn.query('select * from public.ai_request'), /permission denied/i);
    await assert.rejects(conn.query(`insert into public.ai_request (user_id, model) values ($1, 'm')`, [user]), /permission denied/i);
    await assert.rejects(conn.query(`update public.ai_request set outcome = 'ok'`), /permission denied/i);
    await assert.rejects(conn.query('delete from public.ai_request'), /permission denied/i);
    await assert.rejects(server.anonymous().query('select * from public.ai_request'), /permission denied/i);
  });

  test('the service role records and counts requests per user, as the function does', async () => {
    const alice = await server.addUser('ai-alice@example.com');
    const bob = await server.addUser('ai-bob@example.com');
    const service = server.service();
    for (let i = 0; i < 3; i++) await service.query(`insert into public.ai_request (user_id, model) values ($1, 'openai/gpt-oss-20b')`, [alice]);
    await service.query(`insert into public.ai_request (user_id, model) values ($1, 'openai/gpt-oss-20b')`, [bob]);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const recent = await service.query<{ n: string }>('select count(*) as n from public.ai_request where user_id = $1 and at >= $2', [alice, since]);
    assert.equal(Number(recent[0].n), 3);
    const [{ id }] = await service.query<{ id: string }>(`insert into public.ai_request (user_id, model) values ($1, 'm') returning id`, [alice]);
    await service.query(`update public.ai_request set outcome = 'ok' where id = $1`, [id]);
    assert.equal((await service.query('select outcome from public.ai_request where id = $1', [id]))[0].outcome, 'ok');
    await assert.rejects(service.query(`insert into public.ai_request (user_id, model, outcome) values ($1, 'm', 'weird')`, [alice]), /check/i);
  });

  test('request log rows go away with the account', async () => {
    const user = await server.addUser('ai-delete@example.com');
    await server.service().query(`insert into public.ai_request (user_id, model) values ($1, 'm')`, [user]);
    await server.admin('delete from auth.users where id = $1', [user]);
    const left = await server.admin<{ n: string }>('select count(*) as n from public.ai_request where user_id = $1', [user]);
    assert.equal(Number(left[0].n), 0);
  });
});
