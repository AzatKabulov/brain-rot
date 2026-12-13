/**
 * Focus on the iPhone. It cannot see other apps, so its sessions are timer-based: recovery is projected until the
 * Android phone reports the time, then coins settle from what Android actually observed, once. If Android never
 * reports, the session settles as timer-based after a day. Plus the one-active-session rule and overlapping sessions.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { listGrants, coinBalance } from '../../src/data/repos/rewards';
import { getSession } from '../../src/data/repos/focus';
import type { Routine } from '../../src/domain/focus/routines';
import { readBrain } from '../../src/services/condition';
import { endFocus, otherActiveSession, reconcileFocus, startFocus } from '../../src/services/focus';
import { loadHome } from '../../src/services/home';
import { ingest } from '../../src/services/ingest';
import { typicalDay } from '../../src/services/__tests__/testing';
import { at, dayStart, HOUR, MIN, signIn, sync, World, type Phone } from './helpers/world';

let world: World;
before(async () => {
  world = await World.create();
});
after(async () => {
  await world.close();
});

let counter = 0;
const nextEmail = () => `focus${++counter}@example.com`;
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

const T = at(-1, 21, 0); // Android's last observation: the evening after some scrolling

/** An Android phone that has observed up to `T` and an iPhone linked to the same account. */
async function pair() {
  const me = nextEmail();
  const android = await world.android(dayStart(-1) + 6 * HOUR);
  android.h.source.add(...typicalDay(dayStart(-1)));
  android.h.clock.now = T;
  await ingest(android.deps);
  await signIn(android, me);
  const iphone = await world.iphone(T);
  iphone.h.clock.now = T + MIN;
  await signIn(iphone, me);
  return { me, android, iphone };
}

