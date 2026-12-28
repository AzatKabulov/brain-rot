# Brainrot

A playful mobile companion app that makes your phone scrolling habits visible and helps you build healthier routines—**without blocking apps, setting strict timers, or shaming you**.

Your little brain buddy reacts in real time to the apps you pick on Android: it gets foggy when you scroll for long stretches and clears up when you take breaks or run focus sessions. An optional account syncs your brain and stats to an iPhone, while an optional AI coach can build a personalized 7-day plan of real-world swaps.

> **Note:** The brain reflects your tracked phone habits as a game—it is not a medical or brain-health measurement.

---

## Screenshots

### Core Experience & Brain States

| Onboarding | Thriving Brain | Exhausted Brain | Cosmetics & Outfits |
| :---: | :---: | :---: | :---: |
| ![Welcome screen](docs/screenshots/setup-welcome.png) | ![Thriving brain on Home](docs/screenshots/home-thriving.png) | ![Exhausted brain on Home](docs/screenshots/home-exhausted.png) | ![Brain wearing cosmetics](docs/screenshots/home-outfit.png) |
| Meet your brain during setup | Wide awake after breaks/focus | Gets foggy after heavy scrolling | Unlock colors, hats & rooms |

### Focus, Shop, AI 7-Day Plan & iPhone Sync

| Focus Timer | Cosmetics Shop | 7-Day AI Plan | iPhone Companion View |
| :---: | :---: | :---: | :---: |
| ![Focus session running](docs/screenshots/home-focus.png) | ![Cosmetics shop](docs/screenshots/shop-crown.png) | ![7-day AI plan setup](docs/screenshots/plan-ready.png) | ![iPhone synced view](docs/screenshots/home-iphone.png) |
| Gentle nudges, nothing blocked | Spend coins earned from focus | Optional Groq AI swap suggestions | View your Android brain on iOS |

### Brain Condition & Cosmetics Preview

![Brain states with cosmetics](docs/screenshots/cosmetics-states.png)

---

## How It Works

1. **Pick the apps you want to watch (Android):** A native Android usage module (`modules/brainrot-usage/`) tracks time spent, visits, and 60-second openings only for the apps you choose.
2. **A two-layer brain condition:** Scrolling drains your short-term clarity and builds fatigue; taking breaks away from tracked apps or completing focus sessions helps it recover (see [CONDITION_MODEL.md](docs/CONDITION_MODEL.md)).
3. **Focus sessions & gentle nudges:** Start Pomodoro or custom focus timers to recover faster and earn coins. Tracked apps stay usable—if you open one, you only get a gentle nudge.
4. **"What else could this time be?" cards:** Turns your daily scrolling minutes into relatable real-world comparisons (like distance you could walk or pages you could read).
5. **Optional 7-day AI plan:** After 7 days of usage data, you can preview the exact summary sent and optionally let Groq generate a week of small, practical activity swaps.
6. **Coins & cosmetics shop:** Earn coins from focus sessions and customize your brain's color, hat, and room.
7. **Optional two-phone sync (Android → iPhone):** Sign in with an optional Supabase account to view your Android brain, stats, and shop on an iPhone via Expo Go.

---

## Tech Stack

- **App:** React Native, Expo (SDK 57), Expo Router, TypeScript
- **Graphics & Animation:** `@shopify/react-native-skia` (`src/ui/brain/`)
- **Android Native Tracking:** Kotlin Expo Module using Android UsageStats / Foreground Service (`modules/brainrot-usage/`)
- **Local Storage:** SQLite (`src/data/`)
- **Backend & Sync (Optional):** Supabase (Auth, Postgres migrations, Edge Functions) + Groq API for AI 7-day plans (`supabase/`)
- **Simulation & Tests:** Python condition simulator (`design/condition_sim.py`), Jest / Node tests (`tests/`, `src/**/__tests__/`)

---

## Architecture

