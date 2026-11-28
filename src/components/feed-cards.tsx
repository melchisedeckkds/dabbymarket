import { Link } from "react-router-dom";
import { useState } from "react";
import { BadgeCheck, Heart, MapPin, MessageCircle, Share2, Store } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useApp } from "@/lib/app-store";
import { useComments, useLikes, useToggleLike, useIsFollowing, useToggleFollow } from "@/lib/queries";
import { formatXAF } from "@/lib/availability";
import { shareContent } from "@/lib/share";
import { hapticLight } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { useFeedT } from "@/lib/feed-i18n";
import type { FeedPost, FeedRail } from "@/lib/feed";
import { CommentSheet } from "./comment-sheet";
import { GuestPrompt } from "./guest-prompt";
import { SponsoredBadge } from "./sponsored-badge";

function ago(iso: string, lang: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return lang === "en" ? `${Math.max(min, 1)} min` : `${Math.max(min, 1)} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} ${lang === "en" ? "d" : "j"}`;
}

function FollowButton({ shopId }: { shopId: string }) {
  const { session } = useAuth();
  const f = useFeedT();
  const [guest, setGuest] = useState(false);
  const { data: following = false } = useIsFollowing(shopId);
  const toggle = useToggleFollow(shopId);
  return (
    <>
      <button
        type="button"
        onClick={() => (session ? toggle.mutate(following) : setGuest(true))}
        className={cn("rounded-full border px-3 py-1.5 text-xs font-semibold", following ? "border-border text-muted-foreground" : "border-primary/50 bg-primary/10 text-primary")}
      >
        {following ? f("feed_following") : f("feed_follow")}
      </button>
      <GuestPrompt open={guest} onClose={() => setGuest(false)} />
    </>
  );
}

