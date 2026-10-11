/**
 * Raw Android usage events → one contiguous observation timeline, visits, and openings.
 * Pure: no React Native imports. Rules: docs/CONDITION_MODEL.md §3.
 */

export type RawUsageEvent = {
  packageName: string;
  className: string;
  type: string;
  timestamp: number;
};

export type ObservationKind = 'use' | 'untracked' | 'rest' | 'gap';

export type ObservationInterval = {
  start: number;
  end: number;
  kind: ObservationKind;
  packageName?: string;
};

export type Visit = {
  packageName: string;
  start: number;
  end: number;
  /** Foreground time inside the visit; short merged interruptions are excluded. */
  activeMs: number;
  isOpening: boolean;
  /** The visit was already in progress at the start of the window. */
  truncated: boolean;
};

export type AppUsage = { activeMs: number; visits: number; openings: number };

export type NormalizedUsage = {
  intervals: ObservationInterval[];
  visits: Visit[];
  perApp: Record<string, AppUsage>;
  totals: Record<ObservationKind, number>;
};

export type NormalizeOptions = {
  from: number;
  to: number;
  tracked: ReadonlySet<string>;
  /** Interruptions of the same app up to this long continue the visit (proposed 10 s). */
  mergeToleranceMs?: number;
  /** A visit becomes an opening once it lasts this long (decided: 60 s). */
  openingMs?: number;
};

type State = {
  screenOn: boolean | null; // null until the first evidence
  locked: boolean;
  shutdown: boolean;
  resumed: Map<string, Set<string>>;
  order: string[]; // packages by most recent resume, newest last
};

type Observation = { kind: ObservationKind; packageName?: string };

function topPackage(state: State): string | null {
  for (let i = state.order.length - 1; i >= 0; i--) {
    if (state.resumed.has(state.order[i])) return state.order[i];
  }
  return null;
}

function observe(state: State, tracked: ReadonlySet<string>): Observation {
  if (state.shutdown || state.screenOn === null) return { kind: 'gap' };
  if (!state.screenOn) return { kind: 'rest' };
  if (state.locked) return { kind: 'untracked' };
  const top = topPackage(state);
  if (top !== null && tracked.has(top)) return { kind: 'use', packageName: top };
  return { kind: 'untracked' };
}

function apply(state: State, event: RawUsageEvent): void {
  switch (event.type) {
    case 'activity_resumed': {
      const classes = state.resumed.get(event.packageName) ?? new Set<string>();
      classes.add(event.className);
      state.resumed.set(event.packageName, classes);
      state.order = state.order.filter((p) => p !== event.packageName);
      state.order.push(event.packageName);
      state.shutdown = false;
      if (state.screenOn === null) state.screenOn = true;
      break;
    }
    case 'activity_paused':
    case 'activity_stopped': {
      const classes = state.resumed.get(event.packageName);
      if (!classes) break;
      classes.delete(event.className);
      if (classes.size === 0) state.resumed.delete(event.packageName);
      break;
    }
    case 'screen_interactive':
      state.screenOn = true;
      state.shutdown = false;
      break;
    case 'screen_non_interactive':
      state.screenOn = false;
      break;
    case 'keyguard_shown':
      state.locked = true;
      break;
    case 'keyguard_hidden':
      state.locked = false;
      break;
    case 'device_shutdown':
      state.shutdown = true;
      state.resumed.clear();
      state.order = [];
      break;
    case 'device_startup':
      // Treated as a gap until the screen reports in (docs/CONDITION_MODEL.md §3).
      state.shutdown = false;
      state.screenOn = null;
      state.locked = false;
      break;
    default:
      break;
  }
}

function dedupeAndSort(events: readonly RawUsageEvent[]): RawUsageEvent[] {
  const seen = new Set<string>();
  const out: RawUsageEvent[] = [];
  for (const e of events) {
    const key = `${e.timestamp}|${e.type}|${e.packageName}|${e.className}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out.sort((a, b) => a.timestamp - b.timestamp); // stable: keeps native order for equal times
}

export function normalizeUsage(events: readonly RawUsageEvent[], options: NormalizeOptions): NormalizedUsage {
  const { from, to, tracked } = options;
  const mergeToleranceMs = options.mergeToleranceMs ?? 10_000;
  const openingMs = options.openingMs ?? 60_000;
  const state: State = { screenOn: null, locked: false, shutdown: false, resumed: new Map(), order: [] };

  const intervals: ObservationInterval[] = [];
  const push = (start: number, end: number, obs: Observation) => {
    const a = Math.max(start, from);
    const b = Math.min(end, to);
    if (b <= a) return;
    const last = intervals[intervals.length - 1];
    if (last && last.end === a && last.kind === obs.kind && last.packageName === obs.packageName) {
      last.end = b;
    } else {
      intervals.push(obs.packageName ? { start: a, end: b, ...obs } : { start: a, end: b, kind: obs.kind });
    }
  };

  let cursor = Math.min(from, ...events.map((e) => e.timestamp));
  for (const event of dedupeAndSort(events)) {
    if (event.timestamp > to) break;
    push(cursor, event.timestamp, observe(state, tracked));
    apply(state, event);
    cursor = Math.max(cursor, event.timestamp);
  }
  push(cursor, to, observe(state, tracked));

  // A visit continues across a short interruption only if no other tracked app was used meanwhile.
  const visits: Visit[] = [];
  for (const iv of intervals) {
    if (iv.kind !== 'use' || !iv.packageName) continue;
    const last = visits[visits.length - 1];
    const sameVisit =
      last !== undefined && last.packageName === iv.packageName && iv.start - last.end <= mergeToleranceMs;
    if (sameVisit) {
      last.end = iv.end;
      last.activeMs += iv.end - iv.start;
    } else {
      visits.push({
        packageName: iv.packageName,
        start: iv.start,
        end: iv.end,
        activeMs: iv.end - iv.start,
        isOpening: false,
        truncated: iv.start === from,
      });
    }
  }

  const perApp: Record<string, AppUsage> = {};
  for (const visit of visits) {
    visit.isOpening = visit.activeMs >= openingMs;
    const app = (perApp[visit.packageName] ??= { activeMs: 0, visits: 0, openings: 0 });
    app.activeMs += visit.activeMs;
    app.visits += 1;
    app.openings += visit.isOpening ? 1 : 0;
  }

  const totals: Record<ObservationKind, number> = { use: 0, untracked: 0, rest: 0, gap: 0 };
  for (const iv of intervals) totals[iv.kind] += iv.end - iv.start;

  return { intervals, visits, perApp, totals };
}
