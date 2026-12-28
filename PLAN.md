# Brainrot: implementation plan

Status: **approved on 11 October 2026. All code for Phases 1–7 is built, hardened, and verified** (`npm run check`: 582 Jest app tests, 158 server/tool tests on real Postgres via PGlite, 30 Python simulator checks = 770 checks, 21/21 `expo-doctor`, 12/12 catalog links verified, Android/iOS/web bundles exported cleanly with zero secrets). Remaining items require your physical phones, external signing keystore, or live accounts: the Phase 1 device signals ([evidence sheet](docs/evidence/phase1-android-signals.md)), Phase 2 calibration on a real week of data, Phase 4 live Supabase + two-phone check ([script](docs/evidence/phase4-two-phones.md)), Phase 5 Groq model evaluation ([script](docs/evidence/phase5-live-checks.md)), Phase 6 visual sign-off ([checklist](docs/evidence/phase6-visual-review.md)), and the Phase 7 signed APK / two-week run / demo video ([checklist](docs/evidence/phase7-release-checklist.md)).

| Phase | Status |
|---|---|
| 1. Platform proof and brain design | Code done; brain design built and verified in Skia (awaiting your feedback); Android and iPhone device evidence pending |
| 2. Engine and domain logic | Built as Phase 3's prerequisite: normalizer, engine (parity-tested against the simulator), focus, rewards, insights. **Calibration pending** real data |
| 3. Android core loop | Built and verified on an emulator + automated tests: SQLite, ingestion, setup + Home gathering state, Home, focus with reminders, coins and shop, settings, local log viewer & export. Real-phone week of use pending |
| 4. Accounts, sync, and the iPhone experience | Built and tested on a real Postgres in the test run and an Android emulator. **Needs your Supabase project** for the live checks; the iPhone UI is untested on a device |
| 5. Insights, comparison cards, and the AI plan | Built and tested without live services (including per-activity card illustrations). **Needs your Groq key** to choose the model and see a real plan; the plan page's states are viewable with sample data at `/dev/plan` |
| 6. Frontend craft | Built and checked on the PC and an Android emulator (60 fps with 0.17% over-budget frames on the emulator; 200% text; reduced motion). Cosmetics are drawn on the brain. **Needs your sign-off** on both phones |
| 7. Hardening and portfolio delivery | **Code, release config (`1.0.0`), dev-screen release gating, pre-migration SQLite backup/restore, hardened CI, end-to-end regression suites, README, demo script, and résumé copy complete.** Signed APK build, two-week real-phone run, demo recording, and `v1.0.0` tag await your devices ([checklist](docs/evidence/phase7-release-checklist.md)) |

Sources this plan is built on:

- [PRODUCT_SPEC.md](docs/PRODUCT_SPEC.md): what we're building
- [CONDITION_MODEL.md](docs/CONDITION_MODEL.md): the brain's game rules and numbers
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): technical design, data model, interfaces
- [DECISIONS.md](docs/DECISIONS.md): what is decided, and by whom
- [RESEARCH.md](docs/RESEARCH.md): evidence behind the design
- [design/condition_sim.py](design/condition_sim.py): executable reference for the brain's logic (30 passing checks)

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

1. **Brain art:** drawn in code by the assistant. You asked the assistant to design it and to take your improvement notes later; the design is built (Phase 1) and waiting for your feedback.
2. **Main phone:** Android, so tracking sees the real habit.
3. **GitHub:** set up later. The CI workflow is ready for the first push.
4. **Demo mode:** not needed; the demo video is enough.

**Decided later, not blocking:**

- Brain design refinements (your feedback after reviewing it on the phones)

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

### Phase 1: Platform proof and brain design

