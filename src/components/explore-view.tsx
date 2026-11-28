// DabbyMarket 2.0 — vue Explorer : un format de carte et des filtres adaptés à chaque catégorie.
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { MapPin, Clock, BadgeCheck, Star, SlidersHorizontal, X, Store, Wrench, Heart, MessageCircle } from "lucide-react";
import { SponsoredBadge } from "./sponsored-badge";
import { cn } from "@/lib/utils";
import { useCategoryOptions } from "@/lib/availability-queries";
import {
  DEFAULT_FILTERS, SORTS_BY_KIND, recordVisibility, useExploreItems, useExploreNeighborhoods, useExploreSponsored, useExT, useImpression,
  type ExploreFilters, type ExploreItem, type ExploreKind, type ExKey,
} from "@/lib/explore";

const fcfa = (n: number) => `${n.toLocaleString("fr-FR")} FCFA`;

function Remaining({ iso }: { iso: string }) {
  const x = useExT();
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return <>{x("ex_expired")}</>;
  const m = Math.floor(ms / 60000);
  const label = m < 60 ? `${m} ${x("ex_minutes")}` : m < 1440 ? `${Math.floor(m / 60)} ${x("ex_hours")}` : `${Math.floor(m / 1440)} ${x("ex_days")}`;
  return <>{x("ex_endsIn")} {label}</>;
}

function AvailabilityDot({ status }: { status?: string }) {
  const x = useExT();
  if (!status || status === "unknown") return null;
  const ok = status === "available";
  const out = status === "out";
  return (
    <span className={cn("inline-flex items-center gap-1 text-[10px] font-semibold", ok ? "text-emerald-500" : out ? "text-destructive" : "text-amber-500")}>
      <span className={cn("h-1.5 w-1.5 rounded-full", ok ? "bg-emerald-500" : out ? "bg-destructive" : "bg-amber-500")} />
      {ok ? x("ex_available") : out ? x("ex_unavailable") : x("ex_toConfirm")}
    </span>
  );
}

