begin;
alter table public.ai_jobs drop constraint ai_jobs_kind_check;
alter table public.ai_jobs add check(kind in ('redesign','floor-render','detect-walls'));
alter table public.ai_jobs add column wall_proposals jsonb;
create or replace function public.reserve_atelier_job(uid uuid, job uuid, task text, options jsonb, masked boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare available bigint; held bigint; price int; begin
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  if exists(select from public.ai_jobs where id=job and user_id=uid) then return false; end if;
  price := (case task when 'redesign' then 1 when 'floor-render' then 2 when 'detect-walls' then 2 end) + (case when options->>'quality'='hd' and task<>'detect-walls' then 1 else 0 end);
  select coalesce(sum(delta),0) into available from public.credit_ledger where user_id=uid;
  select coalesce(sum(cost),0) into held from public.ai_jobs where user_id=uid and status='running';
  if price is null or available-held<price then raise exception 'Kein ausreichendes Guthaben'; end if;
  insert into public.ai_jobs(id,user_id,kind,status,input_path,mask_path,params,cost)
    values(job,uid,task,'running',uid||'/'||job||'/input.jpg',case when masked then uid||'/'||job||'/mask.png' end,options,price);
  return true;
end $$;
create function public.finish_atelier_walls(job uuid, segments jsonb) returns void language plpgsql security definer set search_path='' as $$
declare j public.ai_jobs; begin
  select * into j from public.ai_jobs where id=job for update;
  if not found or j.status<>'running' or j.kind<>'detect-walls' then return; end if;
  if jsonb_typeof(segments)<>'array' or jsonb_array_length(segments) not between 1 and 500 then raise exception 'Keine gültigen Wandvorschläge'; end if;
  insert into public.credit_ledger(user_id,delta,reason,ref_id) values(j.user_id,-j.cost,'spend',j.id::text);
  update public.ai_jobs set status='done',finished_at=now(),wall_proposals=segments where id=job;
  insert into public.notifications(user_id,title,route) values(j.user_id,'Wandvorschläge sind bereit','/plan/draft-'||(j.params->>'designId')||'?wandjob='||job::text);
end $$;
revoke all on function public.finish_atelier_walls(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.finish_atelier_walls(uuid,jsonb) to service_role;
commit;
