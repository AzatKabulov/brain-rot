"""Reference simulator for the brain condition model (docs/CONDITION_MODEL.md).

    python design/condition_sim.py           run the regression checks, then print the doc tables
    python design/condition_sim.py --check   run the regression checks only
    python design/condition_sim.py --export-fixtures PATH   write the TypeScript parity fixtures

The Engine class is the executable specification that the TypeScript engine must match
(PLAN.md, Phase 2). Synthetic days are seeded and reproducible. Replace them with an exported
real week once the Android tracking spike exists.
"""
from __future__ import annotations

import argparse
import math
import random
import sys
from bisect import bisect_left, bisect_right
from dataclasses import dataclass

USE, UNTRACKED, REST, GAP = "use", "untracked", "rest", "gap"  # observed phone states
FOCUS, HOLD = "focus", "hold"  # derived: credited focus time / away time with no credit (yet)
AWAY = (UNTRACKED, REST)

LN2 = math.log(2)
MINUTE = 1 / 60  # timeline unit is hours
EPS = 1e-9
INF = float("inf")


@dataclass(frozen=True)
class Params:
    halving_load: float = 150.0  # minute-equivalents (ME) of uncleared load that halve condition
    opening_cost: float = 0.5  # ME per qualified opening
    opening_qualify_min: float = 1.0
    buildup_share: float = 0.12  # share of every new load that also becomes build-up
    buildup_half_life_h: float = 48.0
    untracked_half_life_h: float = 4.0
    rest_half_life_h: float = 1.5
    focus_half_life_h: float = 0.75
    break_qualify_min: float = 10.0
    focus_qualify_min: float = 10.0
    bonus_fog_per_min: float = 0.006  # per eligible minute, scaled by the block's eligible share
    bonus_buildup_per_min: float = 0.001
    bonus_max_min: float = 60.0

    def fog_rate(self, cls):
        half_life = {UNTRACKED: self.untracked_half_life_h, REST: self.rest_half_life_h,
                     FOCUS: self.focus_half_life_h}[cls]
        return LN2 / half_life

    def condition(self, load):
        return 100.0 * 0.5 ** (max(load, 0.0) / self.halving_load)


@dataclass(frozen=True)
class Interval:
    start: float  # hours since day 0, 00:00 local
    end: float
    kind: str
    visit: int | None = None  # USE intervals carry a visit id; one visit may span several intervals


@dataclass(frozen=True)
class Block:
    start: float
    planned_end: float


@dataclass(frozen=True)
class Session:
    id: str
    blocks: tuple
    end: float  # when the session stopped: the last planned end, or the early-end time


def validate_timeline(tl):
    if not tl:
        raise ValueError("empty timeline")
    seen, last_visit = set(), None
    for iv in tl:
        if iv.end - iv.start <= EPS:
            raise ValueError(f"empty or reversed interval at {iv.start:.6f}")
        if iv.kind not in (USE, UNTRACKED, REST, GAP):
            raise ValueError(f"unknown observation kind {iv.kind!r}")
        if (iv.kind == USE) != (iv.visit is not None):
            raise ValueError("USE intervals, and only USE intervals, carry a visit id")
        if iv.visit is not None and iv.visit != last_visit:
            if iv.visit in seen:  # a visit's intervals are consecutive among tracked-use intervals
                raise ValueError(f"visit {iv.visit} is interleaved with another visit")
            seen.add(iv.visit)
            last_visit = iv.visit
    for a, b in zip(tl, tl[1:]):
        if abs(a.end - b.start) > EPS:
            raise ValueError(f"timeline is not one chronological sequence at {a.end:.6f} -> {b.start:.6f}")


class Engine:
    """Projects fog and build-up from one observation timeline plus focus sessions.

    Every query uses only what is known at the query time T. A break or focus session that has not
    qualified by T earns nothing yet; once it qualifies, its first minutes are credited as well.
    """

    def __init__(self, p, timeline, sessions=(), initial=(0.0, 0.0)):
        """`initial` is the (fog, build-up) state at the start of the timeline: a settled snapshot."""
        validate_timeline(timeline)
        self.p = p
        self.initial = initial
        self.tl = list(timeline)
        self.sessions = sorted(sessions, key=lambda s: s.blocks[0].start)
        self.iv_starts = [iv.start for iv in self.tl]
        self._index_streaks()
        self._settle_sessions()
        self._build_pieces()
        self._build_trajectory()

    # ------------------------------------------------------------------ structure

    def _index_streaks(self):
        """A streak is a maximal run of observed time away from tracked apps. USE and GAP end it."""
        self.streak_of = [None] * len(self.tl)
        self.streaks = []
        for i, iv in enumerate(self.tl):
            if iv.kind not in AWAY:
                continue
            if i and self.streak_of[i - 1] is not None:
                k = self.streak_of[i - 1]
                self.streaks[k][1] = iv.end
            else:
                k = len(self.streaks)
                self.streaks.append([iv.start, iv.end])
            self.streak_of[i] = k

    def _clip(self, a, b):
        i = max(bisect_right(self.iv_starts, a + EPS) - 1, 0)
        while i < len(self.tl) and self.tl[i].start < b - EPS:
            iv = self.tl[i]
            s, e = max(iv.start, a), min(iv.end, b)
            if e - s > EPS:
                yield s, e, iv.kind
            i += 1

    def _settle_sessions(self):
        """Eligible minutes, qualification time and completion bonuses, each decided once."""
        p = self.p
        need = p.focus_qualify_min * MINUTE
        self.windows, self.qualified_at, self.bonuses, self.results = [], [], [], []
        previous_end = -INF
        for si, s in enumerate(self.sessions):
            if s.blocks[0].start < previous_end - EPS:
                raise ValueError("focus sessions overlap")
            previous_end = s.end
            got, q, blocks = 0.0, None, []
            for b in s.blocks:
                a, e = b.start, min(b.planned_end, s.end)
                detail = {"eligible": 0.0, "use": 0.0, "gap": 0.0, "completed": False,
                          "bonus": None}  # hours; bonus = (fog factor, build-up factor)
                blocks.append(detail)
                if e - a <= EPS:
                    continue
                self.windows.append((a, e, si))
                for x, y, kind in self._clip(a, e):
                    if kind in AWAY:
                        if q is None and got + (y - x) >= need - EPS:
                            q = x + (need - got)
                        got += y - x
                        detail["eligible"] += y - x
                    elif kind == USE:
                        detail["use"] += y - x
                    elif kind == GAP:
                        detail["gap"] += y - x
                detail["completed"] = s.end >= b.planned_end - EPS
                if detail["completed"] and q is not None and q <= b.planned_end + EPS:
                    minutes = detail["eligible"] / MINUTE
                    share = minutes / ((b.planned_end - b.start) / MINUTE)
                    m = min(minutes, p.bonus_max_min) * share
                    detail["bonus"] = (1 - p.bonus_fog_per_min * m, 1 - p.bonus_buildup_per_min * m)
                    self.bonuses.append((b.planned_end, *detail["bonus"]))
            self.qualified_at.append(q)
            self.results.append({"id": s.id, "qualified_at": q, "blocks": blocks})
        self.windows.sort()
        self.window_starts = [w[0] for w in self.windows]

    def _build_pieces(self):
        p = self.p
        impulses, active = [], {}
        need_open = p.opening_qualify_min * MINUTE
        for iv in self.tl:
            if iv.kind != USE:
                continue
            got, dur = active.get(iv.visit, 0.0), iv.end - iv.start
            if got < need_open - EPS <= got + dur:
                impulses.append((iv.start + (need_open - got), 0, "open", None))
            active[iv.visit] = got + dur
        for t, ff, bf in self.bonuses:
            impulses.append((t, 1, "bonus", (ff, bf)))
        times = self.iv_starts + [self.tl[-1].end]
        times += [w[0] for w in self.windows] + [w[1] for w in self.windows]
        times += [imp[0] for imp in impulses]
        cuts = []
        for t in sorted(times):
            if not cuts or t - cuts[-1] > EPS:
                cuts.append(t)
        self.cuts = cuts
        self.impulses = [[] for _ in cuts]
        for t, _, kind, data in sorted(impulses, key=lambda x: (x[0], x[1])):
            self.impulses[bisect_left(cuts, t - EPS)].append((kind, data))
        self.pieces = []
        for a in cuts[:-1]:
            iv = bisect_right(self.iv_starts, a + EPS) - 1
            j = bisect_right(self.window_starts, a + EPS) - 1
            si = self.windows[j][2] if j >= 0 and a < self.windows[j][1] - EPS else None
            self.pieces.append((iv, si))

    # ------------------------------------------------------------------ dynamics

    def classify(self, k, T):
        iv, si = self.pieces[k]
        kind = self.tl[iv].kind
        if kind in (USE, GAP):
            return kind
        if si is not None:
            q = self.qualified_at[si]
            if q is not None and q <= T + EPS:
                return FOCUS
        s0, s1 = self.streaks[self.streak_of[iv]]
        if min(s1, T) - s0 >= self.p.break_qualify_min * MINUTE - EPS:
            return kind
        return HOLD

    def _advance(self, fog, bu, dt, cls):
        if cls == GAP or dt <= 0:
            return fog, bu  # unobserved time: nothing is added, nothing is cleared
        p = self.p
        kb = LN2 / p.buildup_half_life_h
        eb = math.exp(-kb * dt)
        if cls == USE:
            rate = 60.0  # ME per hour of tracked use
            return fog + rate * dt, bu * eb + (p.buildup_share * rate / kb) * (1 - eb)
        k = 0.0 if cls == HOLD else p.fog_rate(cls)
        return fog * math.exp(-k * dt), bu * eb

    def _apply_impulses(self, fog, bu, c):
        for kind, data in self.impulses[c]:
            if kind == "open":
                fog += self.p.opening_cost
                bu += self.p.buildup_share * self.p.opening_cost
            else:
                fog, bu = fog * data[0], bu * data[1]
        return fog, bu

    def _build_trajectory(self):
        """Settled trajectory: the state before each cut's impulses, using final classifications."""
        fog, bu = self.initial
        self.before = []
        for k in range(len(self.cuts)):
            self.before.append((fog, bu))
            fog, bu = self._apply_impulses(fog, bu, k)
            if k < len(self.pieces):
                fog, bu = self._advance(fog, bu, self.cuts[k + 1] - self.cuts[k], self.classify(k, INF))
        self.final = (fog, bu)

    def state_at(self, T):
        """(fog, build-up) as known at time T. Replays only from the earliest open qualifier."""
        if not self.cuts[0] - EPS <= T <= self.cuts[-1] + EPS:
            raise ValueError("query outside the timeline")
        r = T
        i = min(bisect_right(self.iv_starts, T + EPS) - 1, len(self.tl) - 1)
        sk = self.streak_of[i]
        if sk is not None:
            s0, s1 = self.streaks[sk]
            if T < s1 - EPS and T - s0 < self.p.break_qualify_min * MINUTE - EPS:
                r = min(r, s0)
        for si, s in enumerate(self.sessions):
            q = self.qualified_at[si]
            if s.blocks[0].start <= T + EPS and T < s.end - EPS and (q is None or q > T + EPS):
                r = min(r, s.blocks[0].start)
        c = bisect_right(self.cuts, r + EPS) - 1
        fog, bu = self.before[c]
        while self.cuts[c] <= T + EPS:
            fog, bu = self._apply_impulses(fog, bu, c)
            if c == len(self.pieces):
                break
            end = min(self.cuts[c + 1], T)
            if end - self.cuts[c] > EPS:
                fog, bu = self._advance(fog, bu, end - self.cuts[c], self.classify(c, T))
            if self.cuts[c + 1] > T + EPS:
                break
            c += 1
        return fog, bu

    def load_at(self, T):
        return sum(self.state_at(T))

    def condition_at(self, T, p=None):
        return (p or self.p).condition(self.load_at(T))


# ---------------------------------------------------------------------- synthetic days

WAKE, SLEEP = 7.5, 23.5  # the phone rests overnight outside these hours unless a plan says otherwise
USAGE_WEIGHTS = ((7.5, 12.0, 0.7), (12.0, 14.0, 1.0), (14.0, 18.0, 0.8), (18.0, 23.5, 1.6))
MIN_VISIT_MIN = 10 / 60  # 10 seconds


@dataclass(frozen=True)
class FocusPlan:
    start: float  # hour of the day
    blocks: tuple = ((25, 0),)  # (work minutes, break minutes after)
    stop_after_min: float | None = None  # early end, minutes after the start


