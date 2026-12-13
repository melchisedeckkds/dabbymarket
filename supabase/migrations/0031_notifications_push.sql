-- =========================================================
-- DabbyMarket — 0031 : MOTEUR DE NOTIFICATIONS MULTICANAL (Web Push / FCM)
--
-- ADDITIVE : aucune table ni donnée existante n'est supprimée.
-- Principe : TOUTES les notifications métier passent déjà par
-- dm_push_notification() -> table `notifications`. On y branche :
--   * un classement transactionnel / activité / marketing ;
--   * une file de livraison `notification_deliveries` (1 ligne / appareil) ;
--   * des appareils `push_subscriptions` (fournisseur interchangeable) ;
--   * des préférences étendues (consentement marketing, heures calmes, push) ;
--   * une notification « nouveau message » SANS contenu privé ;
--   * le résumé quotidien et la réactivation (uniquement avec du contenu réel).
-- L'envoi réel est fait par la fonction Edge `push-dispatch` (clé de service).
-- Prérequis : 0018 (notifications, notification_prefs, dm_push_notification).
-- =========================================================

-- ---------------------------------------------------------
-- 1. Préférences étendues
-- ---------------------------------------------------------
alter table notification_prefs add column if not exists push_enabled boolean not null default true;
alter table notification_prefs add column if not exists message_notifs boolean not null default true;
alter table notification_prefs add column if not exists marketing_enabled boolean not null default false;  -- opt-in explicite
alter table notification_prefs add column if not exists digest_enabled boolean not null default false;     -- opt-in explicite
alter table notification_prefs add column if not exists quiet_start smallint default 22 check (quiet_start between 0 and 23);
alter table notification_prefs add column if not exists quiet_end smallint default 7 check (quiet_end between 0 and 23);
alter table notification_prefs add column if not exists timezone text not null default 'Africa/Douala';

-- ---------------------------------------------------------
-- 2. Classes de notification (transactionnel ≠ marketing)
-- ---------------------------------------------------------
alter table notifications add column if not exists push_class text not null default 'activity';
do $$ begin
  alter table notifications add constraint notifications_push_class_check
    check (push_class in ('transactional', 'activity', 'marketing'));
exception when duplicate_object then null; end $$;

alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'restock','price_change','new_product','review_received','availability_report','demand','stale_reminder','system',
  'message','digest','reactivation'));

-- ---------------------------------------------------------
-- 3. Appareils (abonnements push). Le point de terminaison est un SECRET :
--    jamais lisible par le client (privilèges de colonnes + RPC dédiées).
-- ---------------------------------------------------------
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  provider text not null check (provider in ('webpush', 'fcm')),
  endpoint text not null check (char_length(endpoint) between 20 and 2048),
  p256dh text,
  auth text,
  platform text not null default 'web' check (platform in ('web', 'android', 'ios')),
  device_label text check (char_length(device_label) <= 80),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count integer not null default 0,
  revoked_at timestamptz,
  unique (provider, endpoint)
);
create index if not exists push_subscriptions_user_idx on push_subscriptions (user_id) where revoked_at is null;

alter table push_subscriptions enable row level security;
drop policy if exists "Appareils : lecture propre" on push_subscriptions;
create policy "Appareils : lecture propre" on push_subscriptions for select using (auth.uid() = user_id);
revoke all on push_subscriptions from anon, authenticated;
grant select (id, user_id, provider, platform, device_label, created_at, last_seen_at, revoked_at) on push_subscriptions to authenticated;
grant all on push_subscriptions to service_role;

-- ---------------------------------------------------------
-- 4. File de livraison + mesure fiable
--    sent    = accepté par le service push (PAS « délivré » : Web Push ne le dit pas)
--    clicked = ouverture VÉRIFIÉE (le service worker appelle mark_notification_clicked)
-- ---------------------------------------------------------
create table if not exists notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references notifications(id) on delete cascade,
  subscription_id uuid not null references push_subscriptions(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'expired', 'skipped')),
  attempts smallint not null default 0,
  scheduled_for timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  clicked_at timestamptz,
  last_http_status integer,
  last_error text check (char_length(last_error) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (notification_id, subscription_id)
);
create index if not exists notification_deliveries_queue_idx on notification_deliveries (scheduled_for, next_attempt_at) where status = 'pending';
create index if not exists notification_deliveries_notif_idx on notification_deliveries (notification_id);
alter table notification_deliveries enable row level security;  -- aucune politique : service_role / fonctions uniquement
revoke all on notification_deliveries from anon, authenticated;
grant all on notification_deliveries to service_role;

