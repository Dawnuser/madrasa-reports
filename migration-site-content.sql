-- migration-site-content.sql — visitor-site text store for site-editor.html
-- 2026-12-22. Additive only: one new table + one view; no existing table or data is touched.
-- Run in Supabase Dashboard → SQL Editor BEFORE pushing site-editor.html.

create table if not exists public.site_content (
  key          text primary key,
  lang         text not null check (lang in ('ar', 'ur', 'en')),
  section      text not null,
  seq          int  not null default 0,
  default_text text not null,
  current_text text,
  updated_at   timestamptz default now(),
  updated_by   text
);

alter table public.site_content enable row level security;

-- logged-in staff can read the table (the content is public on the site anyway)
drop policy if exists "site_content read" on public.site_content;
create policy "site_content read" on public.site_content
  for select using (auth.role() = 'authenticated');

-- only the principal (profiles.role = 'admin') may add or change the site text
drop policy if exists "site_content insert admin" on public.site_content;
create policy "site_content insert admin" on public.site_content
  for insert with check (
    auth.role() = 'authenticated'
    and exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
  );

drop policy if exists "site_content update admin" on public.site_content;
create policy "site_content update admin" on public.site_content
  for update
  using (
    auth.role() = 'authenticated'
    and exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
  )
  with check (
    auth.role() = 'authenticated'
    and exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
  );

revoke all on public.site_content from anon;
grant select, insert, update on public.site_content to authenticated;

-- public read-only view used by the visitor site (content.js):
-- current wording when the principal has edited the field, otherwise the built-in default.
-- security_invoker: the view runs with the QUERYING user's rights (no definer bypass) —
-- this clears Supabase Advisor's "Security Definer View" lint. anon therefore gets its own
-- read-only policy + column-limited grant on the base table (public site text only).
create or replace view public.site_content_public
with (security_invoker = true) as
  select key, coalesce(nullif(current_text, ''), default_text) as text
  from public.site_content;

drop policy if exists "site_content public read" on public.site_content;
create policy "site_content public read" on public.site_content
  for select to anon using (true);

grant select (key, current_text, default_text) on public.site_content to anon;
grant select on public.site_content_public to anon, authenticated;

-- ask PostgREST to pick up the new view immediately
notify pgrst, 'reload schema';
