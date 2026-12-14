'use strict';
/* GymQuest moderator notifications (migration 0023 + the `reminders` Edge Function, action "moderation").
   LOCAL test stack only (lib.js refuses anything else); disposable local accounts, removed at the end.

   Needs 0023 applied; for the end-to-end part the functions served locally (`reminders` with verify_jwt
   off, REMINDER_SECRET, test VAPID keys, PUSH_TEST_ENDPOINT_PREFIX = the mock push service of push-mock.js,
   port 9871) and the Vault secrets gq_reminders_url / gq_reminders_secret pointing at the local function
   (the same ones tests/social/reminders.js uses). For the Android (FCM) part the served function also needs
     FCM_SERVICE_ACCOUNT (any service-account JSON with a private key), FCM_TOKEN_URL=http://host.docker.internal:9873/token,
     FCM_SEND_URL=http://host.docker.internal:9873/send/{project}
   (this file starts that fake FCM endpoint on GQ_FCM_MOCK_PORT, default 9873); GQ_SKIP_FCM=1 skips that part.
   Env: GQ_REMINDER_SECRET (the same secret as in the served function and in Vault).

   The minutely cron job is switched off while the suite runs (so that no tick claims items under the test's
   hands) and back on at the end. Usage: node tests/social/mod-notify.js [filter]

   Covers: access (anon / non-moderator / suspended refused; mod_notify_due and mod_dispatch not executable by
   anon or authenticated, checked with the privilege functions and with real calls; no direct table access),
   the queue counts (pending posts, open reports of a post / comment / chat message / user) and how
   approving / rejecting / resolving reduce them, the default-ON switch, mod_notify_due (claims once, own items
   excluded, opted-out / suspended / non-moderator / no-device moderators not targeted but items still claimed,
   2-hour window, 7-day ledger purge), end to end cron-style dispatch → pg_net → function → encrypted
   count-only notification in the device's language (no username / caption / reason anywhere), FCM, gone
   devices deleted, the 0023 guards, and rollback + re-apply (objects gone, content untouched, ledger seeded). */
const http = require('http');
const path = require('path');
const L = require('./lib');
const { startMock, device, decrypt, vapidOk, received, statusFor } = require('./push-mock');
const { check, section, errText, sql, sqlVal, lit } = L;
const FILTER = process.argv[2] ? new RegExp(process.argv[2], 'i') : null;
const J = JSON.stringify;
const REPO = path.resolve(__dirname, '..', '..');
const UP23 = path.join(REPO, 'supabase', 'migrations', '0023_moderator_notifications.sql');
const SECRET = process.env.GQ_REMINDER_SECRET || '';
const FN = L.URL_ + '/functions/v1/reminders';
const FCM_PORT = Number(process.env.GQ_FCM_MOCK_PORT || 9873);
const SKIP_FCM = process.env.GQ_SKIP_FCM === '1';
const MARK = 'gqmod' + L.runTag;                       // goes into captions, reasons and messages: must never reach a notification
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (r) => r && !r.error;
const rows = (r) => (r && Array.isArray(r.data) ? r.data : []);
const code = (r) => (r && r.error && (r.error.code || '')) || '';
const TEXT = { sk: 'Na moderovanie čaká: ', en: 'To moderate: ', es: 'Por moderar: ', 'pt-BR': 'Para moderar: ', fr: 'À modérer : ', ar: 'بانتظار الإشراف: ' };
const LANGS = Object.keys(TEXT);
const made = [];                                       // every account created here (deleted in the end)