-- ---------------------------------------------------------
-- 5. dm_push_notification : même signature, préférences étendues, classe
--    (CREATE OR REPLACE : tous les appelants existants restent valides)
-- ---------------------------------------------------------
create or replace function dm_push_notification(
  p_user uuid, p_audience text, p_kind text, p_title text, p_body text,
  p_link text, p_data jsonb, p_dedupe text, p_pref text
) returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_prefs notification_prefs%rowtype;
  v_allowed boolean := true;
  v_today integer;
  v_cap integer;
  v_class text := case
    when p_kind in ('message', 'system') then 'transactional'
    when p_kind in ('digest', 'reactivation') then 'marketing'
    else 'activity' end;
begin
  if p_user is null then return false; end if;
  select * into v_prefs from notification_prefs where user_id = p_user;
  if found then
    v_allowed := case p_pref
      when 'restock' then v_prefs.restock
      when 'price_change' then v_prefs.price_change
      when 'new_product' then v_prefs.new_product
      when 'merchant_reviews' then v_prefs.merchant_reviews
      when 'merchant_reports' then v_prefs.merchant_reports
      when 'merchant_demand' then v_prefs.merchant_demand
      when 'merchant_reminders' then v_prefs.merchant_reminders
      when 'message' then v_prefs.message_notifs
      when 'digest' then v_prefs.digest_enabled
      when 'reactivation' then v_prefs.marketing_enabled
      else true end;
  elsif p_pref in ('digest', 'reactivation') then
    v_allowed := false;  -- jamais de marketing sans consentement explicite
  end if;
  if not v_allowed then return false; end if;

  -- Le plafond quotidien protège contre le bruit ; il ne bride JAMAIS le transactionnel (messages).
  if p_audience = 'customer' and v_class <> 'transactional' then
    v_cap := coalesce(v_prefs.max_per_day, config_int('notify_max_per_day_default'), 12);
    select count(*) into v_today from notifications
      where user_id = p_user and audience = 'customer' and push_class <> 'transactional' and created_at > date_trunc('day', now());
    if v_today >= v_cap then return false; end if;
  end if;

  insert into notifications (user_id, audience, kind, title, body, link, data, dedupe_key, push_class)
  values (p_user, p_audience, p_kind, p_title, p_body, p_link, coalesce(p_data, '{}'::jsonb), p_dedupe, v_class)
  on conflict (user_id, dedupe_key) do nothing;
  return found;
end; $$;
revoke execute on function dm_push_notification(uuid,text,text,text,text,text,jsonb,text,text) from public, anon, authenticated;

