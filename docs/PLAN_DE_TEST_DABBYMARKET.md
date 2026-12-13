# Plan de test — résultats réellement obtenus et tests restant à faire

## 1. Exécutés dans cet environnement

| Suite | Commande | Résultat |
|---|---|---|
| Typage TypeScript | `npx tsc -b` | ✅ aucune erreur |
| Build de production | `npm run build` | ✅ |
| Tests unitaires (Vitest) | `npm test` | ✅ **56 / 56** — fournisseur IA (17), La Guérite (20), répartiteur push (19) |
| Tests SQL migration 0031 | `psql -f supabase/tests/test_0031_notifications.sql` | ✅ **40 / 40** sur PostgreSQL 16 |
| Rejeu des migrations | 0001→0023, 0026→0030, 0031, 0032 | ✅ sans erreur. **0024/0025 : non rejouées** (PostGIS absent) |
| Idempotence 0031 / retour arrière | rejouée 2×, `ROLLBACK_0031`, remontée, `ROLLBACK_0032`, remontée | ✅ |
| Audit droits d'exécution / RLS | requêtes sur `pg_proc`, `pg_class` | ✅ a révélé P4 (corrigé en 0032) |

### Couverture notable
- **Guérite** : intentions FR/EN, exemple « bouteille de gaz de 12,5 kg » (un test a **trouvé et fait corriger** un bug de décimale), santé → refus sûr, aucun résultat → message explicite, disponibilité périmée signalée, injection de rôle `system` neutralisée, bascule de modèle sur 429 / erreur réseau / délai, tous modèles en échec.
- **Notifications (SQL)** : heures calmes (dont fuseau invalide), consentement marketing, 1 marketing/jour, message sans contenu privé, regroupement des rafales, plafond non appliqué au transactionnel, pas de double envoi, retry avec délai, 410 → appareil révoqué, changement de compte sur un appareil, clic vérifié (un tiers ne peut pas marquer), statistiques réservées aux admins, endpoint illisible côté client.

### Mesure de taille (avant / après, build local)
| | Avant | Après |
|---|---|---|
| JS total | 2 424 884 o | 2 438 098 o (+13 Ko : écran et bibliothèque push) |
| CSS total | 202 358 o | 163 517 o (−19 % : les classes de `pages2` ne sont plus scannées) |
| Chunk carte | 1 101 699 o | inchangé |
**Aucune mesure sur téléphone réel** (temps de chargement, fluidité, mémoire) : non réalisée.

## 2. Non exécutés — à faire avant l'ouverture au public
| # | Test | Pourquoi non fait |
|---|---|---|
| 1 | Envoi réel de bout en bout (VAPID → téléphone) | Pas de clés ni d'appareil |
| 2 | Android réel : PWA installée, écran verrouillé, économiseur de batterie | Appareil requis |
| 3 | iOS 16.4+ : PWA sur l'écran d'accueil | Appareil requis |
| 4 | La Guérite avec un vrai fournisseur ; 50–100 questions réelles ; mesure de latence et de coût | Clés absentes |
| 5 | Fonction Edge en conditions réelles (Deno) : `la-guerite-chat`, `push-dispatch` | Les modules purs sont testés ; l'assemblage Deno **n'a pas été exécuté** |
| 6 | RLS : tests par rôle (anon, acheteur, commerçant, admin) sur toutes les tables | Seul un audit statique des droits a été fait |
| 7 | Migrations 0024/0025 (PostGIS) et mise à niveau sur **copie de la base de production** | Pas d'accès |
| 8 | Superposition carte/fenêtres sur appareil (Chrome Android, Safari iOS) | Correctif appliqué, **non vérifié visuellement** |
| 9 | Parcours acheteur et commerçant (§9 du cahier des charges) de bout en bout | Pas de production ; pas de test E2E |
| 10 | Recharge / paiement, double exécution | Pas de prestataire |
| 11 | Réseau lent (3G simulée), hors ligne, faible mémoire | Non réalisé |
| 12 | Test de charge ; sauvegarde et **restauration vérifiée** | Non réalisés |

## 3. Procédure SQL reproductible
Base jetable avec schémas Supabase factices (`auth`, `storage`, `cron`, rôles `anon/authenticated/service_role`), puis `bash supabase/tests/run_sql_tests.sh`. Sur un projet Supabase local (`supabase start`), les schémas existent déjà.