async function member(tag, { moderator = false } = {}) {
  const u = await L.newUser('mn-' + tag);
  made.push(u);
  if (moderator) L.makeModerator(u);
  const j = await u.c.rpc('community_join');
  if (j.error) throw new Error('community_join ' + tag + ': ' + errText(j));
  return u;
}
async function addDevice(u, lang) {
  const d = device('mn-' + u.tag + '-' + L.runTag);
  const r = await u.c.rpc('push_subscribe', { p_endpoint: d.endpoint, p_p256dh: d.p256dh, p_auth: d.auth, p_lang: lang || 'en' });
  if (r.error) throw new Error('push_subscribe: ' + errText(r));
  return d;
}
async function post(u, text) {
  const r = await u.c.rpc('create_post', { p_text: text || 'post ' + MARK, p_photos: [], p_visibility: 'public' });
  if (!ok(r)) throw new Error('create_post: ' + errText(r));
  return r.data;
}
const setStatus = async (M, id, status) => {
  const r = await M.c.from('posts').update(status === 'approved' ? { status, published_at: new Date().toISOString() } : { status }).eq('id', id).select('id');
  if (!ok(r) || !rows(r).length) throw new Error('post status ' + status + ': ' + errText(r));
};
async function reportRow(u, row) {
  const r = await u.c.from('reports').insert(Object.assign({ reporter_id: u.id, reason: 'REASON-' + MARK }, row)).select('id').single();
  if (!ok(r)) throw new Error('report: ' + errText(r));
  return r.data.id;
}
async function befriend(a, b) {
  const s = await a.c.from('friend_requests').insert({ from_id: a.id, to_id: b.id }).select('id').single();
  if (!ok(s)) throw new Error('request: ' + errText(s));
  const r = await b.c.rpc('accept_friend_request', { p_request: s.data.id });
  if (!ok(r)) throw new Error('accept: ' + errText(r));
  const c = await a.c.rpc('open_chat', { p_friend: b.id });
  if (!ok(c)) throw new Error('open_chat: ' + errText(c));
  return c.data;
}
const counts = async (M) => {
  const r = await M.c.rpc('mod_queue_counts');
  if (r.error) throw new Error('mod_queue_counts: ' + errText(r));
  return r.data;
};
const drain = async () => {
  const r = await L.admin.rpc('mod_notify_due');
  if (r.error) throw new Error('mod_notify_due: ' + errText(r));
  return r.data;
};
const entry = (data, u) => data.find((x) => x.user_id === u.id);
const cron = (on) => sql(`do $$ begin perform cron.alter_job(jobid, active := ${on ? 'true' : 'false'}) from cron.job where jobname = 'gymquest-moderation'; end $$;`);
const reload = async () => { sql(`notify pgrst, 'reload schema';`); await wait(1500); };
const fnExists = (sig) => sqlVal(`select to_regprocedure(${lit(sig)}) is not null`) === 't';
/* posts_guard forces created_at back for everyone but a moderator session: skip the triggers for this one statement. */
const backdate = (table, id, hours) => sql(`begin; set local session_replication_role = replica;
  update public.${table} set created_at = now() - interval '${hours} hours' where id = ${lit(id)}; commit;`);
const ledger = (kind, id) => Number(sqlVal(`select count(*) from public.mod_notified where kind = ${lit(kind)} and item_id = ${lit(id)}`));

/* A fake FCM (token + send endpoints), reachable from the function's container. */
const fcmSeen = [];
function startFcmMock() {
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.url === '/token') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(J({ access_token: 'ya29.mod-test', expires_in: 3599, token_type: 'Bearer' })); return; }
      if (/^\/send\//.test(req.url)) {
        let msg = {}; try { msg = JSON.parse(body).message || {}; } catch (_e) { /* ignore */ }
        fcmSeen.push(msg);
        if (String(msg.token).includes('-dead-')) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(J({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } })); return; }
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(J({ name: 'projects/gq-test/messages/1' })); return;
      }
      res.writeHead(404); res.end();
    });
  });
  return new Promise((r) => srv.listen(FCM_PORT, '0.0.0.0', () => r(srv)));
}

const scenarios = [];
const scenario = (name, fn) => scenarios.push({ name, fn });
let M1, M2;                                            // two active moderators, created once

scenario('version and cron job', async () => {
  check('community_social_version() is 15 or later (0023)', Number(sqlVal('select public.community_social_version()')) >= 15);
  const job = sqlVal(`select schedule || '|' || command from cron.job where jobname = 'gymquest-moderation'`);
  check('cron job gymquest-moderation runs every minute and calls mod_dispatch()', job === '* * * * *|select public.mod_dispatch()', job);
  check('the reminders job (every 5 minutes) is untouched', sqlVal(`select schedule from cron.job where jobname = 'gymquest-reminders'`) === '*/5 * * * *');
  check('both tables have RLS on and no policies', sqlVal(`select count(*) from pg_class where oid in ('public.mod_notify_prefs'::regclass, 'public.mod_notified'::regclass) and relrowsecurity`) === '2'
    && sqlVal(`select count(*) from pg_policies where tablename in ('mod_notify_prefs', 'mod_notified')`) === '0');
  check('no table privileges for anon / authenticated / service_role', sqlVal(`select string_agg(has_table_privilege(r, t, 'select')::text, ',') from unnest(array['anon','authenticated','service_role']) r, unnest(array['public.mod_notify_prefs','public.mod_notified']) t`) === 'false,false,false,false,false,false');
  check('partial index reports_open_idx exists', sqlVal(`select to_regclass('public.reports_open_idx') is not null`) === 't');
});

