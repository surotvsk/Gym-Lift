'use strict';
/* Rozhranie (v161+): Nastavenia ako zoznam + stránky, tlačidlo 🔥 s ikonou a krátkym popisom bez bubliny, zapnutie
   Community s rozbaľovacími pravidlami, karta aktívneho cviku bez čierneho tlačidla a bez povzbudzujúcich hlášok. V skutočnom
   headless Chrome, bez účtov; Community má neexistujúci server, takže sa nič nenačíta zo siete, no obrazovky Community sa vykreslia.

     GQ_TEST_PORT=8190 GQ_DEBUG_PORT=9890 GQ_SCREENSHOTS=0 node tests/app/ui-design.js

   Časti:
     1  odstránené: žiadny prepínač variantov, atribút data-ui-*, kľúč v localStorage, ?ui=, bublina 🔥, hlášky, kľúče v.* / ui.*
     2  Nastavenia: zoznam (6 riadkov + Pripomienky + Zavrieť), každý ovládací prvok je na svojej stránke a nikde inde, funkcie
        ovládačov (téma, cieľ, zvuk, námaha, jazyk), Späť / Esc / Android Späť, vždy začiatok na zozname, hlboké odkazy (cieľ,
        dlaždica Nastavenia, Pripomienky → Späť), názov strany sa pri zmene jazyka preloží, čakajúca aktualizácia je v zozname,
        Health Connect a hodinky na stránke Všeobecné, šírka 320 px v en/fr/ar
     3  tlačidlo 🔥: ikona namiesto emoji, stavy vypnuté / naplánované / zapnuté, popis v jednom riadku v 6 jazykoch, žiadna bublina,
        ilustrácia v návode ostáva s emoji
     4  aktívny cvik: Zmeniť cvik ako text, stav ako bodka, vyplnené polia, hotová séria s lištou
     5  žiadne povzbudzujúce hlášky: bez funkcií, súhrn sérií bez vety, výsledok tréningu a profil bez textu
     6  zapnutie Community / Správ: jedna veta + rozbaľovacie pravidlá, 44 px tlačidlá, 6 jazykov, šírka 320 px
     7  preklady: kľúče nového vzhľadu sú v šiestich jazykoch s rovnakými {zástupnými} znakmi, verifyI18n bez chýb */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Browser } = require('../sync/lib');

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8190;
const DEBUG = Number(process.env.GQ_DEBUG_PORT) || 9890;
const BASE = 'http://localhost:' + PORT + '/';
fs.mkdirSync(process.env.GQ_WORK || os.tmpdir(), { recursive: true });
const WORK = fs.mkdtempSync(path.join(process.env.GQ_WORK || os.tmpdir(), 'gq-ui-design-'));
const J = JSON.stringify;
const LANGS = ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + String(typeof info === 'string' ? info : J(info)).slice(0, 900) : '')); }
}

/* Prvé spustenie: zavrie úvodné okno, vypne tutoriál, nastaví angličtinu. */
const PREP = `(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); setLang('en');
  localStorage.setItem('gymquest_tutorial', '{"v":1,"status":"done","at":0}'); return true; })()`;
const DISMISS = `(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); return true; })()`;
/* Rozbehnutý tréning s jednou hotovou sériou. */
const START_WORKOUT = `(() => {
  state.plans['uitest'] = { id: 'uitest', builtin: false, customName: 'UI test', location: null,
    exercises: [{ id: 'bench-press', name: 'Bench', sets: 3, reps: 5, weight: 100 }, { id: 'back-squat', name: 'Squat', sets: 3, reps: 5, weight: 80 }] };
  if (!state.planOrder.includes('uitest')) state.planOrder.push('uitest');
  selectedPlan = 'uitest'; saveState(); switchTab('trening'); getSession() || startSelectedWorkout(); renderTrening();
  document.querySelector('#exercise-list .exercise .set-btn').click(); return true; })()`;

/* Ovládacie prvky Nastavení podľa stránky (zoznam = ''). Každý musí byť viditeľný len tam. */
const PAGE_CONTROLS = {
  '': ['#btn-settings-reminders', '#settings-index [data-sp-go="general"]', '#settings-index [data-sp-go="workout"]', '#settings-index [data-sp-go="backup"]',
    '#settings-index [data-sp-go="community"]', '#settings-index [data-sp-go="help"]', '#settings-index [data-sp-go="more"]', '#btn-settings-close'],
  general: ['#btn-change-lang', '#theme-chips [data-theme-choice="light"]', '#theme-chips [data-theme-choice="dark"]', '#theme-chips [data-theme-choice="auto"]', '#settings-goal-chips .goal-chip'],
  workout: ['#btn-rest-sound', '#btn-test-sound', '#btn-auto-rest', '#btn-show-suggestions', '#effort-chips [data-effort="off"]', '#effort-chips [data-effort="rpe"]', '#effort-chips [data-effort="rir"]'],
  backup: ['#btn-cloud-backup', '#btn-backup-now'],
  community: ['#btn-community-settings'],
  help: ['#btn-tour-help', '#btn-support-bug', '#btn-support-feedback'],
  more: ['#btn-export', '#btn-import', '#btn-csv', '#btn-load-demo', '#btn-reset-data', '#btn-check-update'],
};

