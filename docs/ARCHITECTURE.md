# Architecture

Technical design, 11 October 2026. Versions were pinned at scaffold in Phase 1: Expo SDK 57, React Native 0.86, React 19.2, TypeScript 6, Expo Router 57, React Native Skia 2.6, Reanimated 4.5, and Jest 29 with `jest-expo`. `package.json` is the exact record. Items marked **validate** stay open until the named phase confirms them on a real device or service.

## 1. Overview

```mermaid
flowchart LR
  subgraph Android["Android phone: installed APK"]
    NM["Native module (Kotlin)<br/>usage access · events · app list<br/>focus monitor service"]
    APP_A["Shared TypeScript app<br/>domain · SQLite · UI"]
    NM --> APP_A
  end
  subgraph iPhone["iPhone: Expo Go"]
    APP_I["Same TypeScript app<br/>no native module · remote usage adapter"]
  end
  subgraph Supabase["Supabase Free"]
    AUTH["Auth (email code)"]
    DB[("Postgres + row-level security")]
    FN["Edge Functions<br/>generate-plan · delete-account"]
  end
  GROQ["Groq API (free tier)"]
  APP_A <-->|"sync: outbox push, cursor pull"| DB
  APP_I <-->|sync| DB
  APP_A --> AUTH
  APP_I --> AUTH
  APP_A -->|plan request| FN
  APP_I -->|plan request| FN
  FN --> GROQ
```

- **One codebase.** Android runs it as an installed APK that includes the native module. The iPhone runs the same JavaScript in Expo Go, where the native module is absent and the app reads synced Android data instead.
- **Local first.** Everything works offline on the device. The network adds backup, sync, the iPhone view, and new AI plans.
- **Deterministic core.** Condition, rewards, and every fact given to the AI are computed by pure TypeScript functions. The AI never computes scores or takes actions.

## 2. Platform constraints

