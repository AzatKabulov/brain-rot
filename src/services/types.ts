/** The seams between the app's logic and the phone, so the same services run on Android, the iPhone, and in tests. */
import type { PlanRequest } from '../domain/coaching/plan-schema';
import type { RawUsageEvent } from '../domain/usage/normalize';
import type { Db } from '../data/db';
import type { Remote } from '../sync/types';

export type UsageAccessState = 'granted' | 'denied' | 'unavailable';

/** Where usage events come from. `unavailable` means this device cannot observe other apps (the iPhone). */
export interface UsageSource {
  access(): UsageAccessState;
  /** Events in [from, to), oldest first (duplicates and mild disorder are tolerated). */
  queryEvents(fromMs: number, toMs: number): Promise<RawUsageEvent[]>;
}

export type MonitorConfig = {
  sessionId: string;
  packages: string[];
  /** Flat list start0, end0, start1, end1, … (epoch ms): reminders fire only inside these work windows. */
  windows: number[];
  /** When the monitor stops by itself: the end of the last window. */
  untilMs: number;
  cooldownMs: number;
  pollMs: number;
  /** Send a reminder when a tracked app opens inside a window. */
  remind: boolean;
  messages: string[];
  blockDoneText: string;
  breakOverText: string;
  sessionDoneText: string;
};

/** The foreground service that watches during focus (Android). A no-op elsewhere. */
export interface FocusMonitor {
  start(config: MonitorConfig): void;
  stop(): void;
  isRunning(): boolean;
}

/** What this install reports about itself to the account. */
export type DeviceInfo = { platform: 'android' | 'ios' | 'web'; name: string };

export type AccountSession = { userId: string; email: string | null };

/** The account behind sync (Supabase in the app, a test database in tests). */
export interface AccountPort {
  /** False when the app was built without a server: account features are hidden and nothing touches the network. */
  readonly configured: boolean;
  /** The saved session, or null when signed out. Never contacts the server. */
  session(): Promise<AccountSession | null>;
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<AccountSession>;
  /** Forgets the session on this device. */
  signOut(): Promise<void>;
  /** Deletes the account and everything stored for it on the server. */
  deleteAccount(): Promise<void>;
  /** The server connection for the signed-in user, or null when signed out. */
  remote(): Promise<Remote | null>;
  /**
   * Asks the plan writer for a plan from these facts. Throws a `PlanError` for every failure. What it returns is the
   * function's plan, still unchecked: the caller validates it again before saving anything.
   */
  generatePlan(request: PlanRequest): Promise<unknown>;
}

export type Deps = {
  db: Db;
  deviceId: string;
  source: UsageSource;
  monitor: FocusMonitor;
  /** The current time in epoch milliseconds. */
  now(): number;
  /** This install's platform and name; derived from `source` when omitted. */
  device?: DeviceInfo;
  /** The account, when the app has a server to talk to. */
  account?: AccountPort | null;
};
