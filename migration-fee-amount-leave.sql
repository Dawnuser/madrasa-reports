-- ============================================================
-- Madrasa Dar ul Ma'arij -- Fee amount snapshot + Leave months
-- Paste into Supabase Dashboard → SQL Editor → Run
-- BEFORE pushing the app code that relies on these columns.
-- (Additive: old app versions keep working fine.)
-- ============================================================

-- 1) Per-month amount snapshot: records what the student actually
--    owed that month, so later edits to fee_settings never rewrite
--    history. NULL = legacy rows marked before this migration.
alter table fee_payments add column if not exists amount numeric(6,2);

-- 2) Leave months: no fee owed. Stored with amount 0, paid false.
alter table fee_payments add column if not exists on_leave boolean not null default false;

-- 3) Let qaris UNCHECK leave (delete leave rows) in their own class.
--    They already hold INSERT + UPDATE; this DELETE is scoped to
--    leave rows only — real payment marks cannot be wiped by qaris.
drop policy if exists "qari delete leave" on fee_payments;
create policy "qari delete leave" on fee_payments
  for delete
  using (
    auth.role() = 'authenticated' and fee_payments.on_leave = true and exists (
      select 1 from profiles p, students s
      where p.id = auth.uid() and s.id = fee_payments.student_id and s.class_id = p.class_id
    )
  );
