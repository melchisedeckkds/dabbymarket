-- =========================================================
-- DabbyMarket 2.0 — 0029 : CAMPAGNES DE VISIBILITÉ + MESURE FIABLE
--
-- Une campagne regroupe UN OU PLUSIEURS boosts EXISTANTS (catalogue `boost_catalog`) achetés
-- en une seule opération atomique sur une même cible (article ou boutique). Aucun tarif nouveau :
-- le prix d'une campagne est la somme des prix du catalogue (aucune remise inventée). La facturation
-- réutilise `purchase_boost` (solde verrouillé, transaction de Pépites tracée) — rien n'est
-- dupliqué. Si un composant échoue (solde, fiabilité…), TOUTE la campagne est annulée.
--
-- Mesure : `visibility_events` n'enregistre que des événements sur des cibles ayant un boost ACTIF,
-- dédoublonnés (même acteur / cible / événement / surface / heure), plafonnés par acteur et par jour,
-- sans compter le propriétaire. Les contacts et itinéraires proviennent des `interaction_traces`
-- existantes (déjà liées à des actions réelles). Aucun chiffre n'est estimé.
--
-- ADDITIVE (une colonne nullable sur `boosts`). Retour arrière : ROLLBACK_0029.sql
-- =========================================================

create table if not exists public.visibility_campaigns (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('product', 'shop')),
  target_id uuid not null,
  label text not null,
  total_pepites integer not null check (total_pepites >= 0),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists visibility_campaigns_owner_idx on public.visibility_campaigns (owner_id, created_at desc);
alter table public.visibility_campaigns enable row level security;
drop policy if exists "Propriétaire ou admin lit ses campagnes" on public.visibility_campaigns;
create policy "Propriétaire ou admin lit ses campagnes" on public.visibility_campaigns
  for select using (owner_id = auth.uid() or public.dm_is_admin());

alter table public.boosts add column if not exists campaign_id uuid references public.visibility_campaigns(id) on delete set null;
create index if not exists boosts_campaign_idx on public.boosts (campaign_id) where campaign_id is not null;

-- Création atomique d'une campagne : 1 boost maximum par type, 4 composants au plus.
create or replace function public.create_campaign(p_target_type text, p_target_id uuid, p_boost_catalog_ids text[])
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_ids text[] := (select coalesce(array_agg(distinct x), '{}') from unnest(coalesce(p_boost_catalog_ids, '{}')) x);
  v_n integer; v_types integer; v_total integer; v_label text; v_hours integer;
  v_campaign uuid; v_id text; v_boost uuid;
begin
  if auth.uid() is null then raise exception 'Connectez-vous d''abord'; end if;
  v_n := coalesce(array_length(v_ids, 1), 0);
  if v_n < 1 or v_n > 4 then raise exception 'Une campagne comprend de 1 à 4 composants'; end if;
  if p_target_type not in ('product', 'shop') then raise exception 'Cible invalide'; end if;

  select count(*), count(distinct boost_type), sum(cost_pepites), string_agg(label, ' + ' order by boost_type), max(duration_hours)
    into v_n, v_types, v_total, v_label, v_hours
    from boost_catalog where id = any (v_ids) and active and boost_type not in ('accueil', 'flash');
  if v_n <> coalesce(array_length(v_ids, 1), 0) then raise exception 'Composant de campagne introuvable ou non éligible'; end if;
  if v_types <> v_n then raise exception 'Un seul composant par type de boost'; end if;

  insert into visibility_campaigns (owner_id, target_type, target_id, label, total_pepites, ends_at)
    values (auth.uid(), p_target_type, p_target_id, v_label, v_total, now() + make_interval(hours => v_hours))
    returning id into v_campaign;

  foreach v_id in array v_ids loop
    v_boost := public.purchase_boost(p_target_type, p_target_id, v_id);  -- vérifie propriété, solde, fiabilité
    update boosts set campaign_id = v_campaign where id = v_boost;
  end loop;
  return v_campaign;
