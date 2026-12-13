-- Brainrot sync schema (Phase 4). docs/ARCHITECTURE.md §6.2 and §9 explain the rules.
--
-- Every table belongs to one user (`user_id`) and is protected by row-level security. Rows move by "upsert and
-- pull since a server timestamp":
--   * `updated_at` is set by the server on every write and is the pull cursor.
--   * Mutable tables (device, preference, focus_routine, equipped) are last-writer-wins by the client's own
--     `client_updated_at`: a write older than the stored row is ignored, so replays and reordering are harmless.
--   * Insert-only tables (reward_grant, purchase) are first-writer-wins: the client upserts with "do nothing" on
--     conflict, and there are no update or delete policies.
--   * Observation tables (usage_interval, daily_summary, condition_snapshot, focus_session) have a single
--     writing device, so a plain upsert is enough.

-- ---------------------------------------------------------------- trigger functions

create or replace function public.sync_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

-- Returning NULL from a BEFORE UPDATE trigger skips the update, which also works inside INSERT ... ON CONFLICT.
create or replace function public.sync_lww()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.client_updated_at < old.client_updated_at then
    return null;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

-- ---------------------------------------------------------------- tables

create table public.device (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  platform text not null check (platform in ('android', 'ios', 'web')),
  name text,
  -- How far this device's usage observations reach (null on devices that cannot observe).
  covered_until bigint,
  -- Raised when the device clears its history; other devices drop their copy of that history.
  history_epoch bigint not null default 0,
  client_updated_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.preference (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null,
  value_json jsonb not null,
  client_updated_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, key)
);

create table public.usage_interval (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  start_at bigint not null,
  end_at bigint not null check (end_at > start_at),
  kind text not null check (kind in ('use', 'untracked', 'rest', 'gap')),
  package text,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, device_id, start_at)
);

create table public.daily_summary (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  local_date text not null check (local_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  package text not null,
  active_ms bigint not null,
  visits integer not null,
  openings integer not null,
  covered_ms bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, device_id, local_date, package)
);

create table public.condition_snapshot (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  at bigint not null,
  engine_version text not null,
  fog double precision not null,
  buildup double precision not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, device_id, at)
);

