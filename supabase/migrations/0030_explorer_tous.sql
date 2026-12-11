-- =========================================================
-- DabbyMarket 2.0 — 0030 : flux « Tous » mélangé (produits, services, offres, boutiques, publications)
--
-- `explore_all` réutilise `explore_items` (0028) : mêmes règles de visibilité (boutiques bloquées, santé,
-- offres expirées…) et mêmes filtres. Les éléments sont INTERCALÉS (1 de chaque type, puis le suivant…)
-- pour qu'aucun type ne domine ; pagination par « page » (p_per éléments par type et par page).
-- Un filtre qui ne peut pas s'appliquer à un type EXCLUT ce type (ex. « Neuf » ⇒ ni services, ni boutiques,
-- ni publications) : jamais de résultat qui contredise le filtre actif.
-- ADDITIVE : aucune table modifiée. Retour arrière : ROLLBACK_0030.sql
-- =========================================================
create or replace function public.explore_all(
  p_q text default null, p_category text default null, p_neighborhood text default null, p_condition text default null,
  p_min_price integer default null, p_max_price integer default null, p_available_only boolean default false,
  p_verified_only boolean default false, p_sort text default 'recent', p_page integer default 0, p_per integer default 4
) returns setof jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_per integer := least(greatest(coalesce(p_per, 4), 1), 10);
  v_page integer := least(greatest(coalesce(p_page, 0), 0), 500);
  v_cond boolean := p_condition is not null;
  v_price boolean := p_min_price is not null or p_max_price is not null;
  v_avail boolean := coalesce(p_available_only, false);
  v_ver boolean := coalesce(p_verified_only, false);
  v_kinds text[] := array['product']::text[];
  v_res jsonb[] := '{}';
  v_arr jsonb;
  k text; i integer; r integer; e jsonb;
begin
  if not v_cond and not v_avail then v_kinds := array_append(v_kinds, 'service'); end if;
  if not v_avail and not v_ver then v_kinds := array_append(v_kinds, 'offer'); end if;
  if not v_cond and not v_price and not v_avail then v_kinds := array_append(v_kinds, 'shop'); end if;
  if p_category is null and p_neighborhood is null and not v_cond and not v_price and not v_avail and not v_ver then
    v_kinds := array_append(v_kinds, 'other');
  end if;

  foreach k in array v_kinds loop
    select coalesce(jsonb_agg(t.j order by t.n), '[]'::jsonb) into v_arr
      from public.explore_items(k, p_q, p_category, p_neighborhood, p_condition, p_min_price, p_max_price,
                                v_avail, v_ver, p_sort, v_per, v_page * v_per) with ordinality as t(j, n);
    v_res := array_append(v_res, v_arr);
  end loop;

  -- Intercalage : rang 0 de chaque type, puis rang 1, etc.
  for r in 0 .. v_per - 1 loop
    for i in 1 .. coalesce(array_length(v_res, 1), 0) loop
      e := v_res[i] -> r;
      if e is not null then return next e; end if;
    end loop;
  end loop;
  return;
end; $$;
grant execute on function public.explore_all(text, text, text, text, integer, integer, boolean, boolean, text, integer, integer) to anon, authenticated;
