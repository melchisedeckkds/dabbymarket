import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Search, Sparkles, Heart, MessageCircle, HeartPulse, MapPin, Zap, SlidersHorizontal, ChevronRight, X,
  ArrowUpDown, LayoutGrid, Tag, Coins, PackageCheck, BadgeCheck,
} from "lucide-react";
import { useMemo, useState, useEffect, useCallback, useRef } from "react";
import { motion } from "framer-motion";
import { ImageLightbox } from "@/components/image-lightbox";
import { AppShell } from "@/components/app-shell";
import { ProductCard } from "@/components/product-card";
import { FlashCard } from "@/components/flash-card";
import { useFlashListings, useInfiniteProducts, useSinglePost, useLikes, useComments } from "@/lib/queries";
import { CommentSheet } from "@/components/comment-sheet";
import { HashtagText } from "@/components/hashtag-text";
import { useApp } from "@/lib/app-store";
import { cn } from "@/lib/utils";
import { useCategoryLabel } from "@/lib/availability-queries";
import { TrouvaillesStrip } from "@/components/trouvailles-strip";
import { NowAvailableStrip } from "@/components/now-available-strip";
import { useDt } from "@/lib/availability-i18n";
import { logSearchDemand } from "@/lib/v2-queries";
import { useV2 } from "@/lib/v2-i18n";
import { useFeedRails } from "@/lib/feed";
import { ExploreView } from "@/components/explore-view";
import { FiltersSheet } from "@/components/filters-sheet";
import { EXPLORE_KINDS, useExT, type ExploreKind, type ExKey } from "@/lib/explore";
import { useMarketFilters, sortsFor, type MarketView } from "@/lib/market-filters";

const EASE = [0.22, 1, 0.36, 1] as const;
const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  show: (i: number) => ({ opacity: 1, y: 0, transition: { delay: Math.min(i, 8) * 0.045, duration: 0.35, ease: EASE } }),
};

