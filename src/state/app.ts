/** The app's state: one store that holds what Home shows and the actions that change it. */
import { create } from 'zustand';

import { getPreferences, type Preferences } from '../data/repos/basics';
import type { BuyResult } from '../data/repos/rewards';
import type { Routine } from '../domain/focus/routines';
import type { FocusSessionRecord } from '../domain/focus/session';
import type { CosmeticSlot } from '../domain/rewards/catalog';
import { registerReconcileTask } from '../platform/background';
import { haptic } from '../platform/haptics';
import { getDeps } from '../platform/runtime';
import { confirmCode, deleteAccount, requestCode, signOut, type ConfirmResult } from '../services/account';
import { deviceName } from '../services/devices';
import { endFocus, otherActiveSession, reconcileFocus, startFocus, type SettleResult } from '../services/focus';
import { loadHome, type HomeData } from '../services/home';
import { ingest } from '../services/ingest';
import { loadInsights, type InsightsData } from '../services/insights';
import {
  applyTrackedSelection,
  buyCosmetic,
  clearHistory,
  completeSetup,
  removeRoutine,
  saveRoutine,
  updatePreferences,
  wearCosmetic,
  type SaveRoutineResult,
} from '../services/setup';
import { syncNow } from '../services/sync';

type Status = 'loading' | 'ready' | 'error';

/** A session already running on the account's other phone. */
export type FocusConflict = { deviceName: string; session: FocusSessionRecord };

type AppStore = {
  status: Status;
  error: string | null;
  home: HomeData | null;
  /** The newest settled focus session, shown once as a summary until dismissed. */
  result: SettleResult | null;
  /** Increases whenever something worth celebrating happened (the brain plays its recovery moment). */
  celebrate: number;

  init(): Promise<void>;
  refresh(): Promise<void>;
  finishSetup(name: string, packages: readonly string[]): Promise<void>;
  /** Starts a session, or returns the one already running on the other phone (unless `force`). */
  startFocus(routine: Routine, intention: string | null, force?: boolean): Promise<FocusConflict | null>;
  endFocus(): Promise<void>;
  dismissResult(): void;
  /**
   * Remembers that a moment (see domain/condition/moments.ts) has been shown. Returns true the first time, when the
   * caller should announce it; for a moment worth celebrating it also plays the recovery moment and a vibration.
   */
  noteMoment(key: string, celebrate: boolean): boolean;
  setTracked(packages: readonly string[]): Promise<void>;
  setPrefs(patch: Partial<Preferences>): Promise<void>;
  buy(itemId: string): Promise<BuyResult>;
  wear(slot: CosmeticSlot, itemId: string | null): Promise<boolean>;
  saveRoutine(draft: Parameters<typeof saveRoutine>[1]): Promise<SaveRoutineResult>;
  removeRoutine(id: string): Promise<void>;
  clearHistory(): Promise<void>;
  /** The day and week views, read fresh from storage when the insights sheet opens. */
  insights(): Promise<InsightsData>;

  requestCode(email: string): Promise<void>;
  confirmCode(email: string, code: string): Promise<ConfirmResult>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
  syncNow(): Promise<void>;
  /** Uploads soon (changes made in quick succession share one round); for stores that change synced data. */
  syncSoon(): void;
};

/** Moments already shown this run, so each one plays once however often Home refreshes. */
const seenMoments = new Set<string>();

let refreshing: Promise<void> | null = null;
let syncTimer: ReturnType<typeof setTimeout> | null = null;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** How long starting a session waits for the account before going ahead without the other-phone check. */
const CONFLICT_CHECK_MS = 4000;

type AppDeps = Awaited<ReturnType<typeof getDeps>>;

