# Guide : mettre à jour le dépôt GitHub (lots 2, 2.1 et 2.2)

Ce zip contient UNIQUEMENT les fichiers `src/` modifiés, avec leur chemin exact dans le dépôt. Aucune migration (0027 à 0029 sont déjà exécutées).

## Étapes
1. **Sauvegarde** : dans votre dossier local du dépôt, faites `git status` (rien à valider en attente) puis `git checkout -b lot-2-ux`.
2. **Copie** : décompressez le zip, puis copiez le dossier `src` du zip **par-dessus** le dossier `src` du dépôt (acceptez de remplacer les fichiers). Les nouveaux fichiers sont créés automatiquement.
3. **Vérification locale** :
   ```bash
   npm install
   npx tsc -b
   npm run build
   ```
   Si `tsc` affiche une erreur, arrêtez-vous et envoyez-la moi.
4. **Envoi sur GitHub** :
   ```bash
   git add src
   git commit -m "Lot 2 : Explorer, campagnes, correctifs UX (menu +, fil compact, DabbyMap)"
   git push -u origin lot-2-ux
   ```
5. Sur GitHub, ouvrez la Pull Request, vérifiez la liste des fichiers modifiés, puis **Merge** vers `main`.
6. **Déploiement** : le site doit être redéployé depuis `main` chez votre hébergeur (Netlify épuisé : utilisez Cloudflare Pages ou Vercel, variables `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`).
7. **Migration 0026** (le nouveau site fonctionne avec ou sans elle : il lit le profil par la fonction `my_profile` et se rabat sur l'ancienne lecture si elle n'existe pas encore) : seulement une fois le nouveau site en ligne et testé (connexion, profil, messages, admin). Retour arrière : `ROLLBACK_0026.sql`.

## Test rapide après déploiement
- Marché : onglets Tous/Produits/Services/Offres/Boutiques/Autres ; fil compact.
- Carte : le bouton « + » ouvre le menu **au-dessus** de la carte ; « Filtres » et « Calques » s'ouvrent ; le retour Android ferme le menu.
- Compte : « Mes campagnes » (si vous avez une boutique) ; Admin : onglet « Fil & campagnes ».
