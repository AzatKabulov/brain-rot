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

## Project Structure

```text
├── src/
│   ├── app/          # Expo Router screens and dev preview routes (/dev/brain, /dev/plan)
│   ├── domain/       # Pure logic: brain condition engine, usage, focus, insights, coaching, rewards
│   ├── features/     # Feature UI & bottom sheets (Home, Focus, Shop, Insights, Plan, Setup)
│   ├── ui/           # Design system, theme, kit components, and Skia brain renderer
│   ├── data/         # Local SQLite database, migrations, and repositories
│   ├── services/     # App services tying domain logic, storage, and sync together
│   ├── sync/         # Chunked Supabase sync engine
│   └── platform/     # Android/iOS/web platform bridges (haptics, permissions, background)
├── modules/
│   └── brainrot-usage/   # Custom native Android usage-tracking Expo module (Kotlin)
├── supabase/         # Database migrations, Edge Functions (generate-plan, delete-account), config
├── design/           # Python condition simulator & brain visual sketches
├── docs/             # Product spec, architecture, condition rules, decisions, evidence & screenshots
├── tests/            # Integration tests for sync, AI plans, and fixtures
└── tools/            # Preview, bundle-check, link-check, and AI plan evaluation scripts
```

---

## Quick Start

### Prerequisites

- **Node.js 24**
- **Python 3.10+** (for `design/condition_sim.py`)
- **For Android builds:** JDK 17+ (`JAVA_HOME`), Android SDK (`ANDROID_HOME`), and an Android phone or emulator with USB debugging
- **For iPhone preview:** Expo Go (supporting **Expo SDK 57**)

### Install & Run Checks

```bash
npm install
npm run check          # Typecheck, lint, unit tests, server tests, and simulator checks
npm run test:server    # Supabase migration, two-phone sync, and plan-function tests
```

### Run on Android (Development Build)

> The `android/` folder is generated by `expo prebuild` and is not committed to Git. Native code lives in `modules/brainrot-usage/`.

```bash
npm run android        # First time & after native changes: builds and installs the app
npm start              # Day-to-day dev server for the installed build
```

### Run on iPhone (Expo Go)

```bash
npm run start:go       # Scan the QR code with your iPhone camera
```

### Web Design & Simulator Tools

```bash
npm run brain:preview                  # Generates design/brain-design.html
npm run web:setup && npm run web       # Live Skia preview in browser (/dev/brain, /dev/plan)
python design/condition_sim.py         # Runs 30 simulator checks and prints condition tables
```

*(If an Android Gradle build runs low on memory on Windows, run `./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a --max-workers=2` inside `android/`.)*

---

## Project Status

- **Phases 1–6 are built** and verified on PC (including against real Supabase Postgres migrations) and on an Android emulator.
- **Pending real-device / live-service checks:** testing on physical Android & iPhone devices, visual sign-off ([checklist](docs/evidence/phase6-visual-review.md)), connecting your live Supabase project ([supabase/README.md](supabase/README.md)), and setting your Groq API key (`npm run eval:plan`). See [PLAN.md](PLAN.md) for details.

---

## Documentation

| Document | Description |
|---|---|
| [PLAN.md](PLAN.md) | Implementation phases, tasks, acceptance criteria, and current status |
| [docs/PRODUCT_SPEC.md](docs/PRODUCT_SPEC.md) | App features, rules, screens, and v1 acceptance criteria |
| [docs/CONDITION_MODEL.md](docs/CONDITION_MODEL.md) | Exact math and rules for how the brain tires and recovers |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Stack, modules, SQLite schema, interfaces, and sync architecture |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture and product decisions log |
| [docs/RESEARCH.md](docs/RESEARCH.md) | Research background behind the design and its limitations |
| [docs/evidence/](docs/evidence/) | Device measurements and verification scripts |
| [supabase/README.md](supabase/README.md) | Guide to setting up Supabase sync and the Groq AI plan |
| [AGENTS.md](AGENTS.md) | Guidelines for AI coding agents working in this repo |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Bundled fonts and licenses |