- **Summary (simple words):** Before building features, we prove the risky parts work on your real phones. Can the Android app see which apps you use and when the screen is off? Can it notice a tracked app during focus quickly enough to remind you? Does the same project still open on the iPhone? At the same time, we design the brain's look so the art direction is settled early.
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
  - The brain companion: one drawn-in-code character that reacts to fog and build-up continuously, with idle animation, a recovery moment, and special states, reviewed on the phones through a dev-only screen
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
  12. Brain design: build the companion in code with the face driven by fog and the body by build-up, idle animation, a recovery moment, and the paused, stale, and gathering looks, plus a slider preview screen (dev only). Review on the iPhone and refine from your feedback.
  13. Write the evidence report. Update CONDITION_MODEL.md and ARCHITECTURE.md where the device disagrees: visit merge tolerance, shutdown handling, event retention, reminder promise.
- **Files / modules / components affected:**
  - New: `package.json`, `app.json`, `tsconfig.json`, `eslint.config.js`, `.prettierrc.json`, Jest config in `package.json`, `.github/workflows/ci.yml`, `AGENTS.md`, `CLAUDE.md`
  - New: `src/app/_layout.tsx`, `src/app/index.tsx` (placeholder), `src/app/dev/{usage,focus,background,brain}.tsx`
  - New: `modules/brainrot-usage/` (`BrainrotUsageModule.kt`, `UsageAccess.kt`, `FocusMonitorService.kt`, `FocusMonitorLog.kt`, manifest, TypeScript wrapper)
  - New: `src/platform/{usage,background,tracked}.ts`, `src/domain/usage/normalize.ts` with tests, `src/domain/catalog/catalog.ts`, `src/domain/condition/curve.ts`
  - New: `src/ui/brain/{types,geometry,palette,expression,posture,scene,motion,describe,svg,presets,useTweenedLook}.ts`, `src/ui/brain/{Brain,Brain.web,BrainSkia}.tsx`, `src/ui/{dev,RootStack}.tsx`, `tools/{brain-preview.ts,setup-web.mjs}`, `design/brain-design.html`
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
  - [ ] You have reviewed the brain design on the iPhone and Android and listed what to change.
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
  4. Port the simulator checks to Jest. Add parity tests against the fixtures (tolerance 1e-9) and fast-check properties: monotonicity, idempotency, order independence, gap freeze, no take-back.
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
  - [x] Every simulator check (30) passes in TypeScript; parity holds within 1e-9 on every fixture.
  - [ ] The normalizer reproduces every Phase 1 stopwatch case. *(Unit-tested on synthetic cases; the stopwatch cases need your phone.)*
  - [x] Decided examples pass: 25 − 5 tracked = 20 eligible; early end with 9 eligible → no credit; with 10 → credit.
  - [x] Replaying identical inputs creates no new grants; the coin cap holds. *(iPhone settlement arrives with Phase 4.)*
  - [ ] The calibration report is reviewed and the halving load is chosen. *(Needs a real week of data; H = 150 stays the working value.)*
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
  - Functional Home: the Phase 1 brain companion, condition, why line, today's stats, freshness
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
- **Status (11 October 2026):** built and verified on a fresh Android 16 emulator plus automated tests. The first real-phone week (task 11) and the Digital Wellbeing comparison are still to do.
  - **Built:** SQLite v1 with migrations, repositories, and services; incremental ingestion with retention; setup flow and Home's gathering-data state (finished in Phase 7); Home with the brain, state, why line, freshness, today's stats, and recent focus; focus routines, sessions, and reminders from the foreground service; coins and drawn cosmetics shop (Phase 6); settings, paused and limited states, clear history; local diagnostic log viewer and JSON export (`/dev/logs`, finished in Phase 7).
  - **Deviations:** see DECISIONS.md E24–E32 (incremental ingestion instead of re-querying a window, `blocks_json` instead of a `focus_block` table, one `setup` route).