```mermaid
flowchart LR
  subgraph Android["Android (installed APK)"]
    NM["Kotlin Expo Module<br/>UsageStats · Foreground Service"]
    APP_A["TypeScript App<br/>Pure Domain Engine · SQLite · Skia"]
    NM --> APP_A
  end
  subgraph iPhone["iPhone (Expo Go)"]
    APP_I["Same TypeScript App<br/>Reads synced Android data"]
  end
  subgraph Backend["Optional Backend (Supabase Free)"]
    AUTH["Email OTP Auth"]
    DB[("Postgres + RLS")]
    FN["Edge Functions<br/>generate-plan · delete-account"]
  end
  GROQ["Groq API (Free Tier)"]
  APP_A <-->|"trigger-fed outbox sync"| DB
  APP_I <-->|sync| DB
  APP_A --> AUTH
  APP_I --> AUTH
  APP_A -->|validated facts| FN
  APP_I -->|validated facts| FN
  FN --> GROQ
```

- **Local-first by default:** Guests never contact any server. All core features work completely offline on Android.
- **Pure deterministic core:** `src/domain/` has zero React Native, Expo, storage, or network imports, and matches the Python reference simulator (`design/condition_sim.py`) within `1e-9`.
- **Safe upgrades & privacy:** Local SQLite migrations automatically create a pre-migration backup and restore on failure; only app package names, foreground intervals, and screen states are observed—never messages, feeds, or browsing content.

---

## Project Structure

```text
├── src/
│   ├── app/          # Expo Router screens and gated dev routes (/dev/*, hidden in release APKs)
│   ├── domain/       # Pure logic: brain condition engine, usage, focus, insights, coaching, rewards
│   ├── features/     # Feature UI & bottom sheets (Home, Focus, Shop, Insights, Plan, Setup)
│   ├── ui/           # Design system, theme, kit components, and Skia brain renderer (with layer cache)
│   ├── data/         # Local SQLite database, pre-migration backup, migrations, and repositories
│   ├── services/     # App services tying domain logic, storage, and sync together
│   ├── sync/         # Trigger-fed chunked Supabase sync engine
│   └── platform/     # Android/iOS/web bridges (usage, haptics, permissions, background, release env)
├── modules/
│   └── brainrot-usage/   # Custom native Android usage-tracking Expo module (Kotlin)
├── supabase/         # Postgres migrations (RLS), Edge Functions (generate-plan, delete-account), config
├── design/           # Python condition simulator & generated brain visual preview
├── docs/             # Product spec, architecture, condition rules, decisions, evidence & screenshots
├── tests/            # Real-Postgres (PGlite) sync, RLS, Edge Function, bundle & release tests
└── tools/            # Preview, release APK builder, release/bundle/link checks, and AI plan evaluation
```

---

## Quick Start

### Prerequisites

- **Node.js 24**
- **Python 3.10+** (for `design/condition_sim.py`)
- **For Android builds:** JDK 17+ (`JAVA_HOME`), Android SDK (`ANDROID_HOME`), and an Android phone or emulator with USB debugging
- **For iPhone preview:** Expo Go (supporting **Expo SDK 57**)

### Install & Run Verification Suite

```bash
npm ci
npm run check          # Typecheck, lint, 582 Jest tests, shared copies, release checks, 158 server/tool tests, 30 simulator checks
npm run test:server    # Supabase migrations (PGlite), RLS, two-phone sync, Edge Functions, bundle & release checks
```

### Run on Android (Development Build)

> The `android/` folder is generated by `expo prebuild` and is not committed to Git. Native code lives in `modules/brainrot-usage/`.

```bash
npm run android        # First time & after native changes: builds and installs the development build
npm start              # Day-to-day dev server for the installed build
```

### Build a Signed Android Release APK (`v1.0.0`)

Developer screens (`/dev/*` and Settings → Developer tools) are automatically disabled in release builds. Keep your keystore **outside** the repository:

