create table public.form_drafts (
  draft_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  module text not null check (module in ('meetings', 'companies', 'actionItems', 'documents', 'teams')),
  scope text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (user_id, module, scope)
);

alter table public.form_drafts enable row level security;

revoke all on table public.form_drafts from anon, public;
grant select, insert, update, delete on table public.form_drafts to authenticated;

create policy "Users read own form drafts"
  on public.form_drafts
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Users create own form drafts"
  on public.form_drafts
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy "Users update own form drafts"
  on public.form_drafts
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users delete own form drafts"
  on public.form_drafts
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public)
values ('form-drafts', 'form-drafts', false)
on conflict (id) do update
set public = excluded.public;

create policy "Users read own form draft attachments"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'form-drafts'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users upload own form draft attachments"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'form-drafts'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users update own form draft attachments"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'form-drafts'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'form-drafts'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users delete own form draft attachments"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'form-drafts'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );