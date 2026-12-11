import { Link, useSearchParams } from "react-router-dom";
import {
  Search, Sparkles, Map as MapIcon, MessageCircle, Share2, Heart, Bookmark,
  Shirt, Smartphone, Utensils, Sofa, Wrench, LayoutGrid, Package, Loader2, Flag,
  Flame, Hammer, Car, Sprout, HeartPulse, MapPin, Zap, SlidersHorizontal, ChevronRight,
} from "lucide-react";
import { useMemo, useState, useEffect, useRef, type ComponentType } from "react";
import { motion } from "framer-motion";
import { ImageLightbox } from "@/components/image-lightbox";
import { AppShell } from "@/components/app-shell";
import { ProductCard } from "@/components/product-card";
import { FlashCard } from "@/components/flash-card";
import { useFlashListings, useInfiniteProducts, useSinglePost, useToggleLike, useLikes, useComments, useShopRatingsMap, useActiveBoostIds } from "@/lib/queries";
import { CommentSheet } from "@/components/comment-sheet";
import { GuestPrompt } from "@/components/guest-prompt";
import { ReportDialog } from "@/components/report-dialog";
import { HashtagText } from "@/components/hashtag-text";
import { hapticLight } from "@/lib/haptics";
import { useAuth } from "@/lib/auth";
import { shareContent } from "@/lib/share";
import { useApp } from "@/lib/app-store";
import { cn } from "@/lib/utils";
import { useCategoryOptions } from "@/lib/availability-queries";
import { CATEGORIES } from "@/lib/categories";
import { TrouvaillesStrip } from "@/components/trouvailles-strip";
import { NowAvailableStrip } from "@/components/now-available-strip";
import { useDt } from "@/lib/availability-i18n";
import { useNavigate } from "react-router-dom";
import { CatalogResultCard } from "@/components/catalog-result-card";
import { useCatalogSearch, logSearchDemand } from "@/lib/v2-queries";
import { useV2 } from "@/lib/v2-i18n";
import { useFeedPosts, useFeedRails, type FeedMode, type FeedPost } from "@/lib/feed";
import { useFeedT } from "@/lib/feed-i18n";
import { AutoPostCard, FeedRailSection } from "@/components/feed-cards";
import { ExploreView } from "@/components/explore-view";
import { EXPLORE_KINDS, useExT, type ExploreKind, type ExKey } from "@/lib/explore";

const EASE = [0.22, 1, 0.36, 1] as const;
const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  show: (i: number) => ({ opacity: 1, y: 0, transition: { delay: Math.min(i, 8) * 0.045, duration: 0.35, ease: EASE } }),
};

