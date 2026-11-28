-- =========================================================
-- DabbyMarket — 0026 : SÉCURITÉ — téléphones des profils et conversations
--
-- FAILLE 1 (données personnelles) : la politique « profils lisibles par tous »
-- (0001) autorisait la lecture de TOUTES les colonnes, dont `phone`, `pepites_balance`
-- et `is_admin`. Les requêtes `profiles(*)` du fil, des commentaires et des avis
-- renvoyaient donc le numéro de téléphone de chaque auteur à n'importe quel
-- visiteur, même non connecté.
--   CORRECTIF : privilèges de lecture par COLONNE. Les rôles anon/authenticated ne
--   peuvent plus lire que les colonnes publiques. Le propriétaire lit son profil
--   complet via `my_profile()` ; l'administrateur lit les téléphones via
--   `admin_profile_phones()`.
--   ⚠️ À APPLIQUER APRÈS le déploiement du frontend de ce lot (il n'utilise plus
--   `profiles(*)` ni `phone` dans les requêtes publiques). Voir ROLLBACK_0026.sql.
--
-- FAILLE 2 (intégrité) : la politique UPDATE de `conversations` n'avait pas de
-- clause WITH CHECK ni de limite de colonnes : un participant pouvait modifier
-- `buyer_id`, `seller_id` ou s'attribuer `order_confirmed = true`, contournant la
-- confirmation de réception. Toute confirmation passe par `confirm_order_received()`.
--
-- ADDITIVE côté données : aucune ligne n'est modifiée ni supprimée.
-- =========================================================

-- 0. Les politiques et fonctions qui lisaient `profiles.is_admin` / `phone` avec les droits
--    de l'appelant doivent désormais passer par des fonctions SECURITY DEFINER, sinon
--    elles échoueraient (lecture de colonne interdite) pour les utilisateurs connectés.
alter function public.admin_check() security definer set search_path = public;
alter function public.check_shops_per_phone() security definer set search_path = public;

drop policy if exists "Un utilisateur voit ses propres transactions" on public.pepites_transactions;
create policy "Un utilisateur voit ses propres transactions" on public.pepites_transactions
  for select using (auth.uid() = user_id or public.dm_is_admin());

drop policy if exists "Boutiques visibles (sauf bloquées pour le public)" on public.shops;
create policy "Boutiques visibles (sauf bloquées pour le public)" on public.shops
  for select using (not is_blocked or owner_id = auth.uid() or public.dm_is_admin());

drop policy if exists "Admin et auteur lisent les signalements" on public.reports;
create policy "Admin et auteur lisent les signalements" on public.reports
  for select using (auth.uid() = reporter_id or public.dm_is_admin());

drop policy if exists "Ventes Flash visibles selon statut" on public.flash_listings;
create policy "Ventes Flash visibles selon statut" on public.flash_listings
  for select using ((status = 'active' and expires_at > now()) or seller_id = auth.uid() or public.dm_is_admin());

drop policy if exists "Lecture des vues par le propriétaire ou un admin" on public.views;
create policy "Lecture des vues par le propriétaire ou un admin" on public.views
  for select using (
    public.dm_is_admin()
    or (target_type = 'shop' and exists (select 1 from shops s where s.id = views.target_id and s.owner_id = auth.uid()))
    or (target_type = 'product' and exists (select 1 from products pr join shops s on s.id = pr.shop_id where pr.id = views.target_id and s.owner_id = auth.uid()))
    or (target_type = 'flash_listing' and exists (select 1 from flash_listings f where f.id = views.target_id and f.seller_id = auth.uid()))
  );

-- 1. Profils : colonnes publiques seulement ------------------------------------
revoke select on public.profiles from anon, authenticated;
grant select (id, name, avatar_url, created_at, is_blocked) on public.profiles to anon, authenticated;

-- Profil complet du propriétaire (téléphone, solde, bonus, statut admin).
create or replace function public.my_profile()
returns setof public.profiles
language sql stable security definer set search_path = public as $$
  select * from public.profiles where id = auth.uid();
$$;
revoke execute on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;

-- Téléphones pour l'administration uniquement (sinon : aucune ligne).
create or replace function public.admin_profile_phones(p_ids uuid[])
returns table (id uuid, phone text)
language sql stable security definer set search_path = public as $$
  select p.id, p.phone from public.profiles p
   where p.id = any (p_ids) and public.dm_is_admin();
$$;
revoke execute on function public.admin_profile_phones(uuid[]) from public, anon;
grant execute on function public.admin_profile_phones(uuid[]) to authenticated;

-- Liste complète des profils pour l'administration uniquement (sinon : aucune ligne).
create or replace function public.admin_profiles()
returns setof public.profiles
language sql stable security definer set search_path = public as $$
  select * from public.profiles where public.dm_is_admin() order by created_at desc;
$$;
revoke execute on function public.admin_profiles() from public, anon;
grant execute on function public.admin_profiles() to authenticated;

-- 2. Conversations : plus de mise à jour directe par les clients ---------------
drop policy if exists "Un participant confirme la réception" on public.conversations;
create or replace function public.guard_conversations_columns()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    raise exception 'Modification non autorisée : utilisez les fonctions dédiées.' using errcode = '42501';
  end if;
  return new;
end; $$;
drop trigger if exists trg_guard_conversations on public.conversations;
create trigger trg_guard_conversations before update on public.conversations
  for each row execute function public.guard_conversations_columns();
