# GymQuest Community — owner setup (Supabase, Free plan)

The Community is **optional** and ships **disabled**. Until you complete these steps the app stays
exactly as before: fully offline, no accounts, no network requests. Nothing below is done for you.

> Cost: everything here fits the Supabase **Free plan**. Do not upgrade automatically.

---

## 1. Create the project
1. Create a Supabase project (Free plan), note the **Project URL** and the **publishable / anon key**
   (Project settings → API). These two are safe in frontend code.

## 2. Run the database migrations
Run **all** migrations, in order (there is no 0007 — the number is reserved):
1. [`migrations/0001_community.sql`](./migrations/0001_community.sql) — tables, functions, triggers, RLS, buckets.
2. [`migrations/0002_community_grants.sql`](./migrations/0002_community_grants.sql) — explicit `GRANT`s.
3. [`migrations/0003_community_moderation_and_upload_caps.sql`](./migrations/0003_community_moderation_and_upload_caps.sql) — moderator suspension policy and a per-user Storage object cap.
4. [`migrations/0004_private_backup.sql`](./migrations/0004_private_backup.sql) — private per-user cloud backup: `backups` + `backup_versions` tables, `save_backup()` (revision/conflict), and a private `backups` Storage bucket with **owner-only** policies (no moderator access).
5. [`migrations/0005_social_feed.sql`](./migrations/0005_social_feed.sql) — social feed (Release 1): one-way follows, likes, internal shares, the *Following* feed, profile counts and lists, text-only posts and posts with 1–4 photos, a 16+ confirmation for every account (no birth date stored), spam limits, block clean-up, hidden suspended authors, moderation history and report review. It also closes four gaps in 0001–0004: post text is locked after review, photo paths must start with the author's id (and a referenced path can never be re-uploaded), signed-out (`anon`) access to Community tables is removed, and usernames get a reserved list plus a 30-day rename limit. Every new post still waits for a moderator.

