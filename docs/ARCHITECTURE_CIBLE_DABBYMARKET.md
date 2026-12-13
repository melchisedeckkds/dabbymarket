# Architecture cible — ce qui est réellement en place

> Ce document décrit ce qui a été **implémenté dans cette branche** (`audit/dabbymarket-transformation`). Les éléments non réalisés sont listés en fin de document comme « reportés ».

## 1. Notifications multicanal

### Décision
| | Problème | Solution retenue | Alternatives | Raison |
|---|---|---|---|---|
| Fournisseur | Aucun push hors application | **Web Push standard (VAPID) en direct** pour la PWA ; adaptateur **FCM** préparé pour Android natif | OneSignal ; Firebase seul | Web Push = **gratuit, sans compte tiers, sans dépendance** ; OneSignal ajoute un coût/volume et verrouille les données de ciblage chez un tiers ; Firebase seul n'apporte rien au web. Le moteur métier est indépendant du fournisseur : changer = ajouter un adaptateur dans `push-dispatch`. |
| File d'envoi | Risque de double envoi, de perte | Table `notification_deliveries` (1 ligne / appareil) + `claim_push_deliveries` (`FOR UPDATE SKIP LOCKED`) | Envoi direct dans le trigger SQL | Reprise après panne, retries, mesure fiable, aucun appel réseau dans une transaction |

### Flux
```
Événement métier (restock, prix, nouvel article, avis, demande…, message)
   └─► dm_push_notification()  [préférences, consentement, plafond/jour, dédup]   ← existant, étendu
          └─► INSERT notifications (+ push_class : transactional | activity | marketing)
                 ├─► Realtime  → centre de notifications (application ouverte)
                 └─► trigger dm_enqueue_push → notification_deliveries (heures calmes, 1 marketing/jour)
                         └─► Edge push-dispatch (cron 1/min) → claim → regroupement → Web Push / FCM
                                └─► complete_push_delivery : sent | retry (backoff) | expired (404/410 → appareil retiré) | failed
Appareil : Service Worker → affiche → clic → /…?nid=<id> → mark_notification_clicked (ouverture VÉRIFIÉE)
```

### Règles produit appliquées (et testées)
- **Consentement explicite** : la permission du navigateur n'est demandée qu'au clic sur « Activer ».
- **Marketing = opt-in** : `marketing_enabled` et `digest_enabled` valent `false` par défaut ; sans ligne de préférences, aucun marketing. Maximum **1 push marketing / jour**.
- **Transactionnel séparé** : les messages ne sont ni plafonnés, ni retardés par les heures calmes, ni regroupés.
- **Pas de fausse urgence** : résumé et réactivation ne partent **que s'il existe de vrais nouveaux articles** dans les boutiques suivies. Aucun compteur, aucun faux stock.
- **Vie privée** : une notification de message affiche « Nouveau message / De <nom> », **jamais le texte** ; les liens sont des chemins internes uniquement ; le point de terminaison push n'est lisible ni par le client ni via l'API (privilèges de colonnes).
- **Heures calmes** (22 h–7 h par défaut, fuseau de l'utilisateur), **regroupement** (≥ 3 notifications d'un même type sur un appareil → 1), **déduplication** (`dedupe_key`, tag de remplacement), **durée de vie** par classe, **appareils** gérables et révocables, **nettoyage automatique** des abonnements expirés.
- **Mesure honnête** : `sent` = accepté par le service push (Web Push ne confirme pas la remise) ; `clicked_verified` = ouverture réellement observée. Pas d'« impressions » inventées. `admin_push_stats(p_days)` (administrateurs).

### Plateformes
| Canal | Statut |
|---|---|
| Web Push (Chrome/Edge/Firefox/Android PWA) | Implémenté, **non testé sur appareil réel** |
| iOS | Web Push possible **uniquement** si la PWA est ajoutée à l'écran d'accueil (iOS ≥ 16.4) ; l'interface l'explique ; non testé |
| Android natif (Capacitor) | Adaptateur serveur FCM prêt, **plugin et `google-services.json` non ajoutés** (nécessitent un projet Firebase) — étapes dans le guide |
| Notifications internes | Existantes, conservées |
| Résumé / réactivation | Fonctions SQL prêtes ; **à planifier** (cron, voir guide) |

