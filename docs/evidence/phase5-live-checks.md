# Phase 5 evidence: insights, cards, and the AI plan, live

Status: **ready to run once you have a Groq key and the Phase 4 Supabase project; results pending.** Everything below is already tested without them: the plan's checks, the function's decisions (with a pretend model), the 5-a-day limit against the real migration, every failure message, and each screen on a phone-sized display with sample data. This script covers what only the real services and your own phones can show.

Fill the tables in place. When a result disagrees with a rule in [PRODUCT_SPEC.md](../PRODUCT_SPEC.md) §5.8–5.10, fix that doc in the same change and note it under "Decisions" below.

## Setup

1. Finish [supabase/README.md](../../supabase/README.md), including *The AI plan*: the Groq key stored as a secret, `generate-plan` deployed, and the second migration pushed (`npx supabase db push`).
2. Run the evaluation first: `GROQ_API_KEY=… npm run eval:plan -- --write`. Read `docs/evidence/phase5-model-evaluation.md`, score it, and record the model you pick in DECISIONS.md (E51). Set it with `npx supabase secrets set GROQ_MODEL=…` if it is not the default.
3. Android needs seven fully observed days before a real plan: use the phone as normal, and open Brainrot at least every few days (a gap older than about six days is recorded as unobserved, never as quiet).

| Item | Value |
|---|---|
| Model chosen | |
| Android phone and version | |
| iPhone and iOS version | |
| Date tested | |

## 1. Insights and cards (Android)

| Check | Expected | Observed |
|---|---|---|
| Home → "Week, apps, and when you check" after a day of use | Today's bar is pale and dashed ("still in progress"); earlier fully observed days are solid | |
| A day you left the phone off or revoked access | That day is pale, with "not fully observed"; it is not drawn as a zero and is not in the average | |
| Previous-week comparison before 5 fully observed days in each week | The honest "Not enough fully observed days yet" message, with the counts | |
| After two full weeks | "About N min a day less/more/the same as the week before" matching your own arithmetic from the By app list | |
| Use a tracked app for 12+ minutes | A comparison card appears with the app name and minutes; "Show another" changes the activity | |
| "How is this estimated?" | The assumptions for that activity's kind; links open the named site | |
| No tracked use at all today | No card (and no card for time the phone could not observe) | |

## 2. The plan, step by step

| Check | Expected | Observed |
|---|---|---|
| Plan page with fewer than 7 observed days | "N of 7 days observed so far" and the explanation; no button to make a plan | |
| With 7 days, sharing off | Settings → AI plan is off; "Make my plan" is disabled and says why | |
| "See exactly what is sent" | Days, averages, top apps (display names), parts of the day, focus; the exact data matches what the Edge Function logs received | |
| Make a plan (Balanced) | A draft appears in under a minute: 7 days, several activities and kinds, no numbers other than yours | |
| Every cited number in "From your numbers" | Equal to the figure you can see in Insights | |
| Edit a day | Pick another activity and minutes; the reason becomes "You chose this one yourself." | |
| Accept | Status "Day 1 of 7"; the first card says "Today"; past days offer Useful / Too hard | |
| Mark a day "Too hard", make a new plan | The new plan does not use that activity | |
| Pause, wait a day, resume | It continues from the same day, not a day later | |
| Day 8 | "Finished", with "Repeat this plan" | |

## 3. Failure and limits (these use up plans: do them last)

| Check | Expected | Observed |
|---|---|---|
| Airplane mode, Make a plan | "Could not reach the server…", your last plan still shown, nothing saved | |
| Make 5 plans inside 24 hours | The 6th is refused: "You have made all 5 plans for today. You can make another in about N hours." The button is disabled and the count says 0 of 5 left | |
| Wrong `GROQ_API_KEY` (temporarily) | "The plan writer is busy or unavailable…", nothing saved, the attempt counted | |
| Look at Supabase → Table Editor → `ai_request` | One row per attempt with `ok`, `provider_unavailable`, or `invalid_output`; you cannot read it from the app | |
| Edge Function logs | No usage facts and no key in the logs | |

## 4. Both phones

| Check | Expected | Observed |
|---|---|---|
| Make and accept a plan on Android, then open the iPhone | The same plan, with the same day, appears after its next sync | |
| Mark a day on the iPhone | It shows on Android after the next sync | |
| iPhone: make a plan | Works from Android's synced numbers; the facts match | |
| Delete the account | `plan`, `plan_feedback`, and `ai_request` rows are all gone | |

## Decisions from this evidence

Record each outcome here and in DECISIONS.md:

- The model chosen, and why:
- How long a plan took on your connection:
- Whether Groq's free limits (tokens a minute) ever blocked a second try:
- Anything in the plan wording you would change in `supabase/functions/generate-plan/prompt.ts`:
- Whether the free plan needed a payment card at signup:
