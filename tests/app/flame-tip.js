'use strict';
/* Jednorazový tip k 🔥 (v143) v skutočnom headless Chrome. Bez účtov, bez siete, prázdna konfigurácia Community.

     GQ_TEST_PORT=8178 GQ_SCREENSHOTS=0 node tests/app/flame-tip.js

   Kontroluje: bublina #flame-tip (role=tooltip) sa ukáže raz pri prvom aktívnom 🔥 (aria-describedby len na ňom), kľúč
   gymquest_flame_tip_seen je mimo stavu a mimo synchronizácie; po zrušení (Escape / ťuknutie kdekoľvek / prvé stlačenie 🔥 /
   zmena karty / 8 s) sa zapamätá a po znovunačítaní sa už neukáže; nie pri otvorenom dialógu, v editore plánu ani v uzavretom
   (readOnly) segmente po výmene cviku (tam sa nezapamätá); prekreslenie nezdvojí bublinu; žiadny posun rozloženia
   (rozmery prvkov s bublinou a bez nej sú rovnaké); všetkých 6 jazykov (ar = RTL); 320 px zostáva celá vo viewporte;
   svetlá aj tmavá téma (kontrast ≥ 4.5, 13 px, max 240 px, šípka ::before); prefers-reduced-motion vypne animáciu. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Browser } = require('../sync/lib');

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8178;
const DEBUG = Number(process.env.GQ_DEBUG_PORT) || 9878;
const BASE = 'http://localhost:' + PORT + '/';
fs.mkdirSync(process.env.GQ_WORK || os.tmpdir(), { recursive: true });
const WORK = fs.mkdtempSync(path.join(process.env.GQ_WORK || os.tmpdir(), 'gq-flame-tip-'));
const J = JSON.stringify;
const KEY = 'gymquest_flame_tip_seen';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + (typeof info === 'string' ? info : J(info)) : '')); }
}

(async () => {
  const emptyCfg = path.join(WORK, 'community-config.empty.js');
  fs.writeFileSync(emptyCfg, "window.GYMQUEST_COMMUNITY = { supabaseUrl: '', supabaseAnonKey: '' };\n");
  process.env.GQ_COMMUNITY_CONFIG = emptyCfg;
  process.env.GQ_SCREENSHOTS = '0';
  const server = await startServer(PORT, { new: REPO });
  const b = new Browser('flame-tip-' + Date.now().toString(36), DEBUG, path.join(WORK, 'profiles'));
  const p = await b.launch();
  const logs = [];
  await p.c.send('Log.enable');
  p.c.on('Log.entryAdded', (e) => { if (e.entry.level === 'error' && !/favicon/.test(e.entry.url || '')) logs.push(e.entry.text); });
  try {
    const ev = (expr) => p.eval(expr);
    const view = (w, h) => p.c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h || 844, deviceScaleFactor: 1, mobile: true });
    await view(390);
    await p.navigate(BASE);
    await ev(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); setLang('en');
      localStorage.setItem('gymquest_tutorial', '{"v":1,"status":"done","at":0}'); return true; })()`);
    await p.reload();
    await ev(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); return true; })()`);
    check('before any workout view the key is absent (fresh device)', await ev(`localStorage.getItem(${J(KEY)}) === null`));

    await ev(`(() => {
      state.plans['ftest'] = { id: 'ftest', builtin: false, customName: 'Flame test', location: null,
        exercises: [{ id: 'bench-press', name: 'Bench', sets: 3, reps: 5, weight: 100 }, { id: 'back-squat', name: 'Squat', sets: 3, reps: 5, weight: 80 },
          { id: 'barbell-row', name: 'Row', sets: 3, reps: 8, weight: 60 }] };
      if (!state.planOrder.includes('ftest')) state.planOrder.push('ftest');
      selectedPlan = 'ftest'; saveState(); return true; })()`);
    const reset = async (lang) => {
      await ev(`(localStorage.removeItem(${J(KEY)}), flameTipHide(false), ${lang ? `setLang(${J(lang)}), ` : ''}switchTab('trening'), getSession() || startSelectedWorkout(), renderTrening(), true)`);
      await wait(120);   // ovládanie bubliny sa zapne až po doznení vykresľujúceho ťuknutia (setTimeout 0)
    };
    const tip = () => ev(`(() => { const t = document.getElementById('flame-tip'); if (!t) return null; const r = t.getBoundingClientRect(); const bt = flameTipBtn;
      return { count: document.querySelectorAll('#flame-tip').length, role: t.getAttribute('role'), cls: t.className, parent: t.parentElement === document.body, text: t.textContent,
        pos: getComputedStyle(t).position, left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, below: t.classList.contains('below'), dir: getComputedStyle(t).direction,
        describedBy: Array.from(document.querySelectorAll('[aria-describedby="flame-tip"]')).length, target: bt ? bt.getAttribute('aria-describedby') : null,
        targetIsFirst: bt === document.querySelector('#exercise-list .set-fail'), btn: bt ? (() => { const x = bt.getBoundingClientRect(); return { top: x.top, bottom: x.bottom }; })() : null }; })()`);
    const seen = () => ev(`localStorage.getItem(${J(KEY)})`);
    const gone = async () => (await tip()) === null && (await ev(`document.querySelectorAll('[aria-describedby="flame-tip"]').length === 0 && document.querySelectorAll('#flame-tip').length === 0`));
    const key = (name, code, vk) => p.c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code, windowsVirtualKeyCode: vk }).then(() => p.c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, windowsVirtualKeyCode: vk }));
    const snapshot = () => ev(`(() => { const out = []; document.querySelectorAll('#screen-trening *').forEach((e) => { const r = e.getBoundingClientRect(); out.push([e.tagName, e.id || e.className && String(e.className), Math.round(r.left * 10), Math.round(r.top * 10), Math.round(r.width * 10), Math.round(r.height * 10)].join('|')); });
      return J2({ rects: out, scrollY: window.scrollY, docH: document.documentElement.scrollHeight, docW: document.documentElement.scrollWidth }); function J2(x) { return JSON.stringify(x); } })()`);

    console.log('== first workout view shows the tip once');
    await ev(`(switchTab('trening'), renderTrening(), true)`);
    await wait(120);
    check('plan picker (no workout started): the 🔥 buttons are not visible, so no tip and nothing remembered', await ev(`!getSession() && !flameTipPick()`) && await gone() && (await seen()) === null);
    await reset();
    let s = await tip();
    check('#flame-tip exists exactly once, role=tooltip, class flame-tip, child of <body>, position absolute', !!s && s.count === 1 && s.role === 'tooltip' && /\bflame-tip\b/.test(s.cls) && s.parent && s.pos === 'absolute', s);
    check('the text is the English trening.flameTip', !!s && s.text === (await ev(`t('trening.flameTip')`)) && /failure/i.test(s.text), s && s.text);
    check('aria-describedby="flame-tip" sits on the first 🔥 only', !!s && s.describedBy === 1 && s.targetIsFirst && s.target === 'flame-tip', s);
    check('while it is showing the key is NOT stored yet', (await seen()) === null);
    check('the tip does not overlap the 🔥 button', !!s && (s.below ? s.top >= s.btn.bottom - 1 : s.bottom <= s.btn.top + 1), s);
    check('the key is a device-only localStorage key: not in state, not a synced/device setting', await ev(`!JSON.stringify(state).includes('flame') && !DEVICE_SETTING_KEYS.includes(${J(KEY)}) && !(DEVICE_STATE_KEYS || []).includes(${J(KEY)})`));
    await ev(`(renderTrening(), renderTrening(), true)`);
    await wait(60);
    s = await tip();
    check('re-rendering twice keeps one bubble and one aria-describedby (moved to the new first 🔥)', !!s && s.count === 1 && s.describedBy === 1 && s.targetIsFirst, s);

    console.log('== no layout shift');
    const withTip = await snapshot();
    await key('Escape', 'Escape', 27);
    await wait(100);
    check('Escape dismisses the tip', await gone());
    check('Escape stores the key', (await seen()) === '1', await seen());
    await ev(`(renderTrening(), true)`);
    await wait(80);
    check('the tip does not come back after a re-render once seen', await gone());
    const withoutTip = await snapshot();
    check('every element of the workout screen has identical geometry with and without the tip (no layout shift)', withTip === withoutTip,
      (() => { const a = JSON.parse(withTip), c = JSON.parse(withoutTip); return { scrollY: [a.scrollY, c.scrollY], docH: [a.docH, c.docH], firstDiff: a.rects.find((x, i) => x !== c.rects[i]) }; })());

    console.log('== survives a reload as seen');
    await p.reload();
    await ev(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); selectedPlan = 'ftest'; switchTab('trening'); renderTrening(); return true; })()`);
    await wait(200);
    check('after a reload with the key stored no tip is shown', await gone() && (await ev(`document.querySelectorAll('#exercise-list .set-fail').length`)) >= 3);

    console.log('== other dismissals');
    await reset();
    check('tip shows again after the key is cleared (new device)', (await tip()) !== null);
    await ev(`(document.body.click(), true)`);
    await wait(80);
    check('a tap anywhere dismisses and stores the key', await gone() && (await seen()) === '1');
    await reset();
    await ev(`(document.querySelector('#exercise-list .set-fail').click(), true)`);
    await wait(80);
    check('pressing the first 🔥 dismisses the tip AND still toggles the failure mark', await gone() && (await seen()) === '1'
      && await ev(`document.querySelector('#exercise-list .set-fail').getAttribute('aria-pressed') === 'true' && document.querySelector('#exercise-list .set-fail').classList.contains('active')`));
    await reset();
    await ev(`(switchTab('pokrok'), true)`);
    await wait(80);
    check('switching to another tab dismisses it (and marks it seen)', await gone() && (await seen()) === '1');
    check('no tip appears on Progress / Calendar / Today / You', await (async () => {
      for (const tab of ['pokrok', 'kalendar', 'dnes', 'ty']) { await ev(`(localStorage.removeItem(${J(KEY)}), switchTab(${J(tab)}), true)`); await wait(60); if (!(await gone()) || (await seen()) !== null) return tab; }
      return true;
    })() === true);
    await reset();
    const t0 = Date.now();
    await wait(7000);
    check('the tip is still there after 7 s', (await tip()) !== null);
    await wait(1700);
    check('the tip disappears by itself after 8 s and is stored as seen (took ' + Math.round((Date.now() - t0) / 100) / 10 + ' s)', await gone() && (await seen()) === '1');

    console.log('== not shown where it must not appear');
    await ev(`(localStorage.removeItem(${J(KEY)}), flameTipHide(false), document.getElementById('btn-settings').click(), renderTrening(), true)`);
    await wait(150);
    check('not while a dialog (Settings) is open, and nothing is remembered', await gone() && (await seen()) === null);
    await ev(`(document.getElementById('btn-settings-close').click(), renderTrening(), true)`);
    await wait(120);
    check('after closing the dialog a re-render shows it', (await tip()) !== null);
    await ev(`(flameTipHide(false), localStorage.removeItem(${J(KEY)}), startEditPlan('ftest'), renderTrening(), true)`);
    await wait(120);
    check('not in the plan editor, nothing remembered', await ev(`editingPlan !== null`) && await gone() && (await seen()) === null);
    await ev(`(closeEditor(), renderTrening(), true)`);
    await wait(120);
    check('after closing the editor it shows', (await tip()) !== null);
    await ev(`(flameTipHide(false), true)`);

    console.log('== read-only (closed) segment after replacing an exercise');
    await ev(`(localStorage.removeItem(${J(KEY)}), flameTipHide(false), true)`);
    await ev(`(document.querySelector('#exercise-list .exercise .set-btn').click(), true)`);   // prvá séria hotová → rozbehne tréning
    await wait(150);
    await ev(`(flameTipHide(false), localStorage.removeItem(${J(KEY)}), document.querySelector('#exercise-list .exercise .exercise-swap').click(), true)`);
    await wait(150);
    await ev(`(pickReplacement('hammer-curl'), true)`);
    await wait(200);
    await ev(`(document.getElementById('modal-generic').hidden || document.getElementById('btn-generic-ok').click(), true)`);   // výmena cviku s hotovou sériou chce potvrdenie
    await wait(300);
    check('a closed segment exists with only disabled 🔥 buttons', await ev(`(() => { const c = document.querySelectorAll('#exercise-list .exercise-closed'); return c.length === 1 && Array.from(c[0].querySelectorAll('.set-fail')).every((x) => x.disabled); })()`));
    await ev(`(localStorage.removeItem(${J(KEY)}), flameTipHide(false), renderTrening(), true)`);
    await wait(120);
    s = await tip();
    check('the tip points at an ACTIVE 🔥, never at one inside the closed segment', !!s && await ev(`(() => { const t = flameTipBtn; return !!t && !t.disabled && !t.closest('.exercise-closed') && t.getAttribute('aria-describedby') === 'flame-tip' && document.querySelectorAll('.exercise-closed [aria-describedby]').length === 0; })()`), s);
    await ev(`(flameTipHide(false), true)`);

    console.log('== every language');
    for (const lang of ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar']) {
      await reset(lang);
      const r = await tip();
      const want = await ev(`t('trening.flameTip')`);
      check(lang + ': tip text = t(trening.flameTip), translated, no raw key, starts with 🔥', !!r && r.text === want && !/trening\.flameTip/.test(r.text) && r.text.startsWith('🔥'), r && r.text);
      check(lang + ': tip is inside the 390 px viewport' + (lang === 'ar' ? ' and right-to-left' : ''), !!r && r.left >= 0 && r.right <= 390 && r.w <= 240 && (lang !== 'ar' || r.dir === 'rtl'), r);
    }
    check('translations differ between languages (not English fallbacks)', await ev(`(() => { const en = I18N.en['trening.flameTip']; return ['sk', 'es', 'pt-BR', 'fr', 'ar'].every((l) => I18N[l]['trening.flameTip'] && I18N[l]['trening.flameTip'] !== en); })()`));

    console.log('== 320 px');
    await view(320, 640);
    for (const lang of ['en', 'sk', 'ar']) {
      await reset(lang);
      await ev(`(window.dispatchEvent(new Event('resize')), true)`);
      await wait(100);
      const r = await tip();
      const ov = await ev(`document.documentElement.scrollWidth > document.documentElement.clientWidth`);
      check(lang + ' @320: tip stays inside the viewport (' + (r ? Math.round(r.left) + '..' + Math.round(r.right) : '–') + ') and nothing overflows', !!r && r.left >= 0 && r.right <= 320 && !ov, r);
    }
    await view(390);

    console.log('== themes, size, arrow, motion');
    await ev(`(setLang('en'), true)`);
    const lum = `(c) => { const a = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; }`;
    for (const theme of ['light', 'dark']) {
      await ev(`(setThemePref(${J(theme)}), true)`);
      await reset();
      const r = await ev(`(() => { const tip = document.getElementById('flame-tip'); const cs = getComputedStyle(tip); const num = (s) => (s.match(/[\\d.]+/g) || []).slice(0, 4).map(Number);
        const fg = num(cs.color), bg = num(cs.backgroundColor); const L = ${lum};
        const l1 = L(fg.slice(0, 3)), l2 = L(bg.slice(0, 3)); const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        const arrow = getComputedStyle(tip, '::before');
        return { theme: document.documentElement.dataset.theme, fg: cs.color, bg: cs.backgroundColor, alpha: bg.length > 3 ? bg[3] : 1, ratio: Math.round(ratio * 10) / 10, size: cs.fontSize, maxW: cs.maxWidth, w: tip.getBoundingClientRect().width,
          arrow: arrow.content !== 'none' && arrow.position === 'absolute', borderW: cs.borderTopWidth, z: cs.zIndex, pe: cs.pointerEvents }; })()`);
      check(theme + ': text/background contrast ≥ 4.5 on an opaque background', r.theme === theme && r.ratio >= 4.5 && r.alpha === 1, r);
      check(theme + ': 13 px text, max-width 240 px, arrow ::before, above the page, ignores pointer events', r.size === '13px' && r.maxW === '240px' && r.w <= 240 && r.arrow && r.pe === 'none' && Number(r.z) >= 50, r);
    }
    await ev(`(setThemePref('light'), flameTipHide(false), true)`);
    await p.c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await reset();
    const calm = await ev(`getComputedStyle(document.getElementById('flame-tip')).animationName`);
    await p.c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await reset();
    const lively = await ev(`getComputedStyle(document.getElementById('flame-tip')).animationName`);
    check('prefers-reduced-motion: reduce → no animation; no-preference → the fade-in runs (' + calm + ' / ' + lively + ')', calm === 'none' && lively !== 'none', { calm, lively });
    await ev(`(flameTipHide(false), true)`);

    check('no console errors', logs.length === 0, logs.slice(0, 5));
    check('no runtime exceptions in the page', p.errors.length === 0, p.errors.slice(0, 5));
  } catch (e) {
    check('no exception in test', false, String(e && e.stack || e));
  } finally {
    b.killHard(true); await server.close();
    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
  }
})();
