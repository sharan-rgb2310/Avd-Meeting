begin;

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('00000000-0000-0000-0000-000000000201', 'authenticated', 'authenticated', 'rbac-admin@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{"role":"Admin"}', now(), now()),
  ('00000000-0000-0000-0000-000000000202', 'authenticated', 'authenticated', 'rbac-editor@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{"role":"Editor"}', now(), now()),
  ('00000000-0000-0000-0000-000000000203', 'authenticated', 'authenticated', 'rbac-user@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{"role":"User"}', now(), now()),
  ('00000000-0000-0000-0000-000000000204', 'authenticated', 'authenticated', 'rbac-guest@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{"role":"Guest"}', now(), now()),
  ('00000000-0000-0000-0000-000000000205', 'authenticated', 'authenticated', 'rbac-manager@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{"role":"Manager"}', now(), now());

update public.profiles
set role = case email
  when 'rbac-admin@example.test' then 'Admin'
  when 'rbac-editor@example.test' then 'Editor'
  when 'rbac-user@example.test' then 'User'
  when 'rbac-guest@example.test' then 'Guest'
  when 'rbac-manager@example.test' then 'Manager'
end
where email like 'rbac-%@example.test';

insert into public.meetings (id, ref, title, date, created_by)
values ('rbac-meeting', 'RBAC-TEST', 'RBAC visibility test', current_date, '00000000-0000-0000-0000-000000000201');

insert into public.meetings (id, ref, title, date, created_by, responsible_id)
values (
  'rbac-assigned-normalized-meeting',
  'RBAC-ASSIGNED',
  'Assigned normalized RBAC meeting',
  current_date,
  '00000000-0000-0000-0000-000000000201',
  '00000000-0000-0000-0000-000000000204'
);

insert into public.shared_meetings (id, owner_id, participant_ids, data)
values (
  'rbac-meeting',
  '00000000-0000-0000-0000-000000000201',
  array['00000000-0000-0000-0000-000000000204'],
  '{"title":"RBAC visibility test"}'::jsonb
);

insert into public.shared_meetings (id, owner_id, participant_ids, data)
values (
  'rbac-assigned-meeting',
  '00000000-0000-0000-0000-000000000201',
  '{}',
  '{"title":"Assigned RBAC meeting","responsibleId":"00000000-0000-0000-0000-000000000204"}'::jsonb
);

insert into public.shared_meetings (id, owner_id, participant_ids, data)
values (
  'rbac-private-meeting',
  '00000000-0000-0000-0000-000000000203',
  '{}',
  '{"title":"Private RBAC meeting","createdBy":"00000000-0000-0000-0000-000000000203"}'::jsonb
);

insert into public.shared_meetings (id, owner_id, participant_ids, data)
values (
  'rbac-user-owned-meeting',
  '00000000-0000-0000-0000-000000000203',
  '{}',
  '{"title":"User-owned meeting","createdBy":"00000000-0000-0000-0000-000000000203"}'::jsonb
);

insert into public.workspace_records (owner_id, collection, record_id, data)
values
  ('00000000-0000-0000-0000-000000000201', 'meetings', 'rbac-meeting', '{"id":"rbac-meeting"}'),
  ('00000000-0000-0000-0000-000000000201', 'meetings', 'rbac-assigned-meeting', '{"id":"rbac-assigned-meeting","responsibleId":"00000000-0000-0000-0000-000000000204"}'),
  ('00000000-0000-0000-0000-000000000203', 'meetings', 'rbac-user-owned-meeting', '{"id":"rbac-user-owned-meeting"}'),
  ('00000000-0000-0000-0000-000000000201', 'companies', 'rbac-company', '{"id":"rbac-company"}');

set local role authenticated;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000201', true);
do $$
begin
  if private.current_workspace_role() <> 'Admin'
    or not private.can_access_module('companies')
    or not private.can_delete_workspace_records() then
    raise exception 'Admin role access is not complete.';
  end if;
  update public.profiles set role = 'Guest'
  where id = '00000000-0000-0000-0000-000000000203';
  if not found then
    raise exception 'Admin cannot change user roles.';
  end if;
  update public.profiles set role = 'User'
  where id = '00000000-0000-0000-0000-000000000203';
  if not public.delete_workspace_meeting('rbac-user-owned-meeting') then
    raise exception 'Admin could not delete another user-owned meeting.';
  end if;
  if exists (
    select 1 from public.shared_meetings where id = 'rbac-user-owned-meeting'
  ) or exists (
    select 1 from public.workspace_records
    where collection = 'meetings' and record_id = 'rbac-user-owned-meeting'
  ) then
    raise exception 'Admin cannot delete another user-owned meeting.';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000202', true);
