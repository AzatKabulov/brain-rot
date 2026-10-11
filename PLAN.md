# Brainrot: implementation plan

Status: **approved on 11 October 2026. Phase 1 is in progress:** the code is complete and verified on the PC; the checks on your phones are pending ([evidence sheet](docs/evidence/phase1-android-signals.md)).

| Phase | Status |
|---|---|
| 1. Platform proof and brain sketch | Code done; device evidence and art-direction choice pending |
| 2–7 | Not started |

Sources this plan is built on:

- [PRODUCT_SPEC.md](docs/PRODUCT_SPEC.md): what we're building
- [CONDITION_MODEL.md](docs/CONDITION_MODEL.md): the brain's game rules and numbers
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): technical design, data model, interfaces
- [DECISIONS.md](docs/DECISIONS.md): what is decided, and by whom
- [RESEARCH.md](docs/RESEARCH.md): evidence behind the design
- [design/condition_sim.py](design/condition_sim.py): executable reference for the brain's logic (22 passing checks)

---

## 1. Project overview

### 1.1 Goal and scope

**Goal:** a complete, demonstrable portfolio app. A cute brain companion reacts to your real Android app usage, recovers through breaks and focus sessions, and offers short "what else could fit in this time" cards and a validated AI seven-day plan. It runs on your Android phone (installed APK, real tracking) and your iPhone (Expo Go, showing your synced Android data).

**In scope (version 1):** everything in PRODUCT_SPEC.md §5:

- Setup and permissions
- Tracked-app selection
- Duration, visits, and 60-second openings
- The two-layer brain
- Focus routines with eligibility rules and reminders
- Coins and cosmetics
- Comparison cards
- The AI plan
- Insights
- Optional account with sync
- The synced iPhone view
- Settings and data controls

**Non-goals:**

- Blocking, overrides, daily targets, allowances, per-app budgets, or target-based rewards
- iPhone app tracking, or sample data presented as real
- Medical or neurological claims; content, message, or browsing collection
- App-store publication, paid features, social features, leaderboards, open-ended AI chat
- Widgets, scheduled focus windows, extra environments, and configurable app groups (later candidates only)

### 1.2 Assumptions

- **Android phone:** runs Android 10 or newer, which the activity-level and shutdown usage events need. Check Settings → About phone.
- **iPhone:** has the App Store version of Expo Go, and you can turn off automatic App Store updates so Expo Go doesn't jump to a newer Expo SDK unexpectedly.
- **Windows PC:** can run Android Studio and the Android build toolchain (JDK, Android SDK).
- **Free accounts:** you create GitHub (Phase 1), Supabase (Phase 4), and Groq (Phase 5) accounts when needed. Their free tiers suffice for one user. That none of them requires a payment card is to be **confirmed** at signup.
- **One developer:** works sequentially with flexible time; English UI only.
- **Skills:** comfortable with TypeScript and React. Kotlin is new, so the native code is kept small (one module, two components).
- **Model numbers:** follow CONDITION_MODEL.md v2 with halving load 150 as the working baseline. The final value is chosen at the Phase 2 calibration.

### 1.3 Open questions

All four planning questions are answered (DECISIONS.md, "Plan answers"):

1. **Brain art:** drawn in code by the assistant. You pick a direction from the Phase 1 sketches.
2. **Main phone:** Android, so tracking sees the real habit.
3. **GitHub:** set up later. The CI workflow is ready for the first push.
4. **Demo mode:** not needed; the demo video is enough.

**Decided later, not blocking:**

- The art direction (end of Phase 1)

- The final halving load (Phase 2 calibration)
- The Groq model (Phase 5 evaluation)
- Every engineering default in DECISIONS.md §2, which you can veto at any time

### 1.4 Tech stack and architecture

| Choice | Reason |
|---|---|
| Expo (React Native) + TypeScript, Expo Router | Your preference; one codebase; iPhone via Expo Go with no Mac |
| Local Expo module in Kotlin (Android only), loaded with `requireOptionalNativeModule` | Smallest path to usage events and a focus foreground service; the iPhone sees it as absent |
| `expo-sqlite` | Works in Expo Go; transactions for an event ledger |
| Pure TypeScript domain layer (`src/domain`) | Deterministic and testable without a phone; matched against the Python simulator |
| Reanimated + Skia | Parameter-driven brain animation that works in Expo Go |
| Supabase Free: Auth, Postgres with row-level security, Edge Functions | Free accounts, sync, ownership rules, server-side secrets |
| Groq free tier, called only from an Edge Function | Free structured-output AI; the key never ships in the app |
| zod, Jest (`jest-expo`) + fast-check, GitHub Actions | Shared schemas, one test runner, property tests, free CI |

**Architecture in one paragraph:**

- One TypeScript app runs on both phones. On Android, a small Kotlin module reads usage events and runs a foreground service during focus.
- Raw events are normalized into intervals and stored in SQLite. A pure engine computes the brain's condition from them; rewards and insights are pure functions too.
- With an account, an outbox syncs records to Supabase. The iPhone pulls them and runs the same engine.
- AI plans come from an Edge Function that validates the model's output before anything is stored.

