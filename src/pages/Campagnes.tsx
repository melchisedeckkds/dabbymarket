// DabbyMarket 2.0 — « Mes campagnes » : liste et résultats mesurés des campagnes de visibilité du vendeur.
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Megaphone } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Pepite } from "@/components/pepite";
import { cn } from "@/lib/utils";
import { useCampaignResults, useCpT, useMyCampaigns, type Campaign } from "@/lib/campaigns";

const SURFACE_LABEL: Record<string, string> = { feed_rail: "Fil", explore: "Explorer", search: "Recherche", map: "Carte", home: "Accueil" };

function Stat({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-xl bg-accent px-3 py-2"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p><p className="text-lg font-bold">{value}</p></div>;
}

function Results({ id }: { id: string }) {
  const c = useCpT();
  const { data, isLoading, isError } = useCampaignResults(id);
  if (isLoading) return <div className="h-20 animate-pulse rounded-xl bg-accent" />;
  if (isError || !data) return <p className="text-xs text-muted-foreground">{c("cp_nodata")}</p>;
  const ctr = data.impressions > 0 ? `${Math.round((data.opens / data.impressions) * 100)} %` : "—";
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        <Stat label={c("cp_impressions")} value={data.impressions} />
        <Stat label={c("cp_reach")} value={data.reach} />
        <Stat label={c("cp_opens")} value={data.opens} />
        <Stat label={c("cp_ctr")} value={ctr} />
        <Stat label={c("cp_contacts")} value={data.contacts} />
        <Stat label={c("cp_routes")} value={data.routes} />
      </div>
      {Object.keys(data.by_surface).length > 0 && (
        <p className="text-[11px] text-muted-foreground">{c("cp_surfaces")} : {Object.entries(data.by_surface).map(([k, n]) => `${SURFACE_LABEL[k] ?? k} (${n})`).join(" · ")}</p>
      )}
      <p className="text-[10px] italic text-muted-foreground">{c("cp_note")}</p>
    </div>
  );
}

function CampaignCard({ k }: { k: Campaign }) {
  const c = useCpT();
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-start justify-between gap-2 text-left" aria-expanded={open}>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{k.target_name ?? "—"} <span className="text-[11px] font-normal text-muted-foreground">({k.target_type === "shop" ? c("cp_shop") : c("cp_product")})</span></p>
          <p className="text-[11px] text-muted-foreground">{k.label}</p>
          <p className="mt-0.5 flex items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><Pepite size={11} /> {k.total_pepites}</span>
            <span>{new Date(k.starts_at).toLocaleDateString()} → {new Date(k.ends_at).toLocaleDateString()}</span>
          </p>
        </div>
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold", k.is_active ? "bg-emerald-500/15 text-emerald-500" : "bg-accent text-muted-foreground")}>{k.is_active ? c("cp_active") : c("cp_ended")}</span>
      </button>
      {open && <Results id={k.id} />}
    </div>
  );
}

export default function CampagnesPage() {
  const c = useCpT();
  const { data = [], isLoading, isError } = useMyCampaigns();
  return (
    <AppShell>
      <div className="flex items-center gap-2 px-4 pt-3">
        <Link to="/compte" aria-label={c("cp_back")} className="grid h-9 w-9 place-items-center rounded-full bg-card"><ArrowLeft size={18} /></Link>
        <h1 className="flex items-center gap-2 text-lg font-bold"><Megaphone size={18} /> {c("cp_title")}</h1>
      </div>
      <div className="space-y-3 p-4">
        {isLoading ? <div className="h-28 animate-pulse rounded-2xl bg-card" /> : isError ? <p className="text-center text-xs text-muted-foreground">{c("cp_nodata")}</p> : data.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{c("cp_empty")}</p>
        ) : data.map((k) => <CampaignCard key={k.id} k={k} />)}
      </div>
    </AppShell>
  );
}
