/**
 * Raw Android usage events → one contiguous observation timeline.
 * Pure: no React Native imports. Rules: docs/CONDITION_MODEL.md §3.
 *
 * The normalizer works in windows. Its state at the end of one window (`finalState`) starts the next, so
 * ingestion never needs to look back arbitrarily far to know whether the screen was on or which app was in front.
 */
import { assignVisits } from './visits';
import type { AppUsage, ObservationInterval, ObservationKind, Visit } from './types';

export type { AppUsage, ObservationInterval, ObservationKind, Visit };

export type RawUsageEvent = {
  packageName: string;
  className: string;
  type: string;
  timestamp: number;
};

/** What the normalizer knows about the phone at an instant. Serializable, so ingestion can persist it. */
export type NormalizerState = {
  /** null until the first evidence arrives. */
  screenOn: boolean | null;
  locked: boolean;
  shutdown: boolean;
  /** Packages with a resumed activity, and the activity classes that are resumed. */
  resumed: [string, string[]][];
  /** Packages by most recent resume, newest last. */
  order: string[];
};

export const EMPTY_STATE: NormalizerState = { screenOn: null, locked: false, shutdown: false, resumed: [], order: [] };

/** Which apps count as tracked, and when that changed. Changes apply from the moment they were made. */
export type TrackedSelection = {
  isTracked(packageName: string, at: number): boolean;
  /** Instants in the open interval (from, to) when the selection changed. */
  changeTimes(from: number, to: number): number[];
};

export function constantSelection(packages: ReadonlySet<string>): TrackedSelection {
  return { isTracked: (pkg) => packages.has(pkg), changeTimes: () => [] };
}

export type SelectionChange = { packageName: string; action: 'add' | 'remove'; effectiveAt: number };

/** Builds a selection from its change history (an app is tracked from an `add` until the next `remove`). */
export function selectionFromChanges(changes: readonly SelectionChange[]): TrackedSelection {
  const byPackage = new Map<string, SelectionChange[]>();
  for (const c of [...changes].sort((a, b) => a.effectiveAt - b.effectiveAt)) {
    const list = byPackage.get(c.packageName) ?? [];
    list.push(c);
    byPackage.set(c.packageName, list);
  }
  const times = [...new Set(changes.map((c) => c.effectiveAt))].sort((a, b) => a - b);
  return {
    isTracked(pkg, at) {
      const list = byPackage.get(pkg);
      if (!list) return false;
      let tracked = false;
      for (const c of list) {
        if (c.effectiveAt > at) break;
        tracked = c.action === 'add';
      }
      return tracked;
    },
    changeTimes: (from, to) => times.filter((t) => t > from && t < to),
  };
}

export type NormalizeOptions = {
  from: number;
  to: number;
  tracked: ReadonlySet<string> | TrackedSelection;
  /**
   * The state at `from`. When given, events before `from` are ignored. When absent, the state starts empty at the
   * first event, and time before any evidence is a gap.
   */
  initialState?: NormalizerState;
  /** Interruptions of the same app up to this long continue the visit (proposed 10 s). */
  mergeToleranceMs?: number;
  /** A visit becomes an opening once it lasts this long (decided: 60 s). */
  openingMs?: number;
};

export type NormalizedUsage = {
  /** Contiguous and covering [from, to). */
  intervals: ObservationInterval[];
  /** The state at `to`, to start the next window. */
  finalState: NormalizerState;
  /** Visits and per-app totals inside this window, for debugging and the dev screens. */
  visits: Visit[];
  perApp: Record<string, AppUsage>;
  totals: Record<ObservationKind, number>;
};

type State = {
  screenOn: boolean | null;
  locked: boolean;
  shutdown: boolean;
  resumed: Map<string, Set<string>>;
  order: string[];
};

type Observation = { kind: ObservationKind; packageName?: string };

function toState(s: NormalizerState): State {
  return {
    screenOn: s.screenOn,
    locked: s.locked,
    shutdown: s.shutdown,
    resumed: new Map(s.resumed.map(([pkg, classes]) => [pkg, new Set(classes)])),
    order: [...s.order],
  };
}

function fromState(s: State): NormalizerState {
  return {
    screenOn: s.screenOn,
    locked: s.locked,
    shutdown: s.shutdown,
    resumed: [...s.resumed].map(([pkg, classes]) => [pkg, [...classes]]),
    order: [...s.order],
  };
}

function topPackage(state: State): string | null {
  for (let i = state.order.length - 1; i >= 0; i--) {
    if (state.resumed.has(state.order[i])) return state.order[i];
  }
  return null;
}

function observe(state: State, at: number, tracked: TrackedSelection): Observation {
  if (state.shutdown || state.screenOn === null) return { kind: 'gap' };
  if (!state.screenOn) return { kind: 'rest' };
  if (state.locked) return { kind: 'untracked' };
  const top = topPackage(state);
  if (top !== null && tracked.isTracked(top, at)) return { kind: 'use', packageName: top };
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
      // No activity is resumed while the screen is off; clearing also heals a lost pause event.
      state.screenOn = false;
      state.resumed.clear();
      state.order = [];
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
      state.resumed.clear();
      state.order = [];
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
  const { from, to } = options;
  const tracked: TrackedSelection =
    options.tracked instanceof Set || 'has' in options.tracked
      ? constantSelection(options.tracked as ReadonlySet<string>)
      : (options.tracked as TrackedSelection);
  const state = toState(options.initialState ?? EMPTY_STATE);
  const withInitial = options.initialState !== undefined;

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
  const changes = tracked.changeTimes(from, to);
  /** Emits [start, end) in pieces, splitting where the tracked selection changed. */
  const emit = (start: number, end: number) => {
    let cursor = start;
    for (const t of changes) {
      if (t <= cursor || t >= end) continue;
      push(cursor, t, observe(state, cursor, tracked));
      cursor = t;
    }
    push(cursor, end, observe(state, cursor, tracked));
  };

  const sorted = dedupeAndSort(events);
  let cursor = withInitial ? from : Math.min(from, ...(sorted.length ? [sorted[0].timestamp] : [from]));
  for (const event of sorted) {
    if (event.timestamp >= to) break;
    if (withInitial && event.timestamp < from) continue;
    emit(cursor, event.timestamp);
    apply(state, event);
    cursor = Math.max(cursor, event.timestamp);
  }
  emit(cursor, to);

  const { visits, perApp } = assignVisits(intervals, {
    mergeToleranceMs: options.mergeToleranceMs,
    openingMs: options.openingMs,
  });
  const totals: Record<ObservationKind, number> = { use: 0, untracked: 0, rest: 0, gap: 0 };
  for (const iv of intervals) totals[iv.kind] += iv.end - iv.start;

  return { intervals, finalState: fromState(state), visits, perApp, totals };
}
