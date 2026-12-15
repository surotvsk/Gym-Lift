'use strict';
/* „Viac“ riadok na karte Tréning (iba náhľad na http://localhost).

     GQ_TEST_PORT=8182 GQ_SCREENSHOTS=0 node tests/app/tiles-more.js

   Kontroluje:
   - na 127.0.0.1 (tak bežia všetky ostatné testy) sa nič nemení: tlačidlo „Viac“ je skryté a všetky dlaždice sú viditeľné,
   - na http://localhost vo webe: tlačidlo je viditeľné, dlaždice Knižnica / Full Body / Programy sú skryté, Spravovať plány a Nový plán ostávajú,
     ťuknutie ich rozbalí (štítok „Menej“, aria-expanded), stav prežije obnovenie stránky, druhé ťuknutie ich znova zloží,
   - to isté na karte Dnes (Telo, Najlepší výkon, Jedlo, Oddych, Aktivita, Fotky za „Viac“; Séria, Týždeň, Level, Priatelia, Nastavenia ostávajú), s vlastným kľúčom,
   - štítok je preložený vo všetkých 6 jazykoch,
   - v natívnej appke (Capacitor beží tiež na hostiteľovi localhost) sa „Viac“ nikdy nezobrazí. */
const { counter, startServerOnce, openApp, closeAll, BASE } = require('../android/lib-native');
const { waitFor } = require('../sync/lib');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const t = counter();
const check = t.check;
const LANGS = ['en', 'sk', 'es', 'pt-BR', 'fr', 'ar'];
const LOCAL = BASE.replace("127.0.0.1", "localhost");
const IP = LOCAL.replace("localhost", "127.0.0.1");

const STATE = (p) => p.eval(`(() => {
  const vis = (id) => { const e = document.getElementById(id); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; };
  const more = document.getElementById('btn-tiles-more'), grid = document.getElementById('tr-tiles');
  return J_({ host: location.hostname, moreVisible: vis('btn-tiles-more'), label: (document.getElementById('tiles-more-label') || {}).textContent || '',
    expanded: more && more.getAttribute('aria-expanded'), collapsed: grid.classList.contains('tiles-collapsed'),
    library: vis('btn-exercise-library'), fullbody: vis('btn-fullbody-tile'), programs: vis('btn-programs-tile'),
    manage: vis('btn-manage-plans'), newPlan: vis('btn-add-plan'), stored: localStorage.getItem('gymquest_tiles_more_open') });
  function J_(o) { return JSON.stringify(o); } })()`).then(JSON.parse);
const HOME_SECOND = ['bt-body', 'bt-lift', 'bt-food', 'bt-rest', 'btn-choose-mode', 'bt-photos'];
const HOME_KEEP = ['bt-next', 'bt-week', 'bt-streak', 'bt-level', 'bt-friends', 'bt-settings'];
const HOME = (p) => p.eval(`(() => {
  const vis = (id) => { const e = document.getElementById(id); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; };
  const more = document.getElementById('btn-home-more');
  return JSON.stringify({ moreVisible: vis('btn-home-more'), label: (document.getElementById('home-more-label') || {}).textContent || '',
    expanded: more && more.getAttribute('aria-expanded'), collapsed: document.getElementById('bento-grid').classList.contains('tiles-collapsed'),
    second: ${JSON.stringify(HOME_SECOND)}.map(vis), keep: ${JSON.stringify(HOME_KEEP)}.map(vis),
    stored: localStorage.getItem('gymquest_home_more_open'), workoutStored: localStorage.getItem('gymquest_tiles_more_open') });
})()`).then(JSON.parse);
const POS = (p, sel) => p.eval(`JSON.stringify({ y: Math.round(window.scrollY), top: Math.round(document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().top) })`).then(JSON.parse);
const WIDTHS = (p) => p.eval(`JSON.stringify(['bt-body','bt-lift','bt-food','bt-rest','btn-choose-mode','bt-photos','bt-friends'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().width)))`).then(JSON.parse);
const SAMPLE = (p, btn, grid, anchor) => p.eval(`new Promise((done) => {
  const b = document.getElementById('${btn}'), g = document.getElementById('${grid}'), a = document.getElementById('${anchor}');
  const tops = [], atops = [], lv = [], t0 = performance.now(), L = document.getElementById('bt-level'), bar = L && L.querySelector('.bt-bar');
  const lvSnap = () => { if (L) lv.push(Math.round(L.getBoundingClientRect().height) + '/' + Math.round(bar.getBoundingClientRect().height)); };
  const snap = () => { tops.push(b.getBoundingClientRect().top); atops.push(a.getBoundingClientRect().top); lvSnap(); };
  const tick = () => { snap(); if (performance.now() - t0 < 700) requestAnimationFrame(tick); else done(JSON.stringify({ tops, atops, lv, h: g.style.height, o: g.style.overflow, tr: g.style.gridTemplateRows, c: g.classList.contains('more-closing') || g.classList.contains('more-opening'), collapsed: g.classList.contains('tiles-collapsed') })); };
  snap(); b.click(); requestAnimationFrame(tick);
})`).then(JSON.parse);
const STEPS = (r) => {
  let maxStep = 0;
  const total = Math.max(Math.abs(r.tops[r.tops.length - 1] - r.tops[0]), Math.abs(r.atops[r.atops.length - 1] - r.atops[0]));
  for (const arr of [r.tops, r.atops]) for (let i = 1; i < arr.length; i++) maxStep = Math.max(maxStep, Math.abs(arr[i] - arr[i - 1]));
  return { maxStep, total };
};
const goHome = async (p) => {
  await p.eval(`(() => { const tab = document.querySelector('[data-tab="dnes"]'); tab && tab.click(); return true; })()`);
  await waitFor(() => p.eval(`!!document.getElementById('btn-home-more')`), 10000, 'home tab');
  await wait(300);
};
const goWorkout = async (p) => {
  await p.eval(`(() => { const tab = document.querySelector('[data-tab="trening"]'); tab && tab.click(); return true; })()`);
  await waitFor(() => p.eval(`!!document.getElementById('btn-tiles-more')`), 10000, 'workout tab');
  await wait(300);
};

