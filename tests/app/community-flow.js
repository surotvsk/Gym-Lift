'use strict';
/* Community / Správy: toky medzi kartami, oneskorené odpovede servera, zaseknuté odosielanie a "Otvoriť chat" po zdieľaní.
   Iba syntetický hosť a falošný klient (žiadne účty, žiadna sieť, žiadne screenshoty). Port GQ_TEST_PORT (8412), ladenie GQ_DEBUG_PORT (9412).
   Falošný klient modeluje skutočný: vkladania a open_chat NEDOSTANÚ žiadny abort signál; ak ho appka na nich zavolá, zapíše sa do
   window.__abortCalls a test zlyhá. Časový limit odosielania sa skracuje priamo: communitySendTimeoutMs = ... (script-scoped `let` v appke). */
const fs = require('fs');
const os = require('os');
const path = require('path');
const J = JSON.stringify;
const REPO = path.resolve(__dirname, '../..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8412;
const DEBUG = Number(process.env.GQ_DEBUG_PORT) || 9412;
const BASE = 'http://localhost:' + PORT + '/';
fs.mkdirSync(process.env.GQ_WORK || os.tmpdir(), { recursive: true });
const WORK = fs.mkdtempSync(path.join(process.env.GQ_WORK || os.tmpdir(), 'gq-community-flow-'));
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
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const TIMEOUT_MS = 700;    // skrátený limit odosielania v appke
const LATE_MS = 2500;      // oneskorená odpoveď servera (po limite)
const AFTER_TIMEOUT = 1200;   // meranie po vypršaní limitu, pred oneskorenou odpoveďou
const AFTER_LATE = 3300;      // meranie po oneskorenej odpovedi

const FIXTURE = `(() => {
  const me = '00000000-0000-4000-8000-000000000116';
  const now = new Date().toISOString();
  const wait = ms => new Promise(r => setTimeout(r, ms));
  communitySendTimeoutMs = ${TIMEOUT_MS};
  window.__rpcLog = []; window.__inv = []; window.__abortCalls = []; window.__inserts = []; window.__commentFetch = [];
  window.__msgs = []; window.__comments = {}; window.__nextId = 500;
  window.__beh = { messages: [], post_comments: [], open_chat: [] };
  window.__feedDelay = 0; window.__postDelay = 0; window.__postError = null;
  const next = key => window.__beh[key].shift() || {};
  const feedRows = ['p1', 'p2'].map((id, i) => ({ post_id: id, author_id: 'u' + (i + 1), author_name: i ? 'Ondrej' : 'Vera', author_avatar: null,
    activity_at: now, caption: 'Post ' + id, photos: [], likes: 1, comments: 0, visibility: 'public' }));
  const chats = [
    { conversation_id: 'c1', other_id: 'u1', other_name: 'Vera', other_avatar: null, last_body: 'Workout plan: LEGS', last_from_me: true, last_message_at: now, unread: 0, closed: false, can_send: true },
    { conversation_id: 'c2', other_id: 'u2', other_name: 'Ondrej', other_avatar: null, last_body: 'Workout: Quick workout', last_from_me: true, last_message_at: now, unread: 0, closed: false, can_send: true }];
  const profile = { id: me, username: 'Martin_Suriak', bio: null, avatar_path: null, role: 'user', suspended: false };
  const posts = [{ id: 'pend1', status: 'pending', caption: 'Just finished LEGS', image_path: null, thumb_path: null, created_at: now }];
  /* Vkladanie: bez abortSignal (appka ho nepoužíva); správa sa na "serveri" uloží až keď odpoveď dobehne. */
  const insertBuilder = (table, row) => {
    let started = null;
    const run = () => started || (started = (async () => {
      window.__inserts.push({ table, body: row.body, conv: row.conversation_id, attachment: row.attachment || null });
      if (navigator.onLine === false) return { data: null, error: { message: 'TypeError: Failed to fetch' } };
      const b = next(table);
      if (b.delay) await wait(b.delay);
      if (b.error) return { data: null, error: b.error };
      if (table === 'messages') {
        const m = { id: b.id || ++window.__nextId, conversation_id: row.conversation_id, sender_id: row.sender_id, body: row.body,
          created_at: new Date().toISOString(), reply_to: row.reply_to || null, attachment: row.attachment || null };
        window.__msgs.push(m);
        return { data: m, error: null };
      }
      (window.__comments[row.post_id] = window.__comments[row.post_id] || []).push({ id: 'cm' + (++window.__nextId), user_id: row.user_id,
        username: 'Martin_Suriak', body: row.body, created_at: new Date().toISOString() });
      return { data: null, error: null };
    })());
    const o = { select: () => o, single: () => run(), then: (a, b) => run().then(a, b), abortSignal: () => { window.__abortCalls.push(table); return o; } };
    return o;
  };
  const query = table => {
    const f = {};
    const rows = () => table === 'posts' ? posts : table === 'messages'
      ? window.__msgs.filter(m => m.conversation_id === f.conversation_id).slice().sort((a, b) => b.id - a.id) : [];
    const q = { select: () => q, eq: (c, v) => { f[c] = v; return q; }, neq: () => q, in: () => q, order: () => q, limit: () => q,
      insert: row => insertBuilder(table, row),
      maybeSingle: async () => ({ data: table === 'profiles' ? profile : null }),
      then: (a, b) => Promise.resolve({ data: rows(), count: 0 }).then(a, b) };
    return q;
  };
  const channel = { on: () => channel, subscribe: () => channel };
  const rpc = (fn, args) => {
    window.__rpcLog.push(fn);
    const pr = (async () => {
      if (fn === 'community_social_version') return { data: 8 };
      if (fn === 'has_age_consent') return { data: true };
      if (fn === 'community_feed') { if (window.__feedDelay) await wait(window.__feedDelay); return { data: feedRows }; }
      if (fn === 'chat_list') return { data: chats };
      if (fn === 'chat_unread_total') return { data: 0 };
      if (fn === 'friends_list') return { data: [{ user_id: 'u1', username: 'Vera', avatar_path: null }, { user_id: 'u2', username: 'Ondrej', avatar_path: null }] };
      if (fn === 'friend_requests_list') return { data: [] };
      if (fn === 'create_post_shared' || fn === 'create_post') {
        if (window.__postDelay) await wait(window.__postDelay);
        return window.__postError ? { data: null, error: window.__postError } : { data: 'newpost' };
      }
      if (fn === 'open_chat') {
        const b = next('open_chat');
        if (b.delay) await wait(b.delay);
        if (b.error) return { data: null, error: b.error };
        return { data: args && args.p_friend === 'u2' ? 'c2' : 'c1' };
      }
      if (fn === 'post_comments_list') { window.__commentFetch.push(args.p_post); return { data: (window.__comments[args.p_post] || []).slice() }; }
      if (fn === 'profile_card') return { data: [{ id: me, username: 'Martin_Suriak', posts: 1, followers: 3, following: 2, friends: 3 }] };
      if (fn === 'leaderboard_top') return { data: [] };
      if (fn === 'leaderboard_me') return { data: { hidden: false } };
      return { data: null };
    })();
    pr.abortSignal = () => { if (fn === 'open_chat') window.__abortCalls.push('rpc:' + fn); return pr; };
    return pr;
  };
  const sb = {
    auth: { getSession: async () => ({ data: { session: { user: { id: me } } } }) },
    from: query, channel: () => channel, removeChannel: () => {}, rpc,
    functions: { invoke: async (name, opts) => { window.__inv.push(opts && opts.body && opts.body.message); return {}; } },
    storage: { from: () => ({ createSignedUrls: async paths => ({ data: paths.map(p => ({ path: p, signedUrl: '/body-anatomy.webp' })) }) }) }
  };
  window.__sb = sb;
  communityConfigured = () => true;
  communityClient = () => sb; communitySb = () => sb;
  state.settings.communityOptIn = true;
  if (!state.history.some(h => h.id === 'w1')) {
    state.history.push({ id: 'w1', date: '2026-12-11', planId: 'p-legs', planName: 'LEGS',
      exercises: [{ name: 'Squat', sets: 3, reps: 10, weight: 60, setsDone: 3 }], durationSeconds: 3000, xp: 50 });
    persistState();
  }
  setLang('en');
  return true;
})()`;

/* Súhrn stavu: premenné pomenované podľa nového kontraktu (typeof, aby chýbajúca premenná nespadla na výnimku, ale zlyhala porovnanie). */
const SNAP = `(() => {
  const st = document.getElementById('community-status');
  const box = document.getElementById('community-chat-text') || document.getElementById('community-comment-text');
  const active = document.querySelector('.tab.active');
  return {
    tab: activeTab, nav: active ? active.dataset.tab : null, mode: communityMode, view: communityView, chat: communityChatId, post: communityPostId,
    back: communityBack.map(b => b.view).join('>'),
    chatSending: typeof communityChatSending === 'undefined' ? null : communityChatSending,
    commentSending: typeof communityCommentSending === 'undefined' ? null : communityCommentSending,
    busy: communityShareBusy, pickerOpen: communitySharePickerOpen,
    err: st && !st.hidden ? st.textContent.trim() : '',
    text: box ? box.value : null,
    ids: Array.from(document.querySelectorAll('#community-chat-msgs .cmsg')).map(e => e.dataset.msgId),
    cards: document.querySelectorAll('#community-chat-msgs .cshare-card').length,
    comments: document.querySelectorAll('#community-comments .ccomment').length,
    inv: window.__inv.slice(), aborts: window.__abortCalls.slice(), inserts: window.__inserts.length,
    fetches: window.__commentFetch.slice()
  };
})()`;

(async () => {
  const server = await startServer(PORT, { new: REPO });
  const browser = new Browser('community-flow', DEBUG, path.join(WORK, 'profiles'));
  let p;
  try {
    p = await browser.launch();
    await p.navigate(BASE);
    await p.c.send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1', platform: 'iPhone' });
    await p.reload();
    await p.c.send('Emulation.setDeviceMetricsOverride', { width: 393, height: 852, deviceScaleFactor: 2, mobile: true });
    await p.c.send('Page.bringToFront');
    await p.c.send('Emulation.setFocusEmulationEnabled', { enabled: true });

    const ev = expr => p.eval(expr);
    const click = selector => ev(`(() => { const el = document.querySelector(${J(selector)}); if (!el) throw Error('Missing ' + ${J(selector)}); el.click(); return true; })()`);
    const wf = (expr, label, ms) => waitFor(() => ev(expr), ms || 10000, label);
    const snap = () => ev(SNAP);
    const type = (selector, text) => ev(`(() => { const el = document.querySelector(${J(selector)}); if (!el) throw Error('Missing ' + ${J(selector)}); el.value = ${J(text)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const fresh = async (pre) => {
      await p.offline(false);
      await p.reload();
      await ev(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); return true; })()`);
      await ev(FIXTURE);
      if (pre) await ev(pre);
    };
    const ONLY = process.env.GQ_FLOW_ONLY ? new RegExp(process.env.GQ_FLOW_ONLY) : null;   // voliteľný filter scenárov, napr. GQ_FLOW_ONLY="^B6"
    const scenario = async (name, fn) => {
      if (ONLY && !ONLY.test(name)) return;
      try { await fn(); } catch (error) { check(name + ': scenario completes', false, String(error.stack || error)); }
    };
    const errNet = async () => ev(`t('community.errNetwork')`);
    const openChat = async (cid) => {
      await click('.tab[data-tab="spravy"]');
      await wf(`!!document.querySelector('.cchat-row[data-chat="${cid}"]')`, 'chat list ' + cid);
      await click('.cchat-row[data-chat="' + cid + '"]');
      await wf(`communityView === 'chat' && communityChatId === ${J(cid)} && !!document.getElementById('community-chat-text')`, 'chat ' + cid);
    };
    const openComments = async (postId) => {
      await wf(`!!document.querySelector('#community-feed .cpost [data-community-action="comments"][data-post="${postId}"]')`, 'feed post ' + postId);
      await click('#community-feed .cpost [data-community-action="comments"][data-post="' + postId + '"]');
      await wf(`communityView === 'comments' && communityPostId === ${J(postId)} && !!document.getElementById('community-comment-text')`, 'comments ' + postId);
    };
    const toFeed = async () => {
      await click('.tab[data-tab="komunita"]');
      await wf(`communityView === 'feed' && !!document.querySelector('#community-feed .cpost')`, 'feed');
    };
    const beh = (key, list) => ev(`(window.__beh.${key} = ${J(list)}, true)`);

    /* ---------- B1: prepnutie Správy <-> Community nikdy neukáže obe obrazovky naraz ---------- */
    await scenario('B1', async () => {
      await fresh('window.__feedDelay = 800');
      await click('.tab[data-tab="spravy"]');
      await wf(`!!document.querySelector('#community-body .cchat-list')`, 'messages list');
      const toCommunity = await ev(`(() => {
        const bad = [];
        const probe = tag => {
          const head = document.getElementById('community-head'), body = document.getElementById('community-body');
          if (getComputedStyle(head).display !== 'none' && body.querySelector('.chats-hd')) bad.push(tag);
        };
        document.querySelector('.tab[data-tab="komunita"]').click();
        probe('sync');
        const t0 = performance.now();
        return new Promise(resolve => { const tick = () => { probe('frame@' + Math.round(performance.now() - t0)); if (performance.now() - t0 < 900) requestAnimationFrame(tick); else resolve(bad); }; requestAnimationFrame(tick); });
      })()`);
      check('B1: Messages -> Community never shows Community header over the Messages list (sync + 900 ms of frames)', toCommunity.length === 0, toCommunity.slice(0, 4));
      await wf(`!!document.querySelector('#community-feed .cpost')`, 'feed after switch');
      const toMessages = await ev(`(() => {
        const bad = [];
        const probe = tag => { if (document.getElementById('community-body').querySelector('#community-feed')) bad.push(tag); };
        document.querySelector('.tab[data-tab="spravy"]').click();
        probe('sync');
        const t0 = performance.now();
        return new Promise(resolve => { const tick = () => { probe('frame@' + Math.round(performance.now() - t0)); if (performance.now() - t0 < 600) requestAnimationFrame(tick); else resolve(bad); }; requestAnimationFrame(tick); });
      })()`);
      check('B1: Community -> Messages never leaves feed markup under the Messages header', toMessages.length === 0, toMessages.slice(0, 4));
    });

    /* ---------- B2: zdieľanie tréningu do príspevku nikdy nebeží v režime Správy ---------- */
    await scenario('B2', async () => {
      await fresh();
      await click('.tab[data-tab="spravy"]');
      await wf(`!!document.querySelector('#community-body .cchat-list')`, 'messages list');
      await ev(`(shareWorkoutToCommunity('w1'), true)`);
      await wf(`!!document.getElementById('community-compose-text')`, 'compose');
      const s = await snap();
      check('B2: after visiting Messages, shareWorkoutToCommunity opens compose in Community mode', s.mode === 'community' && s.view === 'compose', s);
      check('B2: Community (not Messages) is highlighted on the compose page', s.nav === 'komunita', s.nav);
      check('B2: compose page does not carry the Messages screen class', await ev(`!document.getElementById('screen-komunita').classList.contains('msg-mode')`));
    });

    /* ---------- B3: oneskorené dokončenie publikovania neprepíše obrazovku, do ktorej používateľ medzitým prešiel ---------- */
    const startPublish = async (extraPre) => {
      await fresh('window.__postDelay = 1500;' + (extraPre || ''));
      await ev(`(shareWorkoutToCommunity('w1'), true)`);
      await wf(`!!document.getElementById('community-compose-text')`, 'compose');
      await click('[data-community-action="compose-publish"]');
      await sleep(300);
    };
    await scenario('B3', async () => {
      await startPublish();
      await click('.tab[data-tab="spravy"]');
      await wf(`!!document.querySelector('#community-body .cchat-list')`, 'messages list');
      await ev(`(communityDraft = { text: 'later draft', photos: [] }, true)`);
      await sleep(2500);
      const s = await snap();
      const bodyText = await ev(`document.getElementById('community-body').innerText`);
      const submitted = await ev(`t('community.submitted')`);
      check('B3: after a late publish Messages stays on the chats list', s.view === 'chats' && s.nav === 'spravy', s);
      check('B3: chats list still rendered (not replaced by My posts)', await ev(`!!document.querySelector('#community-body .cchat-list') && !document.querySelector('#community-body [data-community-action="delete-post"]')`));
      check('B3: no "Submitted for review." text in Messages', !bodyText.includes(submitted) && s.err === '', { bodyText, err: s.err });
      check('B3: You tab will refetch (tyLoadedAt reset)', await ev(`tyLoadedAt === 0`));
      check('B3: a draft started meanwhile is not reset by the late publish', await ev(`communityDraft.text === 'later draft'`));
      check('B3: post request was sent exactly once', await ev(`window.__rpcLog.filter(x => x === 'create_post_shared').length === 1`));
    });
    await scenario('B3 chat variant', async () => {
      await startPublish();
      await openChat('c1');
      await type('#community-chat-text', 'hello');
      await sleep(2300);
      const s = await snap();
      check('B3 chat: after late publish the user is still in chat c1', s.view === 'chat' && s.chat === 'c1' && s.nav === 'spravy', s);
      check('B3 chat: the typed draft "hello" is intact', s.text === 'hello', s.text);
      check('B3 chat: no status text appears inside the chat', s.err === '', s.err);
    });
    await scenario('B3 error variant (Messages)', async () => {
      await startPublish(`window.__postError = { message: 'x' };`);
      await click('.tab[data-tab="spravy"]');
      await wf(`!!document.querySelector('#community-body .cchat-list')`, 'messages list');
      await ev(`(communityDraft = { text: 'later draft', photos: [] }, true)`);
      await sleep(2500);
      const s = await snap();
      const bodyText = await ev(`document.getElementById('community-body').innerText`);
      const errUp = await ev(`t('community.errUpload')`);
      check('B3 error: Messages list shows no upload error and stays on chats', s.view === 'chats' && s.err === '' && !bodyText.includes(errUp), { view: s.view, err: s.err });
      check('B3 error: the draft started meanwhile keeps its text', await ev(`communityDraft.text === 'later draft'`));
      await ev(`(communityMode = 'community', communityBack = [], communityView = 'compose', switchTab('komunita'), true)`);
      await wf(`!!document.getElementById('community-compose-text')`, 'compose again');
      const c = await snap();
      const composeText = await ev(`document.getElementById('community-body').innerText`);
      check('B3 error: opening compose later does not show the old error', c.err === '' && !composeText.includes(errUp), { err: c.err });
    });
    await scenario('B3 error variant (chat)', async () => {
      await startPublish(`window.__postError = { message: 'x' };`);
      await openChat('c1');
      await type('#community-chat-text', 'typed draft');
      await sleep(2300);
      const s = await snap();
      check('B3 error chat: still in chat c1 with the typed draft intact', s.view === 'chat' && s.chat === 'c1' && s.text === 'typed draft', s);
      check('B3 error chat: no error text inside the chat', s.err === '', s.err);
    });
    await scenario('B3 still composing', async () => {
      await fresh(`window.__postDelay = 400; window.__postError = { message: 'x' };`);
      await ev(`(shareWorkoutToCommunity('w1'), true)`);
      await wf(`!!document.getElementById('community-compose-text')`, 'compose');
      await click('[data-community-action="compose-publish"]');
      await wf(`communityPosting === false && !!document.getElementById('community-status') && !document.getElementById('community-status').hidden`, 'error on compose');
      const s = await snap();
      check('B3 composing: while the user stays on compose, the failed publish shows its error', s.view === 'compose' && s.err === await ev(`t('community.errUpload')`), s);
    });

    /* ---------- B4: "Odoslané na kontrolu." neuniká do Správ ---------- */
    await scenario('B4', async () => {
      await fresh('window.__postDelay = 200');
      await ev(`(shareWorkoutToCommunity('w1'), true)`);
      await wf(`!!document.getElementById('community-compose-text')`, 'compose');
      await click('[data-community-action="compose-publish"]');
      await wf(`communityView === 'myposts' && !!document.getElementById('community-status') && !document.getElementById('community-status').hidden`, 'my posts with message');
      const submitted = await ev(`t('community.submitted')`);
      check('B4: after a normal publish the submitted message is shown on My posts', await ev(`document.getElementById('community-status').textContent.trim()`) === submitted);
      await click('.tab[data-tab="spravy"]');
      await wf(`!!document.querySelector('#community-body .cchat-list')`, 'messages list');
      let s = await snap();
      let bodyText = await ev(`document.getElementById('community-body').innerText`);
      check('B4: Messages tab shows no status and no "Submitted for review."', s.err === '' && !bodyText.includes(submitted), { err: s.err });
      await click('.cchat-row[data-chat="c1"]');
      await wf(`communityView === 'chat' && !!document.getElementById('community-chat-text')`, 'chat');
      s = await snap();
      bodyText = await ev(`document.getElementById('community-body').innerText`);
      check('B4: inside a chat there is no "Submitted for review." either', s.err === '' && !bodyText.includes(submitted), { err: s.err });
    });

    /* ---------- B6: pri prvom načítaní feedu je kostra bez tlačidla "Načítať viac" ---------- */
    await scenario('B6', async () => {
      await fresh('window.__feedDelay = 800');
      const r = await ev(`(() => {
        document.querySelector('.tab[data-tab="komunita"]').click();
        const t0 = performance.now(); let skeleton = false; const bad = [];
        return new Promise(resolve => { const tick = () => {
          const skel = document.querySelectorAll('#community-body .cpost-skel').length;
          if (skel) { skeleton = true; if (document.getElementById('community-more')) bad.push('more@' + Math.round(performance.now() - t0)); }
          if (performance.now() - t0 < 700) requestAnimationFrame(tick); else resolve({ skeleton, bad });
        }; requestAnimationFrame(tick); });
      })()`);
      check('B6: skeleton cards are shown while the first feed page loads', r.skeleton, r);
      check('B6: no "Load more" button under the first-load skeleton', r.bad.length === 0, r.bad.slice(0, 3));
    });

    /* ---------- B7: odosielanie v chate (normálne, zdieľanie, zaseknuté, oneskorené, offline) ---------- */
    const sendInChat = async (text) => { await type('#community-chat-text', text); await click('[data-community-action="chat-send"]'); };
    await scenario('B7 normal send', async () => {
      await fresh();
      await openChat('c1');
      await sendInChat('hi');
      await wf(`document.querySelectorAll('#community-chat-msgs .cmsg').length === 1`, 'message rendered');
      await sleep(200);
      let s = await snap();
      check('B7 normal c1: one message rendered, textarea cleared', s.ids.length === 1 && s.text === '', s);
      check('B7 normal c1: chat in-flight flag is reset (communityChatSending)', s.chatSending === false, s.chatSending);
      check('B7 normal c1: push notification invoked exactly once', s.inv.length === 1 && s.inserts === 1, { inv: s.inv, inserts: s.inserts });
      check('B7 normal c1: no abortSignal on inserts/open_chat', s.aborts.length === 0, s.aborts);
      await click('[data-community-action="back"]');
      await wf(`communityView === 'chats' && !!document.querySelector('.cchat-row[data-chat="c2"]')`, 'back to list');
      await click('.cchat-row[data-chat="c2"]');
      await wf(`communityView === 'chat' && communityChatId === 'c2' && !!document.getElementById('community-chat-text')`, 'chat c2');
      await sendInChat('hi 2');
      await wf(`document.querySelectorAll('#community-chat-msgs .cmsg').length === 1`, 'message in c2');
      await sleep(200);
      s = await snap();
      check('B7 normal c2 (via Back): message rendered', s.ids.length === 1 && s.chat === 'c2', s);
      check('B7 normal c2: chat in-flight flag is reset', s.chatSending === false, s.chatSending);
      check('B7 normal c2: total notifications 2 (one per send)', s.inv.length === 2, s.inv);
    });
    await scenario('B7 share into chat', async () => {
      await fresh();
      await openChat('c1');
      await click('[data-community-action="chat-share-open"]');
      await wf(`!!document.querySelector('[data-community-action="chat-share-plan"]')`, 'share picker');
      await click('[data-community-action="chat-share-plan"]');
      await wf(`document.querySelectorAll('#community-chat-msgs .cshare-card').length === 1`, 'plan card');
      await sleep(200);
      let s = await snap();
      check('B7 share plan: attachment card rendered, busy flag reset', s.cards === 1 && s.busy === false, s);
      await click('[data-community-action="chat-share-open"]');
      await wf(`!!document.querySelector('[data-community-action="chat-share-workout"]')`, 'share picker again');
      await click('[data-community-action="chat-share-workout"]');
      await wf(`document.querySelectorAll('#community-chat-msgs .cshare-card').length === 2`, 'workout card');
      await sleep(200);
      s = await snap();
      check('B7 share workout: second card rendered, busy flag reset', s.cards === 2 && s.busy === false, s);
      await sendInChat('hi');
      await wf(`document.querySelectorAll('#community-chat-msgs .cmsg').length === 3`, 'text after shares');
      await sleep(200);
      s = await snap();
      check('B7 share: normal Send still works afterwards', s.ids.length === 3 && s.text === '', s);
      check('B7 share: chat in-flight flag is reset afterwards', s.chatSending === false, s.chatSending);
      check('B7 share: one notification per message (3) and no abort', s.inv.length === 3 && s.aborts.length === 0, { inv: s.inv, aborts: s.aborts });
    });
    await scenario('B7 client missing', async () => {
      await fresh();
      await openChat('c1');
      await type('#community-chat-text', 'hello');
      await ev(`(communityClient = () => null, true)`);
      await click('[data-community-action="chat-send"]');
      await sleep(300);
      const s = await snap();
      check('B7 no client: tapping Send shows the network error (never silent)', s.err === await errNet() && s.text === 'hello', s);
    });

    await scenario('B7 hung send + late success', async () => {
      await fresh();
      await openChat('c1');
      await beh('messages', [{ delay: LATE_MS, id: 777 }]);
      await sendInChat('hi');
      const t0 = Date.now();
      await sleep(AFTER_TIMEOUT);
      let s = await snap();
      check('B7 hung: at the timeout the visible status is the network error', s.err === await errNet(), s.err);
      check('B7 hung: textarea keeps "hi"', s.text === 'hi', s.text);
      check('B7 hung: the chat in-flight flag is reset at the timeout', s.chatSending === false, s.chatSending);
      check('B7 hung: nothing notified or rendered yet', s.inv.length === 0 && s.ids.length === 0, s);
      await sleep(Math.max(0, t0 + AFTER_LATE - Date.now()));
      s = await snap();
      check('B7 hung: late success renders exactly one message with id 777', s.ids.length === 1 && s.ids[0] === '777', s.ids);
      check('B7 hung: textarea cleared because it still held the sent text', s.text === '', s.text);
      check('B7 hung: error cleared after the late success', s.err === '', s.err);
      check('B7 hung: exactly one notification for 777 (timeout + late success)', s.inv.length === 1 && Number(s.inv[0]) === 777, s.inv);
      check('B7 hung: no abortSignal was ever used on the insert', s.aborts.length === 0, s.aborts);
    });
    await scenario('B7 hung, user typed again', async () => {
      await fresh();
      await openChat('c1');
      await beh('messages', [{ delay: LATE_MS, id: 777 }]);
      await sendInChat('hi');
      const t0 = Date.now();
      await sleep(AFTER_TIMEOUT);
      await type('#community-chat-text', 'again');
      await sleep(Math.max(0, t0 + AFTER_LATE - Date.now()));
      const s = await snap();
      check('B7 typed again: message 777 rendered once', s.ids.length === 1 && s.ids[0] === '777', s.ids);
      check('B7 typed again: the new text "again" is kept', s.text === 'again', s.text);
      check('B7 typed again: error cleared, one notification', s.err === '' && s.inv.length === 1, { err: s.err, inv: s.inv });
    });
    await scenario('B7 hung, second tap before the late result', async () => {
      await fresh();
      await openChat('c1');
      await beh('messages', [{ delay: LATE_MS, id: 777 }, { id: 778 }]);
      await sendInChat('hi');
      const t0 = Date.now();
      await sleep(AFTER_TIMEOUT);
      await click('[data-community-action="chat-send"]');
      await wf(`document.querySelectorAll('#community-chat-msgs .cmsg').length === 1`, 'second send rendered', 3000);
      let s = await snap();
      check('B7 second tap: allowed after the timeout (id 778 rendered, textarea cleared)', s.ids.length === 1 && s.ids[0] === '778' && s.text === '', s);
      await sleep(Math.max(0, t0 + AFTER_LATE - Date.now()));
      s = await snap();
      check('B7 second tap: late 777 arrives without duplicate DOM ids', s.ids.length === 2 && new Set(s.ids).size === 2 && s.ids.includes('777') && s.ids.includes('778'), s.ids);
      check('B7 second tap: each message notified exactly once', s.inv.map(Number).sort().join() === '777,778', s.inv);
      check('B7 second tap: textarea stays empty (the late result does not refill it)', s.text === '', s.text);
    });
    await scenario('B7 hung + late failure', async () => {
      await fresh();
      await openChat('c1');
      await beh('messages', [{ delay: LATE_MS, error: { message: 'boom' } }]);
      await sendInChat('hi');
      const t0 = Date.now();
      await sleep(AFTER_TIMEOUT);
      const before = await snap();
      await sleep(Math.max(0, t0 + AFTER_LATE - Date.now()));
      const s = await snap();
      check('B7 late failure: the timeout error was shown', before.err === await errNet(), before.err);
      check('B7 late failure: nothing changes afterwards (same single error, no message, text kept)', s.err === before.err && s.ids.length === 0 && s.text === 'hi', s);
      check('B7 late failure: no notification and no abort', s.inv.length === 0 && s.aborts.length === 0, { inv: s.inv, aborts: s.aborts });
    });
    await scenario('B7 left the chat (Back, open c2) + late success', async () => {
      await fresh();
      await openChat('c1');
      await beh('messages', [{ delay: LATE_MS, id: 777 }]);
      await sendInChat('hi');
      const t0 = Date.now();
      await sleep(200);
      await click('[data-community-action="back"]');
      await wf(`communityView === 'chats' && !!document.querySelector('.cchat-row[data-chat="c2"]')`, 'back to list');
      await click('.cchat-row[data-chat="c2"]');
      await wf(`communityView === 'chat' && communityChatId === 'c2' && !!document.getElementById('community-chat-text')`, 'chat c2');
      await type('#community-chat-text', 'other');
      await sleep(Math.max(0, t0 + 2300 - Date.now()));
      const mid = await ev(`({ html: document.getElementById('community-body').innerHTML, snap: ${SNAP} })`);
      await sleep(Math.max(0, t0 + AFTER_LATE + 600 - Date.now()));
      const end = await ev(`({ html: document.getElementById('community-body').innerHTML, snap: ${SNAP} })`);
      check('B7 left chat: c2 DOM is byte-identical before and after c1\'s late success', mid.html === end.html, { before: mid.html.length, after: end.html.length });
      check('B7 left chat: c2 textarea "other" and no error', end.snap.text === 'other' && end.snap.err === '', end.snap);
      check('B7 left chat: chat in-flight flag is reset', end.snap.chatSending === false, end.snap.chatSending);
      check('B7 left chat: exactly one notification for 777 even though the user left', end.snap.inv.length === 1 && Number(end.snap.inv[0]) === 777, end.snap.inv);
      await click('[data-community-action="back"]');
      await wf(`communityView === 'chats' && !!document.querySelector('.cchat-row[data-chat="c1"]')`, 'back again');
      await click('.cchat-row[data-chat="c1"]');
      await wf(`communityView === 'chat' && communityChatId === 'c1' && !!document.getElementById('community-chat-msgs')`, 'reopen c1');
      await wf(`document.querySelectorAll('#community-chat-msgs .cmsg').length >= 1`, 'saved row in c1');
      const again = await snap();
      check('B7 left chat: re-opening c1 shows the saved row 777 exactly once', again.ids.length === 1 && again.ids[0] === '777', again.ids);
      check('B7 left chat: no abortSignal', again.aborts.length === 0, again.aborts);
    });

    await scenario('B7 share hung + late success', async () => {
      await fresh();
      await openChat('c1');
      await click('[data-community-action="chat-share-open"]');
      await wf(`!!document.querySelector('[data-community-action="chat-share-plan"]')`, 'share picker');
      await beh('messages', [{ delay: LATE_MS, id: 777 }]);
      await click('[data-community-action="chat-share-plan"]');
      const t0 = Date.now();
      await sleep(AFTER_TIMEOUT);
      let s = await snap();
      check('B7 share hung: error shown at the timeout, busy flag reset', s.err === await errNet() && s.busy === false, s);
      check('B7 share hung: the picker stays open with enabled buttons', s.pickerOpen === true && await ev(`!!document.querySelector('[data-community-action="chat-share-plan"]') && !document.querySelector('[data-community-action="chat-share-plan"]').disabled`), s);
      await sleep(Math.max(0, t0 + AFTER_LATE - Date.now()));
      s = await snap();
      check('B7 share hung: late success renders one card with id 777 and closes the picker', s.ids.length === 1 && s.ids[0] === '777' && s.cards === 1 && s.pickerOpen === false && await ev(`document.getElementById('community-share-picker').hidden`), s);
      check('B7 share hung: error cleared, exactly one notification, no abort', s.err === '' && s.inv.length === 1 && Number(s.inv[0]) === 777 && s.aborts.length === 0, s);
    });
    await scenario('B7 share hung, user left to c2 and opened its picker', async () => {
      await fresh();
      await openChat('c1');
      await click('[data-community-action="chat-share-open"]');
      await wf(`!!document.querySelector('[data-community-action="chat-share-plan"]')`, 'share picker');
      await beh('messages', [{ delay: LATE_MS, id: 777 }]);
      await click('[data-community-action="chat-share-plan"]');
      const t0 = Date.now();
      await sleep(200);
      await click('[data-community-action="back"]');
      await wf(`communityView === 'chats' && !!document.querySelector('.cchat-row[data-chat="c2"]')`, 'back to list');
      await click('.cchat-row[data-chat="c2"]');
      await wf(`communityView === 'chat' && communityChatId === 'c2' && !!document.getElementById('community-chat-text')`, 'chat c2');
      await click('[data-community-action="chat-share-open"]');
      await wf(`communitySharePickerOpen === true && !!document.querySelector('[data-community-action="chat-share-plan"]')`, 'c2 picker');
      await sleep(Math.max(0, t0 + 2300 - Date.now()));
      const mid = await ev(`({ html: document.getElementById('community-body').innerHTML, snap: ${SNAP} })`);
      await sleep(Math.max(0, t0 + AFTER_LATE + 600 - Date.now()));
      const end = await ev(`({ html: document.getElementById('community-body').innerHTML, snap: ${SNAP} })`);
      check('B7 share left: c2 DOM unchanged by c1\'s late result and its picker stays open', mid.html === end.html && end.snap.pickerOpen === true, { equal: mid.html === end.html, open: end.snap.pickerOpen });
      check('B7 share left: exactly one notification for 777', end.snap.inv.length === 1 && Number(end.snap.inv[0]) === 777, end.snap.inv);
      check('B7 share left: no error text in c2 and busy flag reset', end.snap.err === '' && end.snap.busy === false, end.snap);
    });

    await scenario('B7 offline', async () => {
      await fresh();
      await openChat('c1');
      await type('#community-chat-text', 'offline text');
      await p.offline(true);
      check('B7 offline: the page reports navigator.onLine === false', await ev(`navigator.onLine === false`));
      const t0 = Date.now();
      await click('[data-community-action="chat-send"]');
      await wf(`!!document.getElementById('community-status') && !document.getElementById('community-status').hidden`, 'offline error', 3000);
      const ms = Date.now() - t0;
      const s = await snap();
      check('B7 offline: error appears in under 1 s', ms < 1000 && s.err === await errNet(), { ms, err: s.err });
      check('B7 offline: text stays in the box, no notification', s.text === 'offline text' && s.inv.length === 0, s);
      check('B7 offline: chat in-flight flag is reset', s.chatSending === false, s.chatSending);
      await p.offline(false);
    });

    /* ---------- B7: komentáre ---------- */
    const sendComment = async (text) => { await type('#community-comment-text', text); await click('[data-community-action="comment-send"]'); };
    await scenario('B7 comment hung + late success (same post)', async () => {
      await fresh();
      await toFeed();
      await openComments('p1');
      await beh('post_comments', [{ delay: LATE_MS }]);
      await sendComment('nice');
      const t0 = Date.now();
      await sleep(AFTER_TIMEOUT);
      let s = await snap();
      check('B7 comment hung: error shown at the timeout and the text kept', s.err === await errNet() && s.text === 'nice', s);
      check('B7 comment hung: the comment in-flight flag is reset at the timeout (communityCommentSending)', s.commentSending === false, s.commentSending);
      const fetchesBefore = s.fetches.filter(x => x === 'p1').length;
      await sleep(Math.max(0, t0 + AFTER_LATE - Date.now()));
      s = await snap();
      check('B7 comment hung: late success clears the unchanged textarea and the error', s.text === '' && s.err === '', s);
      check('B7 comment hung: the comments are re-fetched exactly once and the comment is shown', s.fetches.filter(x => x === 'p1').length === fetchesBefore + 1 && s.comments === 1, { before: fetchesBefore, fetches: s.fetches, comments: s.comments });
      check('B7 comment hung: comments never notify and never abort', s.inv.length === 0 && s.aborts.length === 0, { inv: s.inv, aborts: s.aborts });
    });
    await scenario('B7 comment hung, user typed again', async () => {
      await fresh();
      await toFeed();
      await openComments('p1');
      await beh('post_comments', [{ delay: LATE_MS }]);
      await sendComment('nice');
      const t0 = Date.now();
      await sleep(AFTER_TIMEOUT);
      await type('#community-comment-text', 'again');
      await sleep(Math.max(0, t0 + AFTER_LATE + 300 - Date.now()));
      const s = await snap();
      check('B7 comment typed again: the new text is kept after the late success', s.text === 'again' && s.err === '' && s.comments === 1, s);
    });
    await scenario('B7 comment hung, user opened post B', async () => {
      await fresh();
      await toFeed();
      await openComments('p1');
      await beh('post_comments', [{ delay: LATE_MS }]);
      await sendComment('nice');
      const t0 = Date.now();
      await sleep(200);
      await click('[data-community-action="back"]');
      await wf(`communityView === 'feed' && !!document.querySelector('#community-feed .cpost')`, 'back to feed');
      await openComments('p2');
      await type('#community-comment-text', 'mine');
      await sleep(Math.max(0, t0 + 2300 - Date.now()));
      const mid = await ev(`({ html: document.getElementById('community-body').innerHTML, snap: ${SNAP} })`);
      await sleep(Math.max(0, t0 + AFTER_LATE + 600 - Date.now()));
      const end = await ev(`({ html: document.getElementById('community-body').innerHTML, snap: ${SNAP} })`);
      check('B7 comment other post: B\'s DOM is untouched by A\'s late success', mid.html === end.html, { before: mid.html.length, after: end.html.length });
      check('B7 comment other post: B\'s textarea "mine" kept, no error', end.snap.text === 'mine' && end.snap.err === '' && end.snap.post === 'p2', end.snap);
      check('B7 comment other post: B and A are not re-fetched by the late result', end.snap.fetches.filter(x => x === 'p2').length === 1 && end.snap.fetches.filter(x => x === 'p1').length === 1, end.snap.fetches);
      check('B7 comment other post: functions.invoke counter stays 0', end.snap.inv.length === 0, end.snap.inv);
      check('B7 comment other post: comment flag reset', end.snap.commentSending === false, end.snap.commentSending);
    });

    /* ---------- B7: príznaky odosielania sú nezávislé (komentár nezablokuje chat a naopak) ---------- */
    await scenario('B7 flags independent: comment in flight does not block chat', async () => {
      await fresh('communitySendTimeoutMs = 5000');
      await toFeed();
      await openComments('p1');
      await beh('post_comments', [{ delay: LATE_MS }]);
      await sendComment('c');
      const mid = await snap();
      check('B7 independent: the comment flag is set while the comment is in flight', mid.commentSending === true && mid.chatSending === false, mid);
      await openChat('c1');
      await sendInChat('yo');
      await wf(`document.querySelectorAll('#community-chat-msgs .cmsg').length === 1`, 'chat message while comment hangs', 1500).catch(() => null);
      const s = await snap();
      check('B7 independent: a chat message is sent while a comment is still in flight', s.ids.length === 1 && s.text === '' && s.inv.length === 1, s);
      await sleep(LATE_MS);
    });
    await scenario('B7 flags independent: chat in flight does not block comments', async () => {
      await fresh('communitySendTimeoutMs = 5000');
      await openChat('c1');
      await beh('messages', [{ delay: LATE_MS, id: 777 }]);
      await sendInChat('slow');
      const mid = await snap();
      check('B7 independent: the chat flag is set while the message is in flight', mid.chatSending === true && mid.commentSending === false, mid);
      await toFeed();
      await openComments('p1');
      await sendComment('quick');
      await wf(`document.querySelectorAll('#community-comments .ccomment').length === 1`, 'comment while chat hangs', 1500).catch(() => null);
      const s = await snap();
      check('B7 independent: a comment is posted while a chat message is still in flight', s.comments === 1 && s.text === '', s);
      await sleep(LATE_MS);
      const end = await snap();
      check('B7 independent: the in-flight chat message is notified exactly once when it lands', end.inv.length === 1 && Number(end.inv[0]) === 777 && end.chatSending === false, end);
    });

    /* ---------- B8: "Otvoriť chat" po zdieľaní z kalendára ---------- */
    const dayPicker = (pre) => ev(`(() => { const old = document.getElementById('tp'); if (old) old.remove();
      const picker = document.createElement('div'); picker.id = 'tp';
      picker.innerHTML = '<button type="button" class="btn day-share-to">Vera</button><button type="button" class="btn day-share-to">Ondrej</button>';
      document.body.append(picker); window.__dayDone = false;
      window.__dayPromise = dayShareToFriend(picker, () => shareFromWorkout(state.history.find((x) => x.id === 'w1')), 'u1', 'Vera').then(() => { window.__dayDone = true; });
      return true; })()`);
    const dayState = () => ev(`(() => { const pk = document.getElementById('tp');
      return { connected: !!pk && pk.isConnected, sent: !!document.querySelector('#tp .day-share-sent'), open: !!document.querySelector('#tp .day-share-open'),
        err: (document.querySelector('#tp .day-share-error') || {}).textContent || '', errCount: document.querySelectorAll('#tp .day-share-error').length,
        buttons: Array.from(document.querySelectorAll('#tp .day-share-to')).map(b => b.disabled),
        inv: window.__inv.slice(), aborts: window.__abortCalls.slice(), html: pk ? pk.innerHTML : null }; })()`);
    const composeLeftovers = async () => {
      await ev(`(communityMode = 'community', communityBack = [], communityView = 'compose', switchTab('komunita'), true)`);
      await wf(`!!document.getElementById('community-compose-text')`, 'compose leftovers');
    };
    await scenario('B8 normal day-share + Open chat', async () => {
      await fresh();
      await composeLeftovers();
      await dayPicker();
      await wf(`!!document.querySelector('#tp .day-share-open')`, 'sent state');
      const d = await dayState();
      check('B8 normal: picker shows "Sent" and the Open chat button; notification counter 1', d.sent && d.open && d.inv.length === 1, d);
      await click('#tp .day-share-open');
      await wf(`communityView === 'chat' && communityChatId === 'c1' && !!document.getElementById('community-chat-text')`, 'chat via Open chat');
      let s = await snap();
      check('B8 normal: Open chat lands in Messages mode with Messages highlighted', s.mode === 'messages' && s.nav === 'spravy' && s.tab === 'komunita', s);
      check('B8 normal: the chat has a composer and shows the shared message', await ev(`!!document.getElementById('community-chat-text') && document.querySelectorAll('#community-chat-msgs .cshare-card').length === 1`));
      await sendInChat('yo');
      await wf(`document.querySelectorAll('#community-chat-msgs .cmsg').length === 2`, 'typed message');
      s = await snap();
      check('B8 normal: sending in that chat works', s.ids.length === 2 && s.text === '', s);
      await click('[data-community-action="back"]');
      await sleep(700);
      s = await snap();
      check('B8 normal: Back goes to the Messages list, not to the compose leftovers', s.view === 'chats' && s.nav === 'spravy' && await ev(`!!document.querySelector('#community-body .cchat-list') && !document.getElementById('community-compose-text')`), s);
    });
    await scenario('B8 error variants', async () => {
      await fresh();
      await composeLeftovers();
      await beh('open_chat', [{ error: { message: 'nope' } }]);
      await dayPicker();
      await wf(`window.__dayDone === true`, 'day share settled');
      let d = await dayState();
      check('B8 open_chat error: buttons re-enabled and the error shown', d.buttons.length === 2 && d.buttons.every(b => b === false) && d.err !== '' && !d.sent, d);
      await beh('messages', [{ error: { message: 'nope' } }]);
      await dayPicker();
      await wf(`window.__dayDone === true`, 'day share settled 2');
      d = await dayState();
      check('B8 insert error: buttons re-enabled, error shown, no notification', d.buttons.every(b => b === false) && d.err !== '' && d.inv.length === 0 && !d.sent, d);
    });
    await scenario('B8 late success, picker still there', async () => {
      await fresh();
      await composeLeftovers();
      await beh('messages', [{ delay: LATE_MS, id: 777 }]);
      await dayPicker();
      const t0 = Date.now();
      await sleep(AFTER_TIMEOUT);
      let d = await dayState();
      check('B8 late: at the timeout the buttons are re-enabled and .day-share-error shown', d.buttons.length === 2 && d.buttons.every(b => b === false) && d.errCount === 1, d);
      check('B8 late: nothing notified before the late result', d.inv.length === 0, d.inv);
      await sleep(Math.max(0, t0 + AFTER_LATE - Date.now()));
      d = await dayState();
      check('B8 late: the picker switches to .day-share-sent + .day-share-open and the buttons are gone', d.sent && d.open && d.buttons.length === 0 && d.errCount === 0, d);
      check('B8 late: exactly one notification for 777, no abort', d.inv.length === 1 && Number(d.inv[0]) === 777 && d.aborts.length === 0, { inv: d.inv, aborts: d.aborts });
      await click('#tp .day-share-open');
      await wf(`communityView === 'chat' && communityChatId === 'c1' && !!document.getElementById('community-chat-text')`, 'chat after late Open chat');
      const s = await snap();
      check('B8 late: Open chat from the late state lands in Messages mode and shows 777 once', s.mode === 'messages' && s.nav === 'spravy' && s.ids.filter(x => x === '777').length === 1, s);
    });
    await scenario('B8 late success, picker detached', async () => {
      await fresh();
      await composeLeftovers();
      await beh('messages', [{ delay: LATE_MS, id: 777 }]);
      await dayPicker();
      const t0 = Date.now();
      await sleep(300);
      await ev(`(document.getElementById('tp').remove(), true)`);   // denný list sa zatvoril
      const before = await snap();
      await sleep(Math.max(0, t0 + AFTER_LATE - Date.now()));
      const end = await snap();
      check('B8 detached: late success writes no DOM anywhere (no sent state, no error)', await ev(`!document.querySelector('.day-share-sent, .day-share-error, .day-share-open')`));
      check('B8 detached: the current screen and status are unchanged', end.view === before.view && end.nav === before.nav && end.err === before.err, { before, end });
      check('B8 detached: exactly one notification for 777', end.inv.length === 1 && Number(end.inv[0]) === 777, end.inv);
      check('B8 detached: no abortSignal', end.aborts.length === 0, end.aborts);
    });
    await scenario('B8 late failure', async () => {
      await fresh();
      await composeLeftovers();
      await beh('messages', [{ delay: LATE_MS, error: { message: 'boom' } }]);
      await dayPicker();
      const t0 = Date.now();
      await sleep(AFTER_TIMEOUT);
      const before = await dayState();
      await sleep(Math.max(0, t0 + AFTER_LATE - Date.now()));
      const end = await dayState();
      check('B8 late failure: the timeout error stays (single), buttons enabled, nothing sent', before.errCount === 1 && end.errCount === 1 && end.err === before.err && !end.sent && end.buttons.every(b => b === false), { before, end });
      check('B8 late failure: no notification', end.inv.length === 0, end.inv);
    });

    /* ---------- B9: zdieľanie plánu priamo z karty Tréning ---------- */
    const planShare = () => ev(`(() => { const b = document.getElementById('btn-plan-share'), pk = document.getElementById('tr-share-picker');
      const at = window.__inserts.map(i => i.attachment).filter(Boolean);
      return { btnHidden: !b || b.hidden, expanded: b ? b.getAttribute('aria-expanded') : null, pkHidden: !pk || pk.hidden,
        friends: Array.from(document.querySelectorAll('#tr-share-picker .day-share-to')).map(x => x.textContent),
        buttons: Array.from(document.querySelectorAll('#tr-share-picker .day-share-to')).map(x => x.disabled),
        sent: !!document.querySelector('#tr-share-picker .day-share-sent'), open: !!document.querySelector('#tr-share-picker .day-share-open'),
        errCount: document.querySelectorAll('#tr-share-picker .day-share-error').length,
        inv: window.__inv.slice(), aborts: window.__abortCalls.slice(), plan: selectedPlan,
        at: at.map(a => ({ kind: a.kind, name: a.name, n: a.exercises.length })), expected: shareFromPlan(getPlan(selectedPlan)).name }; })()`);
    const toWorkoutTab = async () => {
      await ev(`(switchTab('trening'), renderTrening(), true)`);
      check('B9 before the server version is known the share button stays hidden', await ev(`document.getElementById('btn-plan-share').hidden`));
      await ev(`(communityDetectSocial(communityClient(), true), true)`);   // rovnaká cesta ako pri štarte: bez ďalšieho renderu
      await wf(`!document.getElementById('btn-plan-share').hidden`, 'plan share button visible', 3000);
    };
    await scenario('B9 plan share from the Workout tab', async () => {
      await fresh();
      await toWorkoutTab();
      let s = await planShare();
      check('B9 the share button shows with the picker closed', !s.btnHidden && s.pkHidden && s.expanded === 'false', s);
      await click('#btn-plan-share');
      await wf(`document.querySelectorAll('#tr-share-picker .day-share-to').length === 2`, 'friends listed');
      s = await planShare();
      check('B9 the picker lists the friends and is expanded', !s.pkHidden && s.expanded === 'true' && s.friends.join() === 'Vera,Ondrej', s);
      await click('#tr-share-picker .day-share-to');
      await wf(`!!document.querySelector('#tr-share-picker .day-share-open')`, 'sent state');
      s = await planShare();
      check('B9 exactly one plan message went to the chat with the selected plan', s.at.length === 1 && s.at[0].kind === 'plan' && s.at[0].name === s.expected && s.at[0].n > 0, s);
      check('B9 one notification, no abort, "Sent" shown', s.inv.length === 1 && s.aborts.length === 0 && s.sent && s.open, s);
      await click('#tr-share-picker .day-share-open');
      await wf(`communityView === 'chat' && communityChatId === 'c1' && !!document.getElementById('community-chat-text')`, 'chat via Open chat');
      const c = await snap();
      check('B9 Open chat lands in Messages mode with Messages highlighted and the plan card visible', c.mode === 'messages' && c.nav === 'spravy' && await ev(`document.querySelectorAll('#community-chat-msgs .cshare-card[data-kind="plan"]').length === 1`), c);
    });
    await scenario('B9 error and hidden states', async () => {
      await fresh();
      await toWorkoutTab();
      await beh('messages', [{ error: { message: 'nope' } }]);
      await click('#btn-plan-share');
      await wf(`document.querySelectorAll('#tr-share-picker .day-share-to').length === 2`, 'friends listed');
      await click('#tr-share-picker .day-share-to');
      await wf(`document.querySelectorAll('#tr-share-picker .day-share-error').length === 1`, 'error shown');
      let s = await planShare();
      check('B9 insert error: buttons re-enabled, no notification, nothing marked as sent', s.buttons.every(b => b === false) && s.inv.length === 0 && !s.sent, s);
      await ev(`(state.settings.communityOptIn = false, renderTrening(), true)`);
      s = await planShare();
      check('B9 Community off: the share button and picker are hidden', s.btnHidden && s.pkHidden, s);
      await ev(`(state.settings.communityOptIn = true, renderTrening(), true)`);
      s = await planShare();
      check('B9 Community back on: the button is back with the picker closed', !s.btnHidden && s.pkHidden, s);
    });
    await scenario('B9 late success after switching plans writes nothing for the other plan', async () => {
      await fresh();
      await toWorkoutTab();
      await beh('messages', [{ delay: LATE_MS, id: 777 }]);
      await click('#btn-plan-share');
      await wf(`document.querySelectorAll('#tr-share-picker .day-share-to').length === 2`, 'friends listed');
      const t0 = Date.now();
      await click('#tr-share-picker .day-share-to');
      await sleep(300);
      await ev(`(() => { const ids = activePlanIds(); selectedPlan = ids.find(id => id !== selectedPlan && getPlan(id).exercises.length) || selectedPlan; renderTrening(); return true; })()`);
      await sleep(Math.max(0, t0 + AFTER_LATE - Date.now()));
      const s = await planShare();
      check('B9 switched plan: the picker is closed and empty, no stale "Sent" or error', s.pkHidden && !s.sent && !s.open && s.errCount === 0 && s.friends.length === 0, s);
      check('B9 switched plan: the late message is still notified exactly once', s.inv.length === 1 && Number(s.inv[0]) === 777 && s.aborts.length === 0, s);
    });

    /* ---------- B5: kúr (smoke) – nové správy po zdieľaní vo všetkých jazykoch ---------- */
    await scenario('B5 smoke', async () => {
      await fresh('window.__postDelay = 200');
      await ev(`(shareWorkoutToCommunity('w1'), true)`);
      await wf(`!!document.getElementById('community-compose-text')`, 'compose');
      await click('[data-community-action="compose-publish"]');
      await wf(`communityView === 'myposts'`, 'published');
      for (const lang of ['en', 'sk', 'es', 'pt-BR', 'fr', 'ar']) {
        await ev(`(setLang(${J(lang)}), true)`);
        await click('.tab[data-tab="spravy"]');
        await wf(`communityView === 'chats' && !!document.querySelector('[data-community-action="go-friends"]')`, lang + ' messages');
        await click('[data-community-action="go-friends"]');
        await wf(`!!document.querySelector('[data-community-action="message"]')`, lang + ' friends');
        await click('[data-community-action="message"]');
        await wf(`communityView === 'chat' && !!document.getElementById('community-chat-text')`, lang + ' chat');
        const text = 'smoke-' + lang;
        await sendInChat(text);
        await wf(`Array.from(document.querySelectorAll('#community-chat-msgs .cmsg-body')).some(e => e.textContent === ${J(text)})`, lang + ' sent row');
        const s = await snap();
        check('B5 ' + lang + ': Messages -> New message -> Message -> send renders the row, clears the box, Messages stays highlighted', s.text === '' && s.nav === 'spravy', s);
      }
      check('B5: open_chat was called by the DM path', await ev(`window.__rpcLog.filter(x => x === 'open_chat').length >= 6`));
    });

    /* ---------- B6: rýchle prekreslenie – Páči sa hneď, zapamätaný Domov, znova použité odkazy na fotky ---------- */
    await scenario('B6', async () => {
      await fresh();
      await toFeed();
      const like = `document.querySelector('#community-feed [data-community-action="like"][data-post="p1"]')`;
      const state6 = () => ev(`({ on: ${like}.getAttribute('aria-pressed'), n: ${like}.textContent.trim() })`);
      await ev(`(() => { const from = window.__sb.from; window.__sb.from = (table) => table !== 'likes' ? from(table)
        : { insert: () => new Promise(r => setTimeout(() => r({ error: { message: 'TypeError: Failed to fetch' } }), 500)) }; return true; })()`);
      await click('#community-feed [data-community-action="like"][data-post="p1"]');
      const during = await state6();
      check('B6: like is shown before the server answers', during.on === 'true' && during.n === '2', during);
      await sleep(900);
      const after = await state6();
      check('B6: a rejected like is rolled back', after.on === 'false' && after.n === '1', after);

      await ev('(window.__feedDelay = 1500, true)');
      await click('.tab[data-tab="dnes"]');
      await click('.tab[data-tab="komunita"]');
      await sleep(300);
      const early = await ev(`({ posts: document.querySelectorAll('#community-feed .cpost:not(.cpost-skel)').length, skel: document.querySelectorAll('.cpost-skel').length })`);
      check('B6: reopening shows the last feed while the server is still answering', early.posts === 2 && early.skel === 0, early);
      await sleep(1600);
      check('B6: the refreshed feed replaces it without duplicates', await ev(`document.querySelectorAll('#community-feed .cpost').length === 2`));

      const links = await ev(`(async () => {
        let calls = 0; const sb = { storage: { from: () => ({ createSignedUrls: async paths => (calls++, { data: paths.map(x => ({ path: x, signedUrl: '/u?' + x + calls })) }) }) } };
        const a = await communitySignedUrls(sb, ['q/1.jpg']); const b = await communitySignedUrls(sb, ['q/1.jpg']); const same = a['q/1.jpg'] === b['q/1.jpg'] && calls === 1;
        communityResetSocial2(); await communitySignedUrls(sb, ['q/1.jpg']);
        return { same, afterSignOut: calls, memo: communityFeedMemo };
      })()`);
      check('B6: a photo link is reused, and sign-out forgets links and the remembered feed', links.same && links.afterSignOut === 2 && links.memo === null, links);
    });

    check('no runtime exceptions in the page', p.errors.length === 0, p.errors.slice(0, 5));
  } catch (error) { check('scenario completes', false, String(error.stack || error)); }
  finally {
    browser.killHard(true); await server.close();
    console.log('\n' + passed + ' passed, ' + failed + ' failed');
    process.exitCode = failed ? 1 : 0;
  }
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