## 2. La Guérite v2

### Décisions
| Problème | Solution | Alternative écartée | Raison |
|---|---|---|---|
| Aucune donnée réelle | **Recherche d'abord, génération ensuite** : le serveur comprend l'intention, interroge `availability_search` / `map_search` **avec le jeton de l'utilisateur (RLS appliquée)**, puis demande à l'IA de reformuler **uniquement** ces résultats | Appels d'outils (function calling) | Fonctionne avec **tous** les modèles, y compris petits modèles ouverts dont l'appel d'outils est peu fiable ; coût : 1 appel IA au lieu de 2+ ; comportement déterministe et testable |
| Dépendance Gemini | `_shared/ai-provider.ts` : adaptateurs `gemini` et `openai` (toute API compatible : **Qwen, Gemma, Mistral, Ollama, vLLM**), chaîne principal → secours, délai, reprise | SDK propriétaire | Remplacer le modèle = changer le secret `AI_PROVIDERS` |
| Disponibilité du service | Si l'IA est indisponible **ou** le quota atteint → **réponse classique** déterministe, mêmes résultats réels, cartes cliquables | Erreur 429/500 | Les recherches restent opérationnelles sans IA |
| Hallucinations | Règles serveur non contournables + résultats numérotés + mention « non confirmé récemment » (> 72 h) + « aucun résultat » explicite | — | Le client ne peut plus injecter de prompt ; seuls `messages` (≤ 10, ≤ 1 500 car., rôles forcés) sont acceptés |
| Questions « comment faire » | Fiches d'aide **écrites** (`PLATFORM_FAQ`), reformulées sans ajout | Génération libre | Évite d'inventer des écrans |
| Santé | Jamais de conseil médical ; orientation vers un professionnel / la rubrique Santé | — | Sécurité |

**Un seul point d'entrée actif** : `supabase/functions/la-guerite-chat`. Les anciennes copies sont dans `_legacy/` et ne se déploient pas.

### Comparaison des modèles (analyse documentaire, **non mesurée sur vos données**)
| Critère | Gemini (Flash) | Qwen3 (poids ouverts) | Gemma 3 (poids ouverts) |
|---|---|---|---|
| Français / anglais | Très bon | Bon à très bon | Bon |
| Expressions locales (camerounais, pidgin) | À évaluer | À évaluer | À évaluer |
| Appel d'outils | Très bon | Bon | Limité |
| Coût | Faible, palier gratuit limité | Via API : faible ; auto-hébergé : coût machine | Idem |
| Confidentialité | Données chez Google | Maîtrisable si auto-hébergé | Idem |
| Auto-hébergement | Non | Oui, mais variantes ≥ 30 B exigent un GPU dédié | Oui ; 4–12 B possible sur GPU modeste |
**Point d'attention** : « poids ouverts » ≠ « gratuit et léger ». Un serveur CPU modeste ne fait pas tourner un modèle utilisable à bonne vitesse ; passer par une API compatible OpenAI (OpenRouter, Together, DashScope) est la voie réaliste à court terme. La décision finale doit s'appuyer sur un test de 50–100 questions réelles de vos utilisateurs — non réalisé ici (aucune clé disponible).

## 3. Sécurité
- Migration 0032 : retrait des droits d'exécution publics sur 5 fonctions internes ; RLS sur `device_signup_log`.
- Nouvelles tables push : RLS activée, lecture limitée aux colonnes non sensibles, écritures uniquement par fonctions `SECURITY DEFINER` (`search_path` fixé) ; fonctions du répartiteur réservées à `service_role`.
- `push-dispatch` protégée par secret en temps constant ; La Guérite : JWT obligatoire, clé API en en-tête.
- Opérations financières : **non modifiées** (déjà côté serveur ; non réauditées en profondeur ici).

## 4. Empilement des couches (design)
Échelle appliquée : carte `0` (contexte isolé) < contrôles de page `400–950` < **fenêtres, feuilles, chat `1000`** < splash `1100` < infobulles `1200`.

## 5. Reporté / non réalisé
Refonte complète du design system et de toutes les pages ; revue du fil mobile ; virtualisation de listes ; optimisation d'images ; push natif Android/iOS ; test de charge ; test de modèles IA ; sauvegarde/restauration (procédure documentée dans le guide, non exécutée).
