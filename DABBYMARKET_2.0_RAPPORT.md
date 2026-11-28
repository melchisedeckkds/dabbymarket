# DabbyMarket 2.0 — Rapport d'audit, décisions et mise en œuvre (lot 1)

Date : 28 novembre 2026 · Base : dépôt `dabbymarket-main_8.zip` (migrations 0001→0025)

## Statuts utilisés
Conçu · Implémenté · Testé · Validé · Déployé. **Rien n'est « Déployé » ni « Validé »** : les migrations ont été testées sur un PostgreSQL 16 local (0001→0023 + 0026/0027 ; 0024/0025 non rejouées : PostGIS absent) et le frontend compilé/construit avec un navigateur simulant les réponses serveur. Aucun test sur votre projet Supabase réel.

---
## Livrable 1 — Audit (faits vérifiés dans le code)

**Architecture** : React 19 + TypeScript + Vite + Tailwind 4, TanStack Query, Supabase (RLS + RPC SECURITY DEFINER), Capacitor Android, PWA. ~23 000 lignes TS ; 25 migrations ; 3 fonctions Edge (`la-guerite-chat`, `payment-webhook`, `route`). `tsc -b` : 0 erreur avant et après.

**Constats clés**
| # | Constat | Gravité |
|---|---|---|
| 1 | `profiles` lisible par tous **avec la colonne `phone`** ; les requêtes `profiles(*)` (fil, commentaires, avis, suggestions) renvoyaient le téléphone de chaque auteur à tout visiteur anonyme | **P0** |
| 2 | `conversations` : UPDATE sans `WITH CHECK` → un participant pouvait changer `buyer_id/seller_id` ou s'attribuer `order_confirmed` | P0 |
| 3 | `posts` : aucune limite de taille, de volume, aucun statut/modération, aucune modification possible | P1 |
| 4 | Le fil est assemblé **dans le navigateur** (produits + posts + flash chargés séparément, filtrés côté client) | P1 |
| 5 | `posts`, `likes`, `comments`, `follows`, `notifications`, `boosts`, `flash_listings` existent déjà → **un second système social serait un doublon** | décision |
| 6 | `views` : insertion publique `with check (true)` → statistiques/popularité falsifiables (à traiter avant de facturer sur des impressions) | P1 (non traité) |
| 7 | `.env` (clé anon, publique par nature) est versionné ; dossiers morts `src1/`, `pages2/`, `supabase1/`, `package1.json`, zips dans `src/` | P2 |
| 8 | Points déjà solides : balance protégée par triggers (0017), paiement durci (0023), RPC de dépense atomiques, quota IA serveur, règles santé | conserver |

Non audité faute d'accès : projet Supabase réel (données, secrets, cron), performances réelles sur Android d'entrée de gamme, coûts réels (Gemini, tuiles, stockage).

## Livrable 2 — Analyse critique de la vision 2.0
- **Conserver** : Pépites, packs, 17 offres, boosts, fiabilité, disponibilité, santé. Les 17 offres = 13 boosts (`boost_catalog`) + 3 Ventes Flash + 1 emplacement de vitrine — cohérent avec le code.
- **Corriger** : les documents proposent des tables `posts`, `follows`, `post_reactions`, `post_comments`… → **elles existent déjà** (`posts`, `likes`, `comments`, `follows`). On étend, on ne duplique pas.
- **Reporter** : API/PostGIS-recherche avancée, recommandations ML, paiements intégrés (contredit la décision « Contact »), Dabby Business.
- **Risque** : facturer des campagnes « mesurables » sans impressions fiables (cf. constat 6). Ne pas vendre de résultats avant le lot « mesure ».

## Livrable 3/4 — Recommandations et architecture cible
Monolithe modulaire sur l'existant : **un seul moteur de contenu = `posts` typé** (`social`, `shop_new`, `products_new`, extensible par ajout au CHECK + un rendu client). Le fil est servi par RPC (`feed_posts`, `feed_rails`), les rails sont configurés en base (`discovery_rail_config`), le sponsorisé réutilise `boosts` (aucun nouveau système de facturation). DabbyMap reste relié par `shops`/`landmarks` (aucune coordonnée copiée).

