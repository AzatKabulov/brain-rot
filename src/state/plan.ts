/** The plan page's state: what it shows and the actions on a plan. Separate from the Home store, which it only borrows sync from. */
import { create } from 'zustand';

import type { FeedbackRating } from '../domain/coaching/plan-schema';
import type { EditResult } from '../domain/coaching/progress';
import { getDeps } from '../platform/runtime';
import {
  acceptPlan,
  discardPlan,
  editDay,
  generatePlan,
  loadPlanPage,
  pausePlan,
  rateDay,
  repeatPlan,
  resumePlan,
  type PlanPage,
} from '../services/plan';
import { planErrorMessage } from '../services/planError';
import { useApp } from './app';

type Names = ReadonlyMap<string, string>;

type PlanStore = {
  page: PlanPage | null;
  loading: boolean;
  /** True while the plan writer is working (it can take a while). */
  generating: boolean;
  /** The last failure, in words fit to show. */
  error: string | null;

  load(names: Names): Promise<void>;
  generate(names: Names): Promise<boolean>;
  accept(id: string): Promise<void>;
  discard(id: string): Promise<void>;
  pause(id: string): Promise<void>;
  resume(id: string): Promise<void>;
  repeat(id: string): Promise<void>;
  edit(id: string, day: number, change: { activityId: string; minutes: number }): Promise<EditResult>;
  rate(id: string, day: number, rating: FeedbackRating): Promise<void>;
  clearError(): void;
};

export const usePlan = create<PlanStore>((set, get) => {
  let lastNames: Names = new Map();

  /** Runs a change, re-reads the page, and lets the account upload it soon. */
  const act = async <T>(change: (deps: Awaited<ReturnType<typeof getDeps>>) => Promise<T>): Promise<T> => {
    const deps = await getDeps();
    const value = await change(deps);
    set({ page: await loadPlanPage(deps, lastNames) });
    useApp.getState().syncSoon();
    return value;
  };

  return {
    page: null,
    loading: false,
    generating: false,
    error: null,

    async load(names) {
      lastNames = names;
      set({ loading: true });
      try {
        set({ page: await loadPlanPage(await getDeps(), names) });
      } finally {
        set({ loading: false });
      }
    },

    async generate(names) {
      lastNames = names;
      set({ generating: true, error: null });
      try {
        await act((deps) => generatePlan(deps, names));
        return true;
      } catch (error) {
        set({ error: planErrorMessage(error) });
        // The daily count may have changed even though nothing was saved.
        set({ page: await loadPlanPage(await getDeps(), names).catch(() => get().page) });
        return false;
      } finally {
        set({ generating: false });
      }
    },

    accept: (id) => act((deps) => acceptPlan(deps, id)),
    discard: (id) => act((deps) => discardPlan(deps, id)),
    pause: (id) => act((deps) => pausePlan(deps, id)),
    resume: (id) => act((deps) => resumePlan(deps, id)),
    repeat: (id) => act((deps) => repeatPlan(deps, id)),
    edit: (id, day, change) => act((deps) => editDay(deps, id, day, change)),
    rate: (id, day, rating) => act((deps) => rateDay(deps, id, day, rating)),
    clearError: () => set({ error: null }),
  };
});
