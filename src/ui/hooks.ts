import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import { listInstalledApps } from '../platform/usage';
import type { InstalledApp } from '../../modules/brainrot-usage';

/** The current time, refreshed every `ms` while mounted. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Calls `onActive` whenever the app comes to the foreground, and every `everyMs` while it is open. */
export function useForegroundRefresh(onActive: () => void, everyMs = 60_000) {
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') onActive();
    });
    const id = setInterval(onActive, everyMs);
    return () => {
      sub.remove();
      clearInterval(id);
    };
  }, [onActive, everyMs]);
}

/** The apps installed on this phone (Android), loaded once. Empty where the native module is absent. */
export function useInstalledApps(): { apps: InstalledApp[]; labels: ReadonlyMap<string, string>; loading: boolean } {
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    listInstalledApps()
      .then((list) => {
        if (!cancelled) setApps(list);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const labels = useMemo(() => new Map(apps.map((a) => [a.packageName, a.label])), [apps]);
  return { apps, labels, loading };
}
