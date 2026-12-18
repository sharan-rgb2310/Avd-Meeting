drop policy if exists "Authorized collaborators add action item progress"
  on public.workspace_records;
create policy "Authorized collaborators add action item progress"
  on public.workspace_records
  for update
  to authenticated
  using (
    collection = 'actionItems'
    and owner_id <> (select auth.uid())
    and (select private.is_active_workspace_user())
    and (select private.can_view_action_item(
      data ->> 'createdBy',
      data ->> 'assigneeId',
      data ->> 'meetingId'
    ))
  )
  with check (
    collection = 'actionItems'
    and owner_id <> (select auth.uid())
    and (select private.is_active_workspace_user())
    and (select private.can_view_action_item(
      data ->> 'createdBy',
      data ->> 'assigneeId',
      data ->> 'meetingId'
    ))
  );

create or replace function private.guard_workspace_action_item_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  old_updates jsonb;
  new_updates jsonb;
  appended_update jsonb;
  old_update jsonb;
  new_update jsonb;
  candidate_updates jsonb;
  update_index integer;
  changed_index integer;
  changed_count integer;
  valid_change boolean;
begin
  if old.collection = 'actionItems' then
    if old.owner_id <> (select auth.uid()) then
      if old.data ->> 'assigneeId' = (select auth.uid())::text then
        if (new.data - 'status' - 'updatedAt' - 'progressUpdates')
          is distinct from (old.data - 'status' - 'updatedAt' - 'progressUpdates') then
          raise exception 'Assigned users may only change an action item status or append an update.'
            using errcode = '42501';
        end if;
      elsif (new.data - 'updatedAt' - 'progressUpdates')
        is distinct from (old.data - 'updatedAt' - 'progressUpdates') then
        raise exception 'Meeting collaborators may only append an action item update.'
          using errcode = '42501';
      end if;
    end if;

    old_updates := case
      when jsonb_typeof(old.data -> 'progressUpdates') = 'array'
        then old.data -> 'progressUpdates'
      else '[]'::jsonb
    end;
    new_updates := case
      when jsonb_typeof(new.data -> 'progressUpdates') = 'array'
        then new.data -> 'progressUpdates'
      else '[]'::jsonb
    end;

    if (old.data ? 'progressUpdates' and jsonb_typeof(old.data -> 'progressUpdates') <> 'array')
      or (new.data ? 'progressUpdates' and jsonb_typeof(new.data -> 'progressUpdates') <> 'array') then
      raise exception 'Action item updates must be a JSON array.'
        using errcode = '42501';
    end if;

    if new_updates is distinct from old_updates then
      valid_change := false;

      if jsonb_array_length(new_updates) = jsonb_array_length(old_updates) + 1 then
        if (
          select coalesce(jsonb_agg(update_entry order by ordinal), '[]'::jsonb)
          from jsonb_array_elements(new_updates) with ordinality as entries(update_entry, ordinal)
          where ordinal <= jsonb_array_length(old_updates)
        ) is not distinct from old_updates then
          appended_update := new_updates -> -1;
          valid_change := jsonb_typeof(appended_update) = 'object'
            and (appended_update ->> 'userId') = (select auth.uid())::text
            and nullif(btrim(appended_update ->> 'id'), '') is not null
            and nullif(btrim(appended_update ->> 'userName'), '') is not null
            and nullif(btrim(appended_update ->> 'message'), '') is not null
            and nullif(appended_update ->> 'createdAt', '') is not null
            and not exists (
              select 1
              from jsonb_array_elements(old_updates) as existing(update_entry)
              where existing.update_entry ->> 'id' = appended_update ->> 'id'
            );
        end if;
      elsif jsonb_array_length(new_updates) = jsonb_array_length(old_updates) then
        changed_count := 0;
        changed_index := null;

        if jsonb_array_length(old_updates) > 0 then
          for update_index in 0..jsonb_array_length(old_updates) - 1 loop
            if (old_updates -> update_index) is distinct from (new_updates -> update_index) then
              changed_count := changed_count + 1;
              changed_index := update_index;
            end if;
          end loop;
        end if;

        if changed_count = 1 then
          old_update := old_updates -> changed_index;
          new_update := new_updates -> changed_index;
          valid_change := (old_update ->> 'userId') = (select auth.uid())::text
            and (new_update ->> 'userId') = (select auth.uid())::text
            and (old_update - 'message') is not distinct from (new_update - 'message')
            and jsonb_typeof(new_update -> 'message') = 'string'
            and nullif(btrim(new_update ->> 'message'), '') is not null;
        end if;
      elsif jsonb_array_length(old_updates) > 0
        and jsonb_array_length(new_updates) = jsonb_array_length(old_updates) - 1 then
        for update_index in 0..jsonb_array_length(old_updates) - 1 loop
          old_update := old_updates -> update_index;
          if (old_update ->> 'userId') = (select auth.uid())::text then
            select coalesce(jsonb_agg(update_entry order by ordinal), '[]'::jsonb)
            into candidate_updates
            from jsonb_array_elements(old_updates) with ordinality as entries(update_entry, ordinal)
            where ordinal <> update_index + 1;

            if candidate_updates is not distinct from new_updates then
              valid_change := true;
              exit;
            end if;
          end if;
        end loop;
      end if;

      if not coalesce(valid_change, false) then
        raise exception 'Users may only add, edit, or delete their own action item updates.'
          using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;