scenario('access: anon, non-moderators and suspended moderators are refused; internal functions not executable', async () => {
  const N = await member('acc-n');                     // a member, not a moderator
  const S = await member('acc-s', { moderator: true });
  const anon = L.anon();
  check('anon: mod_queue_counts refused (42501)', code(await anon.rpc('mod_queue_counts')) === '42501');
  check('anon: mod_notify_set refused (42501)', code(await anon.rpc('mod_notify_set', { p_on: false })) === '42501');
  check('non-moderator: mod_queue_counts refused (42501)', code(await N.c.rpc('mod_queue_counts')) === '42501');
  check('non-moderator: mod_notify_set refused (42501) and nothing stored', code(await N.c.rpc('mod_notify_set', { p_on: false })) === '42501'
    && sqlVal(`select count(*) from public.mod_notify_prefs where user_id = ${lit(N.id)}`) === '0');
  check('moderator is allowed', ok(await M1.c.rpc('mod_queue_counts')));
  sql(`update public.profiles set suspended = true where id = ${lit(S.id)};`);
  check('suspended moderator: mod_queue_counts refused (42501)', code(await S.c.rpc('mod_queue_counts')) === '42501');
  check('suspended moderator: mod_notify_set refused (42501)', code(await S.c.rpc('mod_notify_set', { p_on: false })) === '42501');
  for (const fn of ['mod_notify_due', 'mod_dispatch']) {
    const sig = 'public.' + fn + '()';
    check(fn + ': not executable by anon / authenticated (has_function_privilege) and not by PUBLIC',
      sqlVal(`select has_function_privilege('anon', ${lit(sig)}, 'execute') or has_function_privilege('authenticated', ${lit(sig)}, 'execute')`) === 'f'
      && sqlVal(`select count(*) from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = ${lit(sig)}::regprocedure and a.grantee = 0`) === '0');
    check(fn + ': real calls by anon, a member and a moderator → 42501',
      code(await anon.rpc(fn)) === '42501' && code(await N.c.rpc(fn)) === '42501' && code(await M1.c.rpc(fn)) === '42501');
  }
  check('mod_notify_due is executable by service_role only', sqlVal(`select has_function_privilege('service_role', 'public.mod_notify_due()', 'execute')`) === 't');
  check('mod_dispatch is not even executable by service_role (cron owner only): real call refused', code(await L.admin.rpc('mod_dispatch')) === '42501');
  check('mod_queue_counts / mod_notify_set: authenticated yes, anon no', sqlVal(`select has_function_privilege('authenticated', 'public.mod_queue_counts()', 'execute')::text || has_function_privilege('authenticated', 'public.mod_notify_set(boolean)', 'execute')::text || has_function_privilege('anon', 'public.mod_queue_counts()', 'execute')::text || has_function_privilege('anon', 'public.mod_notify_set(boolean)', 'execute')::text`) === 'truetruefalsefalse');
  for (const [who, c] of [['anon', anon], ['a member', N.c], ['a moderator', M1.c], ['service_role', L.admin]]) {
    const tables = ['mod_notify_prefs', 'mod_notified'];
    const reads = await Promise.all(tables.map((t) => c.from(t).select('*')));
    check(who + ': no direct read of the preference or the ledger table', reads.every((r) => !!r.error), J(reads.map((r) => r.data)));
  }
  const w = await M1.c.from('mod_notify_prefs').insert({ user_id: M1.id, enabled: false });
  const w2 = await M1.c.from('mod_notified').insert({ kind: 'post', item_id: '00000000-0000-4000-8000-000000000001' });
  check('a moderator cannot write the tables directly either', !!w.error && !!w2.error && sqlVal(`select count(*) from public.mod_notify_prefs where user_id = ${lit(M1.id)}`) === '0');
});

