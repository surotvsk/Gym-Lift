'use strict';
/* Stránka sa smie posúvať iba hore/dole: žiadny vodorovný rozsah na žiadnej karte, žiadny vodorovný posun dotykom.
   Iba syntetický hosť a falošné dátové rozhranie Community (najhorší obsah: dlhé nezalomiteľné mená, URL, bio,
   5-ciferné počty, 3-fotkové príspevky, čakajúce príspevky); žiadne účty, sieť ani screenshoty.
   A1 scrollWidth == clientWidth na všetkých kartách, 4 šírky x 6 jazykov, Ty (všetky filtre) + Community (feed, Moje príspevky)
   A2 dotykové potiahnutie vodorovne/šikmo na Ty nechá scrollX a visualViewport.pageLeft na 0
   A3 pevné listy (Community, Kalendár, Stats) majú overflow-x: hidden, html má overscroll-behavior-x: none
   A4 priblíženie dvoma prstami ostáva zapnuté (touch-action sa nezužuje) */
const fs = require('fs');
const os = require('os');
const path = require('path');
const J = JSON.stringify;
const REPO = path.resolve(__dirname, '../..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8411;
const DEBUG = Number(process.env.GQ_DEBUG_PORT) || 9411;
const BASE = 'http://localhost:' + PORT + '/';
fs.mkdirSync(process.env.GQ_WORK || os.tmpdir(), { recursive: true });
const WORK = fs.mkdtempSync(path.join(process.env.GQ_WORK || os.tmpdir(), 'gq-page-axis-'));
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

/* Najhorší prípad obsahu: všetko nezalomiteľné, 12 príspevkov, 3 čakajúce, 5-ciferné počty. */
const FIXTURE = `(() => {
  const me = '00000000-0000-4000-8000-000000000117';
  const now = new Date().toISOString();
  const long40 = 'LongUnbrokenCommunityMemberName_40ch', word400 = 'W'.repeat(400);
  const url400 = 'https://example.invalid/' + 'long-path-'.repeat(38);
  const photo = i => ({ image: 'axis/' + i + '.jpg', thumb: 'axis/' + i + '-thumb.jpg' });
  const attach = {};
  const rows = Array.from({ length: 12 }, (_, i) => {
    const kind = i % 4;
    const id = 'axis-' + i;
    const row = { post_id: id, author_id: i % 2 ? me : 'author-' + i, author_name: long40, author_avatar: null, activity_at: now,
      caption: kind === 0 ? url400 : kind === 2 ? word400 : kind === 1 ? long40 + long40 : 'short', photos: [], likes: 12345, comments: 9876, visibility: 'public' };
    if (kind === 0) row.photos = [photo(i * 3), photo(i * 3 + 1), photo(i * 3 + 2)];
    if (kind === 3) row.photos = [photo(i * 3)];
    if (kind === 1) attach[id] = { kind: i === 1 ? 'plan' : 'workout', name: long40 + '_plan', date: '2026-10-13', duration: 4700, xp: 54321,
      exercises: [0, 1, 2, 3].map(k => ({ n: long40 + '_ex' + k, sets: [{ r: 10, w: 70 }, { r: 8, w: 75 }] })) };
    return row;
  });
  /* 3 čakajúce/zamietnuté príspevky; jeden má miniatúru */
  const pending = ['pending', 'rejected', 'pending'].map((status, i) => ({ id: 'pend-' + i, status, caption: i === 1 ? word400 : url400,
    image_path: i === 0 ? 'axis/pend.jpg' : null, thumb_path: i === 0 ? 'axis/pend-thumb.jpg' : null, created_at: now }));
  const chats = [0, 1, 2, 3].map(i => ({ conversation_id: 'c' + i, other_id: 'u' + i, other_name: long40, other_avatar: null,
    last_body: i % 2 ? word400 : 'Workout plan: ' + long40, last_from_me: i % 2 === 0, last_message_at: now, unread: i === 0 ? 12345 : 0, closed: false, can_send: true }));
  const tableData = { profiles: { id: me, username: long40, bio: 'B'.repeat(140), avatar_path: null, role: 'moderator', suspended: false },
    posts: pending, post_attachments: Object.keys(attach).map(id => ({ post_id: id, data: attach[id] })) };
  const query = table => {
    const q = { select: () => q, eq: () => q, neq: () => q, in: () => q, order: () => q, limit: () => q, insert: () => q,
      single: async () => ({ data: null }),
      maybeSingle: async () => ({ data: table === 'profiles' ? tableData.profiles : null }),
      then: resolve => Promise.resolve({ data: tableData[table] && table !== 'profiles' ? tableData[table] : [], count: 0 }).then(resolve) };
    return q;
  };
  const channel = { on: () => channel, subscribe: () => channel };
  const sb = {
    auth: { getSession: async () => ({ data: { session: { user: { id: me } } } }) },
    from: query, channel: () => channel, removeChannel: () => {}, functions: { invoke: async () => ({}) },
    storage: { from: () => ({ createSignedUrls: async paths => ({ data: paths.map(p => ({ path: p, signedUrl: '/body-anatomy.webp' })) }) }) },
    rpc: async fn => {
      if (fn === 'community_social_version') return { data: 8 };
      if (fn === 'has_age_consent') return { data: true };
      if (fn === 'community_feed') return { data: rows };
      if (fn === 'chat_list') return { data: chats };
      if (fn === 'chat_unread_total') return { data: 12345 };
      if (fn === 'friends_list') return { data: [] };
      if (fn === 'friend_requests_list') return { data: [] };
      if (fn === 'post_comments_list') return { data: [{ id: 'cm1', user_id: 'author-0', username: long40, body: word400, created_at: now }] };
      if (fn === 'profile_card') return { data: [{ id: me, username: long40, posts: 12345, followers: 23456, following: 34567, friends: 45678 }] };
      if (fn === 'leaderboard_top') return { data: [] };
      if (fn === 'leaderboard_me') return { data: { hidden: false } };
      return { data: null };
    }
  };
  communityConfigured = () => true;
  communityClient = () => sb;
  state.settings.communityOptIn = true;
  /* história pre filter „História“: dlhé názvy plánov */
  state.history = [0, 1, 2].map(i => ({ id: 'h' + i, date: '2026-12-0' + (i + 1), planId: 'axis-plan', planName: long40 + long40,
    durationSeconds: 3600, exercises: [{ id: 'x', name: long40, setsDone: 3 }] }));
  saveState();
  setLang('en');
  return true;
})()`;

/* Zmeranie: rozsah posunu dokumentu + prvky, ktoré presahujú okno (okrem vnútorných posúvačov). */
const METRICS = `(() => {
  const r = document.documentElement, wide = [];
  const clips = el => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; };
  document.querySelectorAll('body *').forEach(el => {
    if (el.closest('[hidden]')) return;
    const b = el.getBoundingClientRect();
    if (!b.width || (b.right <= innerWidth + .5 && b.left >= -.5)) return;
    if (getComputedStyle(el).position === 'fixed' || clips(el)) return;
    wide.push((el.id ? '#' + el.id : '') + '.' + String(el.className).split(' ')[0] + ':' + Math.round(b.left) + '..' + Math.round(b.right));
  });
  const seg = document.getElementById('ty-seg'), sb = seg && seg.getBoundingClientRect();
  const sheet = document.getElementById('screen-komunita').classList.contains('sheet-open') ? document.getElementById('community-body') : null;
  return { sw: r.scrollWidth, cw: r.clientWidth, vw: innerWidth, x: scrollX, pageLeft: visualViewport.pageLeft,
    sheetSw: sheet ? sheet.scrollWidth : 0, sheetCw: sheet ? sheet.clientWidth : 0,
    segOut: !!(sb && sb.width && !document.getElementById('screen-ty').hidden && (sb.left < -.5 || sb.right > innerWidth + .5 || seg.scrollWidth > seg.clientWidth + 1)),   // aj samotný riadok filtrov sa nesmie posúvať do strán (zalamuje sa)
    wide: wide.slice(0, 6) };
})()`;
const FITS = m => m.sw <= m.cw && m.sheetSw <= m.sheetCw && !m.segOut;

/* Skutočné touch udalosti s medzikrokmi po snímkach (rovnako ako tests/app/community-scroll.js). */
async function touchGesture(p, contacts, steps = 12) {
  const frame = () => p.eval(`new Promise(resolve => requestAnimationFrame(() => resolve(true)))`);
  const points = fraction => contacts.map((c, i) => ({ id: i + 1, x: c.x + c.dx * fraction, y: c.y + c.dy * fraction }));
  await frame();
  await p.c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(0) });
  for (let i = 1; i <= steps; i++) {
    await p.c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(i / steps) });
    await frame();
  }
  await p.c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await frame(); await frame();
}

