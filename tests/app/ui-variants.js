'use strict';
/* Prepínač variantov rozhrania (len localhost) v skutočnom headless Chrome. Bez účtov; Community má neexistujúci server,
   takže sa nič nenačíta zo siete, no obrazovky Community sa vykreslia.

     GQ_TEST_PORT=8190 GQ_DEBUG_PORT=9890 GQ_SCREENSHOTS=0 node tests/app/ui-variants.js

   Časti (čísla podľa plánu):
     1  brána uiVariantsGate(): tabuľka pravdy (http localhost áno; https localhost = Android, GitHub Pages, natívna appka nie)
     2  skutočná stránka: ?ui=… sa uloží a prežije reload, ?ui=reset ho zmaže, prepínač #ui-var-btn / #ui-var-panel mení atribúty,
        hlavička index.html nastaví atribúty pred prvým vykreslením, copy=b vypne povzbudzovanie a skráti súhrn sérií
     3  iný pôvod (offgate.test, nie localhost) s nasadeným kľúčom: žiadny atribút, žiadny prepínač, žiadne .optin-* prvky
     4  izolácia: kľúč nie je v state, v zálohe (backupPayload), v DEVICE_SETTING_KEYS ani v uloženom state
     5  Nastavenia b/c/d: každý ovládací prvok je dosiahnuteľný (pri c po otvorení svojej stránky) a funguje (téma, cieľ, zvuk, námaha,
        prepínače); b/c/d majú svoj tvar (b: 7-bunkový cieľ, c: zoznam + stránky + Späť, d: dvojstĺpcové dlaždice); variant a sa nemení
        a prepnutie späť na a odstráni pomocné prvky; bez pretečenia šírky v en/fr/ar pri 320 px
     8  mimo brány sú texty ako dnes: statické texty = angličtina, randomSetMessage/randomEncouragement/motivationText
        vrátia neprázdny text zo súčasných zoznamov, updateSummary píše „Sets done: …“
     9  Community zapnutie b/c na karte Community aj Správy (A2: nadpis Správy + msg.needCommunity), šírka 320 px, 6 jazykov
    10  UIV_I18N: každý jazyk má presne anglickú množinu kľúčov, rovnaké {zástupné} znaky, verifyI18n bez chýb */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Browser } = require('../sync/lib');

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8190;
const DEBUG = Number(process.env.GQ_DEBUG_PORT) || 9890;
const BASE = 'http://localhost:' + PORT + '/';
const OFF_HOST = 'offgate.test';
const OFF_BASE = 'http://' + OFF_HOST + ':' + PORT + '/';
fs.mkdirSync(process.env.GQ_WORK || os.tmpdir(), { recursive: true });
const WORK = fs.mkdtempSync(path.join(process.env.GQ_WORK || os.tmpdir(), 'gq-ui-variants-'));
const J = JSON.stringify;
const KEY = 'gymquest_ui_variants';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + (typeof info === 'string' ? info : J(info)) : '')); }
}

/* Prvé spustenie: zavrie úvodné okno, vypne tutoriál, nastaví angličtinu. */
const PREP = `(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); setLang('en');
  localStorage.setItem('gymquest_tutorial', '{"v":1,"status":"done","at":0}'); return true; })()`;
const DISMISS = `(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); return true; })()`;
/* Rozbehnutý tréning s jednou hotovou sériou: súhrn už nie je len nápoveda. */
const START_WORKOUT = `(() => {
  state.plans['uvtest'] = { id: 'uvtest', builtin: false, customName: 'UV test', location: null,
    exercises: [{ id: 'bench-press', name: 'Bench', sets: 3, reps: 5, weight: 100 }, { id: 'back-squat', name: 'Squat', sets: 3, reps: 5, weight: 80 }] };
  if (!state.planOrder.includes('uvtest')) state.planOrder.push('uvtest');
  selectedPlan = 'uvtest'; saveState(); switchTab('trening'); getSession() || startSelectedWorkout(); renderTrening();
  document.querySelector('#exercise-list .exercise .set-btn').click(); return true; })()`;

