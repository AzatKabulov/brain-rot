/**
 * Coins, purchases, cosmetics, settings, history clearing, interrupted syncs, retention, and the account life cycle:
 * everything that has to stay correct when two phones share one account.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { getPreferences, getMeta } from '../../src/data/repos/basics';
import { coinBalance, getEquipped, listGrants, ownedItemIds, totalEarned } from '../../src/data/repos/rewards';
import { isSyncEnabled, outboxSize } from '../../src/data/repos/sync';
import { loadIntervals } from '../../src/data/repos/usage';
import type { Routine } from '../../src/domain/focus/routines';
import { readBrain } from '../../src/services/condition';
import { accountInfo, confirmCode, deleteAccount, signOut } from '../../src/services/account';
import { endFocus, reconcileFocus, startFocus } from '../../src/services/focus';
import { loadHome } from '../../src/services/home';
import { ingest } from '../../src/services/ingest';
import {
  buyCosmetic,
  clearHistory,
  removeRoutine,
  saveRoutine,
  updatePreferences,
  wearCosmetic,
} from '../../src/services/setup';
import { synchronize } from '../../src/sync/run';
import { SyncError } from '../../src/sync/types';
import { unlock } from '../../src/services/__tests__/testing';
import {
  at,
  CODE,
  dayStart,
  FlakyRemote,
  HOUR,
  MIN,
  signIn,
  sync,
  runAndroidDays,
  World,
  type Phone,
} from './helpers/world';

let world: World;
before(async () => {
  world = await World.create();
});
after(async () => {
  await world.close();
});

let counter = 0;
const nextEmail = () => `account${++counter}@example.com`;
const close = (...phones: Phone[]) => phones.forEach((p) => p.h.db.close());

const oneBlock = (workMin = 25): Routine => ({
  id: 'one',
  name: 'One block',
  kind: 'custom',
  workMin,
  shortBreakMin: 5,
  longBreakMin: 15,
  blocks: 1,
  longBreakEvery: 0,
  builtin: false,
});

/** An Android phone with an idle launcher, signed in, ready for a focus session at `t0`. */
async function readyAndroid(t0: number, email: string) {
  const android = await world.android(t0 - 2 * HOUR);
  android.h.source.add(...unlock(t0 - 90 * MIN));
  await signIn(android, email);
  return android;
}

/** Runs a clean session on `phone` and returns the coins it paid. */
async function focus(phone: Phone, start: number, workMin = 25) {
  phone.h.clock.now = start;
  const session = await startFocus(phone.deps, oneBlock(workMin), null);
  phone.h.clock.now = start + workMin * MIN;
  const result = await endFocus(phone.deps, session.id);
  return { session, result };
}

