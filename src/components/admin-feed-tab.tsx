// DabbyMarket 2.0 — administration : rails de découverte et campagnes de visibilité.
import { useState } from "react";
import { toast } from "sonner";
import { useAdminCampaigns, useRailConfigs, useSuspendCampaign, useUpdateRail, useCpT, type CpKey, type RailConfig } from "@/lib/campaigns";
import { Pepite } from "./pepite";
import { cn } from "@/lib/utils";

function RailRow({ rail }: { rail: RailConfig }) {
  const c = useCpT();
  const update = useUpdateRail();
  const [r, setR] = useState(rail);
  const dirty = r.enabled !== rail.enabled || r.position !== rail.position || r.min_items !== rail.min_items || r.max_items !== rail.max_items;
  const valid = r.position >= 1 && r.position <= 50 && r.min_items >= 1 && r.max_items >= r.min_items && r.max_items <= 20;
  const num = "w-16 rounded-lg border border-border bg-background px-2 py-1.5 text-sm";
  async function save() {
    try { await update.mutateAsync({ key: r.key, enabled: r.enabled, position: r.position, min: r.min_items, max: r.max_items }); toast.success(c("sf_saved")); }
    catch (e: any) { toast.error(e.message); }
  }
  return (
    <div className="space-y-2 rounded-xl border border-border bg-card p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">{c(`sf_rail_${r.key}` as CpKey)} {r.sponsored && <span className="ml-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">{c("sf_sponsoredRail")}</span>}</p>
        <label className="flex items-center gap-1.5 text-xs font-semibold"><input type="checkbox" checked={r.enabled} onChange={(e) => setR({ ...r, enabled: e.target.checked })} /> {c("sf_enabled")}</label>
      </div>
      <div className="flex flex-wrap items-end gap-3 text-[11px] font-semibold text-muted-foreground">
        <label>{c("sf_position")}<input type="number" min={1} max={50} className={cn(num, "mt-0.5 block")} value={r.position} onChange={(e) => setR({ ...r, position: Number(e.target.value) })} /></label>
        <label>{c("sf_min")}<input type="number" min={1} max={20} className={cn(num, "mt-0.5 block")} value={r.min_items} onChange={(e) => setR({ ...r, min_items: Number(e.target.value) })} /></label>
        <label>{c("sf_max")}<input type="number" min={1} max={20} className={cn(num, "mt-0.5 block")} value={r.max_items} onChange={(e) => setR({ ...r, max_items: Number(e.target.value) })} /></label>
        <button onClick={save} disabled={!dirty || !valid || update.isPending} className="ml-auto rounded-xl gold-gradient px-4 py-2 text-xs font-bold text-foreground disabled:opacity-40">{c("sf_save")}</button>
      </div>
    </div>
  );
}

export function AdminFeedTab() {
  const c = useCpT();
  const { data: rails = [], isLoading: l1 } = useRailConfigs();
  const { data: campaigns = [], isLoading: l2 } = useAdminCampaigns();
  const suspend = useSuspendCampaign();

  async function doSuspend(boostIds: string[]) {
    if (!window.confirm(c("sf_confirmSuspend"))) return;
    const reason = window.prompt(c("sf_suspendReason"))?.trim();
    if (!reason) return;
    try { await suspend.mutateAsync({ boostIds, reason }); toast.success(c("sf_suspended")); } catch (e: any) { toast.error(e.message); }
  }

  return (
    <div className="space-y-5 p-4">
      <section className="space-y-2">
        <h2 className="text-sm font-bold">{c("sf_rails")}</h2>
        <p className="text-[11px] text-muted-foreground">{c("sf_railsHint")}</p>
        {l1 ? <div className="h-24 animate-pulse rounded-xl bg-card" /> : rails.map((r) => <RailRow key={r.key} rail={r} />)}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-bold">{c("sf_campaigns")}</h2>
        {l2 ? <div className="h-24 animate-pulse rounded-xl bg-card" /> : campaigns.length === 0 ? <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">{c("sf_noCampaigns")}</p> : campaigns.map((k) => (
          <div key={k.id} className="space-y-1 rounded-xl border border-border bg-card p-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{k.target_name ?? "—"} <span className="font-normal text-muted-foreground">({k.target_type === "shop" ? c("cp_shop") : c("cp_product")})</span></p>
                <p className="text-muted-foreground">{k.label}</p>
                <p className="text-muted-foreground">{c("sf_owner")} : {k.owner_name ?? "—"}</p>
              </div>
              <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold", k.is_active ? "bg-emerald-500/15 text-emerald-500" : "bg-accent text-muted-foreground")}>{k.is_active ? c("cp_active") : c("cp_ended")}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
              <span className="inline-flex items-center gap-1"><Pepite size={11} /> {k.total_pepites}</span>
              <span>{new Date(k.starts_at).toLocaleDateString()} → {new Date(k.ends_at).toLocaleDateString()}</span>
              <span>{k.impressions} {c("cp_impressions").toLowerCase()}</span>
              <span>{k.opens} {c("cp_opens").toLowerCase()}</span>
              {k.is_active && k.boost_ids.length > 0 && <button onClick={() => doSuspend(k.boost_ids)} disabled={suspend.isPending} className="ml-auto rounded-lg border border-destructive/50 px-3 py-1 font-semibold text-destructive">{c("sf_suspend")}</button>}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
