import { NativeModule, requireOptionalNativeModule } from 'expo';

import type {
  BrainrotUsageEvents,
  DeviceInfo,
  FocusMonitorConfig,
  FocusMonitorLogEntry,
  InstalledApp,
  RawEventBatch,
  UsageAccess,
} from './BrainrotUsage.types';

declare class BrainrotUsageModule extends NativeModule<BrainrotUsageEvents> {
  getUsageAccess(): UsageAccess;
  openUsageAccessSettings(): void;
  queryEvents(fromMs: number, toMs: number, includeAll: boolean): Promise<RawEventBatch>;
  listLaunchableApps(): Promise<InstalledApp[]>;
  getDeviceInfo(): DeviceInfo;
  isIgnoringBatteryOptimizations(): boolean;
  requestIgnoreBatteryOptimizations(): void;
  startFocusMonitor(config: FocusMonitorConfig): void;
  stopFocusMonitor(): void;
  isFocusMonitorRunning(): boolean;
  getFocusMonitorLog(): Promise<FocusMonitorLogEntry[]>;
  clearFocusMonitorLog(): void;
}

/** Null wherever the native module is absent: iPhone (Expo Go), web, and Android Expo Go. */
export default requireOptionalNativeModule<BrainrotUsageModule>('BrainrotUsage');