describe('coins and purchases', () => {
  test('coins earned on one phone are spent and seen on the other, and balances always match', async () => {
    const me = nextEmail();
    const t0 = at(0, 14);
    const android = await readyAndroid(t0, me);
    const iphone = await world.iphone(t0);
    try {
      const { result } = await focus(android, t0, 50);
      assert.equal(result.coins, 55);
      await sync(android);
      await signIn(iphone, me);
      assert.equal(await coinBalance(iphone.h.db), 55);

      const home = await loadHome(iphone.deps);
      assert.equal(home.recentSessions[0].deviceName, 'Android phone');
      assert.equal(home.recentSessions[0].thisDevice, false);

      assert.deepEqual(await buyCosmetic(iphone.deps, 'hat-party'), { ok: true, balance: 15 });
      await sync(iphone);
      await sync(android);
      assert.equal(await coinBalance(android.h.db), 15);
      assert.deepEqual(await ownedItemIds(android.h.db), ['hat-party']);
    } finally {
      close(android, iphone);
    }
  });

  test('two phones that buy the same item offline end up with one purchase and the same balance', async () => {
    const me = nextEmail();
    const t0 = at(0, 14);
    const android = await readyAndroid(t0, me);
    const iphone = await world.iphone(t0);
    try {
      await focus(android, t0, 50);
      await sync(android);
      await signIn(iphone, me);

      // Both are offline now and each buys the same hat.
      android.h.clock.now = t0 + 2 * HOUR;
      iphone.h.clock.now = t0 + 3 * HOUR;
      assert.deepEqual(await buyCosmetic(android.deps, 'hat-party'), { ok: true, balance: 15 });
      assert.deepEqual(await buyCosmetic(iphone.deps, 'hat-party'), { ok: true, balance: 15 });

      await sync(android); // first to reach the server
      await sync(iphone); // its purchase loses; it adopts the winner
      await sync(android);
      assert.equal(await coinBalance(android.h.db), 15, 'not 55 - 80');
      assert.equal(await coinBalance(iphone.h.db), 15);
      assert.equal(await world.rows('purchase', me), 1);
      assert.deepEqual(await ownedItemIds(iphone.h.db), ['hat-party']);
    } finally {
      close(android, iphone);
    }
  });

  test('the same grant arriving twice is counted once', async () => {
    const me = nextEmail();
    const t0 = at(0, 14);
    const android = await readyAndroid(t0, me);
    const iphone = await world.iphone(t0);
    try {
      const { session } = await focus(android, t0);
      await sync(android);
      await signIn(iphone, me);
      for (let i = 0; i < 3; i++) await sync(iphone);
      assert.equal((await listGrants(iphone.h.db, session.id)).length, 2);
      assert.equal(await totalEarned(iphone.h.db), 30);
    } finally {
      close(android, iphone);
    }
  });
});

describe('cosmetics, routines, and settings', () => {
  async function linkedPair() {
    const me = nextEmail();
    const t0 = at(0, 14);
    const android = await readyAndroid(t0, me);
    const iphone = await world.iphone(t0);
    await focus(android, t0, 50);
    await sync(android);
    await signIn(iphone, me);
    await buyCosmetic(android.deps, 'hat-party');
    await sync(android);
    await sync(iphone);
    return { me, t0, android, iphone };
  }

  test('wearing and taking off an item follows the latest change, in both directions', async () => {
    const { t0, android, iphone } = await linkedPair();
    try {
      android.h.clock.now = t0 + 3 * HOUR;
      await wearCosmetic(android.deps, 'hat', 'hat-party');
      await sync(android);
      await sync(iphone);
      assert.deepEqual(await getEquipped(iphone.h.db), { hat: 'hat-party' });

      iphone.h.clock.now = t0 + 4 * HOUR;
      await wearCosmetic(iphone.deps, 'hat', null);
      await sync(iphone);
      await sync(android);
      assert.deepEqual(await getEquipped(android.h.db), {}, 'taking it off travelled as a deletion');

      android.h.clock.now = t0 + 5 * HOUR;
      await wearCosmetic(android.deps, 'hat', 'hat-party');
      await sync(android);
      await sync(iphone);
      assert.deepEqual(await getEquipped(iphone.h.db), { hat: 'hat-party' });
    } finally {
      close(android, iphone);
    }
  });

  test('when both phones change a slot offline, the later change wins on both', async () => {
    const { t0, android, iphone } = await linkedPair();
    try {
      android.h.clock.now = t0 + 3 * HOUR;
      await wearCosmetic(android.deps, 'hat', 'hat-party');
      await sync(android);
      await sync(iphone); // both phones now see the hat worn

      // Offline: Android takes it off, then the iPhone puts it on again, later.
      android.h.clock.now = t0 + 4 * HOUR;
      iphone.h.clock.now = t0 + 4 * HOUR + 5 * MIN;
      await wearCosmetic(android.deps, 'hat', null);
      await wearCosmetic(iphone.deps, 'hat', 'hat-party');
      await sync(iphone);
      await sync(android);
      await sync(iphone);
      assert.deepEqual(await getEquipped(android.h.db), { hat: 'hat-party' });
      assert.deepEqual(await getEquipped(iphone.h.db), { hat: 'hat-party' });

      // And the other way round: Android takes it off later than the iPhone puts it on.
      iphone.h.clock.now = t0 + 6 * HOUR;
      android.h.clock.now = t0 + 6 * HOUR + 5 * MIN;
      await wearCosmetic(iphone.deps, 'hat', 'hat-party');
      await wearCosmetic(android.deps, 'hat', null);
      await sync(android);
      await sync(iphone);
      await sync(android);
      assert.deepEqual(await getEquipped(iphone.h.db), {});
      assert.deepEqual(await getEquipped(android.h.db), {});
    } finally {
      close(android, iphone);
    }
  });

  test('saved routines, edits, and deletions travel; settings sync but setup state stays local', async () => {
    const { t0, android, iphone } = await linkedPair();
    try {
      android.h.clock.now = t0 + 3 * HOUR;
      const saved = await saveRoutine(android.deps, {
        name: 'Deep work',
        workMin: 40,
        shortBreakMin: 8,
        longBreakMin: 20,
        blocks: 3,
        longBreakEvery: 0,
      });
      assert.ok(saved.ok);
      await updatePreferences(android.deps, { name: 'Pip', motion: 'still', onboarded: true });
      await sync(android);
      await sync(iphone);
      assert.deepEqual(
        (await loadHome(iphone.deps)).routines.filter((r) => !r.builtin).map((r) => r.name),
        ['Deep work'],
      );
      const prefs = await getPreferences(iphone.h.db);
      assert.equal(prefs.name, 'Pip');
      assert.equal(prefs.motion, 'still');
      assert.equal(await getMeta(iphone.h.db, 'onboarded'), null);

      // Edit on the iPhone, later; then delete on Android, later still.
      iphone.h.clock.now = t0 + 4 * HOUR;
      const routine = saved.ok ? saved.routine : (undefined as never);
      await saveRoutine(iphone.deps, { ...routine, workMin: 55 });
      await sync(iphone);
      await sync(android);
      assert.equal((await loadHome(android.deps)).routines.find((r) => r.id === routine.id)?.workMin, 55);

      android.h.clock.now = t0 + 5 * HOUR;
      await removeRoutine(android.deps, routine.id);
      await sync(android);
      await sync(iphone);
      assert.equal(
        (await loadHome(iphone.deps)).routines.some((r) => r.id === routine.id),
        false,
      );
    } finally {
      close(android, iphone);
    }
  });
});

