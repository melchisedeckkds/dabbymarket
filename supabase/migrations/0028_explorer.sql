-- =========================================================
-- DabbyMarket 2.0 — 0028 : EXPLORER (Produits · Services · Offres · Boutiques · Autres)
--
-- Une seule RPC `explore_items` sert les cinq vues avec des filtres cohérents et une pagination
-- serveur. Chaque vue correspond à une source de données RÉELLE (aucune donnée inventée) :
--   product  = articles du catalogue complet (hors services) — pas seulement la vitrine
--   service  = articles de la catégorie « services » (prestations)
--   offer    = Ventes Flash actives (offres temporaires, avec date d'expiration réelle)
--   shop     = boutiques
--   other    = publications sociales (demandes, actualités, recommandations)
-- Règles : boutiques bloquées et établissements de santé exclus ; le classement organique ne
-- dépend JAMAIS d'un boost ; `explore_sponsored` renvoie à part (max 2) les encarts « Boost
-- Recherche » actifs, marqués sponsored=true.
-- ADDITIVE : aucune table ni donnée modifiée. Retour arrière : ROLLBACK_0028.sql
-- =========================================================

create or replace function public.dm_like_pattern(p text)
returns text language sql immutable as $$
  select case when nullif(btrim(p), '') is null then null
         else '%' || replace(replace(replace(btrim(p), '\', '\\'), '%', '\%'), '_', '\_') || '%' end
$$;

create or replace function public.explore_items(
  p_kind text,
  p_q text default null,
  p_category text default null,
  p_neighborhood text default null,
  p_condition text default null,
  p_min_price integer default null,
  p_max_price integer default null,
  p_available_only boolean default false,
  p_verified_only boolean default false,
  p_sort text default 'recent',
  p_limit integer default 20,
  p_offset integer default 0
) returns setof jsonb
language plpgsql stable set search_path = public as $$
declare
  v_like text := public.dm_like_pattern(p_q);
  v_lim integer := least(greatest(coalesce(p_limit, 20), 1), 30);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_price boolean := (p_min_price is not null or p_max_price is not null);
begin
  if p_kind in ('product', 'service') then
    return query
    select jsonb_build_object(
             'kind', p_kind, 'id', p.id, 'name', p.name, 'price_xaf', p.price_xaf, 'image', p.images[1],
             'condition', p.condition, 'category', p.category, 'status', pa.effective_status,
             'confirmed_at', pa.confirmed_at, 'sale_unit', p.sale_unit, 'sale_conditions', left(coalesce(p.sale_conditions, ''), 120),
             'shop_id', s.id, 'shop_name', s.name, 'verified', s.verified, 'neighborhood', s.neighborhood,
             'city', s.city, 'created_at', p.created_at)
      from products p
      join shops s on s.id = p.shop_id
      join product_availability pa on pa.product_id = p.id
     where p.is_active and not s.is_blocked
       and ((p_kind = 'service') = (coalesce(p.category, '') = 'services'))
       and not dm_category_is_health(p.category) and not dm_is_health_shop(s.id)
       and (v_like is null or p.name ilike v_like escape '\' or coalesce(p.description, '') ilike v_like escape '\')
       and (p_category is null or p_kind = 'service' or p.category = p_category)
       and (p_neighborhood is null or lower(s.neighborhood) = lower(p_neighborhood))
       and (p_condition is null or p_kind = 'service' or p.condition = p_condition)
       and (not v_price or p.price_xaf > 0)
       and (p_min_price is null or p.price_xaf >= p_min_price)
       and (p_max_price is null or p.price_xaf <= p_max_price)
       and (not p_available_only or pa.effective_status in ('available', 'limited'))
       and (not p_verified_only or s.verified)
     order by case when p_sort = 'available' then (pa.effective_status in ('available', 'limited')) end desc nulls last,
              case when p_sort = 'price_asc' then (case when p.price_xaf > 0 then p.price_xaf end) end asc nulls last,
              case when p_sort = 'price_desc' then p.price_xaf end desc nulls last,
              p.created_at desc
     limit v_lim offset v_off;

  elsif p_kind = 'offer' then
    return query
    select jsonb_build_object(
             'kind', 'offer', 'id', f.id, 'name', f.title, 'price_xaf', f.price_xaf, 'image', f.images[1],
             'condition', f.condition, 'category', f.category, 'negotiable', f.negotiable,
             'neighborhood', f.neighborhood, 'city', f.city, 'expires_at', f.expires_at,
             'seller_name', pf.name, 'created_at', f.created_at)
      from flash_listings f
      join profiles pf on pf.id = f.seller_id
     where f.status = 'active' and f.expires_at > now() and not coalesce(pf.is_blocked, false)
       and not dm_category_is_health(f.category)
       and (v_like is null or f.title ilike v_like escape '\' or coalesce(f.description, '') ilike v_like escape '\')
       and (p_category is null or f.category = p_category)
       and (p_neighborhood is null or lower(f.neighborhood) = lower(p_neighborhood))
       and (p_condition is null or f.condition = p_condition)
       and (p_min_price is null or f.price_xaf >= p_min_price)
       and (p_max_price is null or f.price_xaf <= p_max_price)
     order by (f.visibility = 'reduced') asc,
              case when p_sort = 'ending_soon' then f.expires_at end asc nulls last,
              case when p_sort = 'price_asc' then f.price_xaf end asc nulls last,
              case when p_sort = 'price_desc' then f.price_xaf end desc nulls last,
              f.created_at desc
     limit v_lim offset v_off;

  elsif p_kind = 'shop' then
    return query
    select jsonb_build_object(
             'kind', 'shop', 'id', s.id, 'name', s.name, 'logo_url', s.logo_url, 'category', s.category,
             'neighborhood', s.neighborhood, 'city', s.city, 'verified', s.verified,
             'description', left(coalesce(s.description, ''), 120),
             'avg_rating', r.avg_rating, 'ratings_count', coalesce(r.ratings_count, 0),
             'product_count', coalesce(c.active_count, 0), 'created_at', s.created_at)
      from shops s
      left join shop_ratings r on r.shop_id = s.id
      left join shop_active_listing_counts c on c.shop_id = s.id
     where not s.is_blocked and not dm_category_is_health(s.category) and not dm_is_health_shop(s.id)
       and (v_like is null or s.name ilike v_like escape '\' or coalesce(s.description, '') ilike v_like escape '\')
       and (p_category is null or s.category = p_category)
       and (p_neighborhood is null or lower(s.neighborhood) = lower(p_neighborhood))
       and (not p_verified_only or s.verified)
     order by case when p_sort = 'name' then s.name end asc nulls last,
              case when p_sort = 'rating' then r.avg_rating end desc nulls last,
              s.created_at desc
     limit v_lim offset v_off;

  elsif p_kind = 'other' then
    return query
    select jsonb_build_object(
             'kind', 'other', 'id', p.id, 'text', p.text, 'image_url', p.image_url, 'created_at', p.created_at,
             'author_id', p.author_id, 'author_name', pf.name, 'author_avatar', pf.avatar_url,
             'like_count', (select count(*)::int from likes l where l.post_id = p.id),
             'comment_count', (select count(*)::int from comments c where c.post_id = p.id))
      from posts p join profiles pf on pf.id = p.author_id
     where p.post_type = 'social' and p.status = 'published' and p.visibility = 'public'
       and not coalesce(pf.is_blocked, false)
       and (v_like is null or p.text ilike v_like escape '\')
     order by p.created_at desc
     limit v_lim offset v_off;
  else
    raise exception 'Type de vue inconnu : %', p_kind using errcode = '22023';
  end if;
end; $$;
grant execute on function public.explore_items(text, text, text, text, text, integer, integer, boolean, boolean, text, integer, integer) to anon, authenticated;

-- Quartiers disponibles pour le filtre (avec nombre d'éléments).
create or replace function public.explore_neighborhoods(p_kind text)
returns table (neighborhood text, n integer)
language sql stable set search_path = public as $$
  select x.nb, count(*)::int from (
    select s.neighborhood as nb from shops s
     where p_kind in ('product', 'service', 'shop') and not s.is_blocked and s.neighborhood is not null
       and not dm_category_is_health(s.category) and not dm_is_health_shop(s.id)
    union all
    select f.neighborhood from flash_listings f
     where p_kind = 'offer' and f.status = 'active' and f.expires_at > now() and f.neighborhood is not null
  ) x group by x.nb order by count(*) desc, x.nb limit 40;
$$;
grant execute on function public.explore_neighborhoods(text) to anon, authenticated;

-- Encarts sponsorisés (Boost Recherche), séparés des résultats organiques : 2 au maximum.
create or replace function public.explore_sponsored(p_kind text, p_q text default null, p_category text default null)
returns setof jsonb
language plpgsql stable set search_path = public as $$
declare v_like text := public.dm_like_pattern(p_q);
begin
  if p_kind in ('product', 'service') then
    return query
    select jsonb_build_object(
             'kind', p_kind, 'sponsored', true, 'id', p.id, 'name', p.name, 'price_xaf', p.price_xaf, 'image', p.images[1],
             'condition', p.condition, 'category', p.category, 'status', pa.effective_status, 'confirmed_at', pa.confirmed_at,
             'sale_unit', p.sale_unit, 'sale_conditions', '', 'shop_id', s.id, 'shop_name', s.name, 'verified', s.verified,
             'neighborhood', s.neighborhood, 'city', s.city, 'created_at', p.created_at)
      from products p
      join shops s on s.id = p.shop_id
      join product_availability pa on pa.product_id = p.id
     where p.is_active and not s.is_blocked and s.reliability_status not in ('unreliable', 'boost_suspended')
       and pa.effective_status <> 'out'
       and ((p_kind = 'service') = (coalesce(p.category, '') = 'services'))
       and not dm_category_is_health(p.category) and not dm_is_health_shop(s.id)
       and (v_like is null or p.name ilike v_like escape '\')
       and (p_category is null or p_kind = 'service' or p.category = p_category)
       and exists (select 1 from boosts b where b.target_type = 'product' and b.target_id = p.id
                    and b.boost_type = 'recherche' and b.status = 'active' and b.expires_at > now())
     order by md5(p.id::text || to_char(now(), 'YYYYMMDDHH24')) limit 2;
  elsif p_kind = 'shop' then
    return query
    select jsonb_build_object(
             'kind', 'shop', 'sponsored', true, 'id', s.id, 'name', s.name, 'logo_url', s.logo_url, 'category', s.category,
             'neighborhood', s.neighborhood, 'city', s.city, 'verified', s.verified,
             'description', left(coalesce(s.description, ''), 120), 'avg_rating', r.avg_rating,
             'ratings_count', coalesce(r.ratings_count, 0), 'product_count', coalesce(c.active_count, 0), 'created_at', s.created_at)
      from shops s
      left join shop_ratings r on r.shop_id = s.id
      left join shop_active_listing_counts c on c.shop_id = s.id
     where not s.is_blocked and s.reliability_status not in ('unreliable', 'boost_suspended')
       and not dm_category_is_health(s.category) and not dm_is_health_shop(s.id)
       and (v_like is null or s.name ilike v_like escape '\')
       and (p_category is null or s.category = p_category)
       and exists (select 1 from boosts b where b.target_type = 'shop' and b.target_id = s.id
                    and b.boost_type = 'recherche' and b.status = 'active' and b.expires_at > now())
     order by md5(s.id::text || to_char(now(), 'YYYYMMDDHH24')) limit 2;
  end if;
end; $$;
grant execute on function public.explore_sponsored(text, text, text) to anon, authenticated;
