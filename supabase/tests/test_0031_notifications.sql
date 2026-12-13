-- Test 0031 : moteur de notifications push.  Exécution : psql -v ON_ERROR_STOP=1 -f test_0031_notifications.sql
-- (base de test jetable ; à ne PAS lancer en production)
\set ON_ERROR_STOP on
begin;

-- Utilisateurs de test (le déclencheur d'inscription crée les profils)
insert into auth.users (id, phone, raw_user_meta_data) values
 ('aaaaaaaa-0000-0000-0000-000000000001', '+237600000001', '{"name":"Alice","phone":"+237600000001"}'),
 ('aaaaaaaa-0000-0000-0000-000000000002', '+237600000002', '{"name":"Bob","phone":"+237600000002"}');

create temp table t_res (name text, ok boolean, detail text);
grant all on t_res to public;
\o /dev/null
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$
  insert into t_res values (p_name, coalesce(p_ok, false), p_detail) $$;

-- ---- 1. Heures calmes (fuseau Africa/Douala = UTC+1) ----
select pg_temp.check('quiet: 23h30 locale -> reporté à 07h00 locale',
  dm_next_allowed_time('2026-12-13 22:30+00', 'Africa/Douala', 22, 7) = '2026-12-14 06:00+00'::timestamptz,
  dm_next_allowed_time('2026-12-13 22:30+00', 'Africa/Douala', 22, 7)::text);
select pg_temp.check('quiet: 03h00 locale -> 07h00 le même jour',
  dm_next_allowed_time('2026-12-13 02:00+00', 'Africa/Douala', 22, 7) = '2026-12-13 06:00+00'::timestamptz);
select pg_temp.check('quiet: 12h00 locale -> immédiat',
  dm_next_allowed_time('2026-12-13 11:00+00', 'Africa/Douala', 22, 7) = '2026-12-13 11:00+00'::timestamptz);
select pg_temp.check('quiet: désactivées (null) -> immédiat',
  dm_next_allowed_time('2026-12-13 22:30+00', 'Africa/Douala', null, null) = '2026-12-13 22:30+00'::timestamptz);
select pg_temp.check('quiet: fuseau invalide -> repli sûr',
  dm_next_allowed_time('2026-12-13 22:30+00', 'Nope/Zone', 22, 7) = '2026-12-14 06:00+00'::timestamptz);
select pg_temp.check('quiet: plage diurne 13-15 (start<end)',
  dm_next_allowed_time('2026-12-13 12:30+00', 'Africa/Douala', 13, 15) = '2026-12-13 14:00+00'::timestamptz);

-- ---- 2. Enregistrement d'appareil (en tant qu'Alice) ----
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select register_push_subscription('webpush', 'https://push.example.org/abcdefghijklmnop', 'p256dh-key', 'auth-key', 'web', 'Chrome Android') as sub_a \gset
select pg_temp.check('register: retourne un id', :'sub_a' is not null);
select pg_temp.check('register: idempotent (même endpoint = même ligne)',
  register_push_subscription('webpush', 'https://push.example.org/abcdefghijklmnop', 'p256dh-key', 'auth-key') = :'sub_a'::uuid);
do $$ begin
  begin perform register_push_subscription('webpush', 'http://insecure.example.org/abcdefghijklmnop', 'k', 'a'); raise exception 'devait échouer';
  exception when others then if sqlerrm = 'devait échouer' then raise; end if; end;
end $$;
select pg_temp.check('register: endpoint http refusé', true);
do $$ begin
  begin perform register_push_subscription('webpush', 'https://push.example.org/sansclefs0000000000'); raise exception 'devait échouer';
  exception when others then if sqlerrm = 'devait échouer' then raise; end if; end;
end $$;
select pg_temp.check('register: clés manquantes refusées', true);

-- ---- 3. Confidentialité des colonnes sensibles ----
set local role authenticated;
do $$ begin
  begin perform endpoint from push_subscriptions; raise exception 'FUITE';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.check('privilèges: endpoint illisible côté client', true);
select pg_temp.check('privilèges: ses appareils visibles via RPC', (select count(*) from my_push_devices('https://push.example.org/abcdefghijklmnop')) = 1);
reset role;