/** Enveloppe qui mesure l'impression (≥ 1 s visible) et l'ouverture d'un élément sponsorisé. */
function Tracked({ item, kind, children }: { item: ExploreItem; kind: ExploreKind; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const target = kind === "shop" ? "shop" : "product";
  useImpression(ref, target, item.id, "explore", !!item.sponsored);
  return (
    <div ref={ref} onClickCapture={() => item.sponsored && recordVisibility(target, item.id, "open", "explore")}>
      {children}
    </div>
  );
}

/** PRODUIT : grille photo — prix, état, disponibilité, boutique & quartier. */
function ProductItem({ it }: { it: ExploreItem }) {
  const x = useExT();
  return (
    <Link to={`/produit/${it.id}`} className="block overflow-hidden rounded-2xl border border-border bg-card">
      <div className="relative aspect-square bg-accent">
        {it.image && <img src={it.image} alt={it.name} loading="lazy" className="h-full w-full object-cover" />}
        {it.sponsored && <SponsoredBadge className="absolute left-2 top-2" />}
        {it.condition && <span className="absolute bottom-2 left-2 rounded-full bg-background/85 px-2 py-0.5 text-[10px] font-semibold">{it.condition}</span>}
      </div>
      <div className="space-y-0.5 p-2.5">
        <p className="line-clamp-1 text-xs font-semibold">{it.name}</p>
        <p className="text-sm font-bold text-primary">{it.price_xaf ? fcfa(it.price_xaf) : x("ex_priceOnRequest")}</p>
        <AvailabilityDot status={it.status} />
        <p className="flex items-center gap-1 truncate text-[10px] text-muted-foreground">
          {it.verified && <BadgeCheck size={11} className="text-primary" />}{it.shop_name}{it.neighborhood ? ` · ${it.neighborhood}` : ""}
        </p>
      </div>
    </Link>
  );
}

/** SERVICE : carte horizontale — prestataire, tarif et unité, conditions, quartier. Pas d'« état » ni de stock. */
function ServiceItem({ it }: { it: ExploreItem }) {
  const x = useExT();
  return (
    <Link to={`/produit/${it.id}`} className="flex gap-3 rounded-2xl border border-border bg-card p-2.5">
      <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-accent text-muted-foreground">
        {it.image ? <img src={it.image} alt={it.name} loading="lazy" className="h-full w-full object-cover" /> : <Wrench size={22} />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-1 text-sm font-semibold">{it.name}</p>
        <p className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
          {it.verified && <BadgeCheck size={12} className="text-primary" />}{it.shop_name}
        </p>
        <p className="text-sm font-bold text-primary">
          {it.price_xaf ? fcfa(it.price_xaf) : x("ex_priceOnRequest")}
          {it.sale_unit && <span className="text-[11px] font-medium text-muted-foreground"> {x("ex_perUnit")} {it.sale_unit}</span>}
        </p>
        {it.sale_conditions && <p className="line-clamp-1 text-[11px] text-muted-foreground">{it.sale_conditions}</p>}
        {it.neighborhood && <p className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground"><MapPin size={10} /> {it.neighborhood}</p>}
      </div>
    </Link>
  );
}

/** OFFRE : Vente Flash — durée restante bien visible, négociable, vendeur. */
function OfferItem({ it }: { it: ExploreItem }) {
  const x = useExT();
  return (
    <Link to={`/flash/${it.id}`} className="block overflow-hidden rounded-2xl border border-primary/40 bg-card">
      <div className="relative aspect-[4/3] bg-accent">
        {it.image && <img src={it.image} alt={it.name} loading="lazy" className="h-full w-full object-cover" />}
        <SponsoredBadge className="absolute left-2 top-2" />
        {it.expires_at && (
          <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-background/90 px-2 py-0.5 text-[10px] font-semibold"><Clock size={10} /> <Remaining iso={it.expires_at} /></span>
        )}
      </div>
      <div className="p-2.5">
        <p className="line-clamp-1 text-sm font-semibold">{it.name}</p>
        <p className="text-base font-bold text-primary">{it.price_xaf ? fcfa(it.price_xaf) : x("ex_priceOnRequest")} {it.negotiable && <span className="text-[10px] font-medium text-muted-foreground">· {x("ex_negotiable")}</span>}</p>
        <p className="flex items-center gap-1 truncate text-[10px] text-muted-foreground"><MapPin size={10} /> {it.neighborhood}{it.seller_name ? ` · ${it.seller_name}` : ""}</p>
      </div>
    </Link>
  );
}

/** BOUTIQUE : ligne avec logo, note, vérification, nombre d'articles. */
function ShopItem({ it }: { it: ExploreItem }) {
  const x = useExT();
  return (
    <Link to={`/boutique/${it.id}`} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
      <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-accent text-muted-foreground">
        {it.logo_url ? <img src={it.logo_url} alt={it.name} loading="lazy" className="h-full w-full object-cover" /> : <Store size={22} />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 truncate text-sm font-semibold">{it.name}{it.verified && <BadgeCheck size={14} className="shrink-0 text-primary" />}{it.sponsored && <SponsoredBadge />}</p>
        <p className="truncate text-[11px] text-muted-foreground">{[it.category, it.neighborhood].filter(Boolean).join(" · ")}</p>
        <p className="flex items-center gap-2 text-[11px]">
          {it.avg_rating ? <span className="inline-flex items-center gap-0.5 font-semibold"><Star size={11} className="fill-primary text-primary" />{Number(it.avg_rating).toFixed(1)} <span className="font-normal text-muted-foreground">({it.ratings_count})</span></span> : <span className="text-muted-foreground">{x("ex_noRating")}</span>}
          <span className="text-muted-foreground">· {it.product_count} {it.product_count === 1 ? x("ex_article") : x("ex_articles")}</span>
        </p>
      </div>
    </Link>
  );
}

/** AUTRES : publication de la communauté (texte + photo). */
function OtherItem({ it }: { it: ExploreItem }) {
  const x = useExT();
  return (
    <article className="rounded-2xl border border-border bg-card p-3">
      <p className="text-xs font-semibold">{it.author_name ?? "—"} <span className="font-normal text-muted-foreground">· {new Date(it.created_at).toLocaleDateString()}</span></p>
      <p className="mt-1 whitespace-pre-line break-words text-sm">{it.text}</p>
      {it.image_url && <img src={it.image_url} alt="" loading="lazy" className="mt-2 max-h-72 w-full rounded-xl object-cover" />}
      <p className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground"><span className="inline-flex items-center gap-1"><Heart size={12} />{it.like_count}</span><span className="inline-flex items-center gap-1"><MessageCircle size={12} />{it.comment_count} {x("ex_comments")}</span></p>
    </article>
  );
}

/** Registre : un composant de carte par format. */
const ITEM_BY_KIND: Record<ExploreKind, (p: { it: ExploreItem }) => React.ReactElement> = {
  product: ProductItem, service: ServiceItem, offer: OfferItem, shop: ShopItem, other: OtherItem,
};
const GRID_BY_KIND: Record<ExploreKind, string> = {
  product: "grid grid-cols-2 gap-3", service: "space-y-2", offer: "grid grid-cols-1 gap-3 sm:grid-cols-2", shop: "space-y-2", other: "space-y-3",
};

function FiltersSheet({ kind, value, onApply, onClose }: { kind: ExploreKind; value: ExploreFilters; onApply: (f: ExploreFilters) => void; onClose: () => void }) {
  const x = useExT();
  const [f, setF] = useState(value);
  const { data: hoods = [] } = useExploreNeighborhoods(kind);
  const cats = useCategoryOptions({ topLevelOnly: true });
  const showCat = kind === "product" || kind === "offer" || kind === "shop";
  const showHood = kind !== "other";
  const showCondition = kind === "product" || kind === "offer";
  const showPrice = kind === "product" || kind === "service" || kind === "offer";
  const input = "w-full rounded-lg border border-border bg-background px-2.5 py-2 text-sm outline-none";
  const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Number(v)) || 0);
  return (
    <div className="fixed inset-0 z-[900] flex items-end justify-center bg-background/80 backdrop-blur-sm" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="max-h-[85vh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-3xl border-t border-border bg-card p-4">
        <div className="flex items-center justify-between"><h2 className="text-base font-bold">{x("ex_filters")}</h2><button onClick={onClose} aria-label="Fermer" className="grid h-8 w-8 place-items-center rounded-full bg-accent"><X size={16} /></button></div>

        <label className="block text-xs font-semibold">{x("ex_sort")}
          <select className={cn(input, "mt-1")} value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value as any })}>
            {SORTS_BY_KIND[kind].map((s) => <option key={s} value={s}>{x(`ex_sort_${s}` as ExKey)}</option>)}
          </select>
        </label>
        {showCat && (
          <label className="block text-xs font-semibold">{x("ex_category")}
            <select className={cn(input, "mt-1")} value={f.category ?? ""} onChange={(e) => setF({ ...f, category: e.target.value || null })}>
              <option value="">{x("ex_anyCategory")}</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
        )}
        {showHood && (
          <label className="block text-xs font-semibold">{x("ex_neighborhood")}
            <select className={cn(input, "mt-1")} value={f.neighborhood ?? ""} onChange={(e) => setF({ ...f, neighborhood: e.target.value || null })}>
              <option value="">{x("ex_anyNeighborhood")}</option>
              {hoods.map((h) => <option key={h} value={h}>{h}</option>)}
            </select>
          </label>
        )}
        {showCondition && (
          <div className="text-xs font-semibold">{x("ex_condition")}
            <div className="mt-1 flex gap-1.5">
              {[null, "Neuf", "Occasion"].map((c) => (
                <button key={c ?? "all"} type="button" onClick={() => setF({ ...f, condition: c })} className={cn("rounded-full border px-3 py-1.5 text-xs", f.condition === c ? "border-primary bg-primary/15" : "border-border")}>
                  {c === null ? x("ex_anyCategory") : c === "Neuf" ? x("ex_new") : x("ex_used")}
                </button>
              ))}
            </div>
          </div>
        )}
        {showPrice && (
          <div className="text-xs font-semibold">{x("ex_price")}
            <div className="mt-1 flex gap-2">
              <input inputMode="numeric" className={input} placeholder={x("ex_min")} value={f.minPrice ?? ""} onChange={(e) => setF({ ...f, minPrice: num(e.target.value.replace(/\D/g, "")) })} />
              <input inputMode="numeric" className={input} placeholder={x("ex_max")} value={f.maxPrice ?? ""} onChange={(e) => setF({ ...f, maxPrice: num(e.target.value.replace(/\D/g, "")) })} />
            </div>
          </div>
        )}
        {kind === "product" && <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={f.availableOnly} onChange={(e) => setF({ ...f, availableOnly: e.target.checked })} /> {x("ex_availableOnly")}</label>}
        {(kind === "product" || kind === "service" || kind === "shop") && <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={f.verifiedOnly} onChange={(e) => setF({ ...f, verifiedOnly: e.target.checked })} /> {x("ex_verifiedOnly")}</label>}

        <div className="flex gap-2 pt-1">
          <button onClick={() => setF(DEFAULT_FILTERS(kind))} className="flex-1 rounded-xl border border-border py-2.5 text-sm font-semibold">{x("ex_reset")}</button>
          <button onClick={() => { onApply({ ...f, q: value.q }); onClose(); }} className="flex-1 rounded-xl gold-gradient py-2.5 text-sm font-bold">{x("ex_apply")}</button>
        </div>
      </div>
    </div>
  );
}

