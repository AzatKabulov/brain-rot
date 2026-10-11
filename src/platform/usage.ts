import BrainrotUsage, { type InstalledApp, type RawEventBatch } from '../../modules/brainrot-usage';
import type { RawUsageEvent } from '@/domain/usage/normalize';

/**
 * The only door to Android usage data. On the iPhone (Expo Go) and web the native module is absent
 * and everything reports `unavailable`; Phase 4 adds a `remote` adapter backed by synced data.
 */
export type UsageAvailability = 'granted' | 'denied' | 'unavailable';

export const usageNative = BrainrotUsage;

export function usageAvailability(): UsageAvailability {
  return BrainrotUsage ? BrainrotUsage.getUsageAccess() : 'unavailable';
}

export function openUsageAccessSettings(): void {
  BrainrotUsage?.openUsageAccessSettings();
}

export function batchToEvents(batch: RawEventBatch): RawUsageEvent[] {
  return batch.timestamps.map((timestamp, i) => ({
    timestamp,
    type: batch.types[i],
    packageName: batch.packageNames[i],
    className: batch.classNames[i],
  }));
}

export async function queryUsageEvents(fromMs: number, toMs: number, includeAll = false): Promise<RawUsageEvent[]> {
  if (!BrainrotUsage) return [];
  return batchToEvents(await BrainrotUsage.queryEvents(fromMs, toMs, includeAll));
}

export async function listInstalledApps(): Promise<InstalledApp[]> {
  return BrainrotUsage ? BrainrotUsage.listLaunchableApps() : [];
}
