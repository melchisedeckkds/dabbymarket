import { describe, it, expect, vi } from "vitest";
import {
  loadProviderChain, generateWithFallback, callGemini, callOpenAICompatible, isRetryableStatus, type ProviderConfig,
} from "../supabase/functions/_shared/ai-provider.ts";

const env = (o: Record<string, string>) => (k: string) => o[k];
const res = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const gem = (text: string, finishReason = "STOP") => ({ candidates: [{ content: { parts: [{ text }] }, finishReason }] });
const oai = (text: string, finish = "stop") => ({ choices: [{ message: { content: text }, finish_reason: finish }] });

const cfg = (over: Partial<ProviderConfig> = {}): ProviderConfig => ({
  label: "gemini:m", kind: "gemini", model: "m", apiKey: "k", timeoutMs: 1000, maxOutputTokens: 100, temperature: 0.4, ...over,
});

describe("loadProviderChain", () => {
  it("rétro-compatible : lit GEMINI_MODEL / GEMINI_FALLBACK_MODELS", () => {
    const c = loadProviderChain(env({ GEMINI_API_KEY: "k", GEMINI_MODEL: "a", GEMINI_FALLBACK_MODELS: "b,c" }));
    expect(c.map((x) => x.label)).toEqual(["gemini:a", "gemini:b", "gemini:c"]);
  });
  it("AI_PROVIDERS mélange Gemini et un modèle ouvert (Qwen) compatible OpenAI", () => {
    const c = loadProviderChain(env({
      AI_PROVIDERS: "gemini:gemini-2.5-flash,openai:qwen3-30b", GEMINI_API_KEY: "g", AI_OPENAI_API_KEY: "o", AI_OPENAI_BASE_URL: "https://api.example.com/v1",
    }));
    expect(c.map((x) => x.kind)).toEqual(["gemini", "openai"]);
    expect(c[1].baseUrl).toBe("https://api.example.com/v1");
  });
  it("ignore un fournisseur sans clé (non configuré)", () => {
    const c = loadProviderChain(env({ AI_PROVIDERS: "gemini:a,openai:b", AI_OPENAI_API_KEY: "o", AI_OPENAI_BASE_URL: "https://x/v1" }));
    expect(c.map((x) => x.kind)).toEqual(["openai"]);
  });
  it("accepte un modèle auto-hébergé local sans clé (Ollama)", () => {
    const c = loadProviderChain(env({ AI_PROVIDERS: "openai:gemma3:12b", AI_OPENAI_BASE_URL: "http://localhost:11434/v1" }));
    expect(c).toHaveLength(1);
    expect(c[0].model).toBe("gemma3:12b");
  });
  it("aucun fournisseur configuré -> chaîne vide", () => {
    expect(loadProviderChain(env({}))).toEqual([]);
  });
  it("borne les délais et tokens", () => {
    const c = loadProviderChain(env({ GEMINI_API_KEY: "k", AI_TIMEOUT_MS: "999999", AI_MAX_OUTPUT_TOKENS: "5" }));
    expect(c[0].timeoutMs).toBe(60000);
    expect(c[0].maxOutputTokens).toBe(100);
  });
});

describe("adaptateurs", () => {
  it("Gemini : la clé passe par l'en-tête, jamais par l'URL", async () => {
    const f = vi.fn(async () => res(200, gem("Bonjour")));
    const r = await callGemini(cfg(), "sys", [{ role: "user", content: "hi" }], f as unknown as typeof fetch);
    expect(r.text).toBe("Bonjour");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain("key=");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("k");
  });
  it("Gemini : détecte la troncature MAX_TOKENS", async () => {
    const f = async () => res(200, gem("coupé", "MAX_TOKENS"));
    expect((await callGemini(cfg(), "s", [{ role: "user", content: "x" }], f as unknown as typeof fetch)).truncated).toBe(true);
  });
  it("OpenAI-compatible : retire les blocs <think> des modèles raisonneurs", async () => {
    const f = async () => res(200, oai("<think>réflexion interne</think>Voici la réponse"));
    const r = await callOpenAICompatible(cfg({ kind: "openai", baseUrl: "https://x/v1/" }), "s", [{ role: "user", content: "x" }], f as unknown as typeof fetch);
    expect(r.text).toBe("Voici la réponse");
  });
  it("OpenAI-compatible : URL normalisée /chat/completions", async () => {
    const f = vi.fn(async () => res(200, oai("ok")));
    await callOpenAICompatible(cfg({ kind: "openai", baseUrl: "https://x/v1/" }), "s", [{ role: "user", content: "x" }], f as unknown as typeof fetch);
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe("https://x/v1/chat/completions");
  });
  it("réponse vide = erreur (déclenche le secours)", async () => {
    const f = async () => res(200, gem("   "));
    await expect(callGemini(cfg(), "s", [{ role: "user", content: "x" }], f as unknown as typeof fetch)).rejects.toThrow();
  });
  it("statuts retentables", () => {
    expect([429, 500, 503, 404, 408].every(isRetryableStatus)).toBe(true);
    expect([400, 401, 403].some(isRetryableStatus)).toBe(false);
  });
});

describe("generateWithFallback — continuité de service", () => {
  const chain = [cfg({ label: "gemini:a", model: "a" }), cfg({ label: "openai:q", kind: "openai", model: "q", baseUrl: "https://x/v1" })];

  it("bascule sur le modèle de secours quand le principal est saturé (429)", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(res(429))
      .mockResolvedValueOnce(res(200, oai("réponse de secours")));
    const r = await generateWithFallback(chain, "s", [{ role: "user", content: "x" }], f as unknown as typeof fetch);
    expect(r.text).toBe("réponse de secours");
    expect(r.provider).toBe("openai:q");
    expect(r.attempts.map((a) => a.ok)).toEqual([false, true]);
  });
  it("bascule aussi sur une erreur réseau", async () => {
    const f = vi.fn().mockRejectedValueOnce(new Error("ECONNRESET")).mockResolvedValueOnce(res(200, oai("ok")));
    const r = await generateWithFallback(chain, "s", [{ role: "user", content: "x" }], f as unknown as typeof fetch);
    expect(r.provider).toBe("openai:q");
  });
  it("délai dépassé -> secours", async () => {
    const slow = (_u: string, init: RequestInit) => new Promise<Response>((_, rej) => init.signal!.addEventListener("abort", () => rej(Object.assign(new Error("abort"), { name: "AbortError" }))));
    const f = vi.fn().mockImplementationOnce(slow).mockResolvedValueOnce(res(200, oai("tardif")));
    const r = await generateWithFallback([{ ...chain[0], timeoutMs: 20 }, chain[1]], "s", [{ role: "user", content: "x" }], f as unknown as typeof fetch);
    expect(r.text).toBe("tardif");
  });
  it("tous échouent -> exception avec le détail des tentatives (l'appelant bascule en recherche classique)", async () => {
    const f = async () => res(503);
    await expect(generateWithFallback(chain, "s", [{ role: "user", content: "x" }], f as unknown as typeof fetch)).rejects.toMatchObject({ attempts: [{ ok: false }, { ok: false }] });
  });
  it("aucun fournisseur -> exception explicite", async () => {
    await expect(generateWithFallback([], "s", [])).rejects.toThrow(/Aucun fournisseur/);
  });
});