6. [`migrations/0006_delete_account_grants.sql`](./migrations/0006_delete_account_grants.sql) — the privileges the `delete-account` function needs on the 0001/0004 tables (see below). Independent of 0005.
7. [`migrations/0008_social_phase2.sql`](./migrations/0008_social_phase2.sql) — Community Phase 2: user search (Community members only, "Show me in search" on by default), friend requests and private friend lists, friends-only posts, comments, one-to-one live chat between friends (Supabase Realtime; moderators can never read chats), message/comment reports that store only a copy of the reported item, and a daily `pg_cron` purge. Needs 0005 and 0006 and the `pg_cron` extension (Database → Extensions).
8. [`migrations/0009_leaderboard.sql`](./migrations/0009_leaderboard.sql) — Community leaderboard (top 20 by XP): one row per member, the app reports XP through `leaderboard_submit()` and the server applies the limits (300 training XP per UTC day, 1,000 per ISO week, achievement XP computed on the server from the earned ids, at most 5,150), members appear by default and can hide themselves, moderators can remove a member. `community_social_version()` becomes 3. Needs 0008.
9. [`migrations/0010_push.sql`](./migrations/0010_push.sql) — push notifications for chat messages: members register a device (Web Push subscription) through `push_subscribe()`; after sending a message the app calls the `push` Edge Function, which asks `push_targets()` (service_role only) whether the message is the caller's own, recent, in an open chat without a block and not yet notified, and gets the friend's devices. At most one notification per chat every 20 seconds; the notification carries only the sender's username and the chat id. Nobody can read the device table directly. Leaving Community or deleting the account removes the devices. `community_social_version()` becomes 4. Needs 0009.
10. [`migrations/0011_social_extras.sql`](./migrations/0011_social_extras.sql) — chat replies (`messages.reply_to`, same chat only) and reactions (`message_reactions`: ❤️ 😂 👍 😮 💪 🔥, one per person per message, participants only, not in Realtime), shared workout plans / finished workouts on messages (`messages.attachment`) and under posts (`post_attachments`, visible exactly like the post, added only while it waits for review via `create_post_shared()`), all validated by `share_attachment_valid()`; and the top 3 achievements on profiles (`profile_achievements`, real ids only, can be hidden). `community_social_version()` becomes 5. Needs 0010.
11. [`migrations/0012_reminders.sql`](./migrations/0012_reminders.sql) — water / meal / workout reminders: `push_reminders` (settings per member, in the phone's time zone), `reminders_due()` (service_role only, marks what it returns as sent), and a `pg_cron` job (`gymquest-reminders`, every 5 minutes) that calls the `reminders` Edge Function through `pg_net` with a shared secret read from Vault. Installs `pg_net`. `community_social_version()` becomes 6. Needs 0011.

12. [`migrations/0013_reminders_default_on.sql`](./migrations/0013_reminders_default_on.sql) — reminders on by default (see below). Version stays 6. Needs 0012.
13. [`migrations/0014_train_together.sql`](./migrations/0014_train_together.sql) — train together with a friend: `train_sessions` (an invitation valid 30 minutes, an active session valid 6 hours, optional shared plan in the 0011 format), `train_progress` (each participant's small live summary: plan name, current exercise, sets done / planned, last set, finished — validated by `train_progress_valid()`, nothing else accepted) and `train_cheers` (💪 🔥 👏 🙌). Only the two participants can read their rows; every change goes through `train_invite()`, `train_respond()`, `train_end()`, `train_progress_put()`, `train_cheer()` (friends only, no blocks, Community-eligible, one live session per person, 30 invitations a day, 30 cheers per 10 minutes); the app reads everything with `train_current()`. Unfriending (also Leave Community and blocking) deletes the pair's sessions through a trigger on `friendships`; old sessions are deleted after 7 days. The three tables are added to the Realtime publication. No Edge Function change. `community_social_version()` becomes 7. Needs 0013.
14. [`migrations/0015_chat_seen.sql`](./migrations/0015_chat_seen.sql) — "Seen" in chats: the `chat_reads` select policy now lets **both participants** of a conversation read each other's read position (`last_read_id`, already stored since 0008 for the unread badges; nothing new is collected), instead of only their own. Writes still go only through `mark_read()`. `chat_reads` joins the Realtime publication so *Seen* appears live (rows filtered by the same RLS). `community_social_version()` becomes 8. Needs 0014.
15. [`migrations/0016_push_fcm.sql`](./migrations/0016_push_fcm.sql) — message alerts for the Android app (Firebase Cloud Messaging): `push_fcm_tokens` (one row per phone, at most 10 per member, no direct access), `push_fcm_register()` / `push_fcm_unregister()` for signed-in members (same eligibility as `push_subscribe`), `push_fcm_gone()` for the Edge Function; `push_targets()` also returns the recipient's tokens as `fcm` (same block / duplicate / 20-second rules); Leave Community and account deletion remove the tokens. Reminders on Android are scheduled on the phone, so `reminders_due()` is unchanged. `community_social_version()` is **not** changed: the app detects 0016 by calling `push_fcm_register` (missing function = not available), so 0015 and 0016 can be applied in either order. Needs 0010 and 0012.
16. [`migrations/0017_leaderboard_v2.sql`](./migrations/0017_leaderboard_v2.sql) — leaderboard v2 for the v101 XP rules: `leaderboard_achievement_value_v2()` (the 27 new achievements, at most 5,725 XP, old ids are worth 0), `level` generated from the new curve `floor((sqrt(4900 + 40 * total_xp) - 70) / 20)`, `leaderboard_submit(..., p_rules integer default null)`: `p_rules = 2` (app v101+) behaves like 0009 with the new table; a call **without** `p_rules` (older apps) is a no-op for XP (only `updated_at` changes, no error, no row created) so old-rule numbers never overwrite recalculated ones. Existing rows are re-baselined (`day_key` null, peak = training XP) so each member's first v101 submit is accepted as reported, even though it is usually lower. `community_social_version()` becomes 9. Needs 0009.
17. [`migrations/0018_feed_presence.sql`](./migrations/0018_feed_presence.sql) — Phase 7: ranked Community feed (`community_feed_boost`, `community_feed_ranked`: only an aggregate "liked by someone you follow" signal, never liker identities, with the same visibility gates as `community_feed`) and short-lived chat viewing leases (`chat_presence`). No existing content is rewritten. `community_social_version()` becomes 10. Needs 0017 (version 9). Already applied in production.
18. [`migrations/0019_reminders_v2.sql`](./migrations/0019_reminders_v2.sql) — reminders v2 (Phase 8): `push_reminders` gets `water_mode` (`interval` | `times`), `water_times` (≤ 12), `custom` (≤ 10 own reminders `{ id, text 1–60, time, days }`) and `sent` (per-slot marks); `reminders_get` returns the new keys, `reminders_set` validates them and **keeps the stored value when a key is absent** (older apps); `reminders_due` sends meals, water times and own reminders per slot (20-minute window after the exact HH:MM in the member's time zone, once per local date, DST-safe) and returns `custom: [{id, text}]`. `community_social_version()` becomes 11. Needs 0018 (version 10).
19. [`migrations/0020_google_age_ticket.sql`](./migrations/0020_google_age_ticket.sql) — create an account with Google with the 16+ rule still enforced: table `age_tickets` (only `sha256(lower(trim(email)))` + time; RLS on, no policies, no table grants), `age_ticket_create(p_email)` (anon/authenticated; validates the e-mail, drops tickets older than 10 minutes, global cap 30 per minute, error `rate_limited`), `handle_new_user()` accepts a `provider = google` sign-up only with a fresh single-use ticket for that e-mail (consent source `google_signup`, allowed by the widened `community_consents_source_check`); the metadata path is unchanged. `community_social_version()` becomes 12. Needs 0019 (version 11).
20. [`migrations/0021_version_probe.sql`](./migrations/0021_version_probe.sql) — enforce the schema-version probe's authenticated-only execution even when PostgreSQL reuses a prepared query across roles. `STABLE` plus a function-local `search_path` prevents constant folding and SQL inlining; no elevated privileges, table changes or data writes. `community_social_version()` becomes 13. Needs 0020 (version 12). Prepared and tested locally only; production application requires separate owner approval.
21. [`migrations/0022_phase_badges.sql`](./migrations/0022_phase_badges.sql) — add `phaseWarmup1` and `phaseStretch1` to both achievement catalogs (25 XP each, minimum one claimed workout), raise the achievement ceiling to 5,775 and capability to 14. Preserves all previous catalog values, function privileges, 0021's `STABLE SECURITY INVOKER`/local `search_path` probe, RPC signatures, caps, peaks, baselines and existing records. Source prepared only; no production application is implied.
22. [`migrations/0023_moderator_notifications.sql`](./migrations/0023_moderator_notifications.sql) — moderator notifications (v143): a count-only push (and an in-app badge/dot) for new pending posts and open reports. `mod_notify_prefs` (per-moderator switch, no row = on) and `mod_notified` (ledger of already claimed items, pre-seeded with what is waiting when the migration is applied) have RLS on and no grants; `mod_queue_counts()` / `mod_notify_set()` (moderators only), `mod_notify_due()` (service_role only) and `mod_dispatch()` (run only by the cron owner) do the work; the `pg_cron` job `gymquest-moderation` (every minute) calls the existing `reminders` Edge Function with `{"action":"moderation"}` using the existing Vault secrets (no new secret). `community_social_version()` becomes 15. Needs 0022 (version 14), so 0021 → 0022 → 0023. Source prepared and tested locally only; production application requires separate owner approval.
23. [`migrations/0024_community_speed.sql`](./migrations/0024_community_speed.sql) — speed only, **not applied to production yet**: `community_feed_ranked`, `chat_list` and `chat_unread_total` run as SECURITY DEFINER with the same visibility rules written into them, so row-level security is not evaluated per row. No table or data changes, `community_social_version()` stays at 15; needs version 15. Rollback: [`rollback/0024_down.sql`](./rollback/0024_down.sql).

Apply each new file once through the SQL editor, as its own transaction, then run `NOTIFY pgrst, 'reload schema';`. Do not use `supabase db push`: production has no CLI migration history.

### v117 phase badges: deployment and rollback gate

**Separate owner approval is required before any production SQL**, including prerequisites and rollback.
Review the exact [`0022` SQL](./migrations/0022_phase_badges.sql) and
[`0022_down.sql`](./rollback/0022_down.sql), and run the focused local-only source
`node tests/social/phase-badges.js` against a disposable stack through **0021 / capability 13**.
It applies, rolls back and reapplies 0022, tests both badge publishers and privilege/cap preservation,
then restores capability 13 and removes its temporary accounts. It must not run alongside other database tests.
This is a validation instruction, not a claim that the test has run.

After separate production authorization, verify prerequisites using the authenticated capability probe;
apply approved missing migrations in order, apply 0022 once as its own transaction, then issue
`NOTIFY pgrst, 'reload schema';`. Confirm authenticated capability **14**, anonymous denial,
both new 25-XP/minimum-one rows and the 5,775 check. Full Community badge-XP rollout remains blocked
until deployment and capability confirmation; a source push or signed AAB does not authorize database writes.
No Edge Function update, `p_rules:3`, RPC signature change, historical conversion or rebaseline is needed.
The client retains `p_rules:2`; its five-XP phase training bonuses use the existing aggregate submit path.
The SQL receives no phase metadata and does not prove phase completion or working-set eligibility.

Before capability 14 (including an unavailable probe), updated clients must visibly mark the two new
Community badges as pending backend upgrade, keep old Community features working and avoid caching a
successful new-badge publication signature. Both leaderboard and profile publishers must reprobe using
the existing account/connection lifecycle and resubmit when support arrives. Local rewards still work.
Old binaries omit phase bonuses/new badges and can submit lower totals: the server already accepts
decreases. Update every client using this feature; there is no mixed-version parity guarantee.
Server UTC daily/week caps and coarse claimed-workout checks remain unchanged.

**Rollback is bounded, not data-free:** after separate authorization, run 0022_down as one transaction
and reload PostgREST. It restores the prior catalogs and capability 13, and changes only leaderboard
`achievement_xp > 5725` to **5725**, removing at most 50 XP per affected row; generated total/level
follow automatically. Training, training peaks, daily/weekly counters, timestamps, history and stored
profile IDs remain untouched. The server stores only aggregate achievement XP, not earned-ID provenance:
it cannot exactly remove phase contributions below the ceiling. Those persist until the owner's next
submit recomputes against the restored catalog; profile IDs are filtered on the next profile publication.
Local permanent badges are not revoked. Reapplying 0022 restores support, but removed aggregate XP
returns only after an updated client resubmits its earned IDs. Review affected rows before rollback:

```sql
select user_id, achievement_xp, achievement_xp - 5725 as rollback_reduction
from public.leaderboard_entries where achievement_xp > 5725;
```

`0002` is required **because you disabled “Automatically expose new tables”**: without it the new
tables have no privileges for the `authenticated` role and the API cannot reach them at all. It grants
the minimum columns/tables the app uses (`role` is deliberately **not** granted, so it can only be set
by the owner via SQL).

`0003` fixes two things the first review surfaced: a moderator could not actually suspend another
user (only an own-row update policy existed, so the update was filtered to 0 rows), and the post quota
counted `posts` rows rather than stored objects, so a direct caller could upload unlimited objects. It
adds the moderator update policy and a per-user object cap enforced on upload.

`0001` creates `profiles`, `posts`, `reports`, `blocks`, the helper functions, the triggers (new-user
profile, role/suspension guard, post guard), all RLS policies, and the two Storage buckets
(`community` private, `avatars` public) with their policies. Each file is safe to run once — **never
re-run an already-applied migration** (run only the files not yet applied — for example `0004` if `0001`–`0003` are already in place).

Verify afterwards: **Storage** shows `community` (private, 6 MB limit) and `avatars` (public, 2 MB).

**0005 on an existing project.** Production has no CLI migration history, so do **not** use
`supabase db push` (it would try to re-run 0001–0004). Run `0005_social_feed.sql` once, as one
transaction (SQL editor or the Management API). Before that, check read-only that no post points at a
photo outside its author's folder — the new `posts_paths_own` constraint makes 0005 refuse to apply
(nothing changes) while such a row exists:

```sql
select id from public.posts
 where image_path is not null and (split_part(image_path, '/', 1) <> user_id::text
                                   or split_part(thumb_path, '/', 1) <> user_id::text);
```

Release order (as released on 2026-10-11): the app (v47+) first — it sends the 16+ confirmation at
signup and hides social features until 0005 exists — then `0006`, then the v47 `delete-account`
function, then 0005. The v47 function works with and without 0005 (it skips the social tables until
they exist), so deploying it before 0005 leaves no window in which *Leave Community* misses the
user's follows, likes and shares.

**0006 — privileges for `delete-account`.** With “Automatically expose new tables” off, the 0001/0004
tables have no privileges for `service_role`, the role the function uses, so its deletes fail with
`permission denied`. The function deployed before v47 ignores those errors: *Leave Community* answers
ok while the posts, reports and blocks stay (only the Storage files go; full deletion still works
through the cascade from `auth.users`). 0006 grants only the statements the function runs — `DELETE`
on `posts`, `reports`, `blocks`, `backups`, `UPDATE (bio, avatar_path)` on `profiles`, and `SELECT` on
just the columns those statements filter on (PostgreSQL requires it) — no content reads, no inserts,
nothing on `backup_versions` (removed by the cascade). Run it once (one transaction); it also fixes the
pre-v47 function. It does not depend on 0005 and survives `0005_down`: a Release-1 rollback is
`0005_down` alone, **keeping 0006 and the v47 function** (see *Rollback* below). [`rollback/0006_down.sql`](./rollback/0006_down.sql)
exists but is **not a safe rollback**: it brings the deletion bug back (pre-v47 function) or makes Leave
Community *and* account deletion fail with `500 db_delete_failed` (v47 function) — use it only if one of
the grants itself causes a problem, and re-apply 0006 right after.

**Rollback:** [`rollback/0005_down.sql`](./rollback/0005_down.sql) (one transaction) restores the
exact pre-0005 functions, policies and `anon` privileges. It **keeps all data**: posts stay (also
text-only posts — the photo columns then stay nullable), and follows, likes, shares, 16+ confirmations,
moderation history, spam counters, rename dates and photos 2–4 move to the unexposed schema
`community_rollback` (deleting an account still removes them). Re-running 0005 moves them back and
rebuilds the counters. While rolled back, photos 2–4 of a post are visible only to the author and
moderators. Run the rollback file only from `supabase/rollback/` — never place it in `migrations/`.
Afterwards reload the API schema cache (`NOTIFY pgrst, 'reload schema';`). **Keep `0006` and the v47
`delete-account` function**: the function works while 0005 is rolled back (it skips the moved social
tables) and `0005_down` never touches the 0006 privileges. Do not redeploy the pre-v47 function and do
not run `0006_down`. The app (v47+) falls back to the pre-0005 Community by itself.

**0008 — friends, chat, comments, search.** Run it once, as one transaction, after 0005 and 0006
(it refuses to run without 0005, without `pg_cron`, or a second time). Release order: the app (v49+)
first — it shows the new features only when `community_social_version()` answers 2 and otherwise keeps
the Release-1 Community — then 0008, then the `delete-account` function that calls
`community_leave_cleanup` (the older function keeps working, but *Leave Community* then leaves the
user's friendships, chats and comments until full deletion). Retention, enforced by the daily job
`gymquest-chat-purge` (03:23 UTC): a chat closed by unfriending is deleted after 30 days, messages
after 12 months, report copies 90 days after the report is resolved. Deleting a message or a chat
removes it for both people; blocking removes the friendship, requests and the chat. Afterwards reload
the API schema cache (`NOTIFY pgrst, 'reload schema';`) and check Database → Replication shows
`messages` and `friend_requests` in `supabase_realtime`.

**0008 rollback:** [`rollback/0008_down.sql`](./rollback/0008_down.sql) (one transaction) restores the
0005 functions and policies and removes the purge job. Friend requests, friendships, chats, messages
and comments move to `community_rollback` (deleting an account still removes them; re-running 0008
moves them back). Friends-only posts stay visible only to their author and moderators. The copies of
reported messages/comments are dropped. Roll back **0008 before 0005** — never run `0005_down` while
0008 is applied. Keep 0006 and the `delete-account` function; the v49 app falls back by itself.

**0009 — leaderboard.** Release order: the app (v57+) first — it shows the leaderboard only when `community_social_version()` answers 3 — then run 0009 once, as one transaction, then `NOTIFY pgrst, 'reload schema';`. The `delete-account` function does not need redeploying (it calls `community_leave_cleanup`, which 0009 extends). **Rollback:** [`rollback/0009_down.sql`](./rollback/0009_down.sql) drops the leaderboard (there is no other data to keep: XP lives in the app) and sets the version back to 2; the app hides the leaderboard by itself.

**0010 — push notifications.** Release order:
1. The app (v60+) first. It shows the notification switch only when `community_social_version()` answers 4 and `community-config.js` has `vapidPublicKey`.
2. Run 0010 once, as one transaction, then `NOTIFY pgrst, 'reload schema';`.
3. Set the three function secrets (the key pair is generated once; only the **public** half is in `community-config.js`):
   ```bash
   supabase secrets set VAPID_PUBLIC_KEY=<base64url public key> VAPID_PRIVATE_KEY=<base64url private key> VAPID_SUBJECT=https://surotvsk.github.io/Gymquest/
   ```
4. Deploy the function: `supabase functions deploy push` (keep JWT verification on).

Between steps 2 and 4 people can already turn notifications on; messages are simply not notified yet. The `delete-account` function does not need redeploying (0010 extends `community_leave_cleanup`; full deletion removes the devices by cascade). **Rollback:** [`rollback/0010_down.sql`](./rollback/0010_down.sql) removes the devices and the "already notified" log and sets the version back to 3; the app hides the switch and stops calling `push` by itself. The `push` function can stay deployed (without 0010 it sends nothing). Roll back **0010 before 0009**.

**0011 — replies, reactions, shared plans/workouts, profile achievements.** Release order: the app (v63+) first — it shows these features only when `community_social_version()` answers 5 or more — then run 0011 once, as one transaction, then `NOTIFY pgrst, 'reload schema';`. No function needs redeploying. Messages that carry a plan or workout keep a normal text line, so older app versions still read them. **Rollback:** [`rollback/0011_down.sql`](./rollback/0011_down.sql) (roll back 0012 first if it is applied) removes reactions, the shared items under posts, the achievement showcase and the reply links / shared items on messages (message texts stay); version back to 4.

**0012 — reminders.** Release order:
1. The app (v63+) (shows the Reminders card only at version 6).
2. Run 0012 once, as one transaction, then `NOTIFY pgrst, 'reload schema';` (installs `pg_net`, creates the cron job).
3. Generate one random secret (at least 32 characters) and set it as a function secret: `supabase secrets set REMINDER_SECRET=<secret>`.
4. Deploy the function **without JWT verification** (the database calls it, protected by the secret): `supabase functions deploy reminders --no-verify-jwt`.
5. Store the function URL and the same secret in Vault (SQL editor):
   ```sql
   select vault.create_secret('https://<project>.supabase.co/functions/v1/reminders', 'gq_reminders_url');
   select vault.create_secret('<the same secret>', 'gq_reminders_secret');
   ```
Until step 5 the job runs but sends nothing. **Rollback:** [`rollback/0012_down.sql`](./rollback/0012_down.sql) removes the job, settings and functions (version back to 5); delete the two Vault secrets and the `reminders` function if they are no longer wanted.

**0020 — Google sign-up with age ticket.** Release order: the **app (v109) first** (it uses tickets only when `community_social_version()` answers 12 or more, before that it keeps today's flow), then run 0020 once as one transaction + `NOTIFY pgrst, 'reload schema';`. Post-check: version = 12; `age_tickets` exists with RLS on and no grants to `anon`/`authenticated`; `age_ticket_create` is executable by `anon` and `authenticated`; an e-mail sign-up without the 16+ flag is still refused. **Rollback:** [`rollback/0020_down.sql`](./rollback/0020_down.sql) (one transaction; restores the 0005 `handle_new_user`, narrows the consent source check back, drops function and table, version 11; consents with source `google_signup` become `signup`). Tested by `tests/social/google-age.js` (the local GoTrue has Google disabled, so the trigger is tested through direct `auth.users` inserts with `provider: google`).

**0021 — schema-version probe hardening (local candidate).** The old immutable SQL function could become a constant in a prepared plan: a query first executed as `authenticated` could then return the schema version as `anon`, despite its EXECUTE grant being absent. 0021 keeps the function `SECURITY INVOKER`, makes it `STABLE` with a local `search_path`, and explicitly keeps execution authenticated-only. The signed-out `age_ticket_supported()` probe is unchanged. Apply only after 0020, with separate owner approval and the production pre-check/apply/post-check protocol; no Edge Function redeploy is needed. Pre-check: version 12. Apply the file once as one transaction, then `NOTIFY pgrst, 'reload schema';`. Post-check: authenticated version 13, anonymous denial including an authenticated-warmed prepared query, and signed-out age-ticket support still available. **Rollback:** [`rollback/0021_down.sql`](./rollback/0021_down.sql), before rolling back 0020; restores version 12 and its original prepared-plan limitation, without changing tables or user data. Local proof: `tests/social/version-probe.js`, plus Google-age and older/partial rollback-chain checks.

**0023 — moderator notifications (v143).** Prerequisite: capability 14, i.e. 0021 → 0022 → 0023 in this order, each as its own owner-approved step with a pre-check (`community_social_version()` answers the expected number: 12 → 13 → 14), one transaction, `NOTIFY pgrst, 'reload schema';` and a post-check. **Applied to production (mbjbtprkwvoqgqphgudq) on 2026-12-14:** it answered 14 beforehand (0021 and 0022 were already live), `reminders` was deployed as v5 first, the app (v143) was pushed, then 0023 was applied as one transaction, followed by `NOTIFY pgrst, 'reload schema';` and the post-checks below (version 15, no table access for `authenticated`, `mod_notify_due` only for `service_role`, `mod_dispatch` for nobody, cron `gymquest-moderation` = `* * * * *`, ledger pre-seeded). `mod_dispatch()` returns null (no HTTP call) while nothing new is waiting, so an idle minute shows no `net._http_response` row. Release order for a fresh project: (1) deploy only the Edge Function `reminders` (`npx supabase functions deploy reminders --use-api --no-verify-jwt --project-ref <ref>`; `push` is not redeployed — `reminders` bundles its own copy of the shared code); an older `reminders` ignores the request body, so it must be live before the cron job exists; (2) the app (v143) — it uses 0023 only when `community_social_version()` answers 15 or more; (3) 0021, 0022, 0023. Moderator push stays off until all three are applied (no cron job exists before 0023, and the app does not call the new functions below 15). Needs the existing Vault secrets `gq_reminders_url` / `gq_reminders_secret` (0012 step 5); without them `mod_dispatch()` does nothing. Post-check: version = 15; `mod_notify_prefs` and `mod_notified` have RLS on and no table privileges for `authenticated`; `mod_notify_due` is executable only by `service_role`; `mod_dispatch` is executable by none of `anon` / `authenticated` / `service_role`; `cron.job` has `gymquest-moderation` with `* * * * *` (the full query list is in the file header). **Rollback order:** [`rollback/0023_down.sql`](./rollback/0023_down.sql) **first** (one transaction, version 15 → 14: removes the cron job, the four functions, `reports_open_idx` and both tables — only the switch values and the ledger; posts, reports and moderation history are untouched), then — only if wanted — the previous `reminders` function (if it were rolled back first, the minutely moderation call would reach the old function, which ignores the body and would run `reminders_due()` every minute), then `0022_down` / `0021_down`, newest first. Tested by `tests/social/mod-notify.js` and `tests/social/push-moderation.js`.

**0019 — reminders v2.** Release order: deploy the Edge Function `reminders` first (`supabase functions deploy reminders --no-verify-jwt`; it sends the new `custom` list and is harmless before the migration), then the app (v107, which shows the new card only when `community_social_version()` answers 11 or more), then run 0019 once as one transaction + `NOTIFY pgrst, 'reload schema';`. Apps v105/v106 keep working: their `reminders_set` has no new keys, so water times and own reminders are kept. Post-check: version = 11; `push_reminders` has the four new columns; `reminders_keys` and `reminders_slot_due` are not executable by `anon`/`authenticated`; `reminders_due` is executable only by `service_role`; existing rows have `water_mode = 'interval'`, no water times, no own reminders. **Rollback:** [`rollback/0019_down.sql`](./rollback/0019_down.sql) (one transaction; drops only what 0019 added, so own reminders and exact water times are lost; restores 0012/0013 functions, version 10). Tested by `tests/social/reminders.js`.

**0017 — leaderboard v2 (v101 XP rules).** Release order: the **app (v101) first** (it sends `p_rules: 2` and the new achievement ids only when `community_social_version()` answers 9 or more; before that it keeps the old payload), then run 0017 once as one transaction + `NOTIFY pgrst, 'reload schema';`. Apps older than v101 keep working: their submits are accepted without error but ignored, so their members show the last stored value until they update. Post-check: `select public.community_social_version()` = 9; `leaderboard_submit` exists only with 6 arguments (`p_rules`), `anon` cannot execute it, `leaderboard_achievement_value_v2` is not executable by `anon`/`authenticated`; level for total 0 / 79 / 80 / 2,940 / 10,440 = 0 / 0 / 1 / 14 / 29; `leaderboard_entries` row count unchanged. Nobody's XP in the app changes because of the migration. **Rollback:** [`rollback/0017_down.sql`](./rollback/0017_down.sql) (one transaction; restores the 0009 5-argument `leaderboard_submit`, the old achievement table use, `level = total / 100`, the 5,150 ceiling, version 8; rows are kept and re-baselined by each member's next submit). Roll back 0017 before 0009. Tested by `tests/social/leaderboard.js`.

**0016 — Android message alerts (FCM).** Android app first (web is unaffected), then run 0016 once as one transaction + `NOTIFY pgrst, 'reload schema';`, then set the function secret `FCM_SERVICE_ACCOUNT` (Firebase service-account JSON) and redeploy `push`. Post-check: `push_fcm_tokens` exists with RLS on and no grants; `authenticated` can execute only `push_fcm_register` / `push_fcm_unregister`; `push_subscriptions` row count unchanged; version unchanged. **Rollback:** [`rollback/0016_down.sql`](./rollback/0016_down.sql) (deletes the Android tokens, restores the 0010 `push_targets()` and the 0012 leave clean-up; web push devices untouched). Tested by `tests/social/push-fcm.js`.

**0014 — train together.** App (v72+) first (it shows nothing new until version 7), then run 0014 once as one transaction + `NOTIFY pgrst, 'reload schema';`. Post-check: `select public.community_social_version()` = 7; the three `train_*` tables are in `supabase_realtime`; `anon` has no access. **Rollback:** [`rollback/0014_down.sql`](./rollback/0014_down.sql) (removes the sessions, summaries, cheers, functions and trigger; version back to 6; the app hides the feature again). Roll back 0014 before 0013.

**0015 — Seen in chats.** App (v81+) first (it shows *Sent / Seen* only at version 8), then run 0015 once as one transaction + `NOTIFY pgrst, 'reload schema';`. Post-check: `select public.community_social_version()` = 8; policy `chat_reads_select_participants` exists and `chat_reads_select_own` is gone; `chat_reads` is in `supabase_realtime`; a non-participant reads 0 rows of a conversation's `chat_reads`. **Rollback:** [`rollback/0015_down.sql`](./rollback/0015_down.sql) (restores the own-row-only policy, removes `chat_reads` from Realtime, version back to 7; no rows removed; the app hides the label again). Roll back 0015 before 0014.

**0013 — reminders on by default.** App (v65+) first, then run 0013 once + `NOTIFY pgrst, 'reload schema';`. `reminders_get()` returns the defaults switched on and `saved: false` for members who never saved settings; the app then saves them once in the phone's time zone. Version stays 6. **Rollback:** [`rollback/0013_down.sql`](./rollback/0013_down.sql) (defaults off again; saved rows keep their values). Roll back 0013 before 0012.

## 3. Authentication (email + password)
1. **Authentication → Providers → Email**: enable **Email** and keep **Confirm email** ON.
   Do **not** disable email confirmation to work around mail limits.
2. **Authentication → SMTP**: configure **custom SMTP** (e.g. Resend, Postmark, SendGrid, or your own).
   Supabase's built-in mailer is for testing only and is heavily rate-limited — real sign-ups need
   custom SMTP. Without it, verification emails will not reach most users.
3. **Authentication → URL configuration**: set **Site URL** to your deployed app
   (`https://surotvsk.github.io/Gymquest/`) and add it under **Redirect URLs**.
4. **Authentication → Email Templates → Reset Password**: make the link
   `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery` (instead of `{{ .ConfirmationURL }}`).
   Opening that link only shows GymQuest's set-password form; the one-time token is used when the
   person presses **Set password**, so email scanners that open links first (Outlook Safe Links,
   antivirus, company gateways) can no longer use it up. Links in the old format keep working.

## 4. Deploy the privileged delete-account function
```bash
supabase functions deploy delete-account
```
Do **not** set `SUPABASE_URL`, `SUPABASE_ANON_KEY` or `SUPABASE_SERVICE_ROLE_KEY` yourself — these are
**reserved secrets that Supabase provides to Edge Functions automatically**; attempting to set them
manually is rejected. The function reads them from `Deno.env` at runtime, so the **service_role key is
never** placed in `community-config.js`, the repository, or logs.
The function needs migration `0006` (privileges); every failed database step returns HTTP 500 with
the step (`db_delete_failed` + table, `db_update_failed`, `delete_failed`) — never a false success.

### Push notifications function (0010)
```bash
supabase functions deploy push
```
It needs the secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (see 0010 above) and
answers `server_not_configured` without them. It only contacts the browsers' push services
(Google FCM, Apple, Mozilla, Microsoft); payloads are encrypted for each device (RFC 8291) and signed
with VAPID (RFC 8292). Generate a key pair once, e.g.:
```bash
node -e 'const c=require("crypto");const k=c.generateKeyPairSync("ec",{namedCurve:"prime256v1"}).privateKey.export({format:"jwk"});const b=(s)=>Buffer.from(s,"base64url");console.log("public:",Buffer.concat([Buffer.from([4]),b(k.x),b(k.y)]).toString("base64url"));console.log("private:",k.d)'
```
Put the public key into `community-config.js` (`vapidPublicKey`) and keep the private key only in the
function secrets. Changing the key pair later makes every device register again: the app tries this
by itself on its next start, and on iPhone the person may have to turn the switch on again.

## 5. Point the app at your project
Edit [`../community-config.js`](../community-config.js) and set ONLY:
```js
supabaseUrl: 'https://<project>.supabase.co',
supabaseAnonKey: '<publishable/anon key>',
vapidPublicKey: '<Web Push public key, only with 0010>',
```
Then bump `CACHE_VERSION` in `sw.js` **and** the `?v=` strings in `index.html`, and redeploy. (The
service worker precaches the config file, so a version bump is what makes it refresh.)

## 6. Grant the first moderator (owner only)
In the SQL editor, as the project owner:
```sql
update public.profiles set role = 'moderator' where username = 'YOUR_USERNAME';
```
The API can never do this — the `profiles_guard` trigger rejects `role` changes from clients.
**Publishing stays disabled until at least one moderator exists** (`moderation_ready()`): that is the
"moderated beta" switch.

## 7. Test with two accounts
Sign up two users in the app (opt in via ☰ Community), make one a moderator, then verify: approve
posts, feed visibility, profile, reports, blocking, quotas, and account deletion.

---

## Community rules & privacy (shown in the app)
- Share only your own photos, and only what you are comfortable making public.
- No nudity, harassment, hate, or medical/body-shaming claims. Moderators may remove content and
  suspend accounts.
- **Community is online and public.** Everything else in GymQuest — workouts, history, measurements,
  timers, and your **private Progress photos** — stays on your device (or, with sync, in your private
  account) and is never published. Only the text and the photos you explicitly put in a post are
  uploaded, and only after a moderator approves the post do others see it.
- Removing your account deletes your community profile, posts and stored community media. It cannot
  recall copies others already saved, and it never touches your private on-device data.

## Owner decisions / legal (not asserted)
- **Minimum age: 16** (decided). Every account confirms it at signup (server-enforced, only the fact is
  stored, never a birth date); accounts created before 0005 confirm once before they can see or
  interact with other people's posts. Private sync works without it.
- **Moderation capacity & response times**, a takedown/appeal process, a content policy and a privacy
  notice are **your** decisions. This repository provides the mechanism, not legal compliance.
- **Data residency / GDPR-style obligations** for public user content depend on your jurisdiction —
  review them before enabling the beta.

## Limits (Free-plan friendly)
- ~5 MB maximum upload copy (the app already compresses and generates thumbnails); buckets cap at
  6 MB (`community`) and 2 MB (`avatars`).
- **10 active (pending + approved) posts per user**, **at most 4 photos per post** and **40 stored files
  per user** (20 photos + thumbnails), enforced server-side.
- Spam limits (server-side): 200 follows/day, 300 likes/hour, 50 shares/day, 20 reports/day, 20 posts/day.
- Feed is paginated and only ever requests thumbnails for cards; signed photo links last **10 minutes**
  and are refreshed when a feed reloads. Shares point to the original post — nothing is copied and
  there are no public or external links.

### Notification title "Gym-Lift" (Edge Functions only; DEPLOYED 2026-12-11)

Source change: the visible title of chat alerts (`push/index.ts` Web Push, `push/fcm.ts` Android FCM) and of reminder alerts (`reminders/index.ts`) is now `Gym-Lift` instead of `GymQuest`. No database change, no migration, no new secret, no client change (the web service worker and the Android app show whatever title they receive). Tests: `node tests/social/push-fcm-ef.js` passes (25/25); `tests/social/push.js`, `reminders.js` and `ui-push.js` assertions are updated and need the local stack.

Production protocol (needs separate owner approval; a source push does not deploy anything):
1. **Pre-check:** note the currently deployed versions: `supabase functions list`; confirm a chat alert and a reminder arrive with the title `GymQuest`.
2. **Exact change:** `supabase functions deploy push` (keep JWT verification on) and `supabase functions deploy reminders --no-verify-jwt`. Nothing else.
3. **Impact:** only the title text of new notifications changes. Notifications already delivered are not changed. A failed deploy leaves the previous function running.
4. **Post-check:** send a chat message between two test accounts on the local or approved test pair and confirm the title `Gym-Lift` on web and on Android; wait for one reminder run and confirm its title.
5. **Rollback:** check out the commit before this change (`git show df6c110:supabase/functions/push/index.ts` etc.), redeploy the same two functions, and confirm the title is `GymQuest` again.

Deployed on 2026-12-11 with `npx supabase functions deploy <name> --use-api [--no-verify-jwt] --project-ref mbjbtprkwvoqgqphgudq` (`--use-api` because the local Docker bundler could not find the entrypoint). Before: `push` v5 (JWT on), `reminders` v3 (JWT off). After: `push` v6 (JWT on), `reminders` v4 (JWT off); `delete-account` untouched at v8. Post-check: the downloaded deployed source contains `title: 'Gym-Lift'` in all four places, and unauthenticated POSTs still get 401 from both. Not checked: a delivered notification between two test accounts. Rollback copies of the previous sources are in `claude-code/edge-rollback-v138/` (outside the repo).
