// =============================================================================
// Couche d'abstraction « fournisseur d'IA » — La Guérite
//
// Objectif : le modèle est REMPLAÇABLE par configuration (secrets Supabase),
// sans toucher à la logique métier (recherche, quotas, règles de sécurité).
//
// Deux adaptateurs couvrent tout l'écosystème visé :
//   - "gemini"  : API Google Generative Language (Gemini, et Gemma hébergé chez Google).
//   - "openai"  : toute API compatible « /chat/completions » : Qwen (DashScope /
//                 OpenRouter / Together…), Gemma ou Qwen auto-hébergés (Ollama, vLLM,
//                 llama.cpp), Mistral, etc.
//
// Ce fichier est volontairement « pur » (aucun import Deno/esm) afin d'être testé
// avec Vitest depuis le projet principal.
// =============================================================================

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type ProviderKind = "gemini" | "openai";

export interface ProviderConfig {
  /** Nom lisible pour les journaux (ex. "gemini:gemini-2.5-flash"). */
  label: string;
  kind: ProviderKind;
  model: string;
  apiKey: string;
  /** Obligatoire pour "openai" (ex. https://openrouter.ai/api/v1) ; facultatif pour "gemini". */
  baseUrl?: string;
  timeoutMs: number;
  maxOutputTokens: number;
  temperature: number;
}

export interface ProviderResult {
  text: string;
  provider: string;
  truncated: boolean;
}

export class ProviderError extends Error {
  constructor(message: string, public status: number | null, public retryable: boolean) {
    super(message);
  }
}

type EnvGetter = (name: string) => string | undefined;

/**
 * Lit la chaîne de fournisseurs depuis l'environnement.
 *
 *   AI_PROVIDERS = "gemini:gemini-2.5-flash,openai:qwen/qwen3-30b-a3b-instruct"
 *
 * Chaque entrée est « <type>:<modèle> ». Le premier est le modèle principal, les
 * suivants sont les modèles de secours, essayés dans l'ordre.
 * Clés : GEMINI_API_KEY pour "gemini" ; AI_OPENAI_API_KEY + AI_OPENAI_BASE_URL pour "openai".
 * Rétro-compatibilité : sans AI_PROVIDERS, GEMINI_MODEL / GEMINI_FALLBACK_MODELS
 * sont lus comme avant (les anciens secrets continuent de fonctionner).
 */
export function loadProviderChain(env: EnvGetter): ProviderConfig[] {
  const timeoutMs = clampInt(env("AI_TIMEOUT_MS"), 2_000, 60_000, 20_000);
  const maxOutputTokens = clampInt(env("AI_MAX_OUTPUT_TOKENS"), 100, 2_000, 700);
  const temperature = Number(env("AI_TEMPERATURE") ?? "0.4");

  let entries: string[];
  const declared = (env("AI_PROVIDERS") ?? "").trim();
  if (declared) {
    entries = declared.split(",").map((s) => s.trim()).filter(Boolean);
  } else {
    const primary = env("GEMINI_MODEL") ?? "gemini-2.5-flash";
    const fallbacks = (env("GEMINI_FALLBACK_MODELS") ?? "gemini-2.5-flash-lite")
      .split(",").map((s) => s.trim()).filter(Boolean);
    entries = [primary, ...fallbacks].map((m) => `gemini:${m}`);
  }

  const chain: ProviderConfig[] = [];
  for (const entry of entries) {
    const idx = entry.indexOf(":");
    const kind = (idx > 0 ? entry.slice(0, idx) : "gemini") as ProviderKind;
    const model = idx > 0 ? entry.slice(idx + 1) : entry;
    if (kind !== "gemini" && kind !== "openai") continue;
    const apiKey = kind === "gemini" ? env("GEMINI_API_KEY") : env("AI_OPENAI_API_KEY");
    const baseUrl = kind === "openai" ? env("AI_OPENAI_BASE_URL") : env("GEMINI_BASE_URL");
    if (!apiKey && !(kind === "openai" && baseUrl && isLocalUrl(baseUrl))) continue; // fournisseur non configuré : ignoré
    if (kind === "openai" && !baseUrl) continue;
    chain.push({
      label: `${kind}:${model}`, kind, model, apiKey: apiKey ?? "", baseUrl,
      timeoutMs, maxOutputTokens, temperature: Number.isFinite(temperature) ? temperature : 0.4,
    });
  }
  return chain;
}

