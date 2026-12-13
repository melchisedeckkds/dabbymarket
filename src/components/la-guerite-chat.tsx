import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ShieldCheck, X, Send, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { useApp } from "@/lib/app-store";
import { useAuth } from "@/lib/auth";
import { useEscapeToClose } from "@/hooks/use-escape-to-close";
import { GuestPrompt } from "./guest-prompt";

type GResult = {
  type: "product" | "landmark";
  id: string;
  title: string;
  shopName?: string;
  priceXaf?: number | null;
  status?: string;
  neighborhood?: string | null;
  distanceKm?: number | null;
  link: string;
  stale: boolean;
};
type Msg = { role: "user" | "assistant"; content: string; results?: GResult[]; classic?: boolean };

/** Position approximative UNIQUEMENT si l'utilisateur a déjà accordé l'accès (aucune demande intrusive depuis le chat). */
async function getLocationIfGranted(): Promise<{ lat: number; lng: number } | null> {
  try {
    if (!("geolocation" in navigator) || !navigator.permissions?.query) return null;
    const perm = await navigator.permissions.query({ name: "geolocation" as PermissionName });
    if (perm.state !== "granted") return null;
    return await new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
        () => resolve(null),
        { timeout: 2500, maximumAge: 120_000 },
      );
    });
  } catch {
    return null;
  }
}

const STATUS_DOT: Record<string, string> = {
  available: "bg-emerald-500", limited: "bg-amber-500", to_reconfirm: "bg-amber-500", contested: "bg-red-500", unknown: "bg-muted-foreground",
};

const HIDE_ON = ["/auth"];

export function LaGueriteChat() {
  const location = useLocation();
  const { t, lang } = useApp();
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const h = () => setOpen(true);
    window.addEventListener("dm:open-guerite", h);
    return () => window.removeEventListener("dm:open-guerite", h);
  }, []);
  const [showGuestPrompt, setShowGuestPrompt] = useState(false);
  useEscapeToClose(open, () => setOpen(false));
  const [msgs, setMsgs] = useState<Msg[]>([{ role: "assistant", content: t("laGuerite_intro") }]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, loading]);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 60);
  }, [open]);

  if (HIDE_ON.some((p) => location.pathname.startsWith(p))) return null;

  async function send() {
    const text = input.trim();
    if (!text || loading) return;
    if (!session) {
      setShowGuestPrompt(true);
      return;
    }
    const next: Msg[] = [...msgs, { role: "user", content: text }];
    setMsgs(next);
    setInput("");
    setLoading(true);
    try {
      // Le contexte (produits, boutiques, Ventes Flash pertinents) est construit côté serveur : on n'envoie que la conversation.
      const location = await getLocationIfGranted();
      const call = supabase.functions.invoke("la-guerite-chat", {
        body: { lang, location, messages: next.slice(-10).map((m) => ({ role: m.role, content: m.content })) },
      });
      const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 35_000));
      const { data, error } = await Promise.race([call, timeout]);
      if (error) {
        let friendly = t("laGuerite_connectionError");
        try {
          const body = await error.context?.json?.();
          if (body?.error) friendly = body.error;
        } catch {
          /* garder le message par défaut */
        }
        setMsgs((m) => [...m, { role: "assistant", content: friendly }]);
        return;
      }
      setMsgs((m) => [...m, { role: "assistant", content: data?.text || "…", results: data?.results ?? [], classic: data?.source === "classic" && data?.degraded === true }]);
    } catch {
      setMsgs((m) => [
        ...m,
        { role: "assistant", content: t("laGuerite_connectionError") },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label={t("laGuerite_ariaOpen")}
        className={cn(
          "fixed bottom-24 right-4 z-40 grid h-14 w-14 place-items-center rounded-full gold-gradient shadow-xl shadow-primary/40 transition-transform active:scale-95",
          open && "scale-0 pointer-events-none",
          location.pathname === "/carte" && "hidden", // sur la carte, le bouton est dans la colonne de commandes
        )}
      >
        <ShieldCheck size={22} strokeWidth={2.2} />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[1000] flex items-end justify-center bg-background/80 backdrop-blur-sm sm:items-center"
          onClick={() => setOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="mx-auto flex h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-primary/30 bg-card shadow-2xl sm:h-[min(600px,85vh)] sm:rounded-3xl"
          >
            <div className="flex items-center gap-3 border-b border-border bg-gradient-to-r from-primary/15 via-card to-card px-4 py-3">
              <div className="grid h-10 w-10 place-items-center rounded-full gold-gradient text-lg">
                <ShieldCheck size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">La Guérite</p>
                <p className="text-[11px] text-muted-foreground">{t("laGuerite_subtitle")}</p>
              </div>
              <button onClick={() => setOpen(false)} aria-label={t("laGuerite_ariaClose")} className="grid h-9 w-9 place-items-center rounded-full bg-accent">
                <X size={16} />
              </button>
            </div>

            <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
              {msgs.map((m, i) => (
                <Bubble key={i} m={m} />
              ))}
              {loading && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 size={14} className="animate-spin" /> {t("laGuerite_thinking")}
                </div>
              )}
            </div>

            <div className="border-t border-border bg-background/60 p-3">
              <div className="flex items-end gap-2 rounded-2xl border border-border bg-card p-2">
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  rows={1}
                  placeholder={t("laGuerite_placeholder")}
                  className="flex-1 resize-none bg-transparent px-2 py-1 text-sm outline-none placeholder:text-muted-foreground"
                  style={{ maxHeight: 96 }}
                />
                <button
                  onClick={send}
                  disabled={!input.trim() || loading}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full gold-gradient disabled:opacity-40"
                >
                  <Send size={16} />
                </button>
              </div>
              <p className="mt-1 text-center text-[10px] text-muted-foreground">
                {t("laGuerite_tip")}
              </p>
            </div>
          </div>
        </div>
      )}
      <GuestPrompt open={showGuestPrompt} onClose={() => setShowGuestPrompt(false)} />
    </>
  );
}

