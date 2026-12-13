import { createTestDb, type TestDb } from '../../data/__tests__/nodeDb';
import { ensureDeviceId, setPreferences } from '../../data/repos/basics';
import { saveCursor, setTracked, startingCursor } from '../../data/repos/usage';
import type { PlanRequest } from '../../domain/coaching/plan-schema';
import type { RawUsageEvent } from '../../domain/usage/normalize';
import { PlanError } from '../planError';
import type {
  AccountPort,
  AccountSession,
  Deps,
  FocusMonitor,
  MonitorConfig,
  UsageAccessState,
  UsageSource,
} from '../types';

export const TIKTOK = 'com.zhiliaoapp.musically';
export const INSTAGRAM = 'com.instagram.android';
export const LAUNCHER = 'com.android.launcher3';
export const NOTES = 'com.example.notes';

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/** Local midnight of 11 October 2026 plus `days`. */
export const dayStart = (days = 0) => new Date(2026, 9, 11 + days, 0, 0, 0).getTime();
export const at = (days: number, hour: number, minute = 0, second = 0) =>
  new Date(2026, 9, 11 + days, hour, minute, second).getTime();

export class FakeSource implements UsageSource {
  events: RawUsageEvent[] = [];
  state: UsageAccessState = 'granted';
  queries: [number, number][] = [];

  access(): UsageAccessState {
    return this.state;
  }

  async queryEvents(from: number, to: number): Promise<RawUsageEvent[]> {
    this.queries.push([from, to]);
    return this.events.filter((e) => e.timestamp >= from && e.timestamp < to);
  }

  add(...events: RawUsageEvent[]) {
    this.events.push(...events);
  }
}

export class FakeMonitor implements FocusMonitor {
  started: MonitorConfig[] = [];
  stops = 0;
  running = false;

  start(config: MonitorConfig) {
    this.started.push(config);
    this.running = true;
  }

  stop() {
    this.stops += 1;
    this.running = false;
  }

  isRunning() {
    return this.running;
  }
}

export const ev = (timestamp: number, type: string, packageName = '', className = ''): RawUsageEvent => ({
  timestamp,
  type,
  packageName,
  className,
});

/** Unlock into the launcher at `t`. */
export const unlock = (t: number): RawUsageEvent[] => [
  ev(t, 'screen_interactive'),
  ev(t, 'activity_resumed', LAUNCHER, 'Home'),
];

/** Open `pkg` from the launcher at `t`. */
export const openApp = (t: number, pkg: string): RawUsageEvent[] => [
  ev(t, 'activity_paused', LAUNCHER, 'Home'),
  ev(t, 'activity_resumed', pkg, 'Main'),
];

/** Back to the launcher at `t`. */
export const leaveApp = (t: number, pkg: string): RawUsageEvent[] => [
  ev(t, 'activity_paused', pkg, 'Main'),
  ev(t, 'activity_resumed', LAUNCHER, 'Home'),
];

export const screenOff = (t: number): RawUsageEvent[] => [ev(t, 'screen_non_interactive')];

/** A plausible day starting at local midnight `day0`: some morning scrolling, a lunch glance, an evening session. */
export function typicalDay(day0: number): RawUsageEvent[] {
  const h = (hours: number, minutes = 0) => day0 + hours * HOUR + minutes * MIN;
  return [
    ...unlock(h(8)),
    ...openApp(h(9, 10), TIKTOK),
    ...leaveApp(h(9, 25), TIKTOK),
    ...screenOff(h(9, 30)),
    ...unlock(h(12)),
    ...openApp(h(12, 1), INSTAGRAM),
    ...leaveApp(h(12, 4), INSTAGRAM),
    ...screenOff(h(12, 30)),
    ...unlock(h(19, 30)),
    ...openApp(h(20), TIKTOK),
    ...leaveApp(h(20, 40), TIKTOK),
    ...screenOff(h(23, 30)),
  ];
}

export type Harness = {
  db: TestDb;
  deviceId: string;
  source: FakeSource;
  monitor: FakeMonitor;
  deps: Deps;
  clock: { now: number };
};

/** A migrated database with tracking started at `startAt` for TikTok and Instagram. */
export async function harness(startAt: number, options: { tracking?: boolean } = {}): Promise<Harness> {
  const db = await createTestDb();
  const deviceId = await ensureDeviceId(db);
  const source = new FakeSource();
  const monitor = new FakeMonitor();
  const clock = { now: startAt };
  if (options.tracking !== false) {
    await setTracked(db, [TIKTOK, INSTAGRAM], 'add', startAt, 'test');
    await saveCursor(db, deviceId, startingCursor(startAt), startAt);
  } else {
    source.state = 'unavailable';
  }
  await setPreferences(db, { onboarded: true }, startAt);
  return { db, deviceId, source, monitor, clock, deps: { db, deviceId, source, monitor, now: () => clock.now } };
}

/** A minimal account for service tests that do not need a server: it only answers plan requests. */
export class StubAccount implements AccountPort {
  readonly configured = true;
  /** What the plan writer answers; unset, it is unavailable. */
  writer: ((request: PlanRequest) => Promise<unknown>) | null = null;
  requests: PlanRequest[] = [];

  async session() {
    return null;
  }
  async sendCode() {}
  async verifyCode(): Promise<AccountSession> {
    throw new Error('not used');
  }
  async signOut() {}
  async deleteAccount() {}
  async remote() {
    return null;
  }
  async generatePlan(request: PlanRequest): Promise<unknown> {
    this.requests.push(request);
    if (!this.writer) throw new PlanError('provider_unavailable');
    return this.writer(request);
  }
}