describe('clearing history', () => {
  test('clears the account’s copy and the other phone’s, keeps coins, and carries on from fresh data', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-3) + 6 * HOUR);
    const iphone = await world.iphone(dayStart(0));
    try {
      await runAndroidDays(android, -3, -1);
      android.h.clock.now = at(0, 9);
      await ingest(android.deps);
      await signIn(android, me);
      await focus(android, at(0, 10), 25);
      await sync(android);
      iphone.h.clock.now = at(0, 10, 30);
      await signIn(iphone, me);
      assert.ok((await loadIntervals(iphone.h.db, android.h.deviceId)).length > 0);
      const coins = await coinBalance(iphone.h.db);
      assert.ok(coins > 0);

      android.h.clock.now = at(0, 12);
      await clearHistory(android.deps);
      assert.equal(await outboxSize(android.h.db), 0, 'uploads of the deleted history are void');
      await sync(android);
      assert.equal(await world.rows('usage_interval', me), 0);
      assert.equal(await world.rows('condition_snapshot', me), 0);
      assert.equal(await world.rows('focus_session', me), 0);
      assert.ok((await world.rows('reward_grant', me)) > 0, 'coins stay');

      iphone.h.clock.now = at(0, 12, 1);
      await sync(iphone);
      assert.deepEqual(await loadIntervals(iphone.h.db, android.h.deviceId), [], 'the iPhone dropped its copy');
      assert.equal(await coinBalance(iphone.h.db), coins);

      // Android carries on; the iPhone follows with only the new observations.
      android.h.source.add(...unlock(at(0, 12, 5)));
      android.h.clock.now = at(0, 13);
      await ingest(android.deps);
      await sync(android);
      iphone.h.clock.now = at(0, 13, 1);
      await sync(iphone);
      const a = await readBrain(android.h.db, android.h.deviceId, at(0, 13));
      const i = await readBrain(iphone.h.db, android.h.deviceId, at(0, 13));
      assert.ok(Math.abs(a.condition - i.condition) < 1e-9);
      assert.equal(i.coveredUntil, a.coveredUntil);
    } finally {
      close(android, iphone);
    }
  });

  test('a clear made while offline reaches the server before anything new does', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-1) + 6 * HOUR);
    try {
      await runAndroidDays(android, -1, -1);
      android.h.clock.now = at(0, 9);
      await ingest(android.deps);
      await signIn(android, me);
      const before = await world.rows('usage_interval', me);
      assert.ok(before > 0);

      android.h.clock.now = at(0, 10);
      await clearHistory(android.deps);
      assert.equal(await getMeta(android.h.db, 'pending_reset_epoch'), String(at(0, 10)));
      android.h.source.add(...unlock(at(0, 10, 2)));
      android.h.clock.now = at(0, 11);
      await ingest(android.deps);
      await sync(android);
      assert.equal(await getMeta(android.h.db, 'pending_reset_epoch'), '');
      const rows = await world.server.admin<{ start_at: string }>(
        'select start_at from public.usage_interval where user_id = $1',
        [await world.userFor(me)],
      );
      assert.ok(rows.length > 0 && rows.every((r) => Number(r.start_at) >= at(0, 10)), 'only post-clear rows remain');
    } finally {
      close(android);
    }
  });
});

