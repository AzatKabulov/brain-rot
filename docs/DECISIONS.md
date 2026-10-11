# Decisions

Updated 11 October 2026. This is the record of what has been decided and by whom.

- **User decisions** are your choices. They change only when you change them.
- **Engineering decisions** were delegated to the planner. They are defaults you can veto at any time.

Open questions live in [PLAN.md](../PLAN.md) §1.3. Numbers live in [CONDITION_MODEL.md](CONDITION_MODEL.md).

## 1. User decisions

### Scope and platforms

- Personal résumé and portfolio project. You are the only intended user; no commercial or app-store release.
- **Android:** an installed APK that collects usage data with native code.
- **iPhone:** runs in Expo Go and, with the same account, shows synced Android usage and shared progress. There is no iPhone app tracking.
- **Hardware:** Windows, an Android phone, and an iPhone. The chosen iPhone route needs no Mac or custom iOS build.
- **Strictly free:** no paid membership, upgrade, billing activation, or hardware purchase.
- **Stack:** React Native, using TypeScript and Expo.
- **Version 1:** includes all main agreed features. Earlier extras such as widgets and scheduled focus windows are optional.
- **Order of work:** flexible time. Validate platform inputs and domain behavior before the main frontend effort, and prototype the brain's look early.

### Experience

- One main screen, a separate AI-plan page, expandable stats, and compact sheets for secondary actions.
- Playful, colorful, positive aesthetics. Deterioration is cute (tired, wilted, drained), and an exhausted brain is always recoverable.
- **Excluded:** blocking, overrides, daily targets, allowances, per-app budgets, and target-based rewards. Reminders only; apps stay usable.

### Tracking and condition

- **Suggested apps:** common social, video, and gaming apps start tracked after setup, with easy removal and custom selections.
- **Inputs:** duration is the main deterioration input; openings have a smaller effect.
- **Openings:** a visit counts as an opening after 60 seconds of use. Short visits still count their duration, and internal navigation is not another opening.
- **Breaks:** passive recovery qualifies after 10 continuous minutes away from tracked apps. Untracked-app use recovers more slowly than phone rest.
- **Carryover:** condition carries over between days. Overnight recovery is gradual and comes from observed breaks, with no automatic morning boost or daily reset.
- **Permission loss:** removing usage access keeps timers, history, and cosmetics, and pauses usage-based updates.
- **Missing data** never proves zero usage, phone rest, or a distraction-free interval.
- **Meaning:** signals describe device behavior, not brain health, dopamine, viewed content, or attention.
- **iPhone labels:** the iPhone shows source and freshness labels for Android data. Viewing data on it creates no iPhone usage and no duplicate recovery.
- **Model basis:** research informs which signals to use. Game values are tested by simulation and never called scientific.

### Focus and rewards

- **Routines:** built-in structured routines (Pomodoro, short blocks), flexible sessions, and saved custom routines.
- **Interruptions:**
  - A tracked-app interruption triggers a brief reminder, and the timer keeps running.
  - There is no automatic pause, extension, restart, or end.
  - Observed tracked minutes earn no focus credit. They count as ordinary usage once, with no extra penalty.
  - Example: a 25-minute block with 5 tracked minutes has 20 eligible minutes.
- **Early ending:**
  - An early-ended session needs at least 10 eligible minutes, inclusive, for partial credit, and the credit includes the qualifying minutes.
  - Example: 12 minutes with 3 tracked gives 9 eligible minutes and no credit; with 2 tracked, 10 eligible minutes qualify.
  - Passive recovery is evaluated separately and is never erased by an early end.
- **Honesty:** a timer is not proof of work. Unobservable time, including iPhone sessions, is labeled.
- **Delegated details:** coins, cosmetics, and satisfying customization are required; their exact rates and caps are delegated. Reminder timing is delegated too, with no repetitive prompts during clean focus.

### Alternatives and AI

- **Cards:** automatic comparison cards with no interests questionnaire. Playful, lightly teasing tone; concrete activities with verified resources; no mastery claims.
- **Plan timing:** the first personalized plan comes after about a week of observations, with seven sufficiently observed days as the default.
- **Intensity:** you choose gentle, balanced, or challenging coaching.
- **Adaptation:** plans adapt to recent observations. They are advice only, with no settings changes or quotas.
- **Provider:** a free hosted AI service, with the exact model chosen after checks.
- **Offline:** local features and the saved plan work offline. New generation waits, and there is no template fallback.
- **Division of work:** deterministic code computes condition and rewards; the AI explains and suggests.

### Accounts and storage

- **Accounts:** start without signing in. An optional account backs up and syncs data, cosmetics, and progress. The same account means shared data; guest data stays on its device.
- **Hosting:** free if feasible. Retention, sync conflicts, and storage technology are delegated.

### Plan answers (11 October 2026)

- **Brain art:** drawn in code by the assistant. You choose among the sketched directions.
- **Main phone:** Android is the phone you scroll on most, so tracking sees your real habit.
- **GitHub:** set up later. The repository stays local until then; the CI workflow is ready for the first push.
- **Demo mode:** not needed. The demo video is enough.
- **Plan approval:** the plan is approved and Phase 1 has started.

## 2. Engineering decisions

