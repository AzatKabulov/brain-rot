/** Shared by the Android job and the stub other platforms get (Metro picks background.android.ts on Android). */
export const RECONCILE_TASK = 'brainrot-reconcile';

export type Heartbeat = {
  at: number;
  source: 'background' | 'manual';
  access: string;
  eventsLast30Min?: number;
  error?: string;
};

export type ReconcileStatus = { registered: boolean; status: string };
