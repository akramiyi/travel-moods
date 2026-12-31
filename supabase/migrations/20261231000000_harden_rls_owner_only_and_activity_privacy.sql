-- Security Audit & RLS Hardening Migration (2026-12-31)
-- Fixes:
--   1. user_preferences -> owner-only SELECT ((select auth.uid()) = user_id)
--   2. user_artist_follows -> owner-only SELECT ((select auth.uid()) = user_id)
--   3. user_activity -> owner or admin SELECT only (eliminates anon/cross-user email & recent_tracks PII leak)
--   4. listener_profiles -> safe non-PII public presence synced from user_activity (for @username & friends feed)
--   5. playlist_tracks -> enforce parent playlist ownership on INSERT/UPDATE
--   6. Strip unnecessary TRUNCATE/TRIGGER/REFERENCES grants from anon/authenticated

-- 1. Lock down user_preferences to owner-only (authenticated)
revoke all on public.user_preferences from anon;
revoke truncate, trigger, references on public.user_preferences from authenticated;
drop policy if exists "Public can view user_preferences" on public.user_preferences;
drop policy if exists "Users can view own preferences" on public.user_preferences;
create policy "Users can view own preferences"
  on public.user_preferences for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2. Lock down user_artist_follows to owner-only (authenticated)
revoke all on public.user_artist_follows from anon;
revoke truncate, trigger, references on public.user_artist_follows from authenticated;
drop policy if exists "Public can view user_artist_follows" on public.user_artist_follows;
drop policy if exists "Users can view own artist follows" on public.user_artist_follows;
create policy "Users can view own artist follows"
  on public.user_artist_follows for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- 3. Split non-PII public listener_profiles from private user_activity
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.listener_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text,
  full_name text,
  avatar_url text,
  current_track jsonb,
  is_playing boolean not null default false,
  updated_at timestamptz default now()
);

create index if not exists idx_listener_profiles_lower_username
  on public.listener_profiles (lower(username));

alter table public.listener_profiles enable row level security;
revoke all on public.listener_profiles from anon, authenticated;
grant select on public.listener_profiles to anon, authenticated;

drop policy if exists "Public can view listener_profiles" on public.listener_profiles;
create policy "Public can view listener_profiles"
  on public.listener_profiles for select
  to anon, authenticated
  using (true);

create or replace function private.sync_listener_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_op = 'DELETE') then
    delete from public.listener_profiles where user_id = old.user_id;
    return old;
  end if;

  insert into public.listener_profiles (
    user_id, username, full_name, avatar_url, current_track, is_playing, updated_at
  ) values (
    new.user_id,
    new.username,
    new.full_name,
    new.avatar_url,
    new.current_track,
    coalesce(new.is_playing, false),
    coalesce(new.updated_at, now())
  )
  on conflict (user_id) do update set
    username = excluded.username,
    full_name = excluded.full_name,
    avatar_url = excluded.avatar_url,
    current_track = excluded.current_track,
    is_playing = excluded.is_playing,
    updated_at = excluded.updated_at;

  return new;
end;
$$;

revoke all on function private.sync_listener_profile() from public, anon, authenticated;

drop trigger if exists trg_sync_listener_profile on public.user_activity;
create trigger trg_sync_listener_profile
  after insert or update or delete on public.user_activity
  for each row execute function private.sync_listener_profile();

insert into public.listener_profiles (
  user_id, username, full_name, avatar_url, current_track, is_playing, updated_at
)
select
  user_id, username, full_name, avatar_url, current_track, coalesce(is_playing, false), coalesce(updated_at, now())
from public.user_activity
on conflict (user_id) do update set
  username = excluded.username,
  full_name = excluded.full_name,
  avatar_url = excluded.avatar_url,
  current_track = excluded.current_track,
  is_playing = excluded.is_playing,
  updated_at = excluded.updated_at;

-- 4. Restrict user_activity SELECT to owner or admin only (protects email & recent_tracks PII)
revoke all on public.user_activity from anon;
revoke truncate, trigger, references on public.user_activity from authenticated;
drop policy if exists "Public can view user_activity" on public.user_activity;
drop policy if exists "Public read user_activity" on public.user_activity;
drop policy if exists "Admin can read all activity" on public.user_activity;
drop policy if exists "Users can upsert own activity" on public.user_activity;
drop policy if exists "Users and admin can view own activity" on public.user_activity;
create policy "Users and admin can view own activity"
  on public.user_activity for select
  to authenticated
  using (
    ((select auth.uid()) = user_id)
    or (lower(coalesce((select auth.jwt()) ->> 'email', '')) = 'meakramiyi@gmail.com')
  );

-- 5. Enforce parent playlist ownership on playlist_tracks writes
drop policy if exists "Users can insert own playlist_tracks" on public.playlist_tracks;
create policy "Users can insert own playlist_tracks"
  on public.playlist_tracks for insert
  to authenticated
  with check (
    ((select auth.uid()) = user_id)
    and exists (
      select 1 from public.playlists p
      where p.id = playlist_id and p.user_id = (select auth.uid())
    )
  );

drop policy if exists "Users can update own playlist_tracks" on public.playlist_tracks;
create policy "Users can update own playlist_tracks"
  on public.playlist_tracks for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    ((select auth.uid()) = user_id)
    and exists (
      select 1 from public.playlists p
      where p.id = playlist_id and p.user_id = (select auth.uid())
    )
  );

-- 6. Clean up stray table-level grants across remaining public tables
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
