# Product specification

Requirements baseline for version 1, 11 October 2026. Choices come from [DECISIONS.md](DECISIONS.md). Game numbers live only in [CONDITION_MODEL.md](CONDITION_MODEL.md) and technical design in [ARCHITECTURE.md](ARCHITECTURE.md). "Brainrot" is a working name.

## 1. Summary

A playful brain companion that makes your phone habits visible and helps you change them. The Android app tracks time and openings in the apps you choose. The brain gets foggy as you scroll and recovers when you take breaks or focus. Short cards show what else that time could have been, and an AI-written seven-day plan suggests practical alternatives.

**Pitch:** Scroll less. Make room for what you want to do. Help your brain recover along the way.

The brain's condition is a game mechanic based on supported phone observations. It is not a measure of brain health, attention, or dopamine, and the app says so.

## 2. Purpose and audience

- **Purpose:** a complete, demonstrable portfolio project showing product judgment, native platform integration, a deterministic domain model, sync, AI integration, animation, and testing.
- **User:** the builder, on their own Android phone and iPhone. There is no store release or commercial goal.
- **Design persona:** students and early-career developers who habitually open social, video, or game apps while trying to study or work.
- **Success:** you can understand your usage and openings, see believable alternatives, follow an adjustable plan, and review progress. Whether the app reduces distraction is observed, not assumed.

## 3. Platforms

| Capability | Android (installed APK) | iPhone (Expo Go) |
|---|---|---|
| Automatic app tracking | Yes, with usage access | No (not possible in Expo Go) |
| Brain, stats, cards, plan | From local data | From synced Android data, labeled with source and freshness |
| Focus sessions | Observed: tracked-app use during a block is detected | Timer-based, labeled as such |
| Interruption reminders | Yes, best effort until validated on the device | No |
| Coins and cosmetics | Yes | Yes (synced) |
| Works without an account | Yes, fully | Focus and cosmetics only; the brain and usage need a linked account |
| Account and sync | Optional | Optional; needed for the brain and usage |

## 4. Core loop

1. Name your brain and pick its look.
2. Grant usage access; confirm the suggested apps to track.
3. Use your phone normally. The brain reacts to tracked use, breaks, and focus.
4. See today's minutes, openings, and one card showing what else that time could fit.
5. Start a focus session; the brain recovers, and you earn coins for cosmetics.
6. After about a week of observations, get a seven-day plan; give feedback and adjust.

## 5. Features and rules

### 5.1 Setup and permissions

- Short introduction to the loop. Name the brain and pick an initial appearance.
- Explain each permission before the system prompt: usage access (Android settings) and notifications.
- Suggested apps start tracked once setup is confirmed, with easy removal (decided).
- **Gathering data:** until there are enough observations, the app shows a gathering-data state. It never shows sample data as if it were yours.
- **Limited mode:** if access is denied, focus, coins, and cosmetics keep working, and usage shows as unavailable, never zero.
- No account is needed for any of this.

### 5.2 Tracked apps

- **Starter catalog:** common apps grouped as Social, Video, and Games, for example TikTok, Instagram, YouTube, Snapchat, Facebook, X, Reddit, and Roblox. The groups are starting points, not judgments about every use of an app.
- **Matching:** catalog entries are matched to installed apps where Android allows. You can add any installed app or remove any suggestion.
- **Stability:** catalog updates never silently change your selection. Selection changes apply from the moment they're made; past data is not rewritten.
- **Exceptions:** you can note apps you need for study or work. App names cannot reveal intent, so the app never guesses.
- Tracked apps always stay usable.

### 5.3 Usage, visits, and openings

- **Duration** of every visit counts, including short ones.
- **Openings** (decided): a visit counts as an opening once it lasts 60 seconds. Moving between screens inside an app is not another opening.
- **Stats:** minutes, openings, and all visits, per app and for the whole tracked group, by day and week. Quick visits stay visible in stats even though only openings affect the brain.
- **Patterns:** average visit length and frequent-checking time windows are shown only when the data supports them.
- **Coverage:** missing access, gaps, and delayed data are marked. Missing data is never shown as zero usage, and unobserved time never counts as rest.

### 5.4 The brain

- **Five states:** thriving, calm, tired, frazzled, exhausted. Deterioration is cute: tired, wilted, drained, never gross or scary.
- **Recoverable:** the brain is always recoverable. There is no death, forced restart, or permanent damage.
- **Two layers:**
  - Fog drives the face and reacts within minutes.
  - Build-up drives the body and changes over days.
  - Rules and numbers are in CONDITION_MODEL.md.
