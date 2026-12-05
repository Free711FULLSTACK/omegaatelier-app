begin;
create table public.ai_jobs (
  id uuid primary key, user_id uuid not null references auth.users on delete cascade,
  kind text not null check(kind in ('redesign','floor-render')), status text not null check(status in ('running','done','failed')),
  input_path text not null, mask_path text, params jsonb not null, output_path text, cost integer not null check(cost>0), error text,
  created_at timestamptz not null default now(), finished_at timestamptz
);
create index ai_jobs_owner on public.ai_jobs(user_id,created_at desc);
create table public.credit_ledger (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  delta integer not null, reason text not null check(reason in ('grant','spend','refund','purchase','bonus')),
  ref_id text not null, created_at timestamptz not null default now(), unique(user_id,reason,ref_id)
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  title text not null, route text not null, created_at timestamptz not null default now()
);
create table public.gallery_items (
  id uuid primary key references public.ai_jobs on delete cascade, user_id uuid not null references auth.users on delete cascade,
  path text not null, title text not null, created_at timestamptz not null default now()
);
create table public.subscriptions (
  stripe_id text primary key, user_id uuid not null references auth.users on delete cascade,
  customer_id text not null, plan_id text not null, status text not null, current_period_end timestamptz, cancel_at_period_end boolean not null default false
);
create table public.offers (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  plan_id text not null, discount_percent integer not null check(discount_percent between 1 and 99),
  starts_at timestamptz not null, ends_at timestamptz not null check(ends_at>starts_at), promotion_id text not null
);
do $$ declare t text; begin
  foreach t in array array['ai_jobs','credit_ledger','notifications','gallery_items','subscriptions','offers'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('grant all on public.%I to service_role',t);
    execute format('create policy own_rows on public.%I for select to authenticated using(user_id=(select auth.uid()))',t);
  end loop;
end $$;
create view public.credit_balance with(security_invoker=true) as
  select user_id, sum(delta) as balance from public.credit_ledger group by user_id;
grant select on public.credit_balance to authenticated, service_role;

-- Hold credits using the open job. The permanent debit and the gallery entry commit together.
create function public.reserve_atelier_job(uid uuid, job uuid, task text, options jsonb, masked boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare available bigint; held bigint; price int; begin
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  if exists(select from public.ai_jobs where id=job and user_id=uid) then return false; end if;
  price := (case task when 'redesign' then 1 when 'floor-render' then 2 end) + (case when options->>'quality'='hd' then 1 else 0 end);
  select coalesce(sum(delta),0) into available from public.credit_ledger where user_id=uid;
  select coalesce(sum(cost),0) into held from public.ai_jobs where user_id=uid and status='running';
  if price is null or available-held<price then raise exception 'Kein ausreichendes Guthaben'; end if;
  insert into public.ai_jobs(id,user_id,kind,status,input_path,mask_path,params,cost)
    values(job,uid,task,'running',uid||'/'||job||'/input.jpg',case when masked then uid||'/'||job||'/mask.png' end,options,price);
  return true;
end $$;
create function public.finish_atelier_job(job uuid, result_path text, failure text)
returns void language plpgsql security definer set search_path='' as $$
declare j public.ai_jobs; begin
  select * into j from public.ai_jobs where id=job for update;
  if not found or j.status <> 'running' then return; end if;
  if result_path is null then
    update public.ai_jobs set status='failed',finished_at=now(),error=coalesce(failure,'Bild konnte nicht erstellt werden.') where id=job;
    insert into public.notifications(user_id,title,route) values(j.user_id,'Bildauftrag beendet. Die reservierten Credits sind wieder verfügbar.','/app/ki');
    return;
  end if;
  insert into public.credit_ledger(user_id,delta,reason,ref_id) values(j.user_id,-j.cost,'spend',j.id::text);
  insert into public.gallery_items(id,user_id,path,title) values(job,j.user_id,result_path,coalesce(nullif(j.params->>'Stil',''),'Raumansicht'));
  update public.ai_jobs set status='done',finished_at=now(),output_path=result_path where id=job;
  insert into public.notifications(user_id,title,route) values(j.user_id,'Dein Bild ist fertig','/app/galerie');
end $$;
revoke all on function public.reserve_atelier_job(uuid,uuid,text,jsonb,boolean),public.finish_atelier_job(uuid,text,text) from public,anon,authenticated;
grant execute on function public.reserve_atelier_job(uuid,uuid,text,jsonb,boolean),public.finish_atelier_job(uuid,text,text) to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('uploads','uploads',false,8388608,array['image/jpeg','image/png']),
 ('renders','renders',false,20971520,array['image/jpeg','image/png','image/webp']);
create policy atelier_private_read on storage.objects for select to authenticated
 using (bucket_id in ('uploads','renders') and (storage.foldername(name))[1]=auth.uid()::text);
alter publication supabase_realtime add table public.ai_jobs, public.notifications, public.gallery_items;
commit;
