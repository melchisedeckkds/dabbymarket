// =============================================================================
// Cœur du répartiteur de notifications — pur (testable avec Vitest).
//   - buildPayload : contenu envoyé à l'appareil (borné, sans donnée privée)
//   - planBatches  : regroupement des rafales en une seule notification
//   - classifyHttpStatus : décide retry / appareil expiré / échec définitif
// Le fournisseur (Web Push, FCM…) est interchangeable : ce fichier ne l'appelle jamais.
// =============================================================================

export interface Delivery {
  delivery_id: string;
  notification_id: string;
  user_id: string;
  provider: "webpush" | "fcm";
  endpoint: string;
  p256dh: string | null;
  auth: string | null;
  kind: string;
  push_class: "transactional" | "activity" | "marketing";
  title: string;
  body: string | null;
  link: string | null;
  attempts: number;
}

export interface PushPayload {
  title: string;
  body: string;
  /** Chemin INTERNE à ouvrir (jamais d'URL externe). */
  url: string;
  /** Deux notifications de même tag se remplacent sur l'appareil au lieu de s'empiler. */
  tag: string;
  nid: string;
  kind: string;
  cls: Delivery["push_class"];
}

export interface Plan {
  /** Ligne portant l'envoi réel. */
  primary: Delivery;
  /** Toutes les lignes couvertes par cet envoi (primary incluse). */
  members: Delivery[];
  payload: PushPayload;
}

const GROUP_LABELS: Record<string, { one: string; many: (n: number) => string; body: string }> = {
  restock: { one: "Disponibilité confirmée", many: (n) => `${n} disponibilités confirmées`, body: "Des articles que vous suivez sont disponibles." },
  price_change: { one: "Prix modifié", many: (n) => `${n} changements de prix`, body: "Des prix ont changé sur vos articles suivis." },
  new_product: { one: "Nouveauté", many: (n) => `${n} nouveautés`, body: "De nouveaux articles dans les boutiques que vous suivez." },
  demand: { one: "Demande client", many: (n) => `${n} demandes clients`, body: "Des clients recherchent vos articles." },
  review_received: { one: "Nouvel avis", many: (n) => `${n} nouveaux avis`, body: "Vos articles ont reçu des avis." },
};

/** Une URL de notification doit être un chemin interne : on refuse tout schéma ou « // ». */
export function safeInternalPath(link: string | null | undefined): string {
  if (!link || typeof link !== "string") return "/";
  const l = link.trim();
  if (!l.startsWith("/") || l.startsWith("//") || /[\u0000-\u001f\\]/.test(l)) return "/";
  return l.slice(0, 300);
}

export function withNid(url: string, nid: string): string {
  const [path, hash] = url.split("#");
  return `${path}${path.includes("?") ? "&" : "?"}nid=${encodeURIComponent(nid)}${hash ? "#" + hash : ""}`;
}

export function clip(s: string | null | undefined, max: number): string {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

export function buildPayload(d: Delivery): PushPayload {
  return {
    title: clip(d.title, 80) || "DabbyMarket",
    body: clip(d.body, 140),
    url: withNid(safeInternalPath(d.link), d.notification_id),
    tag: `${d.kind}:${d.notification_id}`,
    nid: d.notification_id,
    kind: d.kind,
    cls: d.push_class,
  };
}

/**
 * Regroupe, par appareil et par type, les rafales d'au moins `threshold` notifications
 * « d'activité » en UNE seule. Les messages et les notifications transactionnelles ne
 * sont jamais regroupés. Les lignes regroupées sont toutes marquées envoyées avec la
 * notification récapitulative.
 */
export function planBatches(deliveries: Delivery[], threshold = 3): Plan[] {
  const plans: Plan[] = [];
  const groups = new Map<string, Delivery[]>();
  for (const d of deliveries) {
    const groupable = d.push_class === "activity" && GROUP_LABELS[d.kind];
    if (!groupable) { plans.push({ primary: d, members: [d], payload: buildPayload(d) }); continue; }
    const key = `${d.user_id}|${d.endpoint}|${d.kind}`;
    const arr = groups.get(key) ?? [];
    arr.push(d);
    groups.set(key, arr);
  }
  for (const arr of groups.values()) {
    if (arr.length < threshold) {
      for (const d of arr) plans.push({ primary: d, members: [d], payload: buildPayload(d) });
      continue;
    }
    const primary = arr[0];
    const l = GROUP_LABELS[primary.kind];
    plans.push({
      primary, members: arr,
      payload: {
        title: l.many(arr.length), body: l.body, url: withNid("/notifications", primary.notification_id),
        tag: `${primary.kind}:group`, nid: primary.notification_id, kind: primary.kind, cls: primary.push_class,
      },
    });
  }
  return plans;
}

export type Outcome = "sent" | "expired" | "retry" | "failed";

/** 404 / 410 : l'abonnement n'existe plus. 429 / 5xx / réseau : on réessaie. Autres 4xx : échec définitif. */
export function classifyHttpStatus(status: number | null | undefined): Outcome {
  if (status == null) return "retry";
  if (status >= 200 && status < 300) return "sent";
  if (status === 404 || status === 410) return "expired";
  if (status === 408 || status === 429 || status >= 500) return "retry";
  return "failed";
}

/** Durée de vie du message chez le service push : un rappel marketing périmé n'a aucun intérêt. */
export function ttlSeconds(cls: Delivery["push_class"]): number {
  return cls === "transactional" ? 86_400 : cls === "activity" ? 21_600 : 7_200;
}
export function urgency(cls: Delivery["push_class"]): "normal" | "low" {
  return cls === "marketing" ? "low" : "normal";
}

/** Comparaison en temps constant (secret de répartiteur). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
