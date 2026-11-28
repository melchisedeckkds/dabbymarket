-- Retour arrière de 0026. ATTENTION : cela RÉEXPOSE les téléphones et rouvre la modification des conversations.
begin;
drop trigger if exists trg_guard_conversations on public.conversations;
drop function if exists public.guard_conversations_columns();
create policy "Un participant confirme la réception" on public.conversations for update
  using (auth.uid() = buyer_id or auth.uid() = seller_id);
drop function if exists public.admin_profiles();
drop function if exists public.admin_profile_phones(uuid[]);
drop function if exists public.my_profile();
grant select on public.profiles to anon, authenticated;
alter function public.admin_check() security invoker;
alter function public.check_shops_per_phone() security invoker;
-- Les politiques réécrites utilisent dm_is_admin() (équivalent fonctionnel) : pas de restauration nécessaire.
commit;