function Bubble({ m }: { m: Msg }) {
  const isUser = m.role === "user";
  return (
    <div className={cn("flex", isUser ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm leading-relaxed",
          isUser ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm border border-border bg-background",
        )}
      >
        {renderMarkdownLite(m.content)}
        {!isUser && m.results && m.results.length > 0 && (
          <ul className="mt-2 space-y-1.5 whitespace-normal">
            {m.results.slice(0, 5).map((r) => (
              <li key={`${r.type}-${r.id}`}>
                <Link to={r.link} className="flex items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-2 text-xs transition-colors hover:bg-accent">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT[r.status ?? "unknown"] ?? "bg-muted-foreground", r.stale && r.type === "product" && "opacity-50")} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{r.title}</span>
                    <span className="block truncate text-muted-foreground">
                      {[r.shopName, r.neighborhood, r.priceXaf != null ? `${r.priceXaf.toLocaleString("fr-FR")} FCFA` : null, r.distanceKm != null ? (r.distanceKm < 1 ? `${Math.round(r.distanceKm * 1000)} m` : `${r.distanceKm.toFixed(1)} km`) : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {!isUser && m.classic && (
          <p className="mt-1.5 text-[10px] italic text-muted-foreground">Mode recherche simple (l'assistant IA est indisponible ou son quota du jour est atteint).</p>
        )}
      </div>
    </div>
  );
}

function renderMarkdownLite(text: string) {
  // Gras **...** et liens INTERNES [texte](/chemin) uniquement : tout lien externe est affiché en texte brut.
  const parts = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(\/[^)\s]*\))/g);
  return parts.map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**")) return <strong key={i}>{p.slice(2, -2)}</strong>;
    const m = p.match(/^\[([^\]]+)\]\((\/[^)\s]*)\)$/);
    if (m && !m[2].startsWith("//")) {
      return (
        <Link key={i} to={m[2]} className="font-semibold text-primary underline underline-offset-2">
          {m[1]}
        </Link>
      );
    }
    return <span key={i}>{p}</span>;
  });
}