## Matrice de décision
| Fonctionnalité | État actuel | Décision | Solution | Prio | Statut |
|---|---|---|---|---|---|
| Téléphones exposés | Fuite | Corriger | Privilèges par colonne + `my_profile()`, `admin_profile_phones()`, `admin_profiles()` (0026) | P0 | Implémenté, testé local |
| Conversations modifiables | Faille | Corriger | Mise à jour directe interdite (0026) | P0 | Implémenté, testé local |
| Moteur de publications | `posts` basique | Étendre | Colonnes type/statut/visibilité/shop/payload/auto_key (0027) | P1 | Implémenté, testé local |
| Annonce auto boutique | Absente | Créer | Trigger + clé unique `shop_new:<id>` (idempotent) | P1 | Implémenté, testé local |
| Annonce auto produits | Absente | Créer | 1 publication groupée / boutique / jour | P1 | Implémenté, testé local |
| Anti-spam publications | Absent | Créer | 2000 car., 20/jour (`app_config`), colonnes figées | P1 | Implémenté, testé local |
| Fil serveur + tri Pour vous/Récent | Client | Remplacer | `feed_posts` (curseur / score) | P1 | Implémenté, testé (simulé) |
| Rails (Nouveaux commerces, Nouveautés, Sponsorisé) | Absents/partiels | Créer | `feed_rails` + config admin | P1 | Implémenté, testé (simulé) |
| Produits disponibles (rail) | `NowAvailableStrip` | Conserver | déjà conforme (statut périmé exclu) | — | Existant |
| Boosts → campagnes unifiées | 6 boosts séparés | Transformer | Lot suivant (campagnes, placements, impressions) | P1 | Conçu |
| Statistiques/impressions fiables | `views` ouvert | Corriger puis créer | Dédoublonnage + impressions qualifiées | P1 | Conçu |
| Communautés | Absentes | Créer | Réutiliser `profiles`/`posts` (`visibility='community'` déjà prévu) | P2 | Conçu |
| Services/Offres/Autres (pages Explorer) | Absents | Créer | Après stabilisation du fil | P2 | Conçu |
| Abonnements Pro/Business | Non déployés | Créer | `subscription_plans` + `merchant_entitlements`, séparés des Pépites | P2 | Conçu |
| Recherche transversale | `catalog_search` | Enrichir | Étendre à publications/services | P2 | Conçu |
| Recommandations avancées | Règles simples | Reporter | Données d'abord | P3 | Conçu |
| Nettoyage dépôt (`src1`, `pages2`, zips, `.env`) | — | Supprimer (avec accord) | Non fait : suppression = décision vôtre | P2 | Non fait |

