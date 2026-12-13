-- Phase 5: the AI plan, and the focus time per session that insights need.
--
--   * plan and plan_feedback follow the sync rules of docs/ARCHITECTURE.md §9: any signed-in device of the user may
--     write them, last writer wins by the writer's own clock, and the database skips stale writes.
--   * ai_request is server-only. The generate-plan Edge Function (which holds the service role) records each
--     generation there to enforce five a day; no client can read or write it.
--   * focus_session gets focus_ms: the time of a settled session that was away from tracked apps (observed or timed).

alter table public.focus_session add column focus_ms bigint;

create table public.plan (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  created_at bigint not null,
  intensity text not null check (intensity in ('gentle', 'balanced', 'challenging')),
  -- The facts the plan was made from, and a fingerprint of them, so any device can show exactly what was sent.
  facts_hash text not null,
  facts_json jsonb not null,
  plan_json jsonb not null,
  model text not null,
  status text not null check (status in ('draft', 'active', 'paused', 'archived')),
  accepted_at bigint,
  -- When the plan was paused, so resuming continues from the same day.
  paused_at bigint,
  client_updated_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.plan_feedback (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- `${plan id}:${day}`: one rating per plan day, changeable.
  id text not null,
  plan_id text not null,
  day integer not null check (day between 1 and 7),
  rating text not null check (rating in ('useful', 'too_hard')),
  note text,
  client_updated_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.ai_request (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  model text not null,
  outcome text not null default 'pending' check (outcome in ('pending', 'ok', 'invalid_output', 'provider_unavailable'))
);

create index plan_pull on public.plan (user_id, updated_at);
create index plan_feedback_pull on public.plan_feedback (user_id, updated_at);
create index ai_request_recent on public.ai_request (user_id, at desc);

create trigger plan_lww before insert or update on public.plan
  for each row execute function public.sync_lww();
create trigger plan_feedback_lww before insert or update on public.plan_feedback
  for each row execute function public.sync_lww();

do $$
declare
  t text;
begin
  foreach t in array array['plan', 'plan_feedback'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;

-- Row-level security on, and no policy and no privilege for clients: only the service role (which bypasses row-level
-- security) can touch it.
alter table public.ai_request enable row level security;
revoke all on public.ai_request from anon, authenticated;
