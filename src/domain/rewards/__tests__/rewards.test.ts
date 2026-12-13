import type { BlockSettlement, SessionSettlement } from '../../condition/engine';
import { MINUTE_MS } from '../../usage/types';
import { canBuy, COSMETIC_CATALOG } from '../catalog';
import { COIN_RULES, computeGrants, grantId, localDateOf } from '../coins';

const NOW = new Date(2026, 9, 11, 15, 0, 0).getTime();
const min = (n: number) => n * MINUTE_MS;
const block = (eligible: number, extra: Partial<BlockSettlement> = {}): BlockSettlement => ({
  eligibleMs: min(eligible),
  useMs: 0,
  gapMs: 0,
  completed: true,
  bonus: [1, 1],
  ...extra,
});
const settlement = (blocks: BlockSettlement[], id = 's1'): SessionSettlement => ({ id, qualifiedAtMs: 1, blocks });
const run = (blocks: BlockSettlement[], grantedToday = 0, id = 's1') =>
  computeGrants({ settlement: settlement(blocks, id), sessionStart: NOW, grantedToday, now: NOW });

test('a clean 25-minute block earns a coin per minute plus a completion bonus of five', () => {
  const grants = run([block(25)]);
  expect(grants.map((g) => [g.id, g.kind, g.coins])).toEqual([
    ['s1:0:focus', 'focus', 25],
    ['s1:0:completion', 'completion', 5],
  ]);
  expect(grants.every((g) => g.basis === 'observed' && g.localDate === localDateOf(NOW))).toBe(true);
});

test('tracked minutes earn nothing: 25 minutes with 5 tracked is 20 coins and a bonus of four', () => {
  const grants = run([block(20, { useMs: min(5) })]);
  expect(grants.map((g) => g.coins)).toEqual([20, 4]);
});

test('a session needs 10 minutes to earn anything, counted over all its blocks', () => {
  expect(run([block(9, { completed: false })])).toEqual([]);
  expect(run([block(10, { completed: false })]).map((g) => g.coins)).toEqual([10]);
  expect(run([block(6, { completed: false }), block(4, { completed: false })]).map((g) => g.coins)).toEqual([6, 4]);
});

test('an early end earns the per-minute coins but no completion bonus', () => {
  const grants = run([block(15, { completed: false, bonus: null })]);
  expect(grants.map((g) => [g.kind, g.coins])).toEqual([['focus', 15]]);
});

test('unobserved minutes still earn coins but are labeled timer-based', () => {
  const grants = run([block(15, { gapMs: min(10) })]);
  expect(grants.map((g) => g.coins)).toEqual([25, 5]);
  expect(grants.every((g) => g.basis === 'timer')).toBe(true);
  // An iPhone session has no coverage at all: every minute is unobserved.
  const iphone = run([block(0, { gapMs: min(25) })]);
  expect(iphone.map((g) => [g.coins, g.basis])).toEqual([
    [25, 'timer'],
    [5, 'timer'],
  ]);
});

test('the daily cap trims grants in block order and stops at zero', () => {
  const grants = run([block(25), block(25), block(25)], COIN_RULES.dailyCap - 40);
  expect(grants.reduce((n, g) => n + g.coins, 0)).toBe(40);
  expect(grants.map((g) => [g.id, g.coins])).toEqual([
    ['s1:0:focus', 25],
    ['s1:0:completion', 5],
    ['s1:1:focus', 10],
  ]);
  expect(run([block(25)], COIN_RULES.dailyCap)).toEqual([]);
});

test('grant ids are deterministic, so a second settlement produces the same ids', () => {
  const first = run([block(25), block(25)]);
  const second = run([block(25), block(25)]);
  expect(second.map((g) => g.id)).toEqual(first.map((g) => g.id));
  expect(new Set(first.map((g) => g.id)).size).toBe(first.length);
  expect(grantId('abc', 3, 'completion')).toBe('abc:3:completion');
});

test('whole minutes only: 24 minutes 50 seconds earns 24 coins', () => {
  const grants = run([block(24 + 50 / 60, { completed: false })]);
  expect(grants.map((g) => g.coins)).toEqual([24]);
});

test('purchases check price, ownership, and that the item exists', () => {
  const beanie = COSMETIC_CATALOG.find((i) => i.id === 'hat-beanie');
  expect(beanie).toBeDefined();
  expect(canBuy('hat-beanie', 60, new Set())).toEqual({ ok: true });
  expect(canBuy('hat-beanie', 59, new Set())).toEqual({ ok: false, reason: 'not-enough-coins' });
  expect(canBuy('hat-beanie', 500, new Set(['hat-beanie']))).toEqual({ ok: false, reason: 'already-owned' });
  expect(canBuy('nope', 500, new Set())).toEqual({ ok: false, reason: 'unknown-item' });
  expect(new Set(COSMETIC_CATALOG.map((i) => i.id)).size).toBe(COSMETIC_CATALOG.length);
});
