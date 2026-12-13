/** First-run setup and the settings actions that change stored data. */
import { setMeta, setPreferences, writeLog, type Preferences } from '../data/repos/basics';
import { deleteCustomRoutine, saveCustomRoutine } from '../data/repos/focus';
import { buyItem, equip, type BuyResult } from '../data/repos/rewards';
import { clearOutbox, getDevice, isSyncEnabled, saveOwnDevice } from '../data/repos/sync';
import {
  clearUsageHistory,
  currentTracked,
  getCursor,
  saveCursor,
  setTracked,
  startingCursor,
} from '../data/repos/usage';
import type { Routine } from '../domain/focus/routines';
import { validateRoutine } from '../domain/focus/routines';
import type { CosmeticSlot } from '../domain/rewards/catalog';
import { newId } from '../lib/id';
import { ingest } from './ingest';
import type { Deps } from './types';

/**
 * Finishes setup: saves the name, starts tracking the chosen apps from this moment, and begins observing. If usage
 * access is missing the app still works in limited mode: the cursor starts and the missing time is recorded as a gap.
 */
export async function completeSetup(deps: Deps, input: { name: string; packages: readonly string[] }): Promise<void> {
  const { db, deviceId, source } = deps;
  const now = deps.now();
  const name = input.name.trim().slice(0, 24) || 'Brainy';
  await setTracked(db, input.packages, 'add', now, 'setup');
  if (source.access() !== 'unavailable' && !(await getCursor(db, deviceId))) {
    await saveCursor(db, deviceId, startingCursor(now), now);
  }
  await setPreferences(db, { name, onboarded: true }, now);
  await writeLog(db, now, 'info', 'setup', 'completed', { apps: input.packages.length, access: source.access() });
}

/** Applies a new tracked-app selection: apps added or removed take effect from now on, never backward. */
export async function applyTrackedSelection(
  deps: Deps,
  wanted: readonly string[],
): Promise<{ added: number; removed: number }> {
  const { db } = deps;
  await ingest(deps); // close out the time up to now under the old selection first
  const now = deps.now();
  const current = new Set(await currentTracked(db));
  const want = new Set(wanted);
  const added = await setTracked(
    db,
    [...want].filter((p) => !current.has(p)),
    'add',
    now,
    'sheet',
  );
  const removed = await setTracked(
    db,
    [...current].filter((p) => !want.has(p)),
    'remove',
    now,
    'sheet',
  );
  return { added, removed };
}

export async function updatePreferences(deps: Deps, patch: Partial<Preferences>): Promise<void> {
  await setPreferences(deps.db, patch, deps.now());
}

export type SaveRoutineResult = { ok: true; routine: Routine } | { ok: false; errors: string[] };

export async function saveRoutine(
  deps: Deps,
  draft: Omit<Routine, 'id' | 'kind' | 'builtin'> & { id?: string },
): Promise<SaveRoutineResult> {
  const errors = validateRoutine(draft);
  if (errors.length > 0) return { ok: false, errors: errors.map((e) => e.message) };
  const routine: Routine = {
    ...draft,
    id: draft.id ?? newId('rt'),
    kind: 'custom',
    builtin: false,
    name: draft.name.trim(),
  };
  await saveCustomRoutine(deps.db, routine, deps.now());
  return { ok: true, routine };
}

export async function removeRoutine(deps: Deps, id: string): Promise<void> {
  await deleteCustomRoutine(deps.db, id, deps.now());
}

export function buyCosmetic(deps: Deps, itemId: string): Promise<BuyResult> {
  return buyItem(deps.db, itemId, deps.now());
}

export function wearCosmetic(deps: Deps, slot: CosmeticSlot, itemId: string | null): Promise<boolean> {
  return equip(deps.db, slot, itemId, deps.now());
}

/**
 * Clears usage and focus history and restarts the brain fresh. Coins, purchases, and cosmetics stay. When this phone
 * is linked to an account, the account's copy of this device's history is cleared too (on the next sync), and the
 * account's other devices drop theirs.
 */
export async function clearHistory(deps: Deps): Promise<void> {
  const { db, deviceId } = deps;
  const now = deps.now();
  deps.monitor.stop();
  await db.transaction(async (tx) => {
    await clearUsageHistory(tx, deviceId, now);
    if (await isSyncEnabled(tx)) {
      // Queued uploads of the deleted rows are void; the server clears its copy instead.
      await clearOutbox(tx, ['usage_interval', 'daily_summary', 'condition_snapshot', 'focus_session']);
      const own = await getDevice(tx, deviceId);
      if (own)
        await saveOwnDevice(tx, {
          ...own,
          historyEpoch: Math.max(now, own.historyEpoch + 1),
          updatedAt: Math.max(now, own.updatedAt + 1),
        });
      await setMeta(tx, 'pending_reset_epoch', String(Math.max(now, (own?.historyEpoch ?? 0) + 1)));
    }
  });
  await writeLog(db, now, 'warn', 'settings', 'history cleared');
}