create table public.focus_routine (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  work_min integer not null,
  short_break_min integer not null,
  long_break_min integer not null,
  blocks integer not null,
  long_break_every integer not null,
  created_at bigint not null,
  deleted boolean not null default false,
  client_updated_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.focus_session (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  device_id text not null,
  routine_json jsonb not null,
  intention text,
  started_at bigint not null,
  blocks_json jsonb not null,
  breaks_json jsonb not null,
  ended_at bigint,
  end_reason text check (end_reason in ('completed', 'early')),
  basis text not null check (basis in ('observed', 'timer')),
  settled_at bigint,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.reward_grant (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  session_id text not null,
  block_idx integer not null,
  kind text not null check (kind in ('focus', 'completion')),
  coins integer not null check (coins > 0),
  local_date text not null,
  basis text not null check (basis in ('observed', 'timer')),
  granted_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.purchase (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_id text not null,
  price integer not null check (price >= 0),
  purchased_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, item_id)
);

create table public.equipped (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  slot text not null,
  item_id text,
  deleted boolean not null default false,
  client_updated_at bigint not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, slot)
);

-- ---------------------------------------------------------------- indexes and triggers

-- Pulls read "my rows changed since T", so every table is indexed that way.
create index device_pull on public.device (user_id, updated_at);
create index preference_pull on public.preference (user_id, updated_at);
create index usage_interval_pull on public.usage_interval (user_id, updated_at);
create index daily_summary_pull on public.daily_summary (user_id, updated_at);
create index condition_snapshot_pull on public.condition_snapshot (user_id, updated_at);
create index focus_routine_pull on public.focus_routine (user_id, updated_at);
create index focus_session_pull on public.focus_session (user_id, updated_at);
create index reward_grant_pull on public.reward_grant (user_id, updated_at);
create index purchase_pull on public.purchase (user_id, updated_at);
create index equipped_pull on public.equipped (user_id, updated_at);
-- "Is a session running on another device?"
create index focus_session_open on public.focus_session (user_id) where ended_at is null;

create trigger device_lww before insert or update on public.device
  for each row execute function public.sync_lww();
create trigger preference_lww before insert or update on public.preference
  for each row execute function public.sync_lww();
create trigger focus_routine_lww before insert or update on public.focus_routine
  for each row execute function public.sync_lww();
create trigger equipped_lww before insert or update on public.equipped
  for each row execute function public.sync_lww();

create trigger usage_interval_stamp before insert or update on public.usage_interval
  for each row execute function public.sync_stamp();
create trigger daily_summary_stamp before insert or update on public.daily_summary
  for each row execute function public.sync_stamp();
create trigger condition_snapshot_stamp before insert or update on public.condition_snapshot
  for each row execute function public.sync_stamp();
create trigger focus_session_stamp before insert or update on public.focus_session
  for each row execute function public.sync_stamp();
create trigger reward_grant_stamp before insert on public.reward_grant
  for each row execute function public.sync_stamp();
create trigger purchase_stamp before insert on public.purchase
  for each row execute function public.sync_stamp();

-- ---------------------------------------------------------------- row-level security

-- Tables a user may read and write freely (their own rows only).
do $$
declare
  t text;
begin
  foreach t in array array[
    'device', 'preference', 'usage_interval', 'daily_summary', 'condition_snapshot',
    'focus_routine', 'focus_session', 'equipped'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;

-- Insert-only tables: coins and purchases can be added and read, never changed or removed by a client.
do $$
declare
  t text;
begin
  foreach t in array array['reward_grant', 'purchase'] loop
    execute format('alter table public.%I enable row level security', t);
    -- Supabase grants every privilege on new tables by default, so take them back before granting the few we want.
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert on public.%I to authenticated', t);
    execute format(
      'create policy "read own rows" on public.%I for select to authenticated
         using (user_id = (select auth.uid()))', t);
    execute format(
      'create policy "add own rows" on public.%I for insert to authenticated
         with check (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------- functions the app calls

-- Clears one device's observation history for the signed-in user and raises the device's history epoch, so other
-- devices drop their copies. Coins, purchases, and cosmetics are untouched.
create or replace function public.reset_device_history(p_device_id text, p_epoch bigint)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.usage_interval where device_id = p_device_id;
  delete from public.daily_summary where device_id = p_device_id;
  delete from public.condition_snapshot where device_id = p_device_id;
  delete from public.focus_session where device_id = p_device_id;
  update public.device
     set history_epoch = greatest(history_epoch, p_epoch),
         client_updated_at = greatest(client_updated_at, p_epoch)
   where id = p_device_id;
end;
$$;

-- Retention for the signed-in user (RLS limits every statement to their rows):
--   * intervals before a device's newest snapshot are redundant (the snapshot holds their effect), exactly as on
--     the device itself, and older snapshots are superseded;
--   * daily summaries are kept 90 days;
--   * tombstones are purged 30 days after they were written.
create or replace function public.prune_account_data(p_now_ms bigint)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  summary_cutoff text := to_char(((to_timestamp(p_now_ms / 1000.0) at time zone 'utc')::date - 90), 'YYYY-MM-DD');
  tombstone_cutoff timestamptz := clock_timestamp() - interval '30 days';
begin
  delete from public.usage_interval u
   where u.start_at < (select max(s.at) from public.condition_snapshot s where s.device_id = u.device_id);
  delete from public.condition_snapshot s
   where s.at < (select max(n.at) from public.condition_snapshot n where n.device_id = s.device_id);
  delete from public.daily_summary where local_date < summary_cutoff;
  delete from public.focus_routine where deleted and updated_at < tombstone_cutoff;
  delete from public.equipped where deleted and updated_at < tombstone_cutoff;
end;
$$;

revoke execute on function public.reset_device_history(text, bigint) from public, anon;
revoke execute on function public.prune_account_data(bigint) from public, anon;
grant execute on function public.reset_device_history(text, bigint) to authenticated;
grant execute on function public.prune_account_data(bigint) to authenticated;