@dataclass(frozen=True)
class DayPlan:
    visits: int = 0
    minutes: float = 0.0
    other_min: float = 120.0  # untracked screen time
    fixed: tuple = ()  # (hour, minutes, kind); may cross midnight
    reserve: tuple = ()  # (hour, minutes) kept free of random activity; the phone rests there
    focus: tuple = ()  # FocusPlan items; their windows are reserved
    gaps: tuple = ()  # (start hour, end hour) relative to this day; may extend past 24


class _Busy:
    def __init__(self):
        self.by_day = {}

    def add(self, a, b):
        for d in range(int(a // 24), int((b - EPS) // 24) + 1):
            self.by_day.setdefault(d, []).append((a, b))

    def free(self, a, b, buffer):
        for d in range(int((a - buffer) // 24), int((b + buffer) // 24) + 1):
            for s, e in self.by_day.get(d, ()):
                if a < e + buffer and s < b + buffer:
                    return False
        return True


def _weighted_hour(rng):
    total = sum((b - a) * w for a, b, w in USAGE_WEIGHTS)
    r = rng.random() * total
    for a, b, w in USAGE_WEIGHTS:
        if r <= (b - a) * w:
            return a + r / w
        r -= (b - a) * w
    return SLEEP


def generate(days, seed):
    """One chronological timeline for consecutive days, plus focus sessions. Fails loudly if a plan
    cannot be realised exactly."""
    rng = random.Random(seed)
    horizon = 24.0 * len(days)
    busy, items, sessions = _Busy(), [], []
    for d, plan in enumerate(days):
        base = 24.0 * d
        for hour, minutes, kind in plan.fixed:
            items.append((base + hour, base + hour + minutes * MINUTE, kind))
        for a, b in plan.gaps:
            items.append((base + a, base + b, GAP))
        for hour, minutes in plan.reserve:
            busy.add(base + hour, base + hour + minutes * MINUTE)
        for f in plan.focus:
            t, blocks = base + f.start, []
            for work, rest in f.blocks:
                blocks.append(Block(t, t + work * MINUTE))
                t += (work + rest) * MINUTE
            planned_end = blocks[-1].planned_end
            end = planned_end if f.stop_after_min is None else base + f.start + f.stop_after_min * MINUTE
            if end > planned_end + EPS:
                raise ValueError("an early end cannot be after the planned end")
            sessions.append(Session(f"d{d}@{f.start}", tuple(blocks), end))
            busy.add(base + f.start, t)
    for a, b, _ in items:
        busy.add(a, b)

    for d, plan in enumerate(days):
        base = 24.0 * d
        if plan.visits:
            spare = plan.minutes - plan.visits * MIN_VISIT_MIN
            if spare < -EPS:
                raise ValueError("more visits than the minutes allow")
            weights = [rng.lognormvariate(0.0, 1.0) for _ in range(plan.visits)]
            total = sum(weights)
            for minutes in sorted((MIN_VISIT_MIN + spare * w / total for w in weights), reverse=True):
                for _ in range(5000):
                    a = base + _weighted_hour(rng)
                    b = a + minutes * MINUTE
                    if b <= base + SLEEP and busy.free(a, b, MINUTE):
                        busy.add(a, b)
                        items.append((a, b, USE))
                        break
                else:
                    raise RuntimeError(f"could not place a {minutes:.1f}-minute visit on day {d}")
        elif plan.minutes:
            raise ValueError("minutes without visits")
        remaining = plan.other_min
        while remaining > EPS:
            minutes = min(remaining, rng.uniform(2.0, 8.0))
            while True:  # untracked time may sit right next to a visit; shrink chunks when space is tight
                for _ in range(2000):
                    a = base + rng.uniform(WAKE, SLEEP - minutes * MINUTE)
                    b = a + minutes * MINUTE
                    if busy.free(a, b, 0.0):
                        break
                else:
                    if minutes <= 0.5:
                        raise RuntimeError(f"could not place untracked screen time on day {d}")
                    minutes /= 2
                    continue
                break
            busy.add(a, b)
            items.append((a, b, UNTRACKED))
            remaining -= minutes

    items.sort()
    tl, t, visit = [], 0.0, 0
    for a, b, kind in items:
        if a < t - EPS or b > horizon + EPS:
            raise ValueError(f"overlapping or out-of-range activity at {a:.4f}")
        if a - t > EPS:
            tl.append(Interval(t, a, REST))
        tl.append(Interval(a, b, kind, visit if kind == USE else None))
        visit += kind == USE
        t = b
    if horizon - t > EPS:
        tl.append(Interval(t, horizon, REST))
    validate_timeline(tl)
    for d, plan in enumerate(days):  # assert the generated inputs match the plan
        fixed_use = sum(m for _, m, k in plan.fixed if k == USE)
        fixed_count = sum(1 for _, _, k in plan.fixed if k == USE)
        lo, hi = 24.0 * d, 24.0 * (d + 1)
        starts = [iv for iv in tl if iv.kind == USE and lo <= iv.start < hi]
        got = sum(iv.end - iv.start for iv in starts) / MINUTE
        if len(starts) != plan.visits + fixed_count or abs(got - plan.minutes - fixed_use) > 1e-6:
            raise RuntimeError(f"day {d}: generated {len(starts)} visits / {got:.3f} min, "
                               f"planned {plan.visits + fixed_count} / {plan.minutes + fixed_use}")
    return tl, sessions


# ---------------------------------------------------------------------- regression checks

def _timeline(*parts):
    out, t, visit = [], 0.0, 0
    for minutes, kind in parts:
        e = t + minutes * MINUTE
        out.append(Interval(t, e, kind, visit if kind == USE else None))
        visit += kind == USE
        t = e
    return out


def run_checks():
    p = Params()
    k_rest = p.fog_rate(REST)
    failures = []

    def close(a, b):
        return abs(a - b) <= 1e-9 * max(1.0, abs(a), abs(b))

    def check(name, ok):
        print(f"{'PASS' if ok else 'FAIL'}  {name}")
        if not ok:
            failures.append(name)

    try:
        Engine(p, [Interval(0.0, 1.0, REST), Interval(0.5, 2.0, REST)])
        check("overlapping intervals are rejected", False)
    except ValueError:
        check("overlapping intervals are rejected", True)

    tl, _ = generate([DayPlan(visits=100, minutes=60)] * 3, seed=7)
    use = [iv for iv in tl if iv.kind == USE]
    check("generated visits and minutes match the plan exactly",
          len(use) == 300 and close(sum(iv.end - iv.start for iv in use) / MINUTE, 180.0)
          and all(iv.end - iv.start >= MIN_VISIT_MIN * MINUTE - EPS for iv in use))

    tl, _ = generate([DayPlan(other_min=0, fixed=((23.75, 60, USE),)), DayPlan(other_min=0)], seed=1)
    use = [iv for iv in tl if iv.kind == USE]
    check("a session across midnight exists once, with no overlapping rest",
          len(use) == 1 and close(use[0].start, 23.75) and close(use[0].end, 24.75))

    tl = _timeline((23 * 60 + 40, REST), (10, USE), (15, REST), (5, USE), (60, REST))
    e = Engine(p, tl)
    f0, f1 = e.state_at(23 + 50 / 60)[0], e.state_at(24 + 5 / 60)[0]
    check("a break spanning midnight qualifies and is credited in full",
          close(f1, f0 * math.exp(-k_rest * 0.25)))

    for minutes, credited in ((9, False), (10, True)):
        e = Engine(p, _timeline((60, REST), (10, USE), (minutes, REST), (5, USE), (60, REST)))
        f0, f1 = e.state_at(70 / 60)[0], e.state_at((70 + minutes) / 60)[0]
        expected = f0 * math.exp(-k_rest * minutes * MINUTE) if credited else f0
        check(f"a {minutes}-minute break is {'credited' if credited else 'not credited'}", close(f1, expected))

    e = Engine(p, _timeline((60, REST), (10, USE), (60, REST)))
    t0 = 70 / 60
    f_start, f9, f10 = (e.state_at(t0 + m * MINUTE)[0] for m in (0, 9, 10))
    check("break credit waits for 10 minutes, then includes the first 10",
          close(f9, f_start) and close(f10, f_start * math.exp(-k_rest * 10 * MINUTE)))
    series = [e.state_at(t0 + m * MINUTE)[0] for m in range(61)]
    check("credited recovery is never taken back", all(b <= a + 1e-12 for a, b in zip(series, series[1:])))

    e = Engine(p, _timeline((60, REST), (30, USE), (5, REST), (120, GAP), (30, REST)))
    a, b = e.state_at(95 / 60), e.state_at(215 / 60)
    check("a gap freezes fog and build-up", close(a[0], b[0]) and close(a[1], b[1]))
    e = Engine(p, _timeline((60, REST), (30, USE), (6, REST), (5, GAP), (6, REST), (5, USE)))
    check("a gap ends a break: 6 + 6 minutes around a gap earn nothing",
          close(e.state_at(90 / 60)[0], e.state_at(107 / 60)[0]))

    for seconds, opens in ((59, 0), (60, 1)):
        e = Engine(p, _timeline((60, REST), (seconds / 60, USE), (60, REST)))
        f = e.state_at(1 + seconds / 3600)[0]
        check(f"a {seconds}-second visit counts {opens} opening(s)",
              close(f, seconds / 60 + opens * p.opening_cost))

    s = Session("s", (Block(1.0, 1.0 + 25 * MINUTE),), 1.0 + 25 * MINUTE)
    e = Engine(p, _timeline((60, REST), (10, REST), (5, USE), (10, REST), (60, REST)), [s])
    check("25 work minutes with 5 tracked: 20 eligible, bonus scaled by 20/25",
          len(e.bonuses) == 1 and close(e.bonuses[0][1], 1 - p.bonus_fog_per_min * 20 * 0.8))

    for tracked, qualifies in ((3, False), (2, True)):
        tl = _timeline((60, USE), (4, REST), (tracked, USE), (8 - tracked, REST), (60, REST))
        s = Session("s", (Block(1.0, 1.0 + 25 * MINUTE),), 1.0 + 12 * MINUTE)
        e = Engine(p, tl, [s])
        classes = {e.classify(k, INF) for k, (_, si) in enumerate(e.pieces) if si is not None}
        ok = (e.qualified_at[0] is not None) == qualifies and (FOCUS in classes) == qualifies
        check(f"ended early with {12 - tracked} eligible minutes "
              f"{'earns focus credit' if qualifies else 'earns no focus credit'}, no bonus", ok and not e.bonuses)

    k_focus = p.fog_rate(FOCUS)
    s = Session("s", (Block(1.0, 1.0 + 25 * MINUTE),), 1.0 + 25 * MINUTE)
    e = Engine(p, _timeline((60, USE), (25, REST), (60, REST)), [s])
    f_start, f9, f10 = (e.state_at(1.0 + m * MINUTE)[0] for m in (0, 9, 10))
    check("focus credit waits for 10 eligible minutes, then includes the first 10",
          close(f9, f_start) and close(f10, f_start * math.exp(-k_focus * 10 * MINUTE)))
    s = Session("s", (Block(1.0, 1.0 + 25 * MINUTE),), 1.0 + 8 * MINUTE)
    e = Engine(p, _timeline((60, USE), (60, REST)), [s])
    check("a session ended below 10 eligible minutes falls back to break credit",
          close(e.state_at(1.0 + 20 * MINUTE)[0], e.state_at(1.0)[0] * math.exp(-k_rest * 20 * MINUTE)))

    tl = _timeline((600, REST), (6, REST), (6, GAP), (13, REST), (60, REST))
    s = Session("s", (Block(10.0, 10.0 + 25 * MINUTE),), 10.0 + 25 * MINUTE)
    e = Engine(p, tl, [s])
    count = sum(1 for imps in e.impulses for kind, _ in imps if kind == "bonus")
    check("a focus block split by a gap settles exactly one bonus, at its end",
          count == 1 and close(e.bonuses[0][0], 10.0 + 25 * MINUTE))

    tl, sessions = generate([DayPlan(visits=45, minutes=120, focus=(FocusPlan(20.0),))] * 2, seed=3)
    e = Engine(p, tl, sessions)
    check("a projection at the end equals the settled trajectory",
          all(close(x, y) for x, y in zip(e.state_at(e.cuts[-1]), e.final)))
    times = [24.0 + WAKE + m * MINUTE for m in range(0, 16 * 60, 3)]
    forward = [e.load_at(t) for t in times]
    backward = [e.load_at(t) for t in reversed(times)][::-1]
    check("projections do not depend on query order", forward == backward)
    ends = [iv.end for iv in tl if iv.kind == USE and 24.0 + WAKE <= iv.end <= 24.0 + SLEEP]
    peak = max(e.load_at(t) for t in ends)
    ok = True
    for step in (1, 5, 7, 18):
        grid = [24.0 + WAKE + i * step * MINUTE for i in range(int((SLEEP - WAKE) * 60 / step) + 1)]
        ok &= max(e.load_at(t) for t in grid) <= peak + 1e-9
    check("the exact daily peak bounds the peak at every sampling step", ok)

    rng = random.Random(11)
    ok = True
    for _ in range(300):
        parts = [(rng.uniform(0.5, 40.0), rng.choice((USE, UNTRACKED, REST, REST))) for _ in range(rng.randint(3, 12))]
        candidates = [i for i, (_, kind) in enumerate(parts) if kind != USE]
        if not candidates:
            continue
        i = rng.choice(candidates)
        more = list(parts)
        more[i] = (parts[i][0], USE)
        a, b = _timeline(*parts), _timeline(*more)
        ok &= Engine(p, b).load_at(b[-1].end) >= Engine(p, a).load_at(a[-1].end) - 1e-9
    check("more tracked use never produces a lower load (300 random timelines)", ok)

    # An initial snapshot (a settled state at the start of the timeline) decays like live state.
    k_bu = LN2 / p.buildup_half_life_h
    e = Engine(p, _timeline((120, REST)), initial=(100.0, 40.0))
    f, b = e.state_at(2.0)
    check("an initial snapshot decays like live state",
          close(f, 100.0 * math.exp(-k_rest * 2.0)) and close(b, 40.0 * math.exp(-k_bu * 2.0)))
    e = Engine(p, _timeline((60, USE)), initial=(10.0, 5.0))
    check("tracked use adds to an initial snapshot", close(e.state_at(1.0)[0], 10.0 + 60.0 + p.opening_cost))

    # A visit that spans two intervals (a quick lock and unlock) opens once its cumulative time reaches 60 s.
    def two_part_visit(first_s, second_s, same_visit):
        a, b2 = first_s / 3600.0, second_s / 3600.0
        t0 = 1.0
        tl = [Interval(0.0, t0, REST),
              Interval(t0, t0 + a, USE, 0),
              Interval(t0 + a, t0 + a + 5 / 3600.0, UNTRACKED),
              Interval(t0 + a + 5 / 3600.0, t0 + a + 5 / 3600.0 + b2, USE, 0 if same_visit else 1),
              Interval(t0 + a + 5 / 3600.0 + b2, t0 + 1.0, REST)]
        e2 = Engine(p, tl)
        return e2.state_at(t0 + a + 5 / 3600.0 + b2)[0]

    check("a visit split by a short interruption opens when its cumulative time reaches 60 s",
          close(two_part_visit(40, 30, True), 70 / 60.0 + p.opening_cost))
    check("two separate visits of 40 s and 30 s open nothing", close(two_part_visit(40, 30, False), 70 / 60.0))
    check("a split visit that stays under 60 s opens nothing", close(two_part_visit(30, 20, True), 50 / 60.0))
    try:
        Engine(p, [Interval(0.0, 1.0, USE, 0), Interval(1.0, 2.0, USE, 1), Interval(2.0, 3.0, USE, 0)])
        check("interleaved visit ids are rejected", False)
    except ValueError:
        check("interleaved visit ids are rejected", True)

    s = Session("s", (Block(1.0, 1.0 + 25 * MINUTE),), 1.0 + 25 * MINUTE)
    tl = _timeline((60, REST), (10, REST), (5, USE), (10, REST), (60, REST))
    block = Engine(p, tl, [s]).results[0]["blocks"][0]
    check("session results report eligible, tracked, and unobserved time per block",
          close(block["eligible"], 20 * MINUTE) and close(block["use"], 5 * MINUTE) and block["gap"] == 0.0)
    tl = _timeline((60, REST), (10, REST), (5, GAP), (10, REST), (60, REST))
    block = Engine(p, tl, [s]).results[0]["blocks"][0]
    check("unobserved minutes inside a block are reported as a gap, not eligible",
          close(block["eligible"], 20 * MINUTE) and close(block["gap"], 5 * MINUTE))

    print(f"\n{len(failures)} failed" if failures else "\nAll checks passed")
    return not failures


# ---------------------------------------------------------------------- documentation tables

SEEDS = tuple(range(1, 11))
CURVES = (100.0, 150.0, 200.0)
BASELINE = Params()
PROFILES = (
    ("Light", 45, 20),
    ("Typical", 120, 45),
    ("Heavy", 240, 80),
    ("Very heavy", 360, 110),
    ("Fragmented", 60, 100),
    ("Long sittings", 60, 6),
)
D = 14  # scenario day: after two weeks of the same habit


def band(c):
    return ("Thriving" if c >= 80 else "Calm" if c >= 60 else "Tired" if c >= 40
            else "Frazzled" if c >= 20 else "Exhausted")


def mean(xs):
    return sum(xs) / len(xs)


def cond(load, halving=BASELINE.halving_load):
    return 100.0 * 0.5 ** (load / halving)


def habit(minutes, visits, **extra):
    return DayPlan(visits=visits, minutes=minutes, **extra)


def describe(minutes, visits):
    hours = f"{minutes // 60:.0f} h" if minutes % 60 == 0 else f"{minutes:.0f} min"
    return f"{hours}, {visits} visits"


def steady_state_tables():
    rows = []
    for name, minutes, visits in PROFILES:
        wake, eve, low, first, opens = [], [], [], [], []
        for seed in SEEDS:
            tl, _ = generate([habit(minutes, visits)] * 21, seed)
            e = Engine(BASELINE, tl)
            first.append(e.load_at(22.0))
            for d in range(14, 21):
                b = 24.0 * d
                wake.append(e.load_at(b + WAKE))
                eve.append(e.load_at(b + 22.0))
                ends = [iv.end for iv in tl if iv.kind == USE and b + WAKE <= iv.end <= b + SLEEP]
                low.append(max([e.load_at(t) for t in ends] + [wake[-1]]))
            opens.append(sum(iv.end - iv.start >= MINUTE - EPS for iv in tl if iv.kind == USE) / 21)
        rows.append((name, minutes, visits, wake, eve, low, first, mean(opens)))

    print("### Steady state at the baseline (halving load 150)\n")
    print("Days 15-21 of the same habit, 10 seeds. Ranges are the lowest and highest single day.\n")
    print("| Daily habit | Openings/day | Wake-up | 22:00 | Lowest point |")
    print("|---|---|---|---|---|")
    for name, minutes, visits, wake, eve, low, _, opens in rows:
        w, v, l = ([cond(x) for x in xs] for xs in (wake, eve, low))
        print(f"| {name}: {describe(minutes, visits)} | {opens:.0f} | {mean(w):.0f} {band(mean(w))} "
              f"({min(w):.0f}-{max(w):.0f}) | {mean(v):.0f} {band(mean(v))} ({min(v):.0f}-{max(v):.0f}) "
              f"| {mean(l):.0f} {band(mean(l))} |")

    print("\n### Candidate curves compared\n")
    print("| Daily habit | First day, 22:00 (100 / 150 / 200) | Wake-up (100 / 150 / 200) | 22:00 (100 / 150 / 200) |")
    print("|---|---|---|---|")
    for name, minutes, visits, wake, eve, _, first, _ in rows:
        cells = []
        for xs in (first, wake, eve):
            cells.append(" / ".join(f"{mean([cond(x, h) for x in xs]):.0f}" for h in CURVES))
        print(f"| {name} | " + " | ".join(cells) + " |")


def hour_by_hour_table():
    hours = (7.5, 10.0, 13.0, 16.0, 19.0, 21.0, 23.0)
    print("\n### One day, hour by hour (baseline, day 15, mean of 10 seeds)\n")
    print("| Habit | " + " | ".join(f"{int(h):02d}:{int(h % 1 * 60):02d}" for h in hours) + " |")
    print("|---|" + "---|" * len(hours))
    for name, minutes, visits in PROFILES[1:3]:
        values = [[] for _ in hours]
        for seed in SEEDS:
            tl, _ = generate([habit(minutes, visits)] * (D + 1), seed)
            e = Engine(BASELINE, tl)
            for i, h in enumerate(hours):
                values[i].append(cond(e.load_at(24.0 * D + h)))
        print(f"| {name} | " + " | ".join(f"{mean(v):.0f}" for v in values) + " |")


def focus_table():
    """Identical history up to 20:00; only the reserved window differs between cases."""
    cases = (
        ("25 min scrolling", dict(fixed=((20.0, 25, USE),)), 25),
        ("25 min in untracked apps", dict(), 25, UNTRACKED),
        ("25 min with the phone resting", dict(), 25),
        ("25 min focus block, clean", dict(focus=(FocusPlan(20.0),)), 25),
        ("25 min focus block with 5 tracked minutes", dict(focus=(FocusPlan(20.0),), fixed=((20 + 10 / 60, 5, USE),)), 25),
        ("Ended at 12 min with 3 tracked minutes (9 eligible)",
         dict(focus=(FocusPlan(20.0, stop_after_min=12),), fixed=((20 + 4 / 60, 3, USE),)), 25),
        ("Ended at 12 min with 2 tracked minutes (10 eligible)",
         dict(focus=(FocusPlan(20.0, stop_after_min=12),), fixed=((20 + 4 / 60, 2, USE),)), 25),
        ("55 min with the phone resting", dict(), 55),
        ("Two 25/5 focus blocks", dict(focus=(FocusPlan(20.0, blocks=((25, 5), (25, 0))),)), 55),
    )
    name, minutes, visits = PROFILES[1]
    print("\n### Focus and breaks from the same 20:00 starting point (typical habit, baseline)\n")
    print("| Case | Change by the end |")
    print("|---|---|")
    starts = []
    for case in cases:
        label, extra, length = case[0], dict(case[1]), case[2]
        if len(case) == 4:
            extra["fixed"] = ((20.0, length, case[3]),)
        changes = []
        for seed in SEEDS:
            day = habit(minutes, visits, reserve=((20.0, 55),), **extra)
            tl, sessions = generate([habit(minutes, visits)] * D + [day, habit(minutes, visits)], seed)
            e = Engine(BASELINE, tl, sessions)
            t0 = 24.0 * D + 20.0
            before = cond(e.load_at(t0))
            starts.append(before)
            changes.append(cond(e.load_at(t0 + length * MINUTE)) - before)
        print(f"| {label} | {mean(changes):+.1f} |")
    print(f"\nStarting condition at 20:00: {mean(starts):.0f} on average.")


def cutting_back_table():
    name_h, min_h, vis_h = PROFILES[2]
    name_l, min_l, vis_l = PROFILES[0]
    print("\n### Cutting back: 4 h/day for two weeks, then 45 min/day (baseline, mean of 10 seeds)\n")
    print("Day 1 is the first lighter day; its wake-up still reflects the last heavy night.\n")
    labels = ["Before", "Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Day 6", "Day 7", "Day 10"]
    days = [D - 1, D, D + 1, D + 2, D + 3, D + 4, D + 5, D + 6, D + 9]
    print("| | " + " | ".join(labels) + " |")
    print("|---|" + "---|" * len(labels))
    reserve = ((10.0, 25), (16.0, 25))
    for label, focus in (("45 min/day", ()), ("45 min/day + two 25 min focus blocks", (FocusPlan(10.0), FocusPlan(16.0)))):
        wake = [[] for _ in days]
        eve = [[] for _ in days]
        for seed in SEEDS:
            plan = [habit(min_h, vis_h)] * D + [habit(min_l, vis_l, reserve=reserve, focus=focus)] * 10
            tl, sessions = generate(plan, seed)
            e = Engine(BASELINE, tl, sessions)
            for i, d in enumerate(days):
                wake[i].append(cond(e.load_at(24.0 * d + WAKE)))
                eve[i].append(cond(e.load_at(24.0 * d + 22.0)))
        print(f"| Wake-up, {label} | " + " | ".join(f"{mean(v):.0f}" for v in wake) + " |")
        print(f"| 22:00, {label} | " + " | ".join(f"{mean(v):.0f}" for v in eve) + " |")


def situations_table():
    typical, light, very_heavy = PROFILES[1], PROFILES[0], PROFILES[3]
    print("\n### Other situations (baseline, mean of 10 seeds)\n")
    print("| Situation | Result |")
    print("|---|---|")

    for minutes in (30, 60):
        tl, _ = generate([DayPlan(other_min=0, fixed=((15.0, minutes, USE),))], 1)
        e = Engine(BASELINE, tl)
        end = 15.0 + minutes / 60
        print(f"| Fresh companion, one {minutes}-minute sitting at 15:00 | {cond(e.load_at(end)):.0f} right after, "
              f"{cond(e.load_at(end + 2)):.0f} two hours later with the phone down |")

    def typical_days(day_extra, extra_days=1):
        _, m, v = typical
        return [habit(m, v)] * D + [habit(m, v, **day_extra)] + [habit(m, v)] * extra_days

    results = {}
    for key, fixed in (("none", ()), ("15:00", ((15.0, 60, USE),)), ("23:45", ((23.75, 60, USE),))):
        wake, night = [], []
        for seed in SEEDS:
            tl, _ = generate(typical_days(dict(reserve=((15.0, 60),), fixed=fixed)), seed)
            e = Engine(BASELINE, tl)
            wake.append(cond(e.load_at(24.0 * (D + 1) + WAKE)))
            night.append(cond(e.load_at(24.0 * D + 24.75)))
        results[key] = (mean(wake), mean(night))
    base = results["none"][0]
    print(f"| Typical habit, no extra use | next wake-up {base:.0f} |")
    print(f"| Typical habit, extra hour at 15:00 | next wake-up {results['15:00'][0]:.0f} ({results['15:00'][0] - base:+.0f}) |")
    print(f"| Typical habit, extra hour at 23:45 | {results['23:45'][1]:.0f} at 00:45; next wake-up "
          f"{results['23:45'][0]:.0f} ({results['23:45'][0] - base:+.0f}) |")

    _, m, v = light
    usual, after, night = [], [[] for _ in range(4)], []
    for seed in SEEDS:
        plan = [habit(m, v)] * D + [habit(m, v, reserve=((19.0, 240),), fixed=((19.0, 240, USE),))] + [habit(m, v)] * 4
        tl, _ = generate(plan, seed)
        e = Engine(BASELINE, tl)
        usual.append(cond(e.load_at(24.0 * D + WAKE)))
        night.append(cond(e.load_at(24.0 * D + 23.0)))
        for i in range(4):
            after[i].append(cond(e.load_at(24.0 * (D + 1 + i) + WAKE)))
    print(f"| Light habit, one 4-hour binge from 19:00 | {mean(night):.0f} at 23:00; following wake-ups "
          + ", ".join(f"{mean(a):.0f}" for a in after) + f" (usual {mean(usual):.0f}) |")

    _, m, v = very_heavy
    before, after_clean, after_heavy = [], [], []
    clean = DayPlan(visits=5, minutes=15, focus=(FocusPlan(10.0), FocusPlan(15.0)))
    for seed in SEEDS:
        tl, s = generate([habit(m, v)] * D + [clean, DayPlan()], seed)
        e = Engine(BASELINE, tl, s)
        before.append(cond(e.load_at(24.0 * D + WAKE)))
        after_clean.append(cond(e.load_at(24.0 * (D + 1) + WAKE)))
        tl, _ = generate([habit(m, v)] * (D + 1) + [DayPlan()], seed)
        after_heavy.append(cond(Engine(BASELINE, tl).load_at(24.0 * (D + 1) + WAKE)))
    print(f"| Very heavy habit, then one clean day (15 min, two focus blocks) | wake-up {mean(before):.0f}, "
          f"next wake-up {mean(after_clean):.0f} (another heavy day: {mean(after_heavy):.0f}) |")

    _, m, v = typical
    rows = []
    for minutes in (9, 10):
        changes = []
        for seed in SEEDS:
            fixed = ((20.0, 10, USE), (20.0 + (10 + minutes) / 60, 5, USE))
            tl, _ = generate(typical_days(dict(reserve=((20.0, 30),), fixed=fixed)), seed)
            e = Engine(BASELINE, tl)
            t0 = 24.0 * D + 20.0 + 10 / 60
            changes.append(cond(e.load_at(t0 + minutes * MINUTE)) - cond(e.load_at(t0)))
        rows.append(f"{minutes} min: {mean(changes):+.1f}")
    print(f"| Phone down after scrolling, then back to scrolling | {rows[0]}; {rows[1]} |")

    before, after = [], []
    for seed in SEEDS:  # usage is split around the gap: 13 visits / 34 min before it, 32 / 86 after
        plan = [habit(m, v)] * D + [habit(34, 13, gaps=((12.0, 36.0),)), habit(86, 32), habit(m, v)]
        tl, _ = generate(plan, seed)
        e = Engine(BASELINE, tl)
        before.append(cond(e.load_at(24.0 * D + 12.0)))
        after.append(cond(e.load_at(24.0 * (D + 1) + 12.0)))
    print(f"| Usage access off from 12:00 to 12:00 the next day | {mean(before):.0f} before, {mean(after):.0f} after |")


def _camel(name):
    head, *rest = name.split("_")
    return head + "".join(w.capitalize() for w in rest)


MS_PER_HOUR = 3_600_000


def _ms(hours):
    return round(hours * MS_PER_HOUR)


def _quantize(tl, sessions):
    """Round every boundary to a whole millisecond, then rebuild from those ms values, so the TypeScript
    engine receives exactly the same inputs (hours = ms / 3_600_000 in both languages)."""
    h = lambda ms: ms / MS_PER_HOUR
    q_tl = [Interval(h(_ms(iv.start)), h(_ms(iv.end)), iv.kind, iv.visit) for iv in tl]
    q_tl = [iv for iv in q_tl if iv.end - iv.start > EPS]
    q_sessions = [Session(se.id, tuple(Block(h(_ms(b.start)), h(_ms(b.planned_end))) for b in se.blocks),
                          h(_ms(se.end))) for se in sessions]
    return q_tl, q_sessions


def _scenario(name, tl, sessions=(), params=None, initial=(0.0, 0.0)):
    p = Params(**(params or {}))
    tl, sessions = _quantize(tl, list(sessions))
    e = Engine(p, tl, sessions, initial)
    times = {_ms(iv.start) for iv in tl} | {_ms(tl[-1].end)}
    times |= {(_ms(iv.start) + _ms(iv.end)) // 2 for iv in tl}
    for se in sessions:
        times |= {_ms(b.start) for b in se.blocks} | {_ms(b.planned_end) for b in se.blocks} | {_ms(se.end)}
    first, last = _ms(tl[0].start), _ms(tl[-1].end)
    times |= set(range(first, last + 1, 17 * 60_000))
    queries = sorted(t for t in times if first <= t <= last)
    if len(queries) > 420:  # keep the fixture small: a thinned sample that still includes the ends
        keep = {first, last} | set(queries[:: max(1, len(queries) // 400)])
        queries = sorted(keep)
    states = [list(e.state_at(t / MS_PER_HOUR)) for t in queries]
    results = []
    for res in e.results:  # the engine sorts sessions by start; its results carry their own ids
        results.append({
            "id": res["id"],
            "qualifiedAtMs": None if res["qualified_at"] is None else res["qualified_at"] * MS_PER_HOUR,
            "blocks": [{"eligibleMs": b["eligible"] * MS_PER_HOUR, "useMs": b["use"] * MS_PER_HOUR,
                        "gapMs": b["gap"] * MS_PER_HOUR, "completed": b["completed"],
                        "bonus": None if b["bonus"] is None else list(b["bonus"])} for b in res["blocks"]],
        })
    return {
        "name": name,
        "params": {_camel(k): v for k, v in (params or {}).items()},
        "initial": list(initial),
        "intervals": [[_ms(iv.start), _ms(iv.end), iv.kind, iv.visit] for iv in tl],
        "sessions": [{"id": se.id, "blocks": [[_ms(b.start), _ms(b.planned_end)] for b in se.blocks], "endMs": _ms(se.end)}
                     for se in sessions],
        "queries": queries,
        "expected": {"states": states, "final": list(e.final), "sessions": results},
    }


def export_fixtures(path):
    import json
    import os

    scenarios = []
    seq = lambda *parts: list(_timeline(*parts))
    scenarios.append(_scenario("rest-and-use", seq((60, REST), (30, USE), (25, REST), (2, USE), (90, REST), (45, UNTRACKED),
                                                   (3, USE), (15, UNTRACKED), (60, REST))))
    scenarios.append(_scenario("short-breaks-earn-nothing", seq((30, USE), (9, REST), (4, USE), (9, UNTRACKED), (4, USE), (10, REST),
                                                              (20, UNTRACKED), (5, USE), (60, REST))))
    scenarios.append(_scenario("gap-freezes-and-ends-breaks", seq((60, REST), (30, USE), (6, REST), (6, GAP), (6, REST), (5, USE),
                                                                (120, GAP), (40, REST), (10, USE), (30, REST))))
    scenarios.append(_scenario("openings-at-the-threshold", seq((20, REST), (59 / 60, USE), (20, REST), (1.0, USE), (20, REST),
                                                              (61 / 60, USE), (60, REST))))
    two = [Interval(0.0, 1.0, REST), Interval(1.0, 1.0 + 40 / 3600, USE, 0),
           Interval(1.0 + 40 / 3600, 1.0 + 45 / 3600, UNTRACKED), Interval(1.0 + 45 / 3600, 1.0 + 75 / 3600, USE, 0),
           Interval(1.0 + 75 / 3600, 2.0, REST), Interval(2.0, 2.0 + 90 / 3600, USE, 1),
           Interval(2.0 + 90 / 3600, 2.0 + 95 / 3600, UNTRACKED), Interval(2.0 + 95 / 3600, 2.0 + 125 / 3600, USE, 1),
           Interval(2.0 + 125 / 3600, 4.0, REST)]
    scenarios.append(_scenario("visits-spanning-intervals", two))

    def focus(start_h, blocks, stop=None):
        t, out = start_h, []
        for work, rest in blocks:
            out.append(Block(t, t + work * MINUTE))
            t += (work + rest) * MINUTE
        return Session("f", tuple(out), out[-1].planned_end if stop is None else start_h + stop * MINUTE)

    base = (60, REST)
    scenarios.append(_scenario("focus-clean-block", seq(base, (60, UNTRACKED), (60, REST)), [focus(1.0, [(25, 0)])]))
    scenarios.append(_scenario("focus-with-tracked-minutes", seq(base, (10, UNTRACKED), (5, USE), (10, UNTRACKED), (60, REST)),
                               [focus(1.0, [(25, 0)])]))
    scenarios.append(_scenario("focus-ended-early-9-eligible", seq(base, (4, UNTRACKED), (3, USE), (5, UNTRACKED), (60, REST)),
                               [focus(1.0, [(25, 0)], stop=12)]))
    scenarios.append(_scenario("focus-ended-early-10-eligible", seq(base, (4, UNTRACKED), (2, USE), (6, UNTRACKED), (60, REST)),
                               [focus(1.0, [(25, 0)], stop=12)]))
    scenarios.append(_scenario("focus-two-blocks-with-gap", seq(base, (20, UNTRACKED), (6, GAP), (14, UNTRACKED), (5, REST),
                                                              (25, UNTRACKED), (60, REST)),
                               [focus(1.0, [(25, 5), (25, 0)])]))
    scenarios.append(_scenario("initial-state-and-custom-params", seq((30, USE), (50, REST), (40, UNTRACKED), (20, USE), (90, REST)),
                               params={"opening_cost": 1.0, "break_qualify_min": 5.0, "focus_qualify_min": 8.0,
                                       "buildup_share": 0.2, "rest_half_life_h": 1.0},
                               initial=(120.0, 60.0)))

    typical, heavy = habit(120, 45), habit(240, 80)
    for seed in (1, 2, 3):
        day = DayPlan(visits=45, minutes=120, focus=(FocusPlan(20.0), FocusPlan(10.0, blocks=((25, 5), (25, 0)), stop_after_min=40)))
        tl, sessions = generate([typical, day, heavy], seed)
        scenarios.append(_scenario(f"generated-three-days-seed-{seed}", tl, sessions,
                                   initial=(0.0, 0.0) if seed == 1 else (40.0, 25.0)))
    late = DayPlan(visits=30, minutes=90, fixed=((23.75, 60, USE),), gaps=((12.0, 15.0),))
    tl, sessions = generate([typical, late, DayPlan(visits=10, minutes=30)], 4)
    scenarios.append(_scenario("generated-midnight-session-and-gap", tl, sessions))

    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"version": 1, "unit": "ms", "scenarios": scenarios}, fh, separators=(",", ":"))
    print(f"Wrote {len(scenarios)} scenarios to {path} ({os.path.getsize(path) // 1024} KB)")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="run the regression checks only")
    parser.add_argument("--export-fixtures", metavar="PATH", help="run the checks, then write the TypeScript parity fixtures")
    args = parser.parse_args()
    if not run_checks():
        sys.exit(1)
    if args.export_fixtures:
        export_fixtures(args.export_fixtures)
        return
    if args.check:
        return
    print()
    steady_state_tables()
    hour_by_hour_table()
    focus_table()
    cutting_back_table()
    situations_table()


if __name__ == "__main__":
    main()
