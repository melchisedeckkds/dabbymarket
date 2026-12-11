// DabbyMarket 2.0 — textes FR/EN du fil « Tous » (annonces automatiques, rails, tri).
import { useCallback } from "react";
import { useApp } from "./app-store";

const fr = {
  feed_forYou: "Pour vous",
  feed_recent: "Récent",
  feed_auto: "Automatique",
  feed_newShop: "Nouvelle boutique",
  feed_newShopLine: "vient de rejoindre DabbyMarket.",
  feed_newProducts: "Nouveaux articles",
  feed_newProductsOne: "1 nouvel article vient d'arriver",
  feed_newProductsMany: "{n} nouveaux articles viennent d'arriver",
  feed_viewShop: "Voir la boutique",
  feed_follow: "Suivre",
  feed_following: "Suivie",
  feed_verified: "Vérifiée",
  feed_notProvided: "Non communiqué",
  feed_priceOnRequest: "Prix à confirmer",
  rail_new_shops: "Nouveaux commerces",
  rail_new_shops_sub: "Boutiques récemment arrivées sur DabbyMarket",
  rail_new_products: "Nouveautés",
  rail_new_products_sub: "Articles récemment ajoutés au catalogue",
  rail_sponsored_products: "Sélection sponsorisée",
  rail_sponsored_products_sub: "Articles mis en avant par leurs boutiques",
  feed_loadError: "Impossible de charger le fil. Vérifiez votre connexion.",
  feed_retry: "Réessayer",
  feed_end: "Vous avez tout vu pour le moment.",
  feed_newProduct: "Nouvel article",
  feed_viewProduct: "Voir l'article",
  feed_discover: "Découvrir",
  feed_autoHint: "Publication générée automatiquement",
  feed_newShopLine2: "Une nouvelle boutique rejoint DabbyMarket. Découvrez ses articles et contactez directement le commerçant.",
};
const en: typeof fr = {
  feed_forYou: "For you",
  feed_recent: "Recent",
  feed_auto: "Automatic",
  feed_newShop: "New shop",
  feed_newShopLine: "just joined DabbyMarket.",
  feed_newProducts: "New items",
  feed_newProductsOne: "1 new item just arrived",
  feed_newProductsMany: "{n} new items just arrived",
  feed_viewShop: "View shop",
  feed_follow: "Follow",
  feed_following: "Following",
  feed_verified: "Verified",
  feed_notProvided: "Not provided",
  feed_priceOnRequest: "Price to confirm",
  rail_new_shops: "New businesses",
  rail_new_shops_sub: "Shops recently added to DabbyMarket",
  rail_new_products: "What's new",
  rail_new_products_sub: "Items recently added to the catalogue",
  rail_sponsored_products: "Sponsored selection",
  rail_sponsored_products_sub: "Items promoted by their shops",
  feed_loadError: "Could not load the feed. Check your connection.",
  feed_retry: "Retry",
  feed_end: "You're all caught up.",
  feed_newProduct: "New item",
  feed_viewProduct: "View item",
  feed_discover: "Discover",
  feed_autoHint: "Automatically generated post",
  feed_newShopLine2: "A new shop joins DabbyMarket. Browse its items and contact the seller directly.",
};

export type FeedKey = keyof typeof fr;

export function useFeedT() {
  const { lang } = useApp();
  return useCallback(
    (key: FeedKey, vars?: Record<string, string | number>): string => {
      let s: string = (lang === "en" ? en[key] : fr[key]) ?? fr[key] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
      return s;
    },
    [lang],
  );
}
