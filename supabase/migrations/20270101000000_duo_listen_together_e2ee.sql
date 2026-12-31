-- Travel Moods: Duo Listen Together (Option 1: Real E2EE + 3-Day Auto-Expiry + Report-Only Moderation)
-- Notes:
--   1. Chats use client-side ECDH P-256 + AES-GCM-256. Supabase ONLY stores ciphertext_b64 + iv_b64.
--   2. Admins CANNOT read duo_messages (no admin SELECT policy). Admins only see room metadata & user-submitted reports.
--   3. Schema supports mode = 'duo' (default max_members = 2) and future 'group' (max_members up to 10).
--   4. Do NOT run ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY (already enabled by Supabase).

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- 1. Tables
create table if not exists public.duo_sessions (
  id uuid primary key default gen_random_uuid(),
  join_code text not null unique check (join_code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  host_user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null default 'duo' check (mode in ('duo', 'group')),
  max_members int not null default 2 check (max_members between 2 and 10),
  control_mode text not null default 'everyone' check (control_mode in ('everyone', 'host_only')),
  status text not null default 'active' check (status in ('active', 'ended')),
  current_track jsonb,
  playback_state jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_duo_sessions_expires_at on public.duo_sessions (expires_at);
create index if not exists idx_duo_sessions_host on public.duo_sessions (host_user_id);

create table if not exists public.duo_session_members (
  session_id uuid not null references public.duo_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('host', 'member')),
  display_name text check (display_name is null or char_length(display_name) <= 80),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 500),
  public_key_jwk jsonb,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (session_id, user_id)
);

create index if not exists idx_duo_members_user_id on public.duo_session_members (user_id);

create table if not exists public.duo_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.duo_sessions(id) on delete cascade,
  sender_user_id uuid not null references auth.users(id) on delete cascade,
  sender_name text check (sender_name is null or char_length(sender_name) <= 80),
  msg_type text not null default 'chat' check (msg_type in ('chat', 'song_note')),
  track_id text check (track_id is null or char_length(track_id) <= 120),
  ciphertext_b64 text not null check (char_length(ciphertext_b64) between 1 and 4096),
  iv_b64 text not null check (char_length(iv_b64) between 8 and 64),
  key_epoch int not null default 1 check (key_epoch >= 1),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '3 days')
);

create index if not exists idx_duo_messages_session_created
  on public.duo_messages (session_id, created_at desc);
create index if not exists idx_duo_messages_expires
  on public.duo_messages (expires_at);

create table if not exists public.duo_moderation_reports (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.duo_sessions(id) on delete set null,
  reporter_user_id uuid not null references auth.users(id) on delete cascade,
  reported_user_id uuid references auth.users(id) on delete set null,
  reason text not null check (char_length(reason) between 3 and 240),
  reported_message_text text not null check (char_length(reported_message_text) between 1 and 1200),
  context_messages jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open', 'reviewed', 'closed')),
  created_at timestamptz not null default now()
);

create index if not exists idx_duo_reports_status_created
  on public.duo_moderation_reports (status, created_at desc);

-- 2. Private Security Helper Functions (never executable directly by anon/public)
create or replace function private.is_tm_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select lower(coalesce((select auth.jwt()) ->> 'email', '')) = 'meakramiyi@gmail.com';
$$;

create or replace function private.is_duo_member(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.duo_session_members m
    where m.session_id = p_session_id
      and m.user_id = (select auth.uid())
      and m.left_at is null
  );
$$;

create or replace function private.generate_duo_join_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text := '';
  i int;
begin
  for i in 1..6 loop
    code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  end loop;
  return code;
end;
$$;

revoke all on function private.is_tm_admin() from public, anon;
grant execute on function private.is_tm_admin() to authenticated;
revoke all on function private.is_duo_member(uuid) from public, anon;
grant execute on function private.is_duo_member(uuid) to authenticated;
revoke all on function private.generate_duo_join_code() from public, anon, authenticated;

