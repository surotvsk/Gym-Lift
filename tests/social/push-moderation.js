'use strict';
/* GymQuest — moderator notification delivery (migration 0023, Edge Functions). Node only: no Supabase
   stack, no accounts, no Deno. Local mock servers on 127.0.0.1 stand in for the browser push service and
   for Google's token / FCM endpoints.

     node tests/social/push-moderation.js        (port 9875, override with GQ_MOD_TEST_PORT)

   Checks:
   - supabase/functions/push/moderation.ts: the count-only text in all six languages (sk, en, es, pt-BR,
     fr, ar), unknown language → English, the count is clamped to a whole number >= 0, the Web Push payload
     and the FCM message fields carry no content (type, title, body, tag only);
   - supabase/functions/push/fcm.ts: deliverFcmMessages() sends build(lang) per token with the moderation
     channel / collapse key / data / ttl, reports unregistered tokens as gone, caps at 10 tokens, never
     throws; deliverFcm() (the chat sender) still produces exactly the same FCM message as before;
   - supabase/functions/reminders/index.ts, run in Node with a stubbed Deno and Supabase client: wrong
     secret → 401 before any database call; body {"action":"moderation"} calls mod_notify_due and NOT
     reminders_due; an empty / unknown body is still the reminders run; each device gets an encrypted
     "To moderate: N" in its own language, under the fixed tag, with a count only; dead devices are deleted
     (push_gone / push_fcm_gone); unknown push hosts and FCM without a secret are skipped; a database error
     answers 500 db_error without content. */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { device, decrypt } = require('./push-mock');

const REPO = path.resolve(__dirname, '..', '..');
const FN = path.join(REPO, 'supabase', 'functions');
const PORT = Number(process.env.GQ_MOD_TEST_PORT) || 9875;
const BASE = 'http://127.0.0.1:' + PORT;
const SECRET = 'm'.repeat(40);
let pass = 0, fail = 0;
const check = (n, ok, info) => { if (ok) pass++; else fail++; console.log((ok ? '  PASS ' : '  FAIL ') + n + (!ok && info !== undefined ? '  -> ' + JSON.stringify(info) : '')); };
const section = (s) => console.log('\n== ' + s + ' ==');
const J = (v) => JSON.stringify(v);
const b64u = (buf) => Buffer.from(buf).toString('base64url');

/* test keys: VAPID (P-256) for Web Push, RSA service account for FCM */
const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const jwk = ec.privateKey.export({ format: 'jwk' });
const VAPID_PUBLIC = b64u(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]));
const VAPID_PRIVATE = jwk.d;
const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = { type: 'service_account', project_id: 'gq-test', client_email: 'push@gq-test.iam.gserviceaccount.com',
  private_key: rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }) };

/* mock services */
const pushes = [];     // { id, headers, body }
const sends = [];      // FCM: { auth, msg }
let tokenStatus = 200;
const pushStatus = {}; // device id -> HTTP status
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    if (req.url.startsWith('/push/')) {
      const id = decodeURIComponent(req.url.slice(6));
      pushes.push({ id, headers: req.headers, body });
      res.writeHead(pushStatus[id] || 201); res.end(); return;
    }
    if (req.url === '/token') {
      if (tokenStatus !== 200) { res.writeHead(tokenStatus); res.end('{}'); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'ya29.mod-token', expires_in: 3599, token_type: 'Bearer' })); return;
    }
    if (req.url === '/send/gq-test') {
      const j = JSON.parse(body.toString() || '{}');
      sends.push({ auth: req.headers.authorization, msg: j.message });
      const t = j.message && j.message.token;
      if (t === 'tok-dead') { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } })); return; }
      if (t === 'tok-500') { res.writeHead(500); res.end('{}'); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ name: 'projects/gq-test/messages/1' })); return;
    }
    res.writeHead(404); res.end();
  });
});

