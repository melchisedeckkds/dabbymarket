// DabbyMarket 2.0 — pages Explorer (Produits / Services / Offres / Boutiques / Autres) : lecture serveur
// via `explore_items`, `explore_neighborhoods`, `explore_sponsored` (migration 0028) et mesure fiable
// des impressions/ouvertures des éléments sponsorisés (migration 0029, `record_visibility_event`).
import { useEffect, useRef } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { useApp } from "./app-store";

export type ExploreKind = "product" | "service" | "offer" | "shop" | "other";
export const EXPLORE_KINDS: ExploreKind[] = ["product", "service", "offer", "shop", "other"];
export type ExploreSort = "recent" | "available" | "price_asc" | "price_desc" | "ending_soon" | "name" | "rating";

/** Tris proposés par format : on n'affiche que ce qui a un sens pour la catégorie. */
export const SORTS_BY_KIND: Record<ExploreKind, ExploreSort[]> = {
  product: ["recent", "available", "price_asc", "price_desc"],
  service: ["recent", "price_asc", "price_desc"],
  offer: ["ending_soon", "recent", "price_asc", "price_desc"],
  shop: ["recent", "rating", "name"],
  other: ["recent"],
};

export type ExploreFilters = {
  q: string; category: string | null; neighborhood: string | null; condition: string | null;
  minPrice: number | null; maxPrice: number | null; availableOnly: boolean; verifiedOnly: boolean; sort: ExploreSort;
};
export const DEFAULT_FILTERS = (kind: ExploreKind): ExploreFilters => ({
  q: "", category: null, neighborhood: null, condition: null, minPrice: null, maxPrice: null,
  availableOnly: false, verifiedOnly: false, sort: SORTS_BY_KIND[kind][0],
});

export type ExploreItem = {
  kind: ExploreKind; id: string; sponsored?: boolean; created_at: string;
  name?: string; price_xaf?: number; image?: string | null; condition?: string; category?: string | null;
  status?: string; confirmed_at?: string | null; sale_unit?: string | null; sale_conditions?: string;
  shop_id?: string; shop_name?: string; verified?: boolean; neighborhood?: string | null; city?: string | null;
  negotiable?: boolean; expires_at?: string; seller_name?: string | null;
  logo_url?: string | null; description?: string; avg_rating?: number | null; ratings_count?: number; product_count?: number;
  text?: string; image_url?: string | null; author_id?: string; author_name?: string | null; author_avatar?: string | null;
  like_count?: number; comment_count?: number;
};

const PAGE = 20;

export function useExploreItems(kind: ExploreKind, f: ExploreFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: ["explore", kind, f], enabled,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await supabase.rpc("explore_items", {
        p_kind: kind, p_q: f.q.trim() || null, p_category: f.category, p_neighborhood: f.neighborhood, p_condition: f.condition,
        p_min_price: f.minPrice, p_max_price: f.maxPrice, p_available_only: f.availableOnly, p_verified_only: f.verifiedOnly,
        p_sort: f.sort, p_limit: PAGE, p_offset: pageParam,
      });
      if (error) throw error;
      return (data ?? []) as ExploreItem[];
    },
    getNextPageParam: (last, all) => (last.length < PAGE ? undefined : all.reduce((n, p) => n + p.length, 0)),
    staleTime: 30_000,
  });
}

/** Vue « Tous » : flux mélangé (migration 0030). Chaque page ramène quelques éléments de chaque type, intercalés. */
export function useExploreAll(f: ExploreFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: ["explore-all", f], enabled,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await supabase.rpc("explore_all", {
        p_q: f.q.trim() || null, p_category: f.category, p_neighborhood: f.neighborhood, p_condition: f.condition,
        p_min_price: f.minPrice, p_max_price: f.maxPrice, p_available_only: f.availableOnly, p_verified_only: f.verifiedOnly,
        p_sort: f.sort, p_page: pageParam, p_per: 4,
      });
      if (error) throw error;
      return (data ?? []) as ExploreItem[];
    },
    getNextPageParam: (last, all) => (last.length === 0 || all.length >= 200 ? undefined : all.length),
    staleTime: 30_000,
  });
}

