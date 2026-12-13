import { useCallback, useEffect, useState } from "react";
import { BellRing, BellOff, Smartphone, Trash2, Loader2, Moon } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/lib/app-store";
import { useNotifPrefs, useSaveNotifPrefs, DEFAULT_PREFS, type NotifPrefs } from "@/lib/availability-queries";
import {
  disablePush, enablePush, getCurrentSubscription, getPermission, getPushSupport, listMyDevices, revokeDevice, type PushDevice,
} from "@/lib/push";

const T = {
  fr: {
    title: "Notifications sur ce téléphone",
    why: "Recevez un signal même application fermée : nouveau message, article suivi de nouveau disponible, offre qui expire. Pas de fausses urgences, et vous gardez le contrôle ci-dessous.",
    enable: "Activer les notifications", disable: "Désactiver sur cet appareil", on: "Activées sur cet appareil",
    denied: "Notifications bloquées dans votre navigateur. Autorisez-les dans les réglages du site pour les activer.",
    unsupported: "Ce navigateur ne gère pas les notifications push.",
    ios: "Sur iPhone, ajoutez d'abord DabbyMarket à l'écran d'accueil (Partager → Sur l'écran d'accueil), puis revenez ici.",
    notConfigured: "Les notifications push ne sont pas encore configurées sur ce serveur.",
    devices: "Mes appareils", current: "cet appareil", revoke: "Retirer",
    messages: "Nouveaux messages", digest: "Résumé quotidien des boutiques suivies", marketing: "Rappels quand je reviens après une absence",
    marketingNote: "Facultatif — uniquement s'il y a de vraies nouveautés, 1 par jour au maximum.",
    quiet: "Heures de tranquillité", quietNote: "Aucune notification non essentielle pendant cette plage (les messages restent immédiats).",
    from: "de", to: "à", off: "Désactivées", saved: "Enregistré", err: "Une erreur est survenue",
  },
  en: {
    title: "Notifications on this phone",
    why: "Get a signal even when the app is closed: new message, a followed item back in stock, an offer about to expire. No fake urgency, and you stay in control below.",
    enable: "Enable notifications", disable: "Disable on this device", on: "Enabled on this device",
    denied: "Notifications are blocked in your browser. Allow them in the site settings to enable them.",
    unsupported: "This browser does not support push notifications.",
    ios: "On iPhone, first add DabbyMarket to your home screen (Share → Add to Home Screen), then come back here.",
    notConfigured: "Push notifications are not configured on this server yet.",
    devices: "My devices", current: "this device", revoke: "Remove",
    messages: "New messages", digest: "Daily digest of followed shops", marketing: "Reminders when I come back after an absence",
    marketingNote: "Optional — only when there is real news, at most one per day.",
    quiet: "Quiet hours", quietNote: "No non-essential notification during this window (messages stay immediate).",
    from: "from", to: "to", off: "Off", saved: "Saved", err: "Something went wrong",
  },
} as const;