| Constraint | Consequence | Source |
|---|---|---|
| Expo Go has a fixed set of native libraries and can't load custom native code | iPhone cannot track apps; Android needs its own build (APK) with the native module | [Expo Go FAQ](https://docs.expo.dev/develop/development-builds/faq/) |
| App Store Expo Go supports only the current Expo SDK | The project is pinned to SDK 57, the current stable release. Turn off automatic App Store updates on the iPhone and upgrade the SDK deliberately | Expo SDK policy; **validate** on the iPhone in Phase 1 |
| Android usage data needs the special "usage access" permission, granted in Settings | Setup sends you to Settings and verifies the result; denial leads to limited mode | [UsageStatsManager](https://developer.android.com/reference/android/app/usage/UsageStatsManager) |
| `UsageEvents` exposes per-activity resume/pause, screen interactive/non-interactive, keyguard, and shutdown/startup events (Android 9–10+) | Visits are built per package, not per activity; screen events give phone rest. Assumes Android 10 or newer: **validate** your phone's version | [UsageEvents.Event](https://developer.android.com/reference/android/app/usage/UsageEvents.Event) |
| The `DEVICE_SHUTDOWN` timestamp is the last time the usage data was saved; `DEVICE_STARTUP` can also mean a runtime restart | A shutdown-to-startup interval is a gap until proven otherwise | Same source |
| Historical event queries are not real-time callbacks, and the OS keeps events only for a limited time | Ingestion runs on app open, periodically, and at focus end; retention window: **validate** in Phase 1 | Same source |
| Periodic background work has a 15-minute minimum and can be deferred | Background jobs only reconcile data. Timely focus reminders need a separate foreground service | [Android background work](https://developer.android.com/develop/background-work/background-tasks/persistent/getting-started/define-work) |
| Android 14+ requires a declared foreground-service type; Android 13+ requires the notification permission | The focus monitor declares a type (`specialUse` is the candidate) and asks for notification permission in setup; **validate** in Phase 1 | Android platform documentation |
| Package visibility filtering on Android 11+ | Catalog matching uses `<queries>` entries; adding any installed app uses `QUERY_ALL_PACKAGES`, acceptable for a sideloaded APK | [Package visibility](https://developer.android.com/training/package-visibility) |
| Supabase Free: 500 MB database; projects pause after a week of inactivity; no automatic backups | Daily use keeps it active; retention keeps data small; resume steps documented | [Supabase pricing](https://supabase.com/pricing) |
| Free AI tiers have quotas and data terms | Groq runs the plan writer. Read on 12 October 2026: requests are not retained by default, logs for abuse checks last up to 30 days in the US, and the free plan's token limit is small (8K a minute for the gpt-oss models). So the app sends only counts, minutes, and display names after an opt-in, caps plans at 5 a day, and keeps the answer under 3,000 tokens (DECISIONS E51). Gemini's unpaid terms don't fit real usage data | [Groq limits](https://console.groq.com/docs/rate-limits), [Groq data](https://console.groq.com/docs/your-data), [Gemini terms](https://ai.google.dev/gemini-api/terms) |

## 3. Technology choices

| Area | Choice | Reason |
|---|---|---|
| App | Expo (React Native) + TypeScript (strict) | Your preference. One codebase for both phones; Expo Go needs no Mac |
| Navigation | Expo Router | File-based; only Home, Plan, setup, and dev routes are needed |
| Native Android code | Local Expo module in Kotlin (Expo Modules API) | Smallest path to UsageStatsManager and a foreground service; loaded with `requireOptionalNativeModule`, so iPhone builds simply see it as absent |
| Local storage | `expo-sqlite` | Included in Expo Go; transactions and indexes for the event ledger |
| UI state | Zustand | Small; domain truth stays in SQLite and pure functions |
| Animation | `react-native-reanimated` + `@shopify/react-native-skia` | Both work in Expo Go; continuous, parameter-driven brain rendering |
| Type and icons | Nunito and Material Symbols (filled), bundled in `assets/fonts/`, loaded with `expo-font`; icons are drawn from the font by name | One friendly face and one icon style with no native module, so the same code runs in Expo Go and the APK (DECISIONS E58) |
| Haptics | `expo-haptics` behind `src/platform/haptics.ts` | Works in Expo Go; an Android build without the module just stays quiet (E61) |
| Notifications | `expo-notifications` (local); native notifications from the focus service | Completion and plan reminders from JavaScript; interruption reminders from Kotlin, which runs in the background |
| Background reconciliation | `expo-background-task` (WorkManager), or native WorkManager if Phase 1 shows it's needed | Periodic ingestion and sync |
| Accounts, sync, server | Supabase Free: Auth (emailed one-time code), Postgres with row-level security, Edge Functions; `@supabase/supabase-js` in the app | Free tier, SQL, per-row ownership rules, server-side secrets |
| Session storage | `expo-secure-store` (iOS Keychain, Android Keystore), chunked | The session is a few kilobytes, more than one secure-store entry should hold |
| AI | Groq free tier with structured JSON output, called only from an Edge Function | Free, fast, schema-constrained output; key never ships in the app |
| Validation | zod | One schema for plan facts and outputs on the device and the server |
| Tests | Jest (`jest-expo`) + fast-check; `@testing-library/react-native` renders the real screens for the accessibility tests; Node SQLite for repository tests. Node's test runner with PGlite (Postgres in WebAssembly) for the Supabase migration and two-phone sync | Property tests for the engine; no device and no Docker needed. PGlite needs a Node flag that Jest does not set, so those tests run under `node --test` (`npm run test:server`) |
| Reference model | `design/condition_sim.py` | Executable spec and parity oracle for the TypeScript engine |
| CI | GitHub Actions | Free; runs type checks, lint, Jest, `check:shared`, `check:release`, server/sync PGlite tests, simulator checks, and Android bundle secret scanning |

## 4. Code layout

```
modules/brainrot-usage/     Local Expo module (Kotlin, Android only): usage access, events, app list, focus monitor
src/
  app/                      Expo Router routes: index (Home), setup, plan, dev/* (measurement, log viewer, and sample-data preview pages; gated out of release builds by dev/_layout.tsx)
  domain/                   Pure TypeScript, no React Native imports
    usage/                  Raw events → intervals (incremental normalizer), visits, openings, coverage
    condition/              Curve, the two-load engine (condition-v2), "why" lines, and the moments Home calls out
    catalog/                Tracked-app catalog and matching
    focus/                  Routines, session state machine, settlement
    rewards/                Coin rules and ledger math
    insights/               Daily and weekly aggregates
    alternatives/           Comparison-card catalog, estimates, selection
    coaching/               Plan facts builder and plan schema (zod)
  platform/                 Adapters: usage (native module door), runtime (builds the services' dependencies), env (dev-tools release gating), permissions, haptics (lazy, degrades when the native module is absent), background job (background.android.ts real, background.ts stub)
  data/                     Db interface, expo-sqlite (with pre-migration backup/restore) and node:sqlite adapters, migrations, repositories (basics, usage, focus, rewards, sync, plans)
  services/                 Use cases on injected dependencies: ingest, condition, retention, focus, home, setup, account, sync, insights, plan
  state/                    Two zustand stores: Home data and actions (src/state/app.ts), and the plan page (src/state/plan.ts)
  sync/                     Table definitions, push, pull, one sync round; the Supabase remote, account port, and secure storage
  lib/                      Small shared helpers (IDs, local diagnostic log filtering and JSON export formatting)
  features/                 home, setup, apps, account, insights, plan: screens and sheets (PlanView is pure; PlanScreen binds it)
  ui/                       theme (design tokens and the contrast math), fonts (loads Nunito and the icon font), kit (components built on the tokens), Brain companion (see below), format, hooks, dev kit (the measurement pages), shared stack
    brain/                  types, geometry, palette, expression, posture → scene (layered paths); cosmetics (hats, tints, rooms); Brain/BrainSkia (Skia + Reanimated), Brain.web (WithSkiaWeb), motion (worklets), svg (previews)
supabase/
  migrations/               SQL schema and row-level security policies
  functions/                delete-account and generate-plan (handler.ts holds the tested logic; index.ts is the Deno entry); _shared (generated copies of the catalog, plan schema, and plan checks)
  templates/                The sign-in email (shows the 6-digit code)
  README.md                 One-time setup of the Supabase project
tools/                      brain-preview.ts (writes design/brain-design.html), setup-web.mjs (copies CanvasKit for the web preview), sync-shared.ts (the function's copies), check-links.ts, check-bundle.ts (no secrets in a build), check-release.ts (version/signing/gitignore invariants), build-android-release.mjs (signed local APK build), eval-plan.ts (model evaluation; the scoring is in eval/)
design/                     condition_sim.py (reference simulator), brain-design.html (generated)
tests/                      sync/: the migration, row-level security, two-phone sync, and Phase 7 hardening tests (Node test runner + PGlite); plan/: the generate-plan function, the model provider, the shared copies, and the evaluation scoring; tools/: bundle and release checks; fixtures/: simulator parity fixtures
docs/                       Product, model, architecture, decisions, research, evidence/
```

Rule: `src/domain` imports nothing from React Native, Expo, SQLite, or the network. Everything else depends inward on it.

## 5. Modules and boundaries

| Module | Responsibility | Depends on |
|---|---|---|
| persistence (`src/data`) | Schema, migrations, repositories, outbox, stable IDs | — |
| preferences | Settings, routines, notification and accessibility choices | persistence |
| catalog | Suggested apps, matching to installed apps, selection history | preferences |
| usage | Native observations (Android) or synced observations (iPhone); normalization; coverage | persistence, catalog |
| focus | Session lifecycle, timestamps, eligible minutes, settlement | persistence, usage |
| condition | Engine projection, snapshots, explanations, forecasts | usage, focus |
| rewards | Coin grants and purchases, applied once | focus, persistence |
| insights | Daily and weekly summaries with coverage | usage, focus |
| alternatives | Card catalog, estimates, selection | insights |
| reminders | Interruption reminders (native), completion and plan notifications, cooldowns | usage, focus, preferences |
| identity | Optional account and session storage | persistence |
| sync | Upload and download of owned records; linking; deletion | identity, persistence |
| coaching | Facts, preview, plan requests, validation, cached plans | identity, insights, alternatives |
| shell / ui | Home, plan page, sheets, brain renderer | all product modules |

Boundary rules:

- Raw Android events never leave the usage module. Other modules see normalized intervals, visits, and coverage.
- Usage and focus read local records only and never call sync. Sync moves records between the local store and the server, so there is no dependency cycle and offline operation is preserved.
- The Android native module is imported only through `requireOptionalNativeModule`. On the iPhone there is no usage adapter: `usageDevice()` points at the Android phone whose synced intervals feed the brain, or at nothing (no account).
- Rewards use deterministic keys (session, block, kind) protected by unique constraints. Retrying a grant is a no-op.
- The AI endpoint receives facts and returns a plan checked against the facts and the product's rules. It writes nothing but its own request log: the app saves the plan, and a plan cannot change scores, settings, or quotas (it has no field that could).

### 5.1 Services layer

`src/services` holds the use cases and takes one `Deps` object: the database (`Db`), the device ID, a `UsageSource` (the native module on Android, absent elsewhere), a `FocusMonitor`, a clock, this install's platform and name, and an `AccountPort` (Supabase in the app, null when no server is configured). `src/platform/runtime.ts` builds the real `Deps` (expo-sqlite and the native module). Tests build the same services on `node:sqlite` with fakes, so restarts, replays, gaps, and coin rules are exercised without a phone.

| Service | Responsibility |
|---|---|
| `ingest` | Reads new events, normalizes, appends intervals, updates summaries and the cursor, in one exclusive transaction |
| `condition` | Builds the engine from stored intervals and sessions; reads the current brain |
| `retention` | Prunes old intervals after saving a settled snapshot |
| `focus` | Starts and ends sessions, reconciles the active session, settles rewards once |
| `home` | Assembles everything Home shows |
| `setup` | First-run setup, tracked-app changes, preferences, routines, shop, clearing history |
| `devices` | Which device's observations drive the brain (this one, or the account's Android phone) and what each device is called |
| `account` | Request a sign-in code, link this phone, sign out, delete the account |
| `accountData` | Forget the account on this phone (after deletion, or when the server says it is gone) |
| `sync` | Runs one sync round for a linked phone; does nothing for a guest |

### 5.2 The UI layer

- **Tokens** (`src/ui/theme.ts`): colors, the type scale, spacing, radii, elevation, motion, and the icon names, as plain data with the WCAG contrast math beside them. `TEXT_PAIRS` and `LARGE_PAIRS` list every text and graphic color pairing the app uses, and `src/ui/__tests__/theme.test.ts` holds them to 4.5:1 and 3:1.
- **Kit** (`src/ui/kit.tsx`): `Text` (turns a style's `fontWeight` into the right Nunito file, and caps growth with the phone's text size), `Icon`/`IconButton`, `Card`, `Button`, `Chip`, `Pill`, `SwitchRow`, `Sheet`, and the rest. Screens compose these and never define their own colors or fonts. `FontGate` (`src/ui/fonts.tsx`) holds the splash screen until the fonts are loaded and tells `Text` and `Icon` whether they are, so a font failure degrades to the system font instead of breaking.
- **Content and container.** `HomeContent` and `PlanView` take everything they show as props and call callbacks; `HomeScreen` and `PlanScreen` bind them to the zustand stores, the sheets, and navigation. `sampleHome.ts` and `samplePlan.ts` build every state with labelled sample data for the `/dev/home` and `/dev/plan` design pages and for the tests.
- **Dressing the brain.** `brainScene(look, condition, mode, cosmetics)` takes the equipped ids. `src/ui/brain/cosmetics.ts` re-tints the palette (`tintPalette`), adds hat layers through the same posture mapping as the head (`hatLayers`, role `hat`), and returns room layers (`scene.room`) that the Skia renderer draws outside the breathing group, with a wash of the condition's backdrop on top. Room shapes are built once per id, because the scene is rebuilt on every frame of a transition. **Caching** (`src/ui/brain/cache.ts`, `BrainSkia.tsx`): `planRuns` splits the scene into runs of static layers and single animated layers in drawing order; once the look has settled, `useRasterized` draws each static run (and the room) to a bitmap with Skia's `drawAsImage`, keyed by the rounded look, mode, tint, size, and pixel ratio, and the renderer draws the bitmap in place of the vector layers. Animated layers (arms, eyes, hat, weather) stay vector. Any failure, or a look in transition, falls back to the vector drawing. The shop previews by passing a different `cosmetics` object to a second `Brain`; nothing is written until a purchase.
- **Moments** (`src/domain/condition/moments.ts`, `MomentBanner`): `deriveMoment` turns the live brain, the running session, and the engine's break facts into at most one moment with a stable key; the store's `noteMoment(key)` plays the recovery hop, the vibration, and the screen-reader announcement once per key. It returns nothing for a paused or stale brain.
- **Tests that render screens** use `@testing-library/react-native` with the Skia brain replaced by a stand-in carrying the same spoken description (`src/ui/__tests__/brainMock.tsx`) and the clock fixed to the samples' time. `auditControls()` (`src/ui/__tests__/a11y.tsx`) checks that every control has a name and declares at least a 44-point target.

## 6. Data model

Times are stored as UTC epoch milliseconds. A local date (`YYYY-MM-DD`) is stored only where a local day matters: daily summaries and the coin cap. IDs are client-generated UUIDs. Observation IDs are deterministic hashes of (device, start, kind), so re-ingesting the same data produces the same rows.

### 6.1 Local SQLite (schema v3)

| Table | Key columns | Notes |
|---|---|---|
| `meta` | key, value | This device's ID, flags (`sync_enabled`, `sync_suppress`), account and sync bookkeeping |
| `preference` | key, value_json, updated_at | `name`, `reminders`, `motion`, `aiSharing` (off by default), and `coachIntensity` sync; `onboarded` stays on the device |
| `tracked_app_change` | id, package, action (add/remove), effective_at, source | Selection history, applied from `effective_at` onward. Device-local: only the tracking device needs it |
| `ingest_cursor` | device_id, queried_until, state_json, updated_at | The ingestion watermark (also the freshness label) and the normalizer state carried between runs |
| `usage_interval` | device_id, start_at (key), end_at, kind (use/untracked/rest/gap), package | Normalized observations of one device. Visits and openings are derived from this list (`package@firstStart`), not stored. Kept from the newest snapshot on |
| `daily_summary` | device_id, local_date, package, active_ms, visits, openings, covered_ms | Kept 90 days; the `*` package row is the tracked-group total |
| `focus_routine` | id, name, work_min, short_break_min, long_break_min, blocks, long_break_every, created_at, updated_at, deleted | Saved custom routines (built-in ones live in code). `deleted` is a tombstone |
| `focus_session` | id, device_id, routine_json, intention, started_at, blocks_json, breaks_json, ended_at, end_reason, basis (observed/timer), settled_at, focus_ms | `basis = timer` for iPhone sessions. The planned blocks and breaks are stored with the session, so later routine edits never change history. Holds sessions from every device. `focus_ms` is the time away from tracked apps, set when the session settles (null for sessions settled before schema 3, which insights leave out) |
| `reward_grant` | id = `session:block:kind`, session_id, block_idx, kind (focus/completion), coins, local_date, basis, granted_at | Unique ID makes grants idempotent |
| `purchase` | item_id (key), price, purchased_at | Balance = sum of grants − sum of purchases |
| `equipped` | slot, item_id, updated_at, deleted | Last writer wins; taking an item off is a tombstone |
| `condition_snapshot` | device_id, at, engine_version, fog, buildup | A device's settled state at an instant. The newest one is where its timeline starts. A cache, never the source of truth |
| `device` | id, platform, name, covered_until, history_epoch, updated_at | Every device of the account, including this one |
| `outbox` | seq, tbl, pk (unique together) | Rows waiting to upload, one entry per row. Filled by triggers |
| `sync_cursor` | tbl, pulled_until | Per table, the server `updated_at` (raw text) of the newest row pulled |
| `plan` | id, created_at, intensity, facts_hash, facts_json, plan_json, model, status (draft/active/paused/archived), accepted_at, paused_at, updated_at | The plan as shown (with the user's edits) and the exact facts it was made from. One plan is active or paused at a time. Syncs, last writer wins |
| `plan_feedback` | id = `plan:day`, plan_id, day (1–7), rating (useful/too_hard), note (unused), updated_at | One changeable rating per plan day. Syncs, last writer wins |
| `log_entry` | id, at, level, area, message, data_json | Local ring buffer of 2,000 rows; never uploaded |

**What the triggers do.** After every insert or update on a synced table, a trigger replaces the row's `outbox` entry, but only when all of these hold: the device is linked (`meta.sync_enabled = 1`), no pulled row is being applied (`meta.sync_suppress` is not 1), and, for observations, sessions, and snapshots, the row belongs to this device. A guest therefore queues nothing, and nothing a phone downloads is sent back. The trigger deletes the old entry and inserts a new one instead of using `INSERT OR REPLACE`: SQLite lets the statement that fired a trigger override the trigger's conflict policy, which turned a repeated upsert into a UNIQUE error. Linking queues every owned row once (`enqueueAll`); a test checks it matches what the triggers would have queued.

### 6.2 Remote Postgres (Supabase)

Two migrations: `supabase/migrations/20261011000000_sync.sql` (accounts and sync) and `20261012000000_plan.sql` (the plan tables, `ai_request`, and `focus_session.focus_ms`). Every table has `user_id uuid default auth.uid() references auth.users on delete cascade`, a server-set `updated_at` (the pull cursor), and row-level security.

| Table | Key | Writers and conflict rule |
|---|---|---|
| `device` | user, id | The device itself. Last writer wins by `client_updated_at` |
| `preference` | user, key | Any device. Last writer wins |
| `focus_routine`, `equipped` | user, id / slot | Any device. Last writer wins; `deleted` is a tombstone, purged after 30 days |
| `plan`, `plan_feedback` | user, id | Any device. Last writer wins by `client_updated_at` (the same trigger as settings). Archived plans are history, not deleted |
| `ai_request` | uuid | Server only: row-level security on, and no policy and no privilege for clients. The `generate-plan` function (service role) writes a `pending` row before calling the model and sets its outcome after |
| `usage_interval`, `daily_summary`, `condition_snapshot`, `focus_session` | user, device, … | One device writes its own rows. Plain upsert |
| `reward_grant`, `purchase` | user, id / item | Insert-only: clients can add and read, never change or delete. The first row for a key wins |

- **Row-level security:** `user_id = (select auth.uid())` for every operation on the mutable and observation tables; select and insert only on coins and purchases (and the privileges are revoked down to match). The anonymous role has nothing.
- **Last-writer-wins in the database:** a trigger returns NULL for an update whose `client_updated_at` is older than the stored row, which skips it even inside `INSERT … ON CONFLICT DO UPDATE`. Replays and reordering are therefore harmless, and a skipped write does not move the cursor.
- **Functions** (security invoker, so row-level security limits them to the caller's rows): `reset_device_history(device, epoch)` clears one device's observations and sessions and raises its history epoch; `prune_account_data(now)` drops intervals before a device's newest snapshot, superseded snapshots, summaries older than 90 days, and old tombstones.
- **Not synced:** `tracked_app_change` (device-local) and `focus_block` (blocks live in the session's JSON).
- **Edge Function** `delete-account`: verifies the caller's token with the auth server, then deletes that auth user; the cascade removes every row (plans and the request log included).
- **Edge Function** `generate-plan`: see 6.3 and the AI plan flow in section 7.

### 6.3 Interfaces

```ts
// modules/brainrot-usage: Android only; null on the iPhone (requireOptionalNativeModule). As built in Phase 1.
interface BrainrotUsageModule {
  getUsageAccess(): 'granted' | 'denied';
  openUsageAccessSettings(): void;
  // Columns, not objects: a day can hold thousands of events. includeAll adds non-essential types.
  queryEvents(fromMs: number, toMs: number, includeAll: boolean): Promise<{
    packageNames: string[]; classNames: string[]; types: string[]; timestamps: number[] }>;
  listLaunchableApps(): Promise<{ packageName: string; label: string }[]>;
  getDeviceInfo(): { manufacturer: string; model: string; sdkInt: number; release: string; packageName: string };
  isIgnoringBatteryOptimizations(): boolean;
  requestIgnoreBatteryOptimizations(): void;
  // windows = [start0, end0, start1, end1, …]: reminders fire only inside these work windows. The service also
  // posts block-done, break-over, and session-done notifications itself and stays alive until untilMs.
  startFocusMonitor(cfg: { sessionId: string; packages: string[]; windows: number[]; untilMs: number;
                           cooldownMs: number; pollMs: number; remind: boolean; messages: string[];
                           blockDoneText: string; breakOverText: string; sessionDoneText: string }): void;
  stopFocusMonitor(): void;
  isFocusMonitorRunning(): boolean;
  getFocusMonitorLog(): Promise<FocusMonitorLogEntry[]>; // timestamped start, reminder, cooldown, stop
  clearFocusMonitorLog(): void;
  // event 'onFocusInterruption' { sessionId, packageName, eventAt, detectedAt, postedAt, delivered }
}

// src/domain/condition
interface EngineInput { intervals: ObservationInterval[]; sessions: FocusSessionRecord[]; params: EngineParams }
function projectState(input: EngineInput, atMs: number, from?: Snapshot): { fog: number; buildup: number };
function settledSnapshots(input: EngineInput, everyMs: number): Snapshot[];
function condition(load: number, params: EngineParams): number;

// src/sync/types.ts: what sync needs from the server. Supabase in the app; a Postgres in this process in the tests.
interface Remote {
  readonly userId: string;
  upsert(table: SyncTableName, rows: RemoteRow[], mode: 'merge' | 'ignore'): Promise<void>;
  pull(table: SyncTableName, since: string | null, limit: number): Promise<RemoteRow[]>; // updated_at >= since, oldest first
  resetHistory(deviceId: string, epoch: number): Promise<void>;
  prune(nowMs: number): Promise<void>;
}

// src/services/types.ts: the account behind sync.
interface AccountPort {
  readonly configured: boolean; // false: no server in this build, so nothing touches the network
  session(): Promise<AccountSession | null>;
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<AccountSession>;
  signOut(): Promise<void>; // this device only
  deleteAccount(): Promise<void>; // the Edge Function
  remote(): Promise<Remote | null>; // null when signed out; throws account-gone when the user no longer exists
  generatePlan(request: PlanRequest): Promise<unknown>; // the function's plan, unchecked; throws PlanError
}
```

Edge Functions (authenticated with the user's token):

- **`POST /functions/v1/generate-plan`:**
  - Body: `{ facts: PlanFactsV1, intensity }`.
  - Response: `{ plan: PlanV1 }`, or `{ error, … }` with one of `invalid_request` (400), `unauthorized` (401), `insufficient_history` (422), `quota_exceeded` (429, with `retryAfterSeconds`), `invalid_output` (502), or `provider_unavailable` (503).
  - Limit: 5 requests per user in any rolling 24 hours, every attempt counted (`ai_request`).
  - Secrets: `GROQ_API_KEY` (required) and `GROQ_MODEL` (optional). The key exists nowhere else.
- **`POST /functions/v1/delete-account`:** deletes all of the user's rows and the auth user, using the service role. Called after a confirmation on the device.

`PlanV1` is `{ version: 1, summary, days: [{ day, action, activity: { id, minutes }, why, cites: FactKey[], easierFallback, edited? }] × 7, intensity, generatedAt, model, factsHash }`. The model returns only `summary` and `days` (`PlanDraft`); `edited` is set by the app when the user changes a day. `activity.id` is an id from the shared catalog, and `cites` name facts whose values the app prints from its own `PlanFactsV1`. One zod schema (`src/domain/coaching/plan-schema.ts`) serves the device and, through a generated copy, the function.

## 7. Key flows

1. **Android ingestion.** Runs on app open, on the periodic job, and at focus end.
   1. Query events from the cursor to now. If access is denied, or the app was away longer than Android keeps events, record a gap instead.
   2. Normalize them with the selection history and the normalizer state saved at the last run.
   3. In one exclusive transaction, append the new intervals (merging a continuing one), refresh daily summaries, and save the cursor with the new normalizer state.
   4. Prune old intervals, saving a settled snapshot first.
   5. The triggers queue the new and changed rows for upload when the phone is linked.
2. **Focus on Android.**
   1. Starting a session persists it and its blocks, then starts the foreground monitor with the tracked packages, the work windows, and the notification texts.
   2. The monitor polls usage events every few seconds (interval **validated** in Phase 1). When a tracked app comes to the foreground inside a work window, it posts one reminder per episode, honoring the cooldown. It also posts the block-done, break-over, and session-done notifications on schedule, even if the app was killed.
   3. When the app opens or the job runs after the planned end, or the user ends the session, the app stops the monitor, ingests, settles eligible minutes, and grants coins once. The changes are queued for upload like any other.
3. **Sync round** (when the app opens or refreshes, after a change, and from the background job; skipped for a guest).
   1. If a history clear is pending, tell the server first (`reset_device_history`), so old rows cannot return.
   2. Refresh this device's row (platform, name, how far its observations reach) and upload it if it changed.
   3. Upload the queue table by table in batches of 500, upserting by the table's key. Entries leave the queue only after the server accepted them.
   4. Pull the devices, then each table, from its cursor minus 5 seconds (a row can become visible just after a newer one), 500 rows at a time. Applying a row twice changes nothing. If another device's history epoch rose, drop the local copy of that device's observations and sessions.
   5. Once a day the observing phone asks the server to prune; every phone drops its copy of another device's intervals that its newest snapshot already covers.
4. **iPhone display.**
   1. The iPhone is not a usage source. `usageDevice()` picks this device when it can observe, otherwise the account's Android phone that reported most recently, and the engine runs over that device's synced intervals, starting from its newest snapshot, plus the sessions of every device (overlaps resolved: the earlier session keeps the shared minutes).
   2. Every value is "as of" Android's last observation. The label says "Android · updated N min ago", and after 2 hours without new data the brain is stale.
   3. During an iPhone session, time after Android's coverage is projected as rest (marked "Projected") for at most 24 hours; between sessions it stays frozen. When Android reports in, real observations replace the projection.
   4. An iPhone session's coins wait for Android's coverage of the session, then settle from what Android observed (tracked minutes are not eligible). After 24 hours without coverage they settle as timer-based. An iPhone with no Android phone linked settles immediately as timer-based.
5. **AI plan.**
   1. Nothing happens until there are seven fully observed days among the last fourteen (a day counts when it is not today and at least 80% of it was observed). Until then the plan page shows how many days there are.
   2. The app builds the facts locally (`buildFacts`) and can show them in words or as raw data ("See exactly what is sent").
   3. With "Use AI for plans" on and the user signed in, pressing "Make my plan" calls `generate-plan` with the facts and the chosen intensity.
   4. The function checks the token with the auth server, validates the body, refuses fewer than seven days, counts the user's `ai_request` rows from the last 24 hours (five means `quota_exceeded`), records a `pending` row, and asks Groq for strict JSON. It parses the answer with zod and runs the same checks the app has (`verifyPlanDraft`). If anything fails it asks once more with the reasons; a second failure is `invalid_output`. A provider failure is `provider_unavailable`. It returns the plan only after it passed.
   5. The app validates the answer again (schema, the facts' hash, the intensity, the checks), and only then saves it as a draft and shows it. A draft replaces an earlier unaccepted draft.
   6. The user can change any day, then accepts it (archiving any plan in use), pauses and resumes it, repeats a finished one, and rates days. All of this is local and syncs like settings.
   7. On any failure the saved plan stays as it was, the page says why in plain words (offline, the limit and when it resets, the writer unavailable, a plan that failed the checks), and there is no template fallback.
6. **Account deletion.** Call `delete-account` (it deletes the auth user, and the cascade deletes the data). Only then wipe this phone's synced tables, queue, and cursors and sign out locally. A phone that was offline asks the server on its next sync (a session check, cached for 15 minutes); the server answers that the user is gone, and the phone wipes instead of uploading. If it had queued writes, the foreign key rejects them.
7. **Linking.** Sign in with the emailed code. The phone must not already belong to another account. Then queue everything this device owns, upload it, and pull the account's data.

## 8. Condition engine

- A TypeScript port of `design/condition_sim.py` following the contract in [CONDITION_MODEL.md §6](CONDITION_MODEL.md).
- **Parity tests:** the simulator exports fixtures (timelines, sessions, query times, expected loads), and the TypeScript engine must match within 1e-9. The engine works in hours internally, like the reference. It accepts an initial `(fog, build-up)` state, which is how a saved snapshot continues the timeline, and reports per-session results (eligible, tracked, and unobserved time per block).
- **Versioning:** parameters form a versioned set (`condition-v2`). Snapshots carry the version. A device that sees a newer version recomputes from its retained data or shows "update the app".
- **Retention:** a device keeps its intervals from its newest snapshot on (about a week), and the snapshot holds the effect of everything before it, so late data older than that is ignored. Android uploads its snapshots with its intervals. The server and every copy drop intervals before the newest snapshot, so a freshly linked iPhone starts from the same snapshot and replays the same intervals, and computes the same brain. If synced data has a hole (a pull that stopped half way), the engine bridges it with a gap, which freezes the brain; it never invents rest.

## 9. Sync rules

- **Observations, summaries, snapshots:** one writing device; a device queues and applies only rows by that rule. Other devices receive them and never send them back.
- **Focus sessions:**
  - The device that runs a session is its only writer.
  - When online, starting a session first syncs (waiting at most 4 seconds) and looks for one still running on another device. If there is one, the app offers to show it, or to start anyway.
  - Offline overlaps are resolved before the engine runs: the earlier session keeps the overlapping minutes, and the later one only counts from the moment the earlier one ended. Rewards for a session settled before the overlap was known are not adjusted.
- **Rewards:** granted by the session's own device after settlement; deterministic IDs. The server keeps the first row for an ID. The daily cap is checked against all grants the device knows, so two phones settling offline at the same moment can exceed it slightly.
- **Purchases:** one per item, first writer wins on the server. A device whose offline purchase lost adopts the winning row, so its balance equals the other phone's.
- **Settings, routines, equipped items:** last writer wins by the writer's own clock (`client_updated_at`); a stale write is ignored by the database. Removing a routine or taking off an item is a tombstone (`deleted`), purged 30 days after it was written.
- **Clearing history:** the server clears the device's observations and sessions and raises its history epoch; other devices drop their copy when they see the epoch rise. Coins, purchases, and cosmetics stay. A clear made offline is sent before anything new.
- **Linking a guest device:** queue every owned row with its existing ID, then switch to normal sync. A phone that has belonged to one account refuses to join another.
- **Signing out:** the phone keeps its data and stops queueing. Signing in again re-queues everything, which is harmless because uploads are idempotent.

## 10. Security and privacy

- Row-level security on every remote table. Only the public anon key ships in the app; the service role key and the Groq key live in Edge Function secrets.
- Secrets never enter the repository: `.env` is gitignored and `.env.example` is committed.
- Collected data is limited to app package names, foreground intervals, and screen state. Message content, feeds, and browsing content are never collected.
- AI requests send only the previewed facts. Package names are mapped to display names, with no device identifiers. Opt-in is required.
- Logs stay on the device and contain no content; they can be exported manually from the debug screen.

## 11. Open technical questions

| Question | Resolved in |
|---|---|
| Event reliability: split screen, picture-in-picture, lock/unlock into the same app, reboot, retention window | Phase 1 |
| Visit merge tolerance (proposed 10 s) and the shutdown/startup treatment | Phase 1 |
| Foreground-service type, polling interval, reminder latency, and battery cost | Phase 1 |
| `expo-background-task` versus native WorkManager for reconciliation | Phase 1 |
| ~~Node SQLite option for repository tests~~ `node:sqlite` works inside Jest | Resolved in Phase 3 |
| ~~Supabase session storage pattern for Expo, and built-in email sending limits~~ Chunked `expo-secure-store`; the built-in sender allows 2 emails an hour to team members | Resolved in Phase 4 |
| ~~Whether Edge Functions can import the plan schema from `src/`, or need a checked copy~~ A generated, drift-checked copy (`supabase/functions/_shared`) | Resolved in Phase 5 |
| ~~Groq quota and data handling~~ Read and recorded in DECISIONS E51; 5 plans a day, 3,000-token answers | Resolved in Phase 5 |
| Groq model choice | Phase 5, on your machine: run `npm run eval:plan` with your key |
