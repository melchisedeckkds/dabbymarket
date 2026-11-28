-- =========================================================
-- DabbyMarket 2.0 — 0027 : MOTEUR DE FIL « TOUS »
--
-- Réutilise la table `posts` existante (0001) au lieu de créer un second système :
--  • publications typées (social / shop_new / products_new) — extensible par simple
--    ajout d'une valeur au CHECK + un rendu côté client ;
--  • annonces AUTOMATIQUES idempotentes (clé `auto_key` unique) : 1 boutique = 1 annonce,
--    ajouts de produits regroupés en UNE publication par boutique et par jour ;
--  • les clients ne peuvent pas fabriquer d'annonce automatique (RLS + garde) ;
--  • limites anti-spam (taille, quota quotidien, colonnes modifiables) ;
--  • RPC `feed_posts` (pagination, tri « récent » ou « pertinent ») et `feed_rails`
--    (rails de découverte pilotés par la table `discovery_rail_config`).
-- Aucun prix, solde, boost ni transaction n'est modifié. Les boosts existants
-- alimentent seulement le rail « sponsorisé », clairement signalé.
-- ADDITIVE : colonnes avec valeurs par défaut, aucune donnée supprimée.
-- Retour arrière : supabase/rollbacks/ROLLBACK_0027.sql
-- =========================================================

-- 1. Extension de `posts` ------------------------------------------------------
alter table public.posts
  add column if not exists post_type  text not null default 'social',
  add column if not exists status     text not null default 'published',
  add column if not exists visibility text not null default 'public',
  add column if not exists shop_id    uuid references public.shops(id) on delete cascade,
  add column if not exists payload    jsonb not null default '{}'::jsonb,
  add column if not exists auto_key   text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.posts drop constraint if exists posts_post_type_check;
alter table public.posts add constraint posts_post_type_check
  check (post_type in ('social', 'shop_new', 'products_new'));
alter table public.posts drop constraint if exists posts_status_check;
alter table public.posts add constraint posts_status_check
  check (status in ('published', 'hidden', 'removed'));
alter table public.posts drop constraint if exists posts_visibility_check;
alter table public.posts add constraint posts_visibility_check
  check (visibility in ('public', 'followers', 'community'));
-- NOT VALID : n'échoue pas sur d'anciennes publications plus longues ; contrôle les nouvelles.
alter table public.posts drop constraint if exists posts_text_len_check;
alter table public.posts add constraint posts_text_len_check check (char_length(text) <= 2000) not valid;

create unique index if not exists posts_auto_key_uq on public.posts (auto_key) where auto_key is not null;
create index if not exists posts_feed_idx on public.posts (created_at desc) where status = 'published' and visibility = 'public';
create index if not exists posts_shop_idx on public.posts (shop_id, created_at desc) where shop_id is not null;
create index if not exists likes_post_idx on public.likes (post_id) where post_id is not null;
create index if not exists comments_post_idx on public.comments (post_id, created_at) where post_id is not null;

-- 2. RLS : lecture selon statut/visibilité, écriture limitée aux publications sociales
drop policy if exists "Posts visibles par tous" on public.posts;
drop policy if exists "Posts publiés visibles" on public.posts;
create policy "Posts publiés visibles" on public.posts for select using (
  (status = 'published' and visibility = 'public') or author_id = auth.uid() or public.dm_is_admin()
);
drop policy if exists "L'auteur publie" on public.posts;
drop policy if exists "L'auteur publie un post social" on public.posts;
create policy "L'auteur publie un post social" on public.posts for insert with check (
  auth.uid() = author_id and post_type = 'social' and auto_key is null
  and shop_id is null and status = 'published' and visibility = 'public' and payload = '{}'::jsonb
);
drop policy if exists "L'auteur modifie son post" on public.posts;
create policy "L'auteur modifie son post" on public.posts for update
  using (auth.uid() = author_id and post_type = 'social') with check (auth.uid() = author_id and post_type = 'social');

-- Un client ne peut changer que le texte et l'image ; quota quotidien de publications.
insert into public.app_config (key, value, description) values
  ('posts_max_per_day', '20', 'Nombre maximum de publications sociales par utilisateur et par jour (anti-spam)'),
  ('feed_relevance_window_days', '30', 'Fenêtre (jours) du tri « pertinent » du fil')
