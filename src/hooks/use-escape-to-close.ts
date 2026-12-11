import { useEffect, useRef } from "react";

/**
 * Ferme une fenêtre superposée (modale, bottom sheet, menu) :
 *  - touche Échap sur ordinateur ;
 *  - bouton « Retour » d'Android / du navigateur : une entrée d'historique est ajoutée à l'ouverture,
 *    et le retour ferme la fenêtre au lieu de quitter la page. Si la fenêtre se ferme autrement
 *    (croix, fond, navigation par lien), l'entrée est retirée seulement quand elle est encore au sommet.
 */
export function useEscapeToClose(active: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    function handler(e: KeyboardEvent) {
      if (e.key === "Escape") closeRef.current();
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const marker = `dm-sheet-${Math.random().toString(36).slice(2)}`;
    const prev = window.history.state ?? {};
    window.history.pushState({ ...prev, idx: (typeof prev.idx === "number" ? prev.idx : 0) + 1, dmSheet: marker }, "");
    let poppedByBack = false;
    function onPop() { poppedByBack = true; closeRef.current(); }
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (!poppedByBack && window.history.state?.dmSheet === marker) window.history.back();
    };
  }, [active]);
}