- **The character** (drawn in code; see `design/brain-design.html` and the Brain design screen):
  - A soft peach-rose brain with a lobed outline, a central cleft, a few bold S-shaped folds, big glossy eyes, blushing cheeks, little arms and little feet.
  - **Thriving:** cheering arms, a big smile, sparkles, and mint cheer lines.
  - **Calm:** relaxed arms and a gentle smile.
  - **Tired:** heavy eyelids, a flat mouth, a sweat drop, and a small wisp of fog.
  - **Frazzled:** a worried face, a growing fog cloud, and a lean.
  - **Exhausted:** eyes closed, a weary mouth, a rain cloud, and sleeping z's. Still lovable and plainly recoverable.
  - **Face:** eyes, brows, mouth, sweat, and the fog cloud follow fog continuously, never as five fixed images.
  - **Body:** color, sag, arm droop, and stance follow build-up. A rough evening on a good week still looks lively; a rough week shows even with a rested face.
- **Idle life:** breathing, blinking, and gentle arm sway, all slower when the brain is worn out. Reduced motion shows a still pose.
- **Why line:** one short explanation, such as "More scrolling tonight; a 10-minute break would start clearing the fog."
- **Moments:** "Break counted" and "Focus counting" mark when recovery starts. The brain hops and a burst of sparkles flies out; it never silently jumps.
- **Special states:** paused (greyed, asleep, pause badge), stale (muted, clock badge), and gathering data (curious eyes, question-mark badge). Each also has its own text.
- **Accessibility:** a text description of the state is always available. Color and motion are never the only signal.
- **Disclaimer:** visible in the brain's info sheet: "Your brain reflects your tracked phone habits. It isn't a measure of brain health."

### 5.5 Focus sessions

- **Routines:**
  - Pomodoro: 25/5, with a 15-minute break after four blocks.
  - Short blocks: 12/3.
  - Flexible: start a block and stop when you choose, with a suggested break length.
  - Saved custom routines, bounded: work 10–90 min, short break 1–15 min, long break 5–30 min, 1–8 blocks. Bounds are proposed.
- **Intention:** optional, for example "Revise chapter 3".
- **States:** work, break, completed, ended early. The timer is derived from saved timestamps, so closing the app never resets it.
- **Distractions** (decided):
  - On Android, opening a tracked app during a work block triggers one brief reminder.
  - The timer keeps running, with no automatic pause, extension, restart, or end.
  - Tracked minutes are excluded from focus credit and count as ordinary usage, with no extra penalty.
- **Credit** (decided):
  - A session needs 10 eligible minutes (inclusive) for any focus credit, after which its earlier eligible minutes count too.
  - Ending early never erases observed rest.
- **Completion summary:** duration, eligible minutes, coins earned, and how the brain changed.
- **Honesty:** a completed timer means the time elapsed, not proof of work. iPhone sessions are labeled timer-based.

### 5.6 Reminders and notifications

- **Focus distraction reminder** (Android): one per distraction episode, with a 5-minute cooldown. It is never sent during clean focus. Delivery is best effort until Phase 1 measures it.
- **Session completion** notification.
- **Optional:** a daily plan reminder at a time you choose. *(Not built: DECISIONS E55.)*
- **Small vibrations** ("Gentle vibrations" in Settings, on by default, kept on each phone): when a block ends, coins arrive, or something is bought. They never carry meaning alone; the same thing is always in words.
- **Copy** is brief, playful, and grounded in real session facts. Examples:
  - "One check can become twenty minutes. Back to your focus block?"
  - "You chose this time for yourself. Keep going."
  - "Only 8 minutes left. Finish this block for future you." (only when that is true)
- **Preferences** control every type. The app never blocks apps or asks for overrides.

### 5.7 Coins and cosmetics

