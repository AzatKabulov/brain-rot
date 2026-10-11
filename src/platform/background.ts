import * as BackgroundTask from 'expo-background-task';
import Storage from 'expo-sqlite/kv-store';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { queryUsageEvents, usageAvailability } from './usage';

/**
 * Phase 1 spike: a periodic background job that records a heartbeat each time Android wakes it.
 * The heartbeat gaps measure the real cadence (PLAN.md, Phase 1, task 10). In Phase 3 this job
 * becomes ingestion; it never carries focus reminders (ARCHITECTURE.md §2).
 */
export const RECONCILE_TASK = 'brainrot-reconcile';
const HEARTBEATS_KEY = 'phase1.heartbeats';
const MAX_HEARTBEATS = 500;

export type Heartbeat = {
  at: number;
  source: 'background' | 'manual';
  access: string;
  eventsLast30Min?: number;
  error?: string;
};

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

export async function reconcileTaskStatus(): Promise<{ registered: boolean; status: string }> {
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
