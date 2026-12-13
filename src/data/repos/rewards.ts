/** Coin grants, purchases, and equipped cosmetics. Grants and purchases are idempotent by key. */
import { canBuy, itemById, type CosmeticSlot } from '../../domain/rewards/catalog';
import type { RewardGrant } from '../../domain/rewards/coins';
import type { Db } from '../db';

/** Inserts grants that do not exist yet (`id` is the unique key). Returns how many were new. */
export async function insertGrants(db: Db, grants: readonly RewardGrant[]): Promise<number> {
  let inserted = 0;
  await db.transaction(async (tx) => {
    for (const g of grants) {
      const result = await tx.run(
        `INSERT OR IGNORE INTO reward_grant (id, session_id, block_idx, kind, coins, local_date, basis, granted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [g.id, g.sessionId, g.blockIndex, g.kind, g.coins, g.localDate, g.basis, g.grantedAt],
      );
      inserted += result.changes;
    }
  });
  return inserted;
}

export async function coinsGrantedOn(db: Db, localDate: string, exceptSessionId?: string): Promise<number> {
  const row = await db.get<{ total: number | null }>(
    'SELECT SUM(coins) AS total FROM reward_grant WHERE local_date = ? AND session_id <> ?',
    [localDate, exceptSessionId ?? ''],
  );
  return row?.total ?? 0;
}

export async function listGrants(db: Db, sessionId: string): Promise<RewardGrant[]> {
  const rows = await db.all<{
    id: string;
    session_id: string;
    block_idx: number;
    kind: 'focus' | 'completion';
    coins: number;
    local_date: string;
    basis: 'observed' | 'timer';
    granted_at: number;
  }>(
    'SELECT id, session_id, block_idx, kind, coins, local_date, basis, granted_at FROM reward_grant WHERE session_id = ? ORDER BY block_idx, kind',
    [sessionId],
  );
  return rows.map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    blockIndex: r.block_idx,
    kind: r.kind,
    coins: r.coins,
    localDate: r.local_date,
    basis: r.basis,
    grantedAt: r.granted_at,
  }));
}

export async function totalEarned(db: Db): Promise<number> {
  return (await db.get<{ total: number | null }>('SELECT SUM(coins) AS total FROM reward_grant'))?.total ?? 0;
}

export async function totalSpent(db: Db): Promise<number> {
  return (await db.get<{ total: number | null }>('SELECT SUM(price) AS total FROM purchase'))?.total ?? 0;
}

export async function coinBalance(db: Db): Promise<number> {
  return (await totalEarned(db)) - (await totalSpent(db));
}

export async function ownedItemIds(db: Db): Promise<string[]> {
  return (await db.all<{ item_id: string }>('SELECT item_id FROM purchase ORDER BY purchased_at')).map(
    (r) => r.item_id,
  );
}

export type BuyResult =
  { ok: true; balance: number } | { ok: false; reason: 'unknown-item' | 'already-owned' | 'not-enough-coins' };

/** Buys an item atomically: checks the balance and ownership inside the same transaction as the insert. */
export async function buyItem(db: Db, itemId: string, now: number): Promise<BuyResult> {
  return db.transaction(async (tx) => {
    const balance = await coinBalance(tx);
    const check = canBuy(itemId, balance, new Set(await ownedItemIds(tx)));
    if (!check.ok) return check;
    const item = itemById(itemId);
    if (!item) return { ok: false as const, reason: 'unknown-item' as const };
    await tx.run('INSERT INTO purchase (item_id, price, purchased_at) VALUES (?, ?, ?)', [item.id, item.price, now]);
    return { ok: true as const, balance: balance - item.price };
  });
}

export async function getEquipped(db: Db): Promise<Partial<Record<CosmeticSlot, string>>> {
  const rows = await db.all<{ slot: CosmeticSlot; item_id: string }>(
    'SELECT slot, item_id FROM equipped WHERE deleted = 0',
  );
  return Object.fromEntries(rows.map((r) => [r.slot, r.item_id]));
}

/** Wears an owned item (or takes the slot's item off with `null`). Returns false if the item is not owned. */
export async function equip(db: Db, slot: CosmeticSlot, itemId: string | null, now: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (itemId === null) {
      // A tombstone, not a delete, so taking an item off reaches the account's other devices.
      await tx.run('UPDATE equipped SET deleted = 1, updated_at = ? WHERE slot = ?', [now, slot]);
      return true;
    }
    const item = itemById(itemId);
    if (!item || item.slot !== slot) return false;
    if (!(await ownedItemIds(tx)).includes(itemId)) return false;
    await tx.run(
      'INSERT INTO equipped (slot, item_id, updated_at, deleted) VALUES (?, ?, ?, 0) ON CONFLICT (slot) DO UPDATE SET item_id = excluded.item_id, updated_at = excluded.updated_at, deleted = 0',
      [slot, itemId, now],
    );
    return true;
  });
}