-- 3. Explicit Grants & RLS
alter table public.duo_sessions enable row level security;
alter table public.duo_session_members enable row level security;
alter table public.duo_messages enable row level security;
alter table public.duo_moderation_reports enable row level security;

revoke all on public.duo_sessions, public.duo_session_members, public.duo_messages, public.duo_moderation_reports from anon;
revoke truncate, trigger, references on public.duo_sessions, public.duo_session_members, public.duo_messages, public.duo_moderation_reports from authenticated;

grant select, insert, update, delete on public.duo_sessions to authenticated;
grant select, insert, update on public.duo_session_members to authenticated;
grant select, insert, delete on public.duo_messages to authenticated;
grant select, insert, update on public.duo_moderation_reports to authenticated;

-- duo_sessions policies
drop policy if exists "duo_sessions_select" on public.duo_sessions;
create policy "duo_sessions_select"
  on public.duo_sessions for select
  to authenticated
  using (private.is_duo_member(id) or private.is_tm_admin());

drop policy if exists "duo_sessions_insert_host" on public.duo_sessions;
create policy "duo_sessions_insert_host"
  on public.duo_sessions for insert
  to authenticated
  with check (host_user_id = (select auth.uid()));

drop policy if exists "duo_sessions_update" on public.duo_sessions;
create policy "duo_sessions_update"
  on public.duo_sessions for update
  to authenticated
  using (
    private.is_tm_admin()
    or host_user_id = (select auth.uid())
    or (control_mode = 'everyone' and private.is_duo_member(id))
  )
  with check (
    private.is_tm_admin()
    or host_user_id = (select auth.uid())
    or (control_mode = 'everyone' and private.is_duo_member(id))
  );

drop policy if exists "duo_sessions_delete" on public.duo_sessions;
create policy "duo_sessions_delete"
  on public.duo_sessions for delete
  to authenticated
  using (host_user_id = (select auth.uid()) or private.is_tm_admin());

-- duo_session_members policies
drop policy if exists "duo_members_select" on public.duo_session_members;
create policy "duo_members_select"
  on public.duo_session_members for select
  to authenticated
  using (private.is_duo_member(session_id) or private.is_tm_admin());

drop policy if exists "duo_members_update_own" on public.duo_session_members;
create policy "duo_members_update_own"
  on public.duo_session_members for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- duo_messages policies (STRICT E2EE: NO ADMIN SELECT POLICY!)
drop policy if exists "duo_messages_select_members_only" on public.duo_messages;
create policy "duo_messages_select_members_only"
  on public.duo_messages for select
  to authenticated
  using (
    private.is_duo_member(session_id)
    and expires_at > now()
  );

drop policy if exists "duo_messages_insert_member" on public.duo_messages;
create policy "duo_messages_insert_member"
  on public.duo_messages for insert
  to authenticated
  with check (
    sender_user_id = (select auth.uid())
    and private.is_duo_member(session_id)
    and char_length(ciphertext_b64) between 1 and 4096
  );

drop policy if exists "duo_messages_delete_sender_or_host" on public.duo_messages;
create policy "duo_messages_delete_sender_or_host"
  on public.duo_messages for delete
  to authenticated
  using (
    sender_user_id = (select auth.uid())
    or exists (
      select 1 from public.duo_sessions s
      where s.id = session_id and s.host_user_id = (select auth.uid())
    )
  );

-- duo_moderation_reports policies
drop policy if exists "duo_reports_insert_member" on public.duo_moderation_reports;
create policy "duo_reports_insert_member"
  on public.duo_moderation_reports for insert
  to authenticated
  with check (
    reporter_user_id = (select auth.uid())
    and (session_id is null or private.is_duo_member(session_id))
  );

drop policy if exists "duo_reports_select_admin_or_reporter" on public.duo_moderation_reports;
create policy "duo_reports_select_admin_or_reporter"
  on public.duo_moderation_reports for select
  to authenticated
  using (reporter_user_id = (select auth.uid()) or private.is_tm_admin());

