begin;
drop function if exists public.explore_sponsored(text, text, text);
drop function if exists public.explore_neighborhoods(text);
drop function if exists public.explore_items(text, text, text, text, text, integer, integer, boolean, boolean, text, integer, integer);
drop function if exists public.dm_like_pattern(text);
commit;
