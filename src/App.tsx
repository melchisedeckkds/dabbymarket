import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, lazy, Suspense } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AuthProvider, useAuth } from "@/lib/auth";
import { AppProvider } from "@/lib/app-store";
import { Toaster } from "@/components/ui/sonner";
import { NotificationWatcher } from "@/components/notification-center";
import { LaGueriteChat } from "@/components/la-guerite-chat";
import { OfflineBanner } from "@/components/offline-banner";
import { OnboardingTour } from "@/components/onboarding-tour";
import { SplashScreen } from "@/components/splash-screen";
import { RatingPrompts } from "@/components/rating-prompts";
import { InstallPrompt } from "@/components/install-prompt";
import { EngagementPopups } from "@/components/engagement-popups";
import { registerPwa } from "@/lib/pwa";
import { refreshPushRegistration, trackNotificationOpen } from "@/lib/push";

// Chaque page est chargée à la demande (code-splitting) : le navigateur ne
// télécharge que le code de l'écran réellement visité, ce qui accélère
// nettement le premier chargement sur connexion lente.
const AuthPage = lazy(() => import("@/pages/Auth"));
const MarchePage = lazy(() => import("@/pages/Marche"));
const CartePage = lazy(() => import("@/pages/Carte"));
const AgentCartePage = lazy(() => import("@/pages/AgentCarte"));
const BoutiquePage = lazy(() => import("@/pages/Boutique"));
const SantePage = lazy(() => import("@/pages/Sante"));
const SanteDossierPage = lazy(() => import("@/pages/SanteDossier"));
const ProduitPage = lazy(() => import("@/pages/Produit"));
const CreerBoutiquePage = lazy(() => import("@/pages/CreerBoutique"));
const PublierPage = lazy(() => import("@/pages/Publier"));
const PublierFlashPage = lazy(() => import("@/pages/PublierFlash"));
const FlashListingPage = lazy(() => import("@/pages/FlashListing"));
const VentesFlashPage = lazy(() => import("@/pages/VentesFlash"));
const MessagesPage = lazy(() => import("@/pages/Messages"));
const ComptePage = lazy(() => import("@/pages/Compte"));
const AdminPage = lazy(() => import("@/pages/Admin"));
const RechargePage = lazy(() => import("@/pages/Recharge"));
const SuggestionsPage = lazy(() => import("@/pages/Suggestions"));
const CguPage = lazy(() => import("@/pages/Cgu"));
const ProfilPage = lazy(() => import("@/pages/Profil"));
const DisponibilitePage = lazy(() => import("@/pages/Disponibilite"));
const NotificationsPage = lazy(() => import("@/pages/Notifications"));
const CampagnesPage = lazy(() => import("@/pages/Campagnes"));

const queryClient = new QueryClient();

function FullScreenLoader() {
  return <div className="grid min-h-screen place-items-center bg-background text-sm text-muted-foreground">Chargement…</div>;
}