export const useApp = create<AppStore>((set, get) => {
  /** Runs `change`, then re-reads everything Home shows. */
  const mutate = async <T>(change: (deps: AppDeps) => Promise<T>): Promise<T> => {
    const deps = await getDeps();
    const value = await change(deps);
    set({ home: await loadHome(deps) });
    return value;
  };

  /** Uploads soon after a change (several changes in a row share one round), then shows what arrived. */
  const syncSoon = () => {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      void (async () => {
        const deps = await getDeps();
        const outcome = await syncNow(deps);
        if (outcome.status === 'ok' && outcome.report.pushed + outcome.report.pulled > 0) {
          set({ home: await loadHome(deps) });
        }
      })().catch(() => undefined);
    }, 1500);
  };

  /** Closes and settles sessions, and remembers a freshly settled one so Home can show its summary. */
  const settle = async (deps: AppDeps): Promise<boolean> => {
    const { settled } = await reconcileFocus(deps);
    const fresh = settled.filter((s) => s.fresh);
    if (fresh.length > 0) {
      const latest = fresh[fresh.length - 1];
      set((state) => ({ result: latest, celebrate: latest.coins > 0 ? state.celebrate + 1 : state.celebrate }));
      if (latest.coins > 0) haptic('success');
    }
    return fresh.length > 0;
  };

  return {
    status: 'loading',
    error: null,
    home: null,
    result: null,
    celebrate: 0,

    async init() {
      try {
        const deps = await getDeps();
        set({ home: await loadHome(deps), status: 'ready', error: null });
        if (get().home?.prefs.onboarded) {
          registerReconcileTask().catch(() => undefined); // Android only; a no-op elsewhere
          await get().refresh();
        }
      } catch (error) {
        set({ status: 'error', error: message(error) });
      }
    },

    refresh() {
      refreshing ??= (async () => {
        try {
          const deps = await getDeps();
          if ((await getPreferences(deps.db)).onboarded) {
            await ingest(deps);
            await settle(deps);
            // Show the local state without waiting for the network.
            set({ home: await loadHome(deps), status: 'ready', error: null });
            const outcome = await syncNow(deps);
            if (outcome.status === 'ok') {
              // Android's observations may have just arrived for an iPhone session, and new coins need uploading.
              if (await settle(deps)) await syncNow(deps);
            }
          }
          set({ home: await loadHome(deps), status: 'ready', error: null });
        } catch (error) {
          set((state) => ({ error: message(error), status: state.home ? 'ready' : 'error' }));
        } finally {
          refreshing = null;
        }
      })();
      return refreshing;
    },

    async finishSetup(name, packages) {
      await mutate((deps) => completeSetup(deps, { name, packages }));
      registerReconcileTask().catch(() => undefined); // Android only; a no-op elsewhere
      await get().refresh();
    },

    async startFocus(routine, intention, force = false) {
      const deps = await getDeps();
      if (!force && get().home?.account.signedIn) {
        // One session at a time across the account: look for one running on the other phone first.
        await Promise.race([syncNow(deps), new Promise((resolve) => setTimeout(resolve, CONFLICT_CHECK_MS))]);
        const other = await otherActiveSession(deps);
        if (other) return { deviceName: await deviceName(deps.db, other.deviceId), session: other.session };
      }
      await mutate((d) => startFocus(d, routine, intention));
      haptic('tap');
      syncSoon();
      return null;
    },

    async endFocus() {
      const session = get().home?.session;
      if (!session) return;
      const result = await mutate((deps) => endFocus(deps, session.id));
      set((state) => ({ result, celebrate: result.coins > 0 ? state.celebrate + 1 : state.celebrate }));
      if (result.coins > 0) haptic('success');
      syncSoon();
    },

    dismissResult: () => set({ result: null }),

    noteMoment(key, celebrate) {
      if (seenMoments.has(key)) return false;
      seenMoments.add(key);
      if (celebrate) {
        haptic('success');
        set((state) => ({ celebrate: state.celebrate + 1 }));
      }
      return true;
    },

    async setTracked(packages) {
      await mutate((deps) => applyTrackedSelection(deps, packages));
    },

    async setPrefs(patch) {
      await mutate((deps) => updatePreferences(deps, patch));
      syncSoon();
    },

    async buy(itemId) {
      const result = await mutate((deps) => buyCosmetic(deps, itemId));
      syncSoon();
      return result;
    },

    async wear(slot, itemId) {
      const result = await mutate((deps) => wearCosmetic(deps, slot, itemId));
      syncSoon();
      return result;
    },

    async saveRoutine(draft) {
      const result = await mutate((deps) => saveRoutine(deps, draft));
      syncSoon();
      return result;
    },

    async removeRoutine(id) {
      await mutate((deps) => removeRoutine(deps, id));
      syncSoon();
    },

    async insights() {
      return loadInsights(await getDeps());
    },

    async clearHistory() {
      await mutate((deps) => clearHistory(deps));
      set({ result: null });
      syncSoon();
    },

    async requestCode(email) {
      await requestCode(await getDeps(), email);
    },

    async confirmCode(email, code) {
      const deps = await getDeps();
      const result = await confirmCode(deps, email, code);
      set({ home: await loadHome(deps) });
      return result;
    },

    async signOut() {
      await mutate((deps) => signOut(deps));
    },

    async deleteAccount() {
      await mutate((deps) => deleteAccount(deps));
      set({ result: null });
    },

    async syncNow() {
      const deps = await getDeps();
      await syncNow(deps);
      set({ home: await loadHome(deps) });
    },

    syncSoon,
  };
});
