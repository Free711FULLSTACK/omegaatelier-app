-- Runde 18 (Claude): Öffentlich geteilte Pläne nur ohne Standort, Geräte und Fotos.
-- Vorher gab die Policy `plans_public_read` bei is_public = true das komplette doc frei,
-- inklusive doc.geo (Adresse/Koordinaten) und der Smart-Home-Geräte je Etage.
-- Eigentümer lesen weiter über `plans_owner_all`; Fremde nur noch über die View.

create or replace function public.plan_public_doc(d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(d -> 'floors') = 'array'
    then (d - 'geo' - 'site' - 'photos' - 'address')
         || jsonb_build_object('floors', (select coalesce(jsonb_agg((f - 'photos') || jsonb_build_object('devices', '[]'::jsonb)), '[]'::jsonb)
                                          from jsonb_array_elements(d -> 'floors') f))
    else d - 'geo' - 'site' - 'photos' - 'address' end
$$;

-- Bewusst ohne security_invoker: die View liest als Eigentümer (umgeht RLS) und gibt
-- ausschließlich öffentliche Zeilen in bereinigter Form heraus.
create or replace view public.public_plans as
  select id, title, public.plan_public_doc(doc) as doc, updated_at
  from public.plans
  where is_public;

revoke all on public.public_plans from public;
grant select on public.public_plans to anon, authenticated;

drop policy if exists plans_public_read on public.plans;
