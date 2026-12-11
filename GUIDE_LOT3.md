# Guide — lot 3 (filtre commun + flux « Tous »)
Ordre : 1) migration, 2) fichiers, 3) déploiement. Le frontend du lot 3 REQUIERT la migration 0030 (sans elle, « Tous » affiche une erreur).

1. **Migration** : Supabase > SQL Editor > coller `supabase/migrations/0030_explorer_tous.sql` > Run. Vérifier : `select count(*) from public.explore_all();` (doit répondre sans erreur). Retour arrière : `supabase/rollbacks/ROLLBACK_0030.sql`.
2. **Fichiers** : copier `src/` du zip par-dessus le dépôt (nouveaux : filters-sheet.tsx, text-post.tsx, category-icon.tsx, market-filters.ts), puis `npx tsc -b` et `npm run build`.
3. **GitHub** : `git checkout -b lot-3-filtres && git add src supabase docs && git commit -m "Lot 3 : filtre commun et flux Tous" && git push -u origin lot-3-filtres`, Pull Request, Merge, redéploiement.
4. **Tests** : Tous (mélange de formats), Filtres (catégorie en icônes, Neuf, prix), onglet Autres, bouton retour Android dans la fenêtre de filtres.