/** Annonce générée automatiquement par la plateforme (nouvelle boutique, nouveaux articles). Données = fiche réelle. */
export function AutoPostCard({ post }: { post: FeedPost }) {
  const { session } = useAuth();
  const { t, lang } = useApp();
  const f = useFeedT();
  const shop = post.shop;
  const { data: likes = [] } = useLikes(undefined, post.id);
  const { data: comments = [] } = useComments(undefined, post.id);
  const toggleLike = useToggleLike();
  const [showComments, setShowComments] = useState(false);
  const [guest, setGuest] = useState(false);
  if (!shop) return null;
  const liked = !!session && likes.some((l: any) => l.user_id === session.user.id);
  const place = [shop.neighborhood, shop.city].filter(Boolean).join(", ");
  const isShop = post.post_type === "shop_new";
  const count = post.payload?.count ?? post.products.length;

  return (
    <article className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <Link to={`/boutique/${shop.id}`} className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-accent">
          {shop.logo_url ? <img src={shop.logo_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Store size={18} />}
        </Link>
        <div className="min-w-0 flex-1">
          <Link to={`/boutique/${shop.id}`} className="flex items-center gap-1 text-sm font-semibold">
            <span className="truncate">{shop.name}</span>
            {shop.verified && <BadgeCheck size={14} className="shrink-0 text-primary" aria-label={f("feed_verified")} />}
          </Link>
          <p className="truncate text-[11px] text-muted-foreground">
            {isShop ? f("feed_newShop") : f("feed_newProducts")} · {ago(post.created_at, lang)}
          </p>
        </div>
        <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">{f("feed_auto")}</span>
      </div>

      <div className="px-3 pb-2">
        {isShop ? (
          <>
            <h3 className="text-[15px] font-bold">{shop.name} {f("feed_newShopLine")}</h3>
            <div className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
              {shop.category && <p>{shop.category}</p>}
              <p className="flex items-center gap-1"><MapPin size={12} /> {place || f("feed_notProvided")}</p>
            </div>
            {shop.description && <p className="mt-2 text-sm text-foreground/90">{shop.description}</p>}
          </>
        ) : (
          <>
            <h3 className="text-[15px] font-bold">{count === 1 ? f("feed_newProductsOne") : f("feed_newProductsMany", { n: count })}</h3>
            <div className="mt-2 flex snap-x-rail gap-2 overflow-x-auto no-scrollbar">
              {post.products.map((p) => (
                <Link key={p.id} to={`/produit/${p.id}`} className="w-28 shrink-0 snap-start overflow-hidden rounded-xl border border-border">
                  <div className="aspect-square bg-accent">{p.image && <img src={p.image} alt={p.name} loading="lazy" className="h-full w-full object-cover" />}</div>
                  <div className="p-1.5">
                    <p className="truncate text-[11px] font-semibold">{p.name}</p>
                    <p className="text-[11px] font-bold text-primary">{p.price_xaf > 0 ? formatXAF(p.price_xaf) : f("feed_priceOnRequest")}</p>
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-4 border-t border-border/60 px-3 py-2.5">
        <button
          type="button"
          aria-label={t("produit_likeIdle")}
          onClick={() => { if (!session) return setGuest(true); hapticLight(); toggleLike.mutate({ postId: post.id, liked }); }}
          className="flex items-center gap-1 text-xs"
        >
          <Heart size={20} fill={liked ? "currentColor" : "none"} className={cn(liked && "text-destructive")} /> {likes.length || ""}
        </button>
        <button type="button" aria-label={t("comments_title")} onClick={() => setShowComments(true)} className="flex items-center gap-1 text-xs">
          <MessageCircle size={20} /> {comments.length || ""}
        </button>
        <button type="button" aria-label={t("produit_share")} onClick={() => shareContent({ title: shop.name, text: shop.name, url: `${window.location.origin}/boutique/${shop.id}` }, t)}>
          <Share2 size={20} />
        </button>
        <span className="ml-auto flex items-center gap-2">
          <FollowButton shopId={shop.id} />
          <Link to={`/boutique/${shop.id}`} className="rounded-full gold-gradient px-3 py-1.5 text-xs font-bold">{f("feed_viewShop")}</Link>
        </span>
      </div>
      {showComments && <CommentSheet postId={post.id} onClose={() => setShowComments(false)} />}
      <GuestPrompt open={guest} onClose={() => setGuest(false)} />
    </article>
  );
}

/** Rail horizontal de découverte. Un rail sponsorisé porte toujours la mention « Sponsorisé ». */
export function FeedRailSection({ rail }: { rail: FeedRail }) {
  const f = useFeedT();
  const isShops = rail.key === "new_shops";
  return (
    <section className={cn("rounded-2xl border p-3", rail.sponsored ? "border-primary/40 bg-primary/5" : "border-border bg-card/50")}>
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold">{f(`rail_${rail.key}` as "rail_new_shops")}</h2>
          <p className="text-[11px] text-muted-foreground">{f(`rail_${rail.key}_sub` as "rail_new_shops_sub")}</p>
        </div>
        {rail.sponsored && <SponsoredBadge />}
      </div>
      <div className="flex snap-x-rail gap-3 overflow-x-auto pb-1 no-scrollbar">
        {rail.items.map((it) => (
          <Link key={it.id} to={isShops ? `/boutique/${it.id}` : `/produit/${it.id}`} className="w-32 shrink-0 snap-start overflow-hidden rounded-xl border border-border bg-card">
            <div className="grid aspect-square place-items-center bg-accent">
              {(isShops ? it.logo_url : it.image)
                ? <img src={(isShops ? it.logo_url : it.image) as string} alt={it.name} loading="lazy" className="h-full w-full object-cover" />
                : <Store size={22} className="text-muted-foreground" />}
            </div>
            <div className="p-2">
              <p className="flex items-center gap-1 truncate text-xs font-semibold">{it.name}{it.verified && <BadgeCheck size={11} className="shrink-0 text-primary" />}</p>
              <p className="truncate text-[10px] text-muted-foreground">{isShops ? (it.neighborhood ?? it.category ?? "") : (it.shop_name ?? "")}</p>
              {!isShops && it.price_xaf !== undefined && <p className="text-[11px] font-bold text-primary">{it.price_xaf > 0 ? formatXAF(it.price_xaf) : f("feed_priceOnRequest")}</p>}
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
