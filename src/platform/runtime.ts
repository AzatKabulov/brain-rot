import { Platform } from 'react-native';

import { getDb } from '../data/expoDb';
import { ensureDeviceId } from '../data/repos/basics';
import type { Deps, DeviceInfo, FocusMonitor, UsageSource } from '../services/types';
import { createAccount } from './account';
import { queryUsageEvents, usageAvailability, usageNative } from './usage';

/** Usage events from the Android native module; on devices without it, access is simply `unavailable`. */
export const nativeUsageSource: UsageSource = {
  access: () => usageAvailability(),
  queryEvents: (fromMs, toMs) => queryUsageEvents(fromMs, toMs),
};

const noMonitor: FocusMonitor = { start: () => undefined, stop: () => undefined, isRunning: () => false };

/** The Android foreground service that watches during focus; a no-op where the native module is absent. */
const native = usageNative;
export const nativeFocusMonitor: FocusMonitor = native
  ? {
      start: (config) => native.startFocusMonitor(config),
      stop: () => native.stopFocusMonitor(),
      isRunning: () => native.isFocusMonitorRunning(),
    }
  : noMonitor;

/** What this install calls itself on the account. */
function deviceInfo(): DeviceInfo {
  if (Platform.OS === 'android') return { platform: 'android', name: 'Android phone' };
  if (Platform.OS === 'ios') return { platform: 'ios', name: 'iPhone' };
  return { platform: 'web', name: 'Browser preview' };
}

let deps: Promise<Deps> | null = null;

/** The app's services, wired to the real database and phone. Created once per JavaScript runtime. */
export function getDeps(): Promise<Deps> {
  deps ??= (async () => {
    const db = await getDb();
    return {
      db,
      deviceId: await ensureDeviceId(db),
      source: nativeUsageSource,
      monitor: nativeFocusMonitor,
      now: () => Date.now(),
      device: deviceInfo(),
      account: createAccount(),
    };
  })().catch((error) => {
    deps = null; // allow a retry
    throw error;
  });
  return deps;
}
