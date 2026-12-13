/**
 * Cosmetics you can buy with coins. The brain wears them (src/ui/brain/cosmetics.ts draws one design per id here, and
 * a test fails if the two lists drift apart). The swatch is the item's main color, for small chips.
 */

export type CosmeticSlot = 'hat' | 'tint' | 'room';

export type CosmeticItem = {
  id: string;
  name: string;
  slot: CosmeticSlot;
  price: number;
  /** The item's main color, for small chips and the shop. */
  swatch: string;
};

export const SLOT_LABELS: Record<CosmeticSlot, string> = { hat: 'Hats', tint: 'Colors', room: 'Rooms' };

export const COSMETIC_CATALOG: readonly CosmeticItem[] = [
  { id: 'hat-party', name: 'Party hat', slot: 'hat', price: 40, swatch: '#FF7FA8' },
  { id: 'hat-beanie', name: 'Cozy beanie', slot: 'hat', price: 60, swatch: '#7FB6FF' },
  { id: 'hat-crown', name: 'Little crown', slot: 'hat', price: 150, swatch: '#FFD560' },
  { id: 'hat-sprout', name: 'Sprout', slot: 'hat', price: 50, swatch: '#74DDB2' },
  { id: 'tint-mint', name: 'Mint', slot: 'tint', price: 80, swatch: '#74DDB2' },
  { id: 'tint-lavender', name: 'Lavender', slot: 'tint', price: 80, swatch: '#B7A6F0' },
  { id: 'tint-sunny', name: 'Sunny', slot: 'tint', price: 100, swatch: '#FFC86B' },
  { id: 'room-cozy', name: 'Cozy corner', slot: 'room', price: 100, swatch: '#F3C9A8' },
  { id: 'room-garden', name: 'Little garden', slot: 'room', price: 120, swatch: '#A8DDB0' },
  { id: 'room-night', name: 'Starry night', slot: 'room', price: 110, swatch: '#4B4A8C' },
];

export const itemById = (id: string): CosmeticItem | undefined => COSMETIC_CATALOG.find((i) => i.id === id);

export type PurchaseCheck = { ok: true } | { ok: false; reason: 'unknown-item' | 'already-owned' | 'not-enough-coins' };

/** Whether `itemId` can be bought with `balance`, given what is already owned. */
export function canBuy(itemId: string, balance: number, owned: ReadonlySet<string>): PurchaseCheck {
  const item = itemById(itemId);
  if (!item) return { ok: false, reason: 'unknown-item' };
  if (owned.has(itemId)) return { ok: false, reason: 'already-owned' };
  if (balance < item.price) return { ok: false, reason: 'not-enough-coins' };
  return { ok: true };
}
