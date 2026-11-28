-- Tests manuels 0026 + 0027 (psql, base rejouée 0001→0027). Attendus commentés.
-- 0026 : phone bloqué pour authenticated, my_profile() OK, admin_profile_phones() réservé admin.
insert into auth.users(id,phone,raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a1','+237600000001','{"name":"Alice","phone":"+237600000001"}'),('00000000-0000-0000-0000-0000000000b2','+237600000002','{"name":"Bob","phone":"+237600000002"}');
update profiles set is_admin=true where name='Bob';
set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-0000000000a1';
select 'public cols ok', count(*) from profiles;
do $$ begin perform phone from profiles; raise exception 'FUITE'; exception when insufficient_privilege then raise notice 'phone bloqué OK'; end $$;
select 'my_profile phone=', phone from my_profile();
insert into shops(owner_id,name,category) values (auth.uid(),'Boutique A','mode');
select 'shops visibles', count(*) from shops;
do $$ begin update conversations set order_confirmed=true; raise exception 'x'; exception when others then raise notice 'conv update: %', sqlerrm; end $$;
select 'phones non admin', count(*) from admin_profile_phones(array['00000000-0000-0000-0000-0000000000b2'::uuid]);
set request.jwt.claim.sub='00000000-0000-0000-0000-0000000000b2';
select 'phones admin', count(*) from admin_profile_phones(array['00000000-0000-0000-0000-0000000000a1'::uuid]);
select 'admin voit tx', count(*) from pepites_transactions;
reset role; set role anon; select 'anon profils', count(*) from profiles;
-- 0027 : annonce shop unique, produits groupés, forge refusée, quota, rails, santé.
update app_config set value='2' where key='posts_max_per_day';
set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-0000000000a1';
do $$ begin update posts set status='removed' where author_id=auth.uid() and post_type='social'; raise notice 'STATUS NON BLOQUE'; exception when others then raise notice 'status client bloqué OK: %', sqlerrm; end $$;
do $$ begin insert into posts(author_id,text) values (auth.uid(),'p2'); raise notice 'p2 ok'; insert into posts(author_id,text) values (auth.uid(),'p3'); raise notice 'QUOTA NON APPLIQUE'; exception when others then raise notice 'quota OK: %', sqlerrm; end $$;
reset role; update app_config set value='20' where key='posts_max_per_day';
insert into auth.users(id,phone,raw_user_meta_data) select ('00000000-0000-0000-0000-0000000001'||lpad(g::text,2,'0'))::uuid,'+2376100000'||g,jsonb_build_object('name','V'||g,'phone','+2376100000'||g) from generate_series(1,4) g;
insert into shops(owner_id,name,category,city) select id,'Boutique '||name,'electronique','Yaoundé' from profiles where name like 'V%';
insert into products(shop_id,name,price_xaf,category,condition,images,availability_status) select s.id,'Tel '||s.name,90000,'electronique','Neuf','{x}','available' from shops s where s.name like 'Boutique V%';
select 'shop_new posts', count(*) from posts where post_type='shop_new';
select 'rail keys', string_agg(r->>'key'||'('||jsonb_array_length(r->'items')||')', ', ') from jsonb_array_elements(feed_rails('Yaoundé')) r;
-- sponsorisé : boost actif article sur 2 produits
insert into boost_catalog(id,boost_type,duration_hours,cost_pepites,label) values ('t','article',24,1,'t') on conflict do nothing;
insert into boosts(buyer_id,target_type,target_id,boost_catalog_id,boost_type,expires_at) select s.owner_id,'product',p.id,'t','article',now()+interval '1 day' from products p join shops s on s.id=p.shop_id where s.name like 'Boutique V%' limit 3;
select 'rail keys + sponsored', string_agg(r->>'key'||'('||jsonb_array_length(r->'items')||',sp='||(r->>'sponsored')||')', ', ') from jsonb_array_elements(feed_rails('Yaoundé')) r;
update shops set reliability_status='unreliable' where name='Boutique V1';
select 'sponsored après V1 peu fiable', jsonb_array_length(r->'items') from jsonb_array_elements(feed_rails(null)) r where r->>'key'='sponsored_products';
-- santé : un dossier retire les annonces
insert into health_profiles(shop_id,facility_type,authorization_ref,responsible_name) select id,'pharmacy','X','Dr' from shops where name='Boutique V2';
select 'annonces V2 après dossier santé', string_agg(status,',') from posts where shop_id=(select id from shops where name='Boutique V2');
select 'feed visible V2', count(*) from feed_posts('recent',30) where shop->>'name'='Boutique V2';
