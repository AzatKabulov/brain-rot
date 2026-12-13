# Brain condition model

Version 2, 11 October 2026. This is the single source for the brain's game rules and numbers. Rules marked *decided* are your choices from [DECISIONS.md](DECISIONS.md); everything else is an engineering proposal tuned by simulation. All values are game-design choices, not measurements of brain health.

The executable reference is [design/condition_sim.py](../design/condition_sim.py). `python design/condition_sim.py` runs 30 regression checks, then prints every table in §8. The TypeScript engine (`src/domain/condition/engine.ts`) matches it within 1e-9 on exported fixtures.

## 1. Design goals

1. **Readable cause and effect.** You can predict roughly what 30 minutes of scrolling, a 10-minute break, or a focus block will do.
2. **Reacts within minutes.** The brain changes during scrolling and visibly recovers once a break or focus session counts.
3. **Habits matter more than single days.** One bad evening fades within days; weeks of heavy use show even in the morning.
4. **Always recoverable, never stuck.** No floor where recovery stops showing. The worst brain improves on the first good day.
5. **Stable.** The same habit produces the same daily rhythm. No slow slide to zero, no permanent 100.
6. **Honest.** Only observed behavior moves the brain. Unknown time freezes it.
7. **No targets.** No quotas, allowances, daily caps on condition, or midnight resets.

## 2. In plain language

What the app tells you:

> Scrolling fogs up your brain. Once you've been away from your tracked apps for 10 minutes, the fog starts clearing: slowly while you use other apps, faster with the phone down, fastest in a focus session. Heavy days also leave build-up that fades over a couple of days. Overnight, the fog clears if your phone rests; build-up lingers.

The app also always says: *"Your brain reflects your tracked phone habits. It isn't a measure of brain health."*

## 3. What is measured

Every moment of observed time is in exactly one state. Focus sessions are an overlay on top of these states.

| State | Meaning | Android source |
|---|---|---|
| Tracked use | A selected app is in the foreground with the screen on | `ACTIVITY_RESUMED` / `ACTIVITY_PAUSED` per package, screen events |
| Untracked use | Screen on, no selected app in the foreground | Derived |
| Phone rest | Screen off | `SCREEN_NON_INTERACTIVE` / `SCREEN_INTERACTIVE` |
| Gap | No usage coverage: access missing, history unavailable, or an unverified shutdown | Coverage records |

Derived terms:

- **Visit:** continuous foreground time in one selected app. Moving between screens inside the app is the same visit. The visit ends when the app leaves the foreground for more than a short tolerance, proposed at 10 seconds and to be validated in Phase 1. Switching to another selected app starts a new visit.
- **Opening** *(decided)*: a visit that lasts at least 60 seconds. Shorter visits still count their minutes. Stats show all visits and openings separately, so quick checks stay visible even though only openings affect the brain.
- **Break** *(decided)*: continuous observed time away from tracked apps. Untracked use and phone rest both count, and switching between them doesn't end a break. Midnight doesn't end a break. Tracked use or a gap ends it.
- **Eligible focus minutes** *(decided)*: work-block minutes observed as untracked use or phone rest. Tracked minutes and gap minutes are not eligible. For example, a 25-minute block with 5 tracked minutes has 20 eligible minutes.

A shutdown-to-startup interval counts as a gap until Phase 1 shows Android records it reliably. Android documents the shutdown timestamp as the last time usage data was saved, not the moment of power-off.

## 4. Mechanics

### 4.1 Two loads

- **Fog** is short-term. It rises while you scroll and clears within hours.
- **Build-up** is long-term. A share of every addition to fog also goes to build-up, which fades over days.

Both are measured in minute-equivalents (ME). One ME is one minute of tracked use.

### 4.2 What adds load

| Event | Fog | Build-up |
|---|---|---|
| Each minute of tracked use | +1 ME | +0.12 ME |
| Each opening, added when the visit passes 60 seconds | +0.5 ME | +0.06 ME |

The cost is the same at every hour of the day. A late-night multiplier was dropped; it may return later as a separate experiment. Late scrolling already costs more the next morning without one, because less rest remains before waking (§8.5).

Every opening rides on at least one minute of use, so openings can never weigh more than half of the time they come with. This keeps your rule that openings matter less than time.

### 4.3 What clears load

Fog clears only during **credited** time, at a speed set by what the phone is doing:

| Time | Credited when | Fog half-life |
|---|---|---|
| Tracked use | Never | — |
| Untracked use | It is part of a qualified break | 4 h |
| Phone rest | It is part of a qualified break | 90 min |
| Eligible focus minutes | The session has qualified | 45 min |
| Gap | Never; both loads freeze | — |

- **Qualified break** *(decided)*: a break that reaches 10 continuous minutes. Once it qualifies, the whole break is credited, including the first 10 minutes. A break that ends sooner earns nothing.
- **One rate per moment:** focus credit takes priority over break credit for the same minute.
- **Build-up** has a 48-hour half-life during all observed time, including scrolling. It freezes during gaps.

### 4.4 Focus sessions

- **Timer** *(decided)*: keeps running through distractions. Tracked minutes inside a block count as ordinary tracked use: fog rises, a reminder is sent, and there is no extra penalty.
- **Qualification** *(decided)*: a session qualifies when it has 10 eligible minutes (inclusive). From then on, all its eligible minutes, including the first 10, clear fog at the focus rate.
- **Ended early** *(decided)*: a session that ends before qualifying earns no focus credit. Its minutes fall back to break credit if they belong to a qualified break, so ending early never erases observed rest.
- **Completion bonus:** applies when a work block reaches its planned end and the session has qualified by then.
  - It clears 0.6% of fog and 0.1% of build-up per eligible minute, multiplied by the block's eligible share (eligible ÷ planned minutes), counting up to 60 minutes.
  - A clean 25-minute block clears 15% of fog. With 5 tracked minutes it clears 9.6%; with 12 tracked minutes, about 4%.
  - There is no cutoff: each distracted minute shrinks the bonus.
  - The bonus is settled once at the block's end, keyed by session and block. Splitting, replaying, or syncing never creates a second one.
- **Breaks between blocks** are ordinary time: usually phone rest, credited under the break rule.
- **Sessions on the iPhone** are timer-based, because iPhone app use cannot be observed. Eligibility still excludes tracked minutes observed on Android. Condition credit applies only where Android coverage exists for that time.

### 4.5 From load to condition

```
condition = 100 × 0.5 ^ ((fog + build-up) / H)
```

H is the **halving load**: every H ME of uncleared load halves the condition. The working baseline is **H = 150**, with candidates 100 and 200. The final value is chosen at the Phase 2 calibration with a real week of your data (§9).

| State | Condition | Total load at H = 150 |
|---|---|---|
| Thriving | 80–100 | 0–48 ME |
| Calm | 60–79 | 48–111 ME |
| Tired | 40–59 | 111–198 ME |
| Frazzled | 20–39 | 198–348 ME |
| Exhausted | 0–19 | over 348 ME |

- Condition approaches 0 but never reaches it, and recovery always moves it.
- Load cannot go below zero, so surplus recovery at 100 is not banked.
- The artwork blends continuously. State labels use a 2-point hysteresis in the display layer so they don't flicker at boundaries. Hysteresis is not part of the engine.

### 4.6 Live values and settled values

The brain shows what is known *now*:

- A pending break (under 10 minutes) and a pending focus session (under 10 eligible minutes) show no recovery yet.
- When either qualifies, its earlier minutes are credited at once. The app turns this into a moment: "Break counted", "Focus counting".
- Given the same data, credit is never taken back.
- New data about the past, such as a delayed Android sync, can change the result. The brain then animates to the corrected value with a short "updated with new activity" note.

### 4.7 Missing data and other devices

- **Gaps:** both loads freeze; nothing is added or cleared. Breaks do not bridge gaps.
- **Permission loss** *(decided)*: usage-driven updates pause, while timers, history, and cosmetics remain. The brain shows a paused visual with "Not tracking since 14:05".
- **iPhone** *(decided)*: shows the shared brain computed from synced Android observations plus focus sessions from both phones.
  - Every value is "as of" Android's last coverage time and carries a source and freshness label, such as "Android · updated 12 min ago".
  - With no Android data for over 2 hours, the brain shows a stale state.
  - During a focus session on the iPhone, recovery is shown as *projected* until Android data covers that time. Only time after Android's last observation, inside an iPhone session, is projected, as rest; the time between sessions stays frozen like a gap. The projection stops after 24 hours, because unobserved time never changes the brain.
  - When Android reports the time, real observations replace the projection: Android minutes in tracked apps during an iPhone session are not eligible.
  - Sessions from both phones feed the same brain on both phones. If two overlap (both worked offline), the earlier session keeps the shared minutes and the later one counts only from the moment the earlier one ended.
  - The iPhone is never paused just because it is an iPhone, and it never claims iPhone inactivity.

