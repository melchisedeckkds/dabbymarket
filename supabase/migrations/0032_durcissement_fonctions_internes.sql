-- =========================================================
-- DabbyMarket — 0032 : DURCISSEMENT (fonctions internes et table sans RLS)
--
-- Constat (audit, vérifié sur une base rejouée 0001→0031) :
--  * health_deactivate_offers(p_shop) est SECURITY DEFINER, sans aucun contrôle, et exécutable
--    par anon/authenticated via l'API RPC : n'importe qui pouvait désactiver les offres de santé
--    de N'IMPORTE QUELLE boutique (sabotage). Elle n'est appelée que par d'autres fonctions
--    SECURITY DEFINER (0022) et par pg_cron.
--  * health_expire_profiles() et grant_welcome_bonus_if_eligible_flash() : même exposition inutile.
--  * grant_welcome_bonus_if_eligible(uuid) est appelée par le client connecté : on retire
--    seulement l'accès anonyme.
--  * device_signup_log n'avait pas de RLS (lisible / modifiable via l'API par tout le monde).
-- ADDITIVE : seuls des privilèges sont retirés. Les appelants internes (fonctions SECURITY
-- DEFINER, triggers, pg_cron) s'exécutent avec les droits du propriétaire : aucun impact.
-- =========================================================

revoke execute on function health_deactivate_offers(uuid) from public, anon, authenticated;
revoke execute on function health_expire_profiles() from public, anon, authenticated;
revoke execute on function grant_welcome_bonus_if_eligible_flash(uuid) from public, anon, authenticated;
revoke execute on function bill_quota_overage() from public, anon, authenticated;
revoke execute on function grant_welcome_bonus_if_eligible(uuid) from public, anon;

alter table device_signup_log enable row level security;  -- aucune politique : accès réservé aux fonctions SECURITY DEFINER
revoke all on device_signup_log from anon, authenticated;
