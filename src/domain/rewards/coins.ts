/**
 * Coin rules (docs/CONDITION_MODEL.md §4.8). Coins come only from focus, never from usage targets, opening the
 * app, or condition. Every grant has a deterministic id, so settling the same session twice grants nothing new.
 */
import type { SessionSettlement } from '../condition/engine';
import { MINUTE_MS } from '../usage/types';

export const COIN_RULES = {
  /** Coins per eligible focus minute in a qualified session. */
  perMinute: 1,
  /** A completed block adds one coin per this many minutes, up to `completionMax`. */
  completionEveryMin: 5,
  completionMax: 5,
  /** Coins per local day, counted by the date the session started: an internal balancing limit, not a target. */
  dailyCap: 150,
  /** Minutes a session needs before it earns anything (the decided eligible-minute threshold). */
  qualifyMin: 10,
} as const;

export type GrantKind = 'focus' | 'completion';

export type RewardGrant = {
  /** `${sessionId}:${blockIndex}:${kind}`: the unique key that makes grants idempotent. */
  id: string;
  sessionId: string;
  blockIndex: number;
  kind: GrantKind;
  coins: number;
  /** `YYYY-MM-DD` of the session start in the device's time zone. */
  localDate: string;
  /** `timer` when any of the minutes counted were unobserved (see below), otherwise `observed`. */
  basis: 'observed' | 'timer';
  grantedAt: number;
};

export const grantId = (sessionId: string, blockIndex: number, kind: GrantKind) => `${sessionId}:${blockIndex}:${kind}`;

/** `YYYY-MM-DD` in the device's local time zone. */
export function localDateOf(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export type ComputeGrantsInput = {
  settlement: SessionSettlement;
  sessionStart: number;
  /** Coins already granted for the session's local date, by other sessions. */
  grantedToday: number;
  now: number;
};

/**
 * Coins for one settled session.
 *
 * Coin minutes in a block are the observed eligible minutes plus any unobserved ones: a gap in coverage never
 * hides real focus, but those minutes are labeled timer-based. (Condition never credits unobserved time; the
 * engine settles that separately.) The session needs `qualifyMin` coin minutes in total to earn anything.
 * A completed block adds a small bonus. The daily cap is applied in block order.
 */
export function computeGrants({ settlement, sessionStart, grantedToday, now }: ComputeGrantsInput): RewardGrant[] {
  const localDate = localDateOf(sessionStart);
  // The engine computes in fractional hours, so a settlement can be a hair off a whole millisecond. Round to the
  // millisecond (event times are whole milliseconds) before counting minutes, so 25.000 never floors to 24.
  const coinMs = settlement.blocks.map((b) => Math.round(b.eligibleMs + b.gapMs));
  const blockMinutes = coinMs.map((ms) => Math.floor(ms / MINUTE_MS));
  if (coinMs.reduce((n, ms) => n + ms, 0) < COIN_RULES.qualifyMin * MINUTE_MS) return [];

  let remaining = Math.max(0, COIN_RULES.dailyCap - grantedToday);
  const grants: RewardGrant[] = [];
  const add = (blockIndex: number, kind: GrantKind, wanted: number, basis: 'observed' | 'timer') => {
    const coins = Math.min(wanted, remaining);
    if (coins <= 0) return;
    remaining -= coins;
    grants.push({
      id: grantId(settlement.id, blockIndex, kind),
      sessionId: settlement.id,
      blockIndex,
      kind,
      coins,
      localDate,
      basis,
      grantedAt: now,
    });
  };

  settlement.blocks.forEach((block, i) => {
    const basis = block.gapMs > 0 ? 'timer' : 'observed';
    add(i, 'focus', blockMinutes[i] * COIN_RULES.perMinute, basis);
    if (block.completed) {
      const bonus = Math.min(COIN_RULES.completionMax, Math.floor(blockMinutes[i] / COIN_RULES.completionEveryMin));
      add(i, 'completion', bonus, basis);
    }
  });
  return grants;
}
