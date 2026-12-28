/**
 * Phase 7 end-to-end two-phone hardening suite (PLAN.md Phase 7 task 5):
 * runs against a real Postgres schema (PGlite) with simulated Android + iPhone devices through
 * fresh linking, offline edits & flaky network recovery, history clear propagation, and account deletion.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { BUILTIN_ROUTINES } from '../../src/domain/focus/routines';
import { deleteAccount } from '../../src/services/account';
import { endFocus, startFocus } from '../../src/services/focus';
import { loadHome } from '../../src/services/home';
import { planReadiness } from '../../src/services/plan';
import { buyCosmetic, clearHistory, updatePreferences, wearCosmetic } from '../../src/services/setup';
import { dayStart, FlakyRemote, HOUR, MIN, runAndroidDays, signIn, sync, World } from './helpers/world';

const NAMES = new Map([
  ['com.zhiliaoapp.musically', 'TikTok'],
  ['com.instagram.android', 'Instagram'],
]);
const pomodoro = BUILTIN_ROUTINES.find((r) => r.id === 'pomodoro')!;

describe('Phase 7 two-phone end-to-end hardening', () => {
  let world: World;
  beforeEach(async () => {
    world = await World.create();
  });
  afterEach(() => world.close());

  test('full lifecycle: 7-day link -> offline edits & flaky reconnect -> clear history -> offline delete wipe', async () => {
    const android = await world.android(dayStart(0));
    const iphone = await world.iphone(dayStart(0));
    try {
      // 1. Android runs 7 real days locally as a guest, runs two focus blocks, buys & wears a hat.
      await runAndroidDays(android, 0, 7);
      const t = dayStart(7) + 23 * HOUR + 50 * MIN;
      android.h.clock.now = t;
      iphone.h.clock.now = t;

      const s1 = await startFocus(android.deps, { ...pomodoro, blocks: 1 }, 'Study');
      android.h.clock.now += 25 * MIN;
      await endFocus(android.deps, s1.id);
      const s2 = await startFocus(android.deps, { ...pomodoro, blocks: 1 }, 'Review');
      android.h.clock.now += 25 * MIN;
      await endFocus(android.deps, s2.id);

      assert.equal((await buyCosmetic(android.deps, 'hat-party')).ok, true);
      await wearCosmetic(android.deps, 'hat', 'hat-party');

      // 2. Both phones link to the same account; iPhone matches Android condition, balance, cosmetics, and 7-day readiness.
      await signIn(android);
      iphone.h.clock.now = android.h.clock.now;
      await signIn(iphone);

      const hA = await loadHome(android.deps);
      const hI = await loadHome(iphone.deps);
      assert.ok(Math.abs(hA.condition - hI.condition) < 1e-9);
      assert.equal(hI.balance, hA.balance);
      assert.deepEqual(hI.equipped, { hat: 'hat-party' });
      assert.equal((await planReadiness(iphone.deps, NAMES)).kind, 'ready');

      // 3. Offline / flaky network: Android changes brain name while disconnected; iPhone takes off hat.
      android.account.remoteOverride = (inner) => new FlakyRemote(inner, 0);
      await updatePreferences(android.deps, { name: 'Mochi' });
      const failed = await sync(android);
      assert.equal(failed.status, 'failed');
      if (failed.status === 'failed') assert.equal(failed.kind, 'offline');

      // iPhone takes off hat a minute later while Android is offline.
      iphone.h.clock.now += MIN;
      await wearCosmetic(iphone.deps, 'hat', null);
      await sync(iphone);

      // Network returns: both sync cleanly with no duplicate coins and latest preference/cosmetic state converged.
      android.account.remoteOverride = null;
      assert.equal((await sync(android)).status, 'ok');
      assert.equal((await sync(iphone)).status, 'ok');
      assert.equal((await loadHome(iphone.deps)).prefs.name, 'Mochi');
      assert.deepEqual((await loadHome(android.deps)).equipped, {});
      assert.equal((await loadHome(android.deps)).balance, (await loadHome(iphone.deps)).balance);

      // 4. Clear history on Android propagates to iPhone while preserving coins and purchases.
      android.h.clock.now += 5 * MIN;
      iphone.h.clock.now = android.h.clock.now;
      await clearHistory(android.deps);
      await sync(android);
      await sync(iphone);
      assert.equal((await loadHome(iphone.deps)).owned.includes('hat-party'), true);
      assert.equal((await loadHome(iphone.deps)).balance, (await loadHome(android.deps)).balance);

      // 5. Account deletion on Android while iPhone is offline; stale iPhone wipes on reconnect and never re-uploads.
      await deleteAccount(android.deps);
      assert.equal(await world.rows('device', 'me@example.com'), 0);
      assert.equal(await world.rows('reward_grant', 'me@example.com'), 0);

      // iPhone makes an offline edit before reconnecting, then syncs -> must recognize account-gone and wipe.
      await updatePreferences(iphone.deps, { name: 'Ghost' });
      const staleSync = await sync(iphone);
      assert.equal(staleSync.status, 'failed');
      if (staleSync.status === 'failed') assert.equal(staleSync.kind, 'account-gone');
      assert.equal((await loadHome(iphone.deps)).account.signedIn, false);
      assert.equal(await world.rows('preference', 'me@example.com'), 0);
    } finally {
      android.h.db.close();
      iphone.h.db.close();
    }
  });
});