do $$
declare
  admin_name_before text;
begin
  if private.current_workspace_role() <> 'Editor'
    or not private.can_view_user_directory()
    or not private.can_access_module('companies')
    or private.can_delete_workspace_records() then
    raise exception 'Editor role access is incorrect.';
  end if;
  update public.profiles set name = 'Edited by Editor'
  where id = '00000000-0000-0000-0000-000000000203';
  if not found then
    raise exception 'Editor cannot edit another profile.';
  end if;
  update public.profiles set name = 'Edited Guest by Editor'
  where id = '00000000-0000-0000-0000-000000000204';
  if not found then
    raise exception 'Editor cannot edit a Guest profile.';
  end if;
  select name into admin_name_before
  from public.profiles
  where id = '00000000-0000-0000-0000-000000000201';
  update public.profiles set name = 'Unauthorized Editor change'
  where id = '00000000-0000-0000-0000-000000000201';
  if found then
    raise exception 'Editor edited an Admin profile.';
  end if;
  if (select name from public.profiles where id = '00000000-0000-0000-0000-000000000201')
    is distinct from admin_name_before then
    raise exception 'Editor changed Admin profile data.';
  end if;
  begin
    update public.profiles set role = 'Admin'
    where id = '00000000-0000-0000-0000-000000000203';
    raise exception 'Editor changed a user role.';
  exception
    when insufficient_privilege then null;
  end;
  delete from public.workspace_records
  where collection = 'companies' and record_id = 'rbac-company';
  if found then
    raise exception 'Editor deleted an application record.';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000205', true);
do $$
declare
  admin_name_before text;
begin
  if private.current_workspace_role() <> 'Manager'
    or not private.can_view_user_directory()
    or not private.can_edit_profiles()
    or private.can_delete_workspace_records() then
    raise exception 'Manager role access is incorrect.';
  end if;
  update public.profiles set name = 'Edited by Manager'
  where id = '00000000-0000-0000-0000-000000000203';
  if not found then
    raise exception 'Manager cannot edit another profile.';
  end if;
  select name into admin_name_before
  from public.profiles
  where id = '00000000-0000-0000-0000-000000000201';
  update public.profiles set name = 'Unauthorized Manager change'
  where id = '00000000-0000-0000-0000-000000000201';
  if found or (select name from public.profiles where id = '00000000-0000-0000-0000-000000000201')
    is distinct from admin_name_before then
    raise exception 'Manager edited an Admin profile.';
  end if;
  begin
    update public.profiles set role = 'Admin'
    where id = '00000000-0000-0000-0000-000000000203';
    raise exception 'Manager changed a user role.';
  exception
    when insufficient_privilege then null;
  end;
  delete from public.workspace_records
  where collection = 'companies' and record_id = 'rbac-company';
  if found then
    raise exception 'Manager deleted an application record.';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000203', true);
do $$
declare
  delete_denied boolean := false;
begin
  if private.current_workspace_role() <> 'User'
    or not private.can_view_user_directory()
    or private.can_edit_profiles() then
    raise exception 'User role access is incorrect.';
  end if;
  update public.profiles set name = 'Unauthorized update'
  where id = '00000000-0000-0000-0000-000000000203';
  if found then
    raise exception 'User updated a profile.';
  end if;
  if (select count(*) from public.get_guest_meeting_invitees()) <> 0 then
    raise exception 'User can read Guest meeting invitees.';
  end if;
  begin
    perform public.delete_workspace_meeting('rbac-meeting');
  exception
    when sqlstate 'P0001' then delete_denied := true;
  end;
  if not delete_denied then
    raise exception 'User deleted a meeting owned by another user.';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000204', true);
