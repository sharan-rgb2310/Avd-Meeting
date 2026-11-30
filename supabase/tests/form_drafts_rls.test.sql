begin;

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('00000000-0000-0000-0000-000000000301', 'authenticated', 'authenticated', 'draft-owner@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000302', 'authenticated', 'authenticated', 'draft-outsider@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());

insert into public.form_drafts (draft_id, user_id, module, scope, payload)
values (
  '00000000-0000-0000-0000-000000000303',
  '00000000-0000-0000-0000-000000000301',
  'meetings',
  'create',
  '{"title":"Private draft"}'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000301', true);

do $$
begin
  if (select count(*) from public.form_drafts) <> 1 then
    raise exception 'A user cannot read their own form draft.';
  end if;
  update public.form_drafts
  set payload = '{"title":"Updated draft"}'
  where draft_id = '00000000-0000-0000-0000-000000000303';
  if not found then
    raise exception 'A user cannot update their own form draft.';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000302', true);

do $$
declare
  affected_rows integer;
begin
  if (select count(*) from public.form_drafts) <> 0 then
    raise exception 'A user can read another user’s form draft.';
  end if;
  update public.form_drafts
  set payload = '{"title":"Unauthorized update"}'
  where draft_id = '00000000-0000-0000-0000-000000000303';
  get diagnostics affected_rows = row_count;
  if affected_rows <> 0 then
    raise exception 'A user can update another user’s form draft.';
  end if;
  begin
    insert into public.form_drafts (user_id, module, scope, payload)
    values (
      '00000000-0000-0000-0000-000000000301',
      'meetings',
      'unauthorized',
      '{"title":"Unauthorized draft"}'
    );
    raise exception 'A user can create a form draft for another user.';
  exception
    when insufficient_privilege then null;
  end;
end;
$$;

reset role;
rollback;