export function useExploreNeighborhoods(kind: ExploreKind) {
  return useQuery({
    queryKey: ["explore-neighborhoods", kind],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("explore_neighborhoods", { p_kind: kind });
      if (error) throw error;
      return ((data ?? []) as any[]).map((r) => (typeof r === "string" ? r : r.neighborhood ?? r.explore_neighborhoods ?? Object.values(r)[0])) as string[];
    },
    staleTime: 300_000,
  });
}

export function useExploreSponsored(kind: ExploreKind, q: string, category: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["explore-sponsored", kind, q, category],
    enabled: enabled && (kind === "product" || kind === "shop"),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("explore_sponsored", { p_kind: kind, p_q: q.trim() || null, p_category: category });
      if (error) throw error;
      return (data ?? []) as ExploreItem[];
    },
    staleTime: 60_000,
  });
}

// --- Mesure de visibilité ---------------------------------------------------------------------
function clientId(): string {
  try {
    let id = localStorage.getItem("dm_vis_client");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("dm_vis_client", id); }
    return id;
  } catch { return "anon"; }
}
export type VisSurface = "feed_rail" | "explore" | "search" | "map" | "home";
export function recordVisibility(targetType: "product" | "shop", targetId: string, event: "impression" | "open", surface: VisSurface) {
  // Silencieux : la mesure ne doit jamais gêner l'utilisateur.
  void supabase.rpc("record_visibility_event", { p_target_type: targetType, p_target_id: targetId, p_event: event, p_surface: surface, p_client: clientId() }).then(() => {}, () => {});
}

/** Une impression n'est comptée que si l'élément est réellement visible ≥ 1 s (≥ 60 % à l'écran). */
export function useImpression(ref: React.RefObject<HTMLElement | null>, targetType: "product" | "shop", targetId: string, surface: VisSurface, active: boolean) {
  const sent = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!active || !el || sent.current || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !sent.current) {
        timer = setTimeout(() => { sent.current = true; recordVisibility(targetType, targetId, "impression", surface); io.disconnect(); }, 1000);
      } else if (timer) { clearTimeout(timer); timer = undefined; }
    }, { threshold: 0.6 });
    io.observe(el);
    return () => { io.disconnect(); if (timer) clearTimeout(timer); };
  }, [ref, targetType, targetId, surface, active]);
}