export function ExploreView({ kind, q }: { kind: ExploreKind; q: string }) {
  const x = useExT();
  const [filters, setFilters] = useState<ExploreFilters>(() => DEFAULT_FILTERS(kind));
  const [open, setOpen] = useState(false);
  const f = { ...filters, q };
  const query = useExploreItems(kind, f);
  const sponsored = useExploreSponsored(kind, q, f.category, true);
  const Item = ITEM_BY_KIND[kind];
  const items = query.data?.pages.flat() ?? [];
  const sp = (sponsored.data ?? []).filter((s) => !items.some((i) => i.id === s.id));
  const activeCount = [f.category, f.neighborhood, f.condition, f.minPrice, f.maxPrice].filter((v) => v !== null).length + (f.availableOnly ? 1 : 0) + (f.verifiedOnly ? 1 : 0);
  const emptyKey: ExKey = kind === "offer" ? "ex_emptyOffers" : kind === "other" ? "ex_emptyOther" : "ex_empty";
  const showFilters = kind !== "other";

  return (
    <section className="space-y-3" aria-label={x(`ex_${kind}` as ExKey)}>
      {showFilters && (
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold">
          <SlidersHorizontal size={13} /> {x("ex_filters")}{activeCount > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{activeCount}</span>}
        </button>
      )}

      {sp.length > 0 && (
        <div className={GRID_BY_KIND[kind]}>
          {sp.map((it) => <Tracked key={`sp-${it.id}`} item={it} kind={kind}><Item it={it} /></Tracked>)}
        </div>
      )}

      {query.isLoading ? (
        <div className="grid grid-cols-2 gap-3">{[1, 2, 3, 4].map((i) => <div key={i} className="h-48 animate-pulse rounded-2xl bg-card" />)}</div>
      ) : query.isError ? (
        <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">{x("ex_error")} <button type="button" onClick={() => query.refetch()} className="font-semibold text-primary">{x("ex_retry")}</button></div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{x(emptyKey)}</div>
      ) : (
        <div className={GRID_BY_KIND[kind]}>{items.map((it) => <Item key={`${it.kind}-${it.id}`} it={it} />)}</div>
      )}

      {query.hasNextPage && (
        <button type="button" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()} className="w-full rounded-xl border border-border bg-card py-2.5 text-sm font-semibold disabled:opacity-50">{x("ex_more")}</button>
      )}
      {!query.hasNextPage && items.length > 0 && <p className="py-2 text-center text-[11px] text-muted-foreground">{x("ex_end")}</p>}

      {open && <FiltersSheet kind={kind} value={f} onApply={setFilters} onClose={() => setOpen(false)} />}
    </section>
  );
}
