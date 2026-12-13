/**
 * The brain condition engine: a TypeScript port of design/condition_sim.py, the executable specification
 * (docs/CONDITION_MODEL.md §6). Changes to either must change both, and tests/fixtures/condition holds the
 * parity fixtures the simulator exports.
 *
 * Inputs are epoch milliseconds; internally everything runs in hours, exactly like the reference, so the two
 * implementations agree to floating-point rounding. Pure TypeScript: no platform imports.
 */
import { HOUR_MS, type ObservationKind } from '../usage/types';

const MINUTE = 1 / 60; // hours
const EPS = 1e-9;
const LN2 = Math.log(2);

export type EngineParams = {
  /** Minute-equivalents of uncleared load that halve the condition. */
  halvingLoad: number;
  openingCost: number;
  openingQualifyMin: number;
  buildupShare: number;
  buildupHalfLifeH: number;
  untrackedHalfLifeH: number;
  restHalfLifeH: number;
  focusHalfLifeH: number;
  breakQualifyMin: number;
  focusQualifyMin: number;
  bonusFogPerMin: number;
  bonusBuildupPerMin: number;
  bonusMaxMin: number;
};

/** Version 2 of the condition model; the working halving load is 150 until the Phase 2 calibration chooses. */
export const CONDITION_V2: EngineParams = {
  halvingLoad: 150,
  openingCost: 0.5,
  openingQualifyMin: 1,
  buildupShare: 0.12,
  buildupHalfLifeH: 48,
  untrackedHalfLifeH: 4,
  restHalfLifeH: 1.5,
  focusHalfLifeH: 0.75,
  breakQualifyMin: 10,
  focusQualifyMin: 10,
  bonusFogPerMin: 0.006,
  bonusBuildupPerMin: 0.001,
  bonusMaxMin: 60,
};

export const CONDITION_VERSION = 'condition-v2';

export type EngineInterval = {
  start: number;
  end: number;
  kind: ObservationKind;
  /** Id of the visit a `use` interval belongs to; one visit may span several intervals. */
  visit?: string;
};

export type FocusBlockInput = { start: number; plannedEnd: number };

export type FocusSessionInput = {
  id: string;
  blocks: readonly FocusBlockInput[];
  /** When the session stopped: the last planned end, or the moment it was ended early. */
  end: number;
};

export type BlockSettlement = {
  /** Observed untracked-app or phone-rest time inside the block. */
  eligibleMs: number;
  /** Observed tracked-app time inside the block. */
  useMs: number;
  /** Unobserved time inside the block. */
  gapMs: number;
  completed: boolean;
  /** Fog and build-up multipliers of the completion bonus, or null when none was earned. */
  bonus: readonly [number, number] | null;
};

export type SessionSettlement = {
  id: string;
  /** When the session reached its eligible-minute threshold, or null if it never did. */
  qualifiedAtMs: number | null;
  blocks: BlockSettlement[];
};

export type EngineState = { fog: number; buildup: number };

type Interval = { start: number; end: number; kind: ObservationKind; visit?: string };
type Piece = { iv: number; session: number | null };
type Impulse = { kind: 'open' } | { kind: 'bonus'; fogFactor: number; buildupFactor: number };
type Cls = ObservationKind | 'focus' | 'hold';

const isAway = (k: ObservationKind) => k === 'untracked' || k === 'rest';