- **Acceptance criteria:**
  - [x] A new user finishes setup and starts a focus session without an account. *(Emulator: welcome → name → usage access → apps → notifications → Home → session.)*
  - [ ] After a real day, tracked minutes are within ±5% of Android's Digital Wellbeing, with definition differences documented. *(Needs your phone and a day.)*
  - [x] Killing and reopening the app mid-session shows the correct remaining time. *(Emulator: force-stopped 25 s into a 12-minute block; the relaunch showed 11:02.)*
  - [x] Re-running ingestion over the same window changes nothing: no duplicate intervals, coins, or condition changes. *(Automated tests, including step-by-step equals one pass.)*
  - [x] Revoked access shows the paused state; timers, history, and cosmetics remain. *(Emulator: paused brain and warning card, coins and history kept; the missing time was stored as a gap; tracking resumed on re-grant.)*
  - [ ] Reminders arrive within the Phase 1 delay and respect the cooldown; tracked apps stay usable. *(Emulator: the reminder posted within 8 s of a tracked app opening, and block-done posted on schedule. The delay needs measuring on your phone.)*
  - [x] Coins are granted once per block, the cap holds, and purchases survive a restart. *(Emulator: 11 + 2 coins for one 12-minute block, balance kept after restarts; cap and purchases are covered by tests, since the cheapest item costs 40.)*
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
- **Status (11 October 2026):** built. The database side and the whole two-phone sync are tested against the real migration; the app is checked on an Android emulator (without a server configured, and with an unreachable one). It has not run against a live Supabase project, on an iPhone, or on real phones: that needs the project you create ([supabase/README.md](supabase/README.md)) and the [two-phone script](docs/evidence/phase4-two-phones.md).
  - **Built:** the migration with row-level security, last-writer-wins, insert-only coins, history reset, and retention; the `delete-account` function; email-code sign-in with a secure-store session; trigger-fed upload queue and cursor-based download; linking; the iPhone brain from Android's synced data with source, freshness, stale, and projected states; iPhone focus with settlement on coverage or after 24 hours; the one-active-session check and overlap resolution; history clearing, sign-out, and account deletion across phones; the Account sheet and the new Home states.
  - **Deviations:** see DECISIONS.md E33–E45 (a trigger-fed queue instead of repositories enqueuing; no `remote` usage adapter, the iPhone reads synced intervals; `tracked_app_change` and `focus_block` are not synced; plan tables wait for Phase 5; retention follows snapshots).
  - **Not verified:** a live project (email delivery, the deployed function, the free-plan limits in practice), the iPhone UI, and timing on real phones.