scenario('queue counts: pending posts and open reports (post, comment, chat message, user)', async () => {
  const base = await counts(M1);
  check('counts shape: posts, reports, notify (default true)', Number.isInteger(base.posts) && Number.isInteger(base.reports) && base.notify === true, J(base));
  const A = await member('cnt-a'), B = await member('cnt-b'), C = await member('cnt-c'), D = await member('cnt-d');
  const p1 = await post(A, 'pending ' + MARK);
  let c = await counts(M1);
  check('a new post waits: posts + 1', c.posts === base.posts + 1 && c.reports === base.reports, J(c));
  const own = await post(M1, 'moderator own ' + MARK);
  c = await counts(M2);
  check('the moderator\'s own pending post is part of the queue (the push skips it, the counter does not)', c.posts === base.posts + 2, J(c));
  const rPost = await reportRow(B, { post_id: p1 });
  const rUser = await reportRow(B, { reported_user_id: A.id });
  const p2 = await post(D, 'to be commented ' + MARK);
  await setStatus(M1, p2, 'approved');
  const cm = await C.c.from('post_comments').insert({ post_id: p2, user_id: C.id, body: 'comment ' + MARK }).select('id').single();
  check('a comment on an approved post', ok(cm), errText(cm));
  const repC = await B.c.rpc('report_comment', { p_comment: cm.data.id, p_reason: 'REASON-' + MARK });
  check('report of a comment', ok(repC), errText(repC));
  const conv = await befriend(A, C);
  const msg = await A.c.from('messages').insert({ conversation_id: conv, sender_id: A.id, body: 'message ' + MARK }).select('id').single();
  const repM = await C.c.rpc('report_message', { p_message: msg.data.id, p_reason: 'REASON-' + MARK });
  check('report of a chat message', ok(repM), errText(repM));
  c = await counts(M1);
  check('4 reports (post, user, comment, message) and 2 pending posts are counted', c.posts === base.posts + 2 && c.reports === base.reports + 4, J(c) + ' base ' + J(base));
  check('both moderators see the same counts', J(await counts(M2)) === J(c));
  const repCid = rows(await M1.c.from('reports').select('id').eq('comment_id', cm.data.id))[0].id;
  const repMid = rows(await M1.c.from('reports').select('id').eq('message_id', msg.data.id))[0].id;
  await setStatus(M1, p1, 'approved');
  c = await counts(M1);
  check('approving a post: posts - 1', c.posts === base.posts + 1, J(c));
  await setStatus(M1, own, 'rejected');
  c = await counts(M1);
  check('rejecting a post: posts - 1', c.posts === base.posts, J(c));
  let r = await M1.c.rpc('resolve_report', { p_report: rPost, p_outcome: 'dismissed', p_remove_post: false });
  check('dismissing a report: reports - 1', ok(r) && (await counts(M1)).reports === base.reports + 3, errText(r));
  r = await M1.c.rpc('resolve_report', { p_report: rUser, p_outcome: 'upheld', p_remove_post: false });
  check('upholding a report: reports - 1', ok(r) && (await counts(M1)).reports === base.reports + 2, errText(r));
  r = await M1.c.rpc('resolve_report', { p_report: repCid, p_outcome: 'upheld', p_remove_post: true });
  check('upholding a comment report and removing the comment: reports - 1', ok(r) && (await counts(M1)).reports === base.reports + 1, errText(r));
  r = await M1.c.rpc('resolve_report', { p_report: repMid, p_outcome: 'dismissed', p_remove_post: false });
  c = await counts(M1);
  check('everything reviewed: back to the starting counts', ok(r) && c.posts === base.posts && c.reports === base.reports, J(c));
});

scenario('preferences: default ON (no row), set, persist, null refused', async () => {
  check('no row at the start = notify true', sqlVal(`select count(*) from public.mod_notify_prefs where user_id = ${lit(M2.id)}`) === '0' && (await counts(M2)).notify === true);
  let r = await M2.c.rpc('mod_notify_set', { p_on: false });
  check('switching off returns false and persists', ok(r) && r.data === false && (await counts(M2)).notify === false
    && sqlVal(`select enabled::text from public.mod_notify_prefs where user_id = ${lit(M2.id)}`) === 'false', errText(r));
  check('it is per moderator: the other one is still ON', (await counts(M1)).notify === true);
  r = await M2.c.rpc('mod_notify_set', { p_on: true });
  check('switching on returns true and persists', ok(r) && r.data === true && (await counts(M2)).notify === true
    && sqlVal(`select enabled::text from public.mod_notify_prefs where user_id = ${lit(M2.id)}`) === 'true', errText(r));
  r = await M2.c.rpc('mod_notify_set', { p_on: null });
  check('null is refused (invalid_value) and the stored value stays', code(r) === 'P0001' && /invalid_value/.test(errText(r)) && (await counts(M2)).notify === true, errText(r));
  r = await M2.c.rpc('mod_notify_set', { p_on: true });
  check('repeating the same value is fine (one row)', ok(r) && sqlVal(`select count(*) from public.mod_notify_prefs where user_id = ${lit(M2.id)}`) === '1');
});