describe('interrupted syncs', () => {
  test('a connection that drops part way loses nothing: the queue keeps what was not sent and the retry finishes', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-2) + 6 * HOUR);
    try {
      await runAndroidDays(android, -2, -1);
      android.h.clock.now = at(0, 9);
      await ingest(android.deps);
      // The device row and the intervals go up; the connection drops before the daily summaries.
      android.account.remoteOverride = (inner) => new FlakyRemote(inner, 2);
      const first = await signIn(android, me);
      assert.equal(first.status, 'failed');
      assert.ok(await isSyncEnabled(android.h.db), 'the phone is linked even though the first upload broke');
      assert.ok((await outboxSize(android.h.db)) > 0, 'unsent rows are still queued');
      assert.ok((await world.rows('usage_interval', me)) > 0, 'what was sent before the drop is on the server');
      assert.equal(await world.rows('daily_summary', me), 0, 'what was not sent is not');

      android.account.remoteOverride = null;
      const outcome = await sync(android);
      assert.equal(outcome.status, 'ok');
      assert.equal(await outboxSize(android.h.db), 0);
      const local = (await loadIntervals(android.h.db, android.h.deviceId)).length;
      assert.equal(await world.rows('usage_interval', me), local, 'the server holds exactly the local intervals');
    } finally {
      close(android);
    }
  });

  test('a failed round reports why, and the phone stays linked', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-1) + 6 * HOUR);
    try {
      await runAndroidDays(android, -1, -1);
      android.h.clock.now = at(0, 9);
      await ingest(android.deps);
      await signIn(android, me);
      android.account.remoteOverride = (inner) => new FlakyRemote(inner, 0);
      await updatePreferences(android.deps, { name: 'Pip' });
      const outcome = await sync(android);
      assert.deepEqual(outcome, { status: 'failed', kind: 'offline', message: 'The connection dropped.' });
      const info = await accountInfo(android.deps);
      assert.equal(info.signedIn, true);
      assert.equal(info.lastError, 'The connection dropped.');
      assert.ok(info.pending > 0);
    } finally {
      close(android);
    }
  });
});

