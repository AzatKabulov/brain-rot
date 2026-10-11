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
| Free AI tiers have quotas and data terms | Groq is the candidate; quotas and data handling are checked in Phase 5. Gemini's unpaid terms don't fit real usage data | [Groq limits](https://console.groq.com/docs/rate-limits), [Groq data](https://console.groq.com/docs/your-data), [Gemini terms](https://ai.google.dev/gemini-api/terms) |

## 3. Technology choices

| Area | Choice | Reason |
|---|---|---|
| App | Expo (React Native) + TypeScript (strict) | Your preference. One codebase for both phones; Expo Go needs no Mac |
| Navigation | Expo Router | File-based; only Home, Plan, setup, and dev routes are needed |
| Native Android code | Local Expo module in Kotlin (Expo Modules API) | Smallest path to UsageStatsManager and a foreground service; loaded with `requireOptionalNativeModule`, so iPhone builds simply see it as absent |
| Local storage | `expo-sqlite` | Included in Expo Go; transactions and indexes for the event ledger |
| UI state | Zustand | Small; domain truth stays in SQLite and pure functions |
| Animation | `react-native-reanimated` + `@shopify/react-native-skia` | Both work in Expo Go; continuous, parameter-driven brain rendering |
| Notifications | `expo-notifications` (local); native notifications from the focus service | Completion and plan reminders from JavaScript; interruption reminders from Kotlin, which runs in the background |
| Background reconciliation | `expo-background-task` (WorkManager), or native WorkManager if Phase 1 shows it's needed | Periodic ingestion and sync |
| Accounts, sync, server | Supabase Free: Auth, Postgres with row-level security, Edge Functions | Free tier, SQL, per-row ownership rules, server-side secrets |
| AI | Groq free tier with structured JSON output, called only from an Edge Function | Free, fast, schema-constrained output; key never ships in the app |
| Validation | zod | One schema for plan facts and outputs on the device and the server |
| Tests | Jest (`jest-expo`) + fast-check; Node SQLite for repository tests | One runner; property tests for the engine; no device needed for domain tests |
| Reference model | `design/condition_sim.py` | Executable spec and parity oracle for the TypeScript engine |
| CI | GitHub Actions | Free; runs type checks, lint, tests, and simulator checks |

## 4. Code layout

```
modules/brainrot-usage/     Local Expo module (Kotlin, Android only): usage access, events, app list, focus monitor
src/
  app/                      Expo Router routes: index, dev/* (Phase 1); later setup/*, plan
  domain/                   Pure TypeScript, no React Native imports
    usage/                  Raw events → intervals, visits, openings, coverage
    condition/              Condition curve (Phase 1); engine, parameters, snapshots (Phase 2)
    catalog/                Tracked-app catalog and matching
    focus/                  Routines, session state machine, settlement
    rewards/                Coin rules and ledger math
    insights/               Daily and weekly aggregates
    alternatives/           Comparison-card catalog, estimates, selection
    coaching/               Plan facts builder and plan schema (zod)
  platform/                 Adapters: usage (native module door), background job, tracked list; later notifications
  data/                     SQLite schema, migrations, repositories, outbox
  sync/                     Supabase client, push, pull, linking, deletion
  features/                 Home, focus, plan, setup, sheets
  ui/                       Brain renderer (geometry, scene, Skia, SVG), dev kit; later theme and components
supabase/
  migrations/               SQL schema and row-level security policies
  functions/                generate-plan, delete-account, _shared
tools/brain-preview.ts      Writes design/brain-sketches.html from the brain geometry
design/                     condition_sim.py (reference simulator), brain-sketches.html (generated)
tests/fixtures/             Captured Android event fixtures; simulator parity fixtures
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
- The Android native module is imported only through `requireOptionalNativeModule`. On the iPhone the usage adapter is `remote` (synced records) or `unavailable` (no account).
- Rewards use deterministic keys (session, block, kind) protected by unique constraints. Retrying a grant is a no-op.
- The AI endpoint receives facts and returns a validated plan. It cannot change scores, settings, or records other than the plan it returns.

## 6. Data model

Times are stored as UTC epoch milliseconds. A local date (`YYYY-MM-DD`) is stored only where a local day matters: daily summaries and the coin cap. IDs are client-generated UUIDs. Observation IDs are deterministic hashes of (device, start, kind), so re-ingesting the same data produces the same rows.

### 6.1 Local SQLite (schema v1, extended in later phases)

| Table | Key columns | Notes |
|---|---|---|
| `meta` | key, value | Schema version, this device's ID, engine version |
| `preference` | key, value_json, updated_at | Synced subset: appearance, coach intensity, notification choices |
| `tracked_app_change` | id, package, action (add/remove), effective_at, source | Selection history; applied from `effective_at` onward |
| `ingest_cursor` | device_id, queried_until, covered_until | Watermarks for ingestion and the freshness label |
| `usage_interval` | id, device_id, start_at, end_at, kind (use/untracked/rest/gap), package, visit_id, is_opening | Normalized observations; kept 7 days |
| `daily_summary` | device_id, local_date, package, minutes, visits, openings, covered_minutes | Kept 90 days; the `*` package row is the tracked-group total |
| `focus_routine` | id, name, work_min, short_break_min, long_break_min, blocks, long_break_every, builtin | Saved and built-in routines |
| `focus_session` | id, device_id, routine_json, intention, started_at, planned_end_at, ended_at, end_reason, basis (observed/timer), settled_at | `basis = timer` for iPhone sessions |
| `focus_block` | session_id, idx, start_at, planned_end_at | Work blocks of a session |
| `reward_grant` | id = hash(session, block, kind), session_id, block_idx, kind, coins, local_date, basis, granted_at | Unique ID makes grants idempotent |
| `purchase` | id, item_id (unique), price, purchased_at | Balance = sum of grants − sum of purchases |
| `equipped` | slot, item_id, updated_at | Last writer wins |
| `condition_snapshot` | at, engine_version, fog, buildup | Settled instants only; a cache, never the source of truth |
| `plan` | id, created_at, intensity, facts_hash, facts_json, plan_json, model, status (active/archived) | One active plan |
| `plan_feedback` | id, plan_id, day, rating, note | Optional per-day feedback |
| `outbox` | seq, table_name, row_id, op, payload_json, attempts, last_error | Added in Phase 4 |
| `sync_cursor` | table_name, pulled_until | Server-time cursor per table |
| `log_entry` | id, at, level, area, message, data_json | Local ring buffer of 2,000 rows; never uploaded |

Every synced table also has `updated_at` and `deleted_at` (tombstone) columns.

### 6.2 Remote Postgres (Supabase)

- The same synced tables, each with `user_id uuid not null default auth.uid()` and server-maintained `updated_at`.
- Row-level security on every table: `user_id = auth.uid()` for select, insert, update, and delete.
- Synced tables:
  - `device`, `preference`, `tracked_app_change`
  - `usage_interval` (last 7 days), `daily_summary`, `condition_snapshot`
  - `focus_routine`, `focus_session`, `focus_block`
  - `reward_grant`, `purchase`, `equipped`
  - `plan`, `plan_feedback`
- `device` stores `platform` and `covered_until`. The iPhone uses `covered_until` for the freshness label.
- `ai_request` (user_id, at) is written only by the Edge Function, for rate limiting.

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
  startFocusMonitor(cfg: { sessionId: string; packages: string[]; untilMs: number;
                           cooldownMs: number; pollMs: number; messages: string[] }): void;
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
```

Edge Functions (authenticated with the user's token):

- **`POST /functions/v1/generate-plan`:**
  - Body: `{ facts: PlanFactsV1, intensity }`.
  - Response: `{ plan: PlanV1 }`, or a typed error: `insufficient_history`, `quota_exceeded`, `provider_unavailable`, or `invalid_output`.
  - Limit: 5 requests per user per day.
- **`POST /functions/v1/delete-account`:** deletes all of the user's rows and the auth user, using the service role. Called after a confirmation on the device.

`PlanV1` is `{ version: 1, days: [{ day, action, activity: { title, minutes, resourceUrl? }, why, easierFallback }] × 7, generatedAt, model, factsHash }`, validated with the same zod schema on the server and the device.

## 7. Key flows

1. **Android ingestion.** Runs on app open, on the periodic job, and at focus end.
   1. Query events from (watermark − 2 h) to now.
   2. Normalize them with the selection history.
   3. In one transaction, replace that device's intervals in the window, update daily summaries, and advance the cursors.
   4. Recompute the engine from the last settled snapshot before the earliest change.
   5. Queue the changes for sync.
2. **Focus on Android.**
   1. Starting a session persists it and its blocks, starts the foreground monitor with the tracked packages, and schedules the completion notification.
   2. The monitor polls usage events every few seconds (interval **validated** in Phase 1). When a tracked app comes to the foreground, it posts one reminder per episode, honoring the cooldown.
   3. At the end, the app stops the monitor, ingests, settles eligible minutes, grants coins once, and queues sync.
3. **Sync.**
   1. Push the outbox in batches using idempotent upserts.
   2. Pull each table by server `updated_at` cursor.
   3. Apply rows locally and recompute the engine if observations or sessions changed.
4. **iPhone display.**
   1. Pull synced records.
   2. The `remote` usage adapter feeds the same engine, which projects only up to Android's `covered_until`.
   3. Show the freshness label; after 2 hours without new data, show the stale state.
   4. During an iPhone focus session, show projected recovery until coverage arrives.
5. **AI plan.**
   1. Build the facts locally and show a preview.
   2. With opt-in, call `generate-plan`, which validates and stores the result.
   3. Show the plan.
   4. On any failure, keep the saved plan and show why generation is unavailable.
6. **Account deletion.** Call `delete-account`, wipe local synced tables and the outbox, then sign out. A stale device can't re-upload because its auth user no longer exists.

## 8. Condition engine

- A TypeScript port of `design/condition_sim.py` following the contract in [CONDITION_MODEL.md §6](CONDITION_MODEL.md).
- **Parity tests:** the simulator exports fixtures (timelines, sessions, query times, expected loads), and the TypeScript engine must match within 1e-9.
- **Versioning:** parameters form a versioned set (`condition-v2`). Snapshots carry the version. A device that sees a newer version recomputes from its retained data or shows "update the app".
- **Retention:** intervals are kept 7 days, so late data older than that is ignored. Settled snapshots preserve continuity, and Android uploads one settled snapshot per day so other devices can bootstrap.

## 9. Sync rules

- **Observations:** single writer (the Android device); deterministic IDs; upserts are idempotent.
- **Focus sessions:**
  - The device that runs a session is its only writer.
  - When online, starting a session checks for one already running on the other device and offers to show it instead.
  - Offline overlaps are resolved before the engine runs: the earlier session keeps the overlapping minutes, and the later one is marked overlapped there.
- **Rewards:** granted by the session's own device after settlement; deterministic IDs. A second grant attempt is rejected by the unique key.
- **Purchases:** one per item. A duplicate purchase made offline is rejected on sync, and the losing device removes it locally.
- **Mutable rows** (preferences, equipped items, plan status): last writer wins, by `updated_at`.
- **Deletes:** tombstones sync first; rows are purged 30 days later.
- **Linking a guest device:** upload every local row with its existing ID, then switch to normal sync.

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
| Node SQLite option for repository tests (`node:sqlite` or `better-sqlite3`) | Phase 3 |
| Supabase session storage pattern for Expo, and built-in email sending limits | Phase 4 |
| Whether Edge Functions can import the plan schema from `src/`, or need a checked copy | Phase 5 |
| Groq model choice, quota, and data handling | Phase 5 |
