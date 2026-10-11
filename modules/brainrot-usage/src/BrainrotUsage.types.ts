export type UsageAccess = 'granted' | 'denied';

/** Column-oriented batch from `queryEvents`; index i across all arrays is one event. */
export type RawEventBatch = {
  packageNames: string[];
  classNames: string[];
  types: string[];
  timestamps: number[];
};

export type InstalledApp = {
  packageName: string;
  label: string;
};

export type DeviceInfo = {
  manufacturer: string;
  model: string;
  sdkInt: number;
  release: string;
  packageName: string;
};

export type FocusMonitorConfig = {
  sessionId: string;
  packages: string[];
  untilMs: number;
  cooldownMs: number;
  pollMs: number;
  messages: string[];
};

export type FocusMonitorLogEntry = {
  kind: 'start' | 'restart' | 'end' | 'stop' | 'reminder' | 'reminder_blocked' | 'cooldown' | 'error';
  at: number;
  sessionId?: string;
  packageName?: string;
  eventAt?: number;
  detectedAt?: number;
  postedAt?: number;
  delivered?: boolean;
  battery?: number;
  packages?: number;
  pollMs?: number;
  untilMs?: number;
  reminders?: number;
  message?: string;
};

export type FocusInterruption = {
  sessionId: string;
  packageName: string;
  eventAt: number;
  detectedAt: number;
  postedAt: number;
  delivered: boolean;
};

export type BrainrotUsageEvents = {
  onFocusInterruption: (payload: FocusInterruption) => void;
};
