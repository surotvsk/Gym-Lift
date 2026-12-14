'use strict';
/* Community: upozornenia pre moderátora v appke (migrácia 0023, schopnosť 15) – odznak, bodka, prepínač, 60 s obnova, ťuknutie na upozornenie.
   Iba syntetický hosť a falošný Supabase klient (žiadne účty, žiadna sieť, žiadne screenshoty).

     GQ_TEST_PORT=8176 GQ_SCREENSHOTS=0 node tests/app/mod-notify.js

   Falošný server drží stav (verzia, rola, voľba upozornení, čakajúce príspevky a nahlásenia) aj v localStorage, takže
   "znovu načítať stránku" ukáže hodnotu zo servera. Každé volanie RPC sa zapisuje do window.__calls.
   Kontroluje: nemoderátor nevolá mod_queue_counts a nemá časovač; moderátor vo verzii 15 vidí odznak (žiadosti + moderovanie)
   na #tab-community-badge, v menu Ty aj v menu ⋯ (bodka #cmore-dot); odznak klesne po schválení / zamietnutí nahlásenia;
   prepínač vypne odznak AJ bodku vo všetkých menu (položka Moderovanie, zoznamy a počty zostávajú), volá mod_notify_set(false),
   po znovunačítaní platí hodnota zo servera, predvolene (notify:true) je odznak vidieť; chyba prepínača vráti prepínač a ukáže správu;
   server vo verzii 14 = žiadna karta, žiadne RPC; chýbajúca funkcia = tichý návrat na 14; tip na zapnutie upozornení v zariadení;
   časovač presne 60 s (preskočí sa, keď je appka skrytá / offline); ťuknutie OPEN_MODERATE / MOD_REFRESH / ?moderate=1; všetkých 6 jazykov. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const J = JSON.stringify;
const REPO = path.resolve(__dirname, '../..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8176;
const DEBUG = Number(process.env.GQ_DEBUG_PORT) || 9876;
const BASE = 'http://localhost:' + PORT + '/';
fs.mkdirSync(process.env.GQ_WORK || os.tmpdir(), { recursive: true });
const WORK = fs.mkdtempSync(path.join(process.env.GQ_WORK || os.tmpdir(), 'gq-mod-notify-'));
const cfg = path.join(WORK, 'community.empty.js');
fs.writeFileSync(cfg, "window.GYMQUEST_COMMUNITY = { supabaseUrl: '', supabaseAnonKey: '' };\n");
process.env.GQ_COMMUNITY_CONFIG = cfg;
process.env.GQ_SCREENSHOTS = '0';
const { startServer, Browser, waitFor } = require('../sync/lib');
let passed = 0, failed = 0;
function check(label, ok, detail) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (!ok && detail !== undefined ? ': ' + J(detail) : ''));
  if (ok) passed++; else failed++;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const FIXTURE = (init, keep) => `(() => {
  const me = '00000000-0000-4000-8000-000000000143';
  const KEY = '__modServer';
  const now = new Date().toISOString();
  const defaults = { version: 15, role: 'moderator', suspended: false, notify: true, requests: 0, countsError: null, setError: null,
    pending: [{ id: 'pp1', caption: 'First post' }, { id: 'pp2', caption: 'Second post' }],
    reports: [{ id: 'rr1', reason: 'spam', reported_user_id: 'u9' }] };
  let stored = null;
  try { stored = ${keep ? 'JSON.parse(localStorage.getItem(KEY))' : 'null'}; } catch (e) {}
  window.__srv = stored || Object.assign(defaults, ${J(init || {})});
  const save = () => localStorage.setItem(KEY, JSON.stringify(window.__srv));
  save();
  window.__calls = []; window.__timers = []; window.__remOpened = 0;
  const realSetInterval = window.setInterval.bind(window);
  window.setInterval = (f, ms, ...a) => { window.__timers.push({ f, ms }); return realSetInterval(f, ms, ...a); };
  const srv = () => window.__srv;
  const profile = () => ({ id: me, username: 'Mod_Tester', bio: null, avatar_path: null, role: srv().role, suspended: srv().suspended });
  const query = (table) => {
    const f = {};
    let op = 'select', patch = null;
    const run = async () => {
      if (table === 'friend_requests') return { data: null, count: srv().requests };
      if (op === 'update' && table === 'posts') {
        const i = srv().pending.findIndex((p) => p.id === f.id && p.caption === f.caption);
        if (i < 0) return { data: [], error: null };
        srv().pending.splice(i, 1); save();
        return { data: [{ id: f.id }], error: null };
      }
      if (table === 'posts') return { data: srv().pending.map((p) => ({ id: p.id, user_id: 'u1', caption: p.caption, image_path: null, thumb_path: null, created_at: now, profiles: { username: 'Vera' } })) };
      if (table === 'reports') return { data: srv().reports.map((r) => ({ id: r.id, post_id: null, reported_user_id: r.reported_user_id, reason: r.reason, created_at: now })) };
      return { data: [], count: 0 };
    };
    const q = { select: () => q, eq: (c, v) => { f[c] = v; return q; }, neq: () => q, in: () => q, order: () => q, limit: () => q,
      update: (p) => { op = 'update'; patch = p; return q; }, insert: () => q,
      maybeSingle: async () => ({ data: table === 'profiles' ? profile() : null }),
      then: (a, b) => run().then(a, b) };
    return q;
  };
  const channel = { on: () => channel, subscribe: () => channel };
  const rpc = async (fn, args) => {
    window.__calls.push({ fn, args: JSON.parse(JSON.stringify(args || {})) });
    if (fn === 'community_social_version') return { data: srv().version };
    if (fn === 'has_age_consent') return { data: true };
    if (fn === 'chat_unread_total') return { data: 0 };
    if (fn === 'mod_queue_counts') {
      if (srv().countsError) return { data: null, error: srv().countsError };
      return { data: { posts: srv().pending.length, reports: srv().reports.length, notify: srv().notify !== false } };
    }
    if (fn === 'mod_notify_set') {
      if (srv().setError) return { data: null, error: srv().setError };
      srv().notify = args.p_on; save();
      return { data: args.p_on };
    }
    if (fn === 'resolve_report') { srv().reports = srv().reports.filter((r) => r.id !== args.p_report); save(); return { data: null, error: null }; }
    return { data: null };
  };
  const sb = { auth: { getSession: async () => ({ data: { session: { user: { id: me } } } }) },
    from: query, channel: () => channel, removeChannel: () => {}, rpc,
    functions: { invoke: async () => ({}) },
    storage: { from: () => ({ createSignedUrls: async (paths) => ({ data: paths.map((p) => ({ path: p, signedUrl: '/body-anatomy.webp' })) }) }) } };
  window.__sb = sb;
  communityConfigured = () => true;
  communityClient = () => sb; communitySb = () => sb;
  openRemindersSheet = () => { window.__remOpened++; };
  state.settings.communityOptIn = true;
  setLang('en');
  return true;
})()`;

(async () => {
  const server = await startServer(PORT, { new: REPO });
  const browser = new Browser('mod-notify', DEBUG, path.join(WORK, 'profiles'));
  let p;
  try {
    p = await browser.launch();
    await p.navigate(BASE);
    await p.c.send('Emulation.setDeviceMetricsOverride', { width: 393, height: 852, deviceScaleFactor: 2, mobile: true });
    await p.c.send('Page.bringToFront');
    await p.c.send('Emulation.setFocusEmulationEnabled', { enabled: true });

    const ev = (expr) => p.eval(expr);
    const click = (selector) => ev(`(() => { const el = document.querySelector(${J(selector)}); if (!el) throw Error('Missing ' + ${J(selector)}); el.click(); return true; })()`);
    const wf = (expr, label, ms) => waitFor(() => ev(expr), ms || 10000, label);
    const calls = (fn) => ev(`window.__calls.filter((c) => c.fn === ${J(fn)})`);
    const nCalls = async (fn) => (await calls(fn)).length;
    /* Čistý štart: nový server (init), alebo "znovunačítanie" so serverom z localStorage (keep). Potom štart Community na pozadí. */
    const fresh = async (init, keep) => {
      await ev(`(${keep ? 'true' : "localStorage.removeItem('__modServer')"}, true)`);
      await p.reload();
      await ev(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); return true; })()`);
      await ev(FIXTURE(init, keep));
      await ev(`communityBackgroundStart().then(() => true)`);
    };
    const badge = () => ev(`(() => { const b = document.getElementById('tab-community-badge'); return { hidden: b.hidden, text: b.hidden ? '' : b.textContent }; })()`);
    const tyItem = () => ev(`(() => { renderTyMenu(); const it = document.querySelector('#ty-menu [data-ty-action="moderate"]'); const bd = it && it.querySelector('.cbadge-inline'); return { item: !!it, badge: bd ? bd.textContent : null }; })()`);
    const moreItem = () => ev(`(() => { renderCommunityHead(); const it = document.querySelector('#community-menu [data-cgo="moderate"]'); const bd = it && it.querySelector('.cbadge-inline'); const dot = document.getElementById('cmore-dot');
      return { item: !!it, badge: bd ? bd.textContent : null, dotHidden: dot ? dot.hidden : null }; })()`);
    const openModerateFromMenu = async () => {
      await ev(`(communityMode = 'community', communityView = 'feed', communityBack = [], switchTab('komunita'), true)`);
      await wf(`communityFeedReady() && !!document.querySelector('#community-menu [data-cgo="moderate"]')`, 'more menu with Moderation');
      await click('#community-menu [data-cgo="moderate"]');
      await wf(`communityView === 'moderate' && !!document.querySelector('#community-body .card-title')`, 'moderate view');
    };
    const waitMod = (n) => wf(`communityBadges.mod === ${n}`, 'communityBadges.mod = ' + n);
    const ONLY = process.env.GQ_MOD_ONLY ? new RegExp(process.env.GQ_MOD_ONLY) : null;   // voliteľný filter scenárov, napr. GQ_MOD_ONLY="^M3"
    const scenario = async (name, fn) => {
      if (ONLY && !ONLY.test(name)) return;
      try { await fn(); } catch (error) { check(name + ': scenario completes', false, String(error.stack || error)); }
    };

    /* ---------- M1: nemoderátor – žiadne RPC pre moderovanie, žiadny časovač, žiadny odznak ---------- */
    await scenario('M1', async () => {
      await fresh({ role: 'user', requests: 0 });
      await sleep(400);
      check('M1: non-moderator never calls mod_queue_counts', (await nCalls('mod_queue_counts')) === 0, await calls('mod_queue_counts'));
      await ev(`communityRefreshBadges().then(() => true)`);
      check('M1: still no call after an explicit badge refresh', (await nCalls('mod_queue_counts')) === 0);
      check('M1: no 60 s timer is started', await ev(`communityModTimer === null && !window.__timers.some((x) => x.ms === 60000)`));
      check('M1: no badge, no Moderation item in Ty or the more-menu', JSON.stringify([await badge(), await tyItem(), await moreItem()])
        === J([{ hidden: true, text: '' }, { item: false, badge: null }, { item: false, badge: null, dotHidden: true }]), [await badge(), await tyItem(), await moreItem()]);
      await ev(`(communityView = 'feed', switchTab('komunita'), true)`);
      await wf(`communityFeedReady()`, 'feed ready');
      /* ťuknutie na moderátorské upozornenie nemoderátorovi nič neotvorí (ticho) */
      await ev(`(switchTab('dnes'), pushOpenModerate(), true)`);
      await sleep(200);
      check('M1: pushOpenModerate is silent for a non-moderator', await ev(`activeTab === 'dnes' && communityView !== 'moderate'`));
      await ev(`(navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'OPEN_MODERATE' } })), true)`);
      await sleep(200);
      check('M1: OPEN_MODERATE message is ignored for a non-moderator', await ev(`activeTab === 'dnes' && communityView !== 'moderate'`));
      check('M1: a suspended moderator counts as a non-moderator', await (async () => {
        await fresh({ suspended: true });
        await sleep(400);
        return (await nCalls('mod_queue_counts')) === 0 && await ev(`communityModTimer === null`);
      })());
    });

    /* ---------- M2: moderátor vo verzii 15 – odznak, Ty menu, menu ⋯, bodka, časovač, počty po akciách ---------- */
    await scenario('M2', async () => {
      await fresh({ requests: 2 });
      await waitMod(3);
      check('M2: badge on #tab-community-badge = friend requests (2) + moderation (3)', JSON.stringify(await badge()) === J({ hidden: false, text: '5' }), await badge());
      check('M2: mod_queue_counts called (no args) by the moderator', (await nCalls('mod_queue_counts')) >= 1 && (await calls('mod_queue_counts'))[0].args && Object.keys((await calls('mod_queue_counts'))[0].args).length === 0);
      const ty = await tyItem();
      check('M2: Ty menu has the Moderation item with the count 3 (not 5)', ty.item && ty.badge === '3', ty);
      const mo = await moreItem();
      check('M2: more-menu Moderation item carries 3 and the dot is visible', mo.item && mo.badge === '3' && mo.dotHidden === false, mo);
      check('M2: the badge has an accessible label from mod.badgeLabel', await ev(`(() => { const b = document.querySelector('#ty-menu [data-ty-action="moderate"] .cbadge-inline'); return !!b && b.getAttribute('aria-label') === t('mod.badgeLabel', { n: 3 }) && !/mod\\./.test(b.getAttribute('aria-label')); })()`));
      check('M2: the 60 s poll timer is running for a moderator', await ev(`communityModTimer !== null && window.__timers.filter((x) => x.ms === 60000).length === 1`));
      /* moderátor bez žiadostí: bodka a odznak ide len z moderovania */
      await fresh({ requests: 0 });
      await waitMod(3);
      check('M2: with no friend requests the badge and the dot come from moderation alone', JSON.stringify(await badge()) === J({ hidden: false, text: '3' }) && (await moreItem()).dotHidden === false, [await badge(), await moreItem()]);
      /* 60 s obnova: presne 60000 ms; ďalšie volanie, keď je appka viditeľná a online; nič, keď je skrytá alebo offline */
      const before = await nCalls('mod_queue_counts');
      await ev(`(window.__srv.pending.push({ id: 'pp3', caption: 'Third' }), true)`);
      await ev(`(window.__timers.find((x) => x.ms === 60000).f(), true)`);
      await waitMod(4);
      check('M2: the 60 s tick refreshes the count (3 -> 4)', (await nCalls('mod_queue_counts')) === before + 1 && (await badge()).text === '4', await badge());
      await ev(`(Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }), window.__timers.find((x) => x.ms === 60000).f(), true)`);
      await sleep(250);
      check('M2: the tick does nothing while the page is hidden', (await nCalls('mod_queue_counts')) === before + 1);
      await ev(`(delete document.hidden, Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }), window.__timers.find((x) => x.ms === 60000).f(), true)`);
      await sleep(250);
      check('M2: the tick does nothing while offline', (await nCalls('mod_queue_counts')) === before + 1);
      await ev(`(delete navigator.onLine, true)`);
      /* odhlásenie / reset zastaví časovač a odznak */
      await ev(`(communityResetSocial2(), true)`);
      check('M2: resetting Community clears the timer and the badge', await ev(`communityModTimer === null && communityBadges.mod === 0 && document.getElementById('tab-community-badge').hidden`));
    });

    /* ---------- M3: počty klesajú po akciách v Moderovaní ---------- */
    await scenario('M3', async () => {
      await fresh({});
      await waitMod(3);
      await openModerateFromMenu();
      check('M3: the moderate view lists 2 pending posts and 1 open report', await ev(`document.querySelectorAll('[data-community-action="approve"]').length === 2 && document.querySelectorAll('[data-community-action="report-dismiss"]').length === 1`));
      check('M3: the counts note reads Posts 2 · Reports 1', await ev(`document.getElementById('community-mod-waiting').textContent === t('mod.waiting', { posts: 2, reports: 1 })`), await ev(`(document.getElementById('community-mod-waiting') || {}).textContent`));
      await click('[data-community-action="approve"][data-post="pp1"]');
      await waitMod(2);
      check('M3: approving a post lowers the badge 3 -> 2 and the list shrinks', JSON.stringify(await badge()) === J({ hidden: false, text: '2' }) && await ev(`document.querySelectorAll('[data-community-action="approve"]').length === 1`), await badge());
      await click('[data-community-action="report-dismiss"][data-report="rr1"]');
      await waitMod(1);
      check('M3: dismissing the report lowers it to 1 (resolve_report was called)', (await nCalls('resolve_report')) === 1 && (await badge()).text === '1');
      await click('[data-community-action="approve"][data-post="pp2"]');
      await waitMod(0);
      check('M3: an empty queue hides the badge, the dot and the menu badges', JSON.stringify([await badge(), await tyItem(), await moreItem()])
        === J([{ hidden: true, text: '' }, { item: true, badge: null }, { item: true, badge: null, dotHidden: true }]), [await badge(), await tyItem(), await moreItem()]);
    });

    /* ---------- M4: prepínač – vypnuté upozornenia = bez odznaku a bodky, Moderovanie ostáva dostupné ---------- */
    await scenario('M4', async () => {
      await fresh({ requests: 0 });
      await waitMod(3);
      await openModerateFromMenu();
      const card = await ev(`(() => { const c = document.getElementById('community-mod-notify'); const s = document.getElementById('community-mod-notify-switch'); const st = document.getElementById('community-mod-notify-status');
        return { card: !!c, checked: s && s.checked, disabled: s && s.disabled, status: st && st.textContent, onText: t('mod.notifyOn'), label: c && c.textContent.includes(t('mod.notifyLabel')) }; })()`);
      check('M4: default (server row absent / notify:true) shows the switch ON with the "on" status and the badge', card.card && card.checked === true && !card.disabled && card.status === card.onText && card.label, card);
      check('M4: the card sits above the pending list', await ev(`!!(document.getElementById('community-mod-notify').compareDocumentPosition(document.querySelector('[data-community-action="approve"]')) & Node.DOCUMENT_POSITION_FOLLOWING)`));
      await click('#community-mod-notify-switch');
      await wf(`window.__calls.some((c) => c.fn === 'mod_notify_set')`, 'mod_notify_set called');
      const set = await calls('mod_notify_set');
      check('M4: toggling off calls mod_notify_set once with p_on:false', set.length === 1 && set[0].args.p_on === false && Object.keys(set[0].args).join() === 'p_on', set);
      await waitMod(0);
      check('M4: badge hidden on #tab-community-badge', JSON.stringify(await badge()) === J({ hidden: true, text: '' }), await badge());
      check('M4: Ty menu keeps the Moderation item but without a badge', JSON.stringify(await tyItem()) === J({ item: true, badge: null }), await tyItem());
      check('M4: more-menu keeps the Moderation item, no badge and the dot is hidden', JSON.stringify(await moreItem()) === J({ item: true, badge: null, dotHidden: true }), await moreItem());
      check('M4: the profile menu / profile button do not show a moderation badge either', await ev(`!document.querySelector('.cbadge-inline[aria-label]')`));
      check('M4: the switch stays off, the status says off, counts of the lists stay visible', await ev(`(() => { const s = document.getElementById('community-mod-notify-switch');
        return s.checked === false && !s.disabled && document.getElementById('community-mod-notify-status').textContent === t('mod.notifyOff')
          && document.getElementById('community-mod-waiting').textContent === t('mod.waiting', { posts: 2, reports: 1 })
          && document.querySelectorAll('[data-community-action="approve"]').length === 2 && document.querySelectorAll('[data-community-action="report-dismiss"]').length === 1; })()`));
      check('M4: communityModState keeps the true counts (only the badge is silenced)', await ev(`communityModState.posts === 2 && communityModState.reports === 1 && communityModState.notify === false`));
      /* aj po prekreslení a po 60 s tiku ostáva odznak skrytý a počty v Moderovaní správne */
      await ev(`(window.__timers.find((x) => x.ms === 60000).f(), true)`);
      await sleep(300);
      await ev(`renderCommunity().then(() => true)`);
      await sleep(300);
      check('M4: a 60 s tick and a re-render keep it hidden, switch off', JSON.stringify(await badge()) === J({ hidden: true, text: '' }) && await ev(`document.getElementById('community-mod-notify-switch').checked === false`), await badge());
      /* po znovunačítaní platí hodnota zo servera */
      await fresh({}, true);
      await sleep(500);
      check('M4: after a reload the server value (off) is kept: no badge, no dot', JSON.stringify([await badge(), await moreItem()]) === J([{ hidden: true, text: '' }, { item: true, badge: null, dotHidden: true }]), [await badge(), await moreItem()]);
      check('M4: after a reload mod_queue_counts reported notify:false and the count 0', await ev(`communityModState.notify === false && communityBadges.mod === 0 && communityModState.posts === 2`));
      await openModerateFromMenu();
      check('M4: after a reload the switch is still off', await ev(`document.getElementById('community-mod-notify-switch').checked === false`));
      /* späť zapnuté */
      await click('#community-mod-notify-switch');
      await waitMod(3);
      const set2 = await calls('mod_notify_set');
      check('M4: switching on again calls mod_notify_set(true) and the badge returns', set2.length === 1 && set2[0].args.p_on === true && (await badge()).text === '3' && (await moreItem()).dotHidden === false && (await tyItem()).badge === '3', [set2, await badge()]);
      check('M4: the Ty and more-menu badges come back with 3', (await tyItem()).badge === '3' && (await moreItem()).badge === '3');
    });

    /* ---------- M5: chyba pri ukladaní prepínača ---------- */
    await scenario('M5', async () => {
      await fresh({ setError: { message: 'boom', code: '500' } });
      await waitMod(3);
      await openModerateFromMenu();
      await click('#community-mod-notify-switch');
      await wf(`window.__calls.some((c) => c.fn === 'mod_notify_set')`, 'mod_notify_set attempted');
      await sleep(300);
      const s = await ev(`(() => { const sw = document.getElementById('community-mod-notify-switch'); const st = document.getElementById('community-status');
        return { checked: sw.checked, disabled: sw.disabled, msg: st && !st.hidden ? st.textContent.trim() : '', want: t('community.errUnavailable'),
          status: document.getElementById('community-mod-notify-status').textContent, on: t('mod.notifyOn'), mod: communityBadges.mod, notify: communityModState.notify }; })()`);
      check('M5: a failed save reverts the switch to ON and shows the unavailable message', s.checked === true && !s.disabled && s.msg === s.want && s.status === s.on, s);
      check('M5: a failed save does not change the badge or the stored preference', s.mod === 3 && s.notify === true && (await badge()).text === '3', s);
      check('M5: nothing was persisted on the server', await ev(`window.__srv.notify === true`));
      check('M5: the page has no stuck busy state (a second attempt calls the RPC again)', await (async () => {
        await click('#community-mod-notify-switch');
        await wf(`window.__calls.filter((c) => c.fn === 'mod_notify_set').length === 2`, 'second attempt');
        return true;
      })());
    });

    /* ---------- M6: server vo verzii 14 – žiadna karta, žiadne RPC ---------- */
    await scenario('M6', async () => {
      await fresh({ version: 14 });
      await sleep(600);
      check('M6: version 14 server: no mod_queue_counts call, no timer, no badge', (await nCalls('mod_queue_counts')) === 0 && await ev(`communityModTimer === null && !window.__timers.some((x) => x.ms === 60000)`)
        && JSON.stringify(await badge()) === J({ hidden: true, text: '' }));
      check('M6: the Moderation item is still there without a badge', JSON.stringify(await moreItem()) === J({ item: true, badge: null, dotHidden: true }), await moreItem());
      await openModerateFromMenu();
      check('M6: the moderate view has no notification card, lists unchanged', await ev(`!document.getElementById('community-mod-notify') && !document.getElementById('community-mod-notify-switch') && document.querySelectorAll('[data-community-action="approve"]').length === 2`));
      check('M6: still no moderation RPC after rendering the view', (await nCalls('mod_queue_counts')) === 0 && (await nCalls('mod_notify_set')) === 0);
      check('M6: communityModNotifyCardHtml is empty below 15', await ev(`communityModNotifyCardHtml() === ''`));
    });

    /* ---------- M7: chýbajúca funkcia po 15 (napr. vrátená migrácia) – tichý návrat na 14 ---------- */
    await scenario('M7', async () => {
      await fresh({ countsError: { code: 'PGRST202', message: 'Could not find the function public.mod_queue_counts' } });
      await sleep(500);
      check('M7: missing mod_queue_counts downgrades the capability to 14', await ev(`communityVersion === 14 && communityBadges.mod === 0 && communityModTimer === null`));
      const n = await nCalls('mod_queue_counts');
      await ev(`communityRefreshBadges().then(() => true)`);
      check('M7: no further mod_queue_counts calls after the downgrade, no error shown', (await nCalls('mod_queue_counts')) === n && await ev(`document.getElementById('tab-community-badge').hidden && !communityMessage`));
      /* iný druh chyby (sieť) verziu nemení */
      await fresh({ countsError: { message: 'TypeError: Failed to fetch' } });
      await sleep(500);
      check('M7: a plain network error keeps capability 15 and hides the badge', await ev(`communityVersion === 15 && communityBadges.mod === 0`));
      /* mod_notify_set chýba: karta zmizne, verzia 14 */
      await fresh({ setError: { code: '42883', message: 'function mod_notify_set does not exist' } });
      await waitMod(3);
      await openModerateFromMenu();
      await click('#community-mod-notify-switch');
      await wf(`communityVersion === 14`, 'downgrade after missing mod_notify_set');
      await sleep(200);
      check('M7: missing mod_notify_set removes the card and tells the moderator it is unavailable', await ev(`!document.getElementById('community-mod-notify') && !!document.getElementById('community-status') && document.getElementById('community-status').textContent.trim() === t('community.errUnavailable')`));
    });

    /* ---------- M8: tip na zapnutie upozornení v zariadení ---------- */
    await scenario('M8', async () => {
      await fresh({});
      await waitMod(3);
      await ev(`(pushState = () => 'off', true)`);
      await openModerateFromMenu();
      const hint = await ev(`(() => { const h = document.getElementById('community-mod-device-off'); const b = h && h.querySelector('[data-community-action="open-reminders"]');
        return { hint: !!h, text: h && h.textContent.includes(t('mod.deviceOff')), btn: b ? b.textContent : null, want: t('mod.deviceOffBtn') }; })()`);
      check('M8: with device notifications off the card shows the hint and a "Turn on" button', hint.hint && hint.text && hint.btn === hint.want, hint);
      await click('[data-community-action="open-reminders"]');
      check('M8: the button opens the Reminders sheet (openRemindersSheet)', (await ev(`window.__remOpened`)) === 1);
      await ev(`(pushState = () => 'on', communityModNotifyCardRefresh(), true)`);
      check('M8: with device notifications on the hint is gone and the switch stays', await ev(`!document.getElementById('community-mod-device-off') && !!document.getElementById('community-mod-notify-switch')`));
    });

    /* ---------- M9: ťuknutie na upozornenie – OPEN_MODERATE, MOD_REFRESH, ?moderate=1, studený štart ---------- */
    await scenario('M9', async () => {
      await fresh({});
      await waitMod(3);
      await ev(`(switchTab('dnes'), true)`);
      await ev(`(navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'OPEN_MODERATE' } })), true)`);
      await wf(`activeTab === 'komunita' && communityView === 'moderate'`, 'OPEN_MODERATE opens Moderation');
      check('M9: OPEN_MODERATE opens Moderation in Community mode with an empty back stack', await ev(`communityMode === 'community' && communityBack.length === 0 && communityReturnTab === null`));
      await wf(`!!document.getElementById('community-mod-notify')`, 'moderate view rendered');
      /* z režimu Správy */
      await ev(`(openMessagesTab(), true)`);
      await wf(`communityMode === 'messages'`, 'messages mode');
      await ev(`(navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'OPEN_MODERATE' } })), true)`);
      await wf(`communityMode === 'community' && communityView === 'moderate' && activeTab === 'komunita'`, 'OPEN_MODERATE from Messages');
      check('M9: OPEN_MODERATE from Messages mode leaves the Messages look (no msg-mode class, Community tab highlighted)',
        await ev(`!document.getElementById('screen-komunita').classList.contains('msg-mode') && document.querySelector('.tab.active').dataset.tab === 'komunita'`),
        await ev(`({ cls: document.getElementById('screen-komunita').className, active: document.querySelector('.tab.active').dataset.tab, mode: communityMode })`));
      /* MOD_REFRESH obnoví počítadlo */
      await ev(`(window.__srv.pending.push({ id: 'pp3', caption: 'Third' }), true)`);
      const before = await nCalls('mod_queue_counts');
      await ev(`(navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'MOD_REFRESH' } })), true)`);
      await waitMod(4);
      check('M9: MOD_REFRESH refreshes the counter without opening anything', (await nCalls('mod_queue_counts')) === before + 1 && await ev(`communityBadges.mod === 4`));
      /* ?moderate=1: adresa sa vyčistí, ostatné parametre ostanú, druhé volanie už nič */
      await ev(`(history.replaceState(null, '', location.pathname + '?moderate=1&keep=2#x'), true)`);
      const r = await ev(`({ first: pushModerateFromUrl(), url: location.search + location.hash, second: pushModerateFromUrl() })`);
      check('M9: ?moderate=1 is detected once and removed from the URL (other params and hash kept)', r.first === true && r.url === '?keep=2#x' && r.second === false, r);
      await ev(`(history.replaceState(null, '', location.pathname), switchTab('dnes'), communityView = 'feed', true)`);
      check('M9: pushOpenModerate after the URL path opens Moderation', await (async () => {
        await ev(`(pushModerateFromUrl() || pushOpenModerate(), pushOpenModerate(), true)`);
        await wf(`activeTab === 'komunita' && communityView === 'moderate'`, 'pushOpenModerate');
        return true;
      })());
      /* studený štart: profil ešte nie je známy → ťuknutie sa podrží a vybaví po načítaní profilu */
      await ev(`(switchTab('dnes'), communityView = 'feed', communityProfile = null, pushOpenModerate(), true)`);
      check('M9: cold start: with no profile yet the tap is held (pending) and nothing opens', await ev(`pushModeratePending > 0 && activeTab === 'dnes' && communityView === 'feed'`));
      await ev(`communityEnsureProfile(communitySb(), { id: '00000000-0000-4000-8000-000000000143' }).then(() => true)`);
      await ev(`(communityBackgroundStart(), true)`);
      await wf(`activeTab === 'komunita' && communityView === 'moderate'`, 'held tap fulfilled once the profile is known');
      check('M9: the held tap is consumed (not repeated)', await ev(`pushModeratePending === 0`));
    });

    /* ---------- M10: všetky jazyky – karta bez surových kľúčov, RTL pre ar ---------- */
    await scenario('M10', async () => {
      await fresh({});
      await waitMod(3);
      await ev(`(pushState = () => 'off', true)`);
      await openModerateFromMenu();
      const en = await ev(`[t('mod.notifyLabel'), t('mod.notifyNote'), t('mod.notifyOff'), t('mod.waiting', { posts: 2, reports: 1 }), t('mod.deviceOff'), t('mod.badgeLabel', { n: 3 }), t('mod.channel')]`);
      for (const lang of ['en', 'sk', 'es', 'pt-BR', 'fr', 'ar']) {
        await ev(`(setLang(${J(lang)}), true)`);
        await ev(`renderCommunity().then(() => true)`);
        await wf(`!!document.getElementById('community-mod-notify')`, lang + ' card');
        const r = await ev(`(() => { const c = document.getElementById('community-mod-notify'); const txt = c.textContent;
          const keys = ['mod.notifyLabel', 'mod.notifyNote', 'mod.waiting', 'mod.deviceOff', 'mod.deviceOffBtn', 'mod.badgeLabel', 'mod.channel', 'mod.notifyOn', 'mod.notifyOff'];
          const vals = keys.map((k) => t(k, { n: 3, posts: 2, reports: 1 }));
          const sw = document.getElementById('community-mod-notify-switch'); const r = sw.getBoundingClientRect(); const cr = c.getBoundingClientRect();
          return { raw: /\\bmod\\.[a-zA-Z]+/.test(txt), missing: keys.filter((k, i) => !vals[i] || vals[i] === k), label: txt.includes(t('mod.notifyLabel')), dir: getComputedStyle(c).direction,
            inside: r.left >= cr.left - 1 && r.right <= cr.right + 1, overflow: document.documentElement.scrollWidth > innerWidth }; })()`);
        check(lang + ': card has all mod.* strings, no raw keys, no horizontal overflow', !r.raw && r.missing.length === 0 && r.label && r.inside && !r.overflow, r);
        if (lang === 'ar') check('ar: the card is right-to-left', r.dir === 'rtl', r);
        if (lang !== 'en') check(lang + ': mod.notifyLabel is translated (differs from English)', await ev(`t('mod.notifyLabel') !== ${J(en[0])}`));
      }
      await ev(`(setLang('en'), true)`);
    });

    check('no runtime exceptions in the page', p.errors.length === 0, p.errors.slice(0, 5));
  } catch (error) { check('scenario completes', false, String(error.stack || error)); }
  finally {
    browser.killHard(true); await server.close();
    console.log('\n' + passed + ' passed, ' + failed + ' failed');
    process.exitCode = failed ? 1 : 0;
  }
})().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