on conflict (key) do nothing;

-- NB : volontairement SECURITY INVOKER — `current_user` doit refléter le rôle de l'appelant.
create or replace function public.guard_posts_client()
returns trigger language plpgsql set search_path = public as $$
declare v_max integer; v_today integer;
begin
  if current_user not in ('authenticated', 'anon') then
    if tg_op = 'UPDATE' then new.updated_at := now(); end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    v_max := coalesce(public.config_int('posts_max_per_day'), 20);
    select count(*) into v_today from public.posts
      where author_id = new.author_id and post_type = 'social' and created_at > now() - interval '24 hours';
    if v_today >= v_max then
      raise exception 'Limite de % publications par jour atteinte.', v_max using errcode = '42501';
    end if;
  else
    if new.author_id is distinct from old.author_id or new.post_type is distinct from old.post_type
       or new.status is distinct from old.status or new.visibility is distinct from old.visibility
       or new.shop_id is distinct from old.shop_id or new.payload is distinct from old.payload
       or new.auto_key is distinct from old.auto_key or new.created_at is distinct from old.created_at then
      raise exception 'Modification non autorisée : seuls le texte et l''image sont modifiables.' using errcode = '42501';
    end if;
    new.updated_at := now();
  end if;
  return new;
end; $$;
drop trigger if exists trg_guard_posts_client on public.posts;
create trigger trg_guard_posts_client before insert or update on public.posts
  for each row execute function public.guard_posts_client();

-- 3. Annonces automatiques ------------------------------------------------------
-- Boutique créée → UNE annonce (clé « shop_new:<id> »). Jamais recréée lors d'une modification.
create or replace function public.dm_auto_post_shop()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.is_blocked, false) or public.dm_category_is_health(new.category) then return new; end if;
  insert into public.posts (author_id, text, post_type, shop_id, auto_key, created_at)
  values (new.owner_id, '', 'shop_new', new.id, 'shop_new:' || new.id, new.created_at)
  on conflict (auto_key) where auto_key is not null do nothing;
  return new;
end; $$;
drop trigger if exists trg_auto_post_shop on public.shops;
create trigger trg_auto_post_shop after insert on public.shops
  for each row execute function public.dm_auto_post_shop();

