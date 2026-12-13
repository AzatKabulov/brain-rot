/**
 * The periodic reconciliation job (about every 15 minutes, as Android allows): it brings usage observations up
 * to date, syncs a linked phone, and settles any focus session that ended while the app was away. It never carries focus reminders; those
 * come from the foreground service (ARCHITECTURE.md §2). Each run also leaves a heartbeat so the real cadence can
 * be measured (PLAN.md, Phase 1, task 10).
 */
import * as BackgroundTask from 'expo-background-task';
import Storage from 'expo-sqlite/kv-store';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { reconcileFocus } from '../services/focus';
import { ingest } from '../services/ingest';
import { syncNow } from '../services/sync';
import { RECONCILE_TASK, type Heartbeat, type ReconcileStatus } from './background.types';
import { getDeps } from './runtime';
import { queryUsageEvents, usageAvailability } from './usage';

export { RECONCILE_TASK };
export type { Heartbeat };

const HEARTBEATS_KEY = 'phase1.heartbeats';
const MAX_HEARTBEATS = 500;

export async function readHeartbeats(): Promise<Heartbeat[]> {
  const raw = await Storage.getItemAsync(HEARTBEATS_KEY);
  return raw ? (JSON.parse(raw) as Heartbeat[]) : [];
}

export async function recordHeartbeat(source: Heartbeat['source']): Promise<void> {
  const at = Date.now();
  const access = usageAvailability();
  const beat: Heartbeat = { at, source, access };
  try {
    if (access === 'granted') beat.eventsLast30Min = (await queryUsageEvents(at - 30 * 60_000, at)).length;
  } catch (e) {
    beat.error = String(e);
  }
  await Storage.setItemAsync(HEARTBEATS_KEY, (previous) => {
    const list: Heartbeat[] = previous ? JSON.parse(previous) : [];
    return JSON.stringify([...list, beat].slice(-MAX_HEARTBEATS));
  });
}

export async function clearHeartbeats(): Promise<void> {
  await Storage.removeItemAsync(HEARTBEATS_KEY);
}

// Must run at module load (global scope). Android only: the iPhone has nothing to reconcile.
if (Platform.OS === 'android' && !TaskManager.isTaskDefined(RECONCILE_TASK)) {
  TaskManager.defineTask(RECONCILE_TASK, async () => {
    try {
      await recordHeartbeat('background');
      const deps = await getDeps();
      await ingest(deps);
      await syncNow(deps); // uploads the new observations; does nothing for a guest
      const { settled } = await reconcileFocus(deps);
      if (settled.some((r) => r.fresh)) await syncNow(deps); // and the coins just granted
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

export async function registerReconcileTask(): Promise<void> {
  await BackgroundTask.registerTaskAsync(RECONCILE_TASK, { minimumInterval: 15 });
}

export async function unregisterReconcileTask(): Promise<void> {
  await BackgroundTask.unregisterTaskAsync(RECONCILE_TASK);
}

export async function reconcileTaskStatus(): Promise<ReconcileStatus> {
  const [registered, status] = await Promise.all([
    TaskManager.isTaskRegisteredAsync(RECONCILE_TASK),
    BackgroundTask.getStatusAsync(),
  ]);
  return {
    registered,
    status: status === BackgroundTask.BackgroundTaskStatus.Available ? 'available' : 'restricted',
  };
}

export async function triggerReconcileForTesting(): Promise<boolean> {
  return BackgroundTask.triggerTaskWorkerForTestingAsync();
}
