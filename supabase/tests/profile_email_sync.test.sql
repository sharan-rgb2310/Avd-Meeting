begin;

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
  '00000000-0000-0000-0000-000000000401',
  'authenticated',
  'authenticated',
  'email-sync-old@example.test',
  '',
  now(),
  '{"provider":"email","providers":["email"]}',
  '{"name":"Email Sync Test","role":"User","department":"Engineering","title":"Developer"}',
  now(),
  now()
);

update public.profiles
set role = 'Manager',
    status = 'Inactive',
    department = 'Product',
    title = 'Senior Developer'
where id = '00000000-0000-0000-0000-000000000401';

update auth.users
set email = 'email-sync-new@example.test',
    updated_at = now()
where id = '00000000-0000-0000-0000-000000000401';

do $$
begin
  if not exists (
    select 1
    from public.profiles
    where id = '00000000-0000-0000-0000-000000000401'
      and email = 'email-sync-new@example.test'
      and role = 'Manager'
      and status = 'Inactive'
      and department = 'Product'
      and title = 'Senior Developer'
  ) then
    raise exception 'Auth email updates must sync to the matching profile without changing other profile fields.';
  end if;
  if (select count(*) from public.profiles where id = '00000000-0000-0000-0000-000000000401') <> 1 then
    raise exception 'The Auth user ID must continue to identify exactly one profile.';
  end if;
end
$$;

rollback;
