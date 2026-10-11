# Phase 1 evidence: Android signals

Status: **ready to run on your phone; results pending.** Fill the tables in place. Every "Observed" cell should come from the dev screens, not from memory. When a result disagrees with a rule in [CONDITION_MODEL.md](../CONDITION_MODEL.md) or [ARCHITECTURE.md](../ARCHITECTURE.md), update that doc in the same change and note it under "Decisions" below.

## Setup

1. On the phone:
   - Enable **Developer options** and **USB debugging**.
   - Connect it by USB and accept the debugging prompt.
2. On the PC, run `npm run android`, which builds and installs the development build. Then keep `npm start` running while testing.
3. In the app, open **Usage signals**:
   1. Tap **Open settings** and allow usage access for Brainrot.
   2. Choose the apps to track, including at least two you can test with (for example TikTok and YouTube).
4. Open **Focus monitor**: allow notifications and tap **Exempt** for battery.

## Device

| Item | Value |
|---|---|
| Phone model | |
| Android version (SDK) | |
| Manufacturer battery tweaks noticed | |
| Date tested | |

## 1. Usage events (Usage signals screen)

Time each case with a stopwatch. Then load the last hour and compare the visit list.

| # | Scenario | Steps | Expected | Observed | OK? |
|---|---|---|---|---|---|
| U1 | Long visit | Open a tracked app for about 90 s | One visit within ±5 s of the stopwatch; counts as an opening | | |
| U2 | Quick visit | Open a tracked app for about 20 s | One visit, time counted, **not** an opening | | |
| U3 | In-app navigation | Browse several screens of one app for about 70 s | One visit (no extra visits) | | |
| U4 | Switching apps | Tracked app A for 40 s, then straight to tracked app B for 40 s | Two visits | | |
| U5 | Quick lock | In a tracked app, lock for about 5 s, unlock straight back into it | One continuing visit | | |
| U6 | Long lock | Same, but lock for 2 min | Two visits; about 2 min of screen-off rest | | |
| U7 | Split screen | A tracked app beside another app; tap between them | Record which one counts | | |
| U8 | Picture-in-picture | YouTube video in PiP over another app | Record whether it counts as tracked use | | |
| U9 | Notification shade | Pull it down during a visit for about 5 s | Visit continues | | |
| U10 | Screen-off audio | Music or podcast with the screen off for 10 min | Rest, not tracked use | | |
| U11 | Reboot | Restart the phone, unlock, load the window | A gap from shutdown until the screen comes on; check `device_shutdown` / `device_startup` in Raw event types | | |
| U12 | Phone off | Power off for 30 min or more | Same as U11; note whether the shutdown timestamp matches the real power-off time | | |
| U13 | Battery saver | Turn it on for an hour of normal use | No missing visits | | |
| U14 | App closed | Force-stop Brainrot, use a tracked app, reopen | Earlier use still appears (history kept by Android) | | |
| U15 | Access revoked | Revoke usage access for 10 min, use a tracked app, re-grant | Status updates on return; does the revoked period's history come back? | | |
| U16 | Retention | Load **7 days** | Oldest event date: | | |
| U17 | Digital Wellbeing check | Compare a full day's tracked minutes with Digital Wellbeing | Within about 5%; note definition differences | | |

Use **Share raw JSON** on any surprising window and keep the file locally. It becomes a test fixture in Phase 2; anonymize package names before committing.

## 2. Focus reminders (Focus monitor screen)

For each row: start a session, wait about 30 s, open a tracked app, and note when the notification appears. Repeat several times, then read the **Reminder delay** card.

| # | Poll | Battery exemption | Other conditions | Reminders | Median delay | Max delay | Battery start → end (25 min) | Restarts in log |
|---|---|---|---|---|---|---|---|---|
| F1 | 5 s | On | Screen on | | | | | |
| F2 | 2 s | On | Screen on | | | | | |
| F3 | 10 s | On | Screen on | | | | | |
| F4 | 5 s | Off | Brainrot swiped away from recents | | | | | |
| F5 | 5 s | On | Phone locked 10 min mid-session, then a tracked app | | | | | |

Also check:
- **Cooldown:** a second tracked app inside 5 minutes shows `cooldown` in the log and no second notification.
- **Notification tap:** tapping the reminder opens Brainrot.

**Target:** median delay ≤ 15 s with acceptable battery use. If the target is missed, record it and soften the reminder promise in PRODUCT_SPEC §5.6.

## 3. Background reconciliation (Background job screen)

Register the job, background the app, and use the phone normally for 24 hours. Then read **Measured cadence**.

| # | Battery exemption | Runs in 24 h | Median gap | Longest gap | Notes |
|---|---|---|---|---|---|
| B1 | On | | | | |
| B2 | Off | | | | |

The job needs some battery and a network connection (Expo's WorkManager constraints). If it is too sparse or fails offline, switch to a native WorkManager job in Phase 3. ARCHITECTURE §11 lists this as an open question.

## 4. iPhone (Expo Go)

| # | Check | Expected | Observed | OK? |
|---|---|---|---|---|
| I1 | Expo Go's supported SDK (Expo Go → settings) | 57 | | |
| I2 | `npm run start:go`, scan the QR code with the iPhone camera | App opens; Home shows "Tracking unavailable on this device" | | |
| I3 | Usage signals / Focus monitor screens | Explain they need the Android build; no crash | | |
| I4 | Brain sketches | All three directions render and respond to the sliders smoothly | | |

## 5. Art direction

There are two kinds of candidate:

- **Code-drawn** (`src/ui/brain/scene.ts`):
  - Three directions, viewable on the iPhone's Brain sketches screen and in `design/brain-sketches.html` on the PC.
  - Continuous: fog drives the face and build-up drives the body, independently, at any value in between.
  - Tiny, testable, and smooth to animate.
- **Raster 3D mascot** (`assets/brain/brain-*-v1.png`, concept board `design/sketches/brain-concepts-v1.png`):
  - Generated by another tool from the prompts in `design/sketches/`.
  - A richer, softly realistic look, but five fixed images, about 1.2 MB each before optimization.
  - States would crossfade, and face and body can't change separately unless it is rebuilt as layers.
  - A hybrid is possible: raster body poses with code-drawn effects (sweat, sparkles, fog cloud) on top.

| Direction | Notes |
|---|---|
| Gummy (code) | |
| Cloud (code) | |
| Sticker (code) | |
| 3D mascot (raster) | Check the edges for a halo on light backgrounds |

**Chosen direction:**

## Decisions from this evidence

Record each outcome here and in DECISIONS.md:

- Visit merge tolerance (proposed 10 s):
- Shutdown/startup treatment (gap until proven otherwise):
- Event history retention:
- Focus monitor poll interval and the reminder promise:
- Background job: Expo task or native WorkManager:
