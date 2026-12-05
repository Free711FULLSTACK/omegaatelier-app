begin;
create function public.expire_atelier_jobs() returns void language plpgsql security definer set search_path='' as $$
declare stale uuid; begin
  for stale in select id from public.ai_jobs where status='running' and created_at<now()-interval '10 minutes' for update skip locked loop
    perform public.finish_atelier_job(stale,null,'Der Bilddienst hat das Zeitlimit erreicht. Deine Credits sind wieder verfügbar.');
  end loop;
end $$;
revoke all on function public.expire_atelier_jobs() from public,anon,authenticated;
grant execute on function public.expire_atelier_jobs() to service_role;
-- Supabase Cron, when already available, also releases interrupted jobs without a new request.
do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    execute 'select cron.schedule(''atelier-job-recovery'',''*/5 * * * *'',''select public.expire_atelier_jobs()'')';
  end if;
end $$;
commit;