const LANGS = ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar'];
const EXPECT = {
  sk: 'Na moderovanie čaká: 3', en: 'To moderate: 3', es: 'Por moderar: 3', 'pt-BR': 'Para moderar: 3',
  fr: 'À modérer : 3', ar: 'بانتظار الإشراف: 3',
};

/* reminders/index.ts in Node: Deno and the Supabase client are stubbed, the ../push/*.ts imports are real. */
function loadReminders(tmp) {
  let src = fs.readFileSync(path.join(FN, 'reminders', 'index.ts'), 'utf8');
  src = src.replace(/import \{ createClient[^}]*\} from 'https:\/\/esm\.sh\/[^']+';/, "import { createClient } from '" + pathToFileURL(path.join(tmp, 'stub.mjs')).href + "';");
  src = src.replace(/from '\.\.\/push\/([^']+)'/g, (_m, f) => "from '" + pathToFileURL(path.join(FN, 'push', f)).href + "'");
  fs.writeFileSync(path.join(tmp, 'stub.mjs'), 'export function createClient() { return globalThis.__gqDb; }\n');
  const file = path.join(tmp, 'index.ts');
  fs.writeFileSync(file, src);
  return file;
}

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-mod-'));
  try {
    const M = await import(pathToFileURL(path.join(FN, 'push', 'moderation.ts')).href);
    const F = await import(pathToFileURL(path.join(FN, 'push', 'fcm.ts')).href);
    const cfgFor = (email) => F.fcmConfig((k) => ({ FCM_SERVICE_ACCOUNT: JSON.stringify(Object.assign({}, SA, { client_email: email || SA.client_email })),
      FCM_TOKEN_URL: BASE + '/token', FCM_SEND_URL: BASE + '/send/{project}' })[k], 'http://127.0.0.1:54321');
    const cfg = cfgFor();
    const now = 1_800_000_000;

    section('moderation.ts text');
    for (const l of LANGS) check('text ' + l, M.moderationBody(l, 3) === EXPECT[l], M.moderationBody(l, 3));
    check('unknown language → English', M.moderationBody('xx', 5) === 'To moderate: 5' && M.moderationBody(undefined, 5) === 'To moderate: 5');
    check('count clamped to a whole number >= 0', M.moderationBody('en', 2.9) === 'To moderate: 2' && M.moderationBody('en', -4) === 'To moderate: 0'
      && M.moderationBody('en', NaN) === 'To moderate: 0' && M.moderationBody('en', '7') === 'To moderate: 7');
    check('no placeholder left in any language', LANGS.every((l) => !/[{}]/.test(M.moderationBody(l, 12))));
    check('Web Push payload: type, title, body, tag only', J(M.moderationPayload('fr', 3)) === J({ type: 'moderation', title: 'Gym-Lift', body: EXPECT.fr, tag: 'gq-moderation' }), M.moderationPayload('fr', 3));
    check('FCM message fields', J(M.moderationFcmMessage('es', 3)) === J({ title: 'Gym-Lift', body: EXPECT.es, data: { type: 'moderation' },
      collapse_key: 'gq-moderation', tag: 'gq-moderation', channel_id: 'moderation', ttl: '3600s', icon: 'ic_stat_gq' }), M.moderationFcmMessage('es', 3));

    section('deliverFcmMessages');
    const gone = [];
    const r = await F.deliverFcmMessages([{ token: 'tok-ok', lang: 'fr' }, { token: 'tok-dead', lang: 'en' }, { token: 'tok-500', lang: 'xx' }, { token: 'tok-ar', lang: 'ar' }],
      (lang) => M.moderationFcmMessage(lang, 3), cfg, async (t) => { gone.push(t); }, now);
    check('result: 2 sent, 1 gone, 1 failed', r.sent === 2 && r.gone === 1 && r.failed === 1, r);
    check('gone token reported for deletion', J(gone) === J(['tok-dead']), gone);
    const sent = (t) => (sends.find((s) => s.msg.token === t) || {}).msg || {};
    check('Bearer access token used', sends[0] && sends[0].auth === 'Bearer ya29.mod-token');
    let m = sent('tok-ok');
    check('moderation channel, collapse key, ttl, high priority', m.android && m.android.priority === 'HIGH' && m.android.collapse_key === 'gq-moderation'
      && m.android.ttl === '3600s' && m.android.notification.channel_id === 'moderation' && m.android.notification.tag === 'gq-moderation', m.android);
    check('title Gym-Lift, French text, small icon', m.android.notification.title === 'Gym-Lift' && m.android.notification.body === EXPECT.fr && m.android.notification.icon === 'ic_stat_gq', m.android.notification);
    check('data is {type: moderation} only', J(m.data) === J({ type: 'moderation' }), m.data);
    check('Arabic text per device', sent('tok-ar').android.notification.body === EXPECT.ar);
    check('unknown language → English', sent('tok-500').android.notification.body === 'To moderate: 3');
    let before = sends.length;
    await F.deliverFcmMessages(Array.from({ length: 14 }, (_, i) => ({ token: 'tok-ok-' + i, lang: 'en' })), (l) => M.moderationFcmMessage(l, 1), cfg, async () => {}, now);
    check('at most 10 tokens', sends.length - before === 10, sends.length - before);
    before = sends.length;
    const empty = await F.deliverFcmMessages([], (l) => M.moderationFcmMessage(l, 1), cfg, async () => {}, now);
    check('no tokens → nothing sent', empty.sent === 0 && sends.length === before);
    const thrown = await F.deliverFcmMessages([{ token: 'tok-ok', lang: 'en' }], () => { throw new Error('boom'); }, cfg, async () => {}, now);
    check('a throwing builder counts as failed, no throw', thrown.failed === 1 && thrown.sent === 0, thrown);
    const gone2 = await F.deliverFcmMessages([{ token: 'tok-dead', lang: 'en' }], (l) => M.moderationFcmMessage(l, 1), cfg, async () => { throw new Error('db down'); }, now);
    check('failing onGone does not throw', gone2.gone === 1, gone2);
    tokenStatus = 500;
    const bad = await F.deliverFcmMessages([{ token: 'tok-ok', lang: 'en' }], (l) => M.moderationFcmMessage(l, 1), cfgFor('other@gq-test.iam.gserviceaccount.com'), async () => {}, now);
    check('token endpoint down → failed, no throw', bad.failed === 1 && bad.sent === 0, bad);
    tokenStatus = 200;

    section('deliverFcm (chat) unchanged');
    const conv = '0b7f3c1e-1111-4222-8333-944445555666';
    before = sends.length;
    const chat = await F.deliverFcm([{ token: 'tok-ok', lang: 'fr' }], 'Ana', conv, cfg, async () => {}, now);
    check('chat sender sends one message', chat.sent === 1 && sends.length - before === 1, chat);
    check('exact chat message', J(sends[sends.length - 1].msg) === J({ token: 'tok-ok', data: { type: 'chat', conv }, android: { priority: 'HIGH', collapse_key: conv, ttl: '86400s',
      notification: { title: 'Gym-Lift', body: 'Nouveau message de Ana', tag: 'gq-chat-' + conv, channel_id: 'messages', icon: 'ic_stat_gq' } } }), sends[sends.length - 1].msg);

    section('reminders function');
    const env = { REMINDER_SECRET: SECRET, SUPABASE_SERVICE_ROLE_KEY: 'service-key', SUPABASE_URL: 'http://127.0.0.1:54321',
      VAPID_PUBLIC_KEY: VAPID_PUBLIC, VAPID_PRIVATE_KEY: VAPID_PRIVATE, VAPID_SUBJECT: 'https://example.test/',
      PUSH_TEST_ENDPOINT_PREFIX: BASE + '/push/',
      FCM_SERVICE_ACCOUNT: JSON.stringify(SA), FCM_TOKEN_URL: BASE + '/token', FCM_SEND_URL: BASE + '/send/{project}' };
    let handler = null;
    globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } };
    const calls = [];   // { fn, args }
    const answers = {}; // fn -> { data, error }
    globalThis.__gqDb = { rpc: async (fn, args) => { calls.push({ fn, args }); return answers[fn] || { data: null, error: null }; } };
    await import(pathToFileURL(loadReminders(tmp)).href);
    check('function registers a handler', typeof handler === 'function');
    const post = (body, secret) => handler(new Request('http://f/reminders', { method: 'POST', headers: { 'x-gq-reminder': secret === undefined ? SECRET : secret, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : (typeof body === 'string' ? body : J(body)) }));
    const reset = () => { calls.length = 0; pushes.length = 0; sends.length = 0; for (const k of Object.keys(answers)) delete answers[k]; for (const k of Object.keys(pushStatus)) delete pushStatus[k]; };
    const dev = (id, lang) => Object.assign(device(id), { endpoint: BASE + '/push/' + id, lang });
    const sub = (d) => ({ endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth, lang: d.lang });
    const plain = (d) => { const p = pushes.find((x) => x.id === d.id); return p ? decrypt(d, p.body) : null; };

    reset();
    let res = await post({ action: 'moderation' }, 'wrong');
    check('wrong secret → 401, no database call', res.status === 401 && calls.length === 0, [res.status, calls]);

    /* every language, one moderator with six devices + an Android phone */
    reset();
    const ds = LANGS.map((l) => dev('d-' + l, l));
    answers.mod_notify_due = { data: [{ user_id: 'u1', posts: 2, reports: 1, n: 3, subs: ds.map(sub), fcm: [{ token: 'tok-ok', lang: 'sk' }, { token: 'tok-dead', lang: 'en' }] }], error: null };
    res = await post({ action: 'moderation' });
    let out = await res.json();
    check('moderation run answers 200 with the totals', res.status === 200 && out.moderators === 1 && out.sent === 7 && out.gone === 1 && out.failed === 0 && out.skipped === 0, out);
    check('only mod_notify_due, push_fcm_gone for the dead phone (no reminders_due)', J(calls.map((c) => c.fn)) === J(['mod_notify_due', 'push_fcm_gone']) && calls[1].args.p_token === 'tok-dead', calls);
    check('every web device decrypts to its own language, count only', ds.every((d) => J(plain(d)) === J({ type: 'moderation', title: 'Gym-Lift', body: EXPECT[d.lang], tag: 'gq-moderation' })), ds.map(plain));
    const h0 = pushes[0].headers;
    check('ttl 3600, urgency normal, topic gqmod, VAPID', h0.ttl === '3600' && h0.urgency === 'normal' && h0.topic === 'gqmod' && /^vapid t=.+, k=/.test(h0.authorization || '') && h0.authorization.endsWith(VAPID_PUBLIC), h0);
    m = sent('tok-ok');
    check('Android phone gets the Slovak moderation message', m.android && m.android.notification.body === EXPECT.sk && m.android.notification.channel_id === 'moderation' && m.data.type === 'moderation', m);
    const wire = J(pushes.map((p) => plain(ds.find((d) => d.id === p.id)))) + J(sends.map((s) => s.msg));
    check('no user id, username or other content in any notification', !/u1|posts|reports|caption|excerpt/i.test(wire.replace(/Por moderar|Para moderar|To moderate|À modérer|Na moderovanie/g, '')), wire.length);

    /* routing: empty / unknown body = reminders */
    for (const [label, body] of [['empty body', undefined], ['unknown action', { action: 'whatever' }], ['invalid JSON', '{nope'], ['JSON null', 'null']]) {
      reset();
      answers.reminders_due = { data: [], error: null };
      res = await post(body);
      check(label + ' → reminders run, no moderation', res.status === 200 && J(calls.map((c) => c.fn)) === J(['reminders_due']), [res.status, calls.map((c) => c.fn)]);
    }

    /* filtering and failures */
    reset();
    const live = dev('live', 'en'), dead = dev('dead', 'fr'), five = dev('five', 'en');
    pushStatus.dead = 410; pushStatus.five = 500;
    answers.mod_notify_due = { data: [
      { user_id: 'u1', posts: 1, reports: 0, n: 1, subs: [sub(live), sub(dead), sub(five), { endpoint: 'https://evil.example/push', p256dh: live.p256dh, auth: live.auth, lang: 'en' }], fcm: [] },
      { user_id: 'u2', posts: 0, reports: 0, n: 0, subs: [sub(live)], fcm: [{ token: 'tok-ok', lang: 'en' }] },
    ], error: null };
    out = await (await post({ action: 'moderation' })).json();
    check('1 sent, 1 gone (410), 1 failed (500); disallowed host + zero-count target skipped', out.moderators === 2 && out.sent === 1 && out.gone === 1 && out.failed === 1 && out.skipped === 3, out);
    check('dead device deleted via push_gone', calls.some((c) => c.fn === 'push_gone' && c.args.p_endpoint === dead.endpoint));
    check('nothing sent for the zero-count target or the unknown host', pushes.length === 3 && sends.length === 0 && !pushes.some((p) => p.id === 'evil'), [pushes.length, sends.length]);

    reset();
    const live2 = dev('live2', 'de');
    answers.mod_notify_due = { data: [{ user_id: 'u1', posts: 4, reports: 0, subs: [sub(live2)], fcm: [{ token: 'tok-ok', lang: 'en' }] }], error: null };
    env.FCM_SERVICE_ACCOUNT = undefined;
    out = await (await post({ action: 'moderation' })).json();
    check('FCM secret missing → phones skipped, Web Push still sent', out.sent === 1 && out.skipped === 1 && sends.length === 0, out);
    check('count falls back to posts + reports, unknown language → English', plain(live2) && plain(live2).body === 'To moderate: 4', plain(live2));
    env.FCM_SERVICE_ACCOUNT = JSON.stringify(SA); env.FCM_TOKEN_URL = BASE + '/token'; env.FCM_SEND_URL = BASE + '/send/{project}';
    reset();
    answers.mod_notify_due = { data: [{ user_id: 'u1', posts: 0, reports: 1, n: 1, subs: [], fcm: [{ token: 'tok-ok', lang: 'es' }] }], error: null };
    out = await (await post({ action: 'moderation' })).json();
    check('FCM secret set → phone gets the message through the function', out.sent === 1 && sent('tok-ok').android && sent('tok-ok').android.notification.body === 'Por moderar: 1', [out, sends.length]);

    reset();
    answers.mod_notify_due = { data: [], error: null };
    out = await (await post({ action: 'moderation' })).json();
    check('nothing due → {moderators: 0, sent: 0}', out.moderators === 0 && out.sent === 0 && pushes.length === 0 && sends.length === 0, out);

    reset();
    answers.mod_notify_due = { data: null, error: { message: 'secret caption leaked here' } };
    res = await post({ action: 'moderation' });
    const errBody = await res.text();
    check('database error → 500 db_error, message not echoed', res.status === 500 && errBody === J({ error: 'db_error' }), errBody);

    reset();
    answers.mod_notify_due = { data: Array.from({ length: 60 }, (_, i) => ({ user_id: 'u' + i, posts: 1, reports: 0, n: 1, subs: [], fcm: [] })), error: null };
    out = await (await post({ action: 'moderation' })).json();
    check('at most 50 moderators per run', out.moderators === 50, out);

    /* the file still wires the function the way these checks assume */
    const src = fs.readFileSync(path.join(FN, 'reminders', 'index.ts'), 'utf8');
    check('reminders/index.ts imports the shared push modules', /\.\.\/push\/webpush\.ts/.test(src) && /\.\.\/push\/fcm\.ts/.test(src) && /\.\.\/push\/moderation\.ts/.test(src));
  } catch (e) {
    check('no exception', false, String(e && e.stack || e));
  } finally {
    server.close();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_e) { /* temp dir */ }
    console.log(`\n==== checks: ${pass} passed, ${fail} failed ====`);
    process.exit(fail ? 1 : 0);
  }
})();
