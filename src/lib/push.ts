// Notifications push côté application (Web Push). Le fournisseur serveur est interchangeable :
// l'application n'enregistre qu'un « appareil » via la fonction SQL register_push_subscription.
import { supabase } from "@/lib/supabase";

const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? "";

export type PushSupport =
  | { ok: true }
  | { ok: false; reason: "unsupported" | "no-service-worker" | "not-configured" | "ios-not-installed" };

function isIosSafariBrowserTab(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua);
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true || window.matchMedia?.("(display-mode: standalone)").matches;
  return ios && !standalone;
}

export function getPushSupport(): PushSupport {
  if (typeof window === "undefined" || !("Notification" in window) || !("PushManager" in window)) {
    return isIosSafariBrowserTab() ? { ok: false, reason: "ios-not-installed" } : { ok: false, reason: "unsupported" };
  }
  if (!("serviceWorker" in navigator)) return { ok: false, reason: "no-service-worker" };
  if (!VAPID_PUBLIC_KEY) return { ok: false, reason: "not-configured" };
  if (isIosSafariBrowserTab()) return { ok: false, reason: "ios-not-installed" };
  return { ok: true };
}

export function getPermission(): NotificationPermission | "unsupported" {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

function urlBase64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function toBase64Url(buf: ArrayBuffer | null): string | null {
  if (!buf) return null;
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.ready.catch(() => null));
}

export async function getCurrentSubscription(): Promise<PushSubscription | null> {
  const reg = await registration();
  return reg ? await reg.pushManager.getSubscription() : null;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Appareil";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Navigateur";
  return `${br} · ${os}`;
}

export type EnableResult = "enabled" | "denied" | "dismissed" | "unsupported" | "error";

/** À appeler UNIQUEMENT après un geste explicite de l'utilisateur (consentement explicite). */
export async function enablePush(): Promise<EnableResult> {
  const support = getPushSupport();
  if (!support.ok) return "unsupported";
  try {
    const perm = await Notification.requestPermission();
    if (perm === "denied") return "denied";
    if (perm !== "granted") return "dismissed";
    const reg = await registration();
    if (!reg) return "unsupported";
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    }));
    await saveSubscription(sub);
    return "enabled";
  } catch {
    return "error";
  }
}

async function saveSubscription(sub: PushSubscription) {
  const { error } = await supabase.rpc("register_push_subscription", {
    p_provider: "webpush", p_endpoint: sub.endpoint,
    p_p256dh: toBase64Url(sub.getKey("p256dh")), p_auth: toBase64Url(sub.getKey("auth")),
    p_platform: "web", p_label: deviceLabel(),
  });
  if (error) throw error;
}

/** Réabonnement silencieux (sans demande) quand la permission est déjà accordée : maintient l'appareil à jour. */
export async function refreshPushRegistration(): Promise<void> {
  try {
    if (!getPushSupport().ok || Notification.permission !== "granted") return;
    const sub = await getCurrentSubscription();
    if (sub) await saveSubscription(sub);
  } catch { /* silencieux : sans conséquence */ }
}

export async function disablePush(): Promise<void> {
  const sub = await getCurrentSubscription();
  if (!sub) return;
  try { await supabase.rpc("revoke_push_subscription", { p_provider: "webpush", p_endpoint: sub.endpoint }); } catch { /* idem */ }
  await sub.unsubscribe().catch(() => undefined);
}

export type PushDevice = { id: string; provider: string; platform: string; device_label: string | null; created_at: string; last_seen_at: string; is_current: boolean };

export async function listMyDevices(): Promise<PushDevice[]> {
  const sub = await getCurrentSubscription().catch(() => null);
  const { data, error } = await supabase.rpc("my_push_devices", { p_current_endpoint: sub?.endpoint ?? null });
  if (error) throw error;
  return (data ?? []) as PushDevice[];
}

export async function revokeDevice(id: string): Promise<void> {
  const { error } = await supabase.rpc("revoke_push_device", { p_id: id });
  if (error) throw error;
}

/** Ouverture VÉRIFIÉE : appelée quand l'application s'ouvre via une notification (?nid=…). */
export async function trackNotificationOpen(nid: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(nid)) return;
  try { await supabase.rpc("mark_notification_clicked", { p_notification: nid }); } catch { /* sans conséquence */ }
}