-- ---------------------------------------------------------
-- 6. Heures calmes (fuseau de l'utilisateur)
-- ---------------------------------------------------------
create or replace function dm_next_allowed_time(p_now timestamptz, p_tz text, p_start integer, p_end integer)
returns timestamptz language plpgsql stable set search_path = public as $$
declare
  v_tz text := coalesce(nullif(p_tz, ''), 'Africa/Douala');
  v_local timestamp;
  v_h integer;
  v_quiet boolean;
  v_target timestamp;
begin
  if p_start is null or p_end is null or p_start = p_end then return p_now; end if;
  if not exists (select 1 from pg_timezone_names where name = v_tz) then v_tz := 'Africa/Douala'; end if;
  v_local := p_now at time zone v_tz;
  v_h := extract(hour from v_local)::int;
  v_quiet := case when p_start < p_end then v_h >= p_start and v_h < p_end else (v_h >= p_start or v_h < p_end) end;
  if not v_quiet then return p_now; end if;
  v_target := date_trunc('day', v_local) + make_interval(hours => p_end);
  if v_target <= v_local then v_target := v_target + interval '1 day'; end if;
  return v_target at time zone v_tz;
end; $$;

-- ---------------------------------------------------------
-- 7. Mise en file à chaque nouvelle notification
--    Ne doit JAMAIS faire échouer l'insertion de la notification.
-- ---------------------------------------------------------
create or replace function dm_enqueue_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_prefs notification_prefs%rowtype;
  v_sched timestamptz := now();
  v_has_prefs boolean;
begin
  begin
    select * into v_prefs from notification_prefs where user_id = new.user_id;
    v_has_prefs := found;
    if v_has_prefs and not v_prefs.push_enabled then return new; end if;
    if new.push_class = 'marketing' then
      if not coalesce(v_prefs.marketing_enabled, false) then return new; end if;
      -- 1 notification marketing par jour au maximum.
      if exists (select 1 from notifications n where n.user_id = new.user_id and n.push_class = 'marketing'
                   and n.id <> new.id and n.created_at > date_trunc('day', now())) then return new; end if;
    end if;
    if new.push_class <> 'transactional' then
      v_sched := dm_next_allowed_time(now(), coalesce(v_prefs.timezone, 'Africa/Douala'),
                   case when v_has_prefs then v_prefs.quiet_start else 22 end,
                   case when v_has_prefs then v_prefs.quiet_end else 7 end);
    end if;
    insert into notification_deliveries (notification_id, subscription_id, scheduled_for, next_attempt_at)
      select new.id, s.id, v_sched, v_sched from push_subscriptions s
      where s.user_id = new.user_id and s.revoked_at is null
      on conflict do nothing;
  exception when others then
    raise warning 'dm_enqueue_push: % (notification %)', sqlerrm, new.id;
  end;
  return new;
end; $$;
drop trigger if exists trg_enqueue_push on notifications;
create trigger trg_enqueue_push after insert on notifications for each row execute function dm_enqueue_push();

-- ---------------------------------------------------------
-- 8. Gestion des appareils par l'utilisateur
-- ---------------------------------------------------------
create or replace function register_push_subscription(
  p_provider text, p_endpoint text, p_p256dh text default null, p_auth text default null,
  p_platform text default 'web', p_label text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  if p_provider not in ('webpush', 'fcm') then raise exception 'Fournisseur inconnu'; end if;
  if p_provider = 'webpush' and (p_endpoint !~ '^https://' or p_p256dh is null or p_auth is null) then
    raise exception 'Abonnement Web Push invalide';
  end if;
  if p_platform not in ('web', 'android', 'ios') then p_platform := 'web'; end if;

  insert into push_subscriptions (user_id, provider, endpoint, p256dh, auth, platform, device_label)
  values (auth.uid(), p_provider, p_endpoint, p_p256dh, p_auth, p_platform, left(p_label, 80))
  on conflict (provider, endpoint) do update
    set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, platform = excluded.platform,
        device_label = coalesce(excluded.device_label, push_subscriptions.device_label),
        last_seen_at = now(), revoked_at = null, failure_count = 0
  returning id into v_id;

  -- Au plus 10 appareils actifs par compte : les plus anciens sont révoqués.
  update push_subscriptions set revoked_at = now()
    where user_id = auth.uid() and revoked_at is null
      and id in (select id from push_subscriptions where user_id = auth.uid() and revoked_at is null
                 order by last_seen_at desc offset 10);
  return v_id;
end; $$;
revoke execute on function register_push_subscription(text,text,text,text,text,text) from public, anon;
grant execute on function register_push_subscription(text,text,text,text,text,text) to authenticated;

create or replace function revoke_push_subscription(p_provider text, p_endpoint text)
returns void language sql security definer set search_path = public as $$
  update push_subscriptions set revoked_at = now()
  where user_id = auth.uid() and provider = p_provider and endpoint = p_endpoint and revoked_at is null;
$$;
revoke execute on function revoke_push_subscription(text,text) from public, anon;
grant execute on function revoke_push_subscription(text,text) to authenticated;

create or replace function revoke_push_device(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update push_subscriptions set revoked_at = now() where id = p_id and user_id = auth.uid() and revoked_at is null;
$$;
revoke execute on function revoke_push_device(uuid) from public, anon;
grant execute on function revoke_push_device(uuid) to authenticated;

create or replace function my_push_devices(p_current_endpoint text default null)
returns table (id uuid, provider text, platform text, device_label text, created_at timestamptz, last_seen_at timestamptz, is_current boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.provider, s.platform, s.device_label, s.created_at, s.last_seen_at, (s.endpoint = p_current_endpoint)
  from push_subscriptions s where s.user_id = auth.uid() and s.revoked_at is null order by s.last_seen_at desc;
$$;
revoke execute on function my_push_devices(text) from public, anon;
grant execute on function my_push_devices(text) to authenticated;

-- Ouverture VÉRIFIÉE : appelée par le service worker (notificationclick) via l'application.
create or replace function mark_notification_clicked(p_notification uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if not exists (select 1 from notifications where id = p_notification and user_id = auth.uid()) then return; end if;
  update notification_deliveries set clicked_at = coalesce(clicked_at, now()) where notification_id = p_notification;
  update notifications set read_at = coalesce(read_at, now()) where id = p_notification and user_id = auth.uid();
end; $$;
revoke execute on function mark_notification_clicked(uuid) from public, anon;
grant execute on function mark_notification_clicked(uuid) to authenticated;

-- ---------------------------------------------------------
-- 9. Fonctions du répartiteur (service_role UNIQUEMENT)
-- ---------------------------------------------------------
create or replace function claim_push_deliveries(p_limit integer default 50)
returns table (
  delivery_id uuid, notification_id uuid, user_id uuid, provider text, endpoint text, p256dh text, auth text,
  kind text, push_class text, title text, body text, link text, attempts smallint
) language plpgsql security definer set search_path = public as $$
begin
  -- Reprise des envois restés bloqués (fonction interrompue).
  update notification_deliveries set status = 'pending', updated_at = now()
    where status = 'sending' and updated_at < now() - interval '5 minutes';
  -- Inutile de notifier ce que l'utilisateur a déjà lu dans l'application, ou un appareil révoqué.
  update notification_deliveries d set status = 'skipped', updated_at = now()
    where d.status = 'pending' and (
      exists (select 1 from notifications n where n.id = d.notification_id and n.read_at is not null)
      or exists (select 1 from push_subscriptions s where s.id = d.subscription_id and s.revoked_at is not null));

  return query
  with c as (
    select d.id from notification_deliveries d
    where d.status = 'pending' and d.scheduled_for <= now() and d.next_attempt_at <= now()
    order by d.scheduled_for limit least(greatest(p_limit, 1), 200)
    for update skip locked
  ), u as (
    update notification_deliveries d set status = 'sending', attempts = d.attempts + 1, updated_at = now()
    from c where d.id = c.id returning d.*
  )
  select u.id, u.notification_id, n.user_id, s.provider, s.endpoint, s.p256dh, s.auth,
         n.kind, n.push_class, n.title, n.body, n.link, u.attempts
  from u join notifications n on n.id = u.notification_id join push_subscriptions s on s.id = u.subscription_id;
end; $$;
revoke execute on function claim_push_deliveries(integer) from public, anon, authenticated;
grant execute on function claim_push_deliveries(integer) to service_role;

create or replace function complete_push_delivery(p_id uuid, p_outcome text, p_http integer default null, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_d notification_deliveries%rowtype;
begin
  select * into v_d from notification_deliveries where id = p_id;
  if not found then return; end if;
  if p_outcome = 'sent' then
    update notification_deliveries set status = 'sent', sent_at = now(), last_http_status = p_http, last_error = null, updated_at = now() where id = p_id;
    update push_subscriptions set last_success_at = now(), failure_count = 0 where id = v_d.subscription_id;
  elsif p_outcome = 'expired' then  -- 404 / 410 : appareil désabonné -> on le retire définitivement
    update notification_deliveries set status = 'expired', last_http_status = p_http, last_error = left(p_error, 300), updated_at = now() where id = p_id;
    update push_subscriptions set revoked_at = now() where id = v_d.subscription_id;
  elsif p_outcome = 'retry' and v_d.attempts < 4 then
    update notification_deliveries set status = 'pending', last_http_status = p_http, last_error = left(p_error, 300),
      next_attempt_at = now() + make_interval(mins => (v_d.attempts * v_d.attempts * 2)), updated_at = now() where id = p_id;
  else
    update notification_deliveries set status = 'failed', last_http_status = p_http, last_error = left(p_error, 300), updated_at = now() where id = p_id;
    update push_subscriptions set failure_count = failure_count + 1,
      revoked_at = case when failure_count + 1 >= 8 then now() else revoked_at end where id = v_d.subscription_id;
  end if;
end; $$;
revoke execute on function complete_push_delivery(uuid,text,integer,text) from public, anon, authenticated;
grant execute on function complete_push_delivery(uuid,text,integer,text) to service_role;

-- ---------------------------------------------------------
-- 10. Nouveau message -> notification SANS contenu privé
--     (le texte du message n'apparaît jamais sur l'écran verrouillé)
-- ---------------------------------------------------------
create or replace function dm_notify_new_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_c conversations%rowtype; v_to uuid; v_name text; v_aud text;
begin
  begin
    select * into v_c from conversations where id = new.conversation_id;
    if not found then return new; end if;
    v_to := case when new.sender_id = v_c.buyer_id then v_c.seller_id else v_c.buyer_id end;
    if v_to is null or v_to = new.sender_id then return new; end if;
    v_aud := case when v_to = v_c.seller_id then 'merchant' else 'customer' end;
    select name into v_name from profiles where id = new.sender_id;
    perform dm_push_notification(
      v_to, v_aud, 'message', 'Nouveau message', coalesce('De ' || v_name, 'Ouvrez DabbyMarket pour le lire.'),
      '/messages/' || new.conversation_id, jsonb_build_object('conversation_id', new.conversation_id),
      -- une notification par conversation et par tranche de 10 min : pas de rafale.
      'msg:' || new.conversation_id || ':' || (extract(epoch from now())::bigint / 600)::text, 'message');
  exception when others then
    raise warning 'dm_notify_new_message: %', sqlerrm;
  end;
  return new;
end; $$;
drop trigger if exists trg_notify_new_message on messages;
create trigger trg_notify_new_message after insert on messages for each row execute function dm_notify_new_message();

-- ---------------------------------------------------------
-- 11. Résumé quotidien et réactivation — UNIQUEMENT avec du contenu réel
--     (nouveautés des boutiques suivies). Aucune fausse urgence.
--     À planifier (cron) ; voir docs/GUIDE_MISE_A_JOUR_DABBYMARKET.md.
-- ---------------------------------------------------------
create or replace function dm_generate_daily_digest() returns integer
language plpgsql security definer set search_path = public as $$
declare v_u record; v_n integer; v_sent integer := 0;
begin
  for v_u in select p.user_id from notification_prefs p where p.digest_enabled loop
    select count(*) into v_n from products pr join follows f on f.shop_id = pr.shop_id and f.follower_id = v_u.user_id
      where pr.created_at > now() - interval '1 day';
    if v_n > 0 and dm_push_notification(
         v_u.user_id, 'customer', 'digest', 'Votre résumé Dabby',
         v_n || (case when v_n > 1 then ' nouveautés' else ' nouveauté' end) || ' dans les boutiques que vous suivez.',
         '/', jsonb_build_object('count', v_n), 'digest:' || to_char(now(), 'YYYYMMDD'), 'digest') then
      v_sent := v_sent + 1;
    end if;
  end loop;
  return v_sent;
end; $$;
revoke execute on function dm_generate_daily_digest() from public, anon, authenticated;
grant execute on function dm_generate_daily_digest() to service_role;

create or replace function dm_generate_reactivation() returns integer
language plpgsql security definer set search_path = public as $$
declare v_u record; v_n integer; v_sent integer := 0;
begin
  for v_u in
    select p.user_id from notification_prefs p join auth.users u on u.id = p.user_id
    where p.marketing_enabled and coalesce(u.last_sign_in_at, u.created_at) < now() - interval '7 days'
  loop
    select count(*) into v_n from products pr join follows f on f.shop_id = pr.shop_id and f.follower_id = v_u.user_id
      where pr.created_at > now() - interval '7 days';
    if v_n > 0 and dm_push_notification(
         v_u.user_id, 'customer', 'reactivation', 'Du nouveau près de chez vous',
         v_n || (case when v_n > 1 then ' nouveaux articles' else ' nouvel article' end) || ' dans les boutiques que vous suivez depuis votre dernière visite.',
         '/', jsonb_build_object('count', v_n), 'react:' || to_char(now(), 'IYYY-IW'), 'reactivation') then
      v_sent := v_sent + 1;
    end if;
  end loop;
  return v_sent;
end; $$;
revoke execute on function dm_generate_reactivation() from public, anon, authenticated;
grant execute on function dm_generate_reactivation() to service_role;

-- ---------------------------------------------------------
-- 12. Indicateurs fiables (administrateurs)
-- ---------------------------------------------------------
create or replace function admin_push_stats(p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not dm_is_admin() then raise exception 'Réservé aux administrateurs'; end if;
  select jsonb_build_object(
    'days', p_days,
    'prepared', count(*),
    'sent', count(*) filter (where status = 'sent'),
    'failed', count(*) filter (where status = 'failed'),
    'expired_devices', count(*) filter (where status = 'expired'),
    'skipped_already_read', count(*) filter (where status = 'skipped'),
    'pending', count(*) filter (where status in ('pending', 'sending')),
    'clicked_verified', count(*) filter (where clicked_at is not null),
    'click_rate_of_sent', case when count(*) filter (where status = 'sent') = 0 then null
      else round(100.0 * count(*) filter (where clicked_at is not null) / count(*) filter (where status = 'sent'), 1) end,
    'note', '« sent » = accepté par le service push ; la livraison réelle n''est pas mesurable en Web Push.'
  ) into v from notification_deliveries where created_at > now() - make_interval(days => greatest(p_days, 1));
  return v || jsonb_build_object(
    'active_devices', (select count(*) from push_subscriptions where revoked_at is null),
    'push_users', (select count(distinct user_id) from push_subscriptions where revoked_at is null),
    'push_disabled_users', (select count(*) from notification_prefs where not push_enabled));
end; $$;
revoke execute on function admin_push_stats(integer) from public, anon;
grant execute on function admin_push_stats(integer) to authenticated;