-- Produits ajoutés → UNE publication groupée par boutique et par jour (jusqu'à 8 aperçus).
create or replace function public.dm_auto_post_product()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_blocked boolean; v_key text;
begin
  if not new.is_active or new.listing_kind = 'stock' or public.dm_category_is_health(new.category) then return new; end if;
  select owner_id, is_blocked into v_owner, v_blocked from public.shops where id = new.shop_id;
  if v_owner is null or coalesce(v_blocked, false) or public.dm_is_health_shop(new.shop_id) then return new; end if;
  v_key := 'products:' || new.shop_id || ':' || to_char(now() at time zone 'utc', 'YYYY-MM-DD');
  insert into public.posts (author_id, text, post_type, shop_id, auto_key, payload)
  values (v_owner, '', 'products_new', new.shop_id, v_key,
          jsonb_build_object('count', 1, 'product_ids', jsonb_build_array(new.id)))
  on conflict (auto_key) where auto_key is not null do update set
    payload = jsonb_build_object(
      'count', coalesce((public.posts.payload ->> 'count')::int, 0) + 1,
      'product_ids', case when jsonb_array_length(public.posts.payload -> 'product_ids') < 8
                          then (public.posts.payload -> 'product_ids') || to_jsonb(new.id)
                          else public.posts.payload -> 'product_ids' end),
    updated_at = now();
  return new;
end; $$;
drop trigger if exists trg_auto_post_product on public.products;
create trigger trg_auto_post_product after insert on public.products
  for each row execute function public.dm_auto_post_product();

-- Un établissement de santé (dossier déposé) ne doit jamais figurer dans le fil.
create or replace function public.dm_health_hide_posts()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.posts set status = 'removed' where shop_id = new.shop_id and post_type <> 'social';
  return new;
end; $$;
drop trigger if exists trg_health_hide_posts on public.health_profiles;
create trigger trg_health_hide_posts after insert on public.health_profiles
  for each row execute function public.dm_health_hide_posts();

-- Rattrapage prudent : boutiques des 30 derniers jours sans annonce (date d'origine conservée).
insert into public.posts (author_id, text, post_type, shop_id, auto_key, created_at)
select s.owner_id, '', 'shop_new', s.id, 'shop_new:' || s.id, s.created_at
  from public.shops s
 where s.created_at > now() - interval '30 days' and not coalesce(s.is_blocked, false)
   and not public.dm_category_is_health(s.category) and not public.dm_is_health_shop(s.id)
on conflict (auto_key) where auto_key is not null do nothing;

-- 4. Configuration des rails (modifiable sans redéploiement) ---------------------
create table if not exists public.discovery_rail_config (
  key text primary key check (key in ('new_shops', 'new_products', 'sponsored_products')),
  enabled boolean not null default true,
  position integer not null default 4 check (position between 1 and 50),  -- insérer après N publications
  min_items integer not null default 3 check (min_items >= 1),
  max_items integer not null default 10 check (max_items between 1 and 20),
  freshness_days integer not null default 14 check (freshness_days between 1 and 90),
  sponsored boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.discovery_rail_config enable row level security;
drop policy if exists "Rails lisibles par tous" on public.discovery_rail_config;
create policy "Rails lisibles par tous" on public.discovery_rail_config for select using (true);
insert into public.discovery_rail_config (key, position, min_items, max_items, freshness_days, sponsored) values
  ('new_shops', 3, 3, 10, 14, false),
  ('new_products', 7, 4, 10, 7, false),
  ('sponsored_products', 11, 2, 6, 7, true)
on conflict (key) do nothing;

create or replace function public.admin_update_rail(p_key text, p_enabled boolean, p_position integer, p_min integer, p_max integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update public.discovery_rail_config
     set enabled = p_enabled, position = p_position, min_items = p_min, max_items = p_max, updated_at = now()
   where key = p_key;
end; $$;
revoke execute on function public.admin_update_rail(text, boolean, integer, integer, integer) from public, anon;
grant execute on function public.admin_update_rail(text, boolean, integer, integer, integer) to authenticated;

-- 5. Lecture du fil --------------------------------------------------------------
-- p_mode = 'recent'   : ordre chronologique, pagination par curseur (p_before).
-- p_mode = 'relevant' : score = fraîcheur + interactions + boutique suivie + même ville ; pagination par offset.
create or replace function public.feed_posts(
  p_mode text default 'recent', p_limit integer default 12, p_offset integer default 0,
  p_before timestamptz default null, p_city text default null
) returns table (
  id uuid, post_type text, created_at timestamptz, text text, image_url text, payload jsonb,
  author_id uuid, author_name text, author_avatar text, shop jsonb, products jsonb,
  like_count integer, comment_count integer
)
language sql stable set search_path = public as $$
  with base as (
    select p.*,
           (select count(*)::int from likes l where l.post_id = p.id) as lc,
           (select count(*)::int from comments c where c.post_id = p.id) as cc,
           exists (select 1 from follows f where f.shop_id = p.shop_id and f.follower_id = auth.uid()) as followed
      from posts p
     where p.status = 'published' and p.visibility = 'public'
       and (p_before is null or p.created_at < p_before)
       and (p_mode = 'recent' or p.created_at > now() - make_interval(days => coalesce(config_int('feed_relevance_window_days'), 30)))
  ), enriched as (
    select b.*,
           (select jsonb_build_object('id', s.id, 'name', s.name, 'logo_url', s.logo_url, 'category', s.category,
                                      'neighborhood', s.neighborhood, 'city', s.city, 'verified', s.verified,
                                      'description', left(coalesce(s.description, ''), 200))
              from shops s where s.id = b.shop_id) as shop_j,
           (select coalesce(jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name, 'price_xaf', pr.price_xaf,
                                                         'image', pr.images[1], 'condition', pr.condition) order by pr.created_at desc), '[]'::jsonb)
              from products pr
             where b.post_type = 'products_new' and pr.is_active
               and pr.id in (select (jsonb_array_elements_text(b.payload -> 'product_ids'))::uuid)) as products_j
      from base b
  )
  select e.id, e.post_type, e.created_at, e.text, e.image_url, e.payload,
         e.author_id, pf.name, pf.avatar_url, e.shop_j, e.products_j, e.lc, e.cc
    from enriched e
    join profiles pf on pf.id = e.author_id
   where (e.post_type = 'social'
          or (e.shop_j is not null and (e.post_type <> 'products_new' or jsonb_array_length(e.products_j) > 0)))
   order by case when p_mode = 'relevant' then
              100 * exp(-extract(epoch from now() - e.created_at) / 3600.0 / 72.0)
              + 8 * ln(1 + e.lc) + 12 * ln(1 + e.cc)
              + case when e.followed then 25 else 0 end
              + case when p_city is not null and lower(e.shop_j ->> 'city') = lower(p_city) then 10 else 0 end
            end desc nulls last,
            e.created_at desc
   limit least(greatest(p_limit, 1), 30)
  offset case when p_mode = 'relevant' then greatest(p_offset, 0) else 0 end;
$$;
grant execute on function public.feed_posts(text, integer, integer, timestamptz, text) to anon, authenticated;

-- Rails de découverte. Retourne uniquement les rails activés qui atteignent leur minimum d'éléments.
create or replace function public.feed_rails(p_city text default null)
returns jsonb language plpgsql stable set search_path = public as $$
declare r public.discovery_rail_config%rowtype; v_items jsonb; v_out jsonb := '[]'::jsonb;
begin
  for r in select * from discovery_rail_config where enabled order by position loop
    if r.key = 'new_shops' then
      select coalesce(jsonb_agg(x), '[]'::jsonb) into v_items from (
        select jsonb_build_object('id', s.id, 'name', s.name, 'logo_url', s.logo_url, 'category', s.category,
                                  'neighborhood', s.neighborhood, 'city', s.city, 'verified', s.verified) x
          from shops s
         where s.created_at > now() - make_interval(days => r.freshness_days)
           and not s.is_blocked and not dm_category_is_health(s.category) and not dm_is_health_shop(s.id)
         order by (p_city is not null and lower(s.city) = lower(p_city)) desc, s.created_at desc
         limit r.max_items) q;
    elsif r.key = 'new_products' then
      select coalesce(jsonb_agg(x), '[]'::jsonb) into v_items from (
        select jsonb_build_object('id', p.id, 'name', p.name, 'price_xaf', p.price_xaf, 'image', p.images[1],
                                  'shop_id', s.id, 'shop_name', s.name, 'neighborhood', s.neighborhood) x
          from products p join shops s on s.id = p.shop_id
         where p.is_active and p.listing_kind <> 'stock' and p.created_at > now() - make_interval(days => r.freshness_days)
           and not s.is_blocked and not dm_category_is_health(p.category) and not dm_is_health_shop(s.id)
         order by p.created_at desc
         limit r.max_items) q;
    else  -- sponsored_products : boosts « article » actifs, boutiques fiables, jamais un article épuisé
      select coalesce(jsonb_agg(x), '[]'::jsonb) into v_items from (
        select jsonb_build_object('id', p.id, 'name', p.name, 'price_xaf', p.price_xaf, 'image', p.images[1],
                                  'shop_id', s.id, 'shop_name', s.name, 'neighborhood', s.neighborhood) x
          from products p
          join shops s on s.id = p.shop_id
         where p.is_active and p.listing_kind <> 'stock' and p.availability_status <> 'out'
           and not s.is_blocked and s.reliability_status not in ('unreliable', 'boost_suspended')
           and not dm_category_is_health(p.category) and not dm_is_health_shop(s.id)
           and exists (select 1 from boosts b where b.target_type = 'product' and b.target_id = p.id
                        and b.boost_type = 'article' and b.status = 'active' and b.expires_at > now())
         order by md5(p.id::text || to_char(now(), 'YYYYMMDDHH24'))   -- rotation équitable, non liée au prix payé
         limit r.max_items) q;
    end if;
    if jsonb_array_length(v_items) >= r.min_items then
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'key', r.key, 'position', r.position, 'sponsored', r.sponsored, 'items', v_items));
    end if;
  end loop;
  return v_out;
end; $$;
grant execute on function public.feed_rails(text) to anon, authenticated;