-- ---- 4. Notification d'activité -> livraison en file ----
insert into notification_prefs (user_id, quiet_start, quiet_end) values ('aaaaaaaa-0000-0000-0000-000000000001', null, null);
select dm_push_notification('aaaaaaaa-0000-0000-0000-000000000001', 'customer', 'restock', 'Disponible : Ciment', 'Boutique X', '/boutique/x', '{}', 'k1', 'restock') as created \gset
select pg_temp.check('notif: créée', :'created'::boolean);
select pg_temp.check('livraison: 1 ligne en attente', (select count(*) from notification_deliveries where status = 'pending') = 1);
select pg_temp.check('dédup: même clé -> pas de doublon',
  dm_push_notification('aaaaaaaa-0000-0000-0000-000000000001', 'customer', 'restock', 'Disponible : Ciment', 'Boutique X', '/boutique/x', '{}', 'k1', 'restock') = false);

-- ---- 5. Marketing : jamais sans consentement ----
select pg_temp.check('marketing: refusé sans consentement',
  dm_push_notification('aaaaaaaa-0000-0000-0000-000000000002', 'customer', 'reactivation', 't', 'b', '/', '{}', 'r1', 'reactivation') = false);
select pg_temp.check('marketing: refusé si marketing_enabled = false',
  dm_push_notification('aaaaaaaa-0000-0000-0000-000000000001', 'customer', 'reactivation', 't', 'b', '/', '{}', 'r2', 'reactivation') = false);
update notification_prefs set marketing_enabled = true where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.check('marketing: accepté avec consentement',
  dm_push_notification('aaaaaaaa-0000-0000-0000-000000000001', 'customer', 'reactivation', 't', 'b', '/', '{}', 'r3', 'reactivation') = true);
select dm_push_notification('aaaaaaaa-0000-0000-0000-000000000001', 'customer', 'digest', 't', 'b', '/', '{}', 'd1', 'digest');  -- digest_enabled=false -> refusé
select pg_temp.check('marketing: classé « marketing »', (select push_class from notifications where dedupe_key = 'r3') = 'marketing');
select pg_temp.check('marketing: 1 push/jour max (2e notif in-app sans push)', (
  select count(*) from notification_deliveries d join notifications n on n.id = d.notification_id where n.push_class = 'marketing') = 1);
