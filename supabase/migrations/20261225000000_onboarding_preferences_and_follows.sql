-- First-Time Onboarding, Preferred Languages/Moods, and Followed Artists Migration
-- Safe to run idempotently on Supabase Postgres.

-- 1. Followed Artists table
create table if not exists public.user_artist_follows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  artist_id text not null,
  artist_name text not null,
  artist_image text default '',
  followed_at timestamptz not null default now(),
  constraint user_artist_follows_user_artist_unique unique (user_id, artist_id)
);

create index if not exists idx_user_artist_follows_user_id
  on public.user_artist_follows (user_id, followed_at desc);

create index if not exists idx_user_artist_follows_artist_id
  on public.user_artist_follows (artist_id);

-- 2. User Preferences / Onboarding State table
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferred_languages text[] not null default '{hindi,english}',
  preferred_moods text[] not null default '{}',
  onboarding_completed boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_preferences_onboarding
  on public.user_preferences (user_id, onboarding_completed);

-- 3. Row-Level Security & Explicit Grants
alter table public.user_artist_follows enable row level security;
alter table public.user_preferences enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.user_artist_follows, public.user_preferences to authenticated;

-- Owner-only read (only the signed-in user may read their artist follows and taste preferences)
drop policy if exists "Public can view user_artist_follows" on public.user_artist_follows;
drop policy if exists "Users can view own artist follows" on public.user_artist_follows;
create policy "Users can view own artist follows"
  on public.user_artist_follows for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own artist follows" on public.user_artist_follows;
create policy "Users can insert own artist follows"
  on public.user_artist_follows for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own artist follows" on public.user_artist_follows;
create policy "Users can update own artist follows"
  on public.user_artist_follows for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own artist follows" on public.user_artist_follows;
create policy "Users can delete own artist follows"
  on public.user_artist_follows for delete
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Public can view user_preferences" on public.user_preferences;
drop policy if exists "Users can view own preferences" on public.user_preferences;
create policy "Users can view own preferences"
  on public.user_preferences for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own preferences" on public.user_preferences;
create policy "Users can insert own preferences"
  on public.user_preferences for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own preferences" on public.user_preferences;
create policy "Users can update own preferences"
  on public.user_preferences for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own preferences" on public.user_preferences;
create policy "Users can delete own preferences"
  on public.user_preferences for delete
  to authenticated
  using ((select auth.uid()) = user_id);
