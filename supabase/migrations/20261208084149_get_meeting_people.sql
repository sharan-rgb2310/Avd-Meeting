create or replace function public.get_meeting_people(p_meeting_id text)
returns table (id text, name text, role text)
language sql
stable
security definer
set search_path = ''
as $$
  with permitted_meeting as (
    select meeting.owner_id::text as owner_id, meeting.participant_ids, meeting.data
    from public.shared_meetings as meeting
    where meeting.id = p_meeting_id
      and exists (
        select 1
        from public.profiles as requester
        join auth.users as account
          on account.id::text = requester.id
        where requester.id = (select auth.uid())::text
          and requester.status = 'Activated'
          and (account.banned_until is null or account.banned_until <= now())
          and (
            requester.role in ('Admin', 'Editor')
            or meeting.owner_id = (select auth.uid())
            or (select auth.uid())::text = any(meeting.participant_ids)
            or meeting.data ->> 'createdBy' = (select auth.uid())::text
            or meeting.data ->> 'responsibleId' = (select auth.uid())::text
            or exists (
              select 1
              from public.meeting_participants as participant
              where participant.meeting_id = p_meeting_id
                and participant.user_id::text = (select auth.uid())::text
            )
            or exists (
              select 1
              from jsonb_array_elements(
                case
                  when jsonb_typeof(meeting.data -> 'participants') = 'array'
                    then meeting.data -> 'participants'
                  else '[]'::jsonb
                end
              ) as participant(data)
              where participant.data ->> 'userId' = (select auth.uid())::text
            )
          )
      )
  ),
  meeting_person_ids as (
    select meeting.owner_id as person_id
    from permitted_meeting as meeting
    union
    select participant.person_id
    from permitted_meeting as meeting
    cross join lateral unnest(meeting.participant_ids) as participant(person_id)
    union
    select nullif(meeting.data ->> 'createdBy', '')
    from permitted_meeting as meeting
    union
    select nullif(meeting.data ->> 'responsibleId', '')
    from permitted_meeting as meeting
    union
    select nullif(participant.data ->> 'userId', '')
    from permitted_meeting as meeting
    cross join lateral jsonb_array_elements(
      case
        when jsonb_typeof(meeting.data -> 'participants') = 'array'
          then meeting.data -> 'participants'
        else '[]'::jsonb
      end
    ) as participant(data)
  )
  select profile.id, profile.name, profile.role
  from public.profiles as profile
  join meeting_person_ids as person
    on person.person_id = profile.id;
$$;

revoke all on function public.get_meeting_people(text) from public, anon, authenticated;
grant execute on function public.get_meeting_people(text) to authenticated;

notify pgrst, 'reload schema';