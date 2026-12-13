# Audit initial de DabbyMarket

> Périmètre : archive `dabbymarket-main (9).zip`, analysée dans un environnement **sans accès** à votre projet Supabase de production, sans appareil Android/iOS et sans clé d'API tierce. Chaque constat ci-dessous a été vérifié dans le code ou sur une base PostgreSQL 16 rejouée (migrations 0001→0023 + 0026→0030 ; 0024/0025 exigent PostGIS, absent de l'environnement). Ce qui ne peut pas être vérifié est classé « non vérifiable ».

## 1. Cartographie réelle

| Zone | Constat vérifié |
|---|---|
| Frontend | React + TypeScript + Vite, Tailwind, React Query, React Router. Pages actives dans `src/pages` (≈ 7 300 lignes ; `Carte.tsx` 1 275, `Admin.tsx` 978). Routes déclarées dans `src/App.tsx`. |
| Backend | Supabase : 30 migrations SQL, 3 fonctions Edge actives (`la-guerite-chat`, `payment-webhook`, `route`). |
| Carte | Leaflet / MapLibre (chunk `map-view` ≈ 1,1 Mo, chargé à la demande). |
| PWA | `public/sw.js` : pré-cache de la coquille + cache d'exécution. Capacitor présent (`android/`). |
| Planification | `pg_cron` déjà utilisé par 0012, 0016, 0018, 0020–0022. |

## 2. Doublons et code mort (vérifié : aucune référence depuis `src/`, `tsconfig`, `vite.config`)

| Élément | Constat | Décision |
|---|---|---|
| `src1/` (anciens composants) | Ancienne génération de `app-shell`, `bottom-nav`, `la-guerite-chat`, `map-view`… non importée | Déplacé dans `_legacy/` (non supprimé, historique Git conservé) |
| `src/pages2/` (14 pages) | Anciennes pages, non routées. **Sont dans `src/` : Tailwind scannait leurs classes** et gonflait le CSS | Déplacé dans `_legacy/pages2/` |
| `supabase1/` (copie des fonctions Edge) | Anciennes versions de `la-guerite-chat` et `payment-webhook` : risque de déployer la mauvaise | Déplacé dans `_legacy/supabase1/` |
| `package1.json` | Ancienne liste de dépendances | Déplacé dans `_legacy/` |

## 3. Problèmes majeurs trouvés

### P1 — La Guérite ne s'appuyait sur aucune donnée DabbyMarket (critique fonctionnel)
- La fonction lisait `systemPrompt` **envoyé par le client** (`const { systemPrompt, messages } = await req.json()`), or le composant actif `la-guerite-chat.tsx` n'envoie **aucun** `systemPrompt`. Résultat : un chatbot généraliste, sans produits, boutiques, disponibilités ni repères. Le comportement « utilise les données réelles » n'existait pas.
- Si un client malveillant envoyait son propre `systemPrompt`, il était concaténé aux règles serveur (6 000 caractères) : vecteur d'injection.
- La clé Gemini passait dans l'URL (`?key=`), donc susceptible d'apparaître dans des journaux.
- Modèle par défaut `gemini-3.6-flash` : nom à confirmer chez le fournisseur ; un nom invalide ne se manifeste que par le secours.
- Dépendance unique à Gemini, aucun délai maximal explicite, quota consommé même en cas d'échec de l'IA, aucune continuité sans IA.

### P2 — Aucun système de notifications hors application (critique produit)
- Recherche exhaustive : **aucune** occurrence de `push`, `PushManager`, `web-push`, `VAPID`, `FCM`, `OneSignal`, `push_subscriptions` dans `public/sw.js`, `src/`, `supabase/`, ni de plugin Capacitor Push. Le « centre de notifications » est une table `notifications` + Supabase Realtime : il ne fonctionne **que application ouverte**.
- Point positif réel : toute la logique métier passe déjà par un entonnoir unique, `dm_push_notification()` (0018), avec déduplication (`dedupe_key`), préférences et plafond quotidien. C'est le bon point d'ancrage.
- Pas de notification de nouveau message (les messages n'avaient qu'un compteur de non-lus).
- Aucune distinction transactionnel / marketing, aucune heure calme, aucune mesure de livraison.

### P3 — Carte au-dessus des fenêtres (bug signalé, cause confirmée)
- Leaflet place ses panneaux à `z-index` 200–700 et ses commandes à 800–1000. Le conteneur `MapContainer` (`absolute inset-0`) **ne créait pas de contexte d'empilement** : ces valeurs entraient en concurrence avec celles du reste de l'application.
- Les fenêtres (`Dialog`, `Sheet`, `Messages`, chat La Guérite) étaient à `z-50` : donc **sous** les couches Leaflet sur la page Carte. Les barres de la carte utilisent `z-[400…950]`.

