// DabbyMarket 2.0 — fenêtre de filtres UNIQUE pour toutes les vues du Marché (icône devant chaque rubrique).
import { ArrowUpDown, LayoutGrid, MapPin, Tag, Coins, PackageCheck, BadgeCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useEscapeToClose } from "@/hooks/use-escape-to-close";
import { useCategoryOptions } from "@/lib/availability-queries";
import { CategoryIcon } from "./category-icon";
import { useExploreNeighborhoods, useExT, type ExKey, type ExploreKind } from "@/lib/explore";
import { applies, sortsFor, type FilterKey, type MarketFilters, type MarketView } from "@/lib/market-filters";
import { createPortal } from "react-dom";

const VIEW_LABEL: Record<MarketView, ExKey> = { all: "ex_all", product: "ex_product", service: "ex_service", offer: "ex_offer", shop: "ex_shop", other: "ex_other" };

function Section({ icon: Icon, title, fkey, view, children }: { icon: typeof Tag; title: string; fkey: FilterKey; view: MarketView; children: React.ReactNode }) {
  const x = useExT();
  const ok = applies(fkey, view);
  return (
    <section className={cn("space-y-2", !ok && "opacity-45")} aria-disabled={!ok}>
      <h3 className="flex items-center gap-1.5 text-xs font-bold"><Icon size={14} className="text-primary" /> {title}</h3>
      <div className={cn(!ok && "pointer-events-none")}>{children}</div>
      {!ok && (
        <p className="text-[10px] text-muted-foreground">
          {x("ex_appliesTo")} {(["product", "service", "offer", "shop"] as ExploreKind[]).filter((k) => applies(fkey, k)).map((k) => x(`ex_${k}` as ExKey)).join(", ")}
        </p>
      )}
    </section>
  );
}

const pill = (on: boolean) => cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors", on ? "border-primary bg-primary/15 text-primary" : "border-border bg-card text-muted-foreground");

export function FiltersSheet({ view, value, onChange, onReset, onClose }: {
  view: MarketView; value: MarketFilters; onChange: (p: Partial<MarketFilters>) => void; onReset: () => void; onClose: () => void;
}) {
  const x = useExT();
  useEscapeToClose(true, onClose);
  const cats = useCategoryOptions({ topLevelOnly: true });
  const { data: hoods = [] } = useExploreNeighborhoods(view === "all" ? "product" : view === "other" ? "product" : view);
  const input = "w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm outline-none";
  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/\D/g, "")) || 0);

  return createPortal(
    <div className="fixed inset-0 z-[950] flex items-end justify-center bg-background/80 backdrop-blur-sm" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label={x("ex_filters")} className="flex max-h-[88vh] w-full max-w-md flex-col rounded-t-3xl border-t border-border bg-card">
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <h2 className="text-base font-bold">{x("ex_filters")} <span className="text-xs font-normal text-muted-foreground">· {x(VIEW_LABEL[view])}</span></h2>
          <button onClick={onClose} aria-label="Fermer" className="grid h-8 w-8 place-items-center rounded-full bg-accent"><X size={16} /></button>
        </div>

        <div className="space-y-4 overflow-y-auto px-4 pb-3">
          {view === "other" && <p className="rounded-xl bg-accent p-2.5 text-[11px] text-muted-foreground">{x("ex_noFilterOther")}</p>}
          {view === "all" && <p className="text-[10px] text-muted-foreground">{x("ex_hintAll")}</p>}

          <Section icon={ArrowUpDown} title={x("ex_f_sort")} fkey="sort" view={view}>
            <div className="flex flex-wrap gap-1.5">
              {sortsFor(view).map((s) => (
                <button key={s} type="button" onClick={() => onChange({ sort: s })} className={pill(value.sort === s)}>{x(s === "recent" && view === "all" ? "ex_sort_recent_all" : (`ex_sort_${s}` as ExKey))}</button>
              ))}
            </div>
          </Section>

          <Section icon={LayoutGrid} title={x("ex_f_category")} fkey="category" view={view}>
            <div className="grid grid-cols-4 gap-2">
              <button type="button" onClick={() => onChange({ category: null })} className="flex flex-col items-center gap-1">
                <span className={cn("grid h-12 w-12 place-items-center rounded-full border", value.category === null ? "gold-gradient border-transparent" : "border-border bg-background")}><LayoutGrid size={20} /></span>
                <span className="text-[10px] font-medium">{x("ex_allCats")}</span>
              </button>
              {cats.map((c) => (
                <button key={c.id} type="button" onClick={() => onChange({ category: value.category === c.id ? null : c.id })} className="flex flex-col items-center gap-1">
                  <span className={cn("grid h-12 w-12 place-items-center rounded-full border", value.category === c.id ? "gold-gradient border-transparent" : "border-border bg-background")}><CategoryIcon name={c.icon} size={20} /></span>
                  <span className="line-clamp-1 text-[10px] font-medium">{c.label}</span>
                </button>
              ))}
            </div>
          </Section>

          <Section icon={MapPin} title={x("ex_f_where")} fkey="neighborhood" view={view}>
            <select className={input} value={value.neighborhood ?? ""} onChange={(e) => onChange({ neighborhood: e.target.value || null })}>
              <option value="">{x("ex_anyNeighborhood")}</option>
              {hoods.map((h) => <option key={h} value={h}>{h}</option>)}
            </select>
          </Section>

          <Section icon={Tag} title={x("ex_f_state")} fkey="condition" view={view}>
            <div className="flex gap-1.5">
              {([null, "Neuf", "Occasion"] as const).map((c) => (
                <button key={c ?? "all"} type="button" onClick={() => onChange({ condition: c })} className={pill(value.condition === c)}>
                  {c === null ? x("ex_anyCategory") : c === "Neuf" ? x("ex_new") : x("ex_used")}
                </button>
              ))}
            </div>
          </Section>

          <Section icon={Coins} title={x("ex_f_price")} fkey="price" view={view}>
            <div className="flex gap-2">
              <input inputMode="numeric" className={input} placeholder={x("ex_min")} value={value.minPrice ?? ""} onChange={(e) => onChange({ minPrice: num(e.target.value) })} />
              <input inputMode="numeric" className={input} placeholder={x("ex_max")} value={value.maxPrice ?? ""} onChange={(e) => onChange({ maxPrice: num(e.target.value) })} />
            </div>
          </Section>

          <Section icon={PackageCheck} title={x("ex_f_stock")} fkey="available" view={view}>
            <button type="button" onClick={() => onChange({ availableOnly: !value.availableOnly })} className={pill(value.availableOnly)}>{x("ex_availableNow")}</button>
          </Section>

          <Section icon={BadgeCheck} title={x("ex_f_trust")} fkey="verified" view={view}>
            <button type="button" onClick={() => onChange({ verifiedOnly: !value.verifiedOnly })} className={pill(value.verifiedOnly)}>{x("ex_verifiedShops")}</button>
          </Section>
        </div>

        <div className="flex gap-2 border-t border-border p-4">
          <button onClick={onReset} className="flex-1 rounded-xl border border-border py-2.5 text-sm font-semibold">{x("ex_clearAll")}</button>
          <button onClick={onClose} className="flex-1 rounded-xl gold-gradient py-2.5 text-sm font-bold">{x("ex_showResults")}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
