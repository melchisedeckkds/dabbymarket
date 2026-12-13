# Mise à jour DabbyMarket — ajout manuel sur GitHub

Ce dossier contient **uniquement les fichiers modifiés ou nouveaux**, rangés avec leur chemin exact dans le dépôt.
Le guide complet est dans `docs/GUIDE_MISE_A_JOUR_DABBYMARKET.md`.

## Étapes
1. Sur GitHub, créez une branche (ex. `maj-notifications-guerite`).
2. Pour chaque fichier ci-dessous : *Add file → Upload files* en gardant le même dossier ; si le fichier existe déjà, GitHub propose de le remplacer. Astuce : déposez le dossier entier, GitHub conserve l'arborescence.
3. Appliquez ensuite les migrations SQL (ordre : 0031 puis 0032) et la configuration — **suivre le guide, sections D, E, F**. Sauvegardez la base d'abord.

## Fichiers à REMPLACER (existent déjà)
.env.example · .gitignore · package.json · package-lock.json · public/sw.js · src/App.tsx · src/styles.css ·
src/components/la-guerite-chat.tsx · src/components/splash-screen.tsx · src/components/ui/dialog.tsx · src/components/ui/sheet.tsx · src/components/ui/tooltip.tsx ·
src/lib/availability-queries.ts · src/pages/Messages.tsx · src/pages/Notifications.tsx · supabase/functions/la-guerite-chat/index.ts

## Fichiers NOUVEAUX
docs/ (5 documents) · src/components/push-settings.tsx · src/lib/push.ts · supabase/functions/_shared/ (4 fichiers) · supabase/functions/push-dispatch/index.ts ·
supabase/migrations/0031_notifications_push.sql · 0032_durcissement_fonctions_internes.sql · supabase/rollbacks/ROLLBACK_0031.sql · ROLLBACK_0032.sql ·
supabase/tests/ (2 fichiers) · tests/ (3 fichiers) · vitest.config.ts

## Nettoyage facultatif (anciens doublons inutilisés, aucun impact sur l'application)
Vous pouvez supprimer du dépôt : `src1/`, `src/pages2/`, `supabase1/`, `package1.json`.
Supprimer `src/pages2/` allège aussi le CSS (-19 %). Si `.env` est dans votre dépôt GitHub, supprimez-le (il ne contient que des valeurs publiques, mais il ne doit pas être versionné).

## Important
Rien n'est déployé par cet envoi. Les migrations, secrets, clés VAPID, clé IA et tâches cron restent à configurer (guide §D–F).
