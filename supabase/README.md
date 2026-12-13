# Supabase setup (optional account)

The app works fully without this. A Supabase project adds an optional account: it backs up your progress, shares coins
and cosmetics between phones, and lets your iPhone show your Android phone's brain. It runs on Supabase's **Free**
plan; none of these steps needs a payment card.

What is here:

| Path | What it is |
|---|---|
| `migrations/20261011000000_sync.sql` | The tables, row-level security, and two functions the app calls |
| `migrations/20261012000000_plan.sql` | The AI plan: `plan`, `plan_feedback`, the server-only `ai_request` log, and focus time per session |
| `functions/delete-account/` | The Edge Function behind "Delete account" |
| `functions/generate-plan/` | The Edge Function behind the 7-day plan: checks the user, allows 5 plans a day, asks Groq, checks the answer |
| `functions/_shared/` | Generated copies of the app's activity list, plan schema, and plan checks (`npm run sync:shared`; never edit) |
| `templates/code.html` | The sign-in email, which shows the 6-digit code |
| `config.toml` | Settings the Supabase CLI applies (project name, email templates, the function's JWT check) |

## One-time setup

1. **Create the project.** On [supabase.com](https://supabase.com) choose **New project**, pick the Free plan and a
   region near you, and save the database password somewhere safe. Note the **project reference** (the part before
   `.supabase.co` in its URL).
2. **Log in and link** from this repository (a browser window opens once):

   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   ```

3. **Create the tables and functions** (add `--dry-run` first to see what would run):

   ```bash
   npx supabase db push
   ```

4. **Deploy the delete function:**

   ```bash
   npx supabase functions deploy delete-account
   ```

5. **Apply the sign-in settings** (email-code template, 6-digit codes, the function's JWT check). The CLI shows each
   change and asks before writing it; `npx supabase config diff` previews them:

   ```bash
   npx supabase config push
   ```

   If you prefer the dashboard, open **Authentication → Emails** and paste `templates/code.html` into **both** the
   *Magic link* and *Confirm signup* templates. Each must contain `{{ .Token }}`: a returning user gets the first, a
   first-time user the second. Leave **Confirm email** off; the code is the proof.
6. **Give the app the project's address.** Copy `.env.example` to `.env` and fill in the two values from
   **Project Settings → API Keys** (the project URL and the *publishable* key). Never put a secret key in `.env`.
7. **Restart Metro with a clean cache** so Expo picks the values up: `npx expo start --clear`. After this, Settings
   shows an **Account** card.

Check the database side any time, without a project, with `npm run test:server`: it loads both migrations into an
in-process Postgres and tests row-level security, last-writer-wins, coin idempotency, history reset, retention,
account deletion, the plan tables, and the `generate-plan` function's decisions (with a pretend model).

## The AI plan (optional, needs a free Groq key)

The 7-day plan is written by a model on [Groq](https://console.groq.com). The key never goes in the app: it lives only
in the function's secrets, and `npm run check:bundle` fails if one ever appears in a build.

1. **Create a Groq account and an API key** at [console.groq.com](https://console.groq.com). Whether the free plan asks
   for a payment card was not stated in Groq's documentation when this was written, so check at signup. Its free
   limits are small (about 8,000 tokens a minute for the model below), which is why the app allows 5 plans a day and
   does not retry quickly.
2. **Store the key as a secret and deploy the function** (the migration from step 3 must already be applied):

   ```bash
   npx supabase secrets set GROQ_API_KEY=gsk_your_key_here
   npx supabase functions deploy generate-plan
   ```

   Optionally pick another model with `npx supabase secrets set GROQ_MODEL=openai/gpt-oss-120b`. The function needs a
   model that supports strict JSON-schema output; Groq lists `openai/gpt-oss-20b` and `openai/gpt-oss-120b` for that.
3. **Choose the model with evidence** before relying on it. This sends only made-up numbers:

   ```bash
   GROQ_API_KEY=gsk_your_key_here npm run eval:plan -- --write
   ```

   It writes `docs/evidence/phase5-model-evaluation.md` with how often each model's answer passed the app's own
   checks, plus plans for you to read and score for tone. Record the choice in `docs/DECISIONS.md`.
4. **Turn it on in the app.** Settings → AI plan → *Use AI for plans*. Nothing is sent until you press *Make my plan*,
   and *See exactly what is sent* shows the data first.

What Groq says about your data (their [data page](https://console.groq.com/docs/your-data), read on 12 October 2026):
requests are not retained by default; logs for troubleshooting and abuse checks can be kept for up to 30 days, in the
United States, and *Zero Data Retention* can be switched on in their Data Controls. The page does not say whether
requests are used for training, so the app sends only counts, minutes, and app display names, and the plan page shows
every number before it goes. Re-read their terms before you share the app with anyone else.

## How it is protected

- Every table has `user_id` and **row-level security**: a signed-in user can read and write only their own rows, and
  the anonymous role can touch nothing.
- Coins (`reward_grant`) and purchases are **insert-only** for clients: they cannot be edited or deleted, so a bug or
  a stale phone cannot rewrite what you earned.
- Only the **publishable** key ships in the app. The **secret** key exists only inside the Edge Function, where
  Supabase provides it.
- `delete-account` checks the caller's token with the auth server and deletes only that user; every table references
  `auth.users` with `on delete cascade`, so deleting the user deletes their data. A phone that was offline keeps its
  old token, but its writes are rejected (the user no longer exists), and the app wipes its synced data the next time
  it connects.

## Free-plan facts worth knowing

- **Email codes.** Supabase's built-in email sender is for trying things out. It allows **2 emails per hour** (the
  number can change) and only delivers to members of your project's team, which is you. Signing in on your Android
  phone and your iPhone uses two codes, so do not request more than that in an hour. If you hit the limit, wait, or
  set up your own sender under *Authentication → Emails → SMTP* (any SMTP provider with a free tier works).
- **Pausing.** A Free project pauses after a week without activity. Open the app, or restore it from the dashboard,
  and sync resumes; nothing is lost while paused.
- **No automatic backups** on the Free plan. The app keeps its own copy on each phone.
- **Size.** Usage intervals are kept until a snapshot makes them redundant (about a week), daily summaries 90 days,
  tombstones 30 days; this stays far below the 500 MB limit.

## If something goes wrong

- *"This build has no account server configured"*: `.env` is missing or Metro was not restarted with `--clear`.
- *The code never arrives*: check spam, remember the built-in sender allows only 2 emails an hour, and confirm the
  address belongs to a member of your Supabase project's team (Organization settings → Team).
- *Sign-in works but nothing syncs*: run `npx supabase db push` again and look at **Table Editor** for `device`; open
  Settings → Account for the last error.
- *"The plan writer is busy or unavailable"*: the function could not reach Groq or Groq refused (a wrong or missing
  `GROQ_API_KEY`, or Groq's own free-tier limit). Look at **Edge Functions → generate-plan → Logs**, and run
  `npx supabase secrets list` to confirm the key is set. Every attempt counts toward the 5 a day.
- *"did not produce a plan that passed the app’s checks"*: the model answered, but its plan broke a rule (a number that
  is not yours, an activity off the list, wording the app never allows). Nothing was saved. Try again, or run the
  evaluation to see whether another model does better.
- *Start over*: Settings → Account → **Delete account** removes the server data, or delete the project in the
  dashboard.