describe('retention', () => {
  test('after a week the phone, the server, and a freshly linked iPhone all describe the same brain', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-11) + 6 * HOUR);
    try {
      // Link early so every day reaches the server, and sync each day like the app does.
      android.h.source.add(...unlock(dayStart(-11) + 7 * HOUR));
      android.h.clock.now = dayStart(-11) + 8 * HOUR;
      await signIn(android, me);
      for (let day = -11; day <= -1; day++) {
        await runAndroidDays(android, day, day);
        await sync(android);
      }
      android.h.clock.now = at(0, 10);
      await ingest(android.deps); // prunes: older observations become a snapshot
      await sync(android);
      android.h.clock.now = at(0, 10) + 25 * HOUR;
      await ingest(android.deps);
      await sync(android); // the daily server tidy-up

      const localIntervals = (await loadIntervals(android.h.db, android.h.deviceId)).length;
      const snapshot = await android.h.db.get<{ at: number }>('SELECT MAX(at) AS at FROM condition_snapshot');
      assert.ok(snapshot?.at, 'Android summarized the old observations in a snapshot');
      const serverBefore = await world.server.admin<{ n: string }>(
        'select count(*) as n from public.usage_interval where user_id = $1 and start_at < $2',
        [await world.userFor(me), snapshot.at],
      );
      assert.equal(Number(serverBefore[0].n), 0, 'the server dropped what the snapshot already covers');
      assert.equal(await world.rows('usage_interval', me), localIntervals);

      const iphone = await world.iphone(at(0, 10));
      try {
        iphone.h.clock.now = at(0, 10) + 25 * HOUR;
        await signIn(iphone, me);
        const t = at(0, 10) + 25 * HOUR;
        const a = await readBrain(android.h.db, android.h.deviceId, t);
        const i = await readBrain(iphone.h.db, android.h.deviceId, t);
        assert.ok(a.fog + a.buildup > 0);
        assert.ok(Math.abs(a.condition - i.condition) < 1e-9, `${a.condition} vs ${i.condition}`);
        assert.equal((await loadIntervals(iphone.h.db, android.h.deviceId)).length, localIntervals);
      } finally {
        close(iphone);
      }
    } finally {
      close(android);
    }
  });
});

