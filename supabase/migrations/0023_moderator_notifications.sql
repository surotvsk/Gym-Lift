-- GymQuest Community — 0023: moderator notifications (v143), community_social_version() = 15.
--
-- What needs moderation = pending posts + open reports (the Moderation page). Detection is in the
-- database: every minute pg_cron calls mod_dispatch(), which makes ONE HTTP call (pg_net) to the
-- existing `reminders` Edge Function with {"action":"moderation"} and the existing Vault secrets
-- gq_reminders_url / gq_reminders_secret (no new secret, no new function). The function asks
-- mod_notify_due() (service_role only) who to notify. mod_notify_due() claims each new item exactly
-- once in the ledger mod_notified (insert ... on conflict do nothing), so overlapping ticks never send
-- twice. Only items from the last 2 hours are eligible (no burst after an outage), and the items that
-- are pending / open at the moment this migration is applied are pre-claimed (no burst on first run).
-- The push is batched and content-free: one notification per moderator with a COUNT only (no names,
-- captions or excerpts). A moderator is not notified about their own post / their own report.
-- Opt-out: mod_notify_prefs (no row = ON). OFF = no push AND no badge/dot in the app (the app hides
-- the indicator from mod_queue_counts().notify); the Moderation page itself is unchanged.
-- Needs 0021 + 0022 (capability 14); production most likely answers 12 until 0021 / 0022 are applied.
-- Release order: Edge Function `reminders` first, then the app (v143), then 0021 -> 0022 -> 0023.
-- Run once, as one transaction, never with `supabase db push`; separate owner approval for production.
-- Afterwards: NOTIFY pgrst, 'reload schema';
-- Rollback: supabase/rollback/0023_down.sql (BEFORE rolling back the `reminders` function).
--
-- Post-checks (all as expected):
--   select public.community_social_version();                                   -- 15 (as an authenticated user)
--   select relrowsecurity from pg_class where oid in ('public.mod_notify_prefs'::regclass, 'public.mod_notified'::regclass);  -- t, t
--   select has_table_privilege('authenticated', 'public.mod_notify_prefs', 'select'),
--          has_table_privilege('authenticated', 'public.mod_notified', 'select');   -- f, f
--   select has_function_privilege('service_role', 'public.mod_notify_due()', 'execute'),    -- t
--          has_function_privilege('authenticated', 'public.mod_notify_due()', 'execute'),   -- f
--          has_function_privilege('anon', 'public.mod_notify_due()', 'execute');            -- f
--   select r, has_function_privilege(r, 'public.mod_dispatch()', 'execute')
--     from unnest(array['anon', 'authenticated', 'service_role']) r;                        -- all f (only the owner / cron runs it)
--   select jobname, schedule from cron.job where jobname = 'gymquest-moderation';          -- '* * * * *'
begin;

do $$
begin
  if public.community_social_version() >= 15 then raise exception '0023 already applied'; end if;
  if public.community_social_version() <> 14 then raise exception '0023 requires version 14 (apply 0021 and 0022 first)'; end if;
  if to_regclass('public.mod_notify_prefs') is not null or to_regclass('public.mod_notified') is not null then raise exception '0023 already applied'; end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then raise exception '0023 needs pg_cron (installed by 0008)'; end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net') then raise exception '0023 needs pg_net (installed by 0012)'; end if;
  if to_regclass('vault.decrypted_secrets') is null then raise exception '0023 needs Supabase Vault (vault.decrypted_secrets)'; end if;
end $$;

-- One row per moderator who changed the switch; no row = notifications ON.
create table public.mod_notify_prefs (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  enabled    boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Ledger of items already claimed for a notification (post = posts.id, report = reports.id).
create table public.mod_notified (
  kind       text not null check (kind in ('post', 'report')),
  item_id    uuid not null,
  created_at timestamptz not null default now(),
  primary key (kind, item_id)
);
create index mod_notified_created_idx on public.mod_notified (created_at);
create index reports_open_idx on public.reports (created_at) where status = 'open';   -- posts has posts_status_created_idx

alter table public.mod_notify_prefs enable row level security;   -- no policies: functions only
alter table public.mod_notified enable row level security;       -- no policies: functions only
revoke all on public.mod_notify_prefs, public.mod_notified from public, anon, authenticated, service_role;

-- Nobody is notified about what is waiting right now.
insert into public.mod_notified (kind, item_id)
select 'post', id from public.posts where status = 'pending'
union all
select 'report', id from public.reports where status = 'open';

-- The moderation queue size for the badge / dot; notify = the moderator's switch (default ON).
create function public.mod_queue_counts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'posts', (select count(*) from public.posts where status = 'pending'),
    'reports', (select count(*) from public.reports where status = 'open'),
    'notify', coalesce((select enabled from public.mod_notify_prefs where user_id = auth.uid()), true));
end;
$$;

-- The moderator's switch for the push alert and the badge / dot. Returns the stored value.
create function public.mod_notify_set(p_on boolean)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_on is null then raise exception 'invalid_value' using errcode = 'P0001'; end if;
  insert into public.mod_notify_prefs (user_id, enabled, updated_at) values (auth.uid(), p_on, now())
  on conflict (user_id) do update set enabled = excluded.enabled, updated_at = now();
  return p_on;
