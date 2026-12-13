# Changelog — branche `audit/dabbymarket-transformation`

Les modifications sont **dans la copie de travail, non commitées ni déployées**. Aucune migration n'a été appliquée sur votre Supabase.

## Ajouté
- **Moteur de notifications push** : migration `0031`, fonction Edge `push-dispatch`, `_shared/push-core.ts`, `_shared/fcm.ts` (non testé), `src/lib/push.ts`, `src/components/push-settings.tsx`, gestionnaires `push` / `notificationclick` dans `public/sw.js`.
- **Notification de nouveau message** sans contenu privé (0031).
- **Résumé quotidien** et **réactivation** (fonctions SQL, opt-in, contenu réel seulement) — à planifier.
- **Indicateurs** `admin_push_stats`.
- **Couche IA interchangeable** `_shared/ai-provider.ts` (Gemini + API compatible OpenAI : Qwen, Gemma…).
- **Tests** : Vitest (`tests/`, 56), SQL (`supabase/tests/test_0031_notifications.sql`, 40), script `run_sql_tests.sh`.
- `vitest.config.ts`, scripts `npm test`.

## Corrigé
| Fichier | Avant | Après | Risque | Tests |
|---|---|---|---|---|
| `src/styles.css` | `.leaflet-container` sans contexte d'empilement → carte au-dessus des fenêtres | `isolation: isolate; z-index: 0` | Faible | Non vérifié visuellement |
| `ui/dialog.tsx`, `ui/sheet.tsx`, `pages/Messages.tsx`, `la-guerite-chat.tsx` | `z-50` | `z-[1000]` (échelle documentée) | Faible : une fenêtre peut recouvrir la barre du bas, voulu | Idem |
| `splash-screen.tsx`, `ui/tooltip.tsx` | `z-[1000]`, `z-50` | `z-[1100]`, `z-[1200]` | Faible | Idem |
| `supabase/functions/la-guerite-chat` | Contexte client, clé en URL, Gemini seul, sans recherche | Voir architecture cible | **Moyen** : nouveau comportement, à tester avec une vraie clé | 20 tests purs |
| `la-guerite-chat.tsx` (UI) | Texte seul | Envoie `lang` et la position **si déjà autorisée** ; affiche des cartes de résultats ; signale le mode simple | Faible | `tsc` |
| `public/sw.js` | v1, navigation sans délai | v2 ; repli cache après 4 s ; push | Faible | `node --check` ; non testé sur appareil |
| Migration `0032` | Fonctions internes publiques ; `device_signup_log` sans RLS | Droits retirés ; RLS | Faible (appelants internes inchangés) | Vérifié sur base rejouée |
| `guerite-core.ts` | « 12,5 kg » devenait « 12 5 kg » | Virgule décimale conservée | — | Test de non-régression |
| `.gitignore` | `.env` non ignoré | `.env*` ignorés (`.env` retiré de l'index local) | Aucun | — |

## Modifié (types)
`NotifPrefs` / `DEFAULT_PREFS` étendus (`push_enabled`, `message_notifs`, `marketing_enabled`, `digest_enabled`, `quiet_start`, `quiet_end`, `timezone`). `dm_push_notification` : **même signature**, préférences étendues, classe de notification, plafond non appliqué au transactionnel.

## Déplacé (non supprimé) vers `_legacy/`
`src1/`, `src/pages2/`, `supabase1/`, `package1.json`.

## Conservé sans modification
Pépites, recharges, boosts, campagnes, administration, santé (hors correctif 0032), messagerie, fil, explorer, boutiques, catalogue, `payment-webhook`, `route`, Capacitor.

## Reporté (non réalisé)
Refonte du design system et revue page par page ; fil mobile ; virtualisation / images ; push natif Android et iOS ; test de modèles IA sur données réelles ; tests RLS par rôle ; tests E2E ; test de charge ; sauvegarde/restauration vérifiée ; migrations 0024/0025 rejouées.

## Supprimé
Rien.
