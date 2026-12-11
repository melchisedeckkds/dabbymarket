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
import { SafeImage } from "./safe-image";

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

/**
 * Annonce générée automatiquement par la plateforme. Format compact adapté à l'événement :
 *  - nouvelle boutique : une ligne d'annonce (logo, nom, lieu) — aucune répétition de la fiche ;
 *  - 1 nouvel article : miniature carrée + nom + prix ;
 *  - plusieurs articles : petite bande de miniatures.
 * Les images utilisent <SafeImage> : jamais d'image cassée.
 */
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
  const products = post.products ?? [];
  const count = post.payload?.count ?? products.length;
  const single = !isShop && products.length === 1 ? products[0] : null;
  const target = single ? `/produit/${single.id}` : `/boutique/${shop.id}`;
  const cta = single ? f("feed_viewProduct") : isShop ? f("feed_discover") : f("feed_viewShop");

  return (
    <article className="rounded-2xl border border-border bg-card">
      <div className="flex items-center gap-3 p-3">
        <Link to={`/boutique/${shop.id}`} className="shrink-0">
          <SafeImage src={shop.logo_url} alt="" className="h-11 w-11 rounded-xl" fallback={<Store size={18} />} />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-sm font-semibold">
            <Link to={`/boutique/${shop.id}`} className="truncate">{shop.name}</Link>
            {shop.verified && <BadgeCheck size={14} className="shrink-0 text-primary" aria-label={f("feed_verified")} />}
          </p>
          <p className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
            <span>{isShop ? f("feed_newShop") : single ? f("feed_newProduct") : f("feed_newProducts")}</span>
            {place && <><span aria-hidden>·</span><MapPin size={10} className="shrink-0" /><span className="truncate">{place}</span></>}
            <span aria-hidden>·</span><span className="shrink-0">{ago(post.created_at, lang)}</span>
          </p>
        </div>
        <span title={f("feed_autoHint")} className="shrink-0 text-[10px] text-muted-foreground/70">{f("feed_auto")}</span>
      </div>

      {isShop && <p className="px-3 pb-3 text-[13px] text-foreground/90">{f("feed_newShopLine2")}</p>}

      {single && (
        <Link to={target} className="mx-3 mb-3 flex items-center gap-3 rounded-xl bg-accent/50 p-2">
          <SafeImage src={single.image} alt={single.name} className="h-16 w-16 shrink-0 rounded-lg" />
          <span className="min-w-0">
            <span className="line-clamp-2 text-sm font-semibold">{single.name}</span>
            <span className="text-sm font-bold text-primary">{single.price_xaf > 0 ? formatXAF(single.price_xaf) : f("feed_priceOnRequest")}</span>
          </span>
        </Link>
      )}

      {!isShop && !single && products.length > 1 && (
        <div className="mb-3 px-3">
          <p className="mb-1.5 text-[13px] font-semibold">{f("feed_newProductsMany", { n: count })}</p>
          <div className="flex snap-x-rail gap-2 overflow-x-auto no-scrollbar">
            {products.map((p) => (
              <Link key={p.id} to={`/produit/${p.id}`} className="w-24 shrink-0 snap-start">
                <SafeImage src={p.image} alt={p.name} className="aspect-square w-full rounded-lg" />
                <p className="mt-1 truncate text-[11px] font-semibold">{p.name}</p>
                <p className="text-[11px] font-bold text-primary">{p.price_xaf > 0 ? formatXAF(p.price_xaf) : f("feed_priceOnRequest")}</p>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center gap-4 border-t border-border/60 px-3 py-2">
        <button
          type="button"
          aria-label={t("produit_likeIdle")}
          onClick={() => { if (!session) return setGuest(true); hapticLight(); toggleLike.mutate({ postId: post.id, liked }); }}
          className="flex items-center gap-1 text-xs text-muted-foreground"
        >
          <Heart size={18} fill={liked ? "currentColor" : "none"} className={cn(liked && "text-destructive")} /> {likes.length || ""}
        </button>
        <button type="button" aria-label={t("comments_title")} onClick={() => setShowComments(true)} className="flex items-center gap-1 text-xs text-muted-foreground">
          <MessageCircle size={18} /> {comments.length || ""}
        </button>
        <button type="button" aria-label={t("produit_share")} className="text-muted-foreground" onClick={() => shareContent({ title: shop.name, text: shop.name, url: `${window.location.origin}${target}` }, t)}>
          <Share2 size={18} />
        </button>
        <span className="ml-auto flex items-center gap-2">
          <FollowButton shopId={shop.id} />
          <Link to={target} className="rounded-full gold-gradient px-3 py-1.5 text-xs font-bold">{cta}</Link>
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
            <SafeImage src={isShops ? it.logo_url : it.image} alt={it.name} className="aspect-square w-full" fallback={<Store size={22} />} />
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
