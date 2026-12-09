begin;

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
    and (
      (select private.current_workspace_role()) <> 'Guest'
      or (collection = 'meetings' and owner_id = (select auth.uid()))
    )
  );

drop policy if exists "RBAC guest write block meetings" on public.meetings;
create policy "RBAC guest write block meetings"
  on public.meetings
  as restrictive
  for insert
  to authenticated
  with check (
    (select private.can_write_meetings())
    or (
      (select private.current_workspace_role()) = 'Guest'
      and (select private.is_active_workspace_user())
    )
  );

drop policy if exists "RBAC guest write block meeting_participants" on public.meeting_participants;
create policy "RBAC guest write block meeting_participants"
  on public.meeting_participants
  as restrictive
  for insert
  to authenticated
  with check (
    (select private.can_write_meetings())
    or (
      (select private.current_workspace_role()) = 'Guest'
      and (select private.is_active_workspace_user())
    )
  );

drop policy if exists "RBAC guest write block shared_meetings" on public.shared_meetings;
create policy "RBAC guest write block shared_meetings"
  on public.shared_meetings
  as restrictive
  for insert
  to authenticated
  with check (
    (select private.can_write_meetings())
    or (
      (select private.current_workspace_role()) = 'Guest'
      and (select private.is_active_workspace_user())
    )
  );

create policy "RBAC guests read assigned shared meetings"
  on public.shared_meetings
  for select
  to authenticated
  using (
    (select private.current_workspace_role()) = 'Guest'
    and (select private.is_active_workspace_user())
    and coalesce(data ->> 'responsibleId', data ->> 'responsible_id') = (select auth.uid())::text
  );

create policy "RBAC guests read assigned meetings"
  on public.meetings
  for select
  to authenticated
  using (
    (select private.current_workspace_role()) = 'Guest'
    and (select private.is_active_workspace_user())
    and responsible_id = (select auth.uid())::text
  );

create policy "RBAC guests read assigned meeting records"
  on public.workspace_records
  for select
  to authenticated
  using (
    (select private.current_workspace_role()) = 'Guest'
    and (select private.is_active_workspace_user())
    and collection = 'meetings'
    and coalesce(data ->> 'responsibleId', data ->> 'responsible_id') = (select auth.uid())::text
  );

commit;