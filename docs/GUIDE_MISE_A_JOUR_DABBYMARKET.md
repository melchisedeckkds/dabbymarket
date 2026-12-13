# Guide de mise à jour DabbyMarket

> **Statut honnête** : le code est prêt et testé *dans la mesure indiquée* dans `PLAN_DE_TEST_DABBYMARKET.md`. **Rien n'a été déployé, aucune migration n'a été appliquée sur votre Supabase.** Une application qui compile n'est pas une application prête pour la production : suivez la checklist §G.

## A. État initial
Voir `docs/AUDIT_INITIAL_DABBYMARKET.md` (problèmes P1 à P6, matrice des fonctionnalités).

## B. Architecture cible
Voir `docs/ARCHITECTURE_CIBLE_DABBYMARKET.md`.

## C. Liste des modifications
Voir `docs/CHANGELOG_DABBYMARKET.md` (fichier, avant, après, risque, test).

## D. Migrations SQL (ordre strict)

| Ordre | Fichier | Objectif | Retour arrière |
|---|---|---|---|
| 1 | `0031_notifications_push.sql` | Push : `push_subscriptions`, `notification_deliveries`, préférences étendues, classes, triggers, RPC, message, digest, stats | `supabase/rollbacks/ROLLBACK_0031.sql` |
| 2 | `0032_durcissement_fonctions_internes.sql` | Retrait des droits publics sur 5 fonctions internes ; RLS `device_signup_log` | `ROLLBACK_0032.sql` |

**Prérequis** : migrations 0001→0030 déjà appliquées chez vous. Les deux sont **additives et idempotentes** (rejouées deux fois en test). 0031 dépend de `notifications`, `notification_prefs`, `dm_push_notification`, `conversations`, `messages`, `follows`, `products`, `dm_is_admin`, `config_int` (toutes préexistantes).

**Tables** : `push_subscriptions` (id, user_id, provider, endpoint *(secret)*, p256dh, auth, platform, device_label, révocation…), `notification_deliveries` (statut, tentatives, planification, `clicked_at`…). **Colonnes ajoutées** : `notification_prefs.{push_enabled, message_notifs, marketing_enabled, digest_enabled, quiet_start, quiet_end, timezone}` ; `notifications.push_class`. **Triggers** : `trg_enqueue_push` (notifications), `trg_notify_new_message` (messages). **RLS** : voir architecture §3.

**Procédure** : 1) **sauvegardez** (Dashboard → Database → Backups, ou `pg_dump`) ; 2) essayez d'abord sur une **branche Supabase / copie** ; 3) SQL Editor → collez `0031` puis `0032` ; 4) vérifiez :
```sql
select count(*) from push_subscriptions;                       -- 0, pas d'erreur
select has_function_privilege('anon','health_deactivate_offers(uuid)','execute');  -- false
select relrowsecurity from pg_class where relname='device_signup_log';             -- true
```
5) Les nouveaux types de notification (`message`, `digest`, `reactivation`) sont acceptés par la contrainte.
> La contrainte `notifications_kind_check` est recréée avec les types d'origine + 3 nouveaux. Si vous avez ajouté des types hors dépôt, ajoutez-les dans 0031 avant de l'appliquer.

## E. Configuration

### E.1 Notifications (Web Push)
1. `npx web-push generate-vapid-keys` → clé publique / privée.
2. Frontend : `VITE_VAPID_PUBLIC_KEY=<publique>` (variable du build/hébergeur).
3. Secrets : `supabase secrets set VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… VAPID_SUBJECT=mailto:vous@domaine PUSH_DISPATCH_SECRET=$(openssl rand -hex 32)`
4. **Ne régénérez jamais** les clés VAPID une fois en service : tous les abonnements deviendraient invalides.
5. Planification (SQL Editor ; `pg_cron` est déjà utilisé par le projet ; `pg_net` à activer dans Database → Extensions). Mettez le secret dans Vault (`push_dispatch_secret`) :
```sql
select cron.schedule('dm-push-dispatch', '* * * * *', $$
  select net.http_post(
    url := 'https://<REF>.functions.supabase.co/push-dispatch',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-dispatch-secret', (select decrypted_secret from vault.decrypted_secrets where name='push_dispatch_secret')),
    body := '{}'::jsonb) $$);
select cron.schedule('dm-digest',       '0 7 * * *',  $$select dm_generate_daily_digest()$$);    -- 08 h Douala
select cron.schedule('dm-reactivation', '0 10 * * *', $$select dm_generate_reactivation()$$);    -- 11 h Douala
```
(Non exécuté ni testé ici.) Alternative : Dashboard → Integrations → Cron → Edge Function.

### E.2 Android natif (non fait)
Créer un projet Firebase ; ajouter `android/app/google-services.json` ; `npm i @capacitor/push-notifications && npx cap sync` ; à l'ouverture, demander la permission puis appeler `register_push_subscription('fcm', <token>, null, null, 'android', …)` ; `supabase secrets set FCM_SERVICE_ACCOUNT_JSON='<json>'`. L'adaptateur serveur `_shared/fcm.ts` **n'a jamais été exécuté contre FCM** : validez-le sur appareil.