- **Acceptance criteria:**
  - [x] Without an account, both phones work locally and make no network calls. *(Tests: a guest queues nothing and never opens a connection. Emulator: no server configured shows no account section.)*
  - [x] After linking, the iPhone's condition matches Android's within 0.5 points for the same coverage time. *(Tests: equal to 1e-9, including after a week of retention.)*
  - [x] Freshness labels are correct; the stale state appears after 2 h without Android data. *(Tests of the data behind the labels; the iPhone screen is not yet seen on a device.)*
  - [x] Re-sending a batch creates no duplicates; coin balances match on both phones. *(Tests: replays, a purchase made on both phones, interrupted uploads.)*
  - [x] A second account cannot read or write your rows. *(Row-level security tests for every table, with two users and the anonymous role.)*
  - [ ] Deleting the account removes server data, and an offline phone cannot bring it back. *(Tested: the cascade, the function's decisions, and a stale phone that wipes instead of uploading. The deployed function needs your project.)*
  - [x] iPhone focus sessions are labeled timer-based and settle once. *(Tests: projected, waiting for Android, settled once, and the 24-hour fallback.)*
  - [ ] Live check on your project and both phones. *(Run the [two-phone script](docs/evidence/phase4-two-phones.md).)*
- **Risks and mitigations:**
  - *The free project pauses after a week of inactivity:* daily use; resume steps documented.
  - *Sync duplicates:* deterministic IDs, unique constraints, contract tests.
  - *Clock skew between phones:* server time for cursors; device time only for observations.
  - *Email limits on the free tier:* the built-in sender allows 2 emails an hour, to team members only. That covers signing in on two phones; the setup guide explains how to use your own sender. **Validate** on your project.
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
  - New: `src/domain/alternatives/{catalog.ts,estimate.ts,select.ts}`, `src/domain/coaching/{facts,plan-schema,verify,progress,sample}.ts`, `src/domain/insights/{rollup,windows,cardSource}.ts`
  - New: `src/services/{insights,plan,planError}.ts`, `src/state/plan.ts`, `src/data/repos/plans.ts`, `src/features/{plan,insights}/*`, `src/app/plan.tsx`, `src/app/dev/plan.tsx`
  - New: `supabase/functions/{generate-plan,_shared}/*`, `supabase/migrations/20261012000000_plan.sql`, `tools/{sync-shared,check-links,check-bundle,eval-plan}.ts`, `tools/eval/plan-eval.ts`
  - Changed: Home (stats card, comparison card, plan entry), Settings (AI plan), the local schema (v3) and sync tables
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
- **Status (12 October 2026):** built and checked without live services. Everything that does not need a Groq key or a Supabase project was run: 344 app tests, 154 server tests (the new migration on a real Postgres, the function with a pretend model, the model evaluation's scoring, the bundle scanner), the Android export scanned for secrets, all 12 catalog links fetched, and an Android emulator walk through Home, the Insights sheet, Settings, the real plan route, and the sample-data plan page. It has not run against Groq or a deployed function, on an iPhone, or on real phones.
  - **Built:** the Insights sheet; the comparison card with its assumptions sheet and rotation; the facts builder and its preview; the `generate-plan` function (auth, five a day, strict JSON schema, one retry, typed errors) and its generated shared copies; local schema 3 with synced plans and feedback; the plan page (gathering, intensity, opt-in, preview, draft, accept, edit, pause, resume, repeat, feedback, regenerate, offline and quota messages); a model evaluation harness with ten synthetic fact sets; link and bundle checkers.
  - **Deviations:** see DECISIONS.md E46–E56 (the catalog is TypeScript; the app, not the function, stores plans; "tracking began" comes from the first summary because intervals are pruned; the daily reminder is not built; the model choice is provisional until you run the evaluation).
  - **Not verified:** a real model's answers and speed, Groq's free-plan limits and card requirement, the deployed function, the iPhone and real-phone screens, and a full week of real data (the first real plan is a week away from the first day tracked).
- **Acceptance criteria:**
  - [x] Cards: one at a time, from observed duration only, approximations marked, verified links, none from missing data. *(Tests of selection, estimates, and the source rule; links fetched on 12 October 2026; the emulator shows no card with no observed time.)*
  - [x] No plan before 7 sufficiently observed days; a clear gathering state instead. *(Tests: 4 days is "gathering", a half-observed day is left out, nothing is sent; the gathering page is viewable in the preview.)*
  - [x] Facts in the plan match the app's calculations; invalid output is never shown. *(Tests: a wrong number, hash, intensity, activity, or wording is refused by the function and again by the app, and nothing is saved.)*
  - [x] Provider failure or quota exhaustion leaves the saved plan usable, with a clear message and no template fallback. *(Tests of every failure and its message; the saved plan is untouched; the offline and quota states are viewable in the preview. A real outage needs your project.)*
  - [x] The plan never changes settings or creates quotas. *(The plan has no field that could; the checks refuse quota, target, and blocking wording.)*
  - [x] The provider key is absent from the app bundle (checked in the build output). *(`npm run check:bundle` on the exported Android bundle; the scanner is tested against planted keys.)*
  - [ ] A real plan from Groq passes the checks, and the model is chosen. *(Run `npm run eval:plan` and the [live checks](docs/evidence/phase5-live-checks.md).)*
- **Risks and mitigations:**
  - *Free-tier limits or terms change:* a provider interface in the function; alternatives evaluated.
  - *Weak plans:* schema, examples, and review.
  - *Dead resource links:* link check before release; generic activities without links as a fallback.
- **Estimated effort:** **L.** Three features plus a server function and a model evaluation.

### Phase 6: Frontend craft

- **Summary (simple words):** Now we make it beautiful. We refine the brain from your feedback and build the main screen, the sheets, and the plan page in the playful, colorful style, and make sure everything is pleasant and accessible on both phones.
- **Goal:** The intended look and feel on both phones, with every feature easy to find.
- **Depends on:** Phases 3–5 working end to end; your feedback on the Phase 1 brain design.
- **Deliverables:**
  - The brain companion refined from your feedback. Phase 1 already built the drawing, the continuous face and body, idle animation, the recovery moment, and the paused, stale, and gathering looks; this phase tunes them and wires the moments to real events ("Break counted", "Focus counting", block complete)
  - Theme tokens and typography; original cosmetics art (hats, colors, backgrounds)
  - Polished Home, sheets, plan page, and setup flow; haptics; final copy
  - Accessibility and performance passes
- **Tasks:**
  1. Theme tokens (color, type, spacing, radius, motion), playful but readable.
  2. Refine the brain from your notes (colors, proportions, expressions, effects) in `palette.ts`, `expression.ts`, and `posture.ts`; keep frame time low.
  3. Trigger the recovery moment from real events; check reduced-motion behavior on both phones.
  4. Home composition: brain stage, why line, metrics, card, focus button, expandable stats.
  5. Sheets: tracked apps, routines, cosmetics shop, settings, account, data, brain info (with the disclaimer).
  6. Plan page and setup flow styling.
  7. Cosmetics art and equip previews.
  8. Accessibility pass: screen-reader labels, text descriptions of states, contrast, large text, 44 pt targets.
  9. Performance pass: steady animation on both phones; profile Skia drawing.
  10. Review on both phones against a written checklist; iterate.
- **Files / modules / components affected:**
  - Built as: `src/ui/{theme.ts,fonts.tsx,kit.tsx,brain/{cosmetics,cache}.ts}`, `src/domain/condition/moments.ts`, `src/platform/haptics.ts`, `src/features/{home,plan,setup,insights}/**` (with `HomeContent`, `PlanView`, and sample data), `src/app/dev/{home,plan}.tsx`, `assets/fonts/**`, `THIRD_PARTY_NOTICES.md`
- **Data model and API changes:** none expected, apart from cosmetics catalog entries.
- **Testing:**
  - Unit tests for the state-to-visual parameter mapping
  - Accessibility label tests
  - A manual visual checklist on both phones, including reduced motion and large text
  - Frame-rate profiling
- **Acceptance criteria:**
  - [x] All five states are distinguishable without color or motion (shape plus text). *(A test holds every pair of states to at least three channels you can see in grayscale, with five different titles and spoken descriptions; paused, stale, and gathering have their own badge shapes. Looked at on the emulator and in the browser.)*
  - [x] Reduced motion is fully respected. *(The phone's setting and "Keep the brain still" both give a still brain and no recovery hop; on the emulator, 0 frames drawn in 15 s.)*
  - [ ] Animations stay smooth on both phones. *(Smooth on the emulator: 60 fps, 0.17% over budget. Real phones are in the checklist.)*
  - [x] Every feature is reachable from Home in two taps or fewer. *(One tap: focus, shop, settings, insights, plan, the brain explanation. Two: account, tracked apps, new routine.)*
  - [x] Large text works across Home, sheets, and the plan page. *(Checked at the phone's largest size on the emulator, which found and fixed the stat tiles and the shop grid; the screens are also rendered in tests.)*
  - [ ] Screen readers work. *(Tests render the real screens and check every control's name, its 44-point target, headings, selected states, and announcements. TalkBack and VoiceOver by ear are in the checklist.)*
  - [ ] You sign off on the visual review.
- **Status (12 October 2026):** built. Checked with 552 app tests, 154 server tests, typecheck, lint, Expo doctor, Android and iOS exports scanned for secrets, a phone-sized browser, and an Android emulator (a temporary one, deleted afterwards). Not yet checked: the real phones, the iPhone, a real screen reader, and your eyes.
  - **Built:** design tokens, fonts, and icons (`src/ui/{theme,fonts,kit}`) with WCAG contrast held by a test; hats, colors, and rooms drawn on the brain, with try-on in the shop; moments tied to real events with a recovery hop, vibration, and announcement; Home, the sheets, the plan page, and setup restyled on the kit; content-and-container screens with sample-data design pages (`/dev/home`, `/dev/plan`); an image cache for the brain; accessibility tests that render the real screens; the written visual review ([sheet](docs/evidence/phase6-visual-review.md)).
  - **Measured on the emulator** (Pixel 6 profile, Android 16, host GPU; a real phone is the question in the checklist): idle on Home, 43% of frames over budget before the cache (median 44 ms, 214 missed vsyncs in 20 s) and 0.17% after (60 fps, none missed). With a hat, a color, and a room, 0.08%. Scrolling Home while the brain animates, 0.13%. With the phone's animations off, 0 frames in 15 s. On the software renderer before the cache the brain managed 7 frames a second, which is why the cache exists. The web renderer idled for more than 7 minutes with flat memory and no errors.
  - **Found by looking and testing, and fixed:** the Phase 3 palette failed WCAG AA in four places; the progress bar was invisible to screen readers; bare switches were 31 points tall on iPhone; a clock set earlier than a session's start crashed the focus panel; at 200% text the stat tiles cut "openings" into "openin / gs"; the focus banner repeated the line above it; the paused brain's backdrop stayed mint.
  - **Deviations:** see DECISIONS.md E57–E66. The brain refinement is limited to what the work needed (cosmetics, a neutral paused backdrop, the image cache), because there is no feedback yet on the Phase 1 design; the drawing itself (`palette.ts`, `expression.ts`, `posture.ts`) is unchanged. The Rive route was not taken. Components are not in `src/ui/components/` as first sketched but in one `kit.tsx`.
  - **Not verified:** real-phone smoothness and the oldest phone you own; TalkBack and VoiceOver by ear; iPhone rendering; vibration feel (the system log shows the app's vibrations at the right moments, but not how they feel); and the app with real accumulated data.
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
- **Status:** code, release pipeline, CI hardening, regression suites, and documentation are complete (582 Jest app tests, 158 server/tool tests, 30 simulator checks = 770 checks; 21/21 `expo-doctor`; 12/12 catalog links verified).
  - **Built:** Home's gathering-data state (DECISIONS E67); per-activity illustrations on comparison cards (E68); local 2,000-entry log viewer and JSON exporter at `/dev/logs` (E69); dev-screen release gating via `showDevTools()` and `src/app/dev/_layout.tsx` (E70); pre-migration SQLite backup and automatic restore on upgrade failure in `expoDb.ts` (E71); aligned `1.0.0` versioning across `package.json`, `app.json` (`android.versionCode: 1`, `ios.buildNumber: "1"`), and `modules/brainrot-usage`; `eas.json` APK build profiles; `npm run build:android:release` with `tools/android-release-signing.init.gradle` (AGP `finalizeDsl` signing with an external keystore); `npm run check:release`; full screen/sheet accessibility audit coverage; hardened GitHub Actions CI running `typecheck`, `lint`, Jest, `check:shared`, `check:release`, `test:server`, `sim:check`, and Android bundle secret scanning; Phase 7 local (`hardening.e2e.test.ts`) and two-phone Postgres (`tests/sync/hardening.test.ts`) end-to-end hardening suites; `docs/evidence/phase7-release-checklist.md` (signing guide, two-week usage/battery log, demo script, and strictly measured résumé copy); updated `README.md`.
  - **Pending physical devices & external keys:** signing and installing `app-release.apk` with your own external keystore, two-week real-phone usage & battery measurement, demo video recording, and tagging `v1.0.0` ([checklist](docs/evidence/phase7-release-checklist.md)).
- **Acceptance criteria:**
  - [ ] Every item in the definition of done (§4.3) holds. *(Automated suite, release checks, and docs done; physical-device checks await your phones.)*
  - [x] No known blocking or data-loss bugs. *(Verified across 770 automated checks including schema v1→v3 upgrade/rollback, reboot gaps, permission revoke/restore, offline conflict recovery, and stale-device deletion wipes.)*
  - [x] Every README and résumé claim matches a measurement or a test.
  - [ ] The demo video shows setup → tracking → focus → recovery → card → plan on real data. *(Shot-by-shot script ready in `docs/evidence/phase7-release-checklist.md`.)*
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
  P1["1 · Platform proof<br/>+ brain design"] --> P2["2 · Domain core<br/>+ calibration"]
  P2 --> P3["3 · Android core loop"]
  P3 --> P4["4 · Accounts, sync,<br/>iPhone"]
  P3 --> P5["5 · Insights, cards,<br/>AI plan"]
  P4 --> P5
  P1 -. brain design .-> P6
  P5 --> P6["6 · Frontend craft"]
  P6 --> P7["7 · Hardening<br/>+ delivery"]
```

The phases run in order. The brain design from Phase 1 is refined in Phase 6. Calibration in Phase 2 is repeated with longer data during Phase 3.

### 4.2 Risk register

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Android signals are less reliable than assumed (events, screen state, shutdown) | Medium | High | Phase 1 proves each signal first; unproven signals become gaps or labeled limitations |
| R2 | Interruption reminders are late or killed by battery management | Medium | Medium | Foreground service plus exemption request; measured latency; best-effort wording |
| R3 | Scope is large for one person | High | High | Each phase gives a working, testable result; functional UI before polish; a fixed checklist in Phase 6 |
| R4 | Expo Go updates and drops the project's SDK | Medium | Medium | Freeze iPhone app updates; planned SDK upgrades |
| R5 | The brain art doesn't reach the aesthetic bar | Medium | High | Brain designed and verified early (Phase 1) and refined from your feedback; dedicated Phase 6 |
| R6 | Sync bugs duplicate or lose data | Medium | High | Deterministic IDs, unique keys, contract tests, two-phone script |
| R7 | The game feels unfair or meaningless | Medium | Medium | Simulator plus real-data calibration; tuning recorded openly |
| R8 | Free tiers change or pause (Supabase, Groq) | Low–Medium | Medium | Local-first design; saved plans; provider interface; resume steps |
| R9 | Your main scrolling happens on the untracked iPhone | Low | High | Answered: Android is your main phone. iPhone usage stays labeled as untracked |
| R10 | Privacy slip (secrets or personal data in the repo or logs) | Low | High | Gitignored `.env`, CI secret scan, local-only logs, fixtures kept local unless anonymized |

### 4.3 Definition of done

- [ ] Every acceptance criterion in PRODUCT_SPEC.md §9 is met on your Android phone and iPhone.
- [ ] All seven phases' acceptance checklists are complete.
- [ ] The automated suite passes in CI, including simulator parity and the 30 model checks.
- [ ] Two weeks of real use show no known blocking or data-loss bugs.
- [ ] The release APK installs fresh and upgrades cleanly; the iPhone route is documented.
- [ ] Docs match the shipped behavior; DECISIONS.md records every tuning change.
- [ ] README, demo video, and résumé claims are backed by measurements or tests.

### 4.4 First step

Done on 11 October 2026: the project is scaffolded on Expo SDK 57, the native module and dev screens are built, and the Android debug build compiles on this PC.

Next, on your devices:

1. Check that your iPhone's Expo Go supports SDK 57, and turn off its automatic updates.
2. Enable USB debugging on the Android phone and run `npm run android`.
3. Work through [the evidence sheet](docs/evidence/phase1-android-signals.md), look at the brain on both phones, and tell me what to change.
