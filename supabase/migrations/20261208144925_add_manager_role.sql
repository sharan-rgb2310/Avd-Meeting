begin;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('Admin', 'Manager', 'Editor', 'User', 'Guest'));

create or replace function private.can_view_user_directory()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_active_workspace_user())
    and (select private.current_workspace_role()) in ('Admin', 'Manager', 'Editor', 'User');
$$;

create or replace function private.can_delete_workspace_records()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_active_workspace_user())
    and (select private.current_workspace_role()) not in ('Editor', 'Guest', 'Manager');
$$;

create or replace function private.can_edit_profiles()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_active_workspace_user())
    and (select private.current_workspace_role()) in ('Admin', 'Manager', 'Editor');
$$;

create or replace function private.guard_profile_rbac()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select private.current_workspace_role()) in ('Editor', 'Manager') then
    if old.role = 'Admin' then
      raise exception 'Editors and Managers cannot edit Admin profiles.'
        using errcode = '42501';
    end if;
    if new.role is distinct from old.role or new.status is distinct from old.status then
      raise exception 'Editors and Managers cannot change roles or account status.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop policy if exists "RBAC profiles update" on public.profiles;
create policy "RBAC profiles update"
  on public.profiles
  for update
  to authenticated
  using (
    (select private.can_edit_profiles())
    and (
      (select private.current_workspace_role()) not in ('Editor', 'Manager')
      or role <> 'Admin'
    )
  )
  with check (
    (select private.can_edit_profiles())
    and (
      (select private.current_workspace_role()) not in ('Editor', 'Manager')
      or role <> 'Admin'
    )
  );

commit;