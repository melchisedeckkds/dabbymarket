// DabbyMarket 2.0 — campagnes de visibilité (migration 0029) et pilotage des rails (0027).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { useApp } from "./app-store";

export type Campaign = {
  id: string; target_type: "product" | "shop"; target_id: string; target_name: string | null; label: string; total_pepites: number;
  starts_at: string; ends_at: string; is_active: boolean; impressions: number; opens: number;
};
export type AdminCampaign = Campaign & { owner_name: string | null; boost_ids: string[] };
export type CampaignResults = {
  impressions: number; reach: number; opens: number; contacts: number; routes: number; by_surface: Record<string, number>;
  total_pepites: number; starts_at: string; ends_at: string;
} | null;
export type RailConfig = { key: string; enabled: boolean; position: number; min_items: number; max_items: number; freshness_days: number; sponsored: boolean };

export function useMyCampaigns(enabled = true) {
  return useQuery({
    queryKey: ["my-campaigns"], enabled,
    queryFn: async () => { const { data, error } = await supabase.rpc("my_campaigns"); if (error) throw error; return (data ?? []) as Campaign[]; },
  });
}
export function useCampaignResults(id: string | null) {
  return useQuery({
    queryKey: ["campaign-results", id], enabled: !!id,
    queryFn: async () => { const { data, error } = await supabase.rpc("campaign_results", { p_campaign_id: id }); if (error) throw error; return data as CampaignResults; },
  });
}
export function useCreateCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (i: { targetType: "product" | "shop"; targetId: string; boostCatalogIds: string[] }) => {
      const { data, error } = await supabase.rpc("create_campaign", { p_target_type: i.targetType, p_target_id: i.targetId, p_boost_catalog_ids: i.boostCatalogIds });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["active-boosts", v.targetType, v.targetId] });
      for (const k of ["my-campaigns", "products", "shops", "my-profile"]) qc.invalidateQueries({ queryKey: [k] });
    },
  });
}
export function useAdminCampaigns() {
  return useQuery({
    queryKey: ["admin-campaigns"],
    queryFn: async () => { const { data, error } = await supabase.rpc("admin_campaigns_overview"); if (error) throw error; return (data ?? []) as AdminCampaign[]; },
  });
}
export function useSuspendCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (i: { boostIds: string[]; reason: string }) => {
      for (const id of i.boostIds) {
        const { error } = await supabase.rpc("admin_cancel_boost", { p_boost_id: id, p_reason: i.reason });
        if (error) throw error;
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-campaigns"] }); qc.invalidateQueries({ queryKey: ["feed-rails"] }); },
  });
}
export function useRailConfigs() {
  return useQuery({
    queryKey: ["rail-configs"],
    queryFn: async () => {
      const { data, error } = await supabase.from("discovery_rail_config").select("key, enabled, position, min_items, max_items, freshness_days, sponsored").order("position");
      if (error) throw error;
      return (data ?? []) as RailConfig[];
    },
  });
}
export function useUpdateRail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (r: { key: string; enabled: boolean; position: number; min: number; max: number }) => {
      const { error } = await supabase.rpc("admin_update_rail", { p_key: r.key, p_enabled: r.enabled, p_position: r.position, p_min: r.min, p_max: r.max });
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["rail-configs"] }); qc.invalidateQueries({ queryKey: ["feed-rails"] }); },
  });
}

