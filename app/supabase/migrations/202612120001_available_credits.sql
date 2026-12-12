begin;
-- Keep the posted balance for older clients. Compute both numbers in the same
-- snapshot so a finishing job cannot be counted as both a hold and a debit.
create or replace view public.credit_balance with (security_invoker = true) as
  with posted as (
    select user_id, sum(delta) as balance from public.credit_ledger group by user_id
  ), holds as (
    select user_id, sum(cost) as reserved from public.ai_jobs
    where status = 'running' group by user_id
  )
  select user_id, balance, coalesce(reserved, 0) as reserved,
         balance - coalesce(reserved, 0) as available
  from posted left join holds using (user_id);
create index if not exists ai_jobs_pending_owner on public.ai_jobs(user_id) where status = 'running';
commit;
