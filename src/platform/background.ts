/**
 * The periodic reconciliation job exists only on Android (src/platform/background.android.ts). The iPhone
 * reads synced data and the web preview has nothing to reconcile, so this stub never imports native modules.
 */
import { RECONCILE_TASK, type Heartbeat, type ReconcileStatus } from './background.types';

export { RECONCILE_TASK };
export type { Heartbeat };

const androidOnly = () => Promise.reject(new Error('Background reconciliation runs on Android only.'));

export async function readHeartbeats(): Promise<Heartbeat[]> {
  return [];
}
export async function recordHeartbeat(_source: Heartbeat['source']): Promise<void> {}
export async function clearHeartbeats(): Promise<void> {}
export const registerReconcileTask = androidOnly;
export const unregisterReconcileTask = androidOnly;
export async function reconcileTaskStatus(): Promise<ReconcileStatus> {
  return { registered: false, status: 'unavailable' };
}
export async function triggerReconcileForTesting(): Promise<boolean> {
  return false;
}
