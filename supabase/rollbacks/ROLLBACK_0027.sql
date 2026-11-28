-- Retour arrière de 0027. Les publications automatiques sont supprimées ; les publications sociales sont conservées.
begin;
drop function if exists public.feed_rails(text);
drop function if exists public.feed_posts(text, integer, integer, timestamptz, text);
drop function if exists public.admin_update_rail(text, boolean, integer, integer, integer);
drop table if exists public.discovery_rail_config;
drop trigger if exists trg_health_hide_posts on public.health_profiles;
drop function if exists public.dm_health_hide_posts();
drop trigger if exists trg_auto_post_product on public.products;
drop function if exists public.dm_auto_post_product();
drop trigger if exists trg_auto_post_shop on public.shops;
drop function if exists public.dm_auto_post_shop();
drop trigger if exists trg_guard_posts_client on public.posts;
drop function if exists public.guard_posts_client();
delete from public.posts where post_type <> 'social';
drop policy if exists "Posts publiés visibles" on public.posts;
drop policy if exists "L'auteur publie un post social" on public.posts;
drop policy if exists "L'auteur modifie son post" on public.posts;
create policy "Posts visibles par tous" on public.posts for select using (true);
create policy "L'auteur publie" on public.posts for insert with check (auth.uid() = author_id);
drop index if exists public.posts_auto_key_uq, public.posts_feed_idx, public.posts_shop_idx;
alter table public.posts drop constraint if exists posts_post_type_check, drop constraint if exists posts_status_check,
  drop constraint if exists posts_visibility_check, drop constraint if exists posts_text_len_check;
alter table public.posts drop column if exists post_type, drop column if exists status, drop column if exists visibility,
  drop column if exists shop_id, drop column if exists payload, drop column if exists auto_key, drop column if exists updated_at;
delete from public.app_config where key in ('posts_max_per_day', 'feed_relevance_window_days');
commit;