describe('the account life cycle', () => {
  test('a wrong code links nothing', async () => {
    const android = await world.android(dayStart(-1) + 6 * HOUR);
    try {
      await assert.rejects(
        confirmCode(android.deps, 'x@example.com', '000000'),
        (e: unknown) => e instanceof SyncError && e.kind === 'auth',
      );
      assert.equal(await isSyncEnabled(android.h.db), false);
      assert.equal(await getMeta(android.h.db, 'account_id'), null);
    } finally {
      close(android);
    }
  });

  test('signing out keeps the data and stops syncing; signing back in resumes without duplicates', async () => {
    const me = nextEmail();
    const t0 = at(0, 14);
    const android = await readyAndroid(t0, me);
    try {
      await focus(android, t0);
      await sync(android);
      const grantsBefore = await world.rows('reward_grant', me);

      await signOut(android.deps);
      assert.equal(await isSyncEnabled(android.h.db), false);
      assert.equal(await coinBalance(android.h.db), 30, 'nothing was deleted');
      await updatePreferences(android.deps, { name: 'OfflinePip' });
      assert.equal(await outboxSize(android.h.db), 0, 'a signed-out phone queues nothing');

      await signIn(android, me);
      assert.equal(await world.rows('reward_grant', me), grantsBefore, 'no duplicate coins');
      const rows = await world.server.admin<{ value_json: string }>(
        `select value_json from public.preference where user_id = $1 and key = 'name'`,
        [await world.userFor(me)],
      );
      assert.equal(rows[0].value_json, 'OfflinePip', 'what changed while signed out was uploaded on return');
    } finally {
      close(android);
    }
  });

  test('a phone that belongs to one account refuses to join another', async () => {
    const android = await world.android(dayStart(-1) + 6 * HOUR);
    try {
      await signIn(android, 'first@example.com');
      await signOut(android.deps);
      const result = await confirmCode(android.deps, 'second@example.com', CODE);
      assert.deepEqual(result, { ok: false, reason: 'other-account' });
      assert.equal(await isSyncEnabled(android.h.db), false);
      assert.deepEqual(await confirmCode(android.deps, 'first@example.com', CODE).then((r) => r.ok), true);
    } finally {
      close(android);
    }
  });

  test('deleting the account removes the server data and clears this phone; an offline phone cannot bring it back', async () => {
    const me = nextEmail();
    const t0 = at(0, 14);
    const android = await readyAndroid(t0, me);
    const iphone = await world.iphone(t0);
    try {
      await focus(android, t0);
      await sync(android);
      await signIn(iphone, me);
      assert.equal(await coinBalance(iphone.h.db), 30);

      // The iPhone goes offline and keeps working: it earns a purchase and changes a setting.
      await buyCosmetic(iphone.deps, 'hat-party').catch(() => undefined);
      await updatePreferences(iphone.deps, { name: 'StalePip' });
      assert.ok((await outboxSize(iphone.h.db)) > 0);

      // Meanwhile the Android phone deletes the account.
      const userId = await world.userFor(me);
      await deleteAccount(android.deps);
      for (const table of ['usage_interval', 'reward_grant', 'purchase', 'device', 'focus_session', 'preference']) {
        const rows = await world.server.admin<{ n: string }>(
          `select count(*) as n from public.${table} where user_id = $1`,
          [userId],
        );
        assert.equal(Number(rows[0].n), 0, `${table} is gone from the server`);
      }
      assert.equal(await coinBalance(android.h.db), 0, 'this phone forgot the synced data too');
      assert.equal(await isSyncEnabled(android.h.db), false);
      assert.equal((await accountInfo(android.deps)).signedIn, false);

      // The stale iPhone comes back online. Its sync is refused, and it wipes instead of re-uploading.
      iphone.h.clock.now = t0 + 5 * HOUR;
      const outcome = await sync(iphone);
      assert.equal(outcome.status, 'failed');
      assert.equal(outcome.status === 'failed' && outcome.kind, 'account-gone');
      assert.equal(await isSyncEnabled(iphone.h.db), false);
      assert.equal(await outboxSize(iphone.h.db), 0);
      assert.equal(await coinBalance(iphone.h.db), 0);
      const after = await world.server.admin<{ n: string }>(
        'select count(*) as n from public.preference where user_id = $1',
        [userId],
      );
      assert.equal(Number(after[0].n), 0, 'nothing came back from the stale phone');

      // It can start over with a brand new account.
      const fresh = await confirmCode(iphone.deps, 'new@example.com', CODE);
      assert.equal(fresh.ok, true);
    } finally {
      close(android, iphone);
    }
  });

  test('uploads to a deleted account are rejected by the server and stay queued locally', async () => {
    const me = nextEmail();
    const android = await world.android(dayStart(-1) + 6 * HOUR);
    try {
      await runAndroidDays(android, -1, -1);
      android.h.clock.now = at(0, 9);
      await ingest(android.deps);
      await signIn(android, me);
      await updatePreferences(android.deps, { name: 'Late' });
      const remote = await android.account.remote();
      await world.server.admin('delete from auth.users where id = $1', [await world.userFor(me)]);
      await assert.rejects(
        synchronize(
          android.h.db,
          remote!,
          { userId: remote!.userId, deviceId: android.h.deviceId, now: at(0, 9, 5) },
          { platform: 'android', name: 'Android phone', coveredUntil: at(0, 9) },
        ),
        (e: unknown) => e instanceof SyncError && e.kind === 'account-gone',
      );
      assert.ok((await outboxSize(android.h.db)) > 0);
    } finally {
      close(android);
    }
  });

  test('reconciling a settled session twice never pays twice', async () => {
    const me = nextEmail();
    const t0 = at(0, 14);
    const android = await readyAndroid(t0, me);
    try {
      const { session } = await focus(android, t0);
      const again = await reconcileFocus(android.deps);
      assert.equal(again.settled.filter((r) => r.fresh).length, 0);
      assert.equal((await listGrants(android.h.db, session.id)).length, 2);
    } finally {
      close(android);
    }
  });
});