```bash
# One-time keystore creation (one folder above the repo)
keytool -genkeypair -v -storetype PKCS12 \
  -keystore ../brainrot-release.keystore \
  -alias brainrot -keyalg RSA -keysize 2048 -validity 10000

# Build signed release APK (output: android/app/build/outputs/apk/release/app-release.apk)
BRAINROT_UPLOAD_STORE_FILE="$(realpath ../brainrot-release.keystore)" \
BRAINROT_UPLOAD_STORE_PASSWORD="…" \
BRAINROT_UPLOAD_KEY_ALIAS="brainrot" \
BRAINROT_UPLOAD_KEY_PASSWORD="…" \
npm run build:android:release
```

*(Alternatively, build in the cloud on Expo's free tier via `npx eas build --platform android --profile production` using `eas.json`.)*

### Run on iPhone (Expo Go)

```bash
npm run start:go       # Scan the QR code with your iPhone camera
```

### Web Design & Simulator Tools

```bash
npm run brain:preview                  # Generates design/brain-design.html
npm run web:setup && npm run web       # Live Skia preview in browser (/dev/brain, /dev/home, /dev/plan)
python design/condition_sim.py         # Runs 30 simulator checks and prints condition tables
```

*(If an Android Gradle build runs low on memory on Windows, pass `BRAINROT_ANDROID_ARCH=arm64-v8a` or run `./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a --max-workers=2` inside `android/`.)*

---

## Verified Measurements & Project Status

- **All code for Phases 1–7 is built and hardened (`v1.0.0`):**
  - **770 automated checks passing** in CI (`582` Jest app tests across 40 suites, `158` real-Postgres PGlite / Edge Function / tooling tests across 37 suites, and `30` Python condition simulator checks), `21/21` `expo-doctor` checks, `12/12` verified catalog links, and automated bundle secret scanning (`npm run check:bundle`) across Android and iOS exports.
  - **Emulator animation profiling (Pixel 6 profile, Android 16):** static-layer Skia bitmap caching reduced over-budget frames while idling on Home from **43% (214 missed vsyncs / 20 s)** down to **0.17% (60 fps, 0 missed)**; reduced-motion mode draws **0 frames / 15 s**.
  - **Accessibility enforced by tests:** every screen and sheet audited with `auditControls()` for WCAG AA contrast (`4.5:1` text / `3:1` graphics), `44 pt` minimum touch targets, non-color state channels, and large-text layout adaptation up to `200%`.
- **Known limits & pending physical-device sign-off:**
  - iPhone cannot track apps natively in Expo Go; it acts as a synced companion showing clearly labeled Android data.
  - Real-device measurements (physical Android/iPhone signals, two-week usage & battery log, visual sign-off, live Supabase project, Groq model evaluation, and demo video recording) require your personal phones and free accounts. Follow the checklists in [docs/evidence/](docs/evidence/)—starting with [phase7-release-checklist.md](docs/evidence/phase7-release-checklist.md) and [supabase/README.md](supabase/README.md).

---

## Documentation

| Document | Description |
|---|---|
| [PLAN.md](PLAN.md) | Implementation phases, tasks, acceptance criteria, and current status |
| [docs/PRODUCT_SPEC.md](docs/PRODUCT_SPEC.md) | App features, rules, screens, and v1 acceptance criteria |
| [docs/CONDITION_MODEL.md](docs/CONDITION_MODEL.md) | Exact math and rules for how the brain tires and recovers |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Stack, modules, SQLite schema, interfaces, and sync architecture |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture and product decisions log (`E1`–`E71`) |
| [docs/RESEARCH.md](docs/RESEARCH.md) | Research background behind the design and its limitations |
| [docs/evidence/](docs/evidence/) | Device test scripts, release checklist, demo script & résumé bullets |
| [supabase/README.md](supabase/README.md) | Guide to setting up Supabase sync and the Groq AI plan |
| [AGENTS.md](AGENTS.md) | Guidelines for AI coding agents working in this repo |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Bundled fonts and licenses |