export default function MarchePage() {
  const { t } = useApp();
  const dt = useDt();
  const navigate = useNavigate();
  const [dispoQuery, setDispoQuery] = useState("");
  const categoryOptions = useCategoryOptions({ topLevelOnly: true });
  const [searchParams, setSearchParams] = useSearchParams();
  const [q, setQ] = useState(() => searchParams.get("q") ?? "");
  const [cat, setCat] = useState<string | null>(null);
  const [condition, setCondition] = useState<"all" | "Neuf" | "Occasion">("all");
  const v2 = useV2();
  const ft = useFeedT();
  const [feedMode, setFeedMode] = useState<FeedMode>("relevant");
  // Recherche serveur (tout le catalogue, y compris articles en rupture ou non confirmés), avec petite attente de frappe.
  const [debouncedQ, setDebouncedQ] = useState(q);
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q), 300);
    return () => clearTimeout(id);
  }, [q]);
  const exT = useExT();
  const [showCond, setShowCond] = useState(false);
  const vueParam = searchParams.get("vue");
  const vue: ExploreKind | null = (EXPLORE_KINDS as string[]).includes(vueParam ?? "") ? (vueParam as ExploreKind) : null;
  const setVue = (v: ExploreKind | null) => { const n = new URLSearchParams(searchParams); if (v) n.set("vue", v); else n.delete("vue"); setSearchParams(n, { replace: true }); };
  const searching = debouncedQ.trim().length >= 2 || !!cat;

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

  const {
    data: productsPages,
    isLoading: loadingProducts,
    fetchNextPage: fetchNextProducts,
    hasNextPage: hasNextProducts,
    isFetchingNextPage: fetchingNextProducts,
  } = useInfiniteProducts();
  // Les articles « disponibilité » (listing_kind = stock) ne sont pas des vitrines : ils vivent
  // dans la fiche boutique, la carte et la recherche de disponibilité, pas dans le fil du Marché.
  const products = useMemo(() => (productsPages?.pages.flat() ?? []).filter((p: any) => p.listing_kind !== "stock"), [productsPages]);
  const {
    data: postsPages,
    isLoading: loadingPosts,
    fetchNextPage: fetchNextPosts,
    hasNextPage: hasNextPosts,
    isFetchingNextPage: fetchingNextPosts,
    isError: feedError,
    refetch: refetchFeed,
  } = useFeedPosts(feedMode);
  const posts = useMemo(() => postsPages?.pages.flat() ?? [], [postsPages]);
  const { data: rails = [] } = useFeedRails();
  const shopRatings = useShopRatingsMap(products.map((p: any) => p.shops?.id).filter(Boolean));

  const { data: flashListings = [] } = useFlashListings();
  const hasNextPage = hasNextProducts || hasNextPosts;
  const isFetchingNextPage = fetchingNextProducts || fetchingNextPosts;
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Scroll infini : dès que la sentinelle en bas de liste devient visible,
  // on charge la page suivante de produits ET de publications.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        if (hasNextProducts && !fetchingNextProducts) fetchNextProducts();
        if (hasNextPosts && !fetchingNextPosts) fetchNextPosts();
      },
      { rootMargin: "600px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextProducts, hasNextPosts, fetchingNextProducts, fetchingNextPosts, fetchNextProducts, fetchNextPosts]);

  const { data: rechercheBoostIds = new Set<string>() } = useActiveBoostIds("product", "recherche");
  const search = useCatalogSearch({ q: debouncedQ, category: cat }, searching);
  const searchRows = useMemo(
    () => (search.data?.pages.flat() ?? []).filter((r) => condition === "all" || r.condition === condition),
    [search.data, condition],
  );
  const searchSettled = searching && !search.isLoading && !search.isFetching;
  const loggedRef = useRef<string>("");
  useEffect(() => {
    const term = debouncedQ.trim();
    if (!searchSettled || term.length < 3 || loggedRef.current === term) return;
    loggedRef.current = term;
    logSearchDemand(term, searchRows.length);
  }, [searchSettled, debouncedQ, searchRows.length]);

  const filteredProducts = useMemo(
    () => (searching ? [] : products.filter((p: any) => condition === "all" || p.condition === condition)),
    [products, searching, condition],
  );

  const filteredPosts = useMemo(() => {
    if (cat || condition !== "all") return [];
    // Recherche texte : seulement les publications sociales (les annonces automatiques sont des fiches, trouvables via la recherche catalogue).
    return posts.filter((p) => (!q ? true : p.post_type === "social" && p.text.toLowerCase().includes(q.toLowerCase())));
  }, [posts, q, cat, condition]);

  // Rails insérés dans le fil à la position configurée côté serveur (table discovery_rail_config).
  const feedBlocks = useMemo(() => {
    const blocks: ({ kind: "post"; post: FeedPost } | { kind: "rail"; rail: (typeof rails)[number] })[] = [];
    const pending = q ? [] : [...rails].sort((a, b) => a.position - b.position);
    filteredPosts.forEach((post, i) => {
      blocks.push({ kind: "post", post });
      while (pending.length && pending[0].position <= i + 1) blocks.push({ kind: "rail", rail: pending.shift()! });
    });
    // Peu de publications : les rails restants sont tout de même montrés une fois, à la fin.
    if (!hasNextPosts) pending.forEach((rail) => blocks.push({ kind: "rail", rail }));
    return blocks;
  }, [filteredPosts, rails, q, hasNextPosts]);

  const boostedProducts = useMemo(
    () => products.filter((p: any) => p.boosted_until && new Date(p.boosted_until).getTime() > Date.now()),
    [products],
  );

  const filteredFlash = useMemo(
    () => flashListings.filter((f: any) => {
      if (cat && f.category !== cat) return false;
      if (q && !`${f.title} ${f.description ?? ""} ${f.neighborhood}`.toLowerCase().includes(q.toLowerCase())) return false;
      return true;
    }),
    [flashListings, q, cat],
  );
  const showFlashRail = filteredFlash.length > 0 && condition === "all";

  const isEmpty = searching ? searchRows.length === 0 && filteredPosts.length === 0 && filteredFlash.length === 0 : filteredProducts.length === 0 && filteredPosts.length === 0 && filteredFlash.length === 0;
  const loading = searching ? search.isLoading : loadingProducts || loadingPosts;
  const showFeatured = boostedProducts.length > 0 && !searching && condition === "all";

  const topBar = (
    <>
        <label className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5">
          <Search size={18} className="text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("marche_searchPlaceholder")}
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </label>
      <div role="tablist" aria-label="Vues" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 no-scrollbar">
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
    </>
  );

  if (vue) {
    return (
      <AppShell>
        <div className="space-y-3 px-4 pt-3 pb-6">
          {topBar}
          <ExploreView key={vue} kind={vue} q={debouncedQ} />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-3 px-4 pt-3">
        {topBar}

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-full border border-border bg-card p-1">
            <button className="flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
              <Sparkles size={13} /> {t("marche_showcase")}
            </button>
            <Link to="/carte" className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-muted-foreground">
              <MapIcon size={13} /> {t("marche_map")}
            </Link>
          </div>
          <button
            type="button"
            aria-expanded={showCond}
            onClick={() => setShowCond((v) => !v)}
            className={cn("ml-auto inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-2 text-xs font-semibold", condition !== "all" ? "border-primary text-primary" : "border-border text-muted-foreground")}
          >
            <SlidersHorizontal size={13} /> {exT("ex_filters")}{condition !== "all" && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
          </button>
        </div>
        {showCond && (
          <div className="inline-flex rounded-full border border-border bg-card p-1 text-xs font-semibold">
            {(["all", "Neuf", "Occasion"] as const).map((c) => (
              <button key={c} onClick={() => setCondition(c)} className={cn("rounded-full px-3 py-1.5 transition-colors", condition === c ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
                {c === "all" ? t("common_all") : c}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mt-3 flex snap-x-rail gap-3 overflow-x-auto px-4 no-scrollbar">
        <CategoryChip active={cat === null} onClick={() => setCat(null)} icon="LayoutGrid" label={t("marche_categoryAll")} />
        {categoryOptions
          .filter((c) => CATEGORIES.some((l) => l.id === c.id) || products.some((p: any) => p.category === c.id))
          .map((c) => (
            <CategoryChip key={c.id} active={cat === c.id} onClick={() => setCat(cat === c.id ? null : c.id)} icon={c.icon} label={c.label} />
          ))}
      </div>

      <div className="mt-4 space-y-4 px-4">
        {!q && !cat && condition === "all" && (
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
        )}

        {!searching && condition === "all" && (
          <Link to="/sante" className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2">
            <HeartPulse size={16} className="shrink-0 text-primary" />
            <span className="min-w-0 flex-1 truncate text-xs font-semibold">{v2("hl_title")} <span className="font-normal text-muted-foreground">· {v2("hl_intro")}</span></span>
            <ChevronRight size={14} className="shrink-0 text-muted-foreground" />
          </Link>
        )}

        {!cat && condition === "all" && <NowAvailableStrip q={q} />}

        {!q && !cat && condition === "all" && <TrouvaillesStrip />}

        {showFlashRail && (
          <section>
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Zap size={15} className="text-primary" />
                <h2 className="text-sm font-bold">{t("flash_marketRail")}</h2>
              </div>
              <Link to="/flash" className="text-[11px] font-semibold text-primary">{t("flash_seeAll")}</Link>
            </div>
            <div className="flex snap-x-rail gap-3 overflow-x-auto pb-1 no-scrollbar">
              {filteredFlash.map((f: any, i: number) => (
                <motion.div key={f.id} custom={i} initial="hidden" animate="show" variants={fadeUp} className="w-44 shrink-0 snap-start">
                  <FlashCard listing={f} />
                </motion.div>
              ))}
            </div>
          </section>
        )}

        {showFeatured && (
          <section>
            <div className="mb-2 flex items-center gap-1.5">
              <Sparkles size={15} className="text-primary" />
              <h2 className="text-sm font-bold">{t("marche_featured")}</h2>
            </div>
            <div className="flex snap-x-rail gap-3 overflow-x-auto pb-1 no-scrollbar">
              {boostedProducts.map((p: any, i: number) => (
                <motion.div key={p.id} custom={i} initial="hidden" animate="show" variants={fadeUp} className="w-44 shrink-0 snap-start">
                  <ProductCard product={p} />
                </motion.div>
              ))}
            </div>
          </section>
        )}

        {!cat && condition === "all" && (
          <section aria-label="Fil" className="space-y-3">
            <div className="inline-flex rounded-full border border-border bg-card p-1 text-xs font-semibold">
              {(["relevant", "recent"] as const).map((m) => (
                <button key={m} type="button" onClick={() => setFeedMode(m)} className={cn("rounded-full px-3 py-1.5 transition-colors", feedMode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
                  {m === "relevant" ? ft("feed_forYou") : ft("feed_recent")}
                </button>
              ))}
            </div>
            {feedError && (
              <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                {ft("feed_loadError")}{" "}
                <button type="button" onClick={() => refetchFeed()} className="font-semibold text-primary">{ft("feed_retry")}</button>
              </div>
            )}
            {feedBlocks.map((b) =>
              b.kind === "rail" ? (
                <FeedRailSection key={`rail-${b.rail.key}`} rail={b.rail} />
              ) : b.post.post_type === "social" ? (
                <TextPost key={b.post.id} post={{ ...b.post, profiles: { id: b.post.author_id, name: b.post.author_name, avatar_url: b.post.author_avatar } }} />
              ) : (
                <AutoPostCard key={b.post.id} post={b.post} />
              ),
            )}
          </section>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-64 animate-pulse rounded-2xl bg-card" />
            ))}
          </div>
        ) : isEmpty ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border p-8 text-center">
            <div className="grid h-12 w-12 place-items-center rounded-full bg-accent text-xl">🔍</div>
            <p className="text-sm text-muted-foreground">{t("marche_emptyState")}</p>
            {(q || cat || condition !== "all") && (
              <button
                onClick={() => {
                  setQ("");
                  setCat(null);
                  setCondition("all");
                }}
                className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary"
              >
                {t("marche_resetFilters")}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-2">
            {searching && (
              <div className="col-span-full space-y-2.5">
                <p className="text-[11px] text-muted-foreground">{v2("sr_all_found")}</p>
                {searchRows.map((r) => <CatalogResultCard key={r.product_id} row={r} />)}
                {search.hasNextPage && (
                  <button onClick={() => search.fetchNextPage()} disabled={search.isFetchingNextPage} className="w-full rounded-xl border border-border py-2 text-xs font-semibold">
                    {v2("sr_load_more")}
                  </button>
                )}
              </div>
            )}
            {filteredProducts.map((p: any, i: number) => (
              <motion.div key={p.id} custom={i} initial="hidden" animate="show" variants={fadeUp}>
                <ProductCard product={p} rating={p.shops ? shopRatings.data?.get(p.shops.id) : undefined} sponsored={rechercheBoostIds.has(p.id)} />
              </motion.div>
            ))}
          </div>
        )}

        {!loading && !searching && hasNextPage && (
          <div ref={sentinelRef} className="flex justify-center py-4">
            {isFetchingNextPage && <Loader2 size={18} className="animate-spin text-primary" />}
          </div>
        )}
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
    </AppShell>
  );
}

const ICONS: Record<string, ComponentType<{ size?: number }>> = {
  Shirt, Smartphone, Utensils, Sparkles, Sofa, Wrench, LayoutGrid, Package, Flame, Hammer, Car, Sprout, HeartPulse,
};

function CategoryChip({ icon, label, active, onClick }: { icon: string; label: string; active: boolean; onClick: () => void }) {
  const Icon = ICONS[icon] ?? Package;
  return (
    <button type="button" onClick={onClick} className="flex shrink-0 snap-start flex-col items-center gap-1.5">
      <span className={cn("grid h-14 w-14 place-items-center rounded-full transition-colors", active ? "gold-gradient" : "bg-card border border-border")}>
        <Icon size={22} />
      </span>
      <span className={cn("text-[11px] font-medium", active ? "text-primary" : "text-muted-foreground")}>{label}</span>
    </button>
  );
}

function TextPost({ post }: { post: any }) {
  const { session } = useAuth();
  const { t } = useApp();
  const { data: likesData = [] } = useLikes(undefined, post.id);
  const toggleLike = useToggleLike();
  const liked = !!session && likesData.some((l: any) => l.user_id === session.user.id);
  const author = post.profiles;
  const [showComments, setShowComments] = useState(false);
  const [showGuestPrompt, setShowGuestPrompt] = useState(false);
  const [showReportDialog, setShowReportDialog] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [burst, setBurst] = useState(false);
  const { data: postComments = [] } = useComments(undefined, post.id);

  function handleLike() {
    if (!session) return setShowGuestPrompt(true);
    hapticLight();
    toggleLike.mutate({ postId: post.id, liked });
  }

  function handleDoubleTapImage() {
    if (!session) return setShowGuestPrompt(true);
    if (!liked) {
      hapticLight();
      toggleLike.mutate({ postId: post.id, liked });
    }
    setBurst(true);
    setTimeout(() => setBurst(false), 700);
  }

  async function handleShare() {
    const url = `${window.location.origin}/`;
    await shareContent({ title: "DabbyMarket", text: post.text, url }, t);
  }

  return (
    <article className="overflow-hidden rounded-2xl border border-border bg-card">
      {/* En-tête */}
      <div className="flex items-center gap-2 px-3 py-2.5">
        <Link to={`/profil/${author?.id}`} className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-accent text-base">
          {author?.avatar_url ? <img src={author.avatar_url} alt="" className="h-full w-full object-cover" /> : "👤"}
        </Link>
        <Link to={`/profil/${author?.id}`} className="min-w-0 flex-1">
          <span className="truncate text-sm font-semibold">{author?.name ?? "DabbyMarket"}</span>
        </Link>
        {session?.user?.id !== author?.id && (
          <button
            onClick={() => (session ? setShowReportDialog(true) : setShowGuestPrompt(true))}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted-foreground"
            aria-label={t("report_title")}
          >
            <Flag size={14} />
          </button>
        )}
      </div>

      {/* Image — proportions naturelles conservées, jamais recadrée de force */}
      {post.image_url && (
        <div className="relative w-full bg-accent" onDoubleClick={handleDoubleTapImage}>
          <button type="button" onClick={() => setLightboxOpen(true)} className="block w-full" aria-label={t("marche_viewImage")}>
            <img src={post.image_url} alt="" className="h-auto max-h-[36rem] w-full object-cover" />
          </button>
          {burst && (
            <motion.div
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1.15, opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35 }}
              className="pointer-events-none absolute inset-0 grid place-items-center"
            >
              <Heart size={88} className="fill-white text-white drop-shadow-lg" />
            </motion.div>
          )}
        </div>
      )}

      {/* Barre d'actions */}
      <div className="flex items-center gap-4 px-3 pt-2.5 text-foreground">
        <button onClick={handleLike} aria-label={t("produit_likeIdle")}>
          <Heart size={24} fill={liked ? "currentColor" : "none"} className={cn(liked && "text-destructive", liked && "animate-pop")} />
        </button>
        <button onClick={() => setShowComments(true)} aria-label={t("comments_title")}>
          <MessageCircle size={24} />
        </button>
        <button onClick={handleShare} aria-label={t("produit_share")}>
          <Share2 size={24} />
        </button>
      </div>

      {/* Compteur de coups de cœur */}
      {likesData.length > 0 && (
        <p className="px-3 pt-1.5 text-sm font-semibold">
          {likesData.length} {t("marche_likesLabel")}
        </p>
      )}

      {/* Légende — typographie raffinée, sans répéter le nom déjà visible dans l'en-tête */}
      {post.text && (
        <p className="px-3 pb-1 pt-1.5 text-[15px] text-foreground/90">
          <HashtagText text={post.text} className="font-caption" />
        </p>
      )}

      {/* Lien vers les commentaires */}
      <button onClick={() => setShowComments(true)} className="px-3 pb-3 text-left text-xs text-muted-foreground">
        {postComments.length > 0 ? `${t("marche_viewComments")} (${postComments.length})` : t("comments_empty")}
      </button>

      {lightboxOpen && post.image_url && (
        <ImageLightbox
          src={post.image_url}
          onClose={() => setLightboxOpen(false)}
          caption={post.text}
          authorName={author?.name}
          likesCount={likesData.length}
          commentsCount={postComments.length}
          onOpenComments={() => {
            setLightboxOpen(false);
            setShowComments(true);
          }}
        />
      )}
      {showComments && <CommentSheet postId={post.id} onClose={() => setShowComments(false)} />}
      <GuestPrompt open={showGuestPrompt} onClose={() => setShowGuestPrompt(false)} />
      <ReportDialog open={showReportDialog} onClose={() => setShowReportDialog(false)} targetType="post" targetId={post.id} />
    </article>
  );
      }
