\set ON_ERROR_STOP 0
update profiles set pepites_balance=200 where id='00000000-0000-0000-0000-0000000000a1';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false);
set role authenticated;
select 'ok_campaign', public.create_campaign('shop','a795ca54-3a3d-43bb-8303-b0bf1fc881d3',array['carte_24h','recherche_48h']) as cid \gset
select :'ok_campaign' as marker;
select 'dup type' ; select public.create_campaign('shop','a795ca54-3a3d-43bb-8303-b0bf1fc881d3',array['carte_24h','carte_7d']);
select 'accueil excluded'; select public.create_campaign('shop','a795ca54-3a3d-43bb-8303-b0bf1fc881d3',array['accueil_24h']);
select 'not owner'; select public.create_campaign('shop','a4901b73-4a7e-47fc-bbba-bb760dd8cefd',array['carte_24h']);
select 'insufficient'; select public.create_campaign('shop','a795ca54-3a3d-43bb-8303-b0bf1fc881d3',array['carte_7d','recherche_7d','article_7d']);
reset role;
select pepites_balance from profiles where id='00000000-0000-0000-0000-0000000000a1';
select count(*) campaigns from visibility_campaigns;
select count(*) boosts_linked from boosts where campaign_id is not null;
-- events: visitor anon-style client
set role anon;
select public.record_visibility_event('shop','a795ca54-3a3d-43bb-8303-b0bf1fc881d3','impression','explore','cli1');
select public.record_visibility_event('shop','a795ca54-3a3d-43bb-8303-b0bf1fc881d3','impression','explore','cli1');
select public.record_visibility_event('shop','a795ca54-3a3d-43bb-8303-b0bf1fc881d3','open','explore','cli1');
select public.record_visibility_event('shop','a4901b73-4a7e-47fc-bbba-bb760dd8cefd','impression','explore','cli1');
select count(*) direct_read from visibility_events;
reset role;
select event,count(*) from visibility_events group by 1;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false);
set role authenticated;
select public.record_visibility_event('shop','a795ca54-3a3d-43bb-8303-b0bf1fc881d3','impression','home',null);
select public.campaign_results((select id from visibility_campaigns limit 1));
select id,label,total_pepites,is_active,impressions,opens from public.my_campaigns();
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000102',false);
select 'other user results', public.campaign_results((select id from visibility_campaigns limit 1));
select 'admin overview as non-admin'; select * from public.admin_campaigns_overview();