(async () => {
  const cfg = path.join(WORK, 'community-config.js');
  fs.writeFileSync(cfg, "window.GYMQUEST_COMMUNITY = { supabaseUrl: 'http://127.0.0.1:1', supabaseAnonKey: 'x' };\n");
  process.env.GQ_COMMUNITY_CONFIG = cfg;
  process.env.GQ_SCREENSHOTS = '0';
  const server = await startServer(PORT, { new: REPO });
  const b = new Browser('uid-' + Date.now().toString(36), DEBUG, path.join(WORK, 'profiles'));
  const p = await b.launch();
  const logs = [];
  await p.c.send('Log.enable');
  p.c.on('Log.entryAdded', (e) => { if (e.entry.level === 'error' && !/favicon|127\.0\.0\.1:1/.test((e.entry.url || '') + e.entry.text)) logs.push(e.entry.text); });
  try {
    const ev = (expr) => p.eval(expr);
    const view = (w, h) => p.c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h || 844, deviceScaleFactor: 1, mobile: true });
    const key = async (k, code, vk) => {
      await p.c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk });
      await p.c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
      await wait(80);
    };
    await view(390);
    await p.navigate(BASE + '?ui=settings:c,flame:b,optin:c,card:b,copy:b');   // starý parameter sa už nepoužíva
    await ev(PREP);
    await p.reload();
    await ev(DISMISS);

    console.log('== 1 removed: switcher, attributes, storage key, tooltip, cheer lines');
    check('no data-ui-* attribute on <html> even with the old ?ui= query, the query is left alone', await ev(`!Array.from(document.documentElement.attributes).some((a) => /^data-ui/.test(a.name))`) && (await ev(`location.search`)).includes('ui='));
    check('no gymquest_ui_variants key in localStorage', await ev(`localStorage.getItem('gymquest_ui_variants') === null`));
    check('no picker element and no variant functions or constants', await ev(`!document.getElementById('ui-var-btn') && !document.getElementById('ui-var-panel') && !document.querySelector('.uiv-btn, .uiv-panel')
      && ['uiVariant', 'uiT', 'uiVariantsGate', 'uiVariantsInit', 'UI_VARIANT_AXES', 'UIV_I18N'].every((n) => typeof window[n] === 'undefined' && !(n in window))`));
    check('the <head> scripts no longer mention the variants key', await ev(`!Array.from(document.head.querySelectorAll('script')).some((s) => /gymquest_ui_variants|data-ui-/.test(s.textContent))`));
    check('cheer functions and lists are gone', await ev(`['randomSetMessage', 'randomEncouragement', 'motivationText', 'SET_MESSAGES', 'ENCOURAGEMENT', 'MOTIVATION', 'MOTIVATION_LONG'].every((n) => !(n in window))`));
    check('flame tooltip functions are gone', await ev(`['flameTipPick', 'flameTipAllowed', 'flameTipPlace', 'flameTipHide', 'flameTipDismiss', 'renderFlameTip', 'FLAME_TIP_KEY'].every((n) => !(n in window))`));
    check('no v.* / ui.* / trening.flameTip / trening.setsHint keys remain in any language', await ev(`Object.keys(I18N).every((l) => Object.keys(I18N[l]).every((k) => !/^(v|ui)\\./.test(k)) && !('trening.flameTip' in I18N[l]) && !('trening.setsHint' in I18N[l]))`));

    console.log('== 2 Settings: index + pages');
    const vis = (sel) => `(() => { const e = document.querySelector(${J(sel)}); return !!e && !e.closest('[hidden]') && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; })()`;
    /* Dosiahnuteľnosť: viditeľný, aspoň 24 px a nič ho neprekrýva (po posunutí do stredu). */
    const reach = (sel) => ev(`(() => {
      const el = document.querySelector(${J(sel)});
      if (!el) return 'missing';
      const cs = getComputedStyle(el);
      if (el.closest('[hidden]') || cs.display === 'none' || cs.visibility === 'hidden' || !el.getClientRects().length) return 'hidden';
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) return 'small ' + Math.round(r.width) + 'x' + Math.round(r.height);
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit && (hit === el || el.contains(hit)) ? 'ok' : 'covered by ' + (hit ? (hit.id || hit.className || hit.tagName) : 'nothing');
    })()`);
    const openSet = async (page) => {
      await ev(`(document.getElementById('modal-settings').hidden = true, setThemePref('dark'), state.settings.restSound = true, saveState(), openSettings(), ${page ? `settingsPagesShow(${J(page)}), ` : ''}true)`);
      await wait(150);
    };
    const pageState = () => ev(`document.querySelector('#modal-settings .modal').dataset.setPage || ''`);

    await openSet('');
    const idx = await ev(`(() => ({ rows: document.querySelectorAll('#settings-index [data-sp-go]').length, h3: !!document.querySelector('#modal-settings .modal > h3').getClientRects().length,
      head: document.getElementById('settings-pagehead').getClientRects().length > 0, page: document.querySelector('#modal-settings .modal').dataset.setPage || '',
      groups: Array.from(document.querySelectorAll('#modal-settings .modal > .set-group')).filter((e) => e.getClientRects().length).length }))()`);
    check('Settings open as an index: title, 6 rows, no Back row, no group visible', idx.rows === 6 && idx.h3 && !idx.head && idx.page === '' && idx.groups === 0, idx);
    check('index rows are the six pages in order', J(await ev(`Array.from(document.querySelectorAll('#settings-index [data-sp-go]')).map((e) => e.dataset.spGo)`)) === J(['general', 'workout', 'backup', 'community', 'help', 'more']));
    check('the Reminders block is on the index', await ev(vis('#btn-settings-reminders')));

    for (const page of Object.keys(PAGE_CONTROLS)) {
      await openSet(page);
      const bad = [];
      for (const sel of PAGE_CONTROLS[page]) { const r = await reach(sel); if (r !== 'ok') bad.push(sel + ': ' + r); }
      check((page || 'index') + ': ' + PAGE_CONTROLS[page].length + ' controls are reachable (visible, ≥ 24 px, not covered)', bad.length === 0, bad);
      const leak = [];
      for (const other of Object.keys(PAGE_CONTROLS)) {
        if (other === page) continue;
        for (const sel of PAGE_CONTROLS[other]) if (sel !== '#btn-settings-close' && (await ev(vis(sel)))) leak.push(sel);
      }
      check((page || 'index') + ': controls of other pages are not shown here', leak.length === 0, leak);
      if (page) {
        const h = await ev(`(() => { const hd = document.getElementById('settings-pagehead'), bk = document.getElementById('settings-back'), br = bk.getBoundingClientRect();
          return { head: hd.getClientRects().length > 0, back: Math.round(br.width) + 'x' + Math.round(br.height), aria: bk.getAttribute('aria-label'), title: document.getElementById('settings-page-title').textContent,
            h3: document.querySelector('#modal-settings .modal > h3').getClientRects().length > 0, close: ${vis('#btn-settings-close')} }; })()`);
        const want = await ev(`t(document.querySelector('#settings-index [data-sp-go="${page}"] [data-i18n]').dataset.i18n)`);
        check(page + ': Back row with a 44 px button, the page title, Close; the Settings title is replaced', h.head && h.back === '44x44' && h.aria === (await ev(`t('community2.back')`)) && h.title === want && !h.h3 && h.close, h);
      }
    }

    /* Žiadny ovládací prvok nezostal bez stránky: zjednotenie viditeľných prvkov všetkých strán pokrýva všetky prvky v Nastaveniach. */
    await ev(`['health-setting', 'wear-setting', 'btn-sync-resolve', 'btn-sync-link', 'google-account-row', 'signout-row', 'btn-remove-demo', 'sound-length', 'app-update-block'].forEach((id) => { const e = document.getElementById(id); if (e) e.hidden = false; })`);
    const cover = await ev(`(() => {
      const modal = document.querySelector('#modal-settings .modal');
      const all = Array.from(modal.querySelectorAll('button, a[href], input, select, summary')).filter((e) => !e.closest('[hidden]') && e.id !== 'file-import' && !e.matches('#settings-more > summary'));
      const seen = new Set(); const pages = ['', 'general', 'workout', 'backup', 'community', 'help', 'more'];
      for (const pg of pages) { settingsPagesShow(pg); all.forEach((e) => { if (e.getClientRects().length) seen.add(e); }); }
      const multi = {};
      for (const e of all) { let n = 0; for (const pg of pages) { settingsPagesShow(pg); if (e.getClientRects().length) n++; } if (n > 1 && e.id !== 'btn-settings-close' && e.id !== 'settings-back') multi[e.id || e.className] = n; }
      settingsPagesShow('');
      return { total: all.length, missing: all.filter((e) => !seen.has(e)).map((e) => e.id || e.className || e.tagName), multi };
    })()`);
    check('every control inside Settings (' + cover.total + ', conditional ones unhidden) is shown on some page', cover.missing.length === 0 && cover.total > 40, cover);
    check('each control is on exactly one page (Close/Back and the update block excepted)', Object.keys(cover.multi).filter((k) => !/^(btn-check-update|btn-settings-update)$/.test(k)).length === 0, cover.multi);
    await openSet('more');
    check('the More page is always expanded: the tools are open and the collapse row is not shown', await ev(`document.getElementById('settings-more').open === true && !document.querySelector('#settings-more > summary').getClientRects().length && ${vis('#btn-export')}`));
    check('Health Connect and the watch group are on the General page, not on the index', await (async () => {
      const unhide = `(['health-setting', 'wear-setting'].forEach((id) => { document.getElementById(id).hidden = false; }), true)`;
      await openSet('general');
      await ev(unhide);
      const g = (await ev(vis('#health-setting'))) && (await ev(vis('#wear-setting')));
      await openSet('');
      await ev(unhide);
      return g && !(await ev(vis('#health-setting'))) && !(await ev(vis('#wear-setting')));
    })());
    await ev(`['health-setting', 'wear-setting', 'btn-sync-resolve', 'btn-sync-link', 'google-account-row', 'signout-row', 'btn-remove-demo'].forEach((id) => { const e = document.getElementById(id); if (e) e.hidden = true; })`);

    /* funkcie ovládačov */
    const GOAL0 = await ev(`weeklyGoal()`);
    const click = async (page, sel) => { await openSet(page); await reach(sel); await ev(`(document.querySelector(${J(sel)}).click(), true)`); await wait(60); };
    await click('general', '#theme-chips [data-theme-choice="light"]');
    check('theme chip "Light" sets html[data-theme] and the device key', await ev(`document.documentElement.dataset.theme === 'light' && localStorage.getItem('gymquest_theme') === 'light'`));
    await click('general', '#theme-chips [data-theme-choice="dark"]');
    check('theme chip "Dark" is pressed afterwards', await ev(`document.documentElement.dataset.theme === 'dark' && document.querySelector('#theme-chips [data-theme-choice="dark"]').getAttribute('aria-checked') === 'true'`));
    await click('general', '#settings-goal-chips .goal-chip:nth-child(5)');
    check('goal chip 5 saves the weekly goal and the readout', (await ev(`weeklyGoal()`)) === 5 && (await ev(`document.getElementById('settings-goal-value').textContent`)) === '5');
    check('goal chips are one 7-cell row', (await ev(`getComputedStyle(document.getElementById('settings-goal-chips')).gridTemplateColumns.split(' ').length`)) === 7);
    await click('general', '#settings-goal-chips .goal-chip:nth-child(' + GOAL0 + ')');
    for (const [id, fn] of [['btn-rest-sound', 'restSoundOn'], ['btn-auto-rest', 'autoRestOn'], ['btn-show-suggestions', 'suggestionsOn']]) {
      const before = await ev(`${fn}()`);
      await click('workout', '#' + id);
      const after = await ev(`({ on: ${fn}(), aria: document.getElementById(${J(id)}).getAttribute('aria-checked') })`);
      check('#' + id + ' toggles the setting and aria-checked', after.on === !before && after.aria === String(!before), after);
      await click('workout', '#' + id);
    }
    await click('workout', '#effort-chips [data-effort="rpe"]');
    const helps = await ev(`['off', 'rpe', 'rir'].map((m) => !document.getElementById('effort-help-' + m).hidden)`);
    check('effort RPE is saved and only the RPE explanation is shown', (await ev(`effortMode()`)) === 'rpe' && J(helps) === '[false,true,false]', helps);
    await click('workout', '#effort-chips [data-effort="off"]');
    check('effort Off is saved and its explanation is shown', (await ev(`effortMode()`)) === 'off' && (await ev(`!document.getElementById('effort-help-off').hidden`)));
    await click('general', '#btn-change-lang');
    check('#btn-change-lang opens the language picker (above Settings)', await ev(`!document.getElementById('modal-lang').hidden`));
    await key('Escape', 'Escape', 27);
    check('Escape closes the picker first and leaves Settings on its General page', await ev(`document.getElementById('modal-lang').hidden`) && (await pageState()) === 'general' && await ev(`!document.getElementById('modal-settings').hidden`));

    /* Späť, Escape, Android Späť */
    await openSet('workout');
    await ev(`(document.getElementById('settings-back').click(), true)`);
    check('Back returns to the index and focuses the row that was open', (await pageState()) === '' && await ev(`document.activeElement && document.activeElement.dataset.spGo === 'workout'`));
    await openSet('backup');
    await key('Escape', 'Escape', 27);
    check('Escape on a page returns to the index and keeps Settings open', (await pageState()) === '' && await ev(`!document.getElementById('modal-settings').hidden`));
    await key('Escape', 'Escape', 27);
    check('Escape on the index changes nothing (Close is the way out)', (await pageState()) === '' && await ev(`!document.getElementById('modal-settings').hidden`));
    await openSet('help');
    check('Android Back on a page goes to the index (view), Settings stay open', (await ev(`nativeBack()`)) === 'view' && (await pageState()) === '' && await ev(`!document.getElementById('modal-settings').hidden`));
    check('Android Back on the index closes Settings', (await ev(`nativeBack()`)) === 'closed' && await ev(`document.getElementById('modal-settings').hidden`));
    await openSet('more');
    await ev(`(document.getElementById('modal-settings').hidden = true, true)`);
    await ev(`(openSettings(), true)`);
    check('closing from a page and reopening always starts at the index', (await pageState()) === '' && await ev(vis('#settings-index')));
    await ev(`(document.getElementById('btn-settings-close').click(), true)`);

    /* hlboké odkazy */
    await ev(`(switchTab('dnes'), true)`);
    await ev(`(document.querySelector('#bt-settings').click(), true)`);
    check('Today → Settings tile opens the index', (await pageState()) === '' && await ev(`!document.getElementById('modal-settings').hidden && ${vis('#settings-index')}`));
    await ev(`(settingsPagesShow('community'), bentoGo('goal'), true)`);
    await wait(100);
    const goal = await ev(`(() => { const g = document.getElementById('settings-goal-chips'), r = g.getBoundingClientRect();
      return { page: document.querySelector('#modal-settings .modal').dataset.setPage, vis: g.getClientRects().length > 0, inView: r.top >= 0 && r.bottom <= innerHeight }; })()`);
    check('bentoGo("goal") (You → goal) opens the General page with the goal chips in view', goal.page === 'general' && goal.vis && goal.inView, goal);
    await ev(`(document.getElementById('btn-settings-close').click(), switchTab('ty'), true)`);
    await ev(`(document.querySelector('#ty-settings, #screen-ty [data-go="settings"]').click(), true)`);
    check('You → Settings opens the index', (await pageState()) === '' && await ev(`!document.getElementById('modal-settings').hidden`));
    await ev(`(document.querySelector('#settings-index [data-sp-go="help"]').click(), document.getElementById('btn-tour-help').click(), true)`);
    await wait(100);
    check('Help page → tour button closes Settings (tourHelpShow) and the next open is the index again', await ev(`document.getElementById('modal-settings').hidden`) && (await ev(`(closeTour && tourOpen() && closeTour('skipped'), openSettings(), true)`)) && (await pageState()) === '');
    await ev(`(document.querySelector('#settings-index [data-sp-go="community"]').click(), document.getElementById('btn-community-settings').click(), true)`);
    check('Community page → Community button closes Settings and opens the Community tab', await ev(`document.getElementById('modal-settings').hidden && activeTab === 'komunita'`));
    await ev(`(switchTab('dnes'), openSettings(), true)`);
    await ev(`(document.getElementById('btn-settings-reminders').click(), true)`);
    await wait(150);
    check('Reminders row opens the reminders sheet above Settings', await ev(`remindersSheetOpen() && !document.getElementById('modal-settings').hidden`));
    await ev(`(document.getElementById('btn-reminders-close').click(), true)`);
    check('Back from Reminders returns to the Settings index', await ev(`!remindersSheetOpen() && !document.getElementById('modal-settings').hidden && ${vis('#settings-index')}`) && (await pageState()) === '');

    /* jazyky: názov strany sa preloží; zoznam riadkov nie je kľúč */
    await openSet('workout');
    const langRes = [];
    for (const lang of LANGS) {
      await ev(`(setLang(${J(lang)}), true)`);
      const r = await ev(`(() => ({ title: document.getElementById('settings-page-title').textContent, want: t('tab.trening'), rows: Array.from(document.querySelectorAll('#settings-index .sp-row')).map((e) => e.textContent.trim()),
        dir: document.documentElement.dir, back: document.getElementById('settings-back').getAttribute('aria-label'), wantBack: t('community2.back') }))()`);
      if (r.title !== r.want || r.rows.some((x) => !x || /^[a-z]+\.[a-zA-Z.]+$/.test(x)) || r.back !== r.wantBack || (lang === 'ar') !== (r.dir === 'rtl')) langRes.push(lang + ' ' + J(r));
    }
    check('the page title, the index rows and the Back label follow the language (all 6; ar = RTL)', langRes.length === 0, langRes);
    await ev(`(setLang('en'), true)`);

    /* čakajúca aktualizácia je vidieť v zozname */
    await openSet('');
    const upd = async (ready) => {
      await ev(`(swUpdateReady = ${ready}, renderAppUpdateSetting(), settingsPagesShow(''), true)`);
      return ev(`({ block: ${vis('#app-update-block')}, btn: ${vis('#btn-settings-update')}, check: ${vis('#btn-check-update')} })`);
    };
    let u = await upd(false);
    check('no update pending: the update block is not on the index', !u.block, u);
    u = await upd(true);
    check('update pending: the block and "Update" are on the index, not hidden in a page', u.block && u.btn && !u.check, u);
    check('update pending: the "Update" button is reachable on the index and ≥ 44 px', (await reach('#btn-settings-update')) === 'ok' && (await ev(`document.getElementById('btn-settings-update').getBoundingClientRect().height`)) >= 44);
    await ev(`(settingsPagesShow('more'), true)`);
    check('update pending: the block is on the More page too', await ev(vis('#app-update-block')));
    await ev(`(swUpdateReady = false, renderAppUpdateSetting(), settingsPagesShow('more'), true)`);
    check('no update: the block (version, Check) stays on the More page', await ev(`${vis('#app-update-block')} && ${vis('#btn-check-update')}`));
    await ev(`(settingsPagesShow(''), document.getElementById('modal-settings').hidden = true, true)`);

    /* 320 px: nič nepretečie */
    for (const lang of ['en', 'fr', 'ar']) {
      await view(320);
      await ev(`(setLang(${J(lang)}), true)`);
      const over = [];
      for (const page of ['', 'general', 'workout', 'backup', 'community', 'help', 'more']) {
        await openSet(page);
        const w = await ev(`(() => { const m = document.querySelector('#modal-settings .modal'); const bad = Array.from(m.querySelectorAll('*')).filter((e) => { const cs = getComputedStyle(e); if (cs.display === 'none' || e.closest('[hidden]') || e.getClientRects().length === 0) return false; const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => e.id || e.className || e.tagName).slice(0, 4); return { sw: m.scrollWidth, cw: m.clientWidth, bad }; })()`);
        if (w.sw > w.cw + 1 || w.bad.length) over.push((page || 'index') + ' ' + J(w));
      }
      check('@320 ' + lang + ': nothing overflows the sheet horizontally (index and all 6 pages)', over.length === 0, over);
    }
    await ev(`(setLang('en'), document.getElementById('modal-settings').hidden = true, true)`);
    await view(390);

    console.log('== 3 failure flame button and caption');
    await ev(`(localStorage.removeItem('gymquest_flame_tip_seen'), true)`);
    await ev(START_WORKOUT);
    await wait(900);
    check('no tooltip element appears after the first set is marked, and no tip key is written', await ev(`!document.getElementById('flame-tip') && localStorage.getItem('gymquest_flame_tip_seen') === null`));
    const flame = await ev(`(() => { const list = document.getElementById('exercise-list'); const btn = list.querySelector('.set-item:not(.drop-item) .set-fail'); const cs = getComputedStyle(btn);
      const hint = document.querySelector('.failure-hint'); const hr = hint.getBoundingClientRect();
      const tour = tourIllusSets(); document.body.appendChild(tour); const tb = tour.querySelector('.set-fail'); const tcs = getComputedStyle(tb);
      const tourInfo = { text: tb.textContent, fs: tcs.fontSize, before: getComputedStyle(tb, '::before').content }; tour.remove();
      const rows = Array.from(list.querySelectorAll('.set-item:not(.drop-item) .set-fail')); const first = rows[0];
      const off = rows.find((r) => !r.classList.contains('active') && !r.classList.contains('planned')) || first;
      const offS = getComputedStyle(off); const offRing = offS.borderTopWidth + ' ' + offS.borderTopStyle;
      const heads = list.querySelector('.set-heads');
      first.classList.add('planned'); const planned = getComputedStyle(first).borderTopStyle; first.classList.remove('planned');
      first.style.transition = 'none'; first.classList.add('active'); const onBg = getComputedStyle(first).backgroundColor; const onBefore = getComputedStyle(first, '::before').opacity; first.classList.remove('active');
      const br = btn.getBoundingClientRect();
      return { text: btn.textContent, fs: cs.fontSize, before: getComputedStyle(btn, '::before').content, mask: getComputedStyle(btn, '::before').webkitMaskImage || getComputedStyle(btn, '::before').maskImage,
        offRing, planned, onBg, onBefore, w: Math.round(br.width), h: Math.round(br.height), caps: heads.querySelectorAll('.set-cap').length,
        hintShown: getComputedStyle(hint).display !== 'none', hintText: hint.textContent, hintH: Math.round(hr.height), hintIcon: getComputedStyle(hint, '::before').content, tourInfo,
        aria: btn.getAttribute('aria-pressed'), label: btn.getAttribute('aria-label') }; })()`);
    check('the button draws an icon (font-size 0, masked ::before) and keeps its emoji text in the DOM', flame.fs === '0px' && flame.before === '""' && /svg/.test(flame.mask) && flame.text === '🔥', flame);
    check('off = visible 2px ring, planned = dashed ring, on = filled with the on-colour', /^2px solid/.test(flame.offRing) && flame.planned === 'dashed' && flame.onBg !== 'rgba(0, 0, 0, 0)' && flame.onBefore === '1', flame);
    check('the button keeps its touch size (≥ 40 × 44), aria-pressed and the accessible label', flame.w >= 40 && flame.h >= 44 && flame.aria === 'false' && !!flame.label, flame);
    check('no extra "Fail" heading cell (only Weight and Reps)', flame.caps === 2, flame.caps);
    check('the caption is one short line with a small flame icon', flame.hintShown && flame.hintIcon === '""' && flame.hintH <= 20 && flame.hintText === (await ev(`t('trening.failureHint')`)) && !/🔥/.test(flame.hintText), flame);
    check('the tour illustration keeps the 🔥 text at its normal size', flame.tourInfo.text === '🔥' && flame.tourInfo.fs !== '0px' && flame.tourInfo.before === 'none', flame.tourInfo);
    await ev(`(document.querySelector('#exercise-list .set-item:not(.drop-item) .set-fail').click(), true)`);
    await wait(150);
    check('tapping the button marks the set as failure (aria-pressed, active) and still no tooltip', await ev(`(() => { const b = document.querySelector('#exercise-list .set-item:not(.drop-item) .set-fail'); return b.classList.contains('active') && b.getAttribute('aria-pressed') === 'true' && !document.getElementById('flame-tip'); })()`));
    const hints = [];
    for (const lang of LANGS) {
      const r = await ev(`(setLang(${J(lang)}), (() => { const h = document.querySelector('.failure-hint'); return { text: h.textContent, want: t('trening.failureHint'), en: I18N.en['trening.failureHint'], h: Math.round(h.getBoundingClientRect().height), dir: getComputedStyle(h).direction }; })())`);
      if (r.text !== r.want || !r.text || /^trening\./.test(r.text) || /🔥/.test(r.text) || (lang !== 'en' && r.text === r.en) || (lang === 'ar') !== (r.dir === 'rtl')) hints.push(lang + ' ' + J(r));
    }
    check('the caption is translated in all six languages (ar = RTL), without the emoji', hints.length === 0, hints);
    await view(320);
    await ev(`(setLang('en'), true)`);
    check('@320 the caption stays inside the screen', await ev(`(() => { const r = document.querySelector('.failure-hint').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()`));
    await view(390);

    console.log('== 4 active exercise card');
    const card = await ev(`(() => { const ex = document.querySelector('#exercise-list .exercise:not(.tour-ex)'); const sw = ex.querySelector('.exercise-swap'); const scs = getComputedStyle(sw);
      const st = ex.querySelector('.ex-state'); const stcs = getComputedStyle(st); const inp = ex.querySelector('input.set-weight, input.set-reps'); const ics = getComputedStyle(inp);
      const done = ex.querySelector('.set-item.set-done'); const dcs = done && getComputedStyle(done);
      return { swBg: scs.backgroundColor, swLine: scs.textDecorationLine, swH: Math.round(sw.getBoundingClientRect().height), stBorder: stcs.borderTopWidth, stDot: getComputedStyle(st, '::before').content,
        inBorder: ics.borderTopWidth, inBg: ics.backgroundColor, done: dcs && { bar: dcs.borderInlineStartWidth, style: dcs.borderInlineStartStyle }, cap: getComputedStyle(ex.querySelector('.set-heads .set-cap')).fontSize }; })()`);
    check('"Change exercise" is an underlined text button (transparent, ≥ 44 px), not a pill', card.swBg === 'rgba(0, 0, 0, 0)' && card.swLine.includes('underline') && card.swH >= 44, card);
    check('the state is a dot + text without an outline', card.stBorder === '0px' && card.stDot === '""', card);
    check('weight and reps inputs are filled (no 2px outline)', card.inBorder === '0px' && card.inBg !== 'rgba(0, 0, 0, 0)', card);
    check('a done set row has a 3px bar at its start', !!card.done && card.done.bar === '3px' && card.done.style === 'solid', card.done);
    check('column captions are 11px', card.cap === '11px', card.cap);

    console.log('== 5 no cheerleading');
    const sum = await ev(`document.getElementById('summary-bar').innerHTML`);
    check('session summary is "Sets: <b>done/total</b>" with no sentence', /^Sets: <b>1\/\d+<\/b>$/.test(sum), sum);
    await ev(`(lastXP = 10, lastUnlocked = [], showResultModal(), true)`);
    check('the finish dialog has no encouragement text (#result-msg exists, hidden and empty)', await ev(`(() => { const e = document.getElementById('result-msg'); return !!e && e.hidden && e.textContent === '' && e.getClientRects().length === 0; })()`));
    await ev(`(document.getElementById('modal-result').hidden = true, true)`);
    await ev(`(state.activeSession = null, switchTab('ty'), renderAll(), true)`);
    check('You: no motivational line when the profile has no bio (#motivation-text exists, hidden and empty)', await ev(`(() => { const e = document.getElementById('motivation-text'); return !!e && e.hidden && e.textContent === '' && e.getClientRects().length === 0; })()`));
    await ev(`(switchTab('dnes'), true)`);

    console.log('== 6 Community / Messages opt-in');
    await view(390);
    await ev(`(setLang('en'), true)`);
    const openIntro = async (mode, lang) => {
      await ev(`(setLang(${J(lang || 'en')}), ${mode === 'messages' ? 'openMessagesTab()' : `communityMode = 'community', communityView = 'feed', switchTab('komunita')`}, true)`);
      await wait(150);
    };
    const introInfo = () => ev(`(() => { const body = document.getElementById('community-body'); const card = body.querySelector('.card');
      const txt = (e) => e ? e.textContent : null; const more = card.querySelector('.optin-more'); const r = (e) => e ? e.getBoundingClientRect() : null;
      const go = card.querySelector('[data-community-action="enable"]'), cancel = card.querySelector('[data-community-action="close"]');
      return { title: txt(card.querySelector('.card-title')), head: txt(document.querySelector('#community-head h2')), lead: txt(card.querySelector('.optin-lead')), notes: Array.from(card.querySelectorAll(':scope > .card-note')).map(txt),
        badge: !!card.querySelector('.optin-badge svg'),
        more: more ? { tag: more.tagName, open: more.open, summary: txt(more.querySelector('summary')), notes: Array.from(more.querySelectorAll('.card-note')).map(txt), hidden: !more.querySelector('.card-note').checkVisibility() } : null,
        go: go && { text: txt(go), h: Math.round(r(go).height), w: Math.round(r(go).width) }, cancel: cancel && { text: txt(cancel), h: Math.round(r(cancel).height) },
        sw: card.scrollWidth, cw: card.clientWidth, over: Array.from(card.querySelectorAll('*')).filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.right > innerWidth + 1 || b.left < -1); }).map((e) => e.className || e.tagName).slice(0, 4) }; })()`);
    const EN = (k) => ev(`I18N.en[${J(k)}]`);
    const en = { msgs: await EN('bento.messages'), comm: await EN('community.title'), need: await EN('msg.needCommunity'), online: await EN('community.onlineNote'),
      rules: await EN('community.rules'), priv: await EN('community.privacy'), enable: await EN('community.enable'), cancel: await EN('common.cancel'), more: await EN('community.optinMore') };
    for (const mode of ['community', 'messages']) {
      const msgs = mode === 'messages';
      await openIntro(mode);
      let o = await introInfo();
      check(mode + ': title ' + (msgs ? 'Messages' : 'Community') + ', header matches, lead = ' + (msgs ? 'msg.needCommunity' : 'community.onlineNote'), o.title === (msgs ? en.msgs : en.comm) && o.head === o.title && o.lead === (msgs ? en.need : en.online) && o.badge, o);
      check(mode + ': <details> is closed with the summary, the full rules + privacy inside and hidden; no loose paragraphs',
        o.more && o.more.tag === 'DETAILS' && o.more.open === false && o.more.summary === en.more && J(o.more.notes) === J([en.rules, en.priv]) && o.more.hidden === true && o.notes.length === 0, o);
      await ev(`(document.querySelector('.optin-more').open = true, true)`);
      check(mode + ': opening the disclosure shows the rules', (await introInfo()).more.hidden === false);
      o = await introInfo();
      check(mode + ': Enable is a full-width ≥ 44 px button, Cancel a ≥ 44 px text button (same data-community-action)', o.go.text === en.enable && o.go.h >= 44 && o.go.w >= o.cw - 40 && o.cancel.text === en.cancel && o.cancel.h >= 44, o);
    }
    await openIntro('community');
    await ev(`(document.querySelector('[data-community-action="close"]').click(), true)`);
    check('Cancel leaves Community (back to Today) without enabling it', await ev(`activeTab === 'dnes' && !state.settings.communityOptIn`));
    for (const lang of ['sk', 'es', 'pt-BR', 'fr', 'ar']) {
      await openIntro('messages', lang);
      const o = await introInfo();
      const want = await ev(`[I18N[${J(lang)}]['bento.messages'], I18N[${J(lang)}]['msg.needCommunity'], I18N.en['msg.needCommunity'], I18N[${J(lang)}]['community.optinMore']]`);
      check('messages intro in ' + lang + ': Messages title, own msg.needCommunity (not English), translated "rules and privacy"', o.title === want[0] && o.lead === want[1] && want[1] !== want[2] && o.head === want[0] && o.more.summary === want[3] && want[3] !== en.more, { o, want });
    }
    await view(320);
    for (const lang of ['en', 'fr', 'ar', 'pt-BR']) {
      for (const mode of ['community', 'messages']) {
        await openIntro(mode, lang);
        await ev(`(document.querySelector('.optin-more').open = true, true)`);
        const o = await introInfo();
        check(mode + ' @320 ' + lang + ': nothing overflows the card or the screen', o.sw <= o.cw + 1 && !o.over.length, { sw: o.sw, cw: o.cw, over: o.over });
      }
    }
    await ev(`(setLang('en'), switchTab('dnes'), true)`);
    await view(390);

    console.log('== 7 translations');
    const i18n = await ev(`(() => {
      const keys = ['rem.settingsHint', 'theme.hint', 'settings.goalHint', 'settings.restSoundHint', 'settings.autoRestHint', 'settings.effortHint', 'effort.noteOff', 'effort.helpRpe', 'effort.helpRir',
        'settings.showSuggestionsHint', 'community.settingsHint', 'settings.autoBackupHint', 'trening.setsDone', 'trening.failureHint', 'community.optinMore', 'msg.needCommunity', 'effort.noteRpe', 'effort.noteRir',
        'set.general', 'tab.trening', 'set.backup', 'community.title', 'tour.help', 'set.more', 'community2.back'];
      const ph = (s) => (String(s).match(/\\{\\w+\\}|<\\/?b>/g) || []).sort().join('');
      const dict = (l) => Object.assign({}, I18N[l]);
      const missing = [], same = [], placeholders = [], longHints = [];
      for (const l of ${J(LANGS)}) { const d = dict(l);
        for (const k of keys) { if (typeof d[k] !== 'string' || !d[k].trim()) { missing.push(l + ' ' + k); continue; }
          if (l !== 'en' && d[k] === I18N.en[k] && /[a-z]{5}/.test(d[k]) && !/^(RPE|RIR)/.test(d[k]) && !/^Community$/.test(d[k]) && k !== 'set.general') same.push(l + ' ' + k);
          if (ph(d[k]) !== ph(I18N.en[k])) placeholders.push(l + ' ' + k); }
        for (const k of ['rem.settingsHint', 'theme.hint', 'settings.goalHint', 'settings.restSoundHint', 'settings.autoRestHint', 'settings.effortHint', 'effort.noteOff', 'effort.helpRpe', 'effort.helpRir', 'settings.showSuggestionsHint', 'community.settingsHint', 'settings.autoBackupHint'])
          if (d[k] && d[k].length > 70) longHints.push(l + ' ' + k + ' ' + d[k].length); }
      const staticKeys = Array.from(document.querySelectorAll('#modal-settings [data-i18n]')).map((e) => e.dataset.i18n);
      const missingStatic = []; for (const l of ${J(LANGS)}) for (const k of staticKeys) if (typeof I18N[l][k] !== 'string') missingStatic.push(l + ' ' + k);
      const warns = []; const w = console.warn; console.warn = (...a) => warns.push(a.join(' ')); verifyI18n(); console.warn = w;
      return { missing, same, placeholders, longHints, missingStatic: missingStatic.slice(0, 6), warns };
    })()`);
    check('every key of the new design exists in sk, en, es, pt-BR, fr, ar', i18n.missing.length === 0, i18n.missing);
    check('the short copy is translated (not left in English) in every language', i18n.same.length === 0, i18n.same);
    check('{placeholders} and <b> tags match English in every language', i18n.placeholders.length === 0, i18n.placeholders);
    check('settings helper texts stay short (≤ 70 characters) in every language', i18n.longHints.length === 0, i18n.longHints);
    check('every static data-i18n key inside Settings exists in all six languages', i18n.missingStatic.length === 0, i18n.missingStatic);
    check('verifyI18n() reports no missing keys', i18n.warns.length === 0, i18n.warns);
    check('no console errors during the run', logs.length === 0, logs.slice(0, 5));
  } finally {
    b.killHard(true);
    await server.close();
    try { fs.rmSync(WORK, { recursive: true, force: true }); } catch (e) {}
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