end;
$$;

-- Edge Function only (service_role): claims the new items once and lists who gets a push and how many.
-- Items of opted-out moderators / moderators without a device are claimed too, so switching the
-- alert back on never produces a stale burst. Returns [] when there is nothing to send.
-- Result per moderator: {user_id, posts, reports, n, subs: [{endpoint, p256dh, auth, lang}], fcm: [{token, lang}]}.
create function public.mod_notify_due()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_posts   jsonb;
  v_reports jsonb;
  m         record;
  n_posts   integer;
  n_reports integer;
  subs      jsonb;
  fcm       jsonb;
  out       jsonb := '[]'::jsonb;
begin
  delete from public.mod_notified where created_at < now() - interval '7 days';

  with c as (
    insert into public.mod_notified (kind, item_id)
    select 'post', p.id from public.posts p
     where p.status = 'pending' and p.created_at > now() - interval '2 hours'
    on conflict do nothing
    returning item_id)
  select coalesce(jsonb_agg(jsonb_build_object('who', p.user_id)), '[]'::jsonb) into v_posts
    from c join public.posts p on p.id = c.item_id;

  with c as (
    insert into public.mod_notified (kind, item_id)
    select 'report', r.id from public.reports r
     where r.status = 'open' and r.created_at > now() - interval '2 hours'
    on conflict do nothing
    returning item_id)
  select coalesce(jsonb_agg(jsonb_build_object('who', r.reporter_id)), '[]'::jsonb) into v_reports
    from c join public.reports r on r.id = c.item_id;

  if jsonb_array_length(v_posts) = 0 and jsonb_array_length(v_reports) = 0 then return out; end if;

  for m in select pr.id from public.profiles pr
            left join public.mod_notify_prefs pf on pf.user_id = pr.id
           where pr.role = 'moderator' and pr.suspended = false and coalesce(pf.enabled, true)
           order by pr.id limit 50 loop
    select count(*) into n_posts from jsonb_array_elements(v_posts) e where (e ->> 'who')::uuid is distinct from m.id;
    select count(*) into n_reports from jsonb_array_elements(v_reports) e where (e ->> 'who')::uuid is distinct from m.id;
    if n_posts + n_reports = 0 then continue; end if;
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'lang', s.lang)), '[]'::jsonb)
      into subs from public.push_subscriptions s where s.user_id = m.id;
    select coalesce(jsonb_agg(jsonb_build_object('token', f.token, 'lang', f.lang)), '[]'::jsonb)
      into fcm from public.push_fcm_tokens f where f.user_id = m.id;
    if jsonb_array_length(subs) = 0 and jsonb_array_length(fcm) = 0 then continue; end if;
    out := out || jsonb_build_object('user_id', m.id, 'posts', n_posts, 'reports', n_reports, 'n', n_posts + n_reports, 'subs', subs, 'fcm', fcm);
  end loop;
  return out;
end;
$$;

-- pg_cron -> one HTTP call to the `reminders` function. Cheap probe first: nothing unclaimed or nobody
-- to tell = no HTTP call at all. URL and secret from Vault (the reminders ones); nothing without them.
create function public.mod_dispatch()
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_url    text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'gq_reminders_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'gq_reminders_secret';
  if v_url is null or v_secret is null or char_length(v_secret) < 32 then return null; end if;
  if not (exists (select 1 from public.posts p
                   where p.status = 'pending' and p.created_at > now() - interval '2 hours'
                     and not exists (select 1 from public.mod_notified n where n.kind = 'post' and n.item_id = p.id))
          or exists (select 1 from public.reports r
                      where r.status = 'open' and r.created_at > now() - interval '2 hours'
                        and not exists (select 1 from public.mod_notified n where n.kind = 'report' and n.item_id = r.id))) then
    return null;
  end if;
  if not exists (select 1 from public.profiles pr left join public.mod_notify_prefs pf on pf.user_id = pr.id
                  where pr.role = 'moderator' and pr.suspended = false and coalesce(pf.enabled, true)) then
    return null;
  end if;
  return net.http_post(url := v_url, body := '{"action":"moderation"}'::jsonb,
                       headers := jsonb_build_object('Content-Type', 'application/json', 'x-gq-reminder', v_secret),
                       timeout_milliseconds := 15000);
end;
$$;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'gymquest-moderation') then perform cron.unschedule('gymquest-moderation'); end if;
  perform cron.schedule('gymquest-moderation', '* * * * *', 'select public.mod_dispatch()');
end $$;

-- Same form as 0021 / 0022: checked at execution, also in reused prepared plans.
create or replace function public.community_social_version()
returns integer language sql stable security invoker set search_path = public as $$ select 15 $$;
revoke execute on function public.community_social_version() from public, anon;
grant execute on function public.community_social_version() to authenticated;

revoke execute on function public.mod_queue_counts(), public.mod_notify_set(boolean), public.mod_notify_due(),
  public.mod_dispatch() from public, anon, authenticated;
grant execute on function public.mod_queue_counts(), public.mod_notify_set(boolean) to authenticated;
grant execute on function public.mod_notify_due() to service_role;
revoke execute on function public.mod_dispatch() from service_role;   -- run only by the cron owner

commit;