| # | Decision | Why |
|---|---|---|
| E1 | The two-load condition model (fog + build-up) is chosen over the points model with daily caps (scoring proposal v0.2) | No slide to zero, no cliffs or local-day budgets, and real carryover with quick daytime recovery |
| E2 | Halving load 150 is the working baseline, with 100 and 200 as candidates; the final value comes from the Phase 2 calibration | You asked for gentler than 100. At 200, even 6 h/day wakes up Calm, Exhausted becomes unreachable, and focus feedback shrinks by about a third (CONDITION_MODEL §8.2). 150 is gentler and keeps all five states reachable |
| E3 | The same scrolling cost at every hour; the late-night multiplier is dropped | No evidence for a specific multiplier. Late use already costs more the next morning |
| E4 | Once a break reaches 10 minutes, its first 10 minutes are credited too | Matches your focus rule ("credit the qualifying time"); nothing is taken back |
| E5 | The completion bonus is proportional to the block's eligible share; no 2-minute cutoff | No cliff, and distraction costs more than linearly |
| E6 | The opening cost is added when a visit passes 60 seconds | Works live, with no retroactive change |
| E7 | Shutdown-to-startup intervals count as gaps until Phase 1 validates them | Android's shutdown timestamp is the last save time, not the actual power-off |
| E8 | Interruption reminders come from a foreground service that runs only during Android focus; periodic jobs only reconcile; delivery is best effort until measured | Periodic work has a 15-minute minimum and can be deferred |
| E9 | The iPhone computes the shared brain from synced data, "as of" Android coverage. It shows a stale state after 2 h, and projected recovery during iPhone focus | Your iPhone decision, plus honest freshness |
| E10 | Coins: 1 per eligible minute; up to 5 per completed block; 150 per local day; unobserved time is labeled timer-based | A satisfying, bounded economy, independent of condition |
| E11 | Retention: normalized intervals 7 days, daily summaries 90 days; sessions, grants, and cosmetics kept until reset or deletion | Small storage, with the ledger needed for idempotency |
| E12 | Stack: Expo Router, expo-sqlite, Zustand, Reanimated + Skia, a local Kotlin Expo module, Supabase Free, Groq free tier (candidate), zod, Jest + fast-check, GitHub Actions | See ARCHITECTURE.md §3 |
| E13 | Stats show all visits next to openings | Quick checks stay visible even though only openings affect the brain |
| E14 | Custom routine bounds: work 10–90 min, short break 1–15, long break 5–30, 1–8 blocks | Prevents bonus farming and nonsense routines |
| E15 | Planning documents consolidated into README, PLAN, and five docs; superseded files deleted | One source per topic; no contradictions |
| E16 | Pinned at scaffold: Expo SDK 57 (React Native 0.86, React 19.2, TypeScript 6), Skia 2.6, Reanimated 4.5. Routes live in `src/app/`, following the SDK 57 template | The latest stable SDK, which current App Store Expo Go supports (confirm on the iPhone) |
| E17 | Android package `dev.brainrot.app`. Native module `expo.modules.brainrotusage` with a `specialUse` foreground service for focus reminders; events are returned as columns | A neutral ID for a sideloaded app. Columns keep large event batches cheap to pass to JavaScript |
| E18 | Android builds on Windows use the local JDK 21 and the installed Android SDK (Gradle 9.3) | No new installs; JDK 17+ is required |
| E19 | The brain is pure path geometry: Skia draws it in the app, SVG draws it in previews and tests. Visual scales: face = 1 − 0.5^(fog ÷ 0.6H), body = 1 − 0.5^(build-up ÷ 0.5H) | One drawing that can be tested and previewed without a phone. Exhausted looks reach full expression at realistic loads |
| E20 | `AGENTS.md` (imported by `CLAUDE.md`) is the shared guide for any AI agent working in the repo | Both Codex and Claude follow the same rules, preventing parallel docs |

## 3. History

- **Question rounds 1–8.** Answered: carryover with partial overnight recovery; cute deterioration; always recoverable; no daily targets; reminders only; partial credit for early ends; suggested apps tracked after setup; duration-qualified openings; plan after about a week; user-chosen intensity; adaptation from observations; advice only; playful cards; optional accounts; shared data per account; offline behavior; free services; sheets plus expandable stats.
- **Six-question batch: 1A, 2A, 3A, 4A, 5A, 6B.**
  - iPhone shows synced Android usage.
  - Openings qualify after one minute.
  - Breaks qualify after 10 minutes.
  - Overnight recovery is gradual and observed.
  - Access loss pauses usage updates.
  - Free hosted AI.
- **Condition model v1 review** (11 October 2026). Kept the two-load design; v2 applies every required change:
  - one timeline across midnight
  - focus settled once from eligible minutes
  - 60-second openings derived from qualifying visits
  - the 10-minute break rule for all passive recovery
  - a synced iPhone brain
  - simulations that enforce the rules, check generated totals, use several seeds and controlled comparisons, and include regression checks
  - reconciliation-only background jobs
  - richer replay state
- **Superseded and removed:**
  - The illustrative points model.
  - Scoring proposal v0.2.
  - Condition model v1 (10-second checks, 2× late night, paused iPhone).
  - The documents PRODUCT_CONCEPT, FEATURE_RULES, PLANNING_QUESTIONS, CAPABILITY_MAP, RESEARCH_AND_SCORING, CONDITION_MODEL_REVIEW, and tasks/plan + todo. Their content now lives in the current docs.