export function PushSettings() {
  const { lang } = useApp();
  const t = T[lang === "en" ? "en" : "fr"];
  const { data: prefs = DEFAULT_PREFS } = useNotifPrefs();
  const save = useSaveNotifPrefs();
  const support = getPushSupport();
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [devices, setDevices] = useState<PushDevice[]>([]);
  const [perm, setPerm] = useState(getPermission());

  const refresh = useCallback(async () => {
    setPerm(getPermission());
    setSubscribed(!!(await getCurrentSubscription().catch(() => null)) && getPermission() === "granted");
    setDevices(await listMyDevices().catch(() => []));
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function setPref(patch: Partial<NotifPrefs>) {
    try { await save.mutateAsync({ ...prefs, ...patch }); toast.success(t.saved); } catch { toast.error(t.err); }
  }

  async function toggle() {
    setBusy(true);
    try {
      if (subscribed) { await disablePush(); }
      else {
        const r = await enablePush();
        if (r === "denied") toast.error(t.denied);
        else if (r === "error" || r === "unsupported") toast.error(t.err);
        else if (r === "enabled") await setPref({ push_enabled: true, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || prefs.timezone });
      }
      await refresh();
    } finally { setBusy(false); }
  }

  const hours = Array.from({ length: 24 }, (_, h) => h);
  const quietOn = prefs.quiet_start != null && prefs.quiet_end != null;

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">{subscribed ? <BellRing size={18} /> : <BellOff size={18} />}</div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold">{t.title}</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t.why}</p>
        </div>
      </div>

      {!support.ok ? (
        <p className="rounded-xl bg-accent p-3 text-xs text-muted-foreground">
          {support.reason === "ios-not-installed" ? t.ios : support.reason === "not-configured" ? t.notConfigured : t.unsupported}
        </p>
      ) : perm === "denied" ? (
        <p className="rounded-xl bg-accent p-3 text-xs text-muted-foreground">{t.denied}</p>
      ) : (
        <button onClick={toggle} disabled={busy} className={subscribed ? "flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-semibold" : "flex w-full items-center justify-center gap-2 rounded-xl gold-gradient px-3 py-2.5 text-sm font-bold"}>
          {busy && <Loader2 size={14} className="animate-spin" />}
          {subscribed ? t.disable : t.enable}
        </button>
      )}
      {subscribed && <p className="text-center text-[11px] font-semibold text-emerald-500">{t.on}</p>}

      <div className="space-y-1.5">
        <Toggle label={t.messages} checked={prefs.message_notifs} onChange={(v) => setPref({ message_notifs: v })} />
        <Toggle label={t.digest} checked={prefs.digest_enabled} onChange={(v) => setPref({ digest_enabled: v })} />
        <Toggle label={t.marketing} note={t.marketingNote} checked={prefs.marketing_enabled} onChange={(v) => setPref({ marketing_enabled: v })} />
      </div>

      <div className="rounded-xl border border-border bg-background p-3">
        <div className="flex items-center gap-2 text-sm font-semibold"><Moon size={14} /> {t.quiet}</div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{t.quietNote}</p>
        <div className="mt-2 flex items-center gap-2 text-sm">
          <select aria-label={t.from} value={quietOn ? prefs.quiet_start! : -1} onChange={(e) => { const v = Number(e.target.value); setPref(v < 0 ? { quiet_start: null, quiet_end: null } : { quiet_start: v, quiet_end: prefs.quiet_end ?? 7 }); }} className="rounded-lg border border-border bg-card px-2 py-1">
            <option value={-1}>{t.off}</option>
            {hours.map((h) => <option key={h} value={h}>{String(h).padStart(2, "0")}h</option>)}
          </select>
          {quietOn && (<>
            <span className="text-muted-foreground">{t.to}</span>
            <select aria-label={t.to} value={prefs.quiet_end ?? 7} onChange={(e) => setPref({ quiet_end: Number(e.target.value) })} className="rounded-lg border border-border bg-card px-2 py-1">
              {hours.map((h) => <option key={h} value={h}>{String(h).padStart(2, "0")}h</option>)}
            </select>
          </>)}
        </div>
      </div>

      {devices.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{t.devices}</h3>
          {devices.map((d) => (
            <div key={d.id} className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm">
              <Smartphone size={15} className="shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{d.device_label ?? d.platform}{d.is_current && <span className="ml-1.5 rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold text-primary">{t.current}</span>}</span>
              <button aria-label={t.revoke} onClick={async () => { try { await revokeDevice(d.id); if (d.is_current) await disablePush(); await refresh(); } catch { toast.error(t.err); } }} className="grid h-8 w-8 place-items-center rounded-full hover:bg-accent"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Toggle({ label, note, checked, onChange }: { label: string; note?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3 py-2.5 text-sm">
      <span className="min-w-0"><span className="block">{label}</span>{note && <span className="block text-[11px] text-muted-foreground">{note}</span>}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-[color:var(--primary)]" />
    </label>
  );
}
