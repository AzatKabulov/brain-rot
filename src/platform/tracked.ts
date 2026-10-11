import Storage from 'expo-sqlite/kv-store';

import { CATALOG_PACKAGES } from '@/domain/catalog/catalog';

/** Phase 1 only: the tracked-app list for the dev screens. Phase 3 replaces it with selection history. */
const KEY = 'phase1.tracked';

export async function loadTrackedPackages(installed: readonly string[]): Promise<string[]> {
  const raw = await Storage.getItemAsync(KEY);
  if (raw) return JSON.parse(raw) as string[];
  return installed.filter((p) => CATALOG_PACKAGES.has(p)); // suggested apps start tracked (decided)
}

export async function saveTrackedPackages(packages: readonly string[]): Promise<void> {
  await Storage.setItemAsync(KEY, JSON.stringify(packages));
}