(async () => {
  const server = await startServerOnce(require('os').tmpdir());
  try {
    /* ---------------- 127.0.0.1: nič sa nemení ---------------- */
    const ip = await openApp({ name: 'tiles-ip', debugPort: 9951, native: false, lang: 'en' });
    await ip.p.navigate(IP);
    await ip.p.eval(`(() => { const ok = document.getElementById("btn-setup-ok"); if (ok && !document.getElementById("modal-setup").hidden) ok.click(); setLang("en"); return true; })()`);
    await goWorkout(ip.p);
    let s = await STATE(ip.p);
    check('127.0.0.1: host is not localhost', s.host === '127.0.0.1', J(s));
    check('127.0.0.1: More button hidden', s.moreVisible === false, J(s));
    check('127.0.0.1: nothing collapsed, all tiles visible', !s.collapsed && s.library && s.fullbody && s.programs && s.manage && s.newPlan, J(s));
    await goHome(ip.p);
    let h = await HOME(ip.p);
    check('127.0.0.1 Home: More hidden, nothing collapsed, all tiles visible', !h.moreVisible && !h.collapsed && h.second.every(Boolean) && h.keep.every(Boolean), J(h));
    check('127.0.0.1: no page errors', ip.errors.length === 0, J(ip.errors));

    /* ---------------- localhost, web ---------------- */
    const web = await openApp({ name: 'tiles-web', debugPort: 9952, native: false, lang: 'en' });
    const wp = web.p;
    await wp.navigate(LOCAL);
    await wp.eval(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); setLang('en'); return true; })()`);
    await goWorkout(wp);
    s = await STATE(wp);
    check('localhost: host is localhost', s.host === 'localhost', J(s));
    check('localhost: More button visible with the label "More"', s.moreVisible && s.label === 'More' && s.expanded === 'false', J(s));
    check('localhost: library / Full Body / Programs tiles hidden', s.collapsed && !s.library && !s.fullbody && !s.programs, J(s));
    check('localhost: Manage plans and New plan stay visible', s.manage && s.newPlan, J(s));

    await wp.eval(`document.getElementById('btn-tiles-more').click(); true`);
    await wait(200);
    s = await STATE(wp);
    check('localhost: tap expands (label Less, aria-expanded true, tiles visible)', !s.collapsed && s.label === 'Less' && s.expanded === 'true' && s.library && s.fullbody && s.programs && s.stored === '1', J(s));

    await wp.reload();
    await goWorkout(wp);
    s = await STATE(wp);
    check('localhost: expanded state survives a reload', !s.collapsed && s.library && s.label === 'Less', J(s));

    await wp.eval(`document.getElementById('btn-tiles-more').click(); true`);
    await wait(450);
    s = await STATE(wp);
    check('localhost: second tap collapses again', s.collapsed && !s.library && s.label === 'More' && s.stored === '0', J(s));

    for (const lang of LANGS) {
      await wp.eval(`setLang(${J(lang)}); true`);
      await wait(200);
      const l = await wp.eval(`J = JSON.stringify; JSON.stringify({ label: document.getElementById('tiles-more-label').textContent, more: t('bento.moreTools'), less: t('bento.lessTools'), key: t('bento.moreTools') === 'bento.moreTools' })`).then(JSON.parse);
      check(lang + ': label translated', l.label === l.more && !l.key && l.more !== l.less, J(l));
    }
    await wp.eval(`setLang('en'); true`);
    await goHome(wp);
    h = await HOME(wp);
    check('localhost Home: More visible ("More"), six secondary tiles hidden, core tiles visible', h.moreVisible && h.label === 'More' && h.expanded === 'false' && h.collapsed && h.second.every((v) => !v) && h.keep.every(Boolean), J(h));
    await wp.eval(`document.getElementById('btn-home-more').click(); true`);
    await wait(200);
    h = await HOME(wp);
    check('localhost Home: tap expands, label Less, state stored, Workout key untouched', !h.collapsed && h.label === 'Less' && h.expanded === 'true' && h.second.every(Boolean) && h.stored === '1' && h.workoutStored === '0', J(h));
    await wp.reload();
    await goHome(wp);
    h = await HOME(wp);
    check('localhost Home: expanded state survives a reload', !h.collapsed && h.second.every(Boolean), J(h));
    await wp.eval(`document.getElementById('btn-home-more').click(); true`);
    await wait(450);
    h = await HOME(wp);
    check('localhost Home: second tap collapses again', h.collapsed && h.second.every((v) => !v) && h.label === 'More' && h.stored === '0', J(h));
    /* Rozbalenie nesmie posunúť stránku (hlavička „Hi“ a karta „Next up“ ostávajú na mieste), ani z vrchu, ani zo spodku stránky. */
    for (const where of ['top', 'bottom']) {
      await wp.eval(`window.scrollTo(0, ${where === 'top' ? 0 : 100000}); true`);
      await wait(400);
      const before = await POS(wp, '#bt-next');
      await wp.eval(`document.getElementById('btn-home-more').click(); true`);
      await wait(900);
      const after = await POS(wp, '#bt-next');
      check('Home ' + where + ': expanding does not scroll the page or move the Next up card', after.y === before.y && after.top === before.top, J({ before, after }));
      if (where === 'top') {
        const w = await WIDTHS(wp);
        check('Home expanded: the six revealed tiles share one size, equal to the Community tile', w.slice(0, 6).every((x) => Math.abs(x - w[6]) <= 1), J(w));
      }
      await wp.eval(`document.getElementById('btn-home-more').click(); true`);
      await wait(700);
    }
    /* Zbalenie („Less“): plynulé skrátenie, nie jeden skok. Vo výške 560 px, kde sa dá posúvať v oboch stavoch, sa po snímkach meria poloha
       tlačidla: žiadny snímok sa nesmie posunúť o viac než 80 px (okamžité zbalenie ho posunie naraz o celú výšku dlaždíc),
       hlavička ostáva na mieste a po dobehnutí nezostane v mriežke žiadny vložený štýl. */
    await wp.c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 560, deviceScaleFactor: 1, mobile: true });
    await wait(300);
    for (const [tab, btn, grid, anchor] of [['dnes', 'btn-home-more', 'bento-grid', 'bt-next'], ['trening', 'btn-tiles-more', 'tr-tiles', 'btn-start-cardio']]) {
      for (const lift of [0, 120]) {
        await wp.eval(`document.querySelector('[data-tab="${tab}"]').click(); true`);
        await wait(400);
        await wp.eval(`(() => { const b = document.getElementById('${btn}'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); return true; })()`);
        await wait(700);
        await wp.eval(`window.scrollTo(0, 100000); true`);
        await wait(300);
        await wp.eval(`window.scrollTo(0, Math.max(0, window.scrollY - ${lift})); true`);
        await wait(300);
        const Y0 = await wp.eval(`Math.round(window.scrollY)`);
        const r = await SAMPLE(wp, btn, grid, anchor);
        const { maxStep, total } = STEPS(r);
        if (process.env.GQ_DEBUG) console.log(J(r.tops.map(Math.round)), J(r.atops.map(Math.round)));
        check(tab + ': tapping Less moves the button smoothly, no single big jump (page scrolled ' + Y0 + ' px, ' + (lift ? 'button mid-screen' : 'at the end') + ')',
          Y0 > 0 && total > 100 && maxStep <= 80, J({ maxStep, total, frames: r.tops.length }));
        if (tab === 'dnes') check('Home: while Less animates, the Level tile and its XP bar keep their size (nothing is squeezed)', r.lv.length > 20 && new Set(r.lv).size === 1, J([...new Set(r.lv)]));
        check(tab + ': after Less the grid has no leftover inline height / rows / closing class', r.collapsed && !r.h && !r.o && !r.tr && !r.c, J({ h: r.h, o: r.o, tr: r.tr, c: r.c, collapsed: r.collapsed }));
        if (!lift) {
          /* Rozbalenie („More“) z vrchu stránky: rovnako plynulé, žiadny skok, Level a lišta XP sa nestláčajú, po dobehnutí čisté. */
          await wp.eval(`window.scrollTo(0, 0); true`);
          await wait(300);
          const e = await SAMPLE(wp, btn, grid, anchor);
          const es = STEPS(e);
          check(tab + ': tapping More moves the button smoothly, no single big jump', es.total > 100 && es.maxStep <= 80, J({ ...es, frames: e.tops.length }));
          if (tab === 'dnes') check('Home: while More animates, the Level tile and its XP bar keep their size', e.lv.length > 20 && new Set(e.lv).size === 1, J([...new Set(e.lv)]));
          check(tab + ': after More the grid has no leftover inline height / rows / opening class', !e.collapsed && !e.h && !e.o && !e.tr && !e.c, J({ h: e.h, o: e.o, tr: e.tr, c: e.c, collapsed: e.collapsed }));
        }
      }
    }
    /* Rýchle dvojité ťuknutie (Less a hneď More) nesmie nechať mriežku zaseknutú so skrytým preplnením. */
    await wp.eval(`document.querySelector('[data-tab="dnes"]').click(); true`);
    await wait(400);
    await wp.eval(`(() => { const b = document.getElementById('btn-home-more'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); return true; })()`);
    await wait(700);
    await wp.eval(`(() => { const b = document.getElementById('btn-home-more'); b.click(); setTimeout(() => b.click(), 60); return true; })()`);
    await wait(700);
    const dbl = await wp.eval(`(() => { const g = document.getElementById('bento-grid'); return JSON.stringify({ h: g.style.height, o: g.style.overflow, tr: g.style.gridTemplateRows, c: g.classList.contains('more-closing'), collapsed: g.classList.contains('tiles-collapsed'), exp: document.getElementById('btn-home-more').getAttribute('aria-expanded') }); })()`).then(JSON.parse);
    check('Home: quick Less then More ends expanded with no stuck inline styles', !dbl.collapsed && dbl.exp === 'true' && !dbl.h && !dbl.o && !dbl.tr && !dbl.c, J(dbl));
    await wp.c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await wp.eval(`document.querySelector('[data-tab="trening"]').click(); window.scrollTo(0, 100000); true`);
    await wait(500);
    const wb = await POS(wp, '#btn-start-cardio');
    await wp.eval(`document.getElementById('btn-tiles-more').click(); true`);
    await wait(900);
    const wa = await POS(wp, '#btn-start-cardio');
    check('Workout: expanding does not scroll the page either', wa.y === wb.y && wa.top === wb.top, J({ wb, wa }));
    await wp.eval(`document.getElementById('btn-tiles-more').click(); true`);
    await wait(500);
    check('localhost web: no page errors', web.errors.length === 0, J(web.errors));

    /* ---------------- localhost, natívna appka ---------------- */
    const nat = await openApp({ name: 'tiles-native', debugPort: 9953, native: true, lang: 'en',
      returns: { 'LocalNotifications.checkPermissions': { display: 'granted' }, 'LocalNotifications.getPending': { notifications: [] }, 'PushNotifications.checkPermissions': { receive: 'granted' } } });
    await nat.p.navigate(LOCAL);
    await nat.p.eval(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); setLang('en'); return true; })()`);
    await goWorkout(nat.p);
    s = await STATE(nat.p);
    const isNative = await nat.p.eval(`isNativeApp()`);
    check('native app on localhost: recognised as native', isNative === true, J(isNative));
    check('native app on localhost: More button never shown, all tiles visible', s.host === 'localhost' && !s.moreVisible && !s.collapsed && s.library && s.fullbody && s.programs, J(s));
    await goHome(nat.p);
    const nh = await HOME(nat.p);
    check('native app Home: More never shown, all tiles visible', !nh.moreVisible && !nh.collapsed && nh.second.every(Boolean), J(nh));
    check('native app: no page errors', nat.errors.length === 0, J(nat.errors));
  } catch (e) {
    check('test completes', false, String(e && e.stack || e));
  } finally {
    closeAll();
    server.close();
    console.log(`\n${t.pass} passed, ${t.fail} failed`);
    process.exit(t.fail ? 1 : 0);
  }
})();