drop policy if exists "duo_reports_update_admin" on public.duo_moderation_reports;
create policy "duo_reports_update_admin"
  on public.duo_moderation_reports for update
  to authenticated
  using (private.is_tm_admin())
  with check (private.is_tm_admin());

-- 4. Atomic Session RPCs (race-free max_members enforcement + unique join codes)
create or replace function public.create_duo_session(
  p_mode text default 'duo',
  p_max_members int default 2,
  p_display_name text default null,
  p_avatar_url text default null
)
returns public.duo_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_mode text := case when p_mode = 'group' then 'group' else 'duo' end;
  v_max int := case
    when p_mode = 'group' then greatest(2, least(coalesce(p_max_members, 6), 10))
    else 2
  end;
  v_code text;
  v_tries int := 0;
  v_session public.duo_sessions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  -- Close any stale active sessions hosted by this user so one user doesn't pile up rooms
  update public.duo_sessions
    set status = 'ended', updated_at = now()
    where host_user_id = v_uid and status = 'active' and expires_at <= now();

  loop
    v_tries := v_tries + 1;
    v_code := private.generate_duo_join_code();
    exit when not exists (select 1 from public.duo_sessions where join_code = v_code);
    if v_tries > 20 then
      raise exception 'Could not allocate unique join code';
    end if;
  end loop;

  insert into public.duo_sessions (
    join_code, host_user_id, mode, max_members, control_mode, status, expires_at
  ) values (
    v_code, v_uid, v_mode, v_max, 'everyone', 'active', now() + interval '24 hours'
  ) returning * into v_session;

  insert into public.duo_session_members (
    session_id, user_id, role, display_name, avatar_url
  ) values (
    v_session.id, v_uid, 'host',
    left(coalesce(nullif(trim(p_display_name), ''), 'Host'), 80),
    left(p_avatar_url, 500)
  );

  return v_session;
end;
$$;

create or replace function public.join_duo_session_by_code(
  p_code text,
  p_display_name text default null,
  p_avatar_url text default null
)
returns public.duo_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_norm text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_session public.duo_sessions;
  v_active_count int;
  v_already boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if char_length(v_norm) <> 6 then
    raise exception 'Invalid 6-character code';
  end if;

  select * into v_session
  from public.duo_sessions
  where join_code = v_norm
  for update;

  if not found then
    raise exception 'Room not found';
  end if;
  if v_session.status <> 'active' or v_session.expires_at <= now() then
    raise exception 'This room has expired or ended';
  end if;

  select exists (
    select 1 from public.duo_session_members
    where session_id = v_session.id and user_id = v_uid
  ) into v_already;

  if not v_already then
    select count(*) into v_active_count
    from public.duo_session_members
    where session_id = v_session.id and left_at is null;

    if v_active_count >= v_session.max_members then
      raise exception 'This room is full (max % members)', v_session.max_members;
    end if;

    insert into public.duo_session_members (
      session_id, user_id, role, display_name, avatar_url
    ) values (
      v_session.id, v_uid, 'member',
      left(coalesce(nullif(trim(p_display_name), ''), 'Partner'), 80),
      left(p_avatar_url, 500)
    );
  else
    update public.duo_session_members
      set left_at = null,
          display_name = coalesce(left(nullif(trim(p_display_name), ''), 80), display_name),
          avatar_url = coalesce(left(p_avatar_url, 500), avatar_url)
      where session_id = v_session.id and user_id = v_uid;
  end if;

  update public.duo_sessions
    set expires_at = greatest(expires_at, now() + interval '24 hours'),
        updated_at = now()
    where id = v_session.id
    returning * into v_session;

  return v_session;
end;
$$;

