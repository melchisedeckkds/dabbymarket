-- Retour arrière 0031 (moteur de notifications push).
-- ATTENTION : supprime les appareils enregistrés et l'historique d'envoi push. Les notifications
-- elles-mêmes (table notifications) et leurs types d'origine sont conservés.
drop trigger if exists trg_notify_new_message on messages;
drop trigger if exists trg_enqueue_push on notifications;
drop function if exists admin_push_stats(integer);
drop function if exists dm_generate_reactivation();
drop function if exists dm_generate_daily_digest();
drop function if exists dm_notify_new_message();
drop function if exists complete_push_delivery(uuid, text, integer, text);
drop function if exists claim_push_deliveries(integer);
drop function if exists mark_notification_clicked(uuid);
drop function if exists my_push_devices(text);
drop function if exists revoke_push_device(uuid);
drop function if exists revoke_push_subscription(text, text);
drop function if exists register_push_subscription(text, text, text, text, text, text);
drop function if exists dm_enqueue_push();
drop function if exists dm_next_allowed_time(timestamptz, text, integer, integer);
drop table if exists notification_deliveries;
drop table if exists push_subscriptions;
-- Les notifications de types ajoutés (message, digest, reactivation) doivent être supprimées avant de restreindre la contrainte :
delete from notifications where kind in ('message', 'digest', 'reactivation');
alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'restock','price_change','new_product','review_received','availability_report','demand','stale_reminder','system'));
alter table notifications drop constraint if exists notifications_push_class_check;
alter table notifications drop column if exists push_class;
-- Colonnes de préférences ajoutées : conservées (inoffensives). Pour les retirer :
-- alter table notification_prefs drop column push_enabled, drop column message_notifs, drop column marketing_enabled,
--   drop column digest_enabled, drop column quiet_start, drop column quiet_end, drop column timezone;
-- dm_push_notification : rejouer la définition de 0018 pour revenir à la version d'origine.