### 4.8 Coins (separate from condition)

- **Earning:** 1 coin per eligible focus minute in a qualified session. Each completed block adds 1 coin per 5 eligible minutes, up to 5.
- **Daily cap:** 150 coins per local day, by session start. This is an internal balancing limit, not a usage target.
- **Unobserved time:** unobserved (gap) minutes inside a block count toward coins, and the result is labeled "counted on the timer". Condition never credits unobserved time.
- **Rounding:** time is rounded to the millisecond, then floored to whole minutes, so a float error never loses a minute.
- **Flexible routine:** stopping a flexible block counts as completing it.
- **Settling:** grants settle once, keyed by session, block, and kind. On the iPhone they settle when Android coverage reaches the session end, or after 24 hours as timer-based. An iPhone with no Android phone linked settles immediately as timer-based.
- **Across phones:** the daily cap counts every grant a phone knows about, so two phones settling offline at the same moment can exceed it slightly. A purchase made on both phones offline is kept once (the first to reach the server), and both balances agree.
- **Independence:** coins never depend on condition, and nothing purchasable changes condition.

### 4.9 Parameters

| Parameter | Value | Status |
|---|---|---|
| Halving load H | 150 ME (candidates 100, 200) | Working baseline; final at Phase 2 calibration |
| Tracked use | +1 ME fog per minute | Proposed |
| Opening | +0.5 ME fog when a visit passes 60 s | Threshold decided; cost proposed |
| Build-up share | 12% of every addition | Proposed |
| Build-up half-life | 48 h of observed time | Proposed |
| Fog half-life: untracked / rest / focus | 4 h / 90 min / 45 min | Proposed (unchanged from v1) |
| Break qualification | 10 continuous minutes away from tracked apps | Decided |
| Focus qualification | 10 eligible minutes, inclusive | Decided |
| Completion bonus | 0.6% fog + 0.1% build-up per eligible minute × eligible share, up to 60 min | Proposed |
| Time-of-day multiplier | None (1×) | Decided for now |
| Coins | 1 per eligible minute; up to 5 per completed block; 150 per day | Proposed |

## 5. Why this structure

The model is an impulse-response model with a fast and a slow component. It has the same shape as the fitness–fatigue model used for athletic training load. Two speeds allow quick in-day recovery and real carryover at the same time.

| Alternative | Why it was not chosen |
|---|---|
| Points per minute with daily caps and night budgets (scoring proposal v0.2) | Combined with carryover, heavy users slide to 0 and stay there. Caps create cliffs, and local-day budgets need their own midnight, time-zone, and budget-keying rules |
| Score from the last 24 hours only | No real carryover; the brain jumps when old usage leaves the window |
| A single load | One clearing speed can't give both quick daytime recovery and multi-day carryover |
| Heavier weight for short-video apps | App names don't reveal content; YouTube can be Shorts or a lecture |
| Extra penalty for long sessions | No evidence for a specific threshold, and harder to explain |
| 10-second "checks" instead of 60-second openings (v1) | You chose 60 seconds. Quick checks remain visible in stats |

The engine runs on absolute time and has no concept of a day. Time zones only affect local-day displays and the coin cap.

## 6. Engine contract

Implementers follow this section; the simulator implements it exactly.

- **Inputs:**
  - One chronological list of observation intervals (tracked use, untracked use, rest, gap). It must be non-overlapping and contiguous, with tracked-use intervals carrying a visit ID. A visit may span several consecutive use intervals that share an ID (a short interruption inside a visit); interleaved IDs are rejected.
  - Focus sessions (blocks with planned ends, plus the actual end).
  - A versioned parameter set.
  - Optionally an initial `(fog, build-up)` state at the start of the list. This is how a settled snapshot continues a pruned timeline, and it decays like live state.
- **Opening impulse:** the opening cost is added when a visit's cumulative tracked time reaches 60 seconds, including across a short interruption inside it.
- **Results:** after the run, each session reports per block its eligible, tracked, and unobserved time, whether it completed, and the bonus. Rewards read this, so coins and the brain share one source.
- **Query:** `state(T)` returns fog and build-up as known at time T. Classification uses only what is known at T: a break's length so far and a session's eligible minutes so far.
- **Exactness:** inputs are constant between event boundaries, so every step uses closed forms:
  - Scrolling: `fog += 60·Δt`
  - Other credited time: `fog × e^(−kΔt)`
  - Build-up: `b·e^(−k_b·Δt) + (0.12·60/k_b)·(1 − e^(−k_b·Δt))` while scrolling, otherwise `b·e^(−k_b·Δt)`
  - Results never depend on sampling.