function isLocalUrl(u: string) {
  try { const h = new URL(u).hostname; return h === "localhost" || h === "127.0.0.1" || h.endsWith(".internal"); } catch { return false; }
}

function clampInt(v: string | undefined, min: number, max: number, dflt: number) {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
}

/** Statuts HTTP pour lesquels un autre modèle a une chance de réussir. */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 404 || status >= 500;
}

// ------------------------------- Adaptateurs ---------------------------------

type Fetcher = typeof fetch;

async function withTimeout(f: Fetcher, url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await f(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw new ProviderError("Délai dépassé", 408, true);
    throw new ProviderError(String((e as Error)?.message ?? e), null, true);
  } finally {
    clearTimeout(timer);
  }
}

export async function callGemini(cfg: ProviderConfig, system: string, messages: ChatMessage[], f: Fetcher = fetch): Promise<ProviderResult> {
  const base = cfg.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";
  // La clé passe par l'en-tête (et non l'URL) pour ne jamais apparaître dans des journaux.
  const res = await withTimeout(f, `${base}/models/${encodeURIComponent(cfg.model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      generationConfig: { temperature: cfg.temperature, maxOutputTokens: cfg.maxOutputTokens },
    }),
  }, cfg.timeoutMs);
  if (!res.ok) throw new ProviderError(`HTTP ${res.status}`, res.status, isRetryableStatus(res.status));
  const data = await res.json();
  const cand = data?.candidates?.[0];
  const text = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("").trim();
  if (!text) throw new ProviderError("Réponse vide", 200, true);
  return { text, provider: cfg.label, truncated: cand?.finishReason === "MAX_TOKENS" };
}

export async function callOpenAICompatible(cfg: ProviderConfig, system: string, messages: ChatMessage[], f: Fetcher = fetch): Promise<ProviderResult> {
  const url = `${(cfg.baseUrl ?? "").replace(/\/+$/, "")}/chat/completions`;
  const res = await withTimeout(f, url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) },
    body: JSON.stringify({
      model: cfg.model,
      messages: [{ role: "system", content: system }, ...messages],
      temperature: cfg.temperature,
      max_tokens: cfg.maxOutputTokens,
    }),
  }, cfg.timeoutMs);
  if (!res.ok) throw new ProviderError(`HTTP ${res.status}`, res.status, isRetryableStatus(res.status));
  const data = await res.json();
  const choice = data?.choices?.[0];
  // Certains modèles « raisonneurs » (Qwen3…) préfixent leur réponse par <think>…</think> : on le retire.
  const text = String(choice?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!text) throw new ProviderError("Réponse vide", 200, true);
  return { text, provider: cfg.label, truncated: choice?.finish_reason === "length" };
}

export interface ChainAttempt { provider: string; ok: boolean; status: number | null; ms: number }

/**
 * Essaie les fournisseurs dans l'ordre. Une erreur « non retentable » (ex. 400, 401, 403)
 * est une erreur de configuration : on passe quand même au suivant pour la continuité
 * de service, mais elle est consignée dans `attempts` pour le diagnostic.
 * Lève ProviderError si tous échouent — l'appelant bascule alors sur la recherche classique.
 */
export async function generateWithFallback(
  chain: ProviderConfig[], system: string, messages: ChatMessage[], f: Fetcher = fetch,
): Promise<ProviderResult & { attempts: ChainAttempt[] }> {
  const attempts: ChainAttempt[] = [];
  if (!chain.length) throw new ProviderError("Aucun fournisseur d'IA configuré", null, false);
  for (const cfg of chain) {
    const t0 = Date.now();
    try {
      const r = cfg.kind === "gemini" ? await callGemini(cfg, system, messages, f) : await callOpenAICompatible(cfg, system, messages, f);
      attempts.push({ provider: cfg.label, ok: true, status: 200, ms: Date.now() - t0 });
      return { ...r, attempts };
    } catch (e) {
      const pe = e instanceof ProviderError ? e : new ProviderError(String(e), null, true);
      attempts.push({ provider: cfg.label, ok: false, status: pe.status, ms: Date.now() - t0 });
    }
  }
  throw Object.assign(new ProviderError("Tous les fournisseurs d'IA ont échoué", null, true), { attempts });
}
