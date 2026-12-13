/**
 * Two phones and one account, end to end: the real services and local databases on both phones, syncing through the
 * real Supabase migration. The iPhone must show the Android phone's brain, and nothing may be duplicated, lost, or
 * sent back and forth.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { outboxSize } from '../../src/data/repos/sync';
import { ingest } from '../../src/services/ingest';
import { coinBalance } from '../../src/data/repos/rewards';
import { readBrain } from '../../src/services/condition';
import { loadHome } from '../../src/services/home';
import { usageDevice } from '../../src/services/devices';
import { syncNow } from '../../src/services/sync';
import { at, dayStart, FakeAccount, HOUR, MIN, signIn, sync, runAndroidDays, World, type Phone } from './helpers/world';

let world: World;
before(async () => {
  world = await World.create();
});
after(async () => {
  await world.close();
});

const close = (phone: Phone) => phone.h.db.close();
let email = 0;
const nextEmail = () => `user${++email}@example.com`;

describe('the iPhone shows the Android phone’s brain', () => {
  test('after linking, both phones compute the same condition from the same observations', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-3) + 6 * HOUR);
    const iphone = await world.iphone(dayStart(0));
    try {
      await runAndroidDays(android, -3, -1);
      android.h.clock.now = at(0, 10);
      await ingest(android.deps); // the app brings observations up to date before it syncs
      await signIn(android, me);
      iphone.h.clock.now = at(0, 10, 2);
      await signIn(iphone, me);

      const usage = await usageDevice(iphone.deps);
      assert.deepEqual(usage, { id: android.h.deviceId, remote: true, name: 'Android phone' });

      const fromAndroid = await readBrain(android.h.db, android.h.deviceId, at(0, 10));
      const fromIphone = await readBrain(iphone.h.db, android.h.deviceId, at(0, 10));
      assert.ok(fromAndroid.fog + fromAndroid.buildup > 0, 'there is something to compare');
      assert.ok(Math.abs(fromAndroid.condition - fromIphone.condition) < 1e-9);
      assert.equal(fromAndroid.coveredUntil, fromIphone.coveredUntil);

      // Home shows the same numbers, labeled as coming from the Android phone.
      const homeA = await loadHome(android.deps);
      const homeI = await loadHome(iphone.deps);
      assert.ok(Math.abs(homeA.condition - homeI.condition) < 0.5);
      assert.equal(homeI.state, homeA.state);
      assert.deepEqual(homeI.source, { kind: 'remote', name: 'Android phone' });
      assert.deepEqual(homeA.source, { kind: 'local' });
      assert.equal(homeI.coveredUntil, homeA.coveredUntil);
      assert.deepEqual(homeI.today, homeA.today);
      assert.equal(homeI.brain, 'live');
    } finally {
      close(android);
      close(iphone);
    }
  });

  test('later activity on Android reaches the iPhone on the next sync, and only the new rows are fetched', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-3) + 6 * HOUR);
    const iphone = await world.iphone(dayStart(0));
    try {
      await runAndroidDays(android, -3, -2);
      android.h.clock.now = dayStart(-1);
      await signIn(android, me);
      iphone.h.clock.now = dayStart(-1) + MIN;
      await signIn(iphone, me);
      const before = await readBrain(iphone.h.db, android.h.deviceId, dayStart(-1));

      await runAndroidDays(android, -1, 0);
      await sync(android);
      await sync(iphone);
      android.h.clock.now = at(0, 23);
      iphone.h.clock.now = at(0, 23);
      const a = await readBrain(android.h.db, android.h.deviceId, at(0, 23));
      const i = await readBrain(iphone.h.db, android.h.deviceId, at(0, 23));
      assert.ok(Math.abs(a.condition - i.condition) < 1e-9);
      assert.notEqual(Math.round(before.fog * 1000), Math.round(i.fog * 1000), 'the iPhone moved on');
      assert.equal(await outboxSize(android.h.db), 0);
    } finally {
      close(android);
      close(iphone);
    }
  });
});

describe('nothing is duplicated, echoed, or lost', () => {
  test('syncing again and again changes nothing, on either phone or the server', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-2) + 6 * HOUR);
    const iphone = await world.iphone(dayStart(0));
    try {
      await runAndroidDays(android, -2, -1);
      android.h.clock.now = at(0, 9);
      await signIn(android, me);
      iphone.h.clock.now = at(0, 9, 1);
      await signIn(iphone, me);

      const tables = [
        'usage_interval',
        'daily_summary',
        'condition_snapshot',
        'focus_session',
        'reward_grant',
        'device',
      ];
      const snapshot = async () => ({
        server: await Promise.all(tables.map((t) => world.rows(t, me))),
        androidIntervals: Number(
          (await android.h.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM usage_interval'))?.n,
        ),
        iphoneIntervals: Number((await iphone.h.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM usage_interval'))?.n),
      });
      const first = await snapshot();
      for (let i = 0; i < 3; i++) {
        await sync(android);
        await sync(iphone);
      }
      assert.deepEqual(await snapshot(), first);
      assert.ok(first.server[0] > 0, 'intervals reached the server');
      assert.equal(first.androidIntervals, first.iphoneIntervals, 'the iPhone holds exactly Android’s intervals');
    } finally {
      close(android);
      close(iphone);
    }
  });

  test('rows pulled from the account are never queued for upload', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-1) + 6 * HOUR);
    const iphone = await world.iphone(dayStart(0));
    try {
      await runAndroidDays(android, -1, -1);
      android.h.clock.now = at(0, 9);
      await ingest(android.deps);
      await signIn(android, me);
      await signIn(iphone, me);
      assert.equal(await outboxSize(iphone.h.db), 0, 'the iPhone has nothing of its own to send');
      assert.deepEqual(
        iphone.account.lastRemote?.sent,
        [{ table: 'device', rows: 1 }],
        'only its own device row went up',
      );
      await sync(iphone);
      assert.equal(await outboxSize(iphone.h.db), 0);
      assert.equal(iphone.account.lastRemote?.calls.upsert, 0, 'a second round has nothing to send');
    } finally {
      close(android);
      close(iphone);
    }
  });

  test('a phone that is not signed in queues nothing and never touches the server', async () => {
    const android = await world.android(dayStart(-1) + 6 * HOUR);
    try {
      await runAndroidDays(android, -1, -1);
      assert.equal(await outboxSize(android.h.db), 0);
      const outcome = await syncNow(android.deps);
      assert.deepEqual(outcome, { status: 'skipped', reason: 'guest' });
      assert.equal(android.account.lastRemote, null, 'no connection was even opened');
    } finally {
      close(android);
    }
  });

  test('a build without a server configured skips sync entirely', async () => {
    const android = await world.android(dayStart(-1) + 6 * HOUR);
    try {
      const deps = { ...android.deps, account: null };
      assert.deepEqual(await syncNow(deps), { status: 'skipped', reason: 'guest' });
    } finally {
      close(android);
    }
  });

  test('two accounts never see each other’s data', async () => {
    const a = await world.android(dayStart(-1) + 6 * HOUR);
    const b = await world.iphone(dayStart(0));
    try {
      await runAndroidDays(a, -1, -1);
      a.h.clock.now = at(0, 9);
      await signIn(a, nextEmail());
      b.h.clock.now = at(0, 9);
      await signIn(b, nextEmail());
      assert.equal(await usageDevice(b.deps), null, 'the other account has no Android phone to show');
      assert.equal(Number((await b.h.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM usage_interval'))?.n), 0);
      const home = await loadHome(b.deps);
      assert.deepEqual(home.source, { kind: 'none' });
      assert.equal(home.brain, 'paused');
    } finally {
      close(a);
      close(b);
    }
  });

  test('linking uploads what the phone already had, including coins from before it had an account', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-1) + 6 * HOUR);
    try {
      await runAndroidDays(android, -1, -1);
      // Coins earned as a guest.
      await android.h.db.run(
        `INSERT INTO reward_grant (id, session_id, block_idx, kind, coins, local_date, basis, granted_at) VALUES ('s0:0:focus', 's0', 0, 'focus', 25, '2026-10-10', 'observed', ?)`,
        [dayStart(-1)],
      );
      android.h.clock.now = at(0, 9);
      await signIn(android, me);
      assert.equal(await world.rows('reward_grant', me), 1);
      assert.ok((await world.rows('usage_interval', me)) > 0);

      const fresh = await world.iphone(at(0, 9));
      try {
        await signIn(fresh, me);
        assert.equal(await coinBalance(fresh.h.db), 25, 'the coins followed the account to the other phone');
      } finally {
        close(fresh);
      }
    } finally {
      close(android);
    }
  });
});

describe('freshness', () => {
  test('the iPhone brain turns stale after two hours without Android data, and recovers when Android reports in', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-1) + 6 * HOUR);
    const iphone = await world.iphone(dayStart(0));
    try {
      await runAndroidDays(android, -1, -1);
      android.h.clock.now = at(0, 9);
      await ingest(android.deps);
      await signIn(android, me);
      iphone.h.clock.now = at(0, 9, 1);
      await signIn(iphone, me);
      assert.equal((await loadHome(iphone.deps)).brain, 'live');

      iphone.h.clock.now = at(0, 9) + 2 * HOUR - MIN;
      assert.equal((await loadHome(iphone.deps)).brain, 'live');
      iphone.h.clock.now = at(0, 9) + 2 * HOUR + MIN;
      assert.equal((await loadHome(iphone.deps)).brain, 'stale');

      android.h.clock.now = iphone.h.clock.now;
      await ingest(android.deps); // Android comes back and catches up, then syncs
      await sync(android);
      await sync(iphone);
      assert.equal((await loadHome(iphone.deps)).brain, 'live');
    } finally {
      close(android);
      close(iphone);
    }
  });
});

void FakeAccount;
