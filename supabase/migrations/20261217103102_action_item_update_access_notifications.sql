create or replace function private.can_view_action_item(
  p_creator_id text,
  p_assignee_id text,
  p_meeting_id text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
  and coalesce((
      p_creator_id = (select auth.uid())::text
      or p_assignee_id = (select auth.uid())::text
      or exists (
        select 1
        from public.profiles as profile
        where profile.id = (select auth.uid())::text
          and profile.role in ('Admin', 'Editor')
      )
      or exists (
        select 1
        from public.shared_meetings as meeting
        where meeting.id = p_meeting_id
          and (
            meeting.owner_id = (select auth.uid())
            or (select auth.uid())::text = any(meeting.participant_ids)
          )
      )
      or exists (
        select 1
        from public.meetings as meeting
        where meeting.id = p_meeting_id
          and (
            meeting.created_by = (select auth.uid())::text
            or exists (
              select 1
              from public.meeting_participants as participant
              where participant.meeting_id = meeting.id
                and participant.user_id = (select auth.uid())::text
            )
          )
      )
    ), false);
$$;

revoke all on function private.can_view_action_item(text, text, text) from public, anon;
grant execute on function private.can_view_action_item(text, text, text) to authenticated;

create or replace function private.notify_action_item_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_updates jsonb := '[]'::jsonb;
  new_updates jsonb;
  update_entry jsonb;
  recipient_id text;
  recipient_role text;
  notification_link text;
  notification_record_id text;
begin
  if new.collection <> 'actionItems'
    or (select auth.uid()) is null
    or not (select private.is_active_workspace_user())
    or not coalesce((select private.can_view_action_item(
      new.data ->> 'createdBy',
      new.data ->> 'assigneeId',
      new.data ->> 'meetingId'
    )), false) then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    old_updates := case
      when jsonb_typeof(old.data -> 'progressUpdates') = 'array'
        then old.data -> 'progressUpdates'
      else '[]'::jsonb
    end;
  end if;

  new_updates := case
    when jsonb_typeof(new.data -> 'progressUpdates') = 'array'
      then new.data -> 'progressUpdates'
    else '[]'::jsonb
  end;

  for update_entry in
    select entry.value
    from jsonb_array_elements(new_updates) as entry(value)
    where nullif(btrim(entry.value ->> 'id'), '') is not null
      and (entry.value ->> 'userId') = (select auth.uid())::text
      and not exists (
        select 1
        from jsonb_array_elements(old_updates) as previous(value)
        where previous.value ->> 'id' = entry.value ->> 'id'
      )
  loop
    notification_record_id := 'action-update:' || new.record_id || ':' || (update_entry ->> 'id');

    for recipient_id, recipient_role in
      select profile.id, profile.role
      from public.profiles as profile
      join auth.users as account on account.id::text = profile.id
      where profile.status = 'Activated'
        and (account.banned_until is null or account.banned_until <= now())
        and (
          profile.id in (new.data ->> 'createdBy', new.data ->> 'assigneeId')
          or profile.role in ('Admin', 'Editor')
          or exists (
            select 1
            from public.shared_meetings as meeting
            where meeting.id = new.data ->> 'meetingId'
              and (
                meeting.owner_id::text = profile.id
                or profile.id = any(meeting.participant_ids)
              )
          )
          or exists (
            select 1
            from public.meetings as meeting
            where meeting.id = new.data ->> 'meetingId'
              and (
                meeting.created_by = profile.id
                or exists (
                  select 1
                  from public.meeting_participants as participant
                  where participant.meeting_id = meeting.id
                    and participant.user_id = profile.id
                )
              )
          )
        )
    loop
      notification_link := case
        when recipient_role = 'Guest'
          and nullif(btrim(new.data ->> 'meetingId'), '') is not null
          then '/meetings/' || (new.data ->> 'meetingId') || '?updates=' || new.record_id
        else '/action-items?updates=' || new.record_id
      end;

      insert into public.workspace_records (owner_id, collection, record_id, data)
      values (
        recipient_id::uuid,
        'notifications',
        notification_record_id,
        jsonb_build_object(
          'id', notification_record_id,
          'type', 'action',
          'title', coalesce(nullif(btrim(new.data ->> 'title'), ''), 'Action item update'),
          'body', coalesce(nullif(btrim(update_entry ->> 'userName'), ''), 'Workspace user')
            || ' posted an update: ' || (update_entry ->> 'message'),
          'createdAt', update_entry ->> 'createdAt',
          'read', false,
          'link', notification_link,
          'actionItemId', new.record_id,
          'actionUpdateId', update_entry ->> 'id'
        )
      )
      on conflict (owner_id, collection, record_id) do nothing;
    end loop;
  end loop;

  return new;
end;
$$;

revoke all on function private.notify_action_item_progress() from public, anon, authenticated;
drop trigger if exists notify_action_item_progress_after_write on public.workspace_records;
create trigger notify_action_item_progress_after_write
  after insert or update on public.workspace_records
  for each row execute function private.notify_action_item_progress();

notify pgrst, 'reload schema';