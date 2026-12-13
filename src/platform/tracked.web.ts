/** Web preview version of tracked.ts: no SQLite on web, and nothing here is tracked anyway. */
const KEY = 'phase1.tracked';

export async function loadTrackedPackages(installed: readonly string[]): Promise<string[]> {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) return JSON.parse(raw) as string[];
  } catch {
    // Storage can be blocked; fall through to the default.
  }
  return [...installed];
}

export async function saveTrackedPackages(packages: readonly string[]): Promise<void> {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(packages));
  } catch {
    // Storage can be blocked; the choice just won't persist.
  }
}
