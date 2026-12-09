begin;

create or replace function private.guard_profile_rbac()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select private.current_workspace_role()) = 'Editor' then
    if old.role = 'Admin' then
      raise exception 'Editors cannot edit Admin profiles.'
        using errcode = '42501';
    end if;
    if new.role is distinct from old.role or new.status is distinct from old.status then
      raise exception 'Editors cannot change roles or account status.'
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
      (select private.current_workspace_role()) <> 'Editor'
      or role <> 'Admin'
    )
  )
  with check (
    (select private.can_edit_profiles())
    and (
      (select private.current_workspace_role()) <> 'Editor'
      or role <> 'Admin'
    )
  );

commit;