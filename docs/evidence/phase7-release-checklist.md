# Phase 7 evidence: release hardening, two-week check, demo script, and résumé copy

Status: **code, release signing pipeline, CI hardening, and automated regression suite complete (582 Jest tests, 158 server/tool tests, 30 simulator checks = 770 checks; 21/21 `expo-doctor`).** Physical-device measurements (two-week run, battery drain, signed APK install/upgrade, and demo recording) await your Android phone, iPhone, and signing keystore.

---

## 1. Building and signing the release APK

Keep your release keystore **outside** this repository (and back it up in a password manager or encrypted drive).

### Option A: Local signed release APK (Gradle, no account needed)

1. Generate a keystore once (one directory above the repo):
   ```bash
   keytool -genkeypair -v -storetype PKCS12 \
     -keystore ../brainrot-release.keystore \
     -alias brainrot -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Export the signing variables and build:
   ```bash
   export BRAINROT_UPLOAD_STORE_FILE="$(realpath ../brainrot-release.keystore)"
   export BRAINROT_UPLOAD_STORE_PASSWORD="your-store-password"
   export BRAINROT_UPLOAD_KEY_ALIAS="brainrot"
   export BRAINROT_UPLOAD_KEY_PASSWORD="your-key-password"

   npm run build:android:release
   ```
   Output: `android/app/build/outputs/apk/release/app-release.apk`.
   *(On low-memory machines, add `BRAINROT_ANDROID_ARCH=arm64-v8a`.)*

### Option B: EAS Build (free tier APK)

```bash
npx eas build --platform android --profile production
```

---

## 2. Release APK end-to-end verification (manual on devices)

| # | Scenario | Steps | Expected | Observed | OK? |
|---|---|---|---|---|---|
| R1 | Release gating | Install `app-release.apk` fresh and open Settings | **Developer tools** card is absent; `/dev/*` routes are unreachable | | |
| R2 | Fresh setup | Complete setup without an account | Home shows **Gathering data** (curious brain, no `100 / 100` score), then switches to **Live** once observations arrive | | |
| R3 | Upgrade install | Install a newer APK (`versionCode + 1`) over an existing build with usage, focus history, coins, and equipped cosmetics | Zero data loss; pre-migration SQLite backup runs cleanly; brain state, coins, and cosmetics match | | |
| R4 | Offline + reboot | Enable airplane mode, run a focus block, reboot the phone mid-day | Focus timer survives kill; shutdown→startup recorded as a gap (never rest); no crashes | | |
| R5 | Permission loss | Revoke Usage Access, wait 15 min, re-grant | Brain switches to **Paused** (neutral backdrop), coins/history stay intact, gap recorded, resumes on re-grant | | |
| R6 | Account deletion | Delete account on Android while iPhone is offline; reconnect iPhone | Server tables empty; iPhone wipes synced data on reconnect instead of re-uploading | | |

---

## 3. Two-week daily usage & battery log

Record real numbers before publishing any battery or accuracy claim.

| Item | Value |
|---|---|
| Android phone & OS | |
| iPhone & iOS | |
| Dates (14-day window) | |
| APK version / versionCode | `1.0.0` (code `1`) |
| Battery drain over a 25-min focus session (Android Settings → Battery) | |
| Daily background battery share (%) | |
| Tracked-minutes diff vs. Android Digital Wellbeing (%) | |
| Blocking or data-loss bugs found | |

| Day | Brain feels believable? | Reminders timely? | Sync fresh on iPhone? | Notes / issues |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
| 4 | | | | |
| 5 | | | | |
| 6 | | | | |
| 7 | | | | |
| 8 | | | | |
| 9 | | | | |
| 10 | | | | |
| 11 | | | | |
| 12 | | | | |
| 13 | | | | |
| 14 | | | | |

---

## 4. Demo video script (90–120 seconds, real data)

No in-app demo mode (DECISIONS.md, "Plan answers"): record directly from your Android phone + iPhone on real data.

1. **0:00–0:15 · Setup & honest start:** Open freshly installed app → name the brain → grant Usage Access → keep suggested apps → land on Home's **Gathering data** state (note: *no blocking, no targets, no medical claims*).
2. **0:15–0:35 · Real tracking & two-layer brain:** Switch to a device with real tracked history → show Home's brain reacting to scrolling minutes and 60-second openings, tap the brain for the Fog / Build-up breakdown, expand **Today** → **Insights** weekly bars (pointing out incomplete days shown pale & dashed, never zero).
3. **0:35–0:55 · Focus session & gentle nudge:** Start a focus block → open a tracked app briefly → show the single gentle reminder notification while the app stays usable → complete the block → show the **Block done** recovery hop, coins earned, and cosmetics try-on/equip in the **Shop**.
4. **0:55–1:10 · Comparison card:** Scroll to the **"What else could fit in this time?"** card with its activity illustration, tap **Show another** and **How is this estimated?**.
5. **1:10–1:30 · Optional 7-day AI plan:** Open **Your 7-day plan** → tap **See exactly what is sent** (counts & minutes only) → show the validated 7-day plan, edit one day, and rate a day.
6. **1:30–1:45 · iPhone companion sync:** Hold up the iPhone running Expo Go on the same Supabase account → show the identical brain, cosmetics, and **"Android · updated N min ago"** label.

---

## 5. Truthful résumé bullets (backed only by measured & tested facts)

Every number below comes directly from the repository's tests, build checks, or emulator profiling—replace or add real-phone battery/Digital Wellbeing figures only after filling §3 above.

- **Brainrot — Cross-Platform Mobile Habit Companion** *(React Native, Expo SDK 57, TypeScript, Kotlin, Skia, SQLite, Supabase, Groq)*
  - Engineered a local-first Android/iOS habit companion with a custom **Kotlin Expo native module** (`UsageStatsManager` + `specialUse` foreground service) that tracks per-package duration, visits, and 60-second openings without app blocking or content collection.
  - Designed and parity-tested a deterministic **two-layer condition engine** (short-term fog + multi-day build-up) verified within `1e-9` against a Python reference simulator across **30 regression checks** and property-based tests (`fast-check`).
  - Built an interactive **Skia + Reanimated** character renderer with continuous face/body expression mapping, drawn cosmetics, and static-layer bitmap caching—cutting over-budget frames on an Android 16 emulator from **43% (214 missed vsyncs / 20 s) to 0.17% (60 fps, 0 missed)**.
  - Implemented **trigger-fed SQLite outbox sync** with pre-migration backup/restore and **Supabase Postgres row-level security** (tested against real Postgres via PGlite across **158 server/sync tests**), syncing Android usage to an Expo Go iPhone companion with idempotent coin grants and offline deletion wipes.
  - Built a schema-validated **AI 7-day plan** pipeline (Supabase Edge Function + Groq strict JSON output + dual server/client `zod` & policy verification) with zero client-side secrets enforced by automated bundle scanning in GitHub Actions (**770 total automated checks**).

---

## Sign-off

- [ ] Release APK built, signed with external keystore, and verified on fresh & upgrade installs (§2).
- [ ] Two-week daily usage & battery log completed (§3).
- [ ] Demo video recorded (§4) and `v1.0.0` git tag created.
