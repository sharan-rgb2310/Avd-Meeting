create or replace function public.get_guest_meeting_invitees()
returns table (id text, name text, role text, department text)
language sql
stable
security definer
set search_path = ''
as $$
  select invitee.id, invitee.name, invitee.role, invitee.department
  from public.profiles as invitee
  join auth.users as invitee_account
    on invitee_account.id::text = invitee.id
  where invitee.role in ('Admin', 'Editor', 'Guest')
    and invitee.status = 'Activated'
    and (invitee_account.banned_until is null or invitee_account.banned_until <= now())
    and exists (
      select 1
      from public.profiles as requester
      join auth.users as requester_account
        on requester_account.id::text = requester.id
      where requester.id = (select auth.uid())::text
        and requester.role = 'Guest'
        and requester.status = 'Activated'
        and (requester_account.banned_until is null or requester_account.banned_until <= now())
    )
  order by invitee.name;
$$;

revoke all on function public.get_guest_meeting_invitees() from public, anon, authenticated;
grant execute on function public.get_guest_meeting_invitees() to authenticated;

notify pgrst, 'reload schema';