describe('a session on the iPhone', () => {
  test('recovery is projected while Android has not reported yet, and the coins wait for it', async () => {
    const { android, iphone } = await pair();
    try {
      iphone.h.clock.now = T + 9 * MIN;
      const before = await loadHome(iphone.deps);
      assert.equal(before.projected, false);
      assert.ok(before.fog > 0, 'there is fog to clear after the evening on Android');

      iphone.h.clock.now = T + 10 * MIN;
      const session = await startFocus(iphone.deps, oneBlock(25), null);
      assert.equal(session.basis, 'timer');
      assert.equal(iphone.h.monitor.started.length, 0, 'the iPhone has no reminder service');

      iphone.h.clock.now = T + 35 * MIN;
      const during = await loadHome(iphone.deps);
      assert.equal(during.projected, true);
      assert.ok(during.fog < before.fog, `projected focus clears fog: ${during.fog} < ${before.fog}`);
      assert.equal(during.coveredUntil, T, 'real observations still end where Android left off');
      assert.equal(during.brain, 'live');

      const result = await endFocus(iphone.deps, session.id);
      assert.equal(result.pending, true);
      assert.equal(result.coins, 0);
      assert.equal(await coinBalance(iphone.h.db), 0);
      assert.equal((await getSession(iphone.h.db, session.id))?.settledAt, null);
      void android;
    } finally {
      close(android, iphone);
    }
  });

  test('when Android reports the time, the session settles from what Android observed, exactly once, on both phones', async () => {
    const { android, iphone } = await pair();
    try {
      iphone.h.clock.now = T + 10 * MIN;
      const session = await startFocus(iphone.deps, oneBlock(25), null);
      iphone.h.clock.now = T + 35 * MIN;
      await endFocus(iphone.deps, session.id);

      // Android was idle in its launcher the whole time: 25 eligible minutes. It reports in.
      android.h.clock.now = T + 40 * MIN;
      await ingest(android.deps);
      await sync(android);
      iphone.h.clock.now = T + 41 * MIN;
      await sync(iphone);

      const settled = await reconcileFocus(iphone.deps);
      const fresh = settled.settled.filter((r) => r.fresh);
      assert.equal(fresh.length, 1);
      assert.equal(fresh[0].coins, 30);
      assert.ok(fresh[0].grants.every((g) => g.basis === 'observed'));
      assert.equal((await reconcileFocus(iphone.deps)).settled.filter((r) => r.fresh).length, 0, 'never twice');

      const home = await loadHome(iphone.deps);
      assert.equal(home.projected, false, 'real observations replaced the projection');
      assert.equal(home.balance, 30);

      await sync(iphone);
      await sync(android);
      assert.equal(await coinBalance(android.h.db), 30);
      assert.equal((await listGrants(android.h.db, session.id)).length, 2);

      // Both phones now describe the same brain, including the iPhone's focus time.
      const a = await readBrain(android.h.db, android.h.deviceId, T + 40 * MIN);
      const i = await readBrain(iphone.h.db, android.h.deviceId, T + 40 * MIN);
      assert.ok(Math.abs(a.condition - i.condition) < 1e-9);
    } finally {
      close(android, iphone);
    }
  });

  test('minutes Android spent in tracked apps during an iPhone session are not eligible', async () => {
    const { android, iphone } = await pair();
    try {
      iphone.h.clock.now = T + 10 * MIN;
      const session = await startFocus(iphone.deps, oneBlock(25), null);
      iphone.h.clock.now = T + 35 * MIN;
      await endFocus(iphone.deps, session.id);

      // On Android the user scrolls TikTok for 10 minutes in the middle of it.
      const { openApp, leaveApp } = await import('../../src/services/__tests__/testing');
      android.h.source.add(
        ...openApp(T + 15 * MIN, 'com.zhiliaoapp.musically'),
        ...leaveApp(T + 25 * MIN, 'com.zhiliaoapp.musically'),
      );
      android.h.clock.now = T + 40 * MIN;
      await ingest(android.deps);
      await sync(android);
      iphone.h.clock.now = T + 41 * MIN;
      await sync(iphone);

      const [result] = (await reconcileFocus(iphone.deps)).settled.filter((r) => r.fresh);
      const block = result.settlement?.blocks[0];
      assert.ok(block);
      assert.ok(Math.abs(block.eligibleMs - 15 * MIN) < 5, `15 eligible minutes, got ${block.eligibleMs / MIN}`);
      assert.ok(Math.abs(block.useMs - 10 * MIN) < 5);
      assert.equal(result.grants.find((g) => g.kind === 'focus')?.coins, 15);
    } finally {
      close(android, iphone);
    }
  });

  test('if Android never reports, the session settles as timer-based after a day, and not before', async () => {
    const { android, iphone } = await pair();
    try {
      iphone.h.clock.now = T + 10 * MIN;
      const session = await startFocus(iphone.deps, oneBlock(25), null);
      iphone.h.clock.now = T + 35 * MIN;
      await endFocus(iphone.deps, session.id);

      iphone.h.clock.now = T + 35 * MIN + 23 * HOUR;
      assert.equal((await reconcileFocus(iphone.deps)).settled.filter((r) => r.fresh).length, 0);
      assert.equal((await loadHome(iphone.deps)).balance, 0);

      iphone.h.clock.now = T + 35 * MIN + 24 * HOUR + MIN;
      const [result] = (await reconcileFocus(iphone.deps)).settled.filter((r) => r.fresh);
      assert.equal(result.coins, 30);
      assert.ok(
        result.grants.every((g) => g.basis === 'timer'),
        'labeled timer-based',
      );
      const home = await loadHome(iphone.deps);
      assert.equal(home.projected, false, 'unobserved time is never projected as rest after the wait');
      assert.equal(home.brain, 'stale');
    } finally {
      close(android, iphone);
    }
  });

  test('an iPhone with no Android phone linked settles immediately as timer-based', async () => {
    const lonely = await world.iphone(T);
    try {
      await signIn(lonely, nextEmail());
      lonely.h.clock.now = T + 10 * MIN;
      const session = await startFocus(lonely.deps, oneBlock(25), null);
      lonely.h.clock.now = T + 35 * MIN;
      const result = await endFocus(lonely.deps, session.id);
      assert.equal(result.pending, false);
      assert.equal(result.coins, 30);
      assert.ok(result.grants.every((g) => g.basis === 'timer'));
    } finally {
      close(lonely);
    }
  });
});