/** Index of the first element greater than x. */
function bisectRight(a: readonly number[], x: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (x < a[mid]) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Index of the first element not less than x. */
function bisectLeft(a: readonly number[], x: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function validateTimeline(timeline: readonly EngineInterval[]): void {
  if (timeline.length === 0) throw new Error('empty timeline');
  const seen = new Set<string>();
  let lastVisit: string | undefined;
  for (let i = 0; i < timeline.length; i++) {
    const iv = timeline[i];
    if ((iv.end - iv.start) / HOUR_MS <= EPS) throw new Error(`empty or reversed interval at ${iv.start}`);
    if (iv.kind !== 'use' && iv.kind !== 'untracked' && iv.kind !== 'rest' && iv.kind !== 'gap') {
      throw new Error(`unknown observation kind ${String(iv.kind)}`);
    }
    if ((iv.kind === 'use') !== (iv.visit !== undefined)) {
      throw new Error('use intervals, and only use intervals, carry a visit id');
    }
    if (iv.visit !== undefined && iv.visit !== lastVisit) {
      if (seen.has(iv.visit)) throw new Error(`visit ${iv.visit} is interleaved with another visit`);
      seen.add(iv.visit);
      lastVisit = iv.visit;
    }
    if (i > 0 && Math.abs(timeline[i - 1].end - iv.start) / HOUR_MS > EPS) {
      throw new Error(`timeline is not one chronological sequence at ${timeline[i - 1].end} -> ${iv.start}`);
    }
  }
}

/**
 * Projects fog and build-up from one observation timeline plus focus sessions.
 *
 * Every query uses only what is known at the query time. A break or focus session that has not qualified by
 * then earns nothing yet; once it qualifies, its first minutes are credited too.
 */
export class Engine {
  readonly params: EngineParams;
  /** The fog and build-up at the end of the timeline, with every break and session settled. */
  final: EngineState = { fog: 0, buildup: 0 };
  /** Per-session settlement details, in start order: eligible time per block, qualification, bonuses. */
  settlements: SessionSettlement[] = [];

  private readonly tl: Interval[];
  private readonly initial: EngineState;
  private readonly sessions: FocusSessionInput[];
  private readonly ivStarts: number[];
  private streakOf: (number | null)[] = [];
  private streaks: [number, number][] = [];
  private windows: [number, number, number][] = [];
  private windowStarts: number[] = [];
  private qualifiedAt: (number | null)[] = [];
  private bonuses: [number, number, number][] = [];
  private cuts: number[] = [];
  private impulses: Impulse[][] = [];
  private pieces: Piece[] = [];
  private before: [number, number][] = [];

  /** `initial` is the state at the start of the timeline: a settled snapshot. */
  constructor(
    params: EngineParams,
    timeline: readonly EngineInterval[],
    sessions: readonly FocusSessionInput[] = [],
    initial: EngineState = { fog: 0, buildup: 0 },
  ) {
    validateTimeline(timeline);
    this.params = params;
    this.initial = initial;
    this.tl = timeline.map((iv) => ({
      start: iv.start / HOUR_MS,
      end: iv.end / HOUR_MS,
      kind: iv.kind,
      visit: iv.visit,
    }));
    this.sessions = [...sessions].sort((a, b) => a.blocks[0].start - b.blocks[0].start);
    this.ivStarts = this.tl.map((iv) => iv.start);
    this.indexStreaks();
    this.settleSessions();
    this.buildPieces();
    this.buildTrajectory();
  }

  /** Fog and build-up as known at time `tMs`. Replays only from the earliest open qualifier. */
  stateAt(tMs: number): EngineState {
    const T = tMs / HOUR_MS;
    if (!(this.cuts[0] - EPS <= T && T <= this.cuts[this.cuts.length - 1] + EPS)) {
      throw new Error('query outside the timeline');
    }
    const p = this.params;
    let r = T;
    const i = Math.min(bisectRight(this.ivStarts, T + EPS) - 1, this.tl.length - 1);
    const sk = this.streakOf[i];
    if (sk !== null) {
      const [s0, s1] = this.streaks[sk];
      if (T < s1 - EPS && T - s0 < p.breakQualifyMin * MINUTE - EPS) r = Math.min(r, s0);
    }
    this.sessions.forEach((s, si) => {
      const q = this.qualifiedAt[si];
      const sStart = s.blocks[0].start / HOUR_MS;
      const sEnd = s.end / HOUR_MS;
      if (sStart <= T + EPS && T < sEnd - EPS && (q === null || q > T + EPS)) r = Math.min(r, sStart);
    });
    let c = bisectRight(this.cuts, r + EPS) - 1;
    let [fog, bu] = this.before[c];
    while (this.cuts[c] <= T + EPS) {
      [fog, bu] = this.applyImpulses(fog, bu, c);
      if (c === this.pieces.length) break;
      const end = Math.min(this.cuts[c + 1], T);
      if (end - this.cuts[c] > EPS) [fog, bu] = this.advance(fog, bu, end - this.cuts[c], this.classify(c, T));
      if (this.cuts[c + 1] > T + EPS) break;
      c += 1;
    }
    return { fog, buildup: bu };
  }

  loadAt(tMs: number): number {
    const s = this.stateAt(tMs);
    return s.fog + s.buildup;
  }

  /** Condition (0–100) at time `tMs`. */
  conditionAt(tMs: number, halvingLoad = this.params.halvingLoad): number {
    return 100 * 0.5 ** (Math.max(this.loadAt(tMs), 0) / halvingLoad);
  }

  /** The earliest and latest times the engine can answer for. */
  get range(): { start: number; end: number } {
    return { start: this.cuts[0] * HOUR_MS, end: this.cuts[this.cuts.length - 1] * HOUR_MS };
  }

  // ------------------------------------------------------------------ structure

  /** A streak is a maximal run of observed time away from tracked apps. Tracked use and gaps end it. */
  private indexStreaks(): void {
    this.streakOf = new Array<number | null>(this.tl.length).fill(null);
    this.streaks = [];
    this.tl.forEach((iv, i) => {
      if (!isAway(iv.kind)) return;
      let k: number;
      if (i > 0 && this.streakOf[i - 1] !== null) {
        k = this.streakOf[i - 1] as number;
        this.streaks[k][1] = iv.end;
      } else {
        k = this.streaks.length;
        this.streaks.push([iv.start, iv.end]);
      }
      this.streakOf[i] = k;
    });
  }

  private clip(a: number, b: number): [number, number, ObservationKind][] {
    const out: [number, number, ObservationKind][] = [];
    let i = Math.max(bisectRight(this.ivStarts, a + EPS) - 1, 0);
    while (i < this.tl.length && this.tl[i].start < b - EPS) {
      const iv = this.tl[i];
      const s = Math.max(iv.start, a);
      const e = Math.min(iv.end, b);
      if (e - s > EPS) out.push([s, e, iv.kind]);
      i += 1;
    }
    return out;
  }

  /** Eligible minutes, qualification time, and completion bonuses, each decided once. */
  private settleSessions(): void {
    const p = this.params;
    const need = p.focusQualifyMin * MINUTE;
    this.windows = [];
    this.qualifiedAt = [];
    this.bonuses = [];
    this.settlements = [];
    let previousEnd = -Infinity;
    this.sessions.forEach((s, si) => {
      const sStart = s.blocks[0].start / HOUR_MS;
      const sEnd = s.end / HOUR_MS;
      if (sStart < previousEnd - EPS) throw new Error('focus sessions overlap');
      previousEnd = sEnd;
      let got = 0;
      let q: number | null = null;
      const blocks: BlockSettlement[] = [];
      for (const b of s.blocks) {
        const plannedStart = b.start / HOUR_MS;
        const plannedEnd = b.plannedEnd / HOUR_MS;
        const a = plannedStart;
        const e = Math.min(plannedEnd, sEnd);
        let eligible = 0;
        let use = 0;
        let gap = 0;
        let completed = false;
        let bonus: [number, number] | null = null;
        if (e - a > EPS) {
          this.windows.push([a, e, si]);
          for (const [x, y, kind] of this.clip(a, e)) {
            if (isAway(kind)) {
              if (q === null && got + (y - x) >= need - EPS) q = x + (need - got);
              got += y - x;
              eligible += y - x;
            } else if (kind === 'use') {
              use += y - x;
            } else if (kind === 'gap') {
              gap += y - x;
            }
          }
          completed = sEnd >= plannedEnd - EPS;
          if (completed && q !== null && q <= plannedEnd + EPS) {
            const minutes = eligible / MINUTE;
            const share = minutes / ((plannedEnd - plannedStart) / MINUTE);
            const m = Math.min(minutes, p.bonusMaxMin) * share;
            bonus = [1 - p.bonusFogPerMin * m, 1 - p.bonusBuildupPerMin * m];
            this.bonuses.push([plannedEnd, bonus[0], bonus[1]]);
          }
        }
        blocks.push({ eligibleMs: eligible * HOUR_MS, useMs: use * HOUR_MS, gapMs: gap * HOUR_MS, completed, bonus });
      }
      this.qualifiedAt.push(q);
      this.settlements.push({ id: s.id, qualifiedAtMs: q === null ? null : q * HOUR_MS, blocks });
    });
    this.windows.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
    this.windowStarts = this.windows.map((w) => w[0]);
  }

  private buildPieces(): void {
    const p = this.params;
    const impulses: [number, number, Impulse][] = [];
    const needOpen = p.openingQualifyMin * MINUTE;
    const active = new Map<string, number>();
    for (const iv of this.tl) {
      if (iv.kind !== 'use') continue;
      const id = iv.visit as string;
      const got = active.get(id) ?? 0;
      const dur = iv.end - iv.start;
      if (got < needOpen - EPS && needOpen - EPS <= got + dur) {
        impulses.push([iv.start + (needOpen - got), 0, { kind: 'open' }]);
      }
      active.set(id, got + dur);
    }
    for (const [t, fogFactor, buildupFactor] of this.bonuses) {
      impulses.push([t, 1, { kind: 'bonus', fogFactor, buildupFactor }]);
    }
    const times = [...this.ivStarts, this.tl[this.tl.length - 1].end];
    for (const w of this.windows) times.push(w[0], w[1]);
    for (const imp of impulses) times.push(imp[0]);
    times.sort((x, y) => x - y);
    const cuts: number[] = [];
    for (const t of times) {
      if (cuts.length === 0 || t - cuts[cuts.length - 1] > EPS) cuts.push(t);
    }
    this.cuts = cuts;
    this.impulses = cuts.map(() => []);
    impulses.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    for (const [t, , impulse] of impulses) this.impulses[bisectLeft(cuts, t - EPS)].push(impulse);
    this.pieces = [];
    for (const a of cuts.slice(0, -1)) {
      const iv = bisectRight(this.ivStarts, a + EPS) - 1;
      const j = bisectRight(this.windowStarts, a + EPS) - 1;
      const session = j >= 0 && a < this.windows[j][1] - EPS ? this.windows[j][2] : null;
      this.pieces.push({ iv, session });
    }
  }

  // ------------------------------------------------------------------ dynamics

  private classify(k: number, T: number): Cls {
    const { iv, session } = this.pieces[k];
    const kind = this.tl[iv].kind;
    if (kind === 'use' || kind === 'gap') return kind;
    if (session !== null) {
      const q = this.qualifiedAt[session];
      if (q !== null && q <= T + EPS) return 'focus';
    }
    const [s0, s1] = this.streaks[this.streakOf[iv] as number];
    if (Math.min(s1, T) - s0 >= this.params.breakQualifyMin * MINUTE - EPS) return kind;
    return 'hold';
  }

  private fogRate(cls: 'untracked' | 'rest' | 'focus'): number {
    const p = this.params;
    const halfLife = cls === 'untracked' ? p.untrackedHalfLifeH : cls === 'rest' ? p.restHalfLifeH : p.focusHalfLifeH;
    return LN2 / halfLife;
  }

  private advance(fog: number, bu: number, dt: number, cls: Cls): [number, number] {
    if (cls === 'gap' || dt <= 0) return [fog, bu]; // unobserved time: nothing is added, nothing is cleared
    const p = this.params;
    const kb = LN2 / p.buildupHalfLifeH;
    const eb = Math.exp(-kb * dt);
    if (cls === 'use') {
      const rate = 60; // minute-equivalents per hour of tracked use
      return [fog + rate * dt, bu * eb + ((p.buildupShare * rate) / kb) * (1 - eb)];
    }
    const k = cls === 'hold' ? 0 : this.fogRate(cls);
    return [fog * Math.exp(-k * dt), bu * eb];
  }

  private applyImpulses(fog: number, bu: number, c: number): [number, number] {
    for (const imp of this.impulses[c]) {
      if (imp.kind === 'open') {
        fog += this.params.openingCost;
        bu += this.params.buildupShare * this.params.openingCost;
      } else {
        fog *= imp.fogFactor;
        bu *= imp.buildupFactor;
      }
    }
    return [fog, bu];
  }

  /** The settled trajectory: the state before each cut's impulses, using final classifications. */
  private buildTrajectory(): void {
    let fog = this.initial.fog;
    let bu = this.initial.buildup;
    this.before = [];
    for (let k = 0; k < this.cuts.length; k++) {
      this.before.push([fog, bu]);
      [fog, bu] = this.applyImpulses(fog, bu, k);
      if (k < this.pieces.length) {
        [fog, bu] = this.advance(fog, bu, this.cuts[k + 1] - this.cuts[k], this.classify(k, Infinity));
      }
    }
    this.final = { fog, buildup: bu };
  }
}
