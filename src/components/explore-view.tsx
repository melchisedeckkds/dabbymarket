// DabbyMarket 2.0 — vue Explorer : un format de carte et des filtres adaptés à chaque catégorie.
import { useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { MapPin, Clock, BadgeCheck, Star, Store, Wrench } from "lucide-react";
import { SponsoredBadge } from "./sponsored-badge";
import { SafeImage } from "./safe-image";
import { cn } from "@/lib/utils";
import { TextPost } from "./text-post";
import { FeedRailSection } from "./feed-cards";
import type { FeedRail } from "@/lib/feed";
import type { MarketFilters, MarketView } from "@/lib/market-filters";
import {
  recordVisibility, useExploreAll, useExploreItems, useExploreSponsored, useExT, useImpression,
  type ExploreFilters, type ExploreItem, type ExploreKind, type ExKey,
} from "@/lib/explore";

const DAY = 86_400_000;
const isRecent = (iso: string | undefined, days: number) => !!iso && Date.now() - new Date(iso).getTime() < days * DAY;
function NewBadge({ className }: { className?: string }) {
  const x = useExT();
  return <span className={cn("rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground", className)}>{x("ex_newBadge")}</span>;
}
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

/** PRODUIT : grille 2 colonnes (onglet Produits) ; ligne compacte dans le flux « Tous ». */
function ProductItem({ it, row }: { it: ExploreItem; row?: boolean }) {
  const x = useExT();
  const fresh = isRecent(it.created_at, 7);
  if (row) {
    return (
      <Link to={`/produit/${it.id}`} className="flex gap-3 rounded-2xl border border-border bg-card p-2.5">
        <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-accent">
          <SafeImage src={it.image} alt={it.name} className="h-full w-full" />
          {(it.sponsored || fresh) && <span className="absolute left-1 top-1">{it.sponsored ? <SponsoredBadge /> : <NewBadge />}</span>}
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="line-clamp-2 text-sm font-semibold">{it.name}</p>
          <p className="text-sm font-bold text-primary">{it.price_xaf ? fcfa(it.price_xaf) : x("ex_priceOnRequest")}{it.condition && <span className="ml-2 text-[10px] font-medium text-muted-foreground">{it.condition}</span>}</p>
          <AvailabilityDot status={it.status} />
          <p className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
            {it.verified && <BadgeCheck size={12} className="text-primary" />}{it.shop_name}{it.neighborhood ? ` · ${it.neighborhood}` : ""}
          </p>
        </div>
      </Link>
    );
  }
  return (
    <Link to={`/produit/${it.id}`} className="block overflow-hidden rounded-2xl border border-border bg-card">
      <div className="relative aspect-square bg-accent">
        <SafeImage src={it.image} alt={it.name} className="h-full w-full" />
        {it.sponsored ? <SponsoredBadge className="absolute left-2 top-2" /> : fresh && <NewBadge className="absolute left-2 top-2" />}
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
        <SafeImage src={it.image} alt={it.name} className="h-full w-full" fallback={<Wrench size={22} />} />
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
      <div className="relative aspect-[16/9] bg-accent">
        <SafeImage src={it.image} alt={it.name} className="h-full w-full" />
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
        <SafeImage src={it.logo_url} alt={it.name} className="h-full w-full" fallback={<Store size={22} />} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 truncate text-sm font-semibold">{it.name}{it.verified && <BadgeCheck size={14} className="shrink-0 text-primary" />}{it.sponsored ? <SponsoredBadge /> : isRecent(it.created_at, 14) && <NewBadge />}</p>
        <p className="truncate text-[11px] text-muted-foreground">{[it.category, it.neighborhood].filter(Boolean).join(" · ")}</p>
        <p className="flex items-center gap-2 text-[11px]">
          {it.avg_rating ? <span className="inline-flex items-center gap-0.5 font-semibold"><Star size={11} className="fill-primary text-primary" />{Number(it.avg_rating).toFixed(1)} <span className="font-normal text-muted-foreground">({it.ratings_count})</span></span> : <span className="text-muted-foreground">{x("ex_noRating")}</span>}
          <span className="text-muted-foreground">· {it.product_count} {it.product_count === 1 ? x("ex_article") : x("ex_articles")}</span>
        </p>
      </div>
    </Link>
  );
}

/** AUTRES : vraie publication de la communauté (photo, j'aime, commentaires, signalement), identique au fil. */
function OtherItem({ it }: { it: ExploreItem }) {
  return <TextPost post={{ ...it, image_url: it.image_url ?? null, profiles: { id: it.author_id, name: it.author_name, avatar_url: it.author_avatar } }} />;
}

/** Registre : un composant de carte par format. */
const ITEM_BY_KIND: Record<ExploreKind, (p: { it: ExploreItem; row?: boolean }) => React.ReactElement> = {
  product: ProductItem, service: ServiceItem, offer: OfferItem, shop: ShopItem, other: OtherItem,
};
const GRID_BY_KIND: Record<ExploreKind, string> = {
  product: "grid grid-cols-2 gap-3", service: "space-y-2", offer: "grid grid-cols-1 gap-3 sm:grid-cols-2", shop: "space-y-2", other: "space-y-3",
};


/**
 * Liste des résultats d'une vue. `view="all"` = flux mélangé (chaque élément garde SON format).
 * Les rails de découverte ne s'insèrent que dans le flux « Tous » sans recherche ni filtre.
 */
export function ExploreView({ view, q, filters, rails = [], onResults }: {
  view: MarketView; q: string; filters: MarketFilters; rails?: FeedRail[]; onResults?: (info: { count: number; settled: boolean }) => void;
}) {
  const x = useExT();
  const f: ExploreFilters = { ...filters, q };
  const isAll = view === "all";
  const single = useExploreItems(isAll ? "product" : view, f, !isAll);
  const all = useExploreAll(f, isAll);
  const query = isAll ? all : single;
  const sponsorKind: ExploreKind = isAll ? "product" : view;
  // Un encart sponsorisé ne doit jamais contredire un filtre actif : seulement recherche + catégorie.
  const plain = !f.neighborhood && !f.condition && f.minPrice == null && f.maxPrice == null && !f.availableOnly && !f.verifiedOnly;
  const sponsored = useExploreSponsored(sponsorKind, q, f.category, plain && view !== "other");
  const items = useMemo(() => query.data?.pages.flat() ?? [], [query.data]);
  const sp = (plain ? sponsored.data ?? [] : []).filter((s) => !items.some((i) => i.id === s.id));
  const emptyKey: ExKey = view === "offer" ? "ex_emptyOffers" : view === "other" ? "ex_emptyOther" : "ex_empty";
  const sentinel = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;

  useEffect(() => {
    const settled = !query.isLoading && !query.isFetching;
    onResults?.({ count: items.length, settled });
  }, [items.length, query.isLoading, query.isFetching, onResults]);

  // Chargement automatique de la suite à l'approche du bas de page.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !isFetchingNextPage) void fetchNextPage(); }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Rails de découverte (position = après N éléments), uniquement sans recherche ni filtre.
  const withRails = isAll && !q.trim() && !f.category && plain && !(f.sort !== "recent");
  const blocks = useMemo(() => {
    const out: ({ kind: "item"; it: ExploreItem } | { kind: "rail"; rail: FeedRail })[] = [];
    const pending = withRails ? [...rails].sort((a, b) => a.position - b.position) : [];
    items.forEach((it, i) => {
      out.push({ kind: "item", it });
      while (pending.length && pending[0].position <= i + 1) out.push({ kind: "rail", rail: pending.shift()! });
    });
    if (!hasNextPage) pending.forEach((rail) => out.push({ kind: "rail", rail }));
    return out;
  }, [items, rails, withRails, hasNextPage]);

  const renderItem = (it: ExploreItem) => {
    const Item = ITEM_BY_KIND[it.kind];
    // Dans le flux mélangé, les produits passent en ligne compacte (une grille carrée plein écran serait démesurée).
    return Item ? <Tracked key={`${it.kind}-${it.id}`} item={it} kind={it.kind}><Item it={it} row={isAll} /></Tracked> : null;
  };

  return (
    <section className="space-y-3" aria-label={x(`ex_${view}` as ExKey)}>
      {sp.length > 0 && (
        <div className={isAll ? "space-y-3" : GRID_BY_KIND[sponsorKind]}>
          {sp.map((it) => <Tracked key={`sp-${it.id}`} item={it} kind={sponsorKind}>{ITEM_BY_KIND[sponsorKind]({ it, row: isAll })}</Tracked>)}
        </div>
      )}

      {query.isLoading ? (
        <div className="grid grid-cols-2 gap-3">{[1, 2, 3, 4].map((i) => <div key={i} className="h-48 animate-pulse rounded-2xl bg-card" />)}</div>
      ) : query.isError ? (
        <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">{x("ex_error")} <button type="button" onClick={() => query.refetch()} className="font-semibold text-primary">{x("ex_retry")}</button></div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{x(emptyKey)}</div>
      ) : isAll ? (
        <div className="space-y-3">
          {blocks.map((b) => b.kind === "rail" ? <FeedRailSection key={`rail-${b.rail.key}`} rail={b.rail} /> : renderItem(b.it))}
        </div>
      ) : (
        <div className={GRID_BY_KIND[view as ExploreKind]}>{items.map((it) => renderItem({ ...it, kind: it.kind ?? (view as ExploreKind) }))}</div>
      )}

      {hasNextPage && <div ref={sentinel} className="h-8" aria-hidden />}
      {hasNextPage && (
        <button type="button" disabled={isFetchingNextPage} onClick={() => fetchNextPage()} className="w-full rounded-xl border border-border bg-card py-2.5 text-sm font-semibold disabled:opacity-50">{x("ex_more")}</button>
      )}
      {!hasNextPage && items.length > 0 && <p className="py-2 text-center text-[11px] text-muted-foreground">{x("ex_end")}</p>}
    </section>
  );
}