Details, the diagram, the data model, and interfaces are in [ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 2. Phases

### Phase 1: Platform proof and brain sketch

- **Summary (simple words):** Before building features, we prove the risky parts work on your real phones. Can the Android app see which apps you use and when the screen is off? Can it notice a tracked app during focus quickly enough to remind you? Does the same project still open on the iPhone? At the same time, we sketch the brain's look so the art direction is set early.
- **Goal:** Evidence that every Android signal the product promises is obtainable and reliable enough, and that the two-phone setup works.
- **Depends on:**
  - Approval of this plan
  - Answers to open questions 1 and 3 (answered)
  - Android Studio and JDK installed on Windows
  - Android phone with USB debugging
  - iPhone with Expo Go
- **Deliverables:**
  - Expo + TypeScript project, pinned to the SDK supported by your iPhone's Expo Go
  - Lint, format, type-check, and Jest setup; CI workflow; first commit
  - Local module `modules/brainrot-usage` with access status, the settings shortcut, an event query, and a spike focus monitor
  - Android development build installed on your phone; the same project opening in iPhone Expo Go
  - Debug screen showing raw events, normalized visits, openings, screen states, and gaps
  - Evidence report `docs/evidence/phase1-android-signals.md`
  - Brain sketch: two or three directions driven by fog and build-up sliders (a dev-only screen), reviewed on the iPhone
- **Tasks:**
  1. Check which Expo SDK the App Store Expo Go supports today; turn off automatic App Store updates on the iPhone.
  2. Install Node LTS, Android Studio, JDK, and the Android SDK; enable USB debugging on the phone.
  3. Scaffold with `create-expo-app` (TypeScript, Expo Router). Add strict `tsconfig`, ESLint, Prettier, `jest-expo`, and scripts `typecheck`, `lint`, `test`, and `sim:check`.
  4. Set up the repository: `.gitignore`, a GitHub Actions workflow (type check, lint, tests, `python design/condition_sim.py --check`) that runs once the repository is pushed, and the first commit. (`.env.example` arrives with the first secret in Phase 4.)
  5. Create the local Expo module. In Kotlin:
     - `getUsageAccess` (AppOps check)
     - `openUsageAccessSettings`
     - `queryEvents(from, to)`, mapping resumed, paused, stopped, screen, keyguard, and shutdown/startup events
     - `listLaunchableApps`
  6. Write `src/platform/usage` adapters: `android` (native), `unavailable` (no module), and a placeholder for `remote`.
  7. Build and install the Android development build; launch the same project in iPhone Expo Go and confirm the "tracking unavailable on this device" path.
  8. Spike a normalizer and debug screen: last 24 hours of visits, durations, 60-second openings, screen on/off, untracked time, and gaps.
  9. Run the device test script and time each case with a stopwatch:
     - one app for more than 60 s
     - a 20-second visit
     - navigation inside one app
     - switching between two tracked apps
     - lock and unlock back into the same app
     - split screen and picture-in-picture
     - notification shade
     - screen-off audio
     - reboot, and the phone off overnight
     - battery saver
     - force-stopping Brainrot
     - revoking and re-granting access
  10. Spike background reconciliation: `expo-background-task` writing a heartbeat and running a query; record its real cadence over 24 hours with battery optimization on and off.
  11. Spike the focus monitor: a Kotlin foreground service (type `specialUse` as the candidate) polling events every few seconds that posts a notification when a tracked app comes to the foreground. Measure the delay (target ≤ 15 s) and battery use over a 25-minute block. Add the notification permission flow (Android 13+).
  12. Brain sketch: build two or three art directions on the agreed approach with parameters for eye openness, droop, saturation, sweat, and swirl, plus a slider preview screen (dev only). Review on the iPhone and pick a direction.
  13. Write the evidence report. Update CONDITION_MODEL.md and ARCHITECTURE.md where the device disagrees: visit merge tolerance, shutdown handling, event retention, reminder promise.
- **Files / modules / components affected:**
  - New: `package.json`, `app.json`, `tsconfig.json`, `eslint.config.js`, `.prettierrc.json`, Jest config in `package.json`, `.github/workflows/ci.yml`, `AGENTS.md`, `CLAUDE.md`
  - New: `src/app/_layout.tsx`, `src/app/index.tsx` (placeholder), `src/app/dev/{usage,focus,background,brain}.tsx`
  - New: `modules/brainrot-usage/` (`BrainrotUsageModule.kt`, `UsageAccess.kt`, `FocusMonitorService.kt`, `FocusMonitorLog.kt`, manifest, TypeScript wrapper)
  - New: `src/platform/{usage,background,tracked}.ts`, `src/domain/usage/normalize.ts` with tests, `src/domain/catalog/catalog.ts`, `src/domain/condition/curve.ts`
  - New: `src/ui/brain/{geometry,scene,svg,presets}.ts`, `src/ui/brain/BrainCanvas.tsx`, `src/ui/dev.tsx`, `tools/brain-preview.ts`, `design/brain-sketches.html`
  - New: `docs/evidence/phase1-android-signals.md`
- **Data model and API changes:** native module interface v0 (ARCHITECTURE.md §6.3); `RawUsageEvent` type. No persistent schema yet.
- **Testing:**
  - Unit tests for the spike normalizer, using event fixtures captured from your phone (kept local unless anonymized)
  - The manual device test script
  - An iPhone launch smoke test
  - CI runs the simulator checks
- **Acceptance criteria:**
  - [ ] The Android build installs; access status reflects grant and revoke after one app resume.
  - [ ] Each test-script case matches the stopwatch to within 5 s; openings follow the 60-second rule.
  - [ ] Navigation inside one app creates no extra visits; switching between tracked apps creates separate visits.
  - [ ] Screen-off periods appear as phone rest; shutdown/startup behavior and event retention are documented.
  - [ ] Background reconciliation cadence over 24 hours is measured and recorded.
  - [ ] The focus monitor reminds within the measured delay, or the limitation is recorded and the reminder promise adjusted.
  - [ ] The iPhone launches the same project without errors and shows the unavailable-tracking state.
  - [ ] A brain art direction is chosen.
  - [ ] CI is green on the first commit.
- **Risks and mitigations:**
  - *Phone manufacturer kills the foreground service:* request a battery-optimization exemption through Settings, document the behavior, and adjust the promise.
  - *Missing or duplicated events:* de-duplicate in the normalizer and record the cases as fixtures.
  - *Expo SDK mismatch on the iPhone:* pin to Expo Go's SDK and freeze its updates.
  - *Windows build friction:* use Android Studio's bundled JDK; EAS free cloud build is a fallback.
- **Estimated effort:** **M.** Mostly setup and device experiments; little Kotlin, but it is new territory.

### Phase 2: Domain core and calibration

- **Summary (simple words):** We write the app's "brain logic" as plain code that doesn't depend on screens or phones. It turns phone events into visits and breaks, computes the brain's condition, runs focus sessions, and grants coins exactly once. Then we feed it a real week of your Android data to choose the final scoring curve.
- **Goal:** A pure, deterministic domain layer that matches the simulator and every decided rule, plus calibrated parameters.
- **Depends on:** Phase 1 evidence (event meaning, merge tolerance, shutdown handling); CONDITION_MODEL.md v2; at least 7 days of captured Android data for calibration.
- **Deliverables:**
  - `src/domain/usage`: final normalizer
  - `src/domain/condition`: engine, versioned parameters (`condition-v2`), snapshots
  - `src/domain/focus`: routines, session state machine, settlement
  - `src/domain/rewards`, `src/domain/insights`
  - Simulator fixture exporter and parity tests
  - Calibration report `docs/evidence/calibration.md`, with the chosen halving load recorded in DECISIONS.md
- **Tasks:**
  1. Add `--export-fixtures` to `design/condition_sim.py`: timelines, sessions, query times, and expected loads as JSON in `tests/fixtures/condition/`.
  2. Finish the normalizer:
     - package-level visits with the Phase 1 merge tolerance
     - openings when a visit passes 60 s
     - screen states and untracked time
     - gaps for revoked access and unverified shutdowns
     - prospective selection history
     - de-duplication by device, package, type, and timestamp
  3. Implement the engine to the contract in CONDITION_MODEL.md §6:
     - closed forms
     - classification as of T
     - replay from the earliest open qualifier
     - settled snapshots
     - load-to-condition conversion
     - forecasts ("if you focus 25 minutes now")
     - per-session attribution for "why" lines
  4. Port all 22 simulator checks to Jest. Add parity tests against the fixtures (tolerance 1e-9) and fast-check properties: monotonicity, idempotency, order independence, gap freeze, no take-back.
  5. Implement the focus state machine:
     - built-in routines and bounded custom routines
     - a timer derived from timestamps
     - early end
     - eligible minutes from observations (Android) or timer basis (iPhone)
     - settlement rules (iPhone sessions settle when Android coverage arrives, or after 24 h)
  6. Implement rewards:
     - coins per eligible minute and per completed block
     - a 150-coin cap per local day
     - deterministic grant IDs
     - purchases and balance
  7. Implement insights:
     - daily summaries per app and for the group (minutes, visits, openings, coverage)
     - weekly rollups
     - previous-period comparison only with sufficient coverage (proposed: at least 5 of 7 days with ≥ 80% coverage)
  8. Calibrate:
     1. Export a week of normalized observations from the debug build.
     2. Run it through the simulator and the TypeScript engine at H = 100, 150, and 200.
     3. Apply the criteria in CONDITION_MODEL.md §9.
     4. Present the result to you and record the decision.
- **Files / modules / components affected:**
  - New: `src/domain/{usage,condition,focus,rewards,insights,catalog}/**` with `__tests__`
  - New: `tests/fixtures/{usage,condition}/**`, `docs/evidence/calibration.md`
  - Changed: `design/condition_sim.py` (exporter), `docs/CONDITION_MODEL.md` (final H), `docs/DECISIONS.md`
- **Data model and API changes:** TypeScript domain types: `ObservationInterval`, `Visit`, `FocusSessionRecord`, `EngineParams`, `Snapshot`, `RewardGrant`, `DailySummary`. Engine API `projectState`, `settledSnapshots`, `condition` (ARCHITECTURE.md §6.3). No storage yet.
- **Testing:**
  - Unit and property tests
  - Parity tests against the simulator
  - Normalizer tests on captured device fixtures
  - Target: at least 90% line coverage in `src/domain`
- **Acceptance criteria:**
  - [ ] All 22 simulator checks pass in TypeScript; parity holds within 1e-9 on every fixture.
  - [ ] The normalizer reproduces every Phase 1 stopwatch case.
  - [ ] Decided examples pass: 25 − 5 tracked = 20 eligible; early end with 9 eligible → no credit; with 10 → credit.
  - [ ] Replaying identical inputs creates no new grants; the coin cap holds; iPhone sessions settle exactly once.
  - [ ] The calibration report is reviewed and the halving load is chosen.
- **Risks and mitigations:**
  - *Time and float bugs:* UTC epoch milliseconds everywhere; local dates only for display and the coin cap; property tests.
  - *Engine complexity:* the simulator is the oracle; parity tests block drift.
  - *A week isn't representative:* repeat calibration after Phase 3 with two to three weeks of data.
- **Estimated effort:** **M.** The logic is fully specified and has an executable reference.

### Phase 3: Android core loop

- **Summary (simple words):** We connect the logic to storage and the real phone, so the Android app works end to end on its own: setup, choosing apps, background tracking, the brain reacting, focus sessions with reminders, and coins. Screens are plain and functional for now; polish comes later.
- **Goal:** A usable, local-only Android app with the full core loop that survives restarts without duplicate effects.
- **Depends on:** Phase 2.
- **Deliverables:**
  - SQLite schema v1 with migrations and repositories
  - Ingestion pipeline, run on app open, by the background task, and at focus end
  - Setup flow; tracked-app sheet backed by a catalog JSON
  - Functional Home: placeholder brain from the Phase 1 sketch, condition, why line, today's stats, freshness
  - Focus routines and sessions; interruption reminders from the foreground service; completion notification
  - Coins and a placeholder cosmetics shop
  - Settings and data controls; paused and limited states
  - Local log and debug screen
- **Tasks:**
  1. Create the SQLite schema v1 tables from ARCHITECTURE.md §6.1, except `outbox` and `sync_cursor`, along with a migration runner and repositories with transactions.
  2. Build ingestion:
     1. Query from (watermark − 2 h).
     2. Normalize.
     3. Replace the window's intervals in one transaction.
     4. Update daily summaries and cursors.
     5. Recompute the engine from the last settled snapshot.
  3. Register the background task (or native WorkManager, per Phase 1) to run ingestion at least every 15 minutes.
  4. Build the setup flow in `src/app/setup/*`:
     - intro, name and look
     - usage-access explanation → settings → verification
     - suggested apps, preselected (decided)
     - notification permission
     - gathering-data state
  5. Extend the tracked-app catalog in `src/domain/catalog/catalog.ts` (package IDs, names, Social/Video/Games), `<queries>` entries, add any installed app, exceptions, selection history.
  6. Build a functional Home: brain placeholder with condition and label, why line, today's minutes, openings, and visits per app (expandable), focus minutes, coins, coverage and freshness.
  7. Build focus:
     - routine picker and custom routine editor (bounded), intention
     - a running state inside Home, early end
     - completion summary
     - the foreground monitor with reminder copy templates, one reminder per episode, and a 5-minute cooldown
     - a scheduled completion notification
  8. Grant rewards on settlement; add `src/domain/cosmetics/catalog.json` with prices; purchase and equip sheets with placeholder art.
  9. Build settings and data controls: notifications, reduced motion, tracked apps, permission status and restore action, clear history and reset brain (confirmed; cosmetics persist), stored-data explanation.
  10. Add typed errors, the `log_entry` ring buffer, and export from the debug screen.
  11. Use the app for a real week on your Android phone; fix issues; rerun calibration with the longer data.
- **Files / modules / components affected:**
  - New: `src/app/setup/*`, `src/features/{home,focus,setup,settings,cosmetics}/**`
  - New: `src/data/{db.ts,migrations/001_initial.ts,repositories/*}`, `src/platform/{notifications,background}/*`
  - New: `src/domain/cosmetics/catalog.json`; changed: `src/domain/catalog/catalog.ts`
  - Changed: `src/app/index.tsx`, `modules/brainrot-usage/android/**` (final focus monitor and notifications)
- **Data model and API changes:** SQLite v1:
  - `meta`, `preference`, `tracked_app_change`
  - `ingest_cursor`, `usage_interval`, `daily_summary`
  - `focus_routine`, `focus_session`, `focus_block`
  - `reward_grant`, `purchase`, `equipped`
  - `condition_snapshot`, `log_entry`

  The native module interface becomes final: `startFocusMonitor` and `stopFocusMonitor` with the `focusInterruption` event.
- **Testing:**
  - Repository integration tests against Node SQLite behind a small database interface
  - A duplicate-ingestion test
  - A timer-restoration test
  - Manual device runs: kill the app mid-session, reboot, revoke access, airplane mode, run a full day
- **Acceptance criteria:**
  - [ ] A new user finishes setup and starts a focus session without an account.
  - [ ] After a real day, tracked minutes are within ±5% of Android's Digital Wellbeing, with definition differences documented.
  - [ ] Killing and reopening the app mid-session shows the correct remaining time.
  - [ ] Re-running ingestion over the same window changes nothing: no duplicate intervals, coins, or condition changes.
  - [ ] Revoked access shows the paused state; timers, history, and cosmetics remain.
  - [ ] Reminders arrive within the Phase 1 delay and respect the cooldown; tracked apps stay usable.
  - [ ] Coins are granted once per block, the cap holds, and purchases survive a restart.
- **Risks and mitigations:**
  - *Deferred background work:* ingest on open and show freshness.
  - *Migration mistakes:* versioned migrations with tests.
  - *UI scope creep:* functional screens only until Phase 6.
  - *Battery:* the foreground service runs only during focus.
- **Estimated effort:** **L.** The first full vertical slice: storage, native integration, and many screens.

### Phase 4: Accounts, sync, and the iPhone experience

- **Summary (simple words):** We add an optional account that backs up your progress and shares it between phones. The iPhone, which can't track apps itself, then shows the same brain and stats from the data your Android phone uploads, clearly labeled with where the data came from and how fresh it is.
- **Goal:** The iPhone shows the Android-based brain and progress through the same account; accounts stay optional, isolated, and deletable.
- **Depends on:** Phase 3; a free Supabase project that you create.
- **Deliverables:**
  - Supabase schema migrations with row-level security
  - Email sign-in code
  - Outbox push and cursor pull sync; guest-to-account linking
  - `remote` usage adapter on the iPhone, with source, freshness, and stale states
  - iPhone focus sessions (timer-based, projected recovery)
  - One-active-session rule; account deletion
- **Tasks:**
  1. You create the Supabase project. Add its URL and anon key to `.env`; commit only `.env.example`.
  2. Write `supabase/migrations/*`: the synced tables from ARCHITECTURE.md §6.2 with `user_id`, server `updated_at`, `deleted_at`, indexes, and row-level security policies.
  3. Implement email sign-in with supabase-js and secure session storage, following Supabase's Expo guidance.
  4. Add the local `outbox` and `sync_cursor` tables (migration v2). Repositories enqueue changes.
  5. Build sync:
     - batched idempotent upserts, then a per-table cursor pull
     - tombstones
     - engine recompute after inbound observations or sessions
  6. Linking: upload all local rows with existing IDs and register the device.
  7. Implement the iPhone `remote` usage adapter:
     - the engine projects up to Android's `covered_until`
     - "Android · updated N min ago"
     - a stale state after 2 h
     - an empty state with sign-in when there's no account
  8. iPhone focus: same UI, `basis = timer`, projected recovery until coverage, and coin settlement on coverage or after 24 h.
  9. One active session: check before starting when online; resolve offline overlaps (the earliest keeps the overlapping minutes).
  10. Edge Function `delete-account`, then a local wipe and sign-out; a stale device cannot re-upload.
  11. Retention jobs: prune intervals after 7 days and summaries after 90; purge tombstones after 30 days.
- **Files / modules / components affected:**
  - New: `supabase/{config.toml,migrations/*,functions/delete-account/*}`, `src/sync/{client,push,pull,link,delete}.ts`
  - New: `src/platform/usage/remote.ts`, `src/features/account/*`, `src/data/migrations/002_sync.ts`
  - Changed: repositories (enqueue), Home (source and freshness labels)
- **Data model and API changes:**
  - Remote tables:
    - `device`, `preference`, `tracked_app_change`
    - `usage_interval`, `daily_summary`, `condition_snapshot`
    - `focus_routine`, `focus_session`, `focus_block`
    - `reward_grant`, `purchase`, `equipped`
    - plus `plan` and `plan_feedback`, prepared for Phase 5
  - Local tables: `outbox`, `sync_cursor`.
  - API: PostgREST through supabase-js, plus `POST /functions/v1/delete-account`.
- **Testing:**
  - Row-level security tests with two test accounts
  - Sync contract tests: replayed batches, cursor paging, tombstones, conflicts
  - Offline-queue tests
  - Two-phone manual script: link, sync, focus on each phone, airplane mode, deletion
- **Acceptance criteria:**
  - [ ] Without an account, both phones work locally and make no network calls.
  - [ ] After linking, the iPhone's condition matches Android's within 0.5 points for the same coverage time.
  - [ ] Freshness labels are correct; the stale state appears after 2 h without Android data.
  - [ ] Re-sending a batch creates no duplicates; coin balances match on both phones.
  - [ ] A second account cannot read or write your rows.
  - [ ] Deleting the account removes server data, and an offline phone cannot bring it back.
  - [ ] iPhone focus sessions are labeled timer-based and settle once.
- **Risks and mitigations:**
  - *The free project pauses after a week of inactivity:* daily use; resume steps documented.
  - *Sync duplicates:* deterministic IDs, unique constraints, contract tests.
  - *Clock skew between phones:* server time for cursors; device time only for observations.
  - *Email limits on the free tier:* fine for one user, **validate** in this phase.
- **Estimated effort:** **L.** Sync correctness and two-device testing take time.

### Phase 5: Insights, comparison cards, and the AI plan

- **Summary (simple words):** We turn your data into helpful things: daily and weekly progress, a short card showing what else your scrolling time could have been, and a seven-day plan written by an AI from your real numbers. The app calculates every number; the AI only explains and suggests.
- **Goal:** Accurate insights, honest comparison cards, and a validated, saved AI plan that fails gracefully.
- **Depends on:**
  - Phase 3 (data) and Phase 4 (identity and Edge Functions)
  - A free Groq account that you create
  - Seven observed days before the first real plan
- **Deliverables:**
  - Expandable stats on Home: day and week, per app, openings, visits, focus, coverage
  - Comparison-card catalog and selector
  - Plan facts builder with a preview; Edge Function `generate-plan`; shared plan schema
  - Functional plan page: gathering state, intensity, plan, edit and accept, feedback, regenerate
  - Model evaluation note
- **Tasks:**
  1. Insights views on Home: per-app and group daily stats, a week view, previous-period comparison when coverage is sufficient, incomplete days marked.
  2. Card catalog `src/domain/alternatives/catalog.json`:
     - activities with durations and verified resource links
     - documented estimates, for example reading pages from minutes
  3. Card selection and copy:
     - deterministic, duration-appropriate rotation
     - playful copy templates
     - an assumptions info sheet
     - no card from missing data
  4. Facts builder `src/domain/coaching/facts.ts`:
     - minutes and openings per app per day
     - checking windows, coverage
     - focus history, previous actions and feedback
     - exceptions and intensity
     - preview sheet and opt-in
  5. `supabase/functions/generate-plan`:
     - auth check
     - 5-per-day limit via `ai_request`
     - prompt from facts
     - Groq call with JSON-schema output
     - zod validation, one retry, otherwise `invalid_output`
     - store and return
  6. Share the plan schema between the app and the function; if the bundler can't import from `src/`, generate a checked copy.
  7. Plan page: gathering state until 7 sufficiently observed days; intensity; day cards (action, activity and minutes, why, easier fallback); edit, accept, pause, repeat; feedback; regenerate; offline and quota messages.
  8. Model evaluation: 6–10 synthetic fact sets, two or three Groq models, scoring for schema adherence, specificity, and tone. Record the choice in DECISIONS.md.
  9. Optional daily plan reminder notification.
- **Files / modules / components affected:**
  - New: `src/domain/alternatives/{catalog.json,estimate.ts,select.ts}`, `src/domain/coaching/{facts.ts,plan-schema.ts}`, `src/features/plan/*`, `src/app/plan.tsx`
  - New: `supabase/functions/{generate-plan,_shared}/*`, `supabase/migrations/*_ai_request.sql`
  - Changed: Home stats sections
- **Data model and API changes:**
  - `plan` and `plan_feedback` in use
  - `ai_request` (server only)
  - `POST /functions/v1/generate-plan` with body `{ facts: PlanFactsV1, intensity }`, returning `{ plan: PlanV1 }` or a typed error
- **Testing:**
  - Unit tests: estimate arithmetic, card selection, facts builder (missing days are never zero)
  - Schema tests with malformed model outputs
  - Function tests with a mocked provider
  - Manual quality review
  - Offline and quota failure tests
- **Acceptance criteria:**
  - [ ] Cards: one at a time, from observed duration only, approximations marked, verified links, none from missing data.
  - [ ] No plan before 7 sufficiently observed days; a clear gathering state instead.
  - [ ] Facts in the plan match the app's calculations; invalid output is never shown.
  - [ ] Provider failure or quota exhaustion leaves the saved plan usable, with a clear message and no template fallback.
  - [ ] The plan never changes settings or creates quotas.
  - [ ] The provider key is absent from the app bundle (checked in the build output).
- **Risks and mitigations:**
  - *Free-tier limits or terms change:* a provider interface in the function; alternatives evaluated.
  - *Weak plans:* schema, examples, and review.
  - *Dead resource links:* link check before release; generic activities without links as a fallback.
- **Estimated effort:** **L.** Three features plus a server function and a model evaluation.

### Phase 6: Frontend craft

- **Summary (simple words):** Now we make it beautiful. We build the final brain art and animations, the main screen, the sheets, and the plan page in the playful, colorful style, and make sure everything is pleasant and accessible on both phones.
- **Goal:** The intended look and feel on both phones, with every feature easy to find.
- **Depends on:** Phases 3–5 working end to end; the Phase 1 art direction; the answer to open question 1.
- **Deliverables:**
  - Final brain renderer:
    - fog drives the face; build-up drives the body
    - states and transitions
    - moments for "Break counted", "Focus counting", and block complete
    - paused, stale, and gathering looks
  - Theme tokens and typography; original cosmetics art (hats, colors, backgrounds)
  - Polished Home, sheets, plan page, and setup flow; haptics; final copy
  - Accessibility and performance passes
- **Tasks:**
  1. Theme tokens (color, type, spacing, radius, motion), playful but readable.
  2. Final brain renderer in Skia + Reanimated: map fog and build-up to parameters; keep frame time low.
  3. Transitions and celebration moments; reduced-motion versions.
  4. Home composition: brain stage, why line, metrics, card, focus button, expandable stats.
  5. Sheets: tracked apps, routines, cosmetics shop, settings, account, data, brain info (with the disclaimer).
  6. Plan page and setup flow styling.
  7. Cosmetics art and equip previews.
  8. Accessibility pass: screen-reader labels, text descriptions of states, contrast, large text, 44 pt targets.
  9. Performance pass: steady animation on both phones; profile Skia drawing.
  10. Review on both phones against a written checklist; iterate.
- **Files / modules / components affected:**
  - New or changed: `src/ui/{theme,brain,components}/**`, `src/features/{home,focus,plan,setup,sheets}/**`, `src/app/**/*.tsx`, `assets/{cosmetics,brain}/**`
- **Data model and API changes:** none expected, apart from cosmetics catalog entries.
- **Testing:**
  - Unit tests for the state-to-visual parameter mapping
  - Accessibility label tests
  - A manual visual checklist on both phones, including reduced motion and large text
  - Frame-rate profiling
- **Acceptance criteria:**
  - [ ] All five states are distinguishable without color or motion (shape plus text).
  - [ ] Animations stay smooth on both phones; reduced motion is fully respected.
  - [ ] Every feature is reachable from Home in two taps or fewer.
  - [ ] Large text and screen readers work across Home, sheets, and the plan page.
  - [ ] You sign off on the visual review.
- **Risks and mitigations:**
  - *Art quality:* time-boxed iterations on simple, expressive shapes; external assets only with clear licenses. Rive needs a custom build, so it would not work on the iPhone.
  - *Performance on the older phone:* drawing budget and simplified layers.
  - *Endless polishing:* a fixed checklist.
- **Estimated effort:** **L.** Aesthetics are a primary requirement, so this phase gets real time.

### Phase 7: Hardening and portfolio delivery

- **Summary (simple words):** We make it reliable and show it off. You use the app for real for two weeks, we fix what breaks, build the final Android app file, record a short demo, and write a README and résumé text that only claim what was measured.
- **Goal:** A stable release APK, a documented iPhone route, and a truthful demo and README.
- **Depends on:** Phase 6; a GitHub repository if you want the project public by then.
- **Deliverables:**
  - Signed release APK (your own keystore, stored outside the repository)
  - Two-week usage report
  - README with screenshots, architecture, setup, and limits
  - Demo video and résumé bullets (no in-app demo mode, by your choice)
  - Version tag `v1.0.0`
- **Tasks:**
  1. Two weeks of daily use with a short checklist (brain believable? reminders timely? sync fresh?).
  2. Fix the bugs found; rerun the full regression suite.
  3. Measure battery use during focus and over a normal day; record it.
  4. Release configuration: version and build numbers, release signing, a reproducible build command.
  5. End-to-end runs: fresh install, upgrade over the previous APK (data migration), offline, reboot, permission loss, account deletion.
  6. README and diagrams; final docs pass.
  7. Demo script and recording; résumé text limited to measured facts.
  8. Tag the release.
- **Files / modules / components affected:**
  - New or changed: `README.md`, `docs/**`, `app.json` (versions, signing), `.github/workflows/*`
- **Data model and API changes:** none planned. Any migration found necessary in this phase gets an upgrade test.
- **Testing:** the full automated suite, the manual end-to-end script on both phones, and the upgrade-install test.
- **Acceptance criteria:**
  - [ ] Every item in the definition of done (§4.3) holds.
  - [ ] No known blocking or data-loss bugs.
  - [ ] Every README and résumé claim matches a measurement or a test.
  - [ ] The demo video shows setup → tracking → focus → recovery → card → plan on real data.
- **Risks and mitigations:**
  - *A late scope push:* only fixes after the freeze.
  - *Expo Go updates and drops your SDK:* updates frozen; planned SDK upgrade windows.
  - *Losing the signing keystore:* back it up outside the repository.
- **Estimated effort:** **M.**

---

## 3. Cross-cutting concerns

### Security and authentication

- No account is required. The optional account uses Supabase email sign-in codes, and sessions are stored using the secure-storage pattern for Expo.
- Row-level security on every remote table (`user_id = auth.uid()`), tested with two accounts in Phase 4.
- Only the public anon key ships in the app. The service role key and the Groq key live in Edge Function secrets. `.env` is gitignored, and CI fails if secrets appear in the bundle.
- AI requests need opt-in, show a preview, and send only the minimum facts. They are rate-limited per user.
- Data collected is limited to app package, foreground intervals, and screen state; no content.

### Error handling and logging

- Domain functions return typed results. Platform and network errors map to user states (unavailable, stale, quota, offline) rather than crashes.
- Ingestion and sync are retry-safe, because every write is idempotent.
- A local log (a 2,000-entry ring buffer) is viewable and exportable from the debug screen. It is never uploaded and contains no content.
- No third-party analytics or crash reporting, which keeps the app private and free.

### Performance and scalability

- **Sizing:** for one user, scalability is about staying inside free tiers and the battery budget, not about servers.
- **Engine:** recomputes only from the last settled snapshot. Ingestion windows are bounded (watermark minus 2 hours).
- **SQLite:** indexes on `(device_id, start_at)` and `(local_date)`.
- **Battery:** the foreground service runs only during focus, and its polling interval is chosen from Phase 1 measurements.
- **Storage:** retention keeps the remote database far below 500 MB. AI calls are capped at 5 per day.

### Accessibility

- A text description of the brain's state is always available; color and motion are never the only signal.
- Reduced motion is honored throughout. Contrast meets WCAG AA for text, large text works, and touch targets are at least 44 pt.
- Screen-reader labels on every control, checked in Phase 6.

### Configuration and environments

- **Variants:** development (Android development build and Expo Go, with dev screens) and release (signed APK without dev screens).
- **Configuration:** `app.config.ts` reads `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Function secrets are set with the Supabase CLI.
- **Backend:** one Supabase project, with separate test accounts.
- **Engine parameters:** a versioned set in code (`condition-v2`). Snapshots record the version.

### CI/CD

- **CI:** GitHub Actions on every push runs type checks, lint, Jest (domain, repositories, sync contracts), `python design/condition_sim.py --check`, and the secret scan.
- **CD:** no deployment pipeline. Release APKs are built locally (or with EAS free cloud builds) by a documented command. Edge Functions and migrations are deployed with the Supabase CLI.

### Documentation

- `docs/` holds one source per topic: product, model, architecture, decisions, research. Device evidence goes in `docs/evidence/`.
- Every phase updates the affected docs in the same change. Decisions are recorded in DECISIONS.md when made.
- README.md is the entry point; it is rewritten for the portfolio in Phase 7.

### Deployment and rollback

- **APK:** each release APK has an increasing version code; keep the previous APK to reinstall if needed.
- **Local data:** SQLite migrations are forward-only and tested on upgrade. A backup is taken before migrating, so a failed migration restores it.
- **Server:** Supabase migrations are versioned in `supabase/migrations`. Destructive changes need a new migration, never an edit.
- **Model changes:** parameter changes are new versions that replay from retained data, so any version can be restored.

---

## 4. Wrap-up

### 4.1 Build order

```mermaid
flowchart LR
  P1["1 · Platform proof<br/>+ brain sketch"] --> P2["2 · Domain core<br/>+ calibration"]
  P2 --> P3["3 · Android core loop"]
  P3 --> P4["4 · Accounts, sync,<br/>iPhone"]
  P3 --> P5["5 · Insights, cards,<br/>AI plan"]
  P4 --> P5
  P1 -. art direction .-> P6
  P5 --> P6["6 · Frontend craft"]
  P6 --> P7["7 · Hardening<br/>+ delivery"]
```

The phases run in order. The brain sketch in Phase 1 feeds Phase 6. Calibration in Phase 2 is repeated with longer data during Phase 3.

### 4.2 Risk register

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Android signals are less reliable than assumed (events, screen state, shutdown) | Medium | High | Phase 1 proves each signal first; unproven signals become gaps or labeled limitations |
| R2 | Interruption reminders are late or killed by battery management | Medium | Medium | Foreground service plus exemption request; measured latency; best-effort wording |
| R3 | Scope is large for one person | High | High | Each phase gives a working, testable result; functional UI before polish; a fixed checklist in Phase 6 |
| R4 | Expo Go updates and drops the project's SDK | Medium | Medium | Freeze iPhone app updates; planned SDK upgrades |
| R5 | The brain art doesn't reach the aesthetic bar | Medium | High | Early sketch and decision (Phase 1); dedicated Phase 6; a clear art-approach choice |
| R6 | Sync bugs duplicate or lose data | Medium | High | Deterministic IDs, unique keys, contract tests, two-phone script |
| R7 | The game feels unfair or meaningless | Medium | Medium | Simulator plus real-data calibration; tuning recorded openly |
| R8 | Free tiers change or pause (Supabase, Groq) | Low–Medium | Medium | Local-first design; saved plans; provider interface; resume steps |
| R9 | Your main scrolling happens on the untracked iPhone | Low | High | Answered: Android is your main phone. iPhone usage stays labeled as untracked |
| R10 | Privacy slip (secrets or personal data in the repo or logs) | Low | High | Gitignored `.env`, CI secret scan, local-only logs, fixtures kept local unless anonymized |

### 4.3 Definition of done

- [ ] Every acceptance criterion in PRODUCT_SPEC.md §9 is met on your Android phone and iPhone.
- [ ] All seven phases' acceptance checklists are complete.
- [ ] The automated suite passes in CI, including simulator parity and the 22 model checks.
- [ ] Two weeks of real use show no known blocking or data-loss bugs.
- [ ] The release APK installs fresh and upgrades cleanly; the iPhone route is documented.
- [ ] Docs match the shipped behavior; DECISIONS.md records every tuning change.
- [ ] README, demo video, and résumé claims are backed by measurements or tests.

### 4.4 First step

Done on 11 October 2026: the project is scaffolded on Expo SDK 57, the native module and dev screens are built, and the Android debug build compiles on this PC.

Next, on your devices:

1. Check that your iPhone's Expo Go supports SDK 57, and turn off its automatic updates.
2. Enable USB debugging on the Android phone and run `npm run android`.
3. Work through [the evidence sheet](docs/evidence/phase1-android-signals.md) and pick an art direction.