// Réservé aux pages qui exigent réellement un compte (publier, messagerie,
// compte, admin, recharge...). Le Marché, la Carte, les fiches boutique/
// produit et les CGU restent consultables sans connexion — voir le mode
// visiteur : les actions (aimer, contacter, publier...) invitent alors à se
// connecter au moment précis où l'utilisateur les déclenche, via <GuestPrompt>.
function RequireAuth({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (!session) return <Navigate to="/auth" replace />;
  return <>{children}</>;
}

function AppRoutes() {
  const location = useLocation();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -8 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      >
        <Suspense fallback={<FullScreenLoader />}>
          <Routes location={location}>
            <Route path="/auth" element={<AuthPage />} />

            {/* Consultables sans compte (mode visiteur) */}
            <Route path="/" element={<MarchePage />} />
            <Route path="/carte" element={<CartePage />} />
            <Route path="/boutique/:id" element={<BoutiquePage />} />
            <Route path="/produit/:id" element={<ProduitPage />} />
            <Route path="/flash" element={<VentesFlashPage />} />
            <Route path="/sante" element={<SantePage />} />
            <Route path="/sante/dossier/:shopId" element={<RequireAuth><SanteDossierPage /></RequireAuth>} />
            <Route path="/flash/:id" element={<FlashListingPage />} />
            <Route path="/cgu" element={<CguPage />} />
            <Route path="/profil/:id" element={<ProfilPage />} />

            {/* Nécessitent un compte */}
            <Route path="/creer-boutique" element={<RequireAuth><CreerBoutiquePage /></RequireAuth>} />
            <Route path="/publier" element={<RequireAuth><PublierPage /></RequireAuth>} />
            <Route path="/vendre-rapidement" element={<RequireAuth><PublierFlashPage /></RequireAuth>} />
            <Route path="/messages" element={<RequireAuth><MessagesPage /></RequireAuth>} />
            <Route path="/messages/:id" element={<RequireAuth><MessagesPage /></RequireAuth>} />
            <Route path="/compte" element={<RequireAuth><ComptePage /></RequireAuth>} />
            <Route path="/agent-carte" element={<RequireAuth><AgentCartePage /></RequireAuth>} />
            <Route path="/admin" element={<RequireAuth><AdminPage /></RequireAuth>} />
            <Route path="/recharge" element={<RequireAuth><RechargePage /></RequireAuth>} />
            <Route path="/suggestions" element={<RequireAuth><SuggestionsPage /></RequireAuth>} />
            <Route path="/disponibilite" element={<RequireAuth><DisponibilitePage /></RequireAuth>} />
            <Route path="/campagnes" element={<RequireAuth><CampagnesPage /></RequireAuth>} />
            <Route path="/notifications" element={<RequireAuth><NotificationsPage /></RequireAuth>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </motion.div>
    </AnimatePresence>
  );
}

/** Notifications push : ouverture vérifiée (?nid=…), clic reçu du service worker, réabonnement silencieux. */
function PushBridge() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const userId = session?.user?.id;

  useEffect(() => {
    if (!userId) return;
    void refreshPushRegistration();
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === "dm-notification-click" && typeof e.data.url === "string") navigate(e.data.url);
      if (e.data?.type === "dm-push-resubscribe") void refreshPushRegistration();
    };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener("message", onMsg);
  }, [userId, navigate]);

  useEffect(() => {
    if (!userId) return;
    const params = new URLSearchParams(location.search);
    const nid = params.get("nid");
    if (!nid) return;
    void trackNotificationOpen(nid);
    params.delete("nid");
    const qs = params.toString();
    navigate({ pathname: location.pathname, search: qs ? `?${qs}` : "", hash: location.hash }, { replace: true });
  }, [userId, location.search, location.pathname, location.hash, navigate]);

  return null;
}

function AuthedExtras() {
  const { session } = useAuth();
  if (!session) return null;
  return (
    <>
      <OnboardingTour />
      <NotificationWatcher />
      <PushBridge />
      <RatingPrompts />
    </>
  );
}

export default function App() {
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    registerPwa();
  }, []);

  useEffect(() => {
    // Splash court et réel : au moins 1,2 s (marque), fermé dès que la page est chargée, 2,5 s au plus.
    const start = Date.now();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      setTimeout(() => setShowSplash(false), Math.max(0, 1200 - (Date.now() - start)));
    };
    if (document.readyState === "complete") finish();
    else window.addEventListener("load", finish, { once: true });
    const cap = setTimeout(finish, 2500);
    return () => { clearTimeout(cap); window.removeEventListener("load", finish); };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AppProvider>
          <BrowserRouter>
            <AnimatePresence>{showSplash && <SplashScreen key="splash" />}</AnimatePresence>
            <OfflineBanner />
            <AppRoutes />
            <LaGueriteChat />
            <InstallPrompt />
            <EngagementPopups />
            <AuthedExtras />
            <Toaster position="top-center" theme="dark" />
          </BrowserRouter>
        </AppProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}