// --- Textes ------------------------------------------------------------------------------------
const fr = {
  ex_all: "Tous", ex_product: "Produits", ex_service: "Services", ex_offer: "Offres", ex_shop: "Boutiques", ex_other: "Autres",
  ex_filters: "Filtres", ex_apply: "Appliquer", ex_reset: "Réinitialiser", ex_sort: "Trier par",
  ex_sort_recent: "Plus récents", ex_sort_available: "Disponibles d'abord", ex_sort_price_asc: "Prix croissant", ex_sort_price_desc: "Prix décroissant",
  ex_sort_ending_soon: "Se termine bientôt", ex_sort_name: "Nom (A–Z)", ex_sort_rating: "Mieux notées",
  ex_neighborhood: "Quartier", ex_anyNeighborhood: "Tous les quartiers", ex_condition: "État", ex_new: "Neuf", ex_used: "Occasion",
  ex_price: "Prix (FCFA)", ex_min: "Min", ex_max: "Max", ex_availableOnly: "Disponibles maintenant uniquement", ex_verifiedOnly: "Boutiques vérifiées uniquement",
  ex_category: "Catégorie", ex_anyCategory: "Toutes",
  ex_empty: "Aucun résultat pour ces critères.", ex_emptyOffers: "Aucune offre en cours pour le moment.", ex_emptyOther: "Aucune publication pour le moment.",
  ex_error: "Impossible de charger les résultats.", ex_retry: "Réessayer", ex_more: "Voir plus", ex_end: "Fin des résultats.",
  ex_sponsored: "Sponsorisé", ex_priceOnRequest: "Prix à confirmer", ex_perUnit: "par", ex_negotiable: "Négociable",
  ex_available: "Disponible", ex_unavailable: "Épuisé", ex_toConfirm: "À confirmer",
  ex_articles: "articles", ex_article: "article", ex_noRating: "Pas encore noté", ex_verified: "Vérifiée",
  ex_endsIn: "Se termine dans", ex_expired: "Terminée", ex_hours: "h", ex_days: "j", ex_minutes: "min",
  ex_viewShop: "Voir la boutique", ex_viewOffer: "Voir l'offre", ex_newBadge: "Nouveau", ex_f_sort: "Trier", ex_f_category: "Catégorie", ex_f_where: "Quartier", ex_f_state: "État", ex_f_price: "Prix (FCFA)", ex_f_stock: "Disponibilité", ex_f_trust: "Confiance", ex_appliesTo: "S'applique à :", ex_hintAll: "Un filtre actif masque les types de contenu auxquels il ne peut pas s'appliquer.", ex_noFilterOther: "Les publications n'ont pas de filtre : utilisez la recherche.", ex_showResults: "Voir les résultats", ex_clearAll: "Tout effacer", ex_availableNow: "Disponible maintenant", ex_verifiedShops: "Boutiques vérifiées", ex_allCats: "Toutes", ex_activeFilters: "Filtres actifs", ex_sort_recent_all: "Récents", ex_likes: "J'aime", ex_comments: "commentaires",
};
const en: typeof fr = {
  ex_all: "All", ex_product: "Products", ex_service: "Services", ex_offer: "Offers", ex_shop: "Shops", ex_other: "Other",
  ex_filters: "Filters", ex_apply: "Apply", ex_reset: "Reset", ex_sort: "Sort by",
  ex_sort_recent: "Most recent", ex_sort_available: "Available first", ex_sort_price_asc: "Price: low to high", ex_sort_price_desc: "Price: high to low",
  ex_sort_ending_soon: "Ending soon", ex_sort_name: "Name (A–Z)", ex_sort_rating: "Top rated",
  ex_neighborhood: "Neighbourhood", ex_anyNeighborhood: "All neighbourhoods", ex_condition: "Condition", ex_new: "New", ex_used: "Used",
  ex_price: "Price (XAF)", ex_min: "Min", ex_max: "Max", ex_availableOnly: "Available now only", ex_verifiedOnly: "Verified shops only",
  ex_category: "Category", ex_anyCategory: "All",
  ex_empty: "No results for these criteria.", ex_emptyOffers: "No offers right now.", ex_emptyOther: "No posts yet.",
  ex_error: "Could not load results.", ex_retry: "Retry", ex_more: "Load more", ex_end: "End of results.",
  ex_sponsored: "Sponsored", ex_priceOnRequest: "Price to confirm", ex_perUnit: "per", ex_negotiable: "Negotiable",
  ex_available: "Available", ex_unavailable: "Sold out", ex_toConfirm: "To confirm",
  ex_articles: "items", ex_article: "item", ex_noRating: "Not rated yet", ex_verified: "Verified",
  ex_endsIn: "Ends in", ex_expired: "Ended", ex_hours: "h", ex_days: "d", ex_minutes: "min",
  ex_viewShop: "View shop", ex_viewOffer: "View offer", ex_newBadge: "New", ex_f_sort: "Sort", ex_f_category: "Category", ex_f_where: "Neighbourhood", ex_f_state: "Condition", ex_f_price: "Price (XAF)", ex_f_stock: "Availability", ex_f_trust: "Trust", ex_appliesTo: "Applies to:", ex_hintAll: "An active filter hides the content types it cannot apply to.", ex_noFilterOther: "Posts have no filters: use search.", ex_showResults: "Show results", ex_clearAll: "Clear all", ex_availableNow: "Available now", ex_verifiedShops: "Verified shops", ex_allCats: "All", ex_activeFilters: "Active filters", ex_sort_recent_all: "Recent", ex_likes: "Likes", ex_comments: "comments",
};
export type ExKey = keyof typeof fr;
export function useExT() {
  const { lang } = useApp();
  return (key: ExKey): string => (lang === "en" ? en[key] : fr[key]) ?? fr[key] ?? key;
}
