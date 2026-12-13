// Adaptateur FCM HTTP v1 (Android natif via Capacitor). ⚠ NON TESTÉ contre un vrai projet Firebase :
// il est livré pour que l'architecture soit complète, mais ne s'active que si le secret
// FCM_SERVICE_ACCOUNT_JSON est défini. À valider sur appareil réel (voir le guide).
import type { PushPayload } from "./push-core.ts";

function b64url(buf: ArrayBuffer | Uint8Array | string): string {
  const bytes = typeof buf === "string" ? new TextEncoder().encode(buf) : new Uint8Array(buf as ArrayBuffer);
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

let cached: { token: string; exp: number } | null = null;

async function accessToken(sa: { client_email: string; private_key: string }): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claim}`));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claim}.${b64url(sig)}` }),
  });
  if (!res.ok) throw new Error(`FCM auth HTTP ${res.status}`);
  const j = await res.json();
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return cached.token;
}

/** Retourne le statut HTTP de FCM. UNREGISTERED / NOT_FOUND => 404 (appareil à retirer). */
export async function sendFcm(token: string, p: PushPayload, serviceAccountJson: string): Promise<number> {
  const sa = JSON.parse(serviceAccountJson);
  const at = await accessToken(sa);
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: p.title, body: p.body },
        data: { url: p.url, nid: p.nid, kind: p.kind },
        android: { collapse_key: p.tag, priority: p.cls === "transactional" ? "HIGH" : "NORMAL", notification: { tag: p.tag } },
      },
    }),
  });
  if (res.status === 400 || res.status === 404) {
    const err = await res.json().catch(() => ({}));
    if (JSON.stringify(err).includes("UNREGISTERED") || res.status === 404) return 404;
  }
  return res.status;
}
