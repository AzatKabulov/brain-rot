/** Shared observation types for the usage domain. Pure TypeScript, no platform imports. */

export type ObservationKind = 'use' | 'untracked' | 'rest' | 'gap';

/** A contiguous stretch of observed phone state. Times are epoch milliseconds. */
export type ObservationInterval = {
  start: number;
  end: number;
  kind: ObservationKind;
  /** The tracked app in front, for `use` intervals. */
  packageName?: string;
};

/** An observation interval that knows which visit it belongs to (`use` intervals only). */
export type VisitInterval = ObservationInterval & { visit?: string };

export type Visit = {
  id: string;
  packageName: string;
  start: number;
  end: number;
  /** Foreground time inside the visit; short merged interruptions are excluded. */
  activeMs: number;
  isOpening: boolean;
};

export type AppUsage = { activeMs: number; visits: number; openings: number };

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
