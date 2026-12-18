begin;

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('00000000-0000-0000-0000-000000000101', 'authenticated', 'authenticated', 'rls-creator@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000102', 'authenticated', 'authenticated', 'rls-assignee@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000103', 'authenticated', 'authenticated', 'rls-participant@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000104', 'authenticated', 'authenticated', 'rls-outsider@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());

insert into public.meetings (id, ref, title, date, created_by)
values ('rls-meeting-visibility', 'RLS-VISIBILITY-TEST', 'RLS visibility test', current_date, '00000000-0000-0000-0000-000000000101');

insert into public.meeting_participants (meeting_id, user_id)
values ('rls-meeting-visibility', '00000000-0000-0000-0000-000000000103');

insert into public.shared_teams (id, data)
values (
  'rls-team-visibility',
  jsonb_build_object(
    'name', 'RLS visibility test',
    'createdBy', '00000000-0000-0000-0000-000000000101',
    'memberIds', jsonb_build_array('00000000-0000-0000-0000-000000000102')
  )
);

insert into public.workspace_records (owner_id, collection, record_id, data)
values (
  '00000000-0000-0000-0000-000000000104',
  'actionItems',
  'rls-action-item-visibility',
  jsonb_build_object(
    'id', 'rls-action-item-visibility',
    'title', 'RLS visibility test',
    'createdBy', '00000000-0000-0000-0000-000000000101',
    'assigneeId', '00000000-0000-0000-0000-000000000102',
    'meetingId', 'rls-meeting-visibility'
  )
);

insert into public.action_items (id, meeting_id, title, created_by, assignee_id)
values (
  'rls-action-item-visibility',
  'rls-meeting-visibility',
  'RLS visibility test',
  '00000000-0000-0000-0000-000000000101',
  '00000000-0000-0000-0000-000000000102'
);

set local role authenticated;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000101', true);
do $$
begin
  if (select count(*) from public.shared_teams where id = 'rls-team-visibility') <> 1 then
    raise exception 'Team creator cannot read their team.';
  end if;
  if (select count(*) from public.workspace_records where record_id = 'rls-action-item-visibility') <> 1 then
    raise exception 'Action item creator cannot read the item.';
  end if;
  if (select count(*) from public.action_items where id = 'rls-action-item-visibility') <> 1 then
    raise exception 'Action item creator cannot read the normalized item.';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000102', true);
do $$
begin
  if (select count(*) from public.shared_teams where id = 'rls-team-visibility') <> 1 then
    raise exception 'Team member cannot read the team.';
  end if;
  if (select count(*) from public.workspace_records where record_id = 'rls-action-item-visibility') <> 1 then
    raise exception 'Action item assignee cannot read the item.';
  end if;
  if (select count(*) from public.action_items where id = 'rls-action-item-visibility') <> 1 then
    raise exception 'Action item assignee cannot read the normalized item.';
  end if;

  update public.workspace_records
  set data = data || jsonb_build_object(
    'progressUpdates',
    jsonb_build_array(jsonb_build_object(
      'id', 'rls-assignee-progress-update',
      'userId', '00000000-0000-0000-0000-000000000102',
      'userName', 'RLS assignee',
      'message', 'Reviewed the initial draft.',
      'createdAt', now()::text
    )),
    'updatedAt', now()::text
  )
  where record_id = 'rls-action-item-visibility';

  if not found then
    raise exception 'Action item assignee could not append an update.';
  end if;

  update public.workspace_records
  set data = jsonb_set(data, '{progressUpdates,0,message}', '"Edited the draft review."')
  where record_id = 'rls-action-item-visibility';

  if not found then
    raise exception 'Action item assignee could not edit their update.';
  end if;

end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000103', true);
do $$
declare
  original_author text;
  original_created_at text;
begin
  if (select count(*) from public.shared_teams where id = 'rls-team-visibility') <> 0 then
    raise exception 'Non-member can read a team.';
  end if;
  if (select count(*) from public.workspace_records where record_id = 'rls-action-item-visibility') <> 1 then
    raise exception 'Meeting participant cannot read the linked action item.';
  end if;
  if (select count(*) from public.action_items where id = 'rls-action-item-visibility') <> 1 then
    raise exception 'Meeting participant cannot read the normalized action item.';
  end if;
  if (
    select data -> 'progressUpdates' -> 0 ->> 'message'
    from public.workspace_records
    where record_id = 'rls-action-item-visibility'
  ) is distinct from 'Edited the draft review.' then
    raise exception 'Meeting participant cannot read the action item update.';
  end if;

  begin
    update public.workspace_records
    set data = jsonb_set(data, '{progressUpdates,0,message}', '"Unauthorized edit"')
    where record_id = 'rls-action-item-visibility';
    raise exception 'Meeting participant could edit another user''s update.';
  exception
    when insufficient_privilege then null;
  end;

  update public.workspace_records
  set data = data || jsonb_build_object(
    'progressUpdates',
    data -> 'progressUpdates' || jsonb_build_array(jsonb_build_object(
      'id', 'rls-participant-progress-update',
      'userId', '00000000-0000-0000-0000-000000000103',
      'userName', 'RLS participant',
      'message', 'Completed a review.',
      'createdAt', now()::text
    )),
    'updatedAt', now()::text
  )
  where record_id = 'rls-action-item-visibility';

  if not found then
    raise exception 'Meeting participant could not append an update.';
  end if;

  select data -> 'progressUpdates' -> 1 ->> 'userName',
    data -> 'progressUpdates' -> 1 ->> 'createdAt'
  into original_author, original_created_at
  from public.workspace_records
  where record_id = 'rls-action-item-visibility';

  update public.workspace_records
  set data = jsonb_set(data, '{progressUpdates,1,message}', '"Completed the review and shared notes."')
  where record_id = 'rls-action-item-visibility';

  if not found then
    raise exception 'Meeting participant could not edit their update.';
  end if;

  if (
    select data -> 'progressUpdates' -> 1 ->> 'userName'
    from public.workspace_records
    where record_id = 'rls-action-item-visibility'
  ) is distinct from original_author
  or (
    select data -> 'progressUpdates' -> 1 ->> 'createdAt'
    from public.workspace_records
    where record_id = 'rls-action-item-visibility'
  ) is distinct from original_created_at then
    raise exception 'Editing a progress update changed its author or timestamp.';
  end if;

  update public.workspace_records
  set data = (data #- '{progressUpdates,1}') || jsonb_build_object('updatedAt', now()::text)
  where record_id = 'rls-action-item-visibility';

  if not found then
    raise exception 'Meeting participant could not delete their update.';
  end if;

  if (
    select jsonb_array_length(data -> 'progressUpdates')
    from public.workspace_records
    where record_id = 'rls-action-item-visibility'
  ) <> 1 then
    raise exception 'Deleting an update removed another participant''s update.';
  end if;

  begin
    update public.workspace_records
    set data = data || jsonb_build_object('status', 'Done')
    where record_id = 'rls-action-item-visibility';
    raise exception 'Meeting participant could change the action item status.';
  exception
    when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000104', true);
do $$
begin
  if (select count(*) from public.shared_teams where id = 'rls-team-visibility') <> 0 then
    raise exception 'Unrelated user can read a team.';
  end if;
  if (select count(*) from public.workspace_records where record_id = 'rls-action-item-visibility') <> 0 then
    raise exception 'Unrelated row owner can read another user action item.';
  end if;
  if (select count(*) from public.action_items where id = 'rls-action-item-visibility') <> 0 then
    raise exception 'Unrelated user can read the normalized action item.';
  end if;

  update public.workspace_records
  set data = data || jsonb_build_object(
    'progressUpdates',
    data -> 'progressUpdates' || jsonb_build_array(jsonb_build_object(
      'id', 'rls-outsider-progress-update',
      'userId', '00000000-0000-0000-0000-000000000104',
      'userName', 'RLS outsider',
      'message', 'Unauthorized',
      'createdAt', now()::text
    ))
  )
  where record_id = 'rls-action-item-visibility';
  if found then
    raise exception 'Unrelated user could append an action item update.';
  end if;
end;
$$;

reset role;
do $$
declare
  recipient_id text;
begin
  foreach recipient_id in array array[
    '00000000-0000-0000-0000-000000000101',
    '00000000-0000-0000-0000-000000000102',
    '00000000-0000-0000-0000-000000000103'
  ] loop
    if not exists (
      select 1
      from public.workspace_records
      where collection = 'notifications'
        and owner_id::text = recipient_id
        and record_id in (
          'action-update:rls-action-item-visibility:rls-assignee-progress-update',
          'action-update:rls-action-item-visibility:rls-participant-progress-update'
        )
    ) then
      raise exception 'Action item updates were not notified to every authorized recipient.';
    end if;
  end loop;

  if exists (
    select 1
    from public.workspace_records
    where collection = 'notifications'
      and owner_id = '00000000-0000-0000-0000-000000000104'
      and record_id like 'action-update:rls-action-item-visibility:%'
  ) then
    raise exception 'An unrelated user received an action item update notification.';
  end if;
end;
$$;
rollback;
