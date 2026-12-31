-- Travel Moods: Duo Voice Clip Notes (E2EE) + 24-Hour Auto-Delete Retention
-- Notes:
--   1. Reduces chat/note retention from 3 days to 24 hours.
--   2. Allows msg_type = 'voice' (tiny encrypted metadata in duo_messages; encrypted .bin audio in private Storage bucket).
--   3. Storage bucket `duo-voice-notes` is private (public = false) and max 512 KB per encrypted clip.
--   4. Zero admin SELECT policy on duo_messages OR duo-voice-notes (true End-to-End Encryption).

-- 1. Switch duo_messages retention to 24 hours and allow 'voice' msg_type
alter table public.duo_messages
  alter column expires_at set default (now() + interval '24 hours');

alter table public.duo_messages
  drop constraint if exists duo_messages_msg_type_check;
alter table public.duo_messages
  add constraint duo_messages_msg_type_check
  check (msg_type in ('chat', 'song_note', 'voice'));

-- Trim existing messages to 24h max retention and remove already-expired rows
update public.duo_messages
  set expires_at = least(expires_at, created_at + interval '24 hours')
  where expires_at > created_at + interval '24 hours';

delete from public.duo_messages where expires_at <= now();

-- 2. Private Storage bucket for E2EE voice note binaries (.bin)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('duo-voice-notes', 'duo-voice-notes', false, 524288, array['application/octet-stream'])
on conflict (id) do update set
  public = false,
  file_size_limit = 524288,
  allowed_mime_types = array['application/octet-stream'];

-- Member-only RLS on storage.objects (path format: <session_uuid>/<msg_uuid>.bin)
drop policy if exists "duo_voice_select_member" on storage.objects;
create policy "duo_voice_select_member"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'duo-voice-notes'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and private.is_duo_member(((storage.foldername(name))[1])::uuid)
    and created_at > (now() - interval '24 hours')
  );

drop policy if exists "duo_voice_insert_member" on storage.objects;
create policy "duo_voice_insert_member"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'duo-voice-notes'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and private.is_duo_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "duo_voice_delete_member" on storage.objects;
create policy "duo_voice_delete_member"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'duo-voice-notes'
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and private.is_duo_member(((storage.foldername(name))[1])::uuid)
  );

-- 3. Update cleanup job to purge expired messages AND 24h-old voice clips
create or replace function public.cleanup_expired_duo_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.duo_messages where expires_at <= now();
  delete from storage.objects
    where bucket_id = 'duo-voice-notes'
      and created_at <= (now() - interval '24 hours');
  update public.duo_sessions
    set status = 'ended', updated_at = now()
    where status = 'active' and expires_at <= now();
end;
$$;

revoke all on function public.cleanup_expired_duo_data() from public, anon, authenticated;
