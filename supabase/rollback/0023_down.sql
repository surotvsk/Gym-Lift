-- Rollback of 0023 (moderator notifications); requires capability 15. One transaction; separate
-- production approval. Run BEFORE rolling back the `reminders` Edge Function: this removes the
-- `gymquest-moderation` cron job and mod_dispatch(), so nothing calls the function with
-- {"action":"moderation"} any more (an older `reminders` would ignore the body and run reminders_due()
-- every minute). Removes ONLY the notification objects: the per-moderator switch (mod_notify_prefs, its
-- values are lost) and the claimed-items ledger (mod_notified). Posts, reports, moderation_actions,
-- profiles, push devices and the Vault secrets are not touched.
-- community_social_version() goes back to 14 (the 0021 / 0022 form). Roll back 0022 / 0021 afterwards,
-- newest first, with their own scripts. Run NOTIFY pgrst, 'reload schema'; afterwards.
begin;

do $$
begin
  if public.community_social_version() <> 15 then raise exception '0023 rollback requires version 15'; end if;
  if exists (select 1 from cron.job where jobname = 'gymquest-moderation') then perform cron.unschedule('gymquest-moderation'); end if;
end $$;

drop function if exists public.mod_dispatch();
drop function if exists public.mod_notify_due();
drop function if exists public.mod_notify_set(boolean);
drop function if exists public.mod_queue_counts();
drop index if exists public.reports_open_idx;
drop table if exists public.mod_notified;
drop table if exists public.mod_notify_prefs;

create or replace function public.community_social_version()
returns integer language sql stable security invoker set search_path = public as $$ select 14 $$;
revoke execute on function public.community_social_version() from public, anon;
grant execute on function public.community_social_version() to authenticated;

commit;
