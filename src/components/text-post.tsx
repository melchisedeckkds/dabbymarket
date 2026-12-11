import { useState } from "react";
import { Link } from "react-router-dom";
import { MessageCircle, Share2, Heart, Flag } from "lucide-react";
import { motion } from "framer-motion";
import { ImageLightbox } from "@/components/image-lightbox";
import { useToggleLike, useLikes, useComments } from "@/lib/queries";
import { CommentSheet } from "@/components/comment-sheet";
import { GuestPrompt } from "@/components/guest-prompt";
import { ReportDialog } from "@/components/report-dialog";
import { HashtagText } from "@/components/hashtag-text";
import { hapticLight } from "@/lib/haptics";
import { useAuth } from "@/lib/auth";
import { shareContent } from "@/lib/share";
import { useApp } from "@/lib/app-store";
import { cn } from "@/lib/utils";

export function TextPost({ post }: { post: any }) {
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