- **Earning:** coins come only from focus, never from usage targets, opening the app, or condition. Rates and caps are in CONDITION_MODEL.md §4.8.
- **Cosmetics:** a small original collection of hats, colors, and room backgrounds. Purchases and equipped items persist and sync with an account. Earning and equipping should feel satisfying.
- **No paid shortcuts:** nothing purchasable changes condition or recorded usage.
- **As built (Phase 6):** ten items, all drawn in code.
  - *Hats:* party hat (40), cozy beanie (60), little crown (150), sprout (50). A hat sits on the head, sinks and leans with the body, and sways a little.
  - *Colors:* mint (80), lavender (80), sunny (100). The body changes hue; the eyes, brows, and mouth keep their color so every expression reads the same.
  - *Rooms:* cozy corner (100), little garden (120), starry night (110). The room stays still while the brain breathes, and a light wash of the state's color stays over it, so a worn-out brain still looks worn-out in any room.
  - *The shop:* tap an item to try it on a rested brain before buying; buying puts it on straight away; an item you own can be worn or taken off. Not enough coins says how many more you need. Home, the session result, and the shop show what the brain wears, and a screen reader is told.

### 5.8 "What else could fit in this time?" cards

- **Automatic:** one short card at a time, generated from observed duration. There is no interests questionnaire.
- **Layout:** a small app/time label, one large comparison, a simple illustration, and generous spacing. For example: "45 MIN ON INSTAGRAM · Enough time for a beginner guitar lesson."
- **Rotation:** reading, short course lessons, music practice, walks, coding exercises, and rest. Activities are drawn from a curated catalog that matches duration, without assuming interests or equipment.
- **Estimates:** approximations are marked ("about 15 pages"), and the assumptions sit behind an info control. Named lessons and songs link to real, verified resources.
- **Never:** claim mastery, imply the activity happened, or make a card from missing data. Several cards for the same period are alternatives, not achievements.
- **Tone** (decided): playful and lightly teasing; no insults, lectures, or mandatory calls to action.
- **As built (Phase 5):**
  - A card needs observed time: today so far when at least 15 minutes were watched and 80% of them covered, otherwise yesterday if it was observed in full. It talks about the top app if that has 10 minutes, otherwise the whole tracked group at 15. No observed time, no card.
  - 24 activities in six kinds; the same card shows all day (a repeatable rotation by date and app), and "Show another" steps to the next. Only named lessons and sites have a link (checked on 12 October 2026 with `npm run check:links`); a walk or a stretch has none.
  - "How is this estimated?" shows the arithmetic for that kind of activity (for example reading about 0.9 pages a minute).
  - Each card includes a themed, decorative activity-kind illustration built from the design tokens and icon set (DECISIONS E68).

### 5.9 AI seven-day plan

- **Timing:**
  - The first personalized plan comes after about a week of observations, with seven sufficiently observed days as the default.
  - Until then, a gathering-data state.
  - Missing days never count as zero.
- **Inputs:**
  - Facts computed by the app: daily minutes and openings per tracked app, checking time windows, coverage, focus history, previous plan actions and feedback, exceptions, and the chosen intensity.
  - Activities come from the curated catalog.
  - Nothing is inferred about interests, emotions, diagnoses, or content.
- **Output:** seven days, each with a practical action, a specific activity and its duration, a short reason grounded in your data, and an easier fallback. Example days:
  - "Notice your most frequent checking window" with "Read for 10 minutes"
  - "One focus block before opening tracked apps" with "A 15-minute beginner music lesson"
- **Intensity** (decided): gentle, balanced, or challenging. Intensity changes the suggestions, never the brain's rules.
- **Adaptation** (decided): uses recent observations and optional feedback ("useful" or "too hard"). There is no mandatory check-in.
- **Advice only** (decided): the plan never changes settings or creates quotas. You can edit, accept, pause, repeat, or regenerate it.
- **Reliability:**
  - The app computes every number; the model only explains and suggests.
  - Output is validated against a schema, and invalid output is never shown.
  - If the provider is unavailable, the saved plan keeps working and new generation waits.
  - There is no template-plan fallback (decided).
