# Phase 4 evidence: two phones, one account

Status: **ready to run once your Supabase project exists; results pending.** Everything below is already tested against the real database migration with simulated phones (`npm run test:server`). This script checks what a simulation cannot: email delivery, the deployed Edge Function, the real phones, and how the screens look.

Fill the tables in place. When a result disagrees with a rule in [ARCHITECTURE.md](../ARCHITECTURE.md) §9 or [CONDITION_MODEL.md](../CONDITION_MODEL.md) §4.7, fix that doc in the same change and note it under "Decisions" below.

## Setup

1. Follow [supabase/README.md](../../supabase/README.md) through step 7 (project, migration, function, sign-in settings, `.env`).
2. Start Metro with a clean cache (`npx expo start --clear`) and keep the Android phone on the development build.
3. On the iPhone open the project in Expo Go (`npm run start:go`, scan the QR code).

| Item | Value |
|---|---|
| Android phone and version | |
| iPhone and iOS version | |
| Supabase region | |
| Date tested | |

## 1. Without an account

| Check | Expected | Observed |
|---|---|---|
| Fresh install, no `.env` | Settings has no Account card | |
| Fresh install with `.env`, not signed in | Settings shows "Guest"; airplane mode on and a focus session works as before | |
| iPhone, signed out | Home says it cannot see other apps and offers "Sign in"; focus and the shop work; the brain is paused | |

## 2. Signing in and linking

| Check | Expected | Observed |
|---|---|---|
| Android: Settings → Account → email → Send code | An email with a 6-digit code arrives (note the delay) | |
| Wrong code | "That code did not work"; the phone is not linked | |
| Right code | Signed in; "Last synced just now"; Table Editor shows rows in `device`, `usage_interval`, `daily_summary` | |
| Ask for codes three times within an hour | The third is refused with the explanation about 2 emails an hour | |
| iPhone: sign in with the same email | The Android phone's brain, today's stats, and coins appear within a minute | |

## 3. What the iPhone shows

| Check | Expected | Observed |
|---|---|---|
| Label under the brain | "Android · updated N min ago" | |
| Condition number on both phones, at the same moment | Within 0.5 points (open the app on Android first so it reports) | |
| "Today on your Android phone" | Same minutes, openings, and visits as the Android phone | |
| Android: use a tracked app for 5 minutes, open Brainrot on Android, then pull the iPhone to the foreground | The iPhone catches up within a minute | |
| Leave Android alone for 2 hours with Brainrot closed | iPhone brain turns "stale" with the explanation | |
| Open Brainrot on Android again | iPhone is live again after its next refresh | |

## 4. Focus on each phone

| Check | Expected | Observed |
|---|---|---|
| Start a 12-minute session on Android | The iPhone shows "Focusing on your Android phone" with a countdown | |
| Try to start one on the iPhone meanwhile | Offered "Show it" or "Start here anyway" | |
| End the Android session | Coins appear on both phones; balances match | |
| Start a session on the iPhone, leave the Android phone idle | Brain shows "Projected" while Android has not reported; session labeled timer-based | |
| End the iPhone session | "Waiting for your Android phone"; no coins yet | |
| Open Brainrot on Android | iPhone settles once, from Android's observations; coins appear on both phones | |
| Repeat, but use a tracked app on Android for 10 minutes during the iPhone session | Fewer coins; the summary shows the tracked minutes as not counted | |
| Repeat, but never open Android; wait 24 hours | The iPhone session settles as timer-based | |

## 5. Offline and conflicts

| Check | Expected | Observed |
|---|---|---|
| Airplane mode on the iPhone; buy a cosmetic and change the name; back online | Both appear on Android after the next sync | |
| Both phones offline; both buy the same item; both back online | One purchase; both balances agree | |
| Both phones offline; one wears a hat, the other takes it off later | The later change wins on both | |
| Airplane mode on Android for an hour of tracking, then back online | The iPhone brain updates from the late data | |
| Android: Clear history and reset the brain | iPhone's brain and stats empty after its next sync; coins and cosmetics stay | |

## 6. Sign out and deletion

| Check | Expected | Observed |
|---|---|---|
| Android: Sign out | Data stays; changes no longer sync; the Supabase dashboard's API logs show no requests from this phone | |
| Sign in again | Everything resumes; no duplicate coins | |
| Try a different email on a phone that belonged to the first | Refused with an explanation | |
| iPhone offline; Android: Delete account | Server tables are empty in the Table Editor; Android is a guest with a fresh brain | |
| iPhone back online | Signed out with the account gone; its offline changes do not reappear on the server | |

## Decisions from this evidence

Record each outcome here and in DECISIONS.md:

- Email delivery delay and the 2-per-hour limit in practice:
- Sync round time on your connection (Settings → Account → Sync now):
- Anything that surprised you on the iPhone screens:
- Whether the Free plan's pause-after-inactivity affected you:
