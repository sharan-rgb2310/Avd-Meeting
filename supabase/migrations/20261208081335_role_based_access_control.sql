begin;

update public.profiles
set role = case lower(coalesce(role, ''))
  when 'admin' then 'Admin'
  when 'editor' then 'Editor'
  when 'guest' then 'Guest'
  when 'viewer' then 'Guest'
  when 'manager' then 'Editor'
  when 'group manager' then 'Editor'
  when 'project manager' then 'Editor'
  else 'User'
end;

alter table public.profiles
  alter column role set default 'User',
  alter column role set not null;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('Admin', 'Editor', 'User', 'Guest'));

create or replace function public.sync_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  display_name text;
  signup_role text;
begin
  if new.email is null then
    return new;
  end if;

  display_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(new.email, '@', 1)
  );
  signup_role := case lower(coalesce(new.raw_user_meta_data ->> 'role', ''))
    when 'user' then 'User'
    when 'guest' then 'Guest'
    else 'User'
  end;

  insert into public.profiles (
    id, email, name, role, status, department, title, created_at, updated_at
  )
  values (
    new.id::text,
    new.email,
    display_name,
    signup_role,
    case when new.invited_at is not null and new.email_confirmed_at is null then 'Invited' else 'Activated' end,
    nullif(btrim(new.raw_user_meta_data ->> 'department'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'title'), ''),
    coalesce(new.created_at, now()),
    now()
  )
  on conflict (id) do update
  set email = excluded.email,
      name = case
        when nullif(btrim(public.profiles.name), '') is null then excluded.name
        else public.profiles.name
      end,
      status = case
        when new.email_confirmed_at is not null
          and public.profiles.status = 'Invited' then 'Activated'
        else public.profiles.status
      end,
      updated_at = now();

  return new;
end;
$$;

create or replace function private.enforce_workspace_admin_limits()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  other_active_admins integer;
begin
  perform pg_advisory_xact_lock(1802968161, 1);

  if tg_op in ('INSERT', 'UPDATE')
    and new.role = 'Admin'
    and new.status = 'Inactive' then
    raise exception 'An inactive account cannot be assigned Admin access.';
  end if;

  if tg_op = 'UPDATE'
    and old.role = 'Admin'
    and old.status = 'Activated'
    and (new.role is distinct from 'Admin' or new.status <> 'Activated') then
    select count(*) into other_active_admins
    from public.profiles
    where role = 'Admin'
      and status = 'Activated'
      and id <> old.id;
    if other_active_admins = 0 then
      raise exception 'At least one active workspace administrator must remain.';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE'
    and old.role = 'Admin'
    and old.status = 'Activated' then
    select count(*) into other_active_admins
    from public.profiles
    where role = 'Admin'
      and status = 'Activated'
      and id <> old.id;
    if other_active_admins = 0 then
      raise exception 'At least one active workspace administrator must remain.';
    end if;
    return old;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function private.current_workspace_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select profile.role
  from public.profiles as profile
  join auth.users as account on account.id::text = profile.id
  where profile.id = (select auth.uid())::text
    and profile.status = 'Activated'
    and (account.banned_until is null or account.banned_until <= now());
$$;

create or replace function private.can_access_module(module_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_active_workspace_user())
    and (
      (select private.current_workspace_role()) <> 'Guest'
      or module_name in ('dashboard', 'meetings')
    );
$$;

create or replace function private.can_view_user_directory()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_active_workspace_user())
    and (select private.current_workspace_role()) in ('Admin', 'Editor', 'User');
$$;

create or replace function private.can_administer_workspace_modules()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_active_workspace_user())
    and (select private.current_workspace_role()) in ('Admin', 'Editor');
$$;

create or replace function private.can_delete_workspace_records()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_active_workspace_user())
    and (select private.current_workspace_role()) not in ('Editor', 'Guest');
$$;

create or replace function private.can_write_meetings()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_active_workspace_user())
    and (select private.current_workspace_role()) <> 'Guest';
$$;

create or replace function private.can_edit_profiles()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_active_workspace_user())
    and (select private.current_workspace_role()) in ('Admin', 'Editor');
$$;

create or replace function private.guard_profile_rbac()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select private.current_workspace_role()) = 'Editor'
    and (new.role is distinct from old.role or new.status is distinct from old.status) then
    raise exception 'Editors cannot change roles or account status.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.current_workspace_role() from public, anon, authenticated;
revoke all on function private.can_access_module(text) from public, anon, authenticated;
revoke all on function private.can_view_user_directory() from public, anon, authenticated;
revoke all on function private.can_administer_workspace_modules() from public, anon, authenticated;
revoke all on function private.can_delete_workspace_records() from public, anon, authenticated;
revoke all on function private.can_write_meetings() from public, anon, authenticated;
revoke all on function private.can_edit_profiles() from public, anon, authenticated;
revoke all on function private.guard_profile_rbac() from public, anon, authenticated;
grant execute on function private.current_workspace_role() to authenticated;
grant execute on function private.can_access_module(text) to authenticated;
grant execute on function private.can_view_user_directory() to authenticated;
grant execute on function private.can_administer_workspace_modules() to authenticated;
grant execute on function private.can_delete_workspace_records() to authenticated;
grant execute on function private.can_write_meetings() to authenticated;
grant execute on function private.can_edit_profiles() to authenticated;

drop trigger if exists guard_profile_rbac on public.profiles;
create trigger guard_profile_rbac
  before update on public.profiles
  for each row execute function private.guard_profile_rbac();

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'profiles'
      and cmd in ('UPDATE', 'ALL')
  loop
    execute format('drop policy %I on public.profiles', existing_policy.policyname);
  end loop;
end
$$;

create policy "RBAC profiles update"
  on public.profiles
  for update
  to authenticated
  using ((select private.can_edit_profiles()))
  with check ((select private.can_edit_profiles()));

drop policy if exists "RBAC directory visibility" on public.profiles;
create policy "RBAC directory visibility"
  on public.profiles
  as restrictive
  for select
  to authenticated
  using (
    (select private.current_workspace_role()) <> 'Guest'
    or id = (select auth.uid())::text
  );

create or replace view public.user_directory
with (security_invoker = true)
as
select id, email, name, department, title, created_at, role, status
from public.profiles
where (select private.can_view_user_directory());

drop policy if exists "RBAC workspace record modules" on public.workspace_records;
create policy "RBAC workspace record modules"
  on public.workspace_records
  as restrictive
  for all
  to authenticated
  using (
    (select private.can_access_module(
      case collection
        when 'actionItems' then 'actionItems'
        when 'settings' then 'settings'
        else collection
      end
    ))
  )
  with check (
    (select private.can_access_module(
      case collection
        when 'actionItems' then 'actionItems'
        when 'settings' then 'settings'
        else collection
      end
    ))
    and (select private.current_workspace_role()) <> 'Guest'
  );

drop policy if exists "RBAC workspace record writes" on public.workspace_records;
create policy "RBAC workspace record writes"
  on public.workspace_records
  as restrictive
  for update
  to authenticated
  using ((select private.current_workspace_role()) <> 'Guest')
  with check ((select private.current_workspace_role()) <> 'Guest');

drop policy if exists "RBAC workspace record deletes" on public.workspace_records;
create policy "RBAC workspace record deletes"
  on public.workspace_records
  as restrictive
  for delete
  to authenticated
  using ((select private.can_delete_workspace_records()));

create policy "RBAC administrators manage all workspace records"
  on public.workspace_records
  for all
  to authenticated
  using (
    (select private.current_workspace_role()) = 'Admin'
    and (select private.is_active_workspace_user())
  )
  with check (
    (select private.current_workspace_role()) = 'Admin'
    and (select private.is_active_workspace_user())
  );

create policy "RBAC editors read workspace records"
  on public.workspace_records
  for select
  to authenticated
  using (
    (select private.current_workspace_role()) = 'Editor'
    and (select private.is_active_workspace_user())
    and collection <> 'settings'
  );

create policy "RBAC editors create workspace records"
  on public.workspace_records
  for insert
  to authenticated
  with check (
    (select private.current_workspace_role()) = 'Editor'
    and (select private.is_active_workspace_user())
    and collection <> 'settings'
    and owner_id = (select auth.uid())
  );