create or replace function public.regenerate_duo_code(p_session_id uuid)
returns public.duo_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text;
  v_tries int := 0;
  v_session public.duo_sessions;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_session from public.duo_sessions where id = p_session_id for update;
  if not found or v_session.host_user_id <> v_uid then
    raise exception 'Only the host can regenerate the code';
  end if;

  loop
    v_tries := v_tries + 1;
    v_code := private.generate_duo_join_code();
    exit when not exists (select 1 from public.duo_sessions where join_code = v_code);
    if v_tries > 20 then
      raise exception 'Could not allocate unique join code';
    end if;
  end loop;

  update public.duo_sessions
    set join_code = v_code, updated_at = now()
    where id = p_session_id
    returning * into v_session;

  return v_session;
end;
$$;

-- Metadata-ONLY Admin overview RPC (NEVER exposes ciphertext or plaintext chats)
create or replace function public.admin_get_duo_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_tm_admin() then
    raise exception 'Forbidden';
  end if;

  return jsonb_build_object(
    'sessions', coalesce((
      select jsonb_agg(row_to_json(t))
      from (
        select
          s.id,
          s.join_code,
          s.mode,
          s.max_members,
          s.control_mode,
          s.status,
          s.current_track,
          s.created_at,
          s.updated_at,
          s.expires_at,
          (select count(*)::int from public.duo_session_members m where m.session_id = s.id and m.left_at is null) as active_members,
          (select count(*)::int from public.duo_messages msg where msg.session_id = s.id and msg.expires_at > now()) as message_count
        from public.duo_sessions s
        order by s.updated_at desc
        limit 50
      ) t
    ), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(row_to_json(r))
      from (
        select
          id, session_id, reporter_user_id, reported_user_id,
          reason, reported_message_text, context_messages, status, created_at
        from public.duo_moderation_reports
        order by created_at desc
        limit 50
      ) r
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.cleanup_expired_duo_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.duo_messages where expires_at <= now();
  update public.duo_sessions
    set status = 'ended', updated_at = now()
    where status = 'active' and expires_at <= now();
end;
$$;

revoke all on function public.create_duo_session(text, int, text, text) from public, anon;
grant execute on function public.create_duo_session(text, int, text, text) to authenticated;
revoke all on function public.join_duo_session_by_code(text, text, text) from public, anon;
grant execute on function public.join_duo_session_by_code(text, text, text) to authenticated;
revoke all on function public.regenerate_duo_code(uuid) from public, anon;
grant execute on function public.regenerate_duo_code(uuid) to authenticated;
revoke all on function public.admin_get_duo_overview() from public, anon;
grant execute on function public.admin_get_duo_overview() to authenticated;
revoke all on function public.cleanup_expired_duo_data() from public, anon, authenticated;

-- 5. Realtime Private Channel RLS (topic format: duo:<session_uuid>)
-- Note: realtime.messages already has RLS enabled by Supabase.
drop policy if exists "duo_realtime_select" on realtime.messages;
create policy "duo_realtime_select"
  on realtime.messages for select
  to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and split_part(realtime.topic(), ':', 1) = 'duo'
    and split_part(realtime.topic(), ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and private.is_duo_member(split_part(realtime.topic(), ':', 2)::uuid)
  );

drop policy if exists "duo_realtime_insert" on realtime.messages;
create policy "duo_realtime_insert"
  on realtime.messages for insert
  to authenticated
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and split_part(realtime.topic(), ':', 1) = 'duo'
    and split_part(realtime.topic(), ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and private.is_duo_member(split_part(realtime.topic(), ':', 2)::uuid)
  );

-- 6. Optional pg_cron hourly cleanup (safely skipped if pg_cron extension isn't enabled)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('tm-duo-cleanup')
    where exists (select 1 from cron.job where jobname = 'tm-duo-cleanup');
    perform cron.schedule('tm-duo-cleanup', '15 * * * *', 'select public.cleanup_expired_duo_data();');
  end if;
exception
  when others then
    null;
end $$;