describe('one active session', () => {
  test('a session running on one phone is visible on the other until it ends', async () => {
    const { android, iphone } = await pair();
    try {
      android.h.clock.now = T + 10 * MIN;
      android.h.source.add(); // Android is observing, so its session is observed
      const session = await startFocus(android.deps, oneBlock(25), 'Revise');
      await sync(android);
      iphone.h.clock.now = T + 12 * MIN;
      await sync(iphone);

      const other = await otherActiveSession(iphone.deps);
      assert.equal(other?.session.id, session.id);
      assert.equal(other?.deviceId, android.h.deviceId);
      const home = await loadHome(iphone.deps);
      assert.equal(home.otherSession?.deviceName, 'Android phone');
      assert.equal(home.otherSession?.session.intention, 'Revise');

      // After the planned end it is no longer running, even if Android never closed it.
      iphone.h.clock.now = T + 36 * MIN;
      assert.equal(await otherActiveSession(iphone.deps), null);
      assert.equal((await loadHome(iphone.deps)).otherSession, null);
    } finally {
      close(android, iphone);
    }
  });

  test('once Android ends it, the iPhone no longer shows it', async () => {
    const { android, iphone } = await pair();
    try {
      android.h.clock.now = T + 10 * MIN;
      const session = await startFocus(android.deps, oneBlock(25), null);
      await sync(android);
      iphone.h.clock.now = T + 12 * MIN;
      await sync(iphone);
      assert.ok(await otherActiveSession(iphone.deps));

      android.h.clock.now = T + 15 * MIN;
      await endFocus(android.deps, session.id);
      await sync(android);
      iphone.h.clock.now = T + 16 * MIN;
      await sync(iphone);
      assert.equal(await otherActiveSession(iphone.deps), null);
    } finally {
      close(android, iphone);
    }
  });

  test('a phone never reports its own session as "elsewhere"', async () => {
    const { android, iphone } = await pair();
    try {
      android.h.clock.now = T + 10 * MIN;
      await startFocus(android.deps, oneBlock(25), null);
      assert.equal(await otherActiveSession(android.deps), null);
    } finally {
      close(android, iphone);
    }
  });
});

describe('overlapping sessions from two offline phones', () => {
  test('the earlier session keeps the shared minutes, and both phones agree on the brain', async () => {
    const { android, iphone } = await pair();
    try {
      // Both phones are linked, then both lose their connection and run a session.
      android.h.clock.now = T + 10 * MIN;
      const first = await startFocus(android.deps, oneBlock(25), null);
      android.h.clock.now = T + 35 * MIN;
      await endFocus(android.deps, first.id);

      iphone.h.clock.now = T + 20 * MIN;
      const second = await startFocus(iphone.deps, oneBlock(25), null); // overlaps 20–35
      iphone.h.clock.now = T + 45 * MIN;
      await endFocus(iphone.deps, second.id);

      // They reconnect.
      android.h.clock.now = T + 50 * MIN;
      await ingest(android.deps);
      await sync(android);
      iphone.h.clock.now = T + 51 * MIN;
      await sync(iphone);
      await sync(android);

      const a = await readBrain(android.h.db, android.h.deviceId, T + 50 * MIN);
      const i = await readBrain(iphone.h.db, android.h.deviceId, T + 50 * MIN);
      assert.ok(Math.abs(a.condition - i.condition) < 1e-9);

      // The iPhone is paid only for the minutes after the earlier session ended: 35–45, not 20–45.
      const [result] = (await reconcileFocus(iphone.deps)).settled.filter((r) => r.session.id === second.id);
      assert.equal(result.fresh, true);
      assert.equal(result.grants.find((g) => g.kind === 'focus')?.coins, 10);
      // And Android was paid in full for its own.
      assert.equal((await listGrants(android.h.db, first.id)).find((g) => g.kind === 'focus')?.coins, 25);
    } finally {
      close(android, iphone);
    }
  });
});