- **Replay:** a query replays only from the earliest open qualifier (a pending break, or a pending session), starting from the settled trajectory.
- **Snapshots:** store (time, fog, build-up, parameter version) only at *settled* instants, meaning no pending break, pending session, or visit short of 60 seconds. Late data triggers recomputation from the last settled snapshot before it.
- **Idempotency:** observations are de-duplicated by device, package, event type, and timestamp. Bonuses and coins are keyed by session, block, and kind. Sessions may not overlap; the sync layer resolves cross-device overlaps first (ARCHITECTURE.md §9).
- **Selection history:** changes to tracked apps apply from the moment they're made. Unselecting an app never rewrites its past effect.
- **Required tests:** the simulator's 30 checks, including:
  - Midnight continuity
  - 9- versus 10-minute breaks
  - Retroactive credit
  - No take-back
  - Gap freeze and gap-ended breaks
  - 59- versus 60-second visits
  - Eligible minutes and bonus scaling
  - 9- versus 10-eligible-minute early ends
  - Fallback to break credit
  - A single bonus across a gap
  - Replay equivalence
  - Query-order independence
  - Sampling independence
  - Monotonicity (more scrolling never helps)
  - An initial snapshot decays like live state, and tracked use adds to it
  - A visit split by a short interruption opens at cumulative 60 seconds; two separate short visits open nothing
  - Interleaved visit IDs are rejected
  - Session results report eligible, tracked, and unobserved time per block

## 7. Explaining the brain to the user

- **Two visual channels.** Fog drives the face: eyes, brows, mouth, sweat, and a fog cloud that grows into rain. Build-up drives the body: color, sag, arm droop, and stance. The face reacts within minutes and the body over days, so both "rough evening" and "rough week" read at a glance. The drawing is described in PRODUCT_SPEC §5.4 and shown in `design/brain-design.html`.
- **Exact "why" lines.** The model is linear in its inputs, so each session's share of current load can be computed exactly, for example "Most of tonight's fog is from 21:10–21:55 on TikTok."
- **Forecasts.** The same functions answer what-if questions, for example "Focus for 25 minutes now: about 74." "Rest your phone tonight: wake up around 81."
- **Wording.** "Fog" and "build-up" are game terms. Never use "dopamine", "damage", "IQ", or medical claims.
- **Numbers.** Home shows the state name and the artwork. The exact condition and both loads live in expandable stats.

## 8. How it plays out

Simulated with synthetic days: wake at 07:30; sleep from 23:30 with the phone resting; 2 hours of untracked screen time a day; visits weighted toward the evening. All values are means of 10 seeds at the baseline H = 150 unless stated. Comparisons share an identical history until the intervention starts.

### 8.1 Steady state

Days 15–21 of the same habit. Ranges show the lowest and highest single day.

| Daily habit | Openings/day | Wake-up | 22:00 | Lowest point |
|---|---|---|---|---|
| Light: 45 min, 20 visits | 14 | 92 Thriving (92–92) | 87 Thriving (83–90) | 84 Thriving |
| Typical: 2 h, 45 visits | 33 | 81 Thriving (80–81) | 67 Calm (57–73) | 63 Calm |
| Heavy: 4 h, 80 visits | 61 | 65 Calm (65–66) | 38 Frazzled (31–47) | 34 Frazzled |
| Very heavy: 6 h, 110 visits | 88 | 52 Tired (52–53) | 16 Exhausted (12–20) | 13 Exhausted |
| Fragmented: 1 h, 100 visits | 13 | 90 Thriving (90–90) | 80 Thriving (75–83) | 78 Calm |
| Long sittings: 1 h, 6 visits | 6 | 91 Thriving (90–91) | 85 Thriving (75–91) | 77 Calm |

- A typical 2-hour day starts Thriving and ends Calm; some evenings dip into Tired.
- All five states are reachable: Exhausted needs about 6 hours a day.
- Fragmented use yields only 13 openings a day under the 60-second rule, so the brain treats it much like long sittings. Its quick checks remain visible in stats.

### 8.2 Candidate curves

Values are listed as H = 100 / 150 / 200.

