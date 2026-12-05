-- Run after the Atelier migrations in an isolated Supabase test database.
-- The two disposable users and all changes are rolled back.
begin;
insert into auth.users(id) values ('d59fe973-d6dd-478e-a4aa-4ac2855ab101'),('d59fe973-d6dd-478e-a4aa-4ac2855ab102');
insert into public.credit_ledger(user_id,delta,reason,ref_id) values ('d59fe973-d6dd-478e-a4aa-4ac2855ab101',1,'grant','test'),('d59fe973-d6dd-478e-a4aa-4ac2855ab102',99,'grant','test');
set local role authenticated;
select set_config('request.jwt.claim.sub','d59fe973-d6dd-478e-a4aa-4ac2855ab101',true);
do $$ begin
  if (select count(*) from public.credit_balance)<>1 or (select balance from public.credit_balance)<>1 then raise exception 'Saldo-Isolation fehlgeschlagen'; end if;
  if has_table_privilege(current_user,'public.credit_ledger','INSERT') then raise exception 'Ledger für Clients beschreibbar'; end if;
  if has_function_privilege(current_user,'public.finish_atelier_job(uuid,text,text)','EXECUTE') then raise exception 'Client kann fremde Jobs abschließen'; end if;
end $$;
reset role;
do $$ declare uid uuid:='d59fe973-d6dd-478e-a4aa-4ac2855ab101'; j uuid:=gen_random_uuid(); second_job uuid:=gen_random_uuid(); begin
  if not public.reserve_atelier_job(uid,j,'redesign','{"quality":"standard"}',false) then raise exception 'Reservierung fehlt'; end if;
  if public.reserve_atelier_job(uid,j,'redesign','{"quality":"standard"}',false) then raise exception 'Doppelte Reservierung'; end if;
  begin
    perform public.reserve_atelier_job(uid,second_job,'redesign','{"quality":"standard"}',false);
    raise exception 'Überbuchung möglich';
  exception when raise_exception then
    if sqlerrm<>'Kein ausreichendes Guthaben' then raise; end if;
  end;
  perform public.finish_atelier_job(j,null,'Testabbruch');
  perform public.reserve_atelier_job(uid,second_job,'redesign','{"quality":"standard"}',false);
  perform public.finish_atelier_job(second_job,'test.jpg',null);
  perform public.finish_atelier_job(second_job,'test.jpg',null);
  if (select sum(delta) from public.credit_ledger where user_id=uid)<>0 then raise exception 'Saldo nach Wiederholung falsch'; end if;
  if (select count(*) from public.gallery_items where id=second_job)<>1 then raise exception 'Galerie-Eintrag fehlt'; end if;
end $$;
rollback;
