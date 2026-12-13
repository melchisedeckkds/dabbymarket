// =============================================================================
// La Guérite — UNIQUE point d'entrée de l'assistant (v2)
//
// Flux :
//   1. Authentification (JWT) ; le visiteur non connecté est refusé (401).
//   2. Compréhension de la demande (intention FR/EN).
//   3. RECHERCHE RÉELLE dans la base avec le jeton DE L'UTILISATEUR → les politiques
//      RLS s'appliquent : La Guérite ne voit rien que l'utilisateur ne puisse voir.
//   4. Quota IA quotidien. Quota dépassé OU IA indisponible → réponse CLASSIQUE
//      déterministe (mêmes résultats, sans IA) : le service ne s'arrête jamais.
//   5. IA (si disponible) : reformule UNIQUEMENT les données réelles trouvées.
//      Fournisseur interchangeable : voir _shared/ai-provider.ts (AI_PROVIDERS).
//
// Secrets (supabase secrets set …) : voir .env.example et docs/GUIDE_MISE_A_JOUR_DABBYMARKET.md
//   GEMINI_API_KEY | AI_OPENAI_API_KEY + AI_OPENAI_BASE_URL | AI_PROVIDERS | AI_DAILY_LIMIT …
// =============================================================================

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { generateWithFallback, loadProviderChain } from "../_shared/ai-provider.ts";
import {
  buildContext, classicAnswer, detectIntent, formatLandmarkRows, formatProductRows, PLATFORM_FAQ,
  sanitizeMessages, serverRules, type GueriteResult, type Lang,
} from "../_shared/guerite-core.ts";

const CORS = {
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const DAILY_LIMIT = Number(Deno.env.get("AI_DAILY_LIMIT") ?? "40");
const MAX_RESULTS = 6;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  const t0 = Date.now();
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Connexion requise pour parler à La Guérite." }, 401);

    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    // Client « au nom de l'utilisateur » : toutes les lectures respectent la RLS.
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const { data: userData, error: userError } = await admin.auth.getUser(authHeader.replace("Bearer ", ""));
    if (userError || !userData.user) return json({ error: "Session invalide." }, 401);
    const userId = userData.user.id;

    const body = await req.json().catch(() => ({}));
    const lang: Lang = body?.lang === "en" ? "en" : "fr";
    const messages = sanitizeMessages(body?.messages);
    const last = [...messages].reverse().find((m) => m.role === "user");
    if (!last) return json({ error: "Message vide." }, 400);

    const loc = body?.location;
    const lat = typeof loc?.lat === "number" && Math.abs(loc.lat) <= 90 ? loc.lat : null;
    const lng = typeof loc?.lng === "number" && Math.abs(loc.lng) <= 180 ? loc.lng : null;

    // --- 2-3. Intention + recherche réelle (jamais dépendante de l'IA) ---------
    const intent = detectIntent(last.content);
    let results: GueriteResult[] = [];
    let searchFailed = false;
    try {
      if (intent.kind === "product") {
        const { data, error } = await asUser.rpc("availability_search", {
          p_query: intent.query, p_lat: lat, p_lng: lng, p_radius_km: lat != null ? 15 : null,
          p_only_available: false, p_include_unknown: true, p_per_shop: 1, p_limit: MAX_RESULTS * 3,
        });
        if (error) throw error;
        // « Disponible » d'abord, puis « à reconfirmer » ; jamais présentés comme certains.
        results = formatProductRows(data ?? []).slice(0, MAX_RESULTS);
      } else if (intent.kind === "landmark") {
        const { data, error } = await asUser.rpc("map_search", { p_query: intent.query, p_lat: lat, p_lng: lng, p_limit: MAX_RESULTS });
        if (error) throw error;
        results = formatLandmarkRows(data ?? []);
      }
    } catch (e) {
      searchFailed = true;
      console.error("guerite:search_failed", String(e));
    }

    const howto = intent.kind === "howto" && intent.topic ? PLATFORM_FAQ[intent.topic][lang] : undefined;
    const meta = { intent: intent.kind, count: results.length };

    // Réponses qui n'ont pas besoin d'IA : aide officielle, santé (refus sûr), recherche en échec.
    if (howto || intent.health || searchFailed) {
      const text = searchFailed
        ? (lang === "en" ? "Search is temporarily unavailable. Please try again in a moment." : "La recherche est momentanément indisponible. Réessayez dans un instant.")
        : classicAnswer(results, intent, lang, howto);
      return json({ text, results, source: "classic", ...meta });
    }

    // --- 4. Quota IA : au-delà, on continue en mode classique (pas de 429 bloquant) ---
    const { data: allowed, error: rpcError } = await admin.rpc("check_and_increment_ai_usage", {
      p_user_id: userId, p_daily_limit: DAILY_LIMIT,
    });
    const quotaOk = !rpcError && allowed === true;

    if (quotaOk) {
      const chain = loadProviderChain((k) => Deno.env.get(k));
      try {
        const context = buildContext(results, intent, lang, howto);
        const system = serverRules(lang) + context;
        const out = await generateWithFallback(chain, system, messages.slice(-8));
        const text = out.truncated ? out.text.replace(/[\s,;:*_-]+$/, "") + "…" : out.text;
        console.log(JSON.stringify({ evt: "guerite", provider: out.provider, ms: Date.now() - t0, ...meta, attempts: out.attempts }));
        return json({ text, results, source: "ai", provider: out.provider, ...meta });
      } catch (e) {
        console.error("guerite:ai_failed", JSON.stringify((e as { attempts?: unknown }).attempts ?? String(e)));
      }
    }

    // --- Repli : recherche classique, mêmes données réelles ---------------------
    const text = classicAnswer(results, intent, lang);
    return json({ text, results, source: "classic", degraded: true, quota: quotaOk ? undefined : "exhausted", ...meta });
  } catch (err) {
    console.error("guerite:fatal", String(err));
    return json({ error: "Erreur interne de La Guérite." }, 500);
  }
});
