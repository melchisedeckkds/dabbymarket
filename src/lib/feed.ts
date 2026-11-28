// DabbyMarket 2.0 — fil « Tous » : lecture serveur (RPC `feed_posts`, `feed_rails`, migration 0027).
// Le frontend ne construit plus le fil lui-même : il reçoit des blocs typés, paginés.
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";

export type FeedMode = "recent" | "relevant";
export type FeedPostType = "social" | "shop_new" | "products_new";

export type FeedShop = {
  id: string; name: string; logo_url: string | null; category: string | null;
  neighborhood: string | null; city: string | null; verified: boolean; description: string;
};
export type FeedProduct = { id: string; name: string; price_xaf: number; image: string | null; condition: string };

export type FeedPost = {
  id: string; post_type: FeedPostType; created_at: string; text: string; image_url: string | null;
  payload: { count?: number; product_ids?: string[] };
  author_id: string; author_name: string | null; author_avatar: string | null;
  shop: FeedShop | null; products: FeedProduct[]; like_count: number; comment_count: number;
};

export type RailKey = "new_shops" | "new_products" | "sponsored_products";
export type FeedRailItem = {
  id: string; name: string; logo_url?: string | null; category?: string | null; neighborhood?: string | null;
  city?: string | null; verified?: boolean; price_xaf?: number; image?: string | null; shop_id?: string; shop_name?: string;
};
export type FeedRail = { key: RailKey; position: number; sponsored: boolean; items: FeedRailItem[] };

const PAGE = 12;
type Cursor = { before: string | null; offset: number };

export function useFeedPosts(mode: FeedMode, city?: string | null) {
  return useInfiniteQuery({
    queryKey: ["feed-posts", mode, city ?? null],
    initialPageParam: { before: null, offset: 0 } as Cursor,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await supabase.rpc("feed_posts", {
        p_mode: mode, p_limit: PAGE, p_offset: pageParam.offset, p_before: pageParam.before, p_city: city ?? null,
      });
      if (error) throw error;
      return (data ?? []) as FeedPost[];
    },
    getNextPageParam: (last, all): Cursor | undefined => {
      if (last.length < PAGE) return undefined;
      return mode === "recent"
        ? { before: last[last.length - 1].created_at, offset: 0 }
        : { before: null, offset: all.reduce((n, p) => n + p.length, 0) };
    },
    staleTime: 30_000,
  });
}

export function useFeedRails(city?: string | null) {
  return useQuery({
    queryKey: ["feed-rails", city ?? null],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("feed_rails", { p_city: city ?? null });
      if (error) throw error;
      return (data ?? []) as FeedRail[];
    },
    staleTime: 120_000,
  });
}