const fr = {
  cp_title: "Mes campagnes", cp_empty: "Aucune campagne pour le moment. Lancez-en une depuis un article ou une boutique (« Booster »).",
  cp_active: "En cours", cp_ended: "Terminée", cp_impressions: "Impressions", cp_reach: "Personnes atteintes", cp_opens: "Ouvertures",
  cp_ctr: "Taux d'ouverture", cp_contacts: "Contacts", cp_routes: "Itinéraires", cp_surfaces: "Où vous avez été vu",
  cp_note: "Impressions mesurées uniquement sur les surfaces instrumentées (Explorer, rails du fil, accueil). Contacts et itinéraires proviennent des actions réellement enregistrées.",
  cp_nodata: "Pas encore de données.", cp_period: "Période", cp_cost: "Coût", cp_product: "Article", cp_shop: "Boutique", cp_back: "Retour",
  cp_mode_single: "Un boost", cp_mode_campaign: "Campagne", cp_campaignHint: "Combinez jusqu'à 4 boosts de types différents en une seule opération. Prix = somme des tarifs affichés, sans remise.",
  cp_total: "Total", cp_launch: "Lancer la campagne", cp_launched: "Campagne lancée", cp_failed: "Échec de la campagne", cp_seeAll: "Voir mes campagnes",
  sf_tab: "Fil & campagnes", sf_rails: "Rails de découverte", sf_railsHint: "Position = insérer le rail après N publications. Un rail sous son minimum d'éléments n'est pas affiché.",
  sf_enabled: "Activé", sf_position: "Position", sf_min: "Min.", sf_max: "Max.", sf_save: "Enregistrer", sf_saved: "Rail mis à jour", sf_sponsoredRail: "Sponsorisé",
  sf_campaigns: "Campagnes de visibilité", sf_noCampaigns: "Aucune campagne.", sf_suspend: "Suspendre", sf_suspendReason: "Motif de la suspension",
  sf_suspended: "Campagne suspendue", sf_owner: "Vendeur", sf_confirmSuspend: "Suspendre tous les boosts de cette campagne ? Aucun remboursement automatique.",
  sf_rail_new_shops: "Nouveaux commerces", sf_rail_new_products: "Nouveautés", sf_rail_sponsored_products: "Sélection sponsorisée",
};
const en: typeof fr = {
  cp_title: "My campaigns", cp_empty: "No campaigns yet. Start one from an item or a shop (“Boost”).",
  cp_active: "Running", cp_ended: "Ended", cp_impressions: "Impressions", cp_reach: "People reached", cp_opens: "Opens",
  cp_ctr: "Open rate", cp_contacts: "Contacts", cp_routes: "Directions", cp_surfaces: "Where you were seen",
  cp_note: "Impressions are measured on instrumented surfaces only (Explore, feed rails, home). Contacts and directions come from actions actually recorded.",
  cp_nodata: "No data yet.", cp_period: "Period", cp_cost: "Cost", cp_product: "Item", cp_shop: "Shop", cp_back: "Back",
  cp_mode_single: "Single boost", cp_mode_campaign: "Campaign", cp_campaignHint: "Combine up to 4 boosts of different types in one purchase. Price = sum of the listed prices, no discount.",
  cp_total: "Total", cp_launch: "Launch campaign", cp_launched: "Campaign launched", cp_failed: "Campaign failed", cp_seeAll: "See my campaigns",
  sf_tab: "Feed & campaigns", sf_rails: "Discovery rails", sf_railsHint: "Position = insert the rail after N posts. A rail below its minimum item count is not shown.",
  sf_enabled: "Enabled", sf_position: "Position", sf_min: "Min.", sf_max: "Max.", sf_save: "Save", sf_saved: "Rail updated", sf_sponsoredRail: "Sponsored",
  sf_campaigns: "Visibility campaigns", sf_noCampaigns: "No campaigns.", sf_suspend: "Suspend", sf_suspendReason: "Reason for suspension",
  sf_suspended: "Campaign suspended", sf_owner: "Seller", sf_confirmSuspend: "Suspend all boosts of this campaign? No automatic refund.",
  sf_rail_new_shops: "New businesses", sf_rail_new_products: "What's new", sf_rail_sponsored_products: "Sponsored selection",
};
export type CpKey = keyof typeof fr;
export function useCpT() {
  const { lang } = useApp();
  return (k: CpKey): string => (lang === "en" ? en[k] : fr[k]) ?? fr[k] ?? k;
}