scenario('mod_notify_due: claims once; own items excluded; opt-out, suspended, non-moderator and no-device not targeted but items claimed', async () => {
  await drain();                                       // everything older is claimed
  const D1 = await member('due-1', { moderator: true }), D2 = await member('due-2', { moderator: true });
  const Doff = await member('due-off', { moderator: true }), Dnone = await member('due-none', { moderator: true });
  const Dsus = await member('due-sus', { moderator: true }), NM = await member('due-nm');
  const A = await member('due-a'), B = await member('due-b');
  const dev = {};
  for (const [k, u, lang] of [['d1', D1, 'en'], ['d2', D2, 'sk'], ['off', Doff, 'fr'], ['sus', Dsus, 'es'], ['nm', NM, 'ar']]) dev[k] = await addDevice(u, lang);
  check('a moderator can opt out', ok(await Doff.c.rpc('mod_notify_set', { p_on: false })));
  sql(`update public.profiles set suspended = true where id = ${lit(Dsus.id)};`);
  const pa = await post(A, 'caption ' + MARK);
  const pd1 = await post(D1, 'own ' + MARK);
  const rd2 = await reportRow(D2, { post_id: pa });
  const rb = await reportRow(B, { reported_user_id: A.id });
  const due = await drain();
  const e1 = entry(due, D1), e2 = entry(due, D2);
  check('D1: A\'s post counted, D1\'s own post excluded; both reports counted → 1 post + 2 reports', e1 && e1.posts === 1 && e1.reports === 2 && e1.n === 3, J(e1));
  check('D2: both posts counted; D2\'s own report excluded → 2 posts + 1 report', e2 && e2.posts === 2 && e2.reports === 1 && e2.n === 3, J(e2));
  check('devices come along: endpoint + lang for the web device, empty fcm list', e1 && e1.subs.length === 1 && e1.subs[0].endpoint === dev.d1.endpoint && e1.subs[0].lang === 'en' && e1.fcm.length === 0
    && e2 && e2.subs[0].lang === 'sk', J(e1));
  check('the result carries only ids, counts and device data (no content, no names)', due.every((x) => J(Object.keys(x).sort()) === J(['fcm', 'n', 'posts', 'reports', 'subs', 'user_id']))
    && !J(due).includes(MARK));
  check('opted-out, no-device, suspended and non-moderator accounts are not targeted',
    !entry(due, Doff) && !entry(due, Dnone) && !entry(due, Dsus) && !entry(due, NM) && !entry(due, A) && !entry(due, B));
  check('all four items are claimed in the ledger, including the ones nobody could be told about',
    ledger('post', pa) === 1 && ledger('post', pd1) === 1 && ledger('report', rd2) === 1 && ledger('report', rb) === 1);
  const again = await drain();
  check('the second call returns [] (claimed once)', Array.isArray(again) && again.length === 0, J(again));
  // the opted-out moderator: new item, still claimed; switching back on gives no stale burst
  const pe = await post(A, 'later ' + MARK);
  const third = await drain();
  check('an item arriving while opted out: moderators who are on get it, the opted-out one does not, the item is claimed',
    entry(third, D1) && entry(third, D1).n === 1 && !entry(third, Doff) && ledger('post', pe) === 1, J(third));
  check('switching back on', ok(await Doff.c.rpc('mod_notify_set', { p_on: true })));
  const fourth = await drain();
  check('no stale burst after switching on again', fourth.length === 0, J(fourth));
  // a moderator whose only new item is their own is skipped, others are not
  await post(D1, 'own again ' + MARK);
  const fifth = await drain();
  check('only own items → no entry for that moderator; the others still get it', !entry(fifth, D1) && entry(fifth, D2) && entry(fifth, D2).n === 1, J(fifth));
  // the 2-hour window
  const old = await post(A, 'old ' + MARK);
  const oldRep = await reportRow(B, { post_id: old });
  backdate('posts', old, 3); backdate('reports', oldRep, 3);
  check('the back-dating took effect', sqlVal(`select count(*) from public.posts where id = ${lit(old)} and created_at < now() - interval '2 hours'`) === '1');
  const sixth = await drain();
  check('items older than 2 hours are ignored (not notified, not claimed)', sixth.length === 0 && ledger('post', old) === 0 && ledger('report', oldRep) === 0, J(sixth));
  // the 7-day purge
  const fakeOld = '00000000-0000-4000-8000-0000000000a1', fakeNew = '00000000-0000-4000-8000-0000000000a2';
  sql(`insert into public.mod_notified (kind, item_id, created_at) values ('post', ${lit(fakeOld)}, now() - interval '8 days'), ('post', ${lit(fakeNew)}, now() - interval '6 days');`);
  await drain();
  check('ledger rows older than 7 days are purged, newer ones stay', ledger('post', fakeOld) === 0 && ledger('post', fakeNew) === 1);
  sql(`delete from public.mod_notified where item_id = ${lit(fakeNew)};`);
});