(async () => {
  const cfg = path.join(WORK, 'community-config.js');
  fs.writeFileSync(cfg, "window.GYMQUEST_COMMUNITY = { supabaseUrl: 'http://127.0.0.1:1', supabaseAnonKey: 'x' };\n");
  process.env.GQ_COMMUNITY_CONFIG = cfg;
  process.env.GQ_SCREENSHOTS = '0';
  const server = await startServer(PORT, { new: REPO });
  const b = new Browser('uiv-' + Date.now().toString(36), DEBUG, path.join(WORK, 'profiles'));
  const p = await b.launch();
  /* Druhý prehliadač: offgate.test ukazuje na náš server, ale nie je to localhost. Považuje sa za zabezpečený pôvod,
     aby sa aplikácia správala ako na webe (zámky, service worker). */
  const b2 = new Browser('uiv-off-' + Date.now().toString(36), DEBUG + 1, path.join(WORK, 'profiles'),
    ['--host-resolver-rules=MAP ' + OFF_HOST + ' 127.0.0.1', '--unsafely-treat-insecure-origin-as-secure=http://' + OFF_HOST + ':' + PORT]);
  let p2 = null;
  try {
    const ev = (expr) => p.eval(expr);
    const view = (w, h) => p.c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h || 844, deviceScaleFactor: 1, mobile: true });
    const attrs = () => ev(`JSON.stringify(Array.from(document.documentElement.attributes).filter((a) => /^data-ui-/.test(a.name)).map((a) => [a.name, a.value]).sort())`);
    const stored = () => ev(`localStorage.getItem(${J(KEY)})`);
    await view(390);
    await p.navigate(BASE);
    await ev(PREP);
    await p.reload();
    await ev(DISMISS);

    console.log('== 1 gate truth table');
    const gate = (proto, host, native) => ev(`uiVariantsGate(${J(proto)}, ${J(host)}, ${native})`);
    check('http://localhost → on', (await gate('http:', 'localhost', false)) === true);
    check('http://127.0.0.1 → on', (await gate('http:', '127.0.0.1', false)) === true);
    check('https://localhost (Android Capacitor) → off', (await gate('https:', 'localhost', false)) === false);
    check('https://surotvsk.github.io (Pages) → off', (await gate('https:', 'surotvsk.github.io', false)) === false);
    check('capacitor://localhost native → off', (await gate('capacitor:', 'localhost', true)) === false);
    check('http://localhost inside the native app → off', (await gate('http:', 'localhost', true)) === false);
    check('http://localhost.evil.test / http://127.0.0.1.evil.test → off', (await gate('http:', 'localhost.evil.test', false)) === false && (await gate('http:', '127.0.0.1.evil.test', false)) === false);
    check('http://192.168.1.5 (LAN) → off', (await gate('http:', '192.168.1.5', false)) === false);
    check('the gate is on for this very test page', (await ev(`uiVariantsOn()`)) === true);

    console.log('== 2 real page: query, storage, picker');
    check('no key and no attribute on a plain start', (await stored()) === null && (await attrs()) === '[]');
    check('uiVariant() is "a" on every axis without attributes', await ev(`Object.keys(UI_VARIANT_AXES).every((a) => uiVariant(a) === 'a')`));
    await p.navigate(BASE + '?ui=settings:c,flame:b');
    await ev(DISMISS);
    check('?ui=settings:c,flame:b sets html[data-ui-settings=c] and [data-ui-flame=b]', (await attrs()) === '[["data-ui-flame","b"],["data-ui-settings","c"]]', await attrs());
    check('the choice is stored under gymquest_ui_variants', (await stored()) === '{"settings":"c","flame":"b"}', await stored());
    check('the query is removed from the address bar', (await ev(`location.search`)) === '');
    check('uiVariant() reads the attributes', (await ev(`uiVariant('settings') + uiVariant('flame') + uiVariant('card')`)) === 'cba');
    check('#ui-var-btn exists, is a slim fixed edge tab', await ev(`(() => { const e = document.getElementById('ui-var-btn'); if (!e) return false; const r = e.getBoundingClientRect(); return getComputedStyle(e).position === 'fixed' && Math.round(r.width) === 18 && Math.round(r.height) === 44; })()`));
    await p.reload();
    await ev(DISMISS);
    check('the choice survives a reload (attributes set before the app starts)', (await attrs()) === '[["data-ui-flame","b"],["data-ui-settings","c"]]', await attrs());
    check('index.html <head> script applies the key before the first paint', await ev(`Array.from(document.head.querySelectorAll('script')).some((s) => s.textContent.includes(${J(KEY)}) && s.textContent.includes('data-ui-'))`));
    check('invalid values and unknown axes in the key are ignored by the head script', await (async () => {
      await ev(`(localStorage.setItem(${J(KEY)}, '{"settings":"z","bogus":"b","flame":"d"}'), true)`);
      await p.reload(); await ev(DISMISS);
      return (await attrs()) === '[["data-ui-flame","d"]]';
    })(), await attrs());

    await ev(`(localStorage.setItem(${J(KEY)}, '{"settings":"c","flame":"b"}'), true)`);
    await p.reload(); await ev(DISMISS);
    const panel = () => ev(`(() => { const e = document.getElementById('ui-var-panel'); return e && { hidden: e.hidden, role: e.getAttribute('role'), rows: e.querySelectorAll('.uiv-row').length, pills: e.querySelectorAll('.uiv-pill').length,
      pressed: Array.from(e.querySelectorAll('.uiv-pill[aria-pressed="true"]')).map((x) => x.dataset.axis + x.dataset.val).sort().join(','), expanded: document.getElementById('ui-var-btn').getAttribute('aria-expanded') }; })()`);
    let pn = await panel();
    check('panel is closed at start, role=dialog, 5 rows with 4+4+3+2+2 pills', pn && pn.hidden === true && pn.role === 'dialog' && pn.rows === 5 && pn.pills === 15 && pn.expanded === 'false', pn);
    await ev(`(document.getElementById('ui-var-btn').click(), true)`);
    pn = await panel();
    check('#ui-var-btn opens the panel; stored choice is shown as pressed pills', pn.hidden === false && pn.expanded === 'true' && pn.pressed === 'carda,copya,flameb,optina,settingsc', pn);
    await ev(`(document.querySelector('.uiv-pill[data-axis="flame"][data-val="d"]').click(), true)`);
    check('a pill sets the attribute, the key and the pressed state', (await ev(`document.documentElement.getAttribute('data-ui-flame')`)) === 'd' && JSON.parse(await stored()).flame === 'd'
      && (await ev(`document.querySelector('.uiv-pill[data-axis="flame"][data-val="d"]').getAttribute('aria-pressed')`)) === 'true'
      && (await ev(`document.querySelector('.uiv-pill[data-axis="flame"][data-val="b"]').getAttribute('aria-pressed')`)) === 'false', await stored());
    await ev(`(document.querySelector('.uiv-pill[data-axis="optin"][data-val="c"]').click(), true)`);
    check('another axis keeps the first choice', (await stored()) === '{"settings":"c","flame":"d","optin":"c"}', await stored());
    await p.c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await p.c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    check('Escape closes the panel', (await panel()).hidden === true);
    await ev(`(document.getElementById('ui-var-btn').click(), true)`);
    await ev(`(document.getElementById('ui-var-reset').click(), true)`);
    check('Reset in the panel clears the key and every attribute', (await stored()) === null && (await attrs()) === '[]', { key: await stored(), a: await attrs() });
    check('Reset leaves the pills on "a"', (await panel()).pressed === 'carda,copya,flamea,optina,settingsa');

    await p.navigate(BASE + '?ui=card:b,copy:b');
    await ev(DISMISS);
    check('?ui=card:b,copy:b stores both axes', (await stored()) === '{"card":"b","copy":"b"}', await stored());
    await p.navigate(BASE + '?ui=reset');
    await ev(DISMISS);
    check('?ui=reset clears the key and the attributes', (await stored()) === null && (await attrs()) === '[]' && (await ev(`location.search`)) === '');
    await p.navigate(BASE + '?ui=nonsense:z,settings:q');
    await ev(DISMISS);
    check('unknown axes / values in ?ui= are ignored', (await attrs()) === '[]' && (await stored()) === null);

    console.log('== 2b copy=b removes cheerleading, keeps counts');
    await ev(START_WORKOUT);
    await wait(150);
    const summaryA = await ev(`document.getElementById('summary-bar').innerHTML`);
    check('copy=a: summary still reads "Sets done: <b>1 of N</b> · <message>"', /^Sets done: <b>1 of \d+<\/b> · \S/.test(summaryA), summaryA);
    await ev(`(document.querySelector('html').setAttribute('data-ui-copy', 'b'), uiVariantsApplied(), true)`);
    await wait(150);
    check('copy=b: randomSetMessage(), randomEncouragement(), motivationText() are empty', await ev(`randomSetMessage() === '' && randomEncouragement() === '' && motivationText() === ''`));
    const summaryB = await ev(`document.getElementById('summary-bar').innerHTML`);
    check('copy=b: summary is "Sets: <b>done/total</b>" with no message', /^Sets: <b>1\/\d+<\/b>$/.test(summaryB), summaryB);
    check('copy=b: a static helper text swaps to its short v.* wording', await ev(`(() => { const el = document.querySelector('[data-i18n="theme.hint"]') || document.querySelector('[data-i18n="rem.settingsHint"]'); return !!el && el.textContent === t('v.' + el.dataset.i18n); })()`));
    await ev(`(document.querySelector('html').removeAttribute('data-ui-copy'), uiVariantsApplied(), true)`);
    await wait(150);
    check('back to copy=a: texts return to today\'s wording', await ev(`randomSetMessage() !== '' && /^Sets done: /.test(document.getElementById('summary-bar').innerHTML)`));
    await ev(`(state.activeSession = null, true)`);

    console.log('== 4 isolation: the choice never enters app data');
    await p.navigate(BASE + '?ui=settings:d,copy:b');
    await ev(DISMISS);
    check('key is present before the isolation checks', (await stored()) === '{"settings":"d","copy":"b"}', await stored());
    check('not in JSON.stringify(state)', await ev(`!/gymquest_ui_variants|data-ui|"settings":"d"/.test(JSON.stringify(state)) && !/ui_variants|uiVariants/i.test(JSON.stringify(state))`));
    check('not in the backup / export payload', await ev(`!/gymquest_ui_variants|uiVariants|ui_variants/i.test(backupPayload())`));
    check('not in DEVICE_SETTING_KEYS / DEVICE_STATE_KEYS', await ev(`!DEVICE_SETTING_KEYS.concat(DEVICE_STATE_KEYS).some((k) => /ui|variant/i.test(k))`));
    check('not inside the saved state key in localStorage', await ev(`!/gymquest_ui_variants|ui_variants/i.test(localStorage.getItem(STORAGE_KEY) || '')`));
    await ev(`(localStorage.removeItem(${J(KEY)}), true)`);

    console.log('== 7 flame variants + tooltip below the button');
    await p.navigate(BASE);
    await ev(DISMISS);
    await ev(START_WORKOUT);
    await ev(`(state.activeSession && document.querySelector('#exercise-list .exercise .set-btn.done') && document.querySelector('#exercise-list .exercise .set-btn.done').click(), true)`);   // prvá séria späť na nehotovú: tip ukazuje na prvé 🔥
    const flameState = async (v) => {
      await ev(`(${v ? `document.documentElement.setAttribute('data-ui-flame', ${J(v)})` : `document.documentElement.removeAttribute('data-ui-flame')`}, localStorage.removeItem('gymquest_flame_tip_seen'), flameTipHide(false), uiVariantsApplied(), true)`);
      await wait(200);
      return ev(`(() => { const list = document.getElementById('exercise-list'); const btn = list.querySelector('.set-item:not(.drop-item) .set-fail'); const cs = getComputedStyle(btn);
        const heads = list.querySelector('.set-heads'); const hint = document.querySelector('.failure-hint'); const tip = document.getElementById('flame-tip');
        const tour = tourIllusSets(); document.body.appendChild(tour); const tb = tour.querySelector('.set-fail'); const tcs = getComputedStyle(tb);
        const tourInfo = { text: tb.textContent, fs: tcs.fontSize, before: getComputedStyle(tb, '::before').content };
        tour.remove();
        const on = list.querySelector('.set-item:not(.drop-item) .set-fail'); on.style.transition = 'none'; on.classList.add('active'); const onBg = getComputedStyle(on).backgroundColor; on.classList.remove('active');
        on.classList.add('planned'); const planned = getComputedStyle(on).borderTopStyle; on.classList.remove('planned');
        const tr = tip && tip.getBoundingClientRect(), br = btn.getBoundingClientRect(), sw = list.querySelector('.exercise-swap'), sr = sw && sw.getBoundingClientRect();
        return { text: btn.textContent, fs: cs.fontSize, ring: cs.borderTopWidth, before: getComputedStyle(btn, '::before').content, onBg, planned,
          caps: heads ? heads.querySelectorAll('.set-cap').length : -1, hintShown: getComputedStyle(hint).display !== 'none', hintText: hint.textContent, tourInfo,
          tip: tip ? { below: tip.classList.contains('below'), top: tr.top, bottom: tr.bottom, left: tr.left, right: tr.right, btnBottom: br.bottom,
            coversSwap: !!sr && tr.left < sr.right && tr.right > sr.left && tr.top < sr.bottom && tr.bottom > sr.top } : null }; })()`);
    };
    const fa = await flameState(null);
    check('7 a: today\'s look (emoji visible, long hint, no extra heading cell)', fa.fs !== '0px' && fa.hintShown && fa.hintText === (await ev(`t('trening.failureHint')`)) && fa.before === 'none' && fa.caps === 2, fa);
    check('7 a: the tooltip sits BELOW the first 🔥 and covers neither it nor "Change exercise"', !!fa.tip && fa.tip.below === true && fa.tip.top >= fa.tip.btnBottom - 1 && fa.tip.coversSwap === false, fa.tip);
    const fb = await flameState('b');
    check('7 b: icon instead of emoji (font-size 0, ::before mask), emoji text kept in the DOM', fb.fs === '0px' && fb.text === '🔥' && fb.before === '""' && fb.ring === '2px', fb);
    check('7 b: on = filled with the on-colour, planned = dashed ring', fb.onBg !== 'rgba(0, 0, 0, 0)' && fb.planned === 'dashed', fb);
    check('7 b: one-line caption from ui.flame.hint, no tooltip', fb.hintShown && fb.hintText === (await ev(`t('ui.flame.hint')`)) && fb.tip === null, fb);
    const fc = await flameState('c');
    check('7 c: paragraph hidden (element stays), "Fail" heading cell next to Weight/Reps, no tooltip', !fc.hintShown && fc.caps === 3 && fc.tip === null, fc);
    check('7 c: same icon button as b (font-size 0, dashed planned)', fc.fs === '0px' && fc.before === '""' && fc.planned === 'dashed', fc);
    const fd = await flameState('d');
    check('7 d: emoji kept (font-size not 0, no ::before), grey when off, lime-ringed when on, dashed planned', fd.fs !== '0px' && fd.before === 'none' && fd.onBg !== 'rgba(0, 0, 0, 0)' && fd.planned === 'dashed', fd);
    check('7 d: short caption without the leading emoji, tooltip kept and below', fd.hintText === (await ev(`t('ui.flame.hint')`)) && !/🔥/.test(fd.hintText) && !!fd.tip && fd.tip.below === true && fd.tip.coversSwap === false, fd);
    for (const [v, f] of [['b', fb], ['c', fc], ['d', fd]]) {
      check('7 ' + v + ': the tour illustration keeps the 🔥 text and its normal size', f.tourInfo.text === '🔥' && f.tourInfo.fs !== '0px' && f.tourInfo.before === 'none', f.tourInfo);
    }
    await flameState(null);
    check('7 back to a: hint text and heading cells are restored', await ev(`document.querySelector('.failure-hint').textContent === t('trening.failureHint') && document.querySelectorAll('#exercise-list .set-heads')[0].querySelectorAll('.set-cap').length === 2`));
    await ev(`(state.activeSession = null, true)`);

    console.log('== 5 Settings variants b / c / d');
    const SETTINGS_IDS = ['#btn-change-lang', '#theme-chips [data-theme-choice="light"]', '#theme-chips [data-theme-choice="dark"]', '#theme-chips [data-theme-choice="auto"]',
      '#btn-community-settings', '#settings-goal-chips .goal-chip', '#btn-rest-sound', '#btn-test-sound', '#btn-auto-rest', '#btn-show-suggestions',
      '#effort-chips [data-effort="rpe"]', '#btn-backup-now', '#btn-export', '#btn-import', '#btn-load-demo', '#btn-reset-data', '#btn-check-update',
      '#btn-tour-help', '#btn-settings-reminders', '#btn-settings-close', '#settings-more > summary'];
    /* Dosiahnuteľnosť: nie je skrytý, má aspoň 24 px a nič ho neprekrýva (pri variante c sa najprv otvorí jeho stránka). */
    const reach = (sel) => ev(`(() => {
      const el = document.querySelector(${J(sel)});
      if (!el) return 'missing';
      if (uiVariant('settings') === 'c') { const n = el.closest('[data-sp]'); settingsPagesShow(n && n.dataset.sp !== 'index' ? n.dataset.sp : ''); }
      const cs = getComputedStyle(el);
      if (el.closest('[hidden]') || cs.display === 'none' || cs.visibility === 'hidden') return 'hidden';
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) return 'small ' + Math.round(r.width) + 'x' + Math.round(r.height);
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit && (hit === el || el.contains(hit)) ? 'ok' : 'covered by ' + (hit ? (hit.id || hit.className || hit.tagName) : 'nothing');
    })()`);
    const openSet = async (v) => {
      await p.navigate(BASE + '?ui=settings:' + v);
      await ev(DISMISS);
      await ev(`(setThemePref('dark'), state.settings.restSound = true, saveState(), openSettings(), document.getElementById('settings-more').open = true, true)`);
      await wait(250);
    };
    const GOAL0 = await ev(`weeklyGoal()`);
    for (const v of ['a', 'b', 'c', 'd']) {
      await openSet(v);
      const bad = [];
      for (const sel of SETTINGS_IDS) { const r = await reach(sel); if (r !== 'ok') bad.push(sel + ': ' + r); }
      check(v + ': all ' + SETTINGS_IDS.length + ' settings controls are reachable' + (v === 'c' ? ' (after opening their page)' : ''), bad.length === 0, bad);
      /* funkcie ovládacích prvkov */
      const click = async (sel) => { await reach(sel); await ev(`(document.querySelector(${J(sel)}).click(), true)`); await wait(60); };
      await click('#theme-chips [data-theme-choice="light"]');
      check(v + ': theme chip "Light" sets html[data-theme] and the device key', await ev(`document.documentElement.dataset.theme === 'light' && localStorage.getItem('gymquest_theme') === 'light'`));
      await click('#theme-chips [data-theme-choice="dark"]');
      check(v + ': theme chip "Dark" is pressed afterwards', await ev(`document.documentElement.dataset.theme === 'dark' && document.querySelector('#theme-chips [data-theme-choice="dark"]').getAttribute('aria-checked') === 'true'`));
      await click('#settings-goal-chips .goal-chip:nth-child(5)');
      check(v + ': goal chip 5 saves the weekly goal and the readout', (await ev(`weeklyGoal()`)) === 5 && (await ev(`document.getElementById('settings-goal-value').textContent`)) === '5');
      for (const [id, fn] of [['btn-rest-sound', 'restSoundOn'], ['btn-auto-rest', 'autoRestOn'], ['btn-show-suggestions', 'suggestionsOn']]) {
        const before = await ev(`${fn}()`);
        await click('#' + id);
        const after = await ev(`({ on: ${fn}(), aria: document.getElementById(${J(id)}).getAttribute('aria-checked') })`);
        check(v + ': #' + id + ' toggles the setting and aria-checked', after.on === !before && after.aria === String(!before), after);
        await click('#' + id);
      }
      await click('#effort-chips [data-effort="rpe"]');
      const helps = await ev(`['off', 'rpe', 'rir'].map((m) => !document.getElementById('effort-help-' + m).hidden)`);
      check(v + ': effort RPE is saved; ' + (v === 'a' ? 'all three explanations stay visible' : 'only the RPE explanation is shown'),
        (await ev(`effortMode()`)) === 'rpe' && J(helps) === (v === 'a' ? '[true,true,true]' : '[false,true,false]'), helps);
      await click('#effort-chips [data-effort="off"]');
      check(v + ': effort Off is saved and its explanation is shown', (await ev(`effortMode()`)) === 'off' && (await ev(`!document.getElementById('effort-help-off').hidden`)));
      await click('#btn-change-lang');
      check(v + ': #btn-change-lang opens the language picker', await ev(`!document.getElementById('modal-lang').hidden`));
      await ev(`(document.getElementById('modal-lang').hidden = true, true)`);
      await click('#settings-goal-chips .goal-chip:nth-child(' + GOAL0 + ')');

      /* tvar variantu */
      if (v === 'a') {
        check('a: no helper elements, no grid, no page attribute', await ev(`!document.getElementById('settings-index') && !document.getElementById('settings-pagehead') && !document.querySelector('[data-sp]') && !document.querySelector('#modal-settings .modal[data-set-page]') && getComputedStyle(document.querySelector('#modal-settings .modal')).display !== 'grid'`));
      }
      if (v === 'b') {
        check('b: goal chips are one 7-cell row; a navigation row has a chevron; no nested dark card behind rows', await ev(`(() => {
          const g = getComputedStyle(document.getElementById('settings-goal-chips')).gridTemplateColumns.split(' ').length;
          const chev = getComputedStyle(document.getElementById('btn-community-settings'), '::after').content !== 'none';
          const grp = document.querySelector('#set-timer-t').closest('.set-group'); const row = grp.querySelector('.setting-row');
          return g === 7 && chev && getComputedStyle(row).backgroundColor === 'rgba(0, 0, 0, 0)' && !!getComputedStyle(grp).backgroundColor; })()`));
        check('b: group labels are sentence case, not upper case', await ev(`getComputedStyle(document.getElementById('set-timer-t')).textTransform === 'none'`));
      }
      if (v === 'd') {
        const g = await ev(`(() => { const m = document.querySelector('#modal-settings .modal'); const a = document.getElementById('set-autorest-t').closest('.set-group').getBoundingClientRect(); const s = document.getElementById('set-sugg-t').closest('.set-group').getBoundingClientRect(); const mr = m.getBoundingClientRect();
          return { grid: getComputedStyle(m).display, dy: Math.abs(a.top - s.top), wa: a.width / mr.width, ws: s.width / mr.width, side: a.left !== s.left }; })()`);
        check('d: sheet is a grid; the two switch tiles sit side by side, each under 60% of the sheet width', g.grid === 'grid' && g.dy < 2 && g.side && g.wa < 0.6 && g.ws < 0.6, g);
      }
      if (v === 'c') {
        await ev(`(closeSettingsSheet(), openSettings(), true)`);
        await wait(150);
        const idx = await ev(`(() => { const vis = (s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; };
          return { index: vis('#settings-index'), rows: document.querySelectorAll('#settings-index [data-sp-go]').length, reminders: vis('#btn-settings-reminders'), close: vis('#btn-settings-close'),
            group: vis('#btn-rest-sound'), page: document.querySelector('#modal-settings .modal').dataset.setPage || '', head: vis('#settings-pagehead'), h3: vis('#modal-settings .modal > h3') }; })()`);
        check('c: opening Settings shows the index (6 rows), Reminders and Close; no group, no back row', idx.index && idx.rows === 6 && idx.reminders && idx.close && !idx.group && idx.page === '' && !idx.head && idx.h3, idx);
        await ev(`(document.querySelector('#settings-index [data-sp-go="workout"]').click(), true)`);
        const pg = await ev(`(() => { const vis = (s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; };
          return { page: document.querySelector('#modal-settings .modal').dataset.setPage, rest: vis('#btn-rest-sound'), eff: vis('#effort-chips'), lang: vis('#btn-change-lang'), backup: vis('#btn-backup-now'), index: vis('#settings-index'), reminders: vis('#btn-settings-reminders'),
            head: vis('#settings-pagehead'), title: document.getElementById('settings-page-title').textContent, close: vis('#btn-settings-close'), focus: document.activeElement.id }; })()`);
        check('c: the Workout row shows only the workout groups, a title + Back row and Close; focus is on Back', pg.page === 'workout' && pg.rest && pg.eff && !pg.lang && !pg.backup && !pg.index && !pg.reminders && pg.head && pg.title === (await ev(`t('tab.trening')`)) && pg.close && pg.focus === 'settings-back', pg);
        await ev(`(document.getElementById('settings-back').click(), true)`);
        check('c: Back returns to the index and focuses the row that was open', await ev(`!document.querySelector('#modal-settings .modal').dataset.setPage && document.getElementById('settings-index').getClientRects().length > 0 && document.activeElement.dataset.spGo === 'workout'`));
        await ev(`(document.querySelector('#settings-index [data-sp-go="more"]').click(), true)`);
        check('c: the More page opens the collapsible data tools', await ev(`document.getElementById('settings-more').open === true && document.getElementById('btn-export').getClientRects().length > 0`));
        await ev(`(settingsPagesShow('workout'), closeSettingsSheet(), openSettings(), true)`);
        check('c: closing and reopening Settings always starts at the index', await ev(`!document.querySelector('#modal-settings .modal').dataset.setPage && document.getElementById('settings-index').getClientRects().length > 0`));
        await ev(`(settingsPagesShow('community'), bentoGo('goal'), true)`);
        check('c: the You → goal tile opens the General page with the goal chips visible', await ev(`document.querySelector('#modal-settings .modal').dataset.setPage === 'general' && document.getElementById('settings-goal-chips').getClientRects().length > 0`));
        await ev(`(document.getElementById('modal-settings').hidden = true, document.documentElement.setAttribute('data-ui-settings', 'a'), uiVariantsApplied(), openSettings(), true)`);
        check('c → a: helper elements and data-sp attributes are removed and all groups are visible again', await ev(`!document.getElementById('settings-index') && !document.getElementById('settings-pagehead') && !document.querySelector('[data-sp]') && !document.querySelector('#modal-settings .modal[data-set-page]') && document.getElementById('btn-rest-sound').getClientRects().length > 0`));
      }
      await ev(`(document.getElementById('modal-settings').hidden = true, true)`);
    }
    for (const lang of ['en', 'fr', 'ar']) {
      await view(320);
      for (const v of ['b', 'c', 'd']) {
        await openSet(v);
        await ev(`(setLang(${J(lang)}), settingsPagesReset(), true)`);
        const pages = v === 'c' ? ['', 'general', 'workout', 'backup', 'community', 'help', 'more'] : [null];
        const over = [];
        for (const pgName of pages) {
          if (pgName !== null) await ev(`(settingsPagesShow(${J(pgName)}), true)`);
          const w = await ev(`(() => { const m = document.querySelector('#modal-settings .modal'); const bad = Array.from(m.querySelectorAll('*')).filter((e) => { const cs = getComputedStyle(e); if (cs.display === 'none' || e.closest('[hidden]') || cs.position === 'absolute' && e.id === 'btn-change-lang') return false; const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => e.id || e.className || e.tagName).slice(0, 4); return { sw: m.scrollWidth, cw: m.clientWidth, bad }; })()`);
          if (w.sw > w.cw + 1 || w.bad.length) over.push((pgName || 'all') + ' ' + J(w));
        }
        check(v + ' @320 ' + lang + ': nothing overflows the sheet horizontally' + (v === 'c' ? ' (index and all 6 pages)' : ''), over.length === 0, over);
      }
    }
    await ev(`(setLang('en'), setThemePref('auto'), true)`);
    await view(390);
    await ev(`(document.getElementById('modal-settings').hidden = true, true)`);
    await p.navigate(BASE + '?ui=reset');
    await ev(DISMISS);

    console.log('== 9 Community opt-in b / c on the Community tab and the Messages tab');
    await view(390);
    await ev(`(setLang('en'), true)`);
    const optinAttr = (v) => `(${J(v)} === 'a' ? document.documentElement.removeAttribute('data-ui-optin') : document.documentElement.setAttribute('data-ui-optin', ${J(v)}))`;
    const openIntro = async (v, mode, lang) => {
      await ev(`(${optinAttr(v)}, setLang(${J(lang || 'en')}), ${mode === 'messages' ? 'openMessagesTab()' : `communityMode = 'community', communityView = 'feed', switchTab('komunita')`}, true)`);
      await wait(150);
    };
    const introInfo = () => ev(`(() => { const body = document.getElementById('community-body'); const card = body.querySelector('.card');
      const txt = (e) => e ? e.textContent : null;
      const more = card.querySelector('.optin-more');
      const r = (e) => e ? e.getBoundingClientRect() : null;
      const go = card.querySelector('[data-community-action="enable"]'), cancel = card.querySelector('[data-community-action="close"]');
      return { title: txt(card.querySelector('.card-title')), head: txt(document.querySelector('#community-head h2')),
        notes: Array.from(card.querySelectorAll(':scope > .card-note')).map(txt), lead: txt(card.querySelector('.optin-lead')),
        rows: Array.from(card.querySelectorAll('.optin-row')).map(txt), rowIcons: card.querySelectorAll('.optin-row svg').length, badge: !!card.querySelector('.optin-badge svg'),
        more: more ? { tag: more.tagName, open: more.open, summary: txt(more.querySelector('summary')), notes: Array.from(more.querySelectorAll('.card-note')).map(txt),
          hidden: !more.querySelector(".card-note").checkVisibility() } : null,
        go: go && { text: txt(go), h: Math.round(r(go).height), w: Math.round(r(go).width), cw: Math.round(r(card).width), vis: getComputedStyle(go).visibility },
        cancel: cancel && { text: txt(cancel), h: Math.round(r(cancel).height) },
        sw: card.scrollWidth, cwid: card.clientWidth, cls: card.className,
        over: Array.from(card.querySelectorAll('*')).filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.right > innerWidth + 1 || b.left < -1); }).map((e) => e.className || e.tagName).slice(0, 4) }; })()`);
    const EN = (k) => ev(`I18N.en[${J(k)}]`);
    const en = { msgs: await EN('bento.messages'), comm: await EN('community.title'), need: await EN('msg.needCommunity'), online: await EN('community.onlineNote'),
      rules: await EN('community.rules'), priv: await EN('community.privacy'), enable: await EN('community.enable'), cancel: await EN('common.cancel'), more: await EN('ui.optin.more'),
      vOnline: await EN('v.community.onlineNote'), vRules: await EN('v.community.rules'), vPriv: await EN('v.community.privacy') };
    for (const mode of ['community', 'messages']) {
      const msgs = mode === 'messages';
      const lead = msgs ? en.need : en.online;
      await openIntro('a', mode);
      let o = await introInfo();
      check('a/' + mode + ': card title = ' + (msgs ? 'Messages' : 'Community') + ', head h2 matches', o.title === (msgs ? en.msgs : en.comm) && o.head === o.title, { t: o.title, h: o.head });
      check('a/' + mode + ': first note = ' + (msgs ? 'msg.needCommunity (no onlineNote)' : 'community.onlineNote') + ', then rules + privacy, today\'s two buttons',
        J(o.notes) === J([lead, en.rules, en.priv]) && !o.more && !o.rows.length && o.go.text === en.enable && o.cancel.text === en.cancel, o);
      await openIntro('b', mode);
      o = await introInfo();
      check('b/' + mode + ': title ' + (msgs ? 'Messages' : 'Community') + ', head h2 matches', o.title === (msgs ? en.msgs : en.comm) && o.head === o.title, { t: o.title, h: o.head });
      check('b/' + mode + ': 3 one-line rows with icons = v.community.onlineNote/rules/privacy, no paragraphs, no disclosure',
        J(o.rows) === J([en.vOnline, en.vRules, en.vPriv]) && o.rowIcons === 3 && o.badge && !o.notes.length && !o.more, o);
      check('b/' + mode + ': ' + (msgs ? 'msg.needCommunity shows as the lead line' : 'no extra lead line'), msgs ? o.lead === en.need : o.lead === null, o.lead);
      check('b/' + mode + ': full-width Enable (≥ 44 px, same action), text button Cancel (≥ 44 px, same action)',
        o.go.text === en.enable && o.go.h >= 44 && o.go.w >= o.cwid - 40 && o.cancel.text === en.cancel && o.cancel.h >= 44, o);
      await openIntro('c', mode);
      o = await introInfo();
      check('c/' + mode + ': title ' + (msgs ? 'Messages' : 'Community') + ', lead = ' + (msgs ? 'msg.needCommunity' : 'community.onlineNote'), o.title === (msgs ? en.msgs : en.comm) && o.lead === lead && o.head === o.title, o);
      check('c/' + mode + ': <details class="optin-more"> is closed, summary = ui.optin.more, full rules + privacy inside and hidden',
        o.more && o.more.tag === 'DETAILS' && o.more.open === false && o.more.summary === en.more && J(o.more.notes) === J([en.rules, en.priv]) && o.more.hidden === true, o.more);
      await ev(`(document.querySelector('.optin-more').open = true, true)`);
      check('c/' + mode + ': opening the disclosure shows the rules', (await introInfo()).more.hidden === false);
      check('c/' + mode + ': Enable/Cancel keep their data-community-action and ≥ 44 px', o.go.text === en.enable && o.go.h >= 44 && o.cancel.text === en.cancel && o.cancel.h >= 44, o);
    }
    for (const lang of ['sk', 'es', 'pt-BR', 'fr', 'ar']) {
      await openIntro('a', 'messages', lang);
      const o = await introInfo();
      const want = await ev(`[I18N[${J(lang)}]['bento.messages'], I18N[${J(lang)}]['msg.needCommunity'], I18N.en['msg.needCommunity']]`);
      check('messages intro in ' + lang + ': Messages title + own msg.needCommunity (not English)', o.title === want[0] && o.notes[0] === want[1] && want[1] !== want[2] && o.head === want[0], { o: o.notes[0], want });
    }
    await view(320);
    for (const lang of ['en', 'fr', 'ar', 'pt-BR']) {
      for (const v of ['b', 'c']) {
        for (const mode of ['community', 'messages']) {
          await openIntro(v, mode, lang);
          const o = await introInfo();
          check(v + '/' + mode + ' @320 ' + lang + ': nothing overflows the card or the screen', o.sw <= o.cwid + 1 && !o.over.length, { sw: o.sw, cw: o.cwid, over: o.over });
        }
      }
    }
    await ev(`(${optinAttr('a')}, setLang('en'), switchTab('dnes'), true)`);
    await view(390);

    console.log('== 10 UIV_I18N: every language has exactly the English key set');
    const i18n = await ev(`(() => { const en = Object.keys(UIV_I18N.en).sort(); const ph = (s) => (String(s).match(/\\{\\w+\\}|<\\/?b>/g) || []).sort().join('');
      const out = { n: en.length, langs: Object.keys(UIV_I18N).sort(), bad: {} };
      for (const l of Object.keys(UIV_I18N)) { const d = UIV_I18N[l]; const k = Object.keys(d);
        const bad = { missing: en.filter((x) => !(x in d)), extra: k.filter((x) => !(x in UIV_I18N.en)), empty: k.filter((x) => !String(d[x]).trim()),
          placeholders: en.filter((x) => x in d && ph(d[x]) !== ph(UIV_I18N.en[x])), sameAsEn: l === 'en' ? [] : en.filter((x) => d[x] === UIV_I18N.en[x] && /[a-z]{4}/.test(d[x]) && !/^RPE|^RIR/.test(d[x])) };
        if (Object.values(bad).some((a) => a.length)) out.bad[l] = bad; }
      const warns = []; const w = console.warn; console.warn = (...a) => warns.push(a.join(' ')); verifyI18n(); console.warn = w;
      const msg = Object.keys(I18N).filter((l) => !I18N[l]['msg.needCommunity']);
      const merged = {}; for (const l of Object.keys(UIV_I18N)) { const lost = Object.keys(UIV_I18N[l]).filter((x) => I18N[l][x] !== UIV_I18N[l][x]); if (lost.length) merged[l] = lost; }
      return { ...out, warns, msg, merged }; })()`);
    check('UIV_I18N has sk, en, es, pt-BR, fr, ar with ' + i18n.n + ' keys', J(i18n.langs) === J(['ar', 'en', 'es', 'fr', 'pt-BR', 'sk']) && i18n.n >= 20, i18n);
    check('each UIV_I18N language: same keys as en, none empty, same {placeholders} and <b> tags, not left in English', Object.keys(i18n.bad).length === 0, i18n.bad);
    check('every UIV_I18N key is merged into I18N (no stray ve.* typo keys)', Object.keys(i18n.merged).length === 0, i18n.merged);
    check('verifyI18n() reports no missing keys in any language', i18n.warns.length === 0, i18n.warns);
    check('msg.needCommunity exists in all six I18N blocks', i18n.msg.length === 0, i18n.msg);

    console.log('== 3 + 8 another origin (offgate.test) with a seeded key: nothing changes');
    p2 = await b2.launch();
    const ev2 = (expr) => p2.eval(expr);
    await p2.c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    let reached = true;
    try { await p2.navigate(OFF_BASE); } catch (e) { reached = false; console.log('  ' + e.message); }
    check('the off-gate origin ' + OFF_BASE + ' answers (host mapping works)', reached && (await ev2(`location.hostname`)) === OFF_HOST);
    if (reached) {
      await ev2(PREP);
      await ev2(`(localStorage.setItem(${J(KEY)}, '{"settings":"c","flame":"c","optin":"c","card":"b","copy":"b"}'), true)`);
      await p2.navigate(OFF_BASE + '?ui=settings:d,copy:b');
      await ev2(DISMISS);
      const attrs2 = await ev2(`Array.from(document.documentElement.attributes).filter((a) => /^data-ui-/.test(a.name)).map((a) => a.name)`);
      check('3: gate is false there', (await ev2(`uiVariantsOn()`)) === false);
      check('3: seeded key → no data-ui-* attribute (head script and init both stay off)', attrs2.length === 0, attrs2);
      check('3: the ?ui= query is neither applied nor stripped nor stored over the seed', (await ev2(`location.search`)) === '?ui=settings:d,copy:b' && JSON.parse(await ev2(`localStorage.getItem(${J(KEY)})`)).settings === 'c');
      check('3: no #ui-var-btn / #ui-var-panel', await ev2(`!document.getElementById('ui-var-btn') && !document.getElementById('ui-var-panel') && !document.querySelector('.uiv-btn, .uiv-panel')`));
      await ev2(`(switchTab('komunita'), true)`);
      await wait(200);
      check('3: Community screen has no .optin-more / .optin-* elements', await ev2(`!document.querySelector('.optin-more, [class*="optin-"]')`));
      check('3: every axis reads "a"', await ev2(`Object.keys(UI_VARIANT_AXES).every((a) => uiVariant(a) === 'a')`));

      /* 8: texty ako dnes */
      await ev2(`(setLang('en'), true)`);
      await wait(150);
      /* Prvky s krátkym znením v.<kľúč> musia mať bežný text; zvyšok [data-i18n] časť obrazoviek prepisuje vlastným kódom (nesúvisí s variantmi). */
      const stat = await ev2(`(() => { const bad = []; let n = 0;
        document.querySelectorAll('[data-i18n]').forEach((el) => { const k = el.dataset.i18n; if (I18N.en['v.' + k] === undefined) return; n++;
          if (el.textContent !== I18N.en[k]) bad.push(k + ' = ' + el.textContent); });
        return { n, bad }; })()`);
      check('8: static texts that have a v.* variant still equal I18N.en — ' + stat.n + ' checked', stat.n >= 3 && stat.bad.length === 0, stat.bad.slice(0, 8));
      const cheer = await ev2(`(() => { const out = { set: true, enc: true, mot: true };
        const motiv = MOTIVATION.en.concat(MOTIVATION_LONG.en);
        for (let i = 0; i < 60; i++) {
          const s = randomSetMessage(); if (!s || !SET_MESSAGES.en.includes(s)) out.set = s;
          const e = randomEncouragement(); if (!e || !ENCOURAGEMENT.en.includes(e)) out.enc = e;
        }
        const m = motivationText(); if (!m || !motiv.includes(m)) out.mot = m;
        return out; })()`);
      check('8: randomSetMessage() is non-empty and one of SET_MESSAGES.en', cheer.set === true, cheer.set);
      check('8: randomEncouragement() is non-empty and one of ENCOURAGEMENT.en', cheer.enc === true, cheer.enc);
      check('8: motivationText() is non-empty and one of MOTIVATION*.en', cheer.mot === true, cheer.mot);
      await ev2(START_WORKOUT);
      await wait(150);
      const sum = await ev2(`document.getElementById('summary-bar').innerHTML`);
      const msg = (/^Sets done: <b>1 of \d+<\/b> · (.+)$/.exec(sum) || [])[1];
      check('8: updateSummary() reads "Sets done: <b>1 of N</b> · " plus a SET_MESSAGES.en line', !!msg && (await ev2(`SET_MESSAGES.en.includes(${J(msg)})`)), sum);
      await ev2(`(document.getElementById('result-msg').textContent = randomEncouragement(), true)`);
      check('8: #result-msg is not hidden by CSS and not empty', await ev2(`(() => { const e = document.getElementById('result-msg'); return !!e.textContent && getComputedStyle(e).display !== 'none'; })()`));
      check('8: .ty-bio fallback is not hidden by CSS off the gate', await ev2(`(() => { const e = document.getElementById('motivation-text'); e.textContent = motivationText(); e.classList.remove('ty-bio-real'); return getComputedStyle(e).display !== 'none'; })()`));
    }
  } finally {
    try { if (p2) p2.c.close && p2.c.close(); } catch (e) {}
    b.killHard(true); b2.killHard(true);
    await server.close();
    try { fs.rmSync(WORK, { recursive: true, force: true }); } catch (e) {}
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
