begin;
create table public.designs_meta (
  user_id uuid not null references auth.users on delete cascade,
  local_id text not null, plan_id uuid not null references public.plans on delete cascade,
  room_type text, primary key(user_id,local_id), unique(plan_id)
);
alter table public.designs_meta enable row level security;
revoke all on public.designs_meta from public,anon,authenticated;
grant select on public.designs_meta to authenticated;
create policy read_design_meta on public.designs_meta for select to authenticated using(user_id=auth.uid());

-- First backup is idempotent and private; subsequent edits use the existing
-- cloud editor and its conflict handling.
create function public.back_up_local_design(snapshot jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); local_id text:=snapshot->>'id'; rid uuid;
begin
  if uid is null or local_id is null or length(local_id)>120 or jsonb_typeof(snapshot->'floors') is distinct from 'array' or octet_length(snapshot::text)>6000000 then
    raise exception 'Kein gültiger Entwurf';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text||local_id,0));
  select m.plan_id into rid from public.designs_meta m where m.user_id=uid and m.local_id=snapshot->>'id';
  if rid is not null then return rid; end if;
  insert into public.plans(owner_id,title,doc,is_public)
    values(uid,coalesce(nullif(left(snapshot->>'title',140),''),'Entwurf'),snapshot,false) returning id into rid;
  insert into public.designs_meta values(uid,local_id,rid,snapshot->>'roomType');
  return rid;
end $$;
revoke all on function public.back_up_local_design(jsonb) from public,anon;
grant execute on function public.back_up_local_design(jsonb) to authenticated;
commit;