end; $$;
revoke execute on function public.create_campaign(text, uuid, text[]) from public, anon;
grant execute on function public.create_campaign(text, uuid, text[]) to authenticated;

-- Événements de visibilité --------------------------------------------------------
create table if not exists public.visibility_events (
  id bigint generated always as identity primary key,
  target_type text not null check (target_type in ('product', 'shop')),
  target_id uuid not null,
  event text not null check (event in ('impression', 'open')),
  surface text not null check (surface in ('feed_rail', 'explore', 'search', 'map', 'home')),
  actor_hash text not null,
  dedupe_key text not null unique,
  created_at timestamptz not null default now()
);
create index if not exists visibility_events_target_idx on public.visibility_events (target_type, target_id, created_at);
create index if not exists visibility_events_actor_idx on public.visibility_events (actor_hash, created_at);
alter table public.visibility_events enable row level security;  -- aucune politique : accès uniquement via les fonctions ci-dessous
revoke all on public.visibility_events from anon, authenticated;

create or replace function public.record_visibility_event(p_target_type text, p_target_id uuid, p_event text, p_surface text, p_client text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare v_actor text; v_owner uuid; v_cap constant integer := 300;
begin
  if p_target_type not in ('product', 'shop') or p_event not in ('impression', 'open')
     or p_surface not in ('feed_rail', 'explore', 'search', 'map', 'home') then return; end if;
  v_actor := coalesce(auth.uid()::text, nullif(left(btrim(coalesce(p_client, '')), 64), ''));
  if v_actor is null then return; end if;

  -- Seules les cibles avec un boost actif sont mesurées (évite le bruit et le gonflement artificiel).
  if not exists (select 1 from boosts b where b.target_type = p_target_type and b.target_id = p_target_id
                  and b.status = 'active' and b.expires_at > now()) then return; end if;

  -- Le propriétaire ne gonfle pas ses propres chiffres.
  select case when p_target_type = 'shop' then (select owner_id from shops where id = p_target_id)
              else (select s.owner_id from products pr join shops s on s.id = pr.shop_id where pr.id = p_target_id) end
    into v_owner;
  if v_owner is not distinct from auth.uid() and auth.uid() is not null then return; end if;

  if (select count(*) from visibility_events where actor_hash = md5(v_actor) and created_at > now() - interval '1 day') >= v_cap then return; end if;

  insert into visibility_events (target_type, target_id, event, surface, actor_hash, dedupe_key)
  values (p_target_type, p_target_id, p_event, p_surface, md5(v_actor),
          md5(v_actor || '|' || p_target_type || '|' || p_target_id || '|' || p_event || '|' || p_surface || '|' || to_char(now(), 'YYYYMMDDHH24')))
  on conflict (dedupe_key) do nothing;
end; $$;
grant execute on function public.record_visibility_event(text, uuid, text, text, text) to anon, authenticated;

-- Résultats d'une campagne (propriétaire ou admin). Fenêtre = durée réelle de la campagne.
create or replace function public.campaign_results(p_campaign_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c visibility_campaigns%rowtype; v_end timestamptz; r jsonb;
begin
  select * into c from visibility_campaigns where id = p_campaign_id;
  if c.id is null or not (c.owner_id = auth.uid() or public.dm_is_admin()) then return null; end if;
  v_end := least(c.ends_at, now());
  select jsonb_build_object(
    'impressions', count(*) filter (where e.event = 'impression'),
    'reach', count(distinct e.actor_hash) filter (where e.event = 'impression'),
    'opens', count(*) filter (where e.event = 'open'),
    'by_surface', coalesce(jsonb_object_agg(e.surface, 1) filter (where false), '{}'::jsonb)
  ) into r
  from visibility_events e
  where e.target_type = c.target_type and e.target_id = c.target_id and e.created_at >= c.starts_at and e.created_at <= v_end;

  r := coalesce(r, '{}'::jsonb) || jsonb_build_object(
    'by_surface', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (
        select surface as s, count(*) as n from visibility_events e
         where e.target_type = c.target_type and e.target_id = c.target_id and e.event = 'impression'
           and e.created_at >= c.starts_at and e.created_at <= v_end group by surface) q),
    'contacts', (select count(*) from interaction_traces t
                  where t.kind = 'contact' and t.created_at >= c.starts_at and t.created_at <= v_end
                    and ((c.target_type = 'shop' and t.shop_id = c.target_id) or (c.target_type = 'product' and t.product_id = c.target_id))),
    'routes', (select count(*) from interaction_traces t
                where t.kind = 'route' and t.created_at >= c.starts_at and t.created_at <= v_end
                  and ((c.target_type = 'shop' and t.shop_id = c.target_id) or (c.target_type = 'product' and t.product_id = c.target_id))));
  return r || jsonb_build_object('total_pepites', c.total_pepites, 'starts_at', c.starts_at, 'ends_at', c.ends_at);
end; $$;
revoke execute on function public.campaign_results(uuid) from public, anon;
grant execute on function public.campaign_results(uuid) to authenticated;

-- Mes campagnes (liste) ------------------------------------------------------------
create or replace function public.my_campaigns()
returns table (id uuid, target_type text, target_id uuid, target_name text, label text, total_pepites integer,
               starts_at timestamptz, ends_at timestamptz, is_active boolean, impressions bigint, opens bigint)
language sql stable security definer set search_path = public as $$
  select c.id, c.target_type, c.target_id,
         case when c.target_type = 'shop' then (select name from shops where id = c.target_id)
              else (select name from products where id = c.target_id) end,
         c.label, c.total_pepites, c.starts_at, c.ends_at,
         exists (select 1 from boosts b where b.campaign_id = c.id and b.status = 'active' and b.expires_at > now()),
         (select count(*) from visibility_events e where e.target_type = c.target_type and e.target_id = c.target_id
             and e.event = 'impression' and e.created_at between c.starts_at and c.ends_at),
         (select count(*) from visibility_events e where e.target_type = c.target_type and e.target_id = c.target_id
             and e.event = 'open' and e.created_at between c.starts_at and c.ends_at)
    from visibility_campaigns c
   where c.owner_id = auth.uid()
   order by c.created_at desc limit 50;
$$;
revoke execute on function public.my_campaigns() from public, anon;
grant execute on function public.my_campaigns() to authenticated;

-- Vue d'ensemble administrateur -----------------------------------------------------
create or replace function public.admin_campaigns_overview()
returns table (id uuid, owner_name text, target_type text, target_name text, label text, total_pepites integer,
               starts_at timestamptz, ends_at timestamptz, is_active boolean, impressions bigint, opens bigint, boost_ids uuid[])
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_check();
  return query
  select c.id, (select name from profiles where id = c.owner_id), c.target_type,
         case when c.target_type = 'shop' then (select name from shops where id = c.target_id)
              else (select name from products where id = c.target_id) end,
         c.label, c.total_pepites, c.starts_at, c.ends_at,
         exists (select 1 from boosts b where b.campaign_id = c.id and b.status = 'active' and b.expires_at > now()),
         (select count(*) from visibility_events e where e.target_type = c.target_type and e.target_id = c.target_id
             and e.event = 'impression' and e.created_at between c.starts_at and c.ends_at),
         (select count(*) from visibility_events e where e.target_type = c.target_type and e.target_id = c.target_id
             and e.event = 'open' and e.created_at between c.starts_at and c.ends_at),
         (select coalesce(array_agg(b.id), '{}') from boosts b where b.campaign_id = c.id and b.status = 'active')
    from visibility_campaigns c order by c.created_at desc limit 100;
end; $$;
revoke execute on function public.admin_campaigns_overview() from public, anon;
grant execute on function public.admin_campaigns_overview() to authenticated;
