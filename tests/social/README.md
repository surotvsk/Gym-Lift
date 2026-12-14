# Social feed (migration 0005) — local verification suite

Everything here runs against a **local Supabase test stack** (Docker, `supabase start`), never
production: `lib.js` refuses any URL that is not `http://127.0.0.1` / `localhost`. The local stack's
service key and db container are used only to create disposable users, act as a local test
moderator and inspect rows; neither exists in production.

## Permanent production test accounts — NEVER DELETE

`gqsync-c`, `gqsocial-a` and `gqsocial-b` are permanent production test accounts for ongoing GymQuest
development. **Never delete them** and never use them for full account deletion ("Delete my account",
`delete-account` mode `full`) or for injected-failure tests. Full deletion and failure-injection tests
run only with disposable **local** accounts on the local Supabase stack (`tests/social/delete-account.js`).
Do not create another production account without separate approval. Their credentials live outside
the repository.

## Run

```bash
# local stack: supabase init + 0001–0004 copied into its migrations/, then `supabase start`
export GQ_LOCAL_URL=http://127.0.0.1:54321 GQ_LOCAL_ANON=... GQ_LOCAL_SERVICE=...   # supabase status -o env
export GQ_STATE=/tmp/gq-seed.json                                                 # outside the repo

node tests/social/seed-pre0005.js      # v46-style data + shows the pre-0005 gaps are open
# apply supabase/migrations/0005_social_feed.sql to the LOCAL db (one transaction)
node tests/social/run.js               # feature, privacy and access-rule (RLS) suite
# apply supabase/migrations/0006_delete_account_grants.sql; serve the function: `supabase functions serve`
node tests/social/delete-account.js    # both deletion modes, every failure reported, 0006 least privilege
GQ_BASELINE=<snapshot after 0001–0004> GQ_SNAPSHOT=<snapshot cmd> node tests/social/rollback.js
GQ_COMMUNITY_CONFIG=<local community-config.js> node tests/social/ui.js   # real Chrome
# apply supabase/migrations/0008_social_phase2.sql to the LOCAL db (needs pg_cron)
node tests/social/phase2.js            # search, friends, chat + Realtime, comments, purge, deletion
GQ_COMMUNITY_CONFIG=<local community-config.js> node tests/social/ui-phase2.js   # real Chrome, port 8124
# apply supabase/migrations/0009_leaderboard.sql to the LOCAL db (needs 0008)
node tests/social/leaderboard.js       # leaderboard limits, server-side achievement XP, privacy, ranking, rollback
GQ_COMMUNITY_CONFIG=<local community-config.js> node tests/social/ui-leaderboard.js   # real Chrome, port 8124
GQ_COMMUNITY_CONFIG=<local community-config.js> node tests/social/ui-invite.js       # real Chrome, port 8124; no DB writes
# 0010 push: serve the functions with test VAPID keys and PUSH_TEST_ENDPOINT_PREFIX=http://host.docker.internal:9871/push/
# (supabase functions serve --env-file <file>), export GQ_VAPID_PUBLIC=<that public key>; the local
# community-config.js needs vapidPublicKey. A mock push service listens on port 9871 (push-mock.js).
node tests/social/push.js             # push: RFC 8291 vector, access, register/unregister, send, grouping, refusals, gone devices, cleanup, rollback
GQ_COMMUNITY_CONFIG=<local community-config.js> node tests/social/ui-push.js         # real Chrome, port 8124
node tests/social/extras.js           # 0011: replies, reactions, shared plans/workouts (chat + posts), profile achievements, rollback
GQ_COMMUNITY_CONFIG=<local community-config.js> node tests/social/ui-extras.js       # real Chrome: the same in the app (+ share after a workout)
# 0012 reminders: functions served with REMINDER_SECRET (reminders with verify_jwt = false), Vault secrets gq_reminders_url / gq_reminders_secret
GQ_REMINDER_SECRET=<secret> node tests/social/reminders.js   # settings, who is due, end to end cron → pg_net → function → push, rollback
# 0023 moderator notifications: same served functions + Vault secrets as reminders.js (and the fake FCM endpoint the file starts on port 9873; GQ_SKIP_FCM=1 skips it)
GQ_REMINDER_SECRET=<secret> node tests/social/mod-notify.js  # access, counts, switch, claiming, end to end → push, FCM, guards, rollback
node tests/social/push-moderation.js  # Node only (no stack): moderation texts, FCM message fields, reminders routing; port 9875
node tests/app/set-weights.js         # different weights per set in a workout (no accounts, no network)
```

**Match production:** set `auto_expose_new_tables = false` under `[api]` in the local stack's
`supabase/config.toml` before `supabase db reset` (production has “Automatically expose new tables”
off). With the default (on), every table is granted to `anon`/`authenticated`/`service_role` and
privilege bugs stay hidden — the pre-v47 Leave Community bug passed locally that way.

The existing suites (`tests/auth`, `tests/sync`) run against the same local stack with
`GQ_COMMUNITY_CONFIG` (serves a local `community-config.js` instead of the repository's) and a Node
`GQ_GENLINK` helper; both harnesses now also run on Linux.

## What is covered

| File | Proves |
|---|---|
| `seed-pre0005.js` | data created by the v46 flows; before 0005 an approved post's text can be edited, a post can point at another user's photo, and signed-out visitors can read profiles |
| `run.js` | migration keeps the pre-0005 data; 16+ at signup (admin and public paths) and the one-time prompt; existing users without it keep private sync but see no posts; no signed-out access to any Community table, function or photo; text-only and 1–4 photo posts, size/type/count limits; photo-path ownership, no photo added later, no swap after review; text locked after review; pending/rejected/approved visibility of posts and photos 1–4; follows (duplicate/self refused, counts, lists); likes (one per user, "who liked" private also from authors and moderators); shares; Following feed (shares once, newest first, paging); block clean-up and mutual hiding of profiles, posts, photos and lists; suspension and lifting; report review (dismiss / uphold + remove); privacy of backups, consents, moderation history, rate events; reserved usernames, look-alikes of moderators, 30-day rename limit; spam limits; v46 app queries still work; Leave Community and full deletion leave no social rows, and a delete failure is reported |
| `rollback.js` | `0005_down` restores the pre-0005 schema, policies and privileges (compared with a snapshot); every row is preserved in `community_rollback`; v46 flows work; deleting an account while rolled back still removes its archived rows; re-applying 0005 restores the rows and rebuilds the counters exactly; a second rollback gives the same result |
| `delete-account.js` | needs 0006; runs with 0005 applied, absent or rolled back. service_role has exactly the 0006 privileges — checked with SQL and through the real Data API with the service key (allowed deletes/updates succeed; content reads, inserts, other columns, `backup_versions` refused with 42501); anon has no access to any Community/backup table or bucket; a user cannot read or change another user's backup, blocks, reports, bio or posts; unauthenticated calls refused; Leave Community removes posts, reports, blocks both ways, files (and with 0005 follows both ways, likes, shares, rate events), clears the bio, keeps account, backup and 16+ confirmation; full deletion leaves nothing (incl. `backup_versions` via the cascade from `auth.users`); an injected failure in **every** database step of both modes (each delete, the profile update, the auth-user delete) answers 500 with the step and never ok — full deletion then keeps the account — and a retry completes; revoking any single 0006 privilege makes its step fail visibly. Disposable **local** accounts only |
| `ui.js` | the app in Chrome: 16+ checkbox, composing from a device file and a progress photo with GPS/camera EXIF — stored files carry none; moderator approval refused when the text changed after review; like, share (with confirmation), photo viewer, follow, lists, Following feed, report reasons, block, age card, reserved names; social features hidden when 0005 is missing; no untranslated keys in 6 languages; no page exceptions |
| `phase2.js` | needs 0008. Search finds only Community members with "Show me in search" on, never blocked users; friend requests (duplicate, reverse, self, non-member, in another's name and blocked refused, at most 3 to one person in 30 days, accept only by the recipient), friend lists visible only to the two friends; chat only between friends, messages readable by the two participants only — never by moderators, also not through Realtime; unread counts and read markers; unfriending closes the chat (read-only) and the purge deletes it after 30 days, messages after 12 months, report copies 90 days after resolution; deleting a message or chat removes it for both; friends-only posts and their photos visible only to friends, never in Everyone/Following, never shareable, visibility locked after review; comments on visible posts only, deletion rights, counts, rate limit; message/comment reports keep only a copy of that item; blocking removes friendship, requests, chat and comments; Leave Community and full deletion (through the Edge Function) leave no Phase 2 rows; no `anon` access and no direct privileges beyond the policies |
| `ui-phase2.js` | the app in Chrome: 5 tabs with Community, Motivation as a Progress sub-tab; feed and comments; search and a friend request with a live badge; accept; live chat both ways; friends-only post; the search setting; 6 languages incl. RTL with no untranslated keys; after `0008_down` the Release-1 Community comes back, and again the new one after re-applying 0008 |
| `leaderboard.js` | needs 0009. Version 3; no `anon` or direct table access; non-members cannot submit; the first submission is the baseline; 300 training XP per UTC day and 1,000 per ISO week; decreases accepted at once; a different device week keeps the stored week XP; achievement XP computed on the server (unknown ids ignored, impossible ones dropped, all 25 = 5,150); hidden, suspended, non-member, blocked and moderator-removed members left out; moderation history; ties by time reached; last week's rows left out of the week tab; own rank outside the top 20; Leave Community and account deletion remove the row; `0009_down` and re-apply |
| `ui-leaderboard.js` | the app in Chrome: XP reported after a workout equals what the app shows; Top 20 with gold/silver/bronze badges, own pinned row with its real rank, week tab, profile link; privacy switch on by default, hidden state with Show me; moderator remove and the removed note; 320 px phone (no overflow, every value and header visible, also in Arabic); 6 languages with no raw keys; offline message |
| `ui-invite.js` | the Community invitation window (v58, daily since v59): not shown to a brand-new user on day one, shown after start when due (once per calendar day), closes with Not now / ✕ / Esc / tap outside and is postponed, never over an open dialog or on the Community tab, Join turns Community on and opens the sign-in form, members never see it, hidden from the other suites unless `gq_test_invite` is set; 6 languages, Arabic RTL, 320 px fit, screenshots |
| `push.js` | 0010 + `push` function: encryption equals the RFC 8291 example; no direct table access, only members register, ownership moves with the device, at most 10 devices; a sent message reaches only the friend's devices, decrypted with an independent implementation (name only, in their language, chat id, never the text), valid VAPID; no double notification; quick follow-ups grouped (20 s per chat); refusals (stranger, recipient, old message, no sign-in, bad request, block); gone devices deleted; unknown push servers never contacted; leave/delete remove devices; rollback and re-apply |
| `ui-push.js` | the app in Chrome (stand-in PushManager pointing at the mock): turn on from Chats and Profile, language follows the app, a UI-sent message reaches the friend, the service worker shows the notification, tapping opens the chat (message and `?chat=` start, address cleaned, Back), off/on/sign-out unregister, blocked / not supported / iPhone-without-Home-Screen notes, 6 languages, fallback when 0010 is rolled back, no errors |
| `extras.js` | 0011: replies only within the same chat (cleared when the original is deleted); shared plan / workout format validated (kind, sizes, numbers, per-set weights); reactions: one per person, participants only, never moderators or strangers, closed chats refuse new ones, not in Realtime; posts with a shared item are atomic, reviewed, follow the post's visibility, cannot be added after review or to someone else's post; profile achievements keep only real ids that match the workout count, top 3, hide, block, leave cleanup; older app calls still work; rollback |
| `ui-extras.js` | the app in Chrome: share a plan and a workout in chat, the friend sees the card in their language and saves it as a plan, reply with quote, ❤️ → 🔥 → removed, attach the current plan to a post, moderator sees it in the queue, feed card + save ("(2)" names), Share to Community after finishing a workout, top 3 achievements on own and friend's profile + hide, 6 languages, fallback when 0011 is rolled back, no errors |
| `reminders.js` | 0012: settings validation (time zone, times, intervals, days), access (functions only), who is due (water interval, meal/workout 20-minute windows, weekday, never twice, needs a registered device), end to end: `reminders_dispatch()` → pg_net → `reminders` function (secret checked) → encrypted, signed notification, leave cleanup, rollback (cron job removed / restored) |
| `mod-notify.js` | 0023: moderators only (anon, non-moderators and suspended moderators refused; `mod_notify_due` / `mod_dispatch` not executable by `anon` / `authenticated`; no direct table access); queue counts of pending posts and open reports (post, comment, chat message, user) and how approving / rejecting / resolving reduce them; the switch (default on, persisted, null refused); `mod_notify_due` claims each item once, leaves out own items, skips opted-out / suspended / no-device moderators (their items are still claimed), ignores items older than 2 hours; end to end `mod_dispatch()` → pg_net → `reminders` function → encrypted count-only notification per language (no names, captions or reasons), FCM, gone devices deleted; the 0023 guards; rollback and re-apply with content untouched. Switches the minutely cron job off while it runs |
| `push-moderation.js` | Node only: `moderation.ts` texts in six languages, `deliverFcmMessages()` fields (channel, collapse key, data, ttl, gone tokens), `deliverFcm()` unchanged, `reminders/index.ts` routing with stubbed Deno / Supabase (wrong secret → 401 before any database call, `action: moderation` vs reminders, dead devices deleted, database error → 500 without content) |
| `../app/set-weights.js` | per-set weights: carry-over to later sets, comma input, empty value refused, reload, history `setWeights` / `plannedWeight` / top completed set as `weight`, records and comparison, history/calendar text, editing history, 6 languages, 390 px |

## Results — v47 release candidate (2026-10-10, local stack, Fedora 44, Docker 29.7)

One clean run from a freshly reset local database (0001–0004), final code:

| Step | Result |
|---|---|
| seed: pre-0005 gaps open (text editable after approval, foreign photo path, anon reads profiles) | 3 / 3 confirmed |
| 0005 with a post pointing at another user's photo | refused, schema identical to the baseline |
| 0005 applied (one transaction) | ok |
| `run.js` access rules / features / privacy / deletion | **216 / 216** |
| `rollback.js` down → compare → re-apply → down → re-apply | **54 / 54** |
| new `delete-account` while 0005 is rolled back (Leave Community) | 3 / 3 |
| `ui.js` real Chrome | **48 / 48** |
| `tests/auth/run-auth.js` | 53 / 55 — the 2 failures (F, M: signup with an already-registered email) are a difference of the local auth server, which answers `422 user_already_exists`; the unchanged v46 build fails the same 2 checks locally, and both passed on production (v46). Re-run on production after release. |
| `tests/sync/run.js "^smoke"` | 6 / 6 |
| `tests/sync/live-verify.js` | 38 / 38 |
| `tests/sync/run.js "RLS\|delete cloud backup"` | 7 / 7 |

## Results — 0006 grants fix (2026-10-11, local stack with auto-expose OFF like production)

Privileges after `db reset` match production: `anon` gets 42501 on all six 0001/0004 tables, helper
functions stay executable, `service_role` has no SELECT/INSERT/UPDATE/DELETE on them. The production
function (`a2fd84f`) reproduces the production bug here exactly.

| Step | Result |
|---|---|
| seed (gap 3 is already closed with auto-expose off) | 3 / 3 |
| 0005 refused with a hijacked post, schema identical; then applied | ok |
| `run.js` | **216 / 216** |
| `rollback.js` (schema incl. 0006 grants identical to the baseline after each rollback) | **54 / 54** |
| `delete-account.js` — 0005 applied / rolled back / absent | **148 / 148**, **128 / 128**, **128 / 128** |
| new function while 0005 is rolled back (`ef-rolledback`) | 3 / 3 |
| legacy Community UI (0001–0004 + 0006, v47 function, incl. Leave Community) | 24 / 24 |
| `ui.js` real Chrome | **48 / 48** |
| `tests/auth/run-auth.js` | 53 / 55 — F and M fail only locally: the local auth server (GoTrue v2.197.0) answers `422 user_already_exists` for a signup with a registered email, production (same version) answers neutrally; F/M passed 12 / 12 on production on 2026-10-11 |
| `tests/sync/run.js "^smoke\|^offline"` / `live-verify.js` / `"RLS\|delete cloud backup"` | 12 / 12, 38 / 38, 7 / 7 |

Rollback matrix (function served locally; L = Leave Community, F = full deletion; F works in every case
with grants, by cascade):

| Schema | 0006 | Function | Result |
|---|---|---|---|
| 0001–0004 | no | production | **bug**: L answers ok, posts/reports/blocks/bio stay |
| 0001–0004 | yes | production | L and F correct |
| 0001–0004 | rolled back | production | **bug again** |
| 0001–0004 | yes | v47 | L and F correct |
| 0005 | yes | production (before the v47 function is deployed) | L removes posts/reports/blocks/bio/files; the user's follows/likes/shares stay until v47 is deployed; F correct |
| 0005 | rolled back | production | **bug** |
| 0005 | rolled back | v47 | L **and F** answer 500 `db_delete_failed` — no false success, but no one can delete their account |
| 0005 | re-applied | v47 | correct |
| 0005 rolled back | yes | v47 / production (= Release-1 rollback target) | correct |
| 0005 rolled back | rolled back | production | **bug** (= production today) |

## Phase 7 (0018)

`node tests/social/feed-presence.js` uses only the existing local stack and disposable accounts. It checks
ranking/cursors, visibility and grants, lease expiry/multiple viewers, cooldown after suppression, Apple
target retention, rollback, and a timed deep cursor. It restores the initial migration state.
`node tests/social/push-presence.js` checks the Apple exception and conservative delivery defaults.
Deployment order is app → 0018 → push function; production execution requires owner approval.

The UI push rollback scenario closes active chats and awaits lease cleanup before removing the RPCs,
then reloads the app to verify older-server behavior. Queued lease cleanup also rechecks known server
support before sending; this is covered by `tests/android/native-phase7.js`.

2026-11-09 local Phase7 results: feed-presence38/38, push-presence10/10, FCM transport25/25, DB FCM34/34. Deep cursor985ms/1829 local posts; local schema restored.

2026-11-14 screenshot-free rollback correction: `native-phase7` 29/29 and `ui-push` 61/61.
The prior `chat_viewing` rollback-console failure is resolved without filtering console errors.

## Capability 15 (0023) and the older suites

`version-probe.js`, `phase-badges.js` and `leaderboard.js` pin capability 13 or 14, so each rolls 0023 back first (`L.rollbackFrom(23)`, or 22 for `phase-badges.js`) and re-applies it in `finally`; the stack ends at the capability it started with. Run database suites one at a time. `L.rollbackFrom(n)` / `L.reapply()` know 0023 (`lib.js` STACK).

## Schema-version probe hardening (0021, local candidate)

After applying 0021 to the local stack, run `node tests/social/version-probe.js` with the local loader environment.
It checks authenticated RPC access, anonymous denial after the same prepared SQL query has been warmed under
the authenticated role, anonymous Data API denial, the unchanged signed-out Google age-support probe,
repeat-migration refusal, rollback to version 12 and reapplication to version 13.

Local results: version-probe 13/13, Google-age server 41/41, extras 63/63, leaderboard 81/81. The latter two
exercise older and partial migration rollback/reapply chains with 0021 present. Shared rollback helpers include
0021, and the Google-age suite restores its starting supported schema version rather than pinning 12.

The feed UI fixture also owns enough older posts for pagination on a clean local database. Its offline test
moves the sentinel out of observer range before scrolling back; it does not force internal feed flags.
Screenshot-free `ui-feed` passed 69/69, including Retry, Back/filter restoration and phone/desktop layouts.
No production execution or deployment is included in these results.
