-- migration-site-content-invoker.sql
-- Fixes Supabase Advisor lint: "Security Definer View" — public.site_content_public.
-- The view was SECURITY DEFINER (ran with the owner's rights, bypassing RLS). It now runs with the
-- querying user's rights: the anon visitor reads the public site text through its own read-only
-- policy + a column-limited grant (key, current_text, default_text only).
-- Run once in Supabase Dashboard -> SQL Editor. Resilient to re-runs.

alter view public.site_content_public set (security_invoker = true);

drop policy if exists "site_content public read" on public.site_content;
create policy "site_content public read" on public.site_content
  for select to anon using (true);

grant select (key, current_text, default_text) on public.site_content to anon;
grant select on public.site_content_public to anon, authenticated;

notify pgrst, 'reload schema';

-- housekeeping: a few seeded strings arrived with Windows CRLF line endings — normalise to LF
update public.site_content
  set default_text = replace(replace(default_text, E'\r\n', E'\n'), E'\r', E'\n'),
      current_text = replace(replace(current_text, E'\r\n', E'\n'), E'\r', E'\n')
  where default_text like E'%\r%' or current_text like E'%\r%';