- **Data sharing:** opt-in, with a preview of exactly what is sent and only the minimum facts. The provider key stays on the server.
- **As built (Phase 5):**
  - **Gathering:** a day counts when it is not today and at least 80% of it was observed. The plan needs seven such days among the last fourteen; until then the page shows "N of 7 days observed". Android keeps about six days of events, so opening the app every few days is what keeps days observed.
  - **What is sent:** counts and minutes only: seven days (minutes, openings, focus minutes), averages, the top five apps by display name, four parts of the day (only if five days still have their details), focus totals, and earlier feedback. "See exactly what is sent" shows it in words and as raw data, before and after.
  - **Opt-in:** "Use AI for plans" is off by default; nothing is sent until you press "Make my plan". It needs an account, because the request goes through it.
  - **The plan:** a summary and seven days. Each day has an action, an activity from the list with minutes (and the estimate, such as "about 14 pages"), a reason, the numbers it relies on (printed by the app from your own facts, never by the model), and an easier fallback. At most 20, 35, or 60 minutes for one activity at gentle, balanced, or challenging.
  - **Checks:** the plan must have seven days, quote only your numbers (never hours), avoid medical and shaming wording and anything that sounds like a limit, target, or block, use at least three activities of two kinds, and avoid activities you marked too hard. The server checks it and tries once more if it fails; the app checks again before saving. A plan that fails is not saved or shown.
  - **Living with it:** a new plan is a draft you can change before accepting. Accepting replaces the plan in use. Day 1 is the day you accept; pausing stops the days and resuming continues where it stopped; after day 7 it is "Finished", with "Repeat this plan". Changing a day means picking another activity and minutes from the list: your choice replaces the reason, and is not checked against your habits. Each day can be rated "Useful" or "Too hard" (no free text); a day marked too hard keeps that activity out of the next plan.
  - **Limits and failures:** five plans in any 24 hours. Offline, over the limit (with when it resets), the writer unavailable, or an answer that failed the checks each get a plain message, and the plan you already have stays as it was.

### 5.10 Progress and insights

- **Views:** daily and weekly minutes, openings, visits, focus minutes, and completed sessions.
- **Comparisons:** compared with your own previous period only when coverage is sufficient. Incomplete days are marked.
- **Trends:** encouraging, with no rankings against other people.
- **Honest claims:** no "time saved" without a defined baseline; the app shows observed usage and focus instead.
- **As built (Phase 5):** Home's stats card opens an Insights sheet with the last seven days as bars, a per-app list, tracked time in four parts of the day, and focus.
  - A day is a full bar only when it was observed (not today, and at least 80% of it watched); otherwise it is pale and dashed with what was seen, and it is left out of every average. Days before tracking began show "not tracked".
  - Per-app and daily averages, and the parts of the day, use only observed days (the parts of the day need five whose details are still stored).
  - The comparison with the week before needs five observed days in each week; otherwise the sheet says how many it has. A change under five minutes a day or five percent reads "about the same".
  - Focus counts every day: it is what you did, not what the phone saw.

### 5.11 Accounts and sync

- **Default:** start as a local guest. A guest never contacts a server.
- **Optional account:** Settings → Account. Sign in with a 6-digit code emailed to you (no password). The section is hidden in a build with no server configured.
- **What syncs:** which tracked app was in front and when (never what you did in it), focus sessions, coins, purchases, cosmetics, saved routines, the brain's name, your plans and the ratings you gave their days, and the AI-plan settings. A plan is stored with the facts it was made from, so you can read them again. The server also keeps a short request log (when you asked, which model, how it ended) to enforce the daily limit; it never holds the facts.
- **Same account, same data** (decided). The iPhone labels usage as **Android** ("Android · updated 12 min ago"), and linking never enables iPhone tracking.
- **Linking:** linking a guest device uploads its data. Without a link, the iPhone shows a clear empty state with a sign-in action. A phone that has belonged to one account does not join another.
- **One session at a time:** starting focus on one phone while the other is in a session offers to show that session instead, or to start anyway. Overlapping minutes count once, for the earlier session.
- **iPhone focus:** timer-based. Recovery is shown as projected (and marked) until the Android phone reports the time; then coins settle from what Android observed, once. After a day without a report they settle as timer-based.
- **Signing out:** the phone keeps its data and stops syncing; signing back in resumes.
- **Clearing history while signed in** clears this phone's history in the account too, and the other phone drops its copy. Coins and cosmetics stay.
- **Deletion:** deleting the account removes server data and clears this phone. An offline phone cannot re-upload it: its next sync is refused and it wipes instead.

### 5.12 Settings and data controls

- **Settings:** tracked apps, notifications, reduced motion, gentle vibrations, coach intensity, and AI data sharing.
- **Access:** permission status, with a button to restore access.
- **Reset:** clear history, or reset the brain. Both need explicit confirmation, and cosmetics persist.
- **Transparency:** a plain-language explanation of what is stored and where.
- **Never collected:** messages, feed content, browsing content, or credentials. Only app-level foreground time and screen on/off state are observed.

## 6. Screens and navigation

| Surface | Purpose |
|---|---|
| Home | The brain at the center; the why line; today's minutes and openings; one comparison card; a focus button; the Insights sheet; a plan entry; coins and cosmetics shortcut |
| Focus (state of Home) | Timer, intention, block progress, and session controls, with no separate screen |
| Plan page | Gathering state or the seven-day plan, with intensity, feedback, edit, and regenerate |
| Sheets from Home | Insights, tracked apps, routines, cosmetics shop, settings (including the AI plan), account, data controls, brain info |
| Setup flow | First run only: intro, name and look, permissions, apps |

- **Navigation:** no tab bar. Every feature is reachable from Home in two taps or fewer.
- **Visual direction:** original, playful, and colorful, with a friendly brain drawn in code. A warm cream page, white and soft-pink cards, one raspberry-pink accent, rounded corners, and Nunito for text; icons are one consistent filled set. The brain's backdrop reflects its state (and goes neutral when paused), typography is readable, and motion is restrained. Nothing is copied from reference apps. The tokens are in `src/ui/theme.ts`.
- **Home, top to bottom:** the brain's name, coins, and settings; the brain on its stage with its state in words, a number, and one honest line; a short note when something just happened (focus counting, a block done, a break that counted); the focus button or the running session; today in three tiles with a way into the week; one comparison card; the plan; recent focus.
- **Moments:** each is tied to something that really happened and only appears for a live brain. A break counts after the same 10 minutes the engine requires. The first time one appears the brain does its recovery hop, the phone gives a small vibration, and a screen reader hears it.

## 7. Accessibility

- A screen-reader description for the brain's state and every control.
- Reduced motion replaces animation with static, readable states.
- Contrast that meets WCAG AA for text; supports large text; touch targets of at least 44 pt.
- **As built (Phase 6), and how it is held:**
  - *Contrast:* every text color on its background is at least 4.5:1, and graphics at least 3:1. The bright brand pink is kept out of small text. A test fails if a color change breaks this.
  - *Large text:* text scales with the phone's setting up to twice its size (the big timer and coin numbers up to 1.35×); buttons and cards grow instead of clipping.
  - *Targets:* every control declares at least 44 points, and a whole switch row is the control, not just the switch.
  - *Names:* every control has a name a screen reader can say; icons are hidden from it. Headings let a screen reader jump between sections. Sheets keep focus inside. Moments and errors are announced politely.
  - *Not by color or motion alone:* the five states differ in the shape of the face, the weather around the head, and the posture, and are named in words; paused, stale, and gathering each have their own badge shape and wording. A test checks that every pair of states differs in at least three channels you can see in grayscale.
  - *Motion:* the phone's reduce-motion setting and the "Keep the brain still" switch both give a still brain and no recovery hop. Vibrations have their own switch.
  - A real screen reader and real large text are checked on the phones against `docs/evidence/phase6-visual-review.md`.

## 8. Out of scope

- Blocking, overrides, daily targets, allowances, per-app budgets, and target-based rewards
- iPhone app tracking, sample data presented as real, and medical or neurological claims
- Social features, leaderboards, open-ended AI chat, and paid features
- Content surveillance: messages, feeds, browsing
- App-store publication
- Later candidates, not in version 1: widgets, scheduled focus windows, extra environments, and configurable app groups

## 9. Version 1 acceptance criteria

- [ ] Setup and a first focus session work without an account.
- [ ] Denied or revoked access gives an honest limited mode; gaps never look like zero usage or rest.
- [ ] Openings follow the 60-second rule; internal navigation adds none; quick visits stay visible in stats.
- [ ] Breaks count only after 10 continuous minutes away from tracked apps.
- [ ] Condition follows CONDITION_MODEL.md exactly, with each contribution applied once.
- [ ] Focus sessions survive closing the app; distractions don't stop the timer; eligibility and the 10-minute rule are exact.
- [ ] Rewards are granted at most once across retries, restarts, and sync.
- [ ] Reminders respect preferences and cooldowns; tracked apps stay usable.
- [ ] The iPhone shows the shared brain and Android stats with source and freshness labels after linking, and marks recovery as projected until Android reports.
- [ ] Cards show one honest, duration-appropriate alternative with verified resources.
- [ ] Plan facts match the app's data; the saved plan survives provider failure; advice never changes settings.
- [ ] Cosmetics, history, and settings survive restarts; deleted account data never returns.
- [ ] The brain is understandable without color or motion; reduced motion and large text work on both phones.