update notification_prefs set marketing_enabled = true, digest_enabled = true where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
select dm_push_notification('aaaaaaaa-0000-0000-0000-000000000001', 'customer', 'digest', 't2', 'b', '/', '{}', 'd2', 'digest');
select pg_temp.check('marketing: 2e marketing du jour -> notification créée mais SANS livraison push', (
  select count(*) from notifications where push_class = 'marketing' and user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 2
  and (select count(*) from notification_deliveries d join notifications n on n.id = d.notification_id where n.push_class = 'marketing') = 1);

-- ---- 6. Messages : transactionnel, sans contenu privé ----
insert into conversations (id, buyer_id, seller_id) values ('cccccccc-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into messages (conversation_id, sender_id, text) values ('cccccccc-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'Mon code secret est 1234');
select pg_temp.check('message: notification créée pour le destinataire (vendeur)',
  (select count(*) from notifications where kind = 'message' and user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 1);
select pg_temp.check('message: AUCUN contenu privé dans la notification',
  (select bool_and(coalesce(body, '') not like '%secret%' and coalesce(body, '') not like '%1234%' and title not like '%secret%') from notifications where kind = 'message'));
select pg_temp.check('message: classe transactionnelle', (select push_class from notifications where kind = 'message') = 'transactional');
insert into messages (conversation_id, sender_id, text) values ('cccccccc-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'Relance');
select pg_temp.check('message: rafale regroupée (1 notif / conversation / 10 min)',
  (select count(*) from notifications where kind = 'message') = 1);
select pg_temp.check('message: notification de l''expéditeur jamais créée', not exists (select 1 from notifications where kind = 'message' and user_id = 'aaaaaaaa-0000-0000-0000-000000000002'));

-- ---- 7. Plafond quotidien : ne bride pas le transactionnel ----
update notification_prefs set max_per_day = 1 where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.check('plafond: activité bloquée après le plafond',
  dm_push_notification('aaaaaaaa-0000-0000-0000-000000000001', 'customer', 'restock', 't', 'b', '/', '{}', 'cap1', 'restock') = false);
update notification_prefs set max_per_day = 12 where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';

-- ---- 8. Répartiteur : claim / complete ----
select count(*) as claimed from claim_push_deliveries(50) \gset
select pg_temp.check('claim: livraisons dues récupérées', :claimed >= 1, :claimed::text);
select pg_temp.check('claim: seconde récupération vide (pas de double envoi)', (select count(*) from claim_push_deliveries(50)) = 0);
select id as did from notification_deliveries where status = 'sending' order by created_at limit 1 \gset
select complete_push_delivery(:'did'::uuid, 'retry', 503, 'Service Unavailable');
select pg_temp.check('retry: replanifiée avec délai', (select status = 'pending' and next_attempt_at > now() from notification_deliveries where id = :'did'::uuid));
update notification_deliveries set next_attempt_at = now() - interval '1 second' where id = :'did'::uuid;
select count(*) from claim_push_deliveries(50) \gset
select complete_push_delivery(:'did'::uuid, 'sent', 201);
select pg_temp.check('sent: statut + horodatage', (select status = 'sent' and sent_at is not null from notification_deliveries where id = :'did'::uuid));
select pg_temp.check('sent: compteur d''échecs remis à zéro', (select failure_count = 0 and last_success_at is not null from push_subscriptions where id = :'sub_a'::uuid));

-- 410 : appareil retiré
insert into notifications (user_id, audience, kind, title, dedupe_key) values ('aaaaaaaa-0000-0000-0000-000000000001', 'customer', 'system', 'Test', 'sys1');
select id as did2 from notification_deliveries where notification_id = (select id from notifications where dedupe_key = 'sys1') \gset
select count(*) from claim_push_deliveries(50) \gset
select complete_push_delivery(:'did2'::uuid, 'expired', 410, 'Gone');
select pg_temp.check('410: appareil révoqué automatiquement', (select revoked_at is not null from push_subscriptions where id = :'sub_a'::uuid));
insert into notifications (user_id, audience, kind, title, dedupe_key) values ('aaaaaaaa-0000-0000-0000-000000000001', 'customer', 'system', 'Test2', 'sys2');
select pg_temp.check('410: plus aucune livraison créée pour un appareil révoqué',
  (select count(*) from notification_deliveries where notification_id = (select id from notifications where dedupe_key = 'sys2')) = 0);

-- ---- 9. Réutilisation d'un appareil par un autre compte (changement d'utilisateur) ----
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000002';
select register_push_subscription('webpush', 'https://push.example.org/abcdefghijklmnop', 'p256dh-key', 'auth-key', 'web', 'Chrome') = :'sub_a'::uuid as same \gset
select pg_temp.check('changement de compte: l''appareil passe au nouvel utilisateur et est réactivé',
  :'same'::boolean and (select user_id = 'aaaaaaaa-0000-0000-0000-000000000002' and revoked_at is null from push_subscriptions where id = :'sub_a'::uuid));

-- ---- 10. Ouverture vérifiée ----
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000002';  -- Bob tente de marquer la notification d'Alice
select mark_notification_clicked((select id from notifications where dedupe_key = 'k1'));
select pg_temp.check('clic: un tiers ne peut pas marquer la notification d''un autre',
  (select clicked_at is null from notification_deliveries d join notifications n on n.id = d.notification_id where n.dedupe_key = 'k1'));
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select mark_notification_clicked((select id from notifications where dedupe_key = 'k1'));
select pg_temp.check('clic: marque l''ouverture du propriétaire',
  (select clicked_at is not null from notification_deliveries d join notifications n on n.id = d.notification_id where n.dedupe_key = 'k1'));

-- ---- 11. Statistiques réservées aux administrateurs ----
do $$ begin
  begin perform admin_push_stats(7); raise exception 'FUITE';
  exception when others then if sqlerrm = 'FUITE' then raise; end if; end;
end $$;
select pg_temp.check('stats: refusées aux non-administrateurs', true);
reset request.jwt.claim.sub;
update profiles set is_admin = true where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.check('stats: calculées pour un administrateur', (admin_push_stats(7)->>'sent')::int >= 1, admin_push_stats(7)::text);

-- ---- 12. Résumé quotidien : uniquement avec du contenu réel ----
reset request.jwt.claim.sub;
select pg_temp.check('digest: aucun résumé quand rien de nouveau', dm_generate_daily_digest() = 0);

\o
select name, case when ok then 'OK' else 'ÉCHEC' end as resultat, detail from t_res;
select case when count(*) filter (where not ok) = 0 then 'TOUS LES TESTS PASSENT (' || count(*) || ')' else count(*) filter (where not ok) || ' ÉCHEC(S)' end as bilan from t_res;
rollback;