do $$
begin
  if private.current_workspace_role() <> 'Guest'
    or not private.can_access_module('meetings')
    or private.can_access_module('companies')
    or private.can_view_user_directory() then
    raise exception 'Guest module access is incorrect.';
  end if;
  if (select count(*) from public.user_directory) <> 0 then
    raise exception 'Guest can read the user directory.';
  end if;
  if not exists (
      select 1
      from public.get_guest_meeting_invitees()
      where id = '00000000-0000-0000-0000-000000000201'
        and role = 'Admin'
    )
    or not exists (
      select 1
      from public.get_guest_meeting_invitees()
      where id = '00000000-0000-0000-0000-000000000202'
        and role = 'Editor'
    )
    or not exists (
      select 1
      from public.get_guest_meeting_invitees()
      where id = '00000000-0000-0000-0000-000000000204'
        and role = 'Guest'
    )
    or exists (
      select 1
      from public.get_guest_meeting_invitees()
      where role not in ('Admin', 'Editor', 'Guest')
    ) then
    raise exception 'Guest meeting invitees are not restricted to Admin, Editor, and Guest.';
  end if;
  if (select count(*) from public.shared_meetings where id = 'rbac-meeting') <> 1 then
    raise exception 'Guest cannot read a permitted meeting.';
  end if;
  if (select count(*) from public.get_meeting_people('rbac-meeting')) <> 2
    or not exists (
      select 1
      from public.get_meeting_people('rbac-meeting')
      where id = '00000000-0000-0000-0000-000000000201'
        and name is not null
        and role = 'Admin'
    )
    or not exists (
      select 1
      from public.get_meeting_people('rbac-meeting')
      where id = '00000000-0000-0000-0000-000000000204'
        and name is not null
        and role = 'Guest'
    ) then
    raise exception 'Guest cannot resolve names for a permitted meeting.';
  end if;
  if (select count(*) from public.get_meeting_people('rbac-assigned-meeting')) <> 2
    or (select count(*) from public.get_meeting_people('rbac-private-meeting')) <> 0 then
    raise exception 'Meeting people lookup does not respect meeting access.';
  end if;
  if (select count(*) from public.shared_meetings where id = 'rbac-assigned-meeting') <> 1
    or (select count(*) from public.workspace_records where record_id = 'rbac-assigned-meeting') <> 1
    or (select count(*) from public.meetings where id = 'rbac-assigned-normalized-meeting') <> 1 then
    raise exception 'Guest cannot read an assigned meeting.';
  end if;
  insert into public.workspace_records (owner_id, collection, record_id, data)
  values (
    '00000000-0000-0000-0000-000000000204',
    'meetings',
    'rbac-guest-created-meeting',
    '{"id":"rbac-guest-created-meeting","createdBy":"00000000-0000-0000-0000-000000000204"}'::jsonb
  );
  insert into public.shared_meetings (id, owner_id, participant_ids, data)
  values (
    'rbac-guest-created-meeting',
    '00000000-0000-0000-0000-000000000204',
    '{}',
    '{"title":"Guest created meeting","createdBy":"00000000-0000-0000-0000-000000000204"}'::jsonb
  );
  if (select count(*) from public.shared_meetings where id = 'rbac-guest-created-meeting') <> 1
    or (select count(*) from public.workspace_records where record_id = 'rbac-guest-created-meeting') <> 1 then
    raise exception 'Guest cannot create and view a meeting.';
  end if;
  update public.shared_meetings set data = '{"title":"Unauthorized edit"}'::jsonb
  where id = 'rbac-guest-created-meeting';
  if found then
    raise exception 'Guest updated a meeting.';
  end if;
  delete from public.shared_meetings where id = 'rbac-guest-created-meeting';
  if found then
    raise exception 'Guest deleted a meeting.';
  end if;
  begin
    insert into public.companies (id, name)
    values ('rbac-guest-company', 'Guest must not create companies');
    raise exception 'Guest created a company.';
  exception
    when insufficient_privilege then null;
  end;
  if (select count(*) from public.workspace_records where collection = 'companies') <> 0 then
    raise exception 'Guest can read restricted workspace records.';
  end if;
  update public.profiles set name = 'Unauthorized update'
  where id = '00000000-0000-0000-0000-000000000204';
  if found then
    raise exception 'Guest updated a profile.';
  end if;
end
$$;

rollback;