export default function MarchePage() {
  const { t } = useApp();
  const dt = useDt();
  const v2 = useV2();
  const exT = useExT();
  const navigate = useNavigate();
  const catLabel = useCategoryLabel();
  const [dispoQuery, setDispoQuery] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const [q, setQ] = useState(() => searchParams.get("q") ?? "");
  const [debouncedQ, setDebouncedQ] = useState(q);
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q), 300);
    return () => clearTimeout(id);
  }, [q]);

  const vueParam = searchParams.get("vue");
  const vue: ExploreKind | null = (EXPLORE_KINDS as string[]).includes(vueParam ?? "") ? (vueParam as ExploreKind) : null;
  const view: MarketView = vue ?? "all";
  const setVue = (v: ExploreKind | null) => {
    const n = new URLSearchParams(searchParams);
    if (v) n.set("vue", v); else n.delete("vue");
    setSearchParams(n, { replace: true });
  };

  const { filters, set, reset, activeCount } = useMarketFilters(view);
  const [sheetOpen, setSheetOpen] = useState(false);
  const term = debouncedQ.trim();
  const searching = term.length >= 2;
  const anyFilter = activeCount > 0 || searching;

  // Lien profond `/?post=<id>` (ex. depuis un profil) : ouvre directement
  // la publication en plein écran avec sa légende, ses likes et ses
  // commentaires, même si elle n'est pas encore chargée dans le fil.
  const deepLinkPostId = searchParams.get("post") ?? undefined;
  const { data: deepLinkPost } = useSinglePost(deepLinkPostId);
  const { data: deepLinkLikes = [] } = useLikes(undefined, deepLinkPostId);
  const { data: deepLinkComments = [] } = useComments(undefined, deepLinkPostId);
  const [deepLinkShowComments, setDeepLinkShowComments] = useState(false);
  function closeDeepLink() {
    const next = new URLSearchParams(searchParams);
    next.delete("post");
    setSearchParams(next, { replace: true });
  }

  const { data: rails = [] } = useFeedRails();
  const { data: productsPages } = useInfiniteProducts();
  const { data: flashListings = [] } = useFlashListings();
  const boostedProducts = useMemo(
    () => (productsPages?.pages.flat() ?? []).filter((p: any) => p.listing_kind !== "stock" && p.boosted_until && new Date(p.boosted_until).getTime() > Date.now()),
    [productsPages],
  );

  // Demande non satisfaite : on retient les recherches (≥ 3 lettres) qui n'ont donné aucun résultat.
  const loggedRef = useRef<string>("");
  const onResults = useCallback(({ count, settled }: { count: number; settled: boolean }) => {
    if (!settled || term.length < 3 || loggedRef.current === term) return;
    loggedRef.current = term;
    logSearchDemand(term, count);
  }, [term]);

  // Pastilles des filtres actifs (supprimables une à une).
  const chips: { key: string; icon: typeof Tag; label: string; clear: () => void }[] = [];
  if (filters.sort !== sortsFor(view)[0]) chips.push({ key: "sort", icon: ArrowUpDown, label: exT(`ex_sort_${filters.sort}` as ExKey), clear: () => set({ sort: "recent" }) });
  if (filters.category) chips.push({ key: "cat", icon: LayoutGrid, label: catLabel(filters.category), clear: () => set({ category: null }) });
  if (filters.neighborhood) chips.push({ key: "hood", icon: MapPin, label: filters.neighborhood, clear: () => set({ neighborhood: null }) });
  if (filters.condition) chips.push({ key: "cond", icon: Tag, label: filters.condition === "Neuf" ? exT("ex_new") : exT("ex_used"), clear: () => set({ condition: null }) });
  if (filters.minPrice != null || filters.maxPrice != null) {
    const lo = filters.minPrice != null ? filters.minPrice.toLocaleString("fr-FR") : "0";
    const hi = filters.maxPrice != null ? filters.maxPrice.toLocaleString("fr-FR") : "∞";
    chips.push({ key: "price", icon: Coins, label: `${lo} – ${hi}`, clear: () => set({ minPrice: null, maxPrice: null }) });
  }
  if (filters.availableOnly) chips.push({ key: "dispo", icon: PackageCheck, label: exT("ex_availableNow"), clear: () => set({ availableOnly: false }) });
  if (filters.verifiedOnly) chips.push({ key: "verif", icon: BadgeCheck, label: exT("ex_verifiedShops"), clear: () => set({ verifiedOnly: false }) });

  const filteredFlash = useMemo(
    () => flashListings.filter((f: any) => {
      if (filters.category && f.category !== filters.category) return false;
      if (term && !`${f.title} ${f.description ?? ""} ${f.neighborhood}`.toLowerCase().includes(term.toLowerCase())) return false;
      return true;
    }),
    [flashListings, filters.category, term],
  );

  const showModules = view === "all" && !anyFilter;

  return (
    <AppShell>
      <div className="space-y-3 px-4 pb-24 pt-3">
        <div className="flex items-center gap-2 rounded-xl border border-border bg-card py-1 pl-3 pr-1">
          <Search size={18} className="shrink-0 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("marche_searchPlaceholder")}
            aria-label={t("marche_searchPlaceholder")}
            className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none placeholder:text-muted-foreground"
          />
          {q && <button type="button" onClick={() => setQ("")} aria-label={t("common_close")} className="grid h-8 w-8 place-items-center text-muted-foreground"><X size={15} /></button>}
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-label={exT("ex_filters")}
            className={cn("relative grid h-9 w-9 shrink-0 place-items-center rounded-lg", activeCount > 0 ? "bg-primary text-primary-foreground" : "bg-accent text-foreground")}
          >
            <SlidersHorizontal size={16} />
            {activeCount > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-foreground px-1 text-[9px] font-bold text-background">{activeCount}</span>}
          </button>
        </div>

        <div className="relative -mx-4">
          <div role="tablist" aria-label="Vues" className="flex gap-1.5 overflow-x-auto px-4 pr-10 no-scrollbar">
            {([null, ...EXPLORE_KINDS] as (ExploreKind | null)[]).map((k) => (
              <button
                key={k ?? "all"}
                role="tab"
                aria-selected={vue === k}
                type="button"
                onClick={() => setVue(k)}
                className={cn("shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors", vue === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground")}
              >
                {exT((k ? `ex_${k}` : "ex_all") as ExKey)}
              </button>
            ))}
          </div>
          <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-background to-transparent" />
        </div>

        {chips.length > 0 && (
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 no-scrollbar" aria-label={exT("ex_activeFilters")}>
            {chips.map((c) => (
              <button key={c.key} type="button" onClick={c.clear} className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-[11px] font-semibold text-primary">
                <c.icon size={12} /> {c.label} <X size={11} />
              </button>
            ))}
            <button type="button" onClick={reset} className="shrink-0 px-2 text-[11px] font-semibold text-muted-foreground">{exT("ex_clearAll")}</button>
          </div>
        )}

        {showModules && (
          <>
            <section className="rounded-xl border border-border bg-card p-2.5">
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold"><MapPin size={14} className="text-primary" /> {dt("mk_ctaTitle")}</p>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = dispoQuery.trim();
                  if (v.length >= 2) navigate(`/carte?q=${encodeURIComponent(v)}`);
                }}
              >
                <input
                  value={dispoQuery}
                  onChange={(e) => setDispoQuery(e.target.value)}
                  placeholder={dt("mk_ctaPlaceholder")}
                  aria-label={dt("mk_ctaSub")}
                  className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none"
                />
                <button type="submit" className="shrink-0 rounded-lg gold-gradient px-3.5 text-xs font-bold">{dt("mk_ctaGo")}</button>
              </form>
            </section>

            <Link to="/sante" className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2">
              <HeartPulse size={16} className="shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold">{v2("hl_title")}</span>
              <ChevronRight size={14} className="shrink-0 text-muted-foreground" />
            </Link>

            <NowAvailableStrip q="" />
            <TrouvaillesStrip />

            {filteredFlash.length > 0 && (
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-1.5"><Zap size={15} className="text-primary" /><h2 className="text-sm font-bold">{t("flash_marketRail")}</h2></div>
                  <Link to="/flash" className="text-[11px] font-semibold text-primary">{t("flash_seeAll")}</Link>
                </div>
                <div className="flex snap-x-rail gap-3 overflow-x-auto pb-1 no-scrollbar">
                  {filteredFlash.map((f: any, i: number) => (
                    <motion.div key={f.id} custom={i} initial="hidden" animate="show" variants={fadeUp} className="w-44 shrink-0 snap-start"><FlashCard listing={f} /></motion.div>
                  ))}
                </div>
              </section>
            )}

            {boostedProducts.length > 0 && (
              <section>
                <div className="mb-2 flex items-center gap-1.5"><Sparkles size={15} className="text-primary" /><h2 className="text-sm font-bold">{t("marche_featured")}</h2></div>
                <div className="flex snap-x-rail gap-3 overflow-x-auto pb-1 no-scrollbar">
                  {boostedProducts.map((p: any, i: number) => (
                    <motion.div key={p.id} custom={i} initial="hidden" animate="show" variants={fadeUp} className="w-44 shrink-0 snap-start"><ProductCard product={p} /></motion.div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <ExploreView key={view} view={view} q={debouncedQ} filters={filters} rails={rails} onResults={onResults} />
      </div>
      {deepLinkPost && deepLinkPost.image_url && (
        <ImageLightbox
          src={deepLinkPost.image_url}
          onClose={closeDeepLink}
          caption={deepLinkPost.text}
          authorName={deepLinkPost.profiles?.name}
          likesCount={deepLinkLikes.length}
          commentsCount={deepLinkComments.length}
          onOpenComments={() => setDeepLinkShowComments(true)}
        />
      )}
      {deepLinkPost && !deepLinkPost.image_url && (
        <div className="fixed inset-0 z-[950] flex items-center justify-center bg-background/90 p-4 backdrop-blur-md" onClick={closeDeepLink}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl border border-border bg-card p-4 shadow-2xl">
            <div className="mb-2 flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center overflow-hidden rounded-full bg-accent text-base">
                {deepLinkPost.profiles?.avatar_url ? <img src={deepLinkPost.profiles.avatar_url} alt="" className="h-full w-full object-cover" /> : "👤"}
              </span>
              <span className="text-sm font-semibold">{deepLinkPost.profiles?.name}</span>
            </div>
            <p className="text-[15px] text-foreground/90">
              <HashtagText text={deepLinkPost.text} className="font-caption" />
            </p>
            <div className="mt-3 flex items-center gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1">
                <Heart size={13} className="fill-current" /> {deepLinkLikes.length}
              </span>
              <button onClick={() => setDeepLinkShowComments(true)} className="flex items-center gap-1">
                <MessageCircle size={13} /> {deepLinkComments.length}
              </button>
            </div>
          </div>
        </div>
      )}
      {deepLinkShowComments && deepLinkPostId && (
        <CommentSheet postId={deepLinkPostId} onClose={() => setDeepLinkShowComments(false)} />
      )}
      {sheetOpen && <FiltersSheet view={view} value={filters} onChange={set} onReset={reset} onClose={() => setSheetOpen(false)} />}
    </AppShell>
  );
}
