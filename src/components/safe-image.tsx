import { useState } from "react";
import { ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Image qui ne casse jamais la mise en page : URL absente, invalide ou en échec de chargement
 * ⇒ pastille neutre avec icône (aucune icône « image brisée » du navigateur).
 */
export function SafeImage({ src, alt = "", className, fallback }: { src?: string | null; alt?: string; className?: string; fallback?: React.ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return <span className={cn("grid place-items-center bg-accent text-muted-foreground", className)} role={alt ? "img" : undefined} aria-label={alt || undefined}>{fallback ?? <ImageOff size={18} />}</span>;
  }
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className={cn("object-cover", className)} />;
}
