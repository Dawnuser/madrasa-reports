-- ============================================================
-- Madrasa Dar ul Ma'arij -- Backfill per-month fee amounts (one-time)
-- Paste into Supabase Dashboard -> SQL Editor -> Run
-- Fills fee_payments.amount ONLY where it is still NULL (marks made
-- before the snapshot system went live). Rows already stamped, and
-- leave rows (amount 0), are untouched.
-- Value used: the student's current fee_settings amount, else 25 for
-- full-time / 18 for part-time (same rule the app uses for new marks).
-- Safe to re-run: already-filled rows are skipped by the WHERE clause.
-- ============================================================

update fee_payments p
set amount = coalesce(
  (select f.amount from fee_settings f where f.student_id = p.student_id),
  case when (select s.full_time from students s where s.id = p.student_id) is false then 18 else 25 end
)
where p.amount is null and coalesce(p.on_leave, false) = false;
