-- Retour arrière 0032 (rétablit l'exposition d'origine — déconseillé : voir la migration).
grant execute on function health_deactivate_offers(uuid) to public;
grant execute on function health_expire_profiles() to public;
grant execute on function grant_welcome_bonus_if_eligible_flash(uuid) to authenticated;
grant execute on function bill_quota_overage() to public;
grant execute on function grant_welcome_bonus_if_eligible(uuid) to public;
alter table device_signup_log disable row level security;
grant all on device_signup_log to anon, authenticated;
