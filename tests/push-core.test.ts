import { describe, it, expect } from "vitest";
import { buildPayload, planBatches, classifyHttpStatus, safeInternalPath, withNid, ttlSeconds, safeEqual, type Delivery } from "../supabase/functions/_shared/push-core.ts";

const d = (over: Partial<Delivery> = {}): Delivery => ({
  delivery_id: "d" + Math.random(), notification_id: "00000000-0000-0000-0000-00000000000" + Math.floor(Math.random() * 9),
  user_id: "u1", provider: "webpush", endpoint: "https://push/ep1", p256dh: "k", auth: "a", kind: "restock", push_class: "activity",
  title: "Disponible : Ciment", body: "Boutique X", link: "/boutique/x", attempts: 1, ...over,
});

describe("buildPayload", () => {
  it("ajoute le suivi d'ouverture nid", () => {
    const p = buildPayload(d({ notification_id: "abc", link: "/produit/1?x=2" }));
    expect(p.url).toBe("/produit/1?x=2&nid=abc");
  });
  it("refuse les liens externes ou dangereux", () => {
    for (const bad of ["https://evil.com", "//evil.com", "javascript:alert(1)", "/\\evil", null, ""]) expect(safeInternalPath(bad as string)).toBe("/");
  });
  it("borne la longueur du titre et du texte", () => {
    const p = buildPayload(d({ title: "t".repeat(300), body: "b".repeat(500) }));
    expect(p.title.length).toBeLessThanOrEqual(80);
    expect(p.body.length).toBeLessThanOrEqual(140);
  });
  it("withNid conserve l'ancre", () => { expect(withNid("/a#x", "1")).toBe("/a?nid=1#x"); });
});

describe("planBatches — regroupement des rafales", () => {
  it("5 « disponibilités » sur le même appareil -> 1 seule notification", () => {
    const plans = planBatches(Array.from({ length: 5 }, () => d()));
    expect(plans).toHaveLength(1);
    expect(plans[0].members).toHaveLength(5);
    expect(plans[0].payload.title).toBe("5 disponibilités confirmées");
    expect(plans[0].payload.url.startsWith("/notifications")).toBe(true);
  });
  it("sous le seuil -> notifications séparées", () => {
    expect(planBatches([d(), d()])).toHaveLength(2);
  });
  it("les messages ne sont JAMAIS regroupés", () => {
    expect(planBatches(Array.from({ length: 5 }, () => d({ kind: "message", push_class: "transactional" })))).toHaveLength(5);
  });
  it("appareils différents -> jamais mélangés", () => {
    const a = Array.from({ length: 3 }, () => d({ endpoint: "https://push/A" }));
    const b = Array.from({ length: 3 }, () => d({ endpoint: "https://push/B" }));
    const plans = planBatches([...a, ...b]);
    expect(plans).toHaveLength(2);
  });
});

describe("classifyHttpStatus", () => {
  it.each([[201, "sent"], [404, "expired"], [410, "expired"], [429, "retry"], [503, "retry"], [null, "retry"], [400, "failed"], [401, "failed"], [403, "failed"]])("%s -> %s", (s, o) => {
    expect(classifyHttpStatus(s as number | null)).toBe(o);
  });
  it("TTL : le marketing expire vite, le transactionnel dure", () => {
    expect(ttlSeconds("marketing")).toBeLessThan(ttlSeconds("transactional"));
  });
  it("safeEqual", () => { expect(safeEqual("abc", "abc")).toBe(true); expect(safeEqual("abc", "abd")).toBe(false); expect(safeEqual("a", "ab")).toBe(false); });
});