| Daily habit | First day, 22:00 | Wake-up | 22:00 |
|---|---|---|---|
| Light | 90 / 93 / 95 | 89 / 92 / 94 | 81 / 87 / 90 |
| Typical | 71 / 79 / 84 | 73 / 81 / 85 | 55 / 67 / 74 |
| Heavy | 37 / 52 / 61 | 53 / 65 / 73 | 24 / 38 / 49 |
| Very heavy | 14 / 26 / 37 | 38 / 52 / 62 | 6 / 16 / 25 |
| Fragmented | 79 / 86 / 89 | 86 / 90 / 93 | 72 / 80 / 85 |
| Long sittings | 88 / 91 / 94 | 86 / 91 / 93 | 78 / 85 / 88 |

At H = 200, even 6 hours a day wakes up Calm (62) and never reaches Exhausted on average. A gentler curve also shrinks every recovery: a focus block is worth about a third less at 200 than at 100.

### 8.3 One day, hour by hour

| Habit | 07:30 | 10:00 | 13:00 | 16:00 | 19:00 | 21:00 | 23:00 |
|---|---|---|---|---|---|---|---|
| Typical | 81 | 77 | 75 | 75 | 72 | 67 | 67 |
| Heavy | 65 | 58 | 52 | 50 | 47 | 41 | 36 |

### 8.4 Focus and breaks from the same starting point

Typical habit, 20:00 on day 15, starting at 69 on average.

| Case | Change by the end |
|---|---|
| 25 min scrolling | −8.4 |
| 25 min in untracked apps | +1.0 |
| 25 min with the phone resting | +2.0 |
| 25 min focus block, clean | +5.1 |
| 25 min focus block with 5 tracked minutes | +2.4 |
| Ended at 12 min with 3 tracked minutes (9 eligible) | +0.6 |
| Ended at 12 min with 2 tracked minutes (10 eligible) | +1.8 |
| 55 min with the phone resting | +4.0 |
| Two 25/5 focus blocks (55 min) | +8.4 |

A clean block is worth about 2.5 times as much as putting the phone down. Five distracted minutes cut that roughly in half.

### 8.5 Other situations

| Situation | Result |
|---|---|
| Fresh brain, one 30-minute sitting at 15:00 | 85 right after; 93 two hours later with the phone down |
| Fresh brain, one 60-minute sitting at 15:00 | 73 right after; 87 two hours later |
| Typical habit, extra hour at 15:00 | Next wake-up 79 instead of 81 (−2) |
| Typical habit, extra hour at 23:45 | 49 at 00:45; next wake-up 77 (−4) |
| Light habit, one 4-hour binge from 19:00 | 25 at 23:00; following wake-ups 80, 85, 87, 89 (usual 92) |
| Very heavy habit, then one clean day (15 min, two focus blocks) | Wake-up 53, next wake-up 66 (another heavy day: 52) |
| Scrolling, phone down for 9 or 10 minutes, scrolling again | 9 min: +0.0; 10 min: +1.0 |
| Usage access off from 12:00 to 12:00 the next day | 72 before, 72 after |

### 8.6 Cutting back: 4 h/day for two weeks, then 45 min/day

Day 1 is the first lighter day; its wake-up still reflects the last heavy night.

| | Before | Day 1 | Day 2 | Day 3 | Day 4 | Day 5 | Day 6 | Day 7 | Day 10 |
|---|---|---|---|---|---|---|---|---|---|
| Wake-up | 65 | 65 | 73 | 78 | 82 | 85 | 87 | 88 | 91 |
| 22:00 | 38 | 67 | 72 | 76 | 78 | 81 | 82 | 84 | 85 |
| Wake-up, with two focus blocks a day | 65 | 65 | 74 | 80 | 84 | 87 | 89 | 90 | 92 |
| 22:00, with two focus blocks a day | 38 | 68 | 73 | 78 | 80 | 83 | 84 | 86 | 87 |

Evenings improve the same day. Mornings reach Thriving on day 4, or day 3 with focus blocks.

## 9. Calibration (Phase 2 gate)

Export one real week of normalized Android observations and run it through the simulator and the TypeScript engine. Choose H against these criteria:

1. Your typical day should end Calm or Tired, not Thriving.
2. Exhausted should require a clearly heavy day.
3. A clean 25-minute focus block should visibly move the brain, by at least +4.
4. One good day after a bad week should improve the next morning by at least one state.

Record the choice and the evidence in DECISIONS.md. If focus feels weak at the chosen H, strengthen the completion bonus rather than the curve.