### E.3 La Guérite
`supabase secrets set GEMINI_API_KEY=… AI_PROVIDERS=gemini:gemini-2.5-flash,gemini:gemini-2.5-flash-lite AI_DAILY_LIMIT=40`.
Pour tester Qwen/Gemma : `AI_OPENAI_BASE_URL=https://openrouter.ai/api/v1`, `AI_OPENAI_API_KEY=…`, `AI_PROVIDERS=openai:<modèle>,gemini:gemini-2.5-flash`. **Vérifiez les noms de modèles chez votre fournisseur** (l'ancien défaut `gemini-3.6-flash` n'a pas pu être confirmé).
Sans aucun secret IA, La Guérite fonctionne en mode recherche classique.

### E.4 Autres
`PAYMENT_WEBHOOK_SECRET`, `ROUTING_BASE_URL` : inchangés. `.env.example` mis à jour (aucun secret). PWA : aucune configuration nouvelle ; le service worker passe en `dabby-v2` (les anciens caches sont purgés à l'activation).

## F. Déploiement
1. `git switch audit/dabbymarket-transformation` ; `npm ci`.
2. `npx tsc -b && npm test && npm run build`.
3. **Sauvegarde** puis migrations 0031, 0032 (§D).
4. Edge : `supabase functions deploy la-guerite-chat` ; `supabase functions deploy push-dispatch --no-verify-jwt` (protégée par `x-dispatch-secret`) ; ne déployez **jamais** depuis `_legacy/`.
5. Secrets (§E), puis planification cron.
6. Déployez le build frontend (`dist/`). Les utilisateurs récupèrent le nouveau service worker à la prochaine ouverture.
7. **Vérifications post-déploiement** : appeler `push-dispatch` à la main (`curl -X POST -H "x-dispatch-secret: …" <url>` → JSON `{claimed:0,…}`) ; activer les notifications sur votre téléphone ; envoyer un message depuis un autre compte ; vérifier la réception, le clic (`admin_push_stats(1)` → `clicked_verified`), puis La Guérite (« où trouver du ciment ? »).
8. **Surveillance** : journaux des fonctions (`push-dispatch` écrit un résumé JSON par passage ; `la-guerite-chat` journalise fournisseur, latence, tentatives) ; `select admin_push_stats(7)` ; taux de `failed` / `expired_devices`.
9. **Retour arrière** : redéployer l'ancien build ; fonctions Edge précédentes ; `ROLLBACK_0031/0032` si nécessaire (voir en-têtes). Le service worker v1 n'est pas rétabli automatiquement : incrémentez `VERSION`.

**Sauvegarde / restauration** : non exécutées ici. Avant ouverture publique, effectuez *une restauration réelle* d'une sauvegarde dans un projet de test et notez la durée.

## G. Checklist de validation avant ouverture au public
- [ ] Migrations 0031/0032 appliquées sur copie, puis production ; requêtes de vérification OK
- [ ] Push reçu : Android Chrome, PWA installée, écran verrouillé ; iPhone PWA ≥ 16.4
- [ ] Permission refusée → message clair, aucune relance agressive
- [ ] Appareil désabonné → révoqué après 404/410
- [ ] Heures calmes respectées ; message toujours immédiat
- [ ] Marketing absent sans consentement ; ≤ 1/jour avec consentement
- [ ] Aucun texte de message dans une notification
- [ ] Guérite : produit trouvé, aucun résultat, disponibilité périmée, santé, IA coupée (retirer la clé → mode simple), quota atteint
- [ ] Carte : ouvrir Dialog, feuille d'ajout de repère, Messages, chat Guérite **au-dessus** de la carte (Android + iOS)
- [ ] Parcours acheteur (10 étapes) et commerçant (9 étapes) du cahier des charges
- [ ] Connexion lente / hors ligne ; téléphone à faible mémoire
- [ ] Recharge : pas de double crédit (rejouer le webhook)
- [ ] RLS : tests par rôle ; `anon` ne peut appeler aucune fonction `admin_*`
- [ ] Sauvegarde restaurée avec succès

## H. Problèmes connus / actions externes
| Besoin | Détail |
|---|---|
| Clés VAPID, secrets Supabase, cron | Configuration manuelle (§E) |
| Clé IA (Gemini et/ou fournisseur compatible) | Abonnement / clé API |
| Firebase (`google-services.json`, compte de service) | Android natif |
| Validation sur appareils réels | Push, carte, PWA hors ligne, iOS |
| Fonctions Edge sous Deno | Modules purs testés ; assemblage `index.ts` **jamais exécuté** — première exécution = votre déploiement de test |
| Migrations 0024/0025 | Non rejouées ici (PostGIS) |
| Design system / pages / fil / performances mobiles | **Non traités** dans cette passe : voir « reporté » |
| Résumé / réactivation | Fonctions prêtes, planification à créer |
| Recherche « ouvert maintenant » | Détectée mais **non filtrée** : les horaires d'ouverture n'ont pas été câblés |
| `GEMINI` nom de modèle | À confirmer chez le fournisseur |

## I. Bilan
- **Conservées** : toutes les fonctionnalités existantes.
- **Corrigées** : superposition carte/fenêtres ; La Guérite (données réelles, sécurité, continuité) ; faille `health_deactivate_offers` ; RLS manquante ; navigation lente hors réseau ; `.env` non ignoré.
- **Améliorées** : service worker ; préférences de notification.
- **Ajoutées** : push multicanal (Web Push), notification de message, heures calmes, regroupement, mesures, résumé/réactivation, couche IA interchangeable, tests.
- **Reportées** : voir CHANGELOG. **Supprimées** : aucune.