(async () => {
  const server = await startServer(PORT, { new: REPO });
  const browser = new Browser('page-axis', DEBUG, path.join(WORK, 'profiles'));
  let p;
  try {
    p = await browser.launch();
    await p.navigate(BASE);
    await p.c.send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1', platform: 'iPhone' });
    await p.reload();
    await p.c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
    await p.c.send('Page.bringToFront');
    await p.c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await p.eval(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); return true; })()`);
    await p.eval(FIXTURE);
    const tab = name => p.eval(`(() => { const el = document.querySelector('.tab[data-tab="${name}"]'); if (!el) throw Error('Missing tab ${name}'); el.click(); return true; })()`);
    const measure = async () => { await sleep(250); return p.eval(METRICS); };
    const tyReady = () => waitFor(() => p.eval(`!!tyFeed && !tyFeed.loading && tyFeed.items.length === 12 && !!document.querySelector('#ty-posts .ty-card, #ty-posts .ty-photo')`), 10000, 'You feed rendered');
    const toTop = () => p.eval(`(scrollTo({ top: 0, left: 0, behavior: 'instant' }), true)`);

    /* ---------- A1 ---------- */
    for (const width of [320, 360, 393, 430]) {
      await p.c.send('Emulation.setDeviceMetricsOverride', { width, height: 852, deviceScaleFactor: 1, mobile: true });
      for (const lang of ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar']) {
        await p.eval(`(setLang(${J(lang)}), true)`);
        const bad = {};
        for (const name of ['dnes', 'trening', 'pokrok', 'spravy']) {
          await tab(name);
          const m = await measure();
          if (!FITS(m)) bad[name] = m;
        }
        /* Community: feed a Moje príspevky (najhorší obsah) */
        await tab('komunita');
        await p.eval(`(async () => { communityView = 'feed'; communityBack = []; await renderCommunity(); return true; })()`);
        await waitFor(() => p.eval(`document.querySelectorAll('#community-feed .cpost').length === 12`), 10000, 'Community feed rendered');
        let m = await measure();
        if (!FITS(m)) bad.komunita = m;
        if (width === 320 || width === 393 || width === 430) {
          await p.eval(`(async () => { communityView = 'myposts'; await renderCommunity(); return true; })()`);
          await waitFor(() => p.eval(`document.querySelectorAll('#community-body .community-card').length === 3`), 10000, 'My posts rendered');
          m = await measure();
          if (!FITS(m)) bad['komunita/myposts'] = m;
          await p.eval(`(async () => { communityView = 'feed'; communityBack = []; await renderCommunity(); return true; })()`);
        }
        /* Ty: všetky filtre */
        await tab('ty');
        await tyReady();
        for (const f of ['all', 'photos', 'text', 'workouts', 'history']) {
          await p.eval(`(tySetFilter(${J(f)}), true)`);
          m = await measure();
          if (!FITS(m)) bad['ty/' + f] = m;
        }
        await p.eval(`(tySetFilter('all'), true)`);
        check(width + '/' + lang + ': scrollWidth == clientWidth on Today/Workout/Stats/Messages/Community/My posts/You (all filters), no strip outside the window',
          Object.keys(bad).length === 0, bad);
      }
    }

    /* ---------- A2: vodorovné a šikmé potiahnutie na Ty ---------- */
    await p.eval(`(setLang('en'), true)`);
    for (const width of [320, 393, 430]) {
      await p.c.send('Emulation.setDeviceMetricsOverride', { width, height: 852, deviceScaleFactor: 2, mobile: true });
      await tab('ty');
      await tyReady();
      for (const [dx, dy] of [[-150, 0], [-150, -40], [-150, 40], [150, -40]]) {
        await toTop();
        await touchGesture(p, [{ x: Math.round(width * .75), y: 560, dx, dy }]);
        const m = await p.eval(METRICS);
        check('A2 ' + width + ': touch drag (' + dx + ',' + dy + ') on You leaves scrollX and pageLeft at 0',
          m.x === 0 && m.pageLeft === 0, { x: m.x, pageLeft: m.pageLeft, sw: m.sw, cw: m.cw });
      }
    }

    /* ---------- A3: pevné listy a okraj posunu ---------- */
    await p.c.send('Emulation.setDeviceMetricsOverride', { width: 393, height: 852, deviceScaleFactor: 1, mobile: true });
    await tab('ty');
    await tyReady();
    check('A3 html has overscroll-behavior-x: none on You', await p.eval(`getComputedStyle(document.documentElement).overscrollBehaviorX === 'none'`),
      await p.eval(`getComputedStyle(document.documentElement).overscrollBehaviorX`));
    await tab('komunita');
    await p.eval(`(async () => { communityView = 'feed'; communityBack = []; await renderCommunity(); return true; })()`);
    await waitFor(() => p.eval(`document.querySelectorAll('#community-feed .cpost').length === 12`), 10000, 'Community feed for sheet');
    await p.eval(`(document.querySelector('#community-feed .cpost [data-community-action="comments"]').click(), true)`);
    await waitFor(() => p.eval(`document.getElementById('screen-komunita').classList.contains('sheet-open') && !!document.getElementById('community-comment-text')`), 10000, 'comments sheet');
    const sheetCss = await p.eval(`(() => { const cs = getComputedStyle(document.getElementById('community-body')); return { ox: cs.overflowX, ob: cs.overscrollBehaviorX }; })()`);
    check('A3 Community fixed sheet: overflow-x hidden, overscroll-behavior-x none', sheetCss.ox === 'hidden' && sheetCss.ob === 'none', sheetCss);
    await p.eval(`(communityView = 'feed', communityBack = [], renderCommunity(), true)`);
    await tab('dnes');
    await p.eval(`(openCalendarPage(), true)`);
    const calCss = await p.eval(`(() => { const el = document.getElementById('screen-kalendar'); const cs = getComputedStyle(el); return { shown: !el.hidden, ox: cs.overflowX, ob: cs.overscrollBehaviorX }; })()`);
    check('A3 Calendar fixed sheet: overflow-x hidden, overscroll-behavior-x none', calCss.shown && calCss.ox === 'hidden' && calCss.ob === 'none', calCss);
    await tab('dnes');
    await tab('pokrok');
    await p.eval(`(setPokrokView('progress'), true)`);
    const statsCss = await p.eval(`(() => { const el = document.querySelector('#screen-pokrok.sheet-open > .subview:not([hidden])'); if (!el) return null; const cs = getComputedStyle(el); return { id: el.id, ox: cs.overflowX, ob: cs.overscrollBehaviorX }; })()`);
    check('A3 Stats sub-view fixed sheet: overflow-x hidden, overscroll-behavior-x none', !!statsCss && statsCss.ox === 'hidden' && statsCss.ob === 'none', statsCss);
    await p.eval(`(setPokrokView('stats'), true)`);

    /* ---------- A4: priblíženie dvoma prstami ostáva zapnuté ---------- */
    await tab('ty');
    await tyReady();
    await toTop();
    await touchGesture(p, [{ x: 120, y: 400, dx: -60, dy: 0 }, { x: 280, y: 400, dx: 60, dy: 0 }], 20);
    check('A4 two-finger pinch zoom still works on You', await p.eval(`visualViewport.scale > 1.05`), await p.eval(`visualViewport.scale`));
    check('no runtime exceptions', p.errors.length === 0, p.errors);
  } catch (error) { check('scenario completes', false, String(error.stack || error)); }
  finally {
    browser.killHard(true); await server.close();
    console.log('\n' + passed + ' passed, ' + failed + ' failed');
    process.exitCode = failed ? 1 : 0;
  }
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