## Livrable 5 — Plan de migration
- `0026_securite_profils_conversations.sql` — **à appliquer APRÈS déploiement du frontend de ce lot**.
- `0027_fil_marketplace.sql` — peut être appliquée seule (le frontend antérieur ne lit pas `feed_posts` ; l'ancien code lit `posts` : compatible, sauf `profiles(*)` si 0026 est déjà appliquée).
- Ordre sûr : (1) sauvegarde ; (2) appliquer 0027 ; (3) déployer le frontend ; (4) appliquer 0026 ; (5) vérifier ; retours arrière `ROLLBACK_0026/0027.sql`.
- 0027 supprime des données **seulement** au retour arrière (annonces automatiques). Aucune modification de prix, solde ou transaction.

## Livrable 6 — Plan de réalisation (suite)
1. Lot 2 — mesure fiable (impressions qualifiées dédoublonnées, `views` durci) ; 2. campagnes unifiées (`visibility_campaigns`, placements, plafonds de fréquence, mention Sponsorisé) en réutilisant `purchase_boost` et `boost_catalog` ; 3. pages Explorer (Produits, Boutiques, Services, Offres) avec filtres serveur ; 4. communautés ; 5. abonnements ; 6. Guérite : comptabilité de coût par requête.
Critères d'acceptation transverses : fonctionne, RLS vérifiée, mobile, états chargement/erreur, test, documenté.

## Livrable 7 — Mise en œuvre réelle (fichiers)
**Migrations** : `supabase/migrations/0026_*.sql`, `0027_*.sql` ; rollbacks `supabase/rollbacks/ROLLBACK_0026.sql`, `ROLLBACK_0027.sql` ; tests `supabase/tests/test_0026_0027.sql`.
**Frontend** : nouveaux `src/lib/feed.ts`, `src/lib/feed-i18n.ts`, `src/components/feed-cards.tsx` ; modifiés `src/pages/Marche.tsx`, `src/lib/queries.ts`, `src/lib/auth.tsx`, `src/pages/Admin.tsx`, `src/pages/Profil.tsx`.
Comportements : tri « Pour vous / Récent » ; annonces automatiques (boutique, articles) avec J'aime/commentaire/partage/Suivre ; rails insérés aux positions configurées ; rail sponsorisé étiqueté, rotation équitable, exclut boutiques peu fiables, santé et articles épuisés ; le numéro de téléphone n'apparaît plus sur les profils publics (retiré de la page Profil).

## Livrable 8 — Rapport final : limites et prochaines étapes
- **Non fait** : communautés, pages Services/Offres/Autres, campagnes unifiées, impressions, abonnements, UI d'administration des rails (modifiable via `admin_update_rail`, sans écran), republication, « Je recherche ».
- Le tri « Pour vous » est un score à règles (fraîcheur, interactions, boutique suivie, ville) ; la ville n'est pas encore transmise par l'interface (paramètre prêt).
- Les rails ne comptent pas encore d'impression : **ne pas vendre de statistiques** avant le lot mesure.
- Les posts publiés avant 0027 restent `social` et visibles ; les boutiques des 30 derniers jours reçoivent une annonce (date d'origine conservée).
- Tests : SQL en local uniquement ; à rejouer sur une copie de votre base avant production.

---

## LOT 2 — Explorer, rails admin, campagnes de visibilité (28/11/2026)

**Statut : Implémenté · Testé en local (PostgreSQL 16 + navigateur avec données simulées) · NON Déployé · NON Validé en production.**

### Format retenu par catégorie (migration 0028 + `explore-view.tsx`)
| Vue | Format de carte | Filtres / tris propres |
|---|---|---|
| Produits | grille 2 colonnes, photo, prix, état, disponibilité, boutique·quartier | catégorie, quartier, état, prix, disponibles seulement, vérifiées ; tri récent/disponibles/prix |
| Services | carte horizontale : prestataire, tarif + unité, conditions, quartier (pas d'« état » ni de stock) | quartier, prix, vérifiées ; tri récent/prix |
| Offres | Ventes Flash : grande photo, compte à rebours, négociable, badge sponsorisé | catégorie, quartier, état, prix ; tri « se termine bientôt » par défaut |
| Boutiques | ligne : logo, note, vérifiée, nombre d'articles | catégorie, quartier, vérifiées ; tri récent/note/nom |
| Autres | publications de la communauté (texte + photo, j'aime, commentaires) | aucun filtre (volontairement) |
« Tous » conserve le fil du lot 1 (annonces auto, rails, publications).

### Campagnes de visibilité (migration 0029)
- Une campagne = 1 à 4 boosts EXISTANTS de types différents achetés atomiquement via `purchase_boost` ; prix = somme des tarifs du catalogue, aucune remise, Accueil/Flash exclus. Échec d'un composant ⇒ rien n'est débité.
- Mesure : `visibility_events` (uniquement cibles avec boost actif, dédoublonné par acteur/cible/événement/surface/heure, plafond 300/jour/acteur, propriétaire exclu). Contacts/itinéraires lus dans `interaction_traces`.
- Écrans : onglet Admin « Fil & campagnes » (édition des rails, vue d'ensemble, suspension via `admin_cancel_boost`, sans remboursement automatique) ; « Mes campagnes » (/campagnes) ; mode « Campagne » dans le sélecteur de boost.

### Limites assumées
- Impressions mesurées seulement sur les surfaces instrumentées (Explorer ; le reste à brancher : rails du fil, accueil, carte, recherche).
- « Offres » = Ventes Flash (aucune donnée ancien/nouveau prix n'existe pour des promotions de boutique).
- Politique de remboursement en cas de suspension : décision métier à valider.
- Ordre d'application : 0027 → 0028 → 0029 → déployer le frontend → 0026 en dernier. Retours arrière : `supabase/rollbacks/ROLLBACK_00xx.sql`.
