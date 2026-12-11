import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { recordInteraction } from "@/lib/v2-queries";
import {
  Star, SlidersHorizontal, MessageCircle, PackageSearch, ChevronDown, Layers, X, Navigation,
  Crosshair, Plus, Minus, Search, ShieldCheck, Loader2, MapPin, Clock, List, Map as MapIcon, RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { VerifiedBadge } from "@/components/product-card";
import { useApp } from "@/lib/app-store";
import { neighborhoodsFor } from "@/lib/neighborhoods";
import { isOpenNow } from "@/lib/hours";
import { useAuth } from "@/lib/auth";
import { useShops, useProducts, useReviews, useStartConversation, useSendMessage, useShopRatingsMap, useActiveBoostIds, useAppConfig, applyRankCap, useActiveShopLocations, useFlashListings } from "@/lib/queries";
import { approxCoordsForNeighborhood, formatFlashRemaining } from "@/lib/flash";
import { SponsoredBadge } from "@/components/sponsored-badge";
import { cn } from "@/lib/utils";
import { useEscapeToClose } from "@/hooks/use-escape-to-close";
import { COUNTRY_CODES, getCountryFromPhone } from "@/lib/country-codes";
import { GuestPrompt } from "@/components/guest-prompt";
import { toast } from "sonner";
import type { LatLngBounds, Map as LeafletMap } from "leaflet";
import type { MapStyle } from "@/components/map-view";
import { LandmarkSheet } from "@/components/landmark-sheet";
import { LandmarkAddSheet } from "@/components/landmark-add-sheet";
import { useMt } from "@/lib/dabbymap-i18n";
import { CATEGORY_EMOJI, LANDMARK_MIN_ZOOM, searchLandmarks, searchZones, useMapperRole, useNearbyLandmarks, usePilotZones, type Landmark, type Viewport, type Zone } from "@/lib/dabbymap";
import type { FlyTarget } from "@/components/map-view";
import { fetchRoute, type RouteResult, type ApproximateRoute } from "@/lib/routing";
import { AvailabilityBadge, FreshnessText } from "@/components/availability-badge";
import { SearchAlertButton } from "@/components/alert-button";
import { useDt, statusLabelKey } from "@/lib/availability-i18n";
import {
  useAvailabilitySearch, useCatalogItems, useCategoryOptions, useLogSearchDemand, useShopCatalog, matchCatalogItem,
} from "@/lib/availability-queries";
import { STATUS_COLOR, formatAgo, formatXAF, isAffirmative, type AvailabilityRow } from "@/lib/availability";

const MapView = lazy(() => import("@/components/map-view"));

type GeoPoint = { lat: number; lng: number; accuracy?: number };
type GeoStatus = "idle" | "asking" | "granted" | "denied";

function haversineKm(a: GeoPoint, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function useGeolocation() {
  const [location, setLocation] = useState<GeoPoint | null>(null);
  const [geoStatus, setGeoStatus] = useState<GeoStatus>("idle");

  function requestLocation(): Promise<GeoPoint | null> {
    return new Promise((resolve) => {
      if (!("geolocation" in navigator)) {
        setGeoStatus("denied");
        resolve(null);
        return;
      }
      setGeoStatus("asking");
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const p = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
          setLocation(p);
          setGeoStatus("granted");
          resolve(p);
        },
        () => {
          setGeoStatus("denied");
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 10000 },
      );
    });
  }

  return { location, geoStatus, requestLocation };
}