create policy "RBAC editors update workspace records"
  on public.workspace_records
  for update
  to authenticated
  using (
    (select private.current_workspace_role()) = 'Editor'
    and (select private.is_active_workspace_user())
    and collection <> 'settings'
  )
  with check (
    (select private.current_workspace_role()) = 'Editor'
    and (select private.is_active_workspace_user())
    and collection <> 'settings'
  );

do $$
declare
  item record;
  command_name text;
begin
  for item in
    select * from (values
      ('companies', 'companies'),
      ('teams', 'teams'),
      ('shared_teams', 'teams'),
      ('meetings', 'meetings'),
      ('meeting_participants', 'meetings'),
      ('action_items', 'actionItems'),
      ('documents', 'documents'),
      ('notifications', 'notifications'),
      ('activity', 'activity'),
      ('shared_meetings', 'meetings')
    ) as modules(table_name, module_name)
  loop
    foreach command_name in array array['SELECT', 'INSERT', 'UPDATE'] loop
      if command_name = 'SELECT' then
        execute format(
          'create policy %I on public.%I for select to authenticated using ((select private.can_administer_workspace_modules()))',
          'RBAC managers read ' || item.table_name,
          item.table_name
        );
      elsif command_name = 'INSERT' then
        execute format(
          'create policy %I on public.%I for insert to authenticated with check ((select private.can_administer_workspace_modules()))',
          'RBAC managers create ' || item.table_name,
          item.table_name
        );
      else
        execute format(
          'create policy %I on public.%I for update to authenticated using ((select private.can_administer_workspace_modules())) with check ((select private.can_administer_workspace_modules()))',
          'RBAC managers update ' || item.table_name,
          item.table_name
        );
      end if;
    end loop;

    execute format(
      'create policy %I on public.%I for delete to authenticated using ((select private.current_workspace_role()) = ''Admin'' and (select private.is_active_workspace_user()))',
      'RBAC admins delete ' || item.table_name,
      item.table_name
    );

    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using ((select private.can_access_module(%L))) with check ((select private.can_access_module(%L)))',
      'RBAC module access ' || item.table_name,
      item.table_name,
      item.module_name,
      item.module_name
    );
    execute format(
      'create policy %I on public.%I as restrictive for insert to authenticated with check ((select private.can_write_meetings()))',
      'RBAC guest write block ' || item.table_name,
      item.table_name
    );
    execute format(
      'create policy %I on public.%I as restrictive for update to authenticated using ((select private.can_write_meetings())) with check ((select private.can_write_meetings()))',
      'RBAC guest update block ' || item.table_name,
      item.table_name
    );
    execute format(
      'create policy %I on public.%I as restrictive for delete to authenticated using ((select private.can_delete_workspace_records()))',
      'RBAC editor delete block ' || item.table_name,
      item.table_name
    );
  end loop;
end
$$;

drop policy if exists "RBAC form draft module access" on public.form_drafts;
create policy "RBAC form draft module access"
  on public.form_drafts
  as restrictive
  for all
  to authenticated
  using ((select private.can_access_module(module)))
  with check ((select private.can_access_module(module)));

drop policy if exists "RBAC meeting document module access" on storage.objects;
create policy "RBAC meeting document module access"
  on storage.objects
  as restrictive
  for all
  to authenticated
  using (
    bucket_id <> 'meeting-documents'
    or (select private.can_access_module('documents'))
  )
  with check (
    bucket_id <> 'meeting-documents'
    or (select private.can_access_module('documents'))
  );

drop policy if exists "RBAC editor document delete block" on storage.objects;
create policy "RBAC editor document delete block"
  on storage.objects
  as restrictive
  for delete
  to authenticated
  using ((select private.can_delete_workspace_records()));

create policy "RBAC managers read meeting documents"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'meeting-documents'
    and (select private.can_administer_workspace_modules())
  );

create policy "RBAC managers upload meeting documents"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'meeting-documents'
    and (select private.can_administer_workspace_modules())
  );

create policy "RBAC managers update meeting documents"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'meeting-documents'
    and (select private.can_administer_workspace_modules())
  )
  with check (
    bucket_id = 'meeting-documents'
    and (select private.can_administer_workspace_modules())
  );

create policy "RBAC admins delete meeting documents"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'meeting-documents'
    and (select private.current_workspace_role()) = 'Admin'
    and (select private.is_active_workspace_user())
  );

notify pgrst, 'reload schema';
commit;