### P4 — Faille de sécurité : fonction interne exécutable par tout le monde (vérifié)
- `health_deactivate_offers(p_shop uuid)` : `SECURITY DEFINER`, sans contrôle, exécutable par `anon` via l'API RPC. N'importe qui pouvait **désactiver les offres de santé de n'importe quelle boutique**. Elle n'est appelée que par d'autres fonctions définer et par `pg_cron`.
- Même exposition inutile : `health_expire_profiles()`, `grant_welcome_bonus_if_eligible_flash(uuid)`, `bill_quota_overage()` (cette dernière est un no-op depuis 0020), `grant_welcome_bonus_if_eligible(uuid)` ouverte à `anon`.
- `device_signup_log` : seule table du schéma `public` **sans RLS** (accessible en lecture/écriture via l'API). Aucun code ne la référence en dehors de sa création.
- Vérifié sain : les 5 fonctions `admin_*` sans garde apparent appellent bien `admin_check()` ; aucune autre fonction définer sans garde n'a d'effet financier.

### P5 — Fichier `.env` versionné
- `.env` est dans l'archive et `.gitignore` ne l'excluait pas. Il ne contient que l'URL Supabase et la clé **anon** (publique par conception), donc pas de fuite de secret — mais la règle de sécurité était absente. `.env` est maintenant ignoré.

### P6 — PWA / connexion faible
- Navigation « réseau d'abord » **sans délai maximal** : sur une connexion très lente ou intermittente, la page attendait indéfiniment au lieu de servir la version en cache.
- `VERSION` du cache jamais incrémentée.

## 4. Matrice des fonctionnalités

Légende : ✅ preuve obtenue · 🟡 partiel · ❌ absent/cassé · ❓ non vérifiable ici (production/appareil).

| Fonctionnalité | Code | Interface | Backend | Testée | Verdict / action |
|---|---|---|---|---|---|
| Authentification, profils | ✅ | ✅ | ✅ (0001, 0026) | ❓ | Opérationnelle (non testée de bout en bout) |
| Boutiques, produits, catalogue, vitrine | ✅ | ✅ | ✅ (0020) | ❓ | Opérationnelle — conservée |
| Disponibilités, alertes de recherche | ✅ | ✅ | ✅ (0018, rejoué) | SQL rejoué | Opérationnelle ; **pas** de push hors application avant 0031 |
| Notifications internes (centre, Realtime) | ✅ | ✅ | ✅ | ❓ | Opérationnelle, application ouverte uniquement |
| **Push système (Web Push / Android / iOS)** | ❌ | ❌ | ❌ | — | **Ajouté** (Web Push) ; Android natif **préparé, non activé** |
| Nouveau message → notification | ❌ | — | ❌ | — | **Ajouté** (0031) |
| Messagerie | ✅ | ✅ | ✅ | ❓ | Conservée |
| Pépites, recharge, boosts, campagnes | ✅ | ✅ | ✅ (0012, 0029) | partiel | Conservées ; paiement réel non vérifiable ici |
| Fil / marketplace / explorer | ✅ | ✅ | ✅ (0027, 0028, 0030 : appliquées sans erreur) | non | Conservés ; rendu mobile non évalué visuellement |
| DabbyMap (repères, recherche) | ✅ | ✅ | ❓ (0024/0025 exigent PostGIS) | non | **Bug de superposition corrigé** ; reste à valider sur appareil |
| Itinéraires (`route`) | ✅ | ✅ | ❓ (`ROUTING_BASE_URL`) | non | Non vérifiable sans le moteur d'itinéraires |
| Santé | ✅ | ✅ | ✅ (0022) | SQL rejoué | **Faille P4 corrigée** |
| **La Guérite** | 🟡 | ✅ | 🟡 | — | **Reconstruite** (voir architecture cible) |
| Administration | ✅ | ✅ | ✅ (gardes `admin_check`) | contrôle statique | Conservée |
| PWA hors ligne | ✅ | ✅ | — | non | Améliorée (délai réseau) ; test appareil requis |
| Capacitor Android | ✅ | — | — | ❓ | Non modifié ; push natif = action manuelle documentée |

## 5. Limites de cet audit
Aucune exécution contre la production, aucune mesure sur téléphone réel, pas de revue visuelle page par page (pas de navigateur piloté sur l'application), pas de test de charge. Le design system **n'a pas été refondu** (voir `CHANGELOG`, section « reporté »).
