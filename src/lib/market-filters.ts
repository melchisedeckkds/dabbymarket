// DabbyMarket 2.0 — filtre COMMUN à toutes les vues du Marché (Tous, Produits, Services, Offres, Boutiques, Autres).
// L'état vit dans l'adresse (?cat=…&tri=…) : le bouton retour, le rechargement et le partage de lien le conservent.
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { SORTS_BY_KIND, type ExploreFilters, type ExploreKind, type ExploreSort } from "./explore";

export type MarketView = ExploreKind | "all";

/** Tris proposés pour la vue « Tous » (communs à tous les types). */
export const SORTS_ALL: ExploreSort[] = ["recent", "price_asc", "price_desc"];
export const sortsFor = (v: MarketView): ExploreSort[] => (v === "all" ? SORTS_ALL : SORTS_BY_KIND[v]);

export type FilterKey = "sort" | "category" | "neighborhood" | "condition" | "price" | "available" | "verified";

/** Quels filtres ont un sens pour quelle vue (le reste est affiché grisé, avec la raison). */
export const APPLIES: Record<FilterKey, MarketView[]> = {
  sort: ["all", "product", "service", "offer", "shop", "other"],
  category: ["all", "product", "offer", "shop"],
  neighborhood: ["all", "product", "service", "offer", "shop"],
  condition: ["all", "product", "offer"],
  price: ["all", "product", "service", "offer"],
  available: ["all", "product"],
  verified: ["all", "product", "service", "shop"],
};
export const applies = (key: FilterKey, v: MarketView) => APPLIES[key].includes(v);

const num = (v: string | null) => { if (!v) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null; };

export type MarketFilters = Omit<ExploreFilters, "q">;

export function useMarketFilters(view: MarketView) {
  const [sp, setSp] = useSearchParams();
  const raw = useMemo<MarketFilters>(() => {
    const c = sp.get("cond");
    const sort = sp.get("tri") as ExploreSort | null;
    return {
      category: sp.get("cat"), neighborhood: sp.get("hood"),
      condition: c === "neuf" ? "Neuf" : c === "occasion" ? "Occasion" : null,
      minPrice: num(sp.get("min")), maxPrice: num(sp.get("max")),
      availableOnly: sp.get("dispo") === "1", verifiedOnly: sp.get("verif") === "1",
      sort: sort ?? "recent",
    };
  }, [sp]);

  /** Filtres EFFECTIFS pour la vue : ceux qui ne s'y appliquent pas sont neutralisés (mais conservés dans l'adresse). */
  const filters = useMemo<MarketFilters>(() => ({
    category: applies("category", view) ? raw.category : null,
    neighborhood: applies("neighborhood", view) ? raw.neighborhood : null,
    condition: applies("condition", view) ? raw.condition : null,
    minPrice: applies("price", view) ? raw.minPrice : null,
    maxPrice: applies("price", view) ? raw.maxPrice : null,
    availableOnly: applies("available", view) && raw.availableOnly,
    verifiedOnly: applies("verified", view) && raw.verifiedOnly,
    sort: sortsFor(view).includes(raw.sort) ? raw.sort : sortsFor(view)[0],
  }), [raw, view]);

  const set = useCallback((patch: Partial<MarketFilters>) => {
    setSp((prev) => {
      const n = new URLSearchParams(prev);
      const put = (k: string, v: string | null) => (v === null || v === "" ? n.delete(k) : n.set(k, v));
      if ("category" in patch) put("cat", patch.category ?? null);
      if ("neighborhood" in patch) put("hood", patch.neighborhood ?? null);
      if ("condition" in patch) put("cond", patch.condition ? patch.condition.toLowerCase() : null);
      if ("minPrice" in patch) put("min", patch.minPrice != null ? String(patch.minPrice) : null);
      if ("maxPrice" in patch) put("max", patch.maxPrice != null ? String(patch.maxPrice) : null);
      if ("availableOnly" in patch) put("dispo", patch.availableOnly ? "1" : null);
      if ("verifiedOnly" in patch) put("verif", patch.verifiedOnly ? "1" : null);
      if ("sort" in patch) put("tri", patch.sort && patch.sort !== "recent" ? patch.sort : null);
      return n;
    }, { replace: true });
  }, [setSp]);

  const reset = useCallback(() => {
    setSp((prev) => { const n = new URLSearchParams(prev); for (const k of ["cat", "hood", "cond", "min", "max", "dispo", "verif", "tri"]) n.delete(k); return n; }, { replace: true });
  }, [setSp]);

  // Nombre de filtres actifs pour la vue courante (le tri par défaut ne compte pas).
  const activeCount = [filters.category, filters.neighborhood, filters.condition, filters.minPrice, filters.maxPrice].filter((v) => v != null).length
    + (filters.availableOnly ? 1 : 0) + (filters.verifiedOnly ? 1 : 0) + (filters.sort !== sortsFor(view)[0] ? 1 : 0);

  return { filters, raw, set, reset, activeCount };
}