export default function CartePage() {
  const { theme, t, lang } = useApp();
  const { profile, session } = useAuth();
  const { location, geoStatus, requestLocation } = useGeolocation();
  const { data: rawLocations = [], isLoading } = useActiveShopLocations();
  // Une entrée par emplacement actif (une boutique multi-succursales
  // apparaît une fois par adresse) ; `id` reste l'id de la boutique pour
  // rester compatible avec notes/boosts/navigation, `locationId` identifie
  // le pin précis (clé React, déménagement, etc.).
  const shops = useMemo(
    () =>
      rawLocations.map((l: any) => ({
        id: l.shop_id,
        owner_id: l.owner_id,
        locationId: l.location_id,
        name: l.name,
        category: l.category,
        logo_url: l.logo_url,
        verified: l.verified,
        shop_type: l.shop_type,
        delivery_zone: l.delivery_zone,
        hours: l.hours,
        lat: l.lat,
        lng: l.lng,
        neighborhood: l.neighborhood,
        city: l.city,
        landmark: l.landmark,
        label: l.label,
        is_primary: l.is_primary,
      })),
    [rawLocations],
  );
  const [selected, setSelected] = useState<any | null>(null);
  const [routeFor, setRouteFor] = useState<any | null>(null);
  const [routeData, setRouteData] = useState<RouteResult | ApproximateRoute | null>(null);
  const [routeProfile, setRouteProfile] = useState<"foot" | "driving">("foot");
  const [routeLoading, setRouteLoading] = useState(false);

  useEffect(() => {
    if (!routeFor || !location) return;
    let cancelled = false;
    setRouteLoading(true);
    fetchRoute(location, { lat: routeFor.lat, lng: routeFor.lng }, routeProfile, lang === "en" ? "en" : "fr").then((r) => {
      if (!cancelled) {
        setRouteData(r);
        setRouteLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [routeFor, location, routeProfile, lang]);
  const [cat, setCat] = useState<string | null>(null);
  const [distMax, setDistMax] = useState(20);
  const [query, setQuery] = useState("");
  const [mounted, setMounted] = useState(false);
  const [focus, setFocus] = useState<[number, number] | null>(null);
  const [showLocateSheet, setShowLocateSheet] = useState(false);
  const [view, setView] = useState<"map" | "list">("map");
  const [neighborhood, setNeighborhood] = useState<string | null>(null);
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [areaBounds, setAreaBounds] = useState<LatLngBounds | null>(null);
  const [pendingBounds, setPendingBounds] = useState<LatLngBounds | null>(null);
  const [showFlash, setShowFlash] = useState(true);
  const [selectedFlash, setSelectedFlash] = useState<any | null>(null);
  const areaDirty = !!pendingBounds;
  const [mapStyle, setMapStyle] = useState<MapStyle>(() => {
    try { const v = localStorage.getItem("dm-map-style"); if (v === "plan" || v === "streets") return v; } catch { /* stockage indisponible */ }
    return "streets";
  });
  const chooseStyle = (m: MapStyle) => { setMapStyle(m); try { localStorage.setItem("dm-map-style", m); } catch { /* ignoré */ } };
  const mapRef = useRef<LeafletMap | null>(null);
  // ---- DabbyMap : repères ----
  const mt = useMt();
  const { data: mapperRole } = useMapperRole();
  const [showLandmarks, setShowLandmarks] = useState<boolean>(() => {
    try { return localStorage.getItem("dm-map-landmarks") !== "0"; } catch { return true; }
  });
  const toggleLandmarks = () => setShowLandmarks((v) => { const n = !v; try { localStorage.setItem("dm-map-landmarks", n ? "1" : "0"); } catch { /* ignoré */ } return n; });
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [selectedLandmark, setSelectedLandmark] = useState<Landmark | null>(null);
  const [addLandmarkOpen, setAddLandmarkOpen] = useState(false);
  const { data: landmarks = [] } = useNearbyLandmarks(viewport, showLandmarks && view === "map");
  const [lmResults, setLmResults] = useState<Landmark[]>([]);
  const [zoneResults, setZoneResults] = useState<Zone[]>([]);
  const { data: pilotZones = [] } = usePilotZones();
  const [flyTarget, setFlyTarget] = useState<FlyTarget | null>(null);
  const flyTo = (lat: number, lng: number, zoom: number) => setFlyTarget({ lat, lng, zoom, nonce: Date.now() });
  const [centered, setCentered] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const railProgrammatic = useRef(false);
  const railTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightLoc = useRef<string | null>(null);
  useEscapeToClose(showLocateSheet, () => setShowLocateSheet(false));
  useEscapeToClose(!!selectedFlash, () => setSelectedFlash(null));
  useEscapeToClose(!!selected, () => setSelected(null));
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setLmResults([]); setZoneResults([]); return; }
    let cancelled = false;
    const id = setTimeout(async () => {
      const [r, z] = await Promise.all([searchLandmarks(q, viewport?.lat, viewport?.lng), searchZones(q)]);
      if (cancelled) return;
      setLmResults(r.map((x: any) => ({ ...x, importance: 3, access_hint: null })));
      setZoneResults(z);
    }, 300);
    return () => { cancelled = true; clearTimeout(id); };
  }, [query, viewport?.lat, viewport?.lng]);

  // Oriente la carte vers le pays de l'utilisateur (déduit de son numéro de
  // téléphone) dès l'ouverture, avant même qu'il n'active sa position
  // précise — voir la fonction FitToShops dans map-view.tsx.
  const countryCenter = getCountryFromPhone(profile?.phone)?.center ?? COUNTRY_CODES[0].center;

  useEffect(() => setMounted(true), []);

  // Lien profond depuis une position partagée en messagerie (/carte?lat=&lng=) :
  // centre directement la carte de l'application sur ce point, en interne.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    if (q) setQuery(q.slice(0, 80));
    const lat = Number(params.get("lat"));
    const lng = Number(params.get("lng"));
    if (!Number.isNaN(lat) && !Number.isNaN(lng) && lat && lng) {
      setFocus([lat, lng]);
    }
  }, []);

  const shopsWithDistance = useMemo(
    () =>
      shops
        .filter((s: any) => s.shop_type !== "no_location" && s.lat != null && s.lng != null)
        .map((s: any) => ({ ...s, distanceKm: location ? haversineKm(location, s) : null })),
    [shops, location],
  );

  const shopIds = useMemo(() => shopsWithDistance.map((s: any) => s.id), [shopsWithDistance]);
  const { data: ratings } = useShopRatingsMap(shopIds);
  const { data: carteBoostIds = new Set<string>() } = useActiveBoostIds("shop", "carte");
  const { data: rankCapConfig } = useAppConfig();
  const rankCap = Number(rankCapConfig?.boost_rank_bonus_cap ?? 3);

  // ===== Dabby Disponibilité =====
  const dt = useDt();
  const [showAvail, setShowAvail] = useState(true);
  const [onlyAvail, setOnlyAvail] = useState(false);
  const [freshOnly, setFreshOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query.trim()), 400);
    return () => clearTimeout(id);
  }, [query]);
  const { data: catalogItems = [] } = useCatalogItems();
  const catalogMatch = useMemo(() => matchCatalogItem(debouncedQuery, catalogItems), [debouncedQuery, catalogItems]);
  const categoryOptions = useCategoryOptions({ topLevelOnly: true });
  const { data: availRows = [], isFetching: availFetching } = useAvailabilitySearch({
    query: debouncedQuery,
    category: cat,
    lat: location?.lat ?? null,
    lng: location?.lng ?? null,
    radiusKm: location ? distMax : null,
    onlyAvailable: onlyAvail,
    maxPrice,
    freshMinutes: freshOnly ? 120 : null,
    includeUnknown: debouncedQuery.length > 0,
    perShop: debouncedQuery ? 3 : 1,
    limit: 200,
    enabled: showAvail,
  });
  // une entrée par emplacement : la ligne la plus pertinente (rangée selon l'ordre de la RPC)
  const availByLocation = useMemo(() => {
    const m = new Map<string, { row: AvailabilityRow; rank: number }>();
    availRows.forEach((r, i) => {
      if (!m.has(r.location_id)) m.set(r.location_id, { row: r, rank: i });
    });
    return m;
  }, [availRows]);
  const productFilterActive = showAvail && (onlyAvail || freshOnly || maxPrice != null);
  const affirmativeCount = availRows.filter((r) => isAffirmative(r.effective_status)).length;
  const noAvailable = showAvail && debouncedQuery.length >= 2 && !availFetching && affirmativeCount === 0;
  const defaultCity = useMemo(() => {
    const counts = new Map<string, number>();
    shopsWithDistance.forEach((s: any) => s.city && counts.set(s.city, (counts.get(s.city) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }, [shopsWithDistance]);
  // Demande locale anonyme : une recherche sans aucune disponibilité alimente les statistiques
  // (agrégées, avec seuil d'anonymat) proposées aux commerçants du secteur.
  const logDemand = useLogSearchDemand();
  useEffect(() => {
    if (!noAvailable || !session) return;
    logDemand.mutate({ query: debouncedQuery, catalogItem: catalogMatch?.id ?? null, neighborhood, city: defaultCity, results: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noAvailable, debouncedQuery]);

  const filtered = useMemo(() => {
    const hasAvail = (s: any) => showAvail && availByLocation.has(s.locationId);
    let list = shopsWithDistance.filter((s: any) => {
      if (cat && s.category !== cat && !hasAvail(s)) return false;
      if (s.distanceKm != null && s.distanceKm > distMax) return false;
      if (query && !`${s.name}`.toLowerCase().includes(query.toLowerCase()) && !hasAvail(s)) return false;
      if (productFilterActive && !hasAvail(s)) return false;
      if (neighborhood && s.neighborhood !== neighborhood) return false;
      if (openNowOnly && !isOpenNow(s.hours)) return false;
      if (areaBounds && !areaBounds.contains([s.lat, s.lng])) return false;
      return true;
    });
    list = [...list].sort((a: any, b: any) => {
      if (debouncedQuery && showAvail) {
        const ra = availByLocation.get(a.locationId)?.rank;
        const rb = availByLocation.get(b.locationId)?.rank;
        if (ra != null && rb != null && ra !== rb) return ra - rb;
        if (ra != null && rb == null) return -1;
        if (ra == null && rb != null) return 1;
      }
      if (a.distanceKm != null && b.distanceKm != null) return a.distanceKm - b.distanceKm;
      const scoreA = (a.verified ? 10 : 0) + (ratings?.get(a.id)?.avg ?? 0);
      const scoreB = (b.verified ? 10 : 0) + (ratings?.get(b.id)?.avg ?? 0);
      return scoreB - scoreA;
    });
    // Boost Carte : bonus de rang plafonné, jamais un réordonnancement
    // libre — une boutique boostée ne peut dépasser une boutique nettement
    // plus proche/pertinente de plus de `rankCap` places.
    return applyRankCap(list, carteBoostIds, rankCap);
  }, [shopsWithDistance, cat, distMax, query, neighborhood, openNowOnly, areaBounds, ratings, carteBoostIds, rankCap, showAvail, availByLocation, productFilterActive, debouncedQuery]);

  // Pins : la disponibilité n'est jamais affirmative si l'information est périmée ou contestée.
  const pins = useMemo(
    () =>
      filtered.map((s: any) => {
        const a = showAvail ? availByLocation.get(s.locationId) : undefined;
        if (!a) return s;
        return {
          ...s,
          availability: {
            status: a.row.effective_status,
            productName: a.row.product_name,
            price: a.row.price_xaf,
            rating: a.row.rating_avg,
            ago: a.row.effective_status === "unknown" ? "" : formatAgo(a.row.confirmed_at, lang),
            rank: a.rank,
            statusLabel: dt(statusLabelKey(a.row.effective_status)),
            image: a.row.image,
          },
        };
      }),
    [filtered, showAvail, availByLocation, lang, dt],
  );

  // ---- Suggestions de la barre de recherche : lieux (quartiers, villes), repères, quartiers sans position ----
  type Suggestion = { key: string; icon: string; title: string; sub: string; pick: () => void };
  const clearSearch = () => { setQuery(""); setLmResults([]); setZoneResults([]); };
  const suggestions: Suggestion[] = useMemo(() => {
    const out: Suggestion[] = [];
    const norm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    zoneResults.forEach((z) => out.push({
      key: `z-${z.code}`, icon: "🧭", title: z.name, sub: z.kind === "city" ? "Ville" : z.kind === "pilot" ? "Quartier · zone pilote" : "Quartier",
      pick: () => {
        setSelected(null); setSelectedFlash(null); setSelectedLandmark(null); setRouteFor(null); setRouteData(null);
        flyTo(z.center_lat, z.center_lng, z.kind === "city" ? 13 : 15); clearSearch();
      },
    }));
    lmResults.forEach((r) => out.push({
      key: `l-${r.id}`, icon: CATEGORY_EMOJI[r.category_code] ?? "📍", title: r.name, sub: mt("lm_layer"),
      pick: () => {
        setSelected(null); setSelectedFlash(null); setRouteFor(null); setRouteData(null);
        setSelectedLandmark(r); flyTo(r.lat, r.lng, 17); clearSearch();
      },
    }));
    const q = norm(query.trim());
    if (q.length >= 2) {
      const covered = new Set(zoneResults.map((z) => norm(z.name)));
      neighborhoodsFor("Yaoundé").concat(neighborhoodsFor("Douala")).forEach((n) => {
        if (!norm(n).includes(q) || covered.has(norm(n))) return;
        out.push({
          key: `n-${n}`, icon: "🏘️", title: n, sub: "Quartier · boutiques",
          pick: () => {
            setNeighborhood(n);
            const inside = shops.filter((x: any) => x.neighborhood === n);
            if (inside.length) {
              flyTo(inside.reduce((a: number, x: any) => a + x.lat, 0) / inside.length, inside.reduce((a: number, x: any) => a + x.lng, 0) / inside.length, 15);
            } else {
              toast.info(`${n} : aucune boutique pour l'instant, et ce quartier n'est pas encore localisé sur la carte.`);
            }
            clearSearch();
          },
        });
      });
    }
    return out.slice(0, 7);
  }, [zoneResults, lmResults, query, shops, mt]); // eslint-disable-line react-hooks/exhaustive-deps

  const neighborhoodOptions = useMemo(() => {
    const fromShops = new Set(shopsWithDistance.map((s: any) => s.neighborhood).filter(Boolean));
    return fromShops.size ? Array.from(fromShops).sort() : neighborhoodsFor("Yaoundé");
  }, [shopsWithDistance]);

  // ⚡ Vente Flash — points dérivés du quartier (jamais de position exacte,
  // voir approxCoordsForNeighborhood) ; les annonces "à visibilité réduite"
  // (signalements) restent consultables via leur lien direct mais ne sont
  // pas mises en avant sur la Carte.
  const { data: flashListings = [] } = useFlashListings();
  const flashWithPosition = useMemo(
    () =>
      flashListings
        .filter((f: any) => f.visibility !== "reduced")
        .map((f: any) => ({ ...f, ...approxCoordsForNeighborhood(f.city, f.neighborhood, f.id) })),
    [flashListings],
  );
  const filteredFlash = useMemo(() => {
    if (!showFlash) return [];
    return flashWithPosition
      .map((f: any) => ({ ...f, distanceKm: location ? haversineKm(location, f) : null }))
      .filter((f: any) => {
        if (cat && f.category !== cat) return false;
        if (neighborhood && f.neighborhood !== neighborhood) return false;
        if (query && !`${f.title}`.toLowerCase().includes(query.toLowerCase())) return false;
        if (f.distanceKm != null && f.distanceKm > distMax) return false;
        if (areaBounds && !areaBounds.contains([f.lat, f.lng])) return false;
        return true;
      });
  }, [flashWithPosition, showFlash, cat, distMax, query, neighborhood, location, areaBounds]);

  const handleLocate = async () => {
    if (geoStatus === "granted" && location) {
      if (centered) {
        // Deuxième appui : on « décentre » et on revoit toutes les boutiques.
        const pts: [number, number][] = filtered.map((x: any) => [x.lat, x.lng] as [number, number]);
        if (mapRef.current && pts.length) mapRef.current.fitBounds(pts, { padding: [70, 70], animate: true });
        setCentered(false);
        return;
      }
      setFocus([location.lat, location.lng]);
      setCentered(true);
      return;
    }
    setShowLocateSheet(true);
  };

  // Rail de boutiques ↔ carte : un pin touché fait défiler le rail jusqu'à
  // sa fiche ; faire glisser le rail met la boutique en surbrillance et
  // recadre la carte dessus.
  const scrollRailTo = useCallback((locId: string) => {
    const rail = railRef.current;
    const card = rail?.querySelector<HTMLElement>(`[data-loc="${CSS.escape(locId)}"]`);
    if (!rail || !card) return;
    railProgrammatic.current = true;
    rail.scrollTo({ left: card.offsetLeft - (rail.clientWidth - card.clientWidth) / 2, behavior: "smooth" });
    setTimeout(() => { railProgrammatic.current = false; }, 700);
  }, []);

  const onRailScroll = () => {
    if (railProgrammatic.current) return;
    if (railTimer.current) clearTimeout(railTimer.current);
    railTimer.current = setTimeout(() => {
      const rail = railRef.current;
      if (!rail) return;
      const mid = rail.scrollLeft + rail.clientWidth / 2;
      let best: HTMLElement | null = null;
      let bestD = Infinity;
      rail.querySelectorAll<HTMLElement>("[data-loc]").forEach((el) => {
        const d = Math.abs(el.offsetLeft + el.clientWidth / 2 - mid);
        if (d < bestD) { bestD = d; best = el; }
      });
      const loc = (best as HTMLElement | null)?.dataset.loc;
      const shop = loc ? filtered.find((x: any) => x.locationId === loc) : null;
      if (shop && shop.locationId !== highlightLoc.current) {
        highlightLoc.current = shop.locationId;
        setHighlightId(shop.id);
        setCentered(false);
        setFocus([shop.lat, shop.lng]);
      }
    }, 140);
  };

  const confirmLocate = async () => {
    setShowLocateSheet(false);
    const p = await requestLocation();
    if (p) {
      setFocus([p.lat, p.lng]);
      toast.success(t("carte_locationValidated"), { description: t("carte_locationValidatedDesc") });
    } else {
      toast.error(t("carte_locationUnavailable"), { description: t("carte_locationUnavailableDesc") });
    }
  };

  const [toolsOpen, setToolsOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters = [cat !== null, distMax < 20, neighborhood !== null, openNowOnly, !showFlash, !showAvail, onlyAvail, freshOnly, maxPrice != null].filter(Boolean).length;
  return (
    <AppShell hideTopBar>
      <div className="relative isolate h-[calc(100vh-4rem)] overflow-hidden">
        {view === "map" && (mounted && !isLoading ? (
          <Suspense fallback={<MapSkeleton />}>
            <MapView
              shops={pins}
              flashPins={filteredFlash.map((f: any) => ({ id: f.id, title: f.title, lat: f.lat, lng: f.lng, thumbnail: f.images?.[0] }))}
              selectedId={selected?.id ?? selectedFlash?.id ?? highlightId}
              onSelect={(s: any) => {
                // Un pin touché : surbrillance + rail synchronisé ; la fiche
                // détaillée s'ouvre en touchant la carte de la boutique.
                setSelectedFlash(null);
                highlightLoc.current = s.locationId ?? s.id;
                setHighlightId(s.id);
                setCentered(false);
                setFocus([s.lat, s.lng]);
                scrollRailTo(s.locationId ?? s.id);
              }}
              onSelectFlash={(f: any) => {
                const full = filteredFlash.find((x: any) => x.id === f.id);
                setSelectedFlash(full ?? f);
                setSelected(null);
                setFocus([f.lat, f.lng]);
              }}
              user={location}
              theme={theme}
              focus={focus}
              countryCenter={countryCenter}
              onMapClick={() => {
                setSelected(null);
                setSelectedFlash(null);
              }}
              onAreaChange={setPendingBounds}
              route={routeData?.coordinates}
              routeApproximate={routeData?.approximate}
              mapStyle={mapStyle}
              onMapReady={(m) => { mapRef.current = m; }}
              onUserDrag={() => setCentered(false)}
              landmarks={landmarks}
              selectedLandmarkId={selectedLandmark?.id ?? null}
              onSelectLandmark={(id) => {
                const lm = landmarks.find((l) => l.id === id);
                if (lm) { setSelected(null); setSelectedFlash(null); setSelectedLandmark(lm); }
              }}
              onViewport={setViewport}
              flyTarget={flyTarget}
              pilotZones={pilotZones}
            />
          </Suspense>
        ) : (
          <MapSkeleton />
        ))}
        {view === "list" && (
          <ShopListView shops={filtered} flashListings={filteredFlash} avail={showAvail ? availByLocation : undefined} />
        )}

        <div className="pointer-events-none absolute inset-x-0 top-0 z-[350] h-40 bg-gradient-to-b from-background/85 via-background/40 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[350] h-32 bg-gradient-to-t from-background/70 to-transparent" />

        <div className="pointer-events-none absolute inset-x-0 top-0 z-[400] space-y-2 p-3">
          <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-border bg-card/95 px-3 py-2 shadow-lg backdrop-blur">
            <Search size={16} className="text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && suggestions[0]) { e.preventDefault(); suggestions[0].pick(); } }}
              enterKeyHint="search"
              placeholder={t("carte_searchPlaceholder")}
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            {query && (
              <button onClick={() => setQuery("")} aria-label={t("common_close")} className="text-muted-foreground">
                <X size={14} />
              </button>
            )}
          </div>

          {suggestions.length > 0 && (
            <div className="pointer-events-auto overflow-hidden rounded-2xl border border-border bg-card/95 shadow-lg backdrop-blur">
              {suggestions.map((sg) => (
                <button key={sg.key} onClick={sg.pick} className="flex w-full items-center gap-2.5 border-b border-border px-3 py-2.5 text-left active:bg-accent last:border-b-0">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent text-base">{sg.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{sg.title}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">{sg.sub}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((v) => !v)}
              className={cn("inline-flex items-center gap-1.5 rounded-full border bg-card/95 px-3 py-1.5 text-xs font-semibold shadow-lg backdrop-blur", activeFilters > 0 ? "border-primary text-primary" : "border-border")}
            >
              <SlidersHorizontal size={13} /> {t("carte_filters")}{activeFilters > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{activeFilters}</span>}
            </button>
            <button
              onClick={() => setView((v) => (v === "map" ? "list" : "map"))}
              className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-border bg-card/95 px-3 py-1.5 text-xs font-semibold shadow-lg backdrop-blur"
            >
              {view === "map" ? <><List size={13} /> {t("carte_listView")}</> : <><MapIcon size={13} /> {t("carte_mapView")}</>}
            </button>
          </div>
          {filtersOpen && (
          <div className="pointer-events-auto flex flex-wrap gap-2 rounded-2xl border border-border bg-card/95 p-2.5 shadow-lg backdrop-blur">
            <FilterChip active={cat !== null}>
              <select value={cat ?? ""} onChange={(e) => setCat(e.target.value || null)} className="bg-transparent text-xs font-semibold outline-none">
                <option value="">{t("carte_allCategories")}</option>
                {categoryOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} />
            </FilterChip>
            <FilterChip active={distMax < 20}>
              <Layers size={13} />
              <select value={distMax} onChange={(e) => setDistMax(Number(e.target.value))} className="bg-transparent text-xs font-semibold outline-none">
                {[1, 3, 5, 10, 20].map((d) => (
                  <option key={d} value={d}>
                    ≤ {d} km
                  </option>
                ))}
              </select>
            </FilterChip>
            <FilterChip active={neighborhood !== null}>
              <MapPin size={13} />
              <select value={neighborhood ?? ""} onChange={(e) => setNeighborhood(e.target.value || null)} className="bg-transparent text-xs font-semibold outline-none">
                <option value="">{t("carte_allNeighborhoods")}</option>
                {neighborhoodOptions.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </FilterChip>
            <button
              onClick={() => setOpenNowOnly((v) => !v)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur transition-all",
                openNowOnly ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/95 text-foreground",
              )}
            >
              <Clock size={13} /> {t("carte_openNow")}
            </button>
            <button
              onClick={() => setShowFlash((v) => !v)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur transition-all",
                showFlash ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/95 text-foreground",
              )}
            >
              ⚡ {t("flash_toggleShowOnMap")}
            </button>
            <button
              onClick={() => setShowAvail((v) => !v)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur transition-all",
                showAvail ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/95 text-foreground",
              )}
            >
              🟢 {dt("map_availability")}
            </button>
            {showAvail && (
              <>
                <button
                  onClick={() => setOnlyAvail((v) => !v)}
                  className={cn("inline-flex shrink-0 items-center rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur", onlyAvail ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/95")}
                >
                  {dt("map_onlyAvailable")}
                </button>
                <button
                  onClick={() => setFreshOnly((v) => !v)}
                  className={cn("inline-flex shrink-0 items-center rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur", freshOnly ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/95")}
                >
                  {dt("map_freshOnly")}
                </button>
                <FilterChip active={maxPrice != null}>
                  <select value={maxPrice ?? ""} onChange={(e) => setMaxPrice(e.target.value ? Number(e.target.value) : null)} className="bg-transparent text-xs font-semibold outline-none">
                    <option value="">{dt("map_anyPrice")}</option>
                    {[2000, 5000, 10000, 25000, 50000, 100000].map((p) => (
                      <option key={p} value={p}>{dt("map_maxPrice")} {p.toLocaleString("fr-FR")}</option>
                    ))}
                  </select>
                </FilterChip>
              </>
            )}
          </div>
          )}
        </div>

        {view === "map" && areaDirty && !filtersOpen && (
          <div className="pointer-events-none absolute left-3 top-[6.5rem] z-[400]">
            <button
              onClick={() => { setAreaBounds(pendingBounds); setPendingBounds(null); }}
              className="pointer-events-auto flex items-center gap-1.5 rounded-full gold-gradient px-4 py-2 text-xs font-bold shadow-xl"
            >
              <RefreshCw size={13} /> {t("carte_searchThisArea")}
            </button>
          </div>
        )}

        {view === "map" && (
        <>
        <div className={cn("pointer-events-none absolute right-3 top-[6.5rem] z-[420] flex flex-col items-end gap-2", filtersOpen && "hidden")}>
          <button
            type="button"
            aria-expanded={toolsOpen}
            aria-label="Calques et repères"
            onClick={() => setToolsOpen((v) => !v)}
            className={cn("pointer-events-auto grid h-11 w-11 place-items-center rounded-full border bg-card/95 shadow-lg backdrop-blur", toolsOpen ? "border-primary text-primary" : "border-border")}
          >
            <Layers size={18} />
          </button>
          {toolsOpen && (
            <>
          <div role="radiogroup" aria-label="Fond de carte" className="pointer-events-auto w-24 overflow-hidden rounded-2xl border border-border bg-card/95 shadow-lg backdrop-blur">
            {([["plan", "map_stylePlan"], ["streets", "map_styleStreets"]] as const).map(([m, key]) => (
              <button
                key={m}
                role="radio"
                aria-checked={mapStyle === m}
                onClick={() => chooseStyle(m)}
                className={cn("block w-full px-3 py-2 text-center text-xs font-bold transition-colors", mapStyle === m ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent")}
              >
                {dt(key)}
              </button>
            ))}
          </div>
          <div className="pointer-events-auto w-24 overflow-hidden rounded-2xl border border-border bg-card/95 shadow-lg backdrop-blur">
            <button
              onClick={toggleLandmarks}
              aria-pressed={showLandmarks}
              className={cn("block w-full px-3 py-2 text-center text-xs font-bold transition-colors", showLandmarks ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent")}
            >
              📍 {mt("lm_layer")}
            </button>
            <button onClick={() => { setSelectedLandmark(null); setAddLandmarkOpen(true); }} className="block w-full border-t border-border px-2 py-2 text-center text-[11px] font-bold leading-tight text-foreground hover:bg-accent">
              ＋ {mt("lm_add")}
            </button>
            <button onClick={() => window.dispatchEvent(new Event("dm:open-guerite"))} className="flex w-full items-center justify-center gap-1.5 border-t border-border px-2 py-2 text-center text-[11px] font-bold leading-tight text-foreground hover:bg-accent">
              <ShieldCheck size={13} className="text-primary" /> La Guérite
            </button>
            {mapperRole?.isAgent && (
              <Link to="/agent-carte" className="block w-full border-t border-border px-2 py-2 text-center text-[11px] font-bold leading-tight text-primary hover:bg-accent">
                🛡️ {mt("lm_agentSpace")}
              </Link>
            )}
          </div>
            </>
          )}
          {showLandmarks && viewport && viewport.zoom < LANDMARK_MIN_ZOOM && (
            <p className="pointer-events-none max-w-24 rounded-lg bg-card/90 px-2 py-1 text-center text-[10px] text-muted-foreground">{mt("lm_zoomHint")}</p>
          )}
          <div className="pointer-events-auto flex flex-col overflow-hidden rounded-full border border-border bg-card/95 shadow-lg backdrop-blur">
            <button onClick={() => mapRef.current?.zoomIn()} aria-label={dt("map_zoomIn")} className="grid h-11 w-11 place-items-center active:bg-accent"><Plus size={20} /></button>
            <span className="mx-2 h-px bg-border" />
            <button onClick={() => mapRef.current?.zoomOut()} aria-label={dt("map_zoomOut")} className="grid h-11 w-11 place-items-center active:bg-accent"><Minus size={20} /></button>
          </div>
        </div>

        <button
          onClick={handleLocate}
          aria-label={geoStatus === "granted" && centered ? dt("map_uncenter") : dt("map_centerMe")}
          title={geoStatus === "granted" && centered ? dt("map_uncenter") : dt("map_centerMe")}
          className={cn(
            "absolute right-3 z-[500] grid h-12 w-12 place-items-center rounded-full border border-border bg-card shadow-xl transition-all active:scale-95",
            selected || routeFor || selectedLandmark ? "bottom-[19rem]" : "bottom-44",
            geoStatus === "granted" && "border-primary text-primary",
            centered && "bg-primary text-primary-foreground",
          )}
        >
          {geoStatus === "asking" ? <Loader2 size={20} className="animate-spin" /> : <Crosshair size={20} />}
        </button>

        <p className="pointer-events-none absolute bottom-[0.15rem] left-2 z-[440] max-w-[70%] text-[9px] leading-tight text-foreground/70">{dt("map_credits")}</p>

        {!selected && !routeFor && noAvailable && (
          <div className="absolute inset-x-3 bottom-[8.5rem] z-[460] rounded-2xl border border-border bg-card/95 p-3 text-center shadow-xl backdrop-blur animate-in fade-in">
            <p className="text-xs text-muted-foreground">{dt("map_noResultsProduct")}</p>
            <SearchAlertButton query={debouncedQuery} catalogItemId={catalogMatch?.id ?? null} maxPrice={maxPrice} neighborhood={neighborhood} city={defaultCity} className="mt-2" />
          </div>
        )}

        {!selected && !routeFor && filtered.length > 0 && (
          <div className="absolute inset-x-0 bottom-3 z-[450] animate-in fade-in slide-in-from-bottom-4">
            <div ref={railRef} onScroll={onRailScroll} className="relative flex snap-x snap-mandatory gap-3 overflow-x-auto no-scrollbar px-3 pb-2">
              {filtered.map((s: any) => (
                <button
                  key={s.locationId}
                  data-loc={s.locationId}
                  onClick={() => {
                    setSelected(s);
                    setFocus([s.lat, s.lng]);
                  }}
                  className={cn(
                    "dm-shop-card snap-center shrink-0 basis-[78%] overflow-hidden rounded-2xl border bg-card/95 p-3 text-left shadow-xl backdrop-blur transition-all active:scale-[0.98]",
                    highlightId === s.id ? "border-primary ring-2 ring-primary/60" : "border-border",
                  )}
                >
                  <div className="flex items-center gap-3">
                    <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-accent text-2xl">
                      {s.logo_url ? <img src={s.logo_url} alt="" className="h-full w-full object-cover" /> : "🏪"}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span className="truncate text-sm font-bold">{s.name}</span>
                        {s.verified && <VerifiedBadge />}
                        {carteBoostIds.has(s.id) && <SponsoredBadge />}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        {ratings?.get(s.id)?.avg ? (
                          <span className="flex items-center gap-0.5 font-semibold text-foreground"><Star size={11} className="fill-primary text-primary" />{Number(ratings.get(s.id)!.avg).toFixed(1)}</span>
                        ) : null}
                        {s.distanceKm != null && <span>· {s.distanceKm.toFixed(1)} km</span>}
                        {(() => { const o = isOpenNow(s.hours); return o == null ? null : <span className={o ? "font-semibold text-[color:var(--verified)]" : "font-semibold text-destructive"}>· {o ? t("carte_openNow") : t("carte_closedNow")}</span>; })()}
                      </div>
                      {showAvail && availByLocation.get(s.locationId) && (() => {
                        const r = availByLocation.get(s.locationId)!.row;
                        return (
                          <div className="mt-1.5 space-y-0.5">
                            {r.image && (
                              <img src={r.image} alt={r.product_name} loading="lazy" className="mb-1 h-20 w-full rounded-xl border-2 object-cover" style={{ borderColor: STATUS_COLOR[r.effective_status] }} />
                            )}
                            <div className="flex items-center gap-1.5">
                              <AvailabilityBadge status={r.effective_status} compact />
                              <span className="truncate text-[11px] font-semibold text-foreground">{r.product_name}</span>
                            </div>
                            <p className="truncate text-[11px] text-primary font-semibold">{formatXAF(r.price_xaf)}{r.rating_avg ? ` · ⭐ ${Number(r.rating_avg).toFixed(1)}` : ""}</p>
                            <FreshnessText confirmedAt={r.confirmed_at} status={r.effective_status} />
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {selected && !routeFor && (
          <ShopSheet shop={selected} onClose={() => setSelected(null)} onRoute={(s) => { setRouteFor(s); if (s?.id) recordInteraction(s.id, null, "route"); }} userLocation={location} />
        )}
        {selectedLandmark && !selected && !selectedFlash && !routeFor && (
          <LandmarkSheet
            key={selectedLandmark.id}
            landmark={selectedLandmark}
            onClose={() => setSelectedLandmark(null)}
            onRoute={(lm) => { setRouteFor({ id: undefined, name: lm.name, lat: lm.lat, lng: lm.lng, logo_url: null }); setSelectedLandmark(null); }}
          />
        )}
        {addLandmarkOpen && (
          <LandmarkAddSheet
            userLocation={location}
            mapCenter={viewport ? { lat: viewport.lat, lng: viewport.lng } : null}
            onClose={() => setAddLandmarkOpen(false)}
          />
        )}
        {selectedFlash && !routeFor && (
          <FlashSheet flash={selectedFlash} onClose={() => setSelectedFlash(null)} />
        )}
        {routeFor && (
          <RouteSheet
            shop={routeFor}
            userLocation={location}
            routeData={routeData}
            routeLoading={routeLoading}
            routeProfile={routeProfile}
            onProfileChange={setRouteProfile}
            onClose={() => { setRouteFor(null); setRouteData(null); }}
          />
        )}
        </>
        )}

        {showLocateSheet && (
          <div
            className="absolute inset-0 z-[700] flex items-end bg-background/70 backdrop-blur-sm animate-in fade-in"
            onClick={() => setShowLocateSheet(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full animate-in slide-in-from-bottom rounded-t-3xl border-t border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl"
            >
              <button
                onClick={() => setShowLocateSheet(false)}
                aria-label={t("common_close")}
                className="mx-auto mb-1 block h-1.5 w-12 rounded-full bg-muted-foreground/40"
              />
              <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl gold-gradient shine">
                <MapPin size={26} />
              </div>
              <h3 className="mt-3 text-center text-base font-bold">{t("carte_locationTitle")}</h3>
              <p className="mt-1 text-center text-xs text-muted-foreground">
                {t("carte_locationDesc")}
              </p>
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-[color:var(--verified)]/40 bg-[color:var(--verified)]/10 p-2.5 text-[11px]">
                <ShieldCheck size={14} className="shrink-0 text-[color:var(--verified)]" />
                <span>{t("carte_locationRevoke")}</span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button onClick={() => setShowLocateSheet(false)} className="rounded-xl border border-border bg-background py-2.5 text-sm font-semibold">
                  {t("carte_later")}
                </button>
                <button onClick={confirmLocate} className="rounded-xl gold-gradient py-2.5 text-sm font-bold shine">
                  {t("carte_allow")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

function ShopListView({ shops, flashListings = [], avail }: { shops: any[]; flashListings?: any[]; avail?: Map<string, { row: AvailabilityRow; rank: number }> }) {
  const { t } = useApp();
  const shopIds = useMemo(() => shops.map((s) => s.id), [shops]);
  const { data: ratings } = useShopRatingsMap(shopIds);
  const { data: carteBoostIds = new Set<string>() } = useActiveBoostIds("shop", "carte");

  if (shops.length === 0 && flashListings.length === 0) {
    return (
      <div className="grid h-full place-items-center p-6 text-center text-sm text-muted-foreground">
        {t("carte_noResults")}
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto pb-24 pt-36">
      {flashListings.length > 0 && (
        <div className="space-y-2 px-3 pb-3">
          <p className="flex items-center gap-1.5 px-1 text-xs font-bold uppercase tracking-wide text-primary">⚡ {t("flash_title")}</p>
          {flashListings.map((f: any) => (
            <Link key={f.id} to={`/flash/${f.id}`} className="flex items-center gap-3 rounded-2xl border border-dashed border-primary/40 bg-card p-3">
              <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-accent text-xl">
                {f.images?.[0] ? <img src={f.images[0]} alt="" className="h-full w-full object-cover" /> : "⚡"}
              </div>
              <div className="min-w-0 flex-1">
                <span className="truncate text-sm font-bold">{f.title}</span>
                <p className="truncate text-xs text-muted-foreground">{f.neighborhood}, {f.city}</p>
                <div className="mt-1 flex items-center gap-2 text-[11px] text-primary font-semibold">
                  {f.price_xaf.toLocaleString("fr-FR")} FCFA
                  {f.distanceKm != null && <span className="text-muted-foreground font-normal">{f.distanceKm?.toFixed?.(1)} km</span>}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
      <div className="space-y-2 px-3">
        {shops.map((s: any) => {
          const r = ratings?.get(s.id);
          const open = isOpenNow(s.hours);
          return (
            <Link key={s.locationId} to={`/boutique/${s.id}`} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
              <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-accent text-2xl">
                {s.logo_url ? <img src={s.logo_url} alt="" className="h-full w-full object-cover" /> : "🏪"}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-bold">{s.name}</span>
                  {s.verified && <VerifiedBadge />}
                  {carteBoostIds.has(s.id) && <SponsoredBadge />}
                </div>
                <p className="truncate text-xs text-muted-foreground">{s.neighborhood ?? s.category}</p>
                {avail?.get(s.locationId) && (() => {
                  const a = avail.get(s.locationId)!.row;
                  return (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {a.image && <img src={a.image} alt={a.product_name} loading="lazy" className="h-12 w-12 rounded-lg border-2 object-cover" style={{ borderColor: STATUS_COLOR[a.effective_status] }} />}
                      <AvailabilityBadge status={a.effective_status} compact />
                      <span className="truncate text-[11px] font-semibold">{a.product_name} · {formatXAF(a.price_xaf)}</span>
                      <FreshnessText confirmedAt={a.confirmed_at} status={a.effective_status} />
                    </div>
                  );
                })()}
                <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                  {r && (
                    <span className="flex items-center gap-0.5 text-foreground">
                      <Star size={11} className="fill-primary text-primary" /> {r.avg} ({r.count})
                    </span>
                  )}
                  {s.distanceKm != null && <span>{s.distanceKm.toFixed(1)} km</span>}
                  {open !== null && (
                    <span className={open ? "text-[color:var(--verified)]" : "text-destructive"}>
                      {open ? t("carte_openNow") : t("carte_closedNow")}
                    </span>
                  )}
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function MapSkeleton() {
  const { t } = useApp();
  return (
    <div className="absolute inset-0 grid place-items-center bg-card">
      <div className="flex flex-col items-center gap-2 text-xs text-muted-foreground">
        <Loader2 size={20} className="animate-spin text-primary" />
        {t("carte_loadingMap")}
      </div>
    </div>
  );
}

function FilterChip({ children, active }: { children: React.ReactNode; active?: boolean }) {
  return (
    <div
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur transition-all",
        active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/95 text-foreground",
      )}
    >
      {children}
    </div>
  );
}

function FlashSheet({ flash, onClose }: { flash: any; onClose: () => void }) {
  const { t } = useApp();
  const remaining = formatFlashRemaining(flash.expires_at, {
    expired: t("flash_expired"),
    hoursLeft: (n) => `${n} ${t("flash_hoursLeft")}`,
    daysLeft: (n) => `${n} ${t("flash_daysLeft")}`,
  });
  return (
    <div className="absolute inset-x-0 bottom-0 z-[500] animate-in slide-in-from-bottom-6 rounded-t-3xl border-t border-primary/30 bg-card p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] shadow-2xl">
      <button onClick={onClose} className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-accent">
        <X size={16} />
      </button>
      <div className="flex items-center gap-3">
        <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-accent text-2xl">
          {flash.images?.[0] ? <img src={flash.images[0]} alt="" className="h-full w-full object-cover" /> : "⚡"}
        </div>
        <div className="min-w-0 flex-1">
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">⚡ {t("flash_title")}</span>
          <p className="mt-1 truncate text-sm font-bold">{flash.title}</p>
          <p className="text-sm font-bold text-primary">{flash.price_xaf.toLocaleString("fr-FR")} FCFA</p>
          <p className="truncate text-xs text-muted-foreground">{flash.neighborhood}, {flash.city} · {t("flash_expiresIn")} {remaining}</p>
        </div>
      </div>
      <Link to={`/flash/${flash.id}`} className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl gold-gradient py-2.5 text-sm font-bold">
        {t("common_seeMore")}
      </Link>
    </div>
  );
}

function ShopSheet({
  shop,
  onClose,
  onRoute,
  userLocation,
}: {
  shop: any;
  onClose: () => void;
  onRoute: (s: any) => void;
  userLocation: GeoPoint | null;
}) {
  const navigate = useNavigate();
  const { session } = useAuth();
  const { t } = useApp();
  const dt = useDt();
  const { data: products = [] } = useProducts(shop.id);
  const { data: catalog = [] } = useShopCatalog(shop.id);
  const stockItems = useMemo(
    () => catalog.filter((p: any) => p.availability_status && p.availability_status !== "unknown").slice(0, 4),
    [catalog],
  );
  const { data: reviews = [] } = useReviews(shop.id);
  const startConversation = useStartConversation();
  const sendMessage = useSendMessage();
  const previews = products.slice(0, 3);
  const avgRating = reviews.length ? (reviews.reduce((s: number, r: any) => s + r.rating, 0) / reviews.length).toFixed(1) : null;
  const [showGuestPrompt, setShowGuestPrompt] = useState(false);

  useEscapeToClose(true, onClose);

  async function handleContact() {
    if (!session) return setShowGuestPrompt(true);
    if (session.user.id === shop.owner_id) return toast.error(t("carte_ownShop"));
    const conv = await startConversation.mutateAsync({ sellerId: shop.owner_id, shopId: shop.id });
    navigate(`/messages/${conv.id}`);
  }

  async function handleDeliveryRequest() {
    if (!session) return setShowGuestPrompt(true);
    if (!userLocation) return toast.error(t("carte_enableLocationFirst"));
    const conv = await startConversation.mutateAsync({ sellerId: shop.owner_id, shopId: shop.id });
    await sendMessage.mutateAsync({
      conversationId: conv.id,
      text: t("carte_deliveryMessage"),
      sharedLat: userLocation.lat,
      sharedLng: userLocation.lng,
    });
    toast.success(t("carte_positionSent"));
    navigate(`/messages/${conv.id}`);
  }

  return (
    <div className="absolute inset-x-0 bottom-0 z-[500] max-h-[75vh] animate-in slide-in-from-bottom-6 overflow-y-auto rounded-t-3xl border-t border-border bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl">
      <button onClick={onClose} aria-label={t("common_close")} className="mx-auto mb-3 block h-1.5 w-12 rounded-full bg-muted-foreground/40" />
      <button
        onClick={onClose}
        aria-label={t("common_close")}
        className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-background/80 text-muted-foreground backdrop-blur transition-colors hover:bg-accent hover:text-foreground"
      >
        <X size={16} />
      </button>
      <div className="flex items-center gap-3">
        <div className="relative">
          <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl gold-gradient text-2xl shadow-lg shadow-primary/20">
            {shop.logo_url ? <img src={shop.logo_url} alt="" className="h-full w-full object-cover" /> : "🏪"}
          </div>
          {shop.verified && (
            <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-[color:var(--verified)] text-background text-[10px]">✓</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate text-base font-bold">{shop.name}</h3>
            {shop.verified && <VerifiedBadge />}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
            {avgRating && (
              <span className="flex items-center gap-0.5 text-foreground">
                <Star size={12} className="fill-primary text-primary" />
                <span className="font-semibold">{avgRating}</span>
              </span>
            )}
            {shop.distanceKm != null && (
              <>
                <span>•</span>
                <span>{shop.distanceKm.toFixed(1)} km</span>
              </>
            )}
          </div>
        </div>
      </div>

      {stockItems.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{dt("map_productsHere")}</p>
          {stockItems.map((p: any) => (
            <Link to={`/produit/${p.id}`} key={p.id} className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold">{p.name}</p>
                <FreshnessText confirmedAt={p.confirmed_at ?? p.availability_confirmed_at} status={p.effective_status} />
              </div>
              <span className="shrink-0 text-xs font-bold text-primary">{formatXAF(p.price_xaf)}</span>
              <AvailabilityBadge status={p.effective_status ?? "unknown"} compact />
            </Link>
          ))}
          <p className="text-[10px] text-muted-foreground">{dt("st_not_a_reservation")}</p>
        </div>
      )}

      {previews.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {previews.map((p: any) => (
            <Link to={`/produit/${p.id}`} key={p.id} className="aspect-square overflow-hidden rounded-lg bg-accent">
              {p.images?.[0] ? <img src={p.images[0]} alt={p.name} className="h-full w-full object-cover" /> : null}
            </Link>
          ))}
        </div>
      )}

      <div className="mt-4 grid grid-cols-3 gap-2">
        <button onClick={handleContact} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary py-2.5 text-xs font-semibold text-primary-foreground">
          <MessageCircle size={14} /> {stockItems.length > 0 ? dt("map_confirmWithShop") : t("carte_contact")}
        </button>
        <button onClick={() => onRoute(shop)} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-background py-2.5 text-xs font-semibold hover:bg-accent">
          <Navigation size={14} /> {t("carte_route")}
        </button>
        <button onClick={handleDeliveryRequest} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-background py-2.5 text-xs font-semibold hover:bg-accent">
          <PackageSearch size={14} /> {t("carte_delivery")}
        </button>
      </div>

      <Link to={`/boutique/${shop.id}`} className="mt-3 block rounded-xl border border-border bg-background py-2.5 text-center text-xs font-semibold">
        {t("carte_viewShop")}
      </Link>
      <GuestPrompt open={showGuestPrompt} onClose={() => setShowGuestPrompt(false)} />
    </div>
  );
}

function RouteSheet({
  shop,
  userLocation,
  routeData,
  routeLoading,
  routeProfile,
  onProfileChange,
  onClose,
}: {
  shop: any;
  userLocation: GeoPoint | null;
  routeData: RouteResult | ApproximateRoute | null;
  routeLoading: boolean;
  routeProfile: "foot" | "driving";
  onProfileChange: (p: "foot" | "driving") => void;
  onClose: () => void;
}) {
  const { t } = useApp();
  const [expanded, setExpanded] = useState(false);

  if (!userLocation) {
    return (
      <div className="absolute inset-x-0 bottom-0 z-[500] rounded-t-3xl border-t border-border bg-card p-5 shadow-2xl">
        <p className="text-sm text-muted-foreground">{t("carte_routeNeedsLocation")}</p>
        <button onClick={onClose} className="mt-3 w-full rounded-xl border border-border py-2.5 text-sm font-semibold">
          {t("common_close")}
        </button>
      </div>
    );
  }

  const km = routeData ? (routeData.distanceM / 1000).toFixed(routeData.distanceM < 1000 ? 0 : 1) : null;
  const mins = routeData && routeData.durationS != null ? Math.round(routeData.durationS / 60) : null;

  return (
    <div className="absolute inset-x-0 bottom-0 z-[500] max-h-[70vh] overflow-y-auto rounded-t-3xl border-t border-border bg-card shadow-2xl">
      <div className="sticky top-0 flex items-center gap-2 border-b border-border bg-card p-4">
        <div className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-accent">
          {shop.logo_url ? <img src={shop.logo_url} alt="" className="h-full w-full object-cover" /> : "🏪"}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">{shop.name}</p>
          {routeData ? (
            <p className="text-xs text-muted-foreground">
              {routeData.distanceM < 1000 ? `${Math.round(routeData.distanceM)} m` : `${km} km`}
              {mins != null && ` • ${mins} min`}
              {routeData.approximate && ` • ${t("carte_routeApproximate")}`}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">{routeLoading ? t("carte_routeCalculating") : ""}</p>
          )}
        </div>
        <button onClick={onClose} aria-label={t("common_close")} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent">
          <X size={16} />
        </button>
      </div>

      <div className="flex gap-2 p-3">
        <button
          onClick={() => onProfileChange("foot")}
          className={cn("flex-1 rounded-xl border py-2 text-xs font-bold", routeProfile === "foot" ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground")}
        >
          🚶 {t("carte_profileWalk")}
        </button>
        <button
          onClick={() => onProfileChange("driving")}
          className={cn("flex-1 rounded-xl border py-2 text-xs font-bold", routeProfile === "driving" ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground")}
        >
          🚗 {t("carte_profileDrive")}
        </button>
      </div>

      {routeLoading && (
        <div className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 size={16} className="animate-spin" /> {t("carte_routeCalculating")}
        </div>
      )}

      {routeData?.approximate && !routeLoading && (
        <p className="mx-3 mb-2 rounded-xl bg-accent p-3 text-xs text-muted-foreground">{t("carte_routeApproximateHint")}</p>
      )}

      {routeData && !routeData.approximate && routeData.steps.length > 0 && !routeLoading && (
        <div className="px-3 pb-4">
          <button onClick={() => setExpanded((v) => !v)} className="mb-2 flex w-full items-center justify-between text-xs font-semibold text-muted-foreground">
            {t("carte_routeSteps")}
            <ChevronDown size={14} className={cn("transition-transform", expanded && "rotate-180")} />
          </button>
          {expanded && (
            <ol className="space-y-2.5">
              {routeData.steps.map((s, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm">
                  <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-primary/15 text-[10px] font-bold text-primary">{i + 1}</span>
                  <span className="flex-1">{s.instruction}</span>
                  {s.distanceM > 0 && <span className="shrink-0 text-xs text-muted-foreground">{s.distanceM < 1000 ? `${Math.round(s.distanceM)} m` : `${(s.distanceM / 1000).toFixed(1)} km`}</span>}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
