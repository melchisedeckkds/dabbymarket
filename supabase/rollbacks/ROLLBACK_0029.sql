-- Retour arrière de 0029. Les boosts achetés via campagne restent valides (seul le lien campaign_id disparaît).
begin;
drop function if exists public.admin_campaigns_overview();
drop function if exists public.my_campaigns();
drop function if exists public.campaign_results(uuid);
drop function if exists public.record_visibility_event(text, uuid, text, text, text);
drop table if exists public.visibility_events;
drop function if exists public.create_campaign(text, uuid, text[]);
alter table public.boosts drop column if exists campaign_id;
drop table if exists public.visibility_campaigns;
commit;