scenario('end to end: mod_dispatch → pg_net → reminders function → count-only encrypted notification (6 languages, FCM, gone devices)', async () => {
  if (!SECRET) { check('GQ_REMINDER_SECRET set', false); return; }
  let r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J({ action: 'moderation' }) });
  check('function refuses a moderation call without the secret', r.status === 401, r.status);
  r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-gq-reminder': SECRET.slice(0, -1) + 'x' }, body: J({ action: 'moderation' }) });
  check('function refuses a moderation call with a wrong secret', r.status === 401, r.status);
  const vault = sqlVal(`select decrypted_secret from vault.decrypted_secrets where name = 'gq_reminders_secret'`);
  check('the Vault secret gq_reminders_secret equals GQ_REMINDER_SECRET', vault === SECRET && /^http/.test(sqlVal(`select decrypted_secret from vault.decrypted_secrets where name = 'gq_reminders_url'`)));
  await drain();
  check('nothing unclaimed (and an old pending item around): mod_dispatch makes no request', sqlVal('select public.mod_dispatch()') === '');
  const mods = {};
  for (const lang of LANGS) { mods[lang] = await member('e2e-' + lang.replace('-', ''), { moderator: true }); mods[lang].dev = await addDevice(mods[lang], lang); }
  const off = await member('e2e-off', { moderator: true }); off.dev = await addDevice(off, 'en');
  await off.c.rpc('mod_notify_set', { p_on: false });
  const gone = await member('e2e-gone', { moderator: true }); gone.dev = await addDevice(gone, 'en');
  const sus = await member('e2e-sus', { moderator: true }); sus.dev = await addDevice(sus, 'en');
  sql(`update public.profiles set suspended = true where id = ${lit(sus.id)};`);
  const nm = await member('e2e-nm'); nm.dev = await addDevice(nm, 'en');
  const fcmMod = await member('e2e-fcm', { moderator: true });
  const tokLive = 'fcm-live-' + L.runTag + ':APA91b' + 'x'.repeat(40), tokDead = 'fcm-dead-' + L.runTag + ':APA91b' + 'x'.repeat(40);
  await fcmMod.c.rpc('push_fcm_register', { p_token: tokLive, p_lang: 'fr' });
  await fcmMod.c.rpc('push_fcm_register', { p_token: tokDead, p_lang: 'sk' });
  statusFor[gone.dev.id] = 410;
  const X = await member('e2e-x'), Y = await member('e2e-y');
  const px = await post(X, 'CAPTION-' + MARK);
  await post(X, 'CAPTION2-' + MARK);
  await reportRow(Y, { post_id: px });
  const req = sqlVal('select public.mod_dispatch()');
  check('dispatch queued one HTTP request (pg_net)', /^\d+$/.test(req), req);
  const listeners = LANGS.map((l) => mods[l].dev.id).concat([gone.dev.id]);
  for (let i = 0; i < 60 && !listeners.every((id) => received.some((x) => x.id === id)); i++) await wait(500);
  for (const lang of LANGS) {
    const d = mods[lang].dev;
    const got = received.filter((x) => x.id === d.id);
    check(lang + ': exactly one notification', got.length === 1, String(got.length));
    if (!got.length) continue;
    let p = null; try { p = decrypt(d, got[0].body); } catch (e) { p = { error: String(e) }; }
    check(lang + ': decrypted — type moderation, tag gq-moderation, title Gym-Lift, count 3 in the device language', p && p.type === 'moderation' && p.tag === 'gq-moderation'
      && p.title === 'Gym-Lift' && p.body === TEXT[lang] + '3', J(p));
    check(lang + ': only type/title/body/tag — no username, caption, reason or id anywhere; valid VAPID', J(Object.keys(p || {}).sort()) === J(['body', 'tag', 'title', 'type'])
      && !J(p).includes(MARK) && !J(p).includes(X.id) && !J(p).includes(Y.id) && vapidOk(got[0].headers.authorization) === '', J(p));
    check(lang + ': short-lived and replaced by the next one (TTL 3600, topic gqmod)', /^3600$/.test(String(got[0].headers.ttl || '')) && got[0].headers.topic === 'gqmod', J({ ttl: got[0].headers.ttl, topic: got[0].headers.topic }));
  }
  check('opted-out, suspended and non-moderator devices received nothing', ![off, sus, nm].some((u) => received.some((x) => x.id === u.dev.id)));
  const status = sqlVal(`select coalesce(status_code::text, 'pending') from net._http_response where id = ${req}`);
  check('the HTTP call from the database got 200', status === '200', status);
  check('the function answers with counts only', /"moderators":\d+,"sent":\d+,"gone":\d+,"failed":\d+,"skipped":\d+/.test(sqlVal(`select content from net._http_response where id = ${req}`)), sqlVal(`select content from net._http_response where id = ${req}`));
  check('a gone device (410) is deleted, the others stay', sqlVal(`select count(*) from public.push_subscriptions where endpoint = ${lit(gone.dev.endpoint)}`) === '0'
    && sqlVal(`select count(*) from public.push_subscriptions where endpoint = ${lit(mods.en.dev.endpoint)}`) === '1');
  delete statusFor[gone.dev.id];
  if (SKIP_FCM) check('FCM part skipped (GQ_SKIP_FCM=1)', true);
  else {
    for (let i = 0; i < 30 && fcmSeen.filter((m) => m.token === tokLive || m.token === tokDead).length < 2; i++) await wait(500);
    const live = fcmSeen.find((m) => m.token === tokLive), dead = fcmSeen.find((m) => m.token === tokDead);
    check('FCM: both tokens of the moderator were tried (serve the function with the FCM_* variables, see the file header)', !!live && !!dead, J(fcmSeen.map((m) => m.token)));
    const n = (live && live.android && live.android.notification) || {};
    check('FCM live token: French count-only text, channel moderation, tag and collapse key gq-moderation, data {type: moderation}, TTL 1 h',
      live && n.title === 'Gym-Lift' && n.body === TEXT.fr + '3' && n.channel_id === 'moderation' && n.tag === 'gq-moderation' && live.android.collapse_key === 'gq-moderation'
      && live.data && J(live.data) === J({ type: 'moderation' }) && live.android.ttl === '3600s', J(live));
    check('FCM dead token (UNREGISTERED): Slovak text, then deleted; the live token stays', dead && dead.android.notification.body === TEXT.sk + '3'
      && sqlVal(`select count(*) from public.push_fcm_tokens where token = ${lit(tokDead)}`) === '0' && sqlVal(`select count(*) from public.push_fcm_tokens where token = ${lit(tokLive)}`) === '1');
    check('FCM payloads carry no username, caption or reason', !J(fcmSeen).includes(MARK) && !J(fcmSeen).includes(X.id));
  }
  const count = received.length;
  check('a second tick without new items: mod_dispatch returns null, no request', sqlVal('select public.mod_dispatch()') === '');
  await wait(3000);
  check('... and no further notification arrives', received.length === count);
  check('opt-out only affects the push: the opted-out moderator still sees the queue and notify=false', (await counts(off)).notify === false && (await counts(off)).posts >= 2);
});

