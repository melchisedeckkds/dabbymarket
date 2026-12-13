// =============================================================================
// push-dispatch — répartiteur des notifications (Web Push + FCM)
//
// Appelé toutes les minutes (Supabase Cron / pg_cron + pg_net) ou par un Database
// Webhook sur `notifications`. Il ne décide RIEN du métier : les événements, les
// préférences, les heures calmes et la déduplication sont déjà appliqués en base
// (migration 0031). Il se contente de :
//   1. réclamer les livraisons dues (claim_push_deliveries, sans double envoi) ;
//   2. regrouper les rafales (planBatches) ;
//   3. envoyer via le fournisseur adapté ;
//   4. consigner le résultat (sent / retry / expired / failed) ;
//   5. retirer automatiquement les appareils désabonnés (404/410).
//
// Sécurité : en-tête `x-dispatch-secret` = PUSH_DISPATCH_SECRET (ou jeton service_role).
// Secrets : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, PUSH_DISPATCH_SECRET,
//           (optionnel) FCM_SERVICE_ACCOUNT_JSON.
// =============================================================================

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import webpush from "npm:web-push@3.6.7";
import { classifyHttpStatus, planBatches, safeEqual, ttlSeconds, urgency, type Delivery, type Plan } from "../_shared/push-core.ts";
import { sendFcm } from "../_shared/fcm.ts";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST uniquement" }, 405);

  const secret = Deno.env.get("PUSH_DISPATCH_SECRET") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const given = req.headers.get("x-dispatch-secret") ?? "";
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const authorized = (secret && given && safeEqual(given, secret)) || (serviceKey && bearer && safeEqual(bearer, serviceKey));
  if (!authorized) return json({ error: "Non autorisé" }, 401);

  const vapidPub = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPriv = Deno.env.get("VAPID_PRIVATE_KEY");
  const webPushReady = !!(vapidPub && vapidPriv);
  if (webPushReady) webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:contact@dabbymarket.app", vapidPub!, vapidPriv!);
  const fcmJson = Deno.env.get("FCM_SERVICE_ACCOUNT_JSON");

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey, { auth: { persistSession: false } });
  const { data, error } = await admin.rpc("claim_push_deliveries", { p_limit: 100 });
  if (error) { console.error("dispatch:claim", error.message); return json({ error: "claim" }, 500); }

  const plans = planBatches((data ?? []) as Delivery[]);
  const stats = { claimed: (data ?? []).length, sent: 0, retry: 0, expired: 0, failed: 0, unconfigured: 0 };

  async function sendOne(plan: Plan): Promise<number | null> {
    const d = plan.primary;
    if (d.provider === "webpush") {
      if (!webPushReady) return -1;
      try {
        const r = await webpush.sendNotification(
          { endpoint: d.endpoint, keys: { p256dh: d.p256dh!, auth: d.auth! } },
          JSON.stringify(plan.payload),
          { TTL: ttlSeconds(d.push_class), urgency: urgency(d.push_class), topic: plan.payload.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || undefined },
        );
        return r.statusCode;
      } catch (e) {
        const sc = (e as { statusCode?: number }).statusCode;
        return typeof sc === "number" ? sc : null;
      }
    }
    if (d.provider === "fcm") {
      if (!fcmJson) return -1;
      try { return await sendFcm(d.endpoint, plan.payload, fcmJson); } catch { return null; }
    }
    return -1;
  }

  // Envois en parallèle, par petits lots, pour tenir dans le délai d'exécution de la fonction.
  const queue = [...plans];
  async function worker() {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const status = await sendOne(p);
      if (status === -1) {
        // Fournisseur non configuré : on ne brûle pas de tentative, on remet en attente avec délai.
        stats.unconfigured += p.members.length;
        for (const m of p.members) await admin.rpc("complete_push_delivery", { p_id: m.delivery_id, p_outcome: "retry", p_http: null, p_error: "provider_not_configured" });
        continue;
      }
      const outcome = classifyHttpStatus(status);
      for (const m of p.members) {
        await admin.rpc("complete_push_delivery", { p_id: m.delivery_id, p_outcome: outcome, p_http: status, p_error: outcome === "sent" ? null : `http_${status ?? "network"}` });
      }
      stats[outcome] += p.members.length;
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));

  console.log(JSON.stringify({ evt: "push-dispatch", ...stats }));
  return json(stats);
});
