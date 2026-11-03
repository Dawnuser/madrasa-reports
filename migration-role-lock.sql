-- ============================================================
-- Madrasa Reports - ROLE LOCKDOWN (run once)
-- Paste into Supabase Dashboard > SQL Editor > Run.
-- Fixes: (1) fail-open self-promotion removed from js/data.js login;
--        (2) RLS hole that let ANY user set their own role to admin.
-- SAFE: touches no reports, students, classes or fees. Only guards
-- the role column on profiles. Nothing is deleted.
-- Order vs the app push does not matter: with this trigger live, the
-- OLD app self-heal errors out loudly instead of silently promoting;
-- the NEW app never attempts a promotion at all.
-- ============================================================

-- 1) GUARD: only the principal (or backend jobs with no login user)
--    may change roles. Everyone keeps editing their own name/phone.
--    Parent self-signup (claim_invite sets role to parent) keeps working.
create or replace function public.prevent_role_escalation()
returns trigger as $func$
begin
  if new.role is distinct from old.role then
    if auth.uid() is null then
      return new;
    end if;
    if exists (select 1 from profiles where id = auth.uid() and role = 'admin') then
      return new;
    end if;
    if new.role = 'parent' then
      return new;
    end if;
    raise exception 'Changing your account role is not allowed. Contact the principal.';
  end if;
  return new;
end;
$func$ language plpgsql security definer set search_path = public;

drop trigger if exists prevent_role_escalation on profiles;
create trigger prevent_role_escalation
  before update on profiles
  for each row execute function public.prevent_role_escalation();

-- ============================================================
-- 2) AUDIT (read-only): run this, principal reviews the result.
--    Exactly ONE row (the principal) should come back. Anyone else
--    listed is stray and must be demoted in step 3.
-- ============================================================
select id, name, role, class_id from profiles where role = 'admin';

-- ============================================================
-- 3) DEMOTE (principal: check step 2 output first, paste the uuid,
--    then run this line on its own):
-- update profiles set role = 'qari' where id = '<paste-uuid-here>';
-- Changing role does NOT touch class_id, reports, fees or parents.
-- Afterwards Qari Anees MUST log out and log back in on his device:
-- his tab keeps the cached principal session until he re-logs-in.
-- ============================================================