scenario('0023 refuses to apply twice and on capability 13', async () => {
  let err = '';
  try { L.sqlFile(UP23); } catch (e) { err = String(e.stderr || e.message); }
  check('applying 0023 on version 15 is refused ("already applied")', /0023 already applied/.test(err), err);
  const undone = L.rollbackFrom(22);                  // 0023 and 0022 → capability 13
  try {
    check('now at capability 13', sqlVal('select public.community_social_version()') === '13');
    err = '';
    try { L.sqlFile(UP23); } catch (e) { err = String(e.stderr || e.message); }
    check('applying 0023 on version 13 is refused and names 0021 and 0022', /0023 requires version 14/.test(err) && /0021/.test(err) && /0022/.test(err), err);
    check('the refused run left nothing behind', sqlVal(`select to_regclass('public.mod_notified') is null and to_regclass('public.mod_notify_prefs') is null`) === 't');
  } finally {
    L.reapply(undone);
    await reload();
  }
  check('0022 and 0023 are back: version 15', sqlVal('select public.community_social_version()') === '15');
});

scenario('rollback and re-apply: objects gone, content untouched, pending items seeded as claimed', async () => {
  const A = await member('rb-a'), B = await member('rb-b');
  const pending = await post(A, 'pending at apply time ' + MARK);
  const rep = await reportRow(B, { reported_user_id: A.id });
  const old = await post(A, 'old pending ' + MARK);
  backdate('posts', old, 3);
  await M1.c.rpc('mod_notify_set', { p_on: false });
  await drain();
  sql(`delete from public.mod_notified where item_id in (${lit(pending)}, ${lit(rep)}, ${lit(old)});`);   // as if they had never been claimed
  const content = () => sqlVal(`select (select count(*) from public.posts) || ':' || (select count(*) from public.reports) || ':' || (select count(*) from public.moderation_actions) || ':' || (select count(*) from public.profiles where role = 'moderator')`);
  const snapshot = content();
  const undone = L.rollbackFrom(23);
  let reapplied = false;
  try {
    check('only 0023 rolled back; version 14', undone.length === 1 && undone[0].n === 23 && sqlVal('select public.community_social_version()') === '14', J(undone.map((m) => m.n)));
    check('tables, four functions, the partial index and the cron job are gone', sqlVal(`select to_regclass('public.mod_notify_prefs') is null and to_regclass('public.mod_notified') is null and to_regclass('public.reports_open_idx') is null`) === 't'
      && !fnExists('public.mod_queue_counts()') && !fnExists('public.mod_notify_set(boolean)') && !fnExists('public.mod_notify_due()') && !fnExists('public.mod_dispatch()')
      && sqlVal(`select count(*) from cron.job where jobname = 'gymquest-moderation'`) === '0');
    check('the reminders cron job and the posts index are untouched', sqlVal(`select count(*) from cron.job where jobname = 'gymquest-reminders'`) === '1' && sqlVal(`select to_regclass('public.posts_status_created_idx') is not null`) === 't');
    check('posts, reports, moderation actions and moderators: row counts unchanged', content() === snapshot, content() + ' vs ' + snapshot);
    await reload();
    check('capability 14 keeps the 0021 probe semantics (authenticated 14, anon refused)', (await M1.c.rpc('community_social_version')).data === 14 && code(await L.anon().rpc('community_social_version')) === '42501');
    check('the moderation RPCs are missing for the app (it falls back)', !!(await M1.c.rpc('mod_queue_counts')).error);
    let again = '';
    try { L.sqlFile(path.join(REPO, 'supabase', 'rollback', '0023_down.sql')); } catch (e) { again = String(e.stderr || e.message); }
    check('rolling back twice is refused (requires version 15)', /0023 rollback requires version 15/.test(again), again);
  } finally {
    L.reapply(undone); reapplied = true;
    await reload();
  }
  check('re-applied: version 15, job back every minute, content untouched', reapplied && sqlVal('select public.community_social_version()') === '15'
    && sqlVal(`select schedule from cron.job where jobname = 'gymquest-moderation'`) === '* * * * *' && content() === snapshot);
  check('every pending post and open report of the moment is seeded as claimed (also the one older than 2 hours)', ledger('post', pending) === 1 && ledger('report', rep) === 1 && ledger('post', old) === 1);
  const due = await drain();
  check('nothing is notified right after applying (no burst)', due.length === 0, J(due));
  check('switches are lost with the rollback (documented): default ON again', (await counts(M1)).notify === true && sqlVal('select count(*) from public.mod_notify_prefs') === '0');
  check('after re-applying, the privileges are the same as before', code(await L.anon().rpc('mod_dispatch')) === '42501' && code(await M1.c.rpc('mod_notify_due')) === '42501'
    && sqlVal(`select has_function_privilege('service_role', 'public.mod_notify_due()', 'execute')`) === 't');
  cron(false);
});

(async () => {
  const mock = await startMock();
  const fcmMock = SKIP_FCM ? null : await startFcmMock();
  let setupError = null;
  try {
    M1 = await member('mod-1', { moderator: true });
    M2 = await member('mod-2', { moderator: true });
    cron(false);                                       // no tick may claim items under the test's hands
    for (const sc of scenarios) {
      if (FILTER && !FILTER.test(sc.name)) continue;
      section(sc.name);
      try { await sc.fn(); } catch (e) { check('scenario error: ' + sc.name, false, String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); }
    }
  } catch (e) { setupError = e; check('setup error', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); }
  finally {
    try { cron(true); } catch (e) { check('cron job switched back on', false, String(e)); }
    for (const u of made) { try { sql(`delete from auth.users where id = ${lit(u.id)};`); } catch (_e) { /* best effort */ } }
    mock.close(); if (fcmMock) fcmMock.close();
  }
  console.log('\n==== checks: ' + L.results.pass + ' passed, ' + L.results.fail + ' failed ====');
  process.exit(L.results.fail || setupError ? 1 : 0);
})();
