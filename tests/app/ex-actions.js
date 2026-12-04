'use strict';
/* Gym-Lift — jedno "⋯" menu akcií na cvik (gym-basics fáza 2, úloha 1), v reálnom headless Chrome. Bez účtov, bez siete.

     node tests/app/ex-actions.js

   Kontroluje: jedno ⋯ menu na cvik, Change exercise priamo na karte a drop skupiny pri sériách;
   zachované odkazy Kotúče / Nastavenia / Progres; Esc + fokus, isBusy() a NATIVE_BACK_CLOSE;
   zatvorené details.edit-more; 390 px, 6 jazykov, RTL, svetlý a tmavý režim. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Browser } = require('../sync/lib');

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8124;
const BASE = 'http://localhost:' + PORT + '/';
const WORK = process.env.GQ_WORK || path.join(os.tmpdir(), 'gq-app-ex-actions');
const J = JSON.stringify;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + (typeof info === 'string' ? info : J(info)) : '')); }
}

(async () => {
  fs.mkdirSync(path.join(WORK, 'shots'), { recursive: true });
  const emptyCfg = path.join(WORK, 'community-config.empty.js');
  fs.writeFileSync(emptyCfg, "window.GYMQUEST_COMMUNITY = { supabaseUrl: '', supabaseAnonKey: '' };\n");
  process.env.GQ_COMMUNITY_CONFIG = emptyCfg;
  const server = await startServer(PORT, { new: REPO });
  const b = new Browser('exact-' + Date.now().toString(36), Number(process.env.GQ_DEBUG_PORT) || 9874, path.join(WORK, 'profiles'));
  const p = await b.launch();
  const logs = [];
  await p.c.send('Log.enable');
  p.c.on('Log.entryAdded', (e) => { if (e.entry.level === 'error' && !/favicon/.test(e.entry.url || '')) logs.push(e.entry.text); });
  const exEl = (i) => `document.querySelectorAll('#exercise-list .exercise')[${i}]`;
  const sheet = `document.getElementById('modal-ex-actions')`;
  const items = () => p.eval(`Array.from(${sheet}.querySelectorAll('#ex-actions-list button:not([hidden])')).map((x) => x.className.split(' ').find((c) => /^(btn-|exercise-swap)/.test(c)))`);
  const open = async (i) => { await p.eval(`(${exEl(i)}.querySelector('.btn-ex-more').click(), true)`); await wait(80); };
  const sheetHidden = () => p.eval(`${sheet}.hidden`);
  const esc = () => p.eval(`(document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true)`);
  try {
    await p.navigate(BASE);
    await p.eval(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); setLang('en'); return true; })()`);
    await p.eval(`(() => {
      state.plans['xtest'] = { id: 'xtest', builtin: false, customName: 'Actions test', location: null,
        exercises: [{ id: 'bench-press', name: 'Bench', sets: 3, reps: 5, weight: 100 },
          { id: 'dumbbell-row', name: 'DB row', sets: 3, reps: 10, weight: 30 },
          { id: 'assisted-pull-ups', name: 'Assisted pull-ups', sets: 3, reps: 8, weight: 20 },
          { id: 'cx-x1', name: 'Barbell hip thrust', sets: 3, reps: 8, weight: 80, group: 'gA' },
          { id: 'cx-x2', name: 'Face pull', sets: 3, reps: 12, weight: 20, group: 'gA' }] };
      if (!state.planOrder.includes('xtest')) state.planOrder.push('xtest');
      selectedPlan = 'xtest'; ensureSession(getPlan('xtest')); saveState(); switchTab('trening'); renderTrening(); return true; })()`);
    await wait(400);

    console.log('== tile: one ⋯, no secondary buttons');
    check('every tile has exactly one .btn-ex-more', await p.eval(`Array.from(document.querySelectorAll('#exercise-list .exercise')).every((e) => e.querySelectorAll('.btn-ex-more').length === 1)`));
    check('cards expose visible Change exercise and per-set drops, not practice or Plates', await p.eval(`Array.from(document.querySelectorAll('#exercise-list .exercise')).every((e) => e.querySelector('.exercise-swap').checkVisibility() && e.querySelector('.exercise-swap').textContent.trim() === 'Change exercise' && e.querySelector('.btn-add-drop').checkVisibility() && !e.querySelector('.btn-add-warmup, .btn-warmup-ramp, .btn-plates'))`));
    check('set-count controls and more actions remain visible', await p.eval(`Array.from(document.querySelectorAll('#exercise-list .exercise')).every((e) => ['.set-add', '.set-remove', '.btn-ex-more'].every((s) => e.querySelector(s).checkVisibility()))`));
    check('aria-label "More actions for {name}"', await p.eval(`${exEl(0)}.querySelector('.btn-ex-more').getAttribute('aria-label')`) === 'More actions for Bench press');
    check('.ex-mini is not rendered while empty', await p.eval(`document.querySelectorAll('#exercise-list .ex-mini').length === 0`));
    check('#modal-ex-actions is a labelled modal dialog', await p.eval(`(() => { const d = document.querySelector('#modal-ex-actions .modal'); const l = d.getAttribute('aria-labelledby'); return d.getAttribute('role') === 'dialog' && d.getAttribute('aria-modal') === 'true' && !!l && !!document.getElementById(l); })()`));

    console.log('== sheet items');
    await open(0);
    check('bench sheet retains Plates, Settings and Progress, without swap or drop', (await items()).includes('btn-plates') && (await items()).includes('btn-ex-settings') && (await items()).includes('btn-ex-progress') && await p.eval(`!${sheet}.querySelector('.exercise-swap, .btn-add-drop')`), await items());
    check('the Progress item is visible and wired (task 3)', await p.eval(`(() => { const x = ${sheet}.querySelector('.btn-ex-progress'); return !!x && !x.hidden; })()`));
    check('no warm-up/ramp action remains in the sheet', await p.eval(`!${sheet}.querySelector('.btn-add-warmup, .btn-warmup-ramp')`));
    check('sheet is in isBusy() and Back closes it', await p.eval(`(() => { const ok = isBusy(); return ok && nativeBack() === 'closed' && ${sheet}.hidden; })()`));
    check('NATIVE_BACK_CLOSE lists it', await p.eval(`NATIVE_BACK_CLOSE.some((e) => e[0] === 'modal-ex-actions' && !!document.querySelector(e[1]))`));
    await open(1);
    check('dumbbell sheet retains Settings/Progress without Plates', (await items()).includes('btn-ex-settings') && (await items()).includes('btn-ex-progress') && !(await items()).includes('btn-plates'), await items());
    await esc();
    await open(2);
    check('assisted sheet retains Settings/Progress without phase controls or Plates', (await items()).includes('btn-ex-settings') && (await items()).includes('btn-ex-progress') && await p.eval(`!${sheet}.querySelector('.btn-plates, .btn-add-warmup, .btn-warmup-ramp')`), await items());
    await esc();

    console.log('== central practice capabilities replace the removed exercise actions');
    /* The controls sit in the Manage sheet; open it through the visible launcher button, as a user does. */
    check('the practice controls are behind the closed Manage sheet, not on the exercise tiles', await p.eval(`(() => { const b = document.getElementById('btn-practice-manage'), m = document.getElementById('modal-practice'); return !!b && b.checkVisibility() && m.hidden && !document.querySelector('#workout-phase-legacy .btn-add-warmup').checkVisibility(); })()`));
    await p.eval(`(() => { const b = document.getElementById('btn-practice-manage'); b.focus(); b.click(); return true; })()`); await wait(150);
    check('Manage opens the sheet with the central controls visible', await p.eval(`!document.getElementById('modal-practice').hidden && document.querySelector('#workout-phase-legacy .btn-add-warmup').checkVisibility() && document.querySelector('#workout-phase-legacy .btn-warmup-ramp').checkVisibility()`));
    await p.eval(`(document.querySelector('#workout-phase-legacy .btn-add-warmup').click(), true)`); await wait(150);
    check('central manual control adds a row without placing it inside a working exercise', await p.eval(`document.querySelectorAll('#workout-phase-legacy .warmup-item').length === 1 && !document.querySelector('#exercise-list .warmup-item')`));
    check('the action sheet stays closed', await sheetHidden());
    await p.eval(`(document.querySelector('#workout-phase-legacy .btn-warmup-ramp').click(), true)`); await wait(150);
    check('central ramp fills the same four exercise-keyed rows', await p.eval(`sessionWarmups(getPlan('xtest').exercises[0]).length === 4 && document.querySelectorAll('#workout-phase-legacy .phase-legacy-exercise')[0].querySelectorAll('.warmup-item').length === 4`));
    check('working exercise still has a single more button and no duplicate practice actions', await p.eval(`${exEl(0)}.querySelectorAll('.btn-ex-more').length === 1 && !${exEl(0)}.querySelector('.btn-add-warmup, .btn-warmup-ramp')`));
    await p.eval(`(document.getElementById('btn-practice-close').click(), true)`); await wait(100);
    check('closing the Manage sheet leaves the exercise ⋯ menu usable', await p.eval(`document.getElementById('modal-practice').hidden && ${exEl(0)}.querySelector('.btn-ex-more').checkVisibility()`));
    await p.eval(`(${exEl(0)}.querySelector('.btn-add-drop').click(), true)`); await wait(150);
    check('per-set drop action opens two visible blank columns', await p.eval(`(() => { const g = ${exEl(0)}.querySelector('.drop-group[data-parent="1"]'); return !!g && g.checkVisibility() && g.querySelectorAll('.drop-item').length === 2 && Array.from(g.querySelectorAll('input')).every((i) => i.value === ''); })()`));
    check('drop action does not open the sheet', await sheetHidden());
    await open(0);
    await p.eval(`(${sheet}.querySelector('.btn-plates').click(), true)`); await wait(150);
    check('Plates opens #modal-plates prefilled with the working weight', await p.eval(`!document.getElementById('modal-plates').hidden && document.getElementById('plate-target').value === '100'`), await p.eval(`document.getElementById('plate-target').value`));
    check('the sheet closed (plates)', await sheetHidden());
    await p.eval(`(document.getElementById('btn-plates-close').click(), true)`); await wait(100);
    check('closing the plate calculator returns focus to the ⋯ button', await p.eval(`document.activeElement && document.activeElement.classList.contains('btn-ex-more')`));
    await p.eval(`(${exEl(0)}.querySelector('.exercise-swap').click(), true)`); await wait(200);
    check('Change exercise opens the library directly with visible search', await p.eval(`!document.getElementById('modal-library').hidden && document.getElementById('lib-search').checkVisibility()`));
    check('the action sheet stays closed during swap', await sheetHidden());
    await p.eval(`(closeLibrary(), true)`);
    for (let k = 0; k < 3; k++) { await p.eval(`(${exEl(0)}.querySelector('.drop-add-column').click(), true)`); await wait(100); }
    check('at five drops the visible per-set actions are disabled', await p.eval(`${exEl(0)}.querySelectorAll('.drop-item').length === 5 && Array.from(${exEl(0)}.querySelectorAll('.btn-add-drop')).every((b) => b.checkVisibility() && b.disabled)`));

    console.log('== Escape and focus');
    await p.eval(`(${exEl(1)}.querySelector('.btn-ex-more').focus(), ${exEl(1)}.querySelector('.btn-ex-more').click(), true)`); await wait(100);
    check('opening moves focus into the sheet', await p.eval(`${sheet}.contains(document.activeElement)`));
    await esc(); await wait(100);
    check('Escape closes the sheet', await sheetHidden());
    check('focus returns to .btn-ex-more', await p.eval(`document.activeElement && document.activeElement.classList.contains('btn-ex-more') && ${exEl(1)}.contains(document.activeElement)`));
    await p.eval(`(${exEl(1)}.querySelector('.btn-ex-more').click(), document.getElementById('btn-ex-actions-close').click(), true)`); await wait(100);
    check('the close button also closes and restores focus', (await sheetHidden()) && await p.eval(`document.activeElement.classList.contains('btn-ex-more')`));

    console.log('== plan editor rows');
    await p.eval(`(startEditPlan('xtest'), true)`); await wait(300);
    const rows = `Array.from(document.querySelectorAll('#edit-list .edit-row, .edit-row'))`;
    check('every editor row has a closed details.edit-more', await p.eval(`${rows}.length === 5 && ${rows}.every((r) => { const d = r.querySelector('details.edit-more'); return d && !d.open; })`));
    check('ramp preference has one central replacement and no editor placement', await p.eval(`!document.querySelector('#edit-rows .edit-warmup-ramp') && !!document.querySelector('#workout-phase-legacy .phase-legacy-ramp')`));
    check('the link button lives inside details.edit-more', await p.eval(`${rows}.some((r) => !!r.querySelector('details.edit-more .edit-link')) && ${rows}.every((r) => !r.querySelector(':scope > .edit-link'))`));
    check('the group label stays visible with the details closed', await p.eval(`(() => { const l = document.querySelector('.edit-group-label'); return !!l && l.getBoundingClientRect().height > 0; })()`));
    check('the summary reads "More options"', await p.eval(`document.querySelector('details.edit-more > summary').textContent.trim()`) === 'More options');
    check('pre-phase-1 controls stay outside (sets to failure, both sides)', await p.eval(`${rows}.every((r) => !r.querySelector('details.edit-more .edit-unilateral') && !!r.querySelector('.edit-unilateral'))`));
    check('opening the details shows the link button', await p.eval(`(() => { const d = document.querySelector('details.edit-more'); d.open = true; return d.querySelector('.edit-link').getBoundingClientRect().height > 0; })()`));
    await wait(100);
    const chev = () => p.eval(`(() => { const d = document.querySelector('details.edit-more'); const a = getComputedStyle(d.querySelector('summary'), '::after'); return { t: a.transform, c: a.content, w: parseFloat(a.width), m: getComputedStyle(d.querySelector('summary')).listStyleType }; })()`);
    await p.eval(`(document.querySelector('details.edit-more').open = false, true)`); await wait(300);
    const cClosed = await chev();
    await p.eval(`(document.querySelector('details.edit-more').open = true, true)`); await wait(300);
    const cOpen = await chev();
    check('the summary has a visible disclosure chevron that turns when open', cClosed.c !== 'none' && cClosed.w > 0 && cClosed.m === 'none' && cClosed.t !== cOpen.t, [cClosed, cOpen]);
    /* Spojiť: riadok 0 má otvorené details; po prekreslení zostanú otvorené a ukazujú "Unlink". */
    await p.eval(`(document.querySelector('details.edit-more .edit-link').click(), true)`); await wait(150);
    check('Link: the group label is visible, details stay open, Unlink is visible', await p.eval(`(() => { const r = document.querySelectorAll('.edit-row')[0]; const d = r.querySelector('details.edit-more'); const l = r.querySelector('.edit-group-label'); const u = d.querySelector('.edit-link');
      return !!l && l.getBoundingClientRect().height > 0 && d.open && u.textContent === 'Unlink' && u.getBoundingClientRect().height > 0; })()`));
    check('rows that were not opened stay closed', await p.eval(`Array.from(document.querySelectorAll('.edit-row')).slice(1).every((r) => !r.querySelector('details.edit-more').open)`));
    await p.eval(`(document.querySelectorAll('.edit-row')[1].querySelector('.edit-move[data-move="-1"]').click(), true)`); await wait(150);
    check('moving a row keeps its open state with the row (identity, not index)', await p.eval(`Array.from(document.querySelectorAll('.edit-row')).map((r) => r.querySelector('details.edit-more').open).join()`) === 'false,true,false,false,false');
    check('the open details moved with its exercise (Bench row)', await p.eval(`document.querySelectorAll('.edit-row')[1].querySelector('.edit-name').value`) === 'Bench press' || (await p.eval(`document.querySelectorAll('.edit-row')[1].querySelector('.edit-name').value`)).startsWith('Bench'));
    await p.eval(`(document.getElementById('btn-edit-cancel').click(), true)`); await wait(300);

    console.log('== calm tile at 390 px (no drops)');
    await p.c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await p.eval(`(state.plans['xtest'].exercises = [{ id: 'bench-press', name: 'Bench', sets: 3, reps: 5, weight: 100 }], true)`);
    await p.eval(`(() => { const s = getSession(); if (s) { s.drops = {}; s.warmups = {}; } selectedPlan = 'xtest'; renderTrening(); return true; })()`); await wait(300);
    for (const theme of ['light', 'dark']) {
      await p.eval(`(document.documentElement.setAttribute('data-theme', ${J(theme)}), true)`);
      const g = await p.eval(`(() => { const e = document.querySelector('#exercise-list .exercise'); const r = e.querySelector('.set-count-row'); const rr = r.getBoundingClientRect();
        const after = Array.from(e.children).slice(Array.from(e.children).indexOf(r) + 1).filter((c) => c.querySelector && (c.matches('button') || c.querySelector('button')));
        return { n: r.querySelectorAll('button').length, h: rr.height, after: after.map((c) => c.className), more: r.querySelector('.btn-ex-more').getBoundingClientRect().width,
          over: document.documentElement.scrollWidth <= innerWidth + 1, fits: r.scrollWidth <= r.clientWidth + 1 }; })()`);
      check(theme + ': set-count controls fit with visible Change exercise', g.h <= 56 && g.over && g.fits && g.more >= 44 && await p.eval(`${exEl(0)}.querySelector('.exercise-swap').checkVisibility()`), g);
      if (process.env.GQ_SCREENSHOTS !== '0') {
      const s = await p.c.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(WORK, 'shots', 'tile-' + theme + '.png'), Buffer.from(s.data, 'base64'));
      }
    }

    console.log('== languages / RTL');
    for (const lang of ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar']) {
      await p.eval(`(setLang(${J(lang)}), renderTrening(), true)`); await wait(100);
      await open(0);
      const x = await p.eval(`({ dir: document.documentElement.dir, aria: document.querySelector('.btn-ex-more').getAttribute('aria-label'), close: document.getElementById('btn-ex-actions-close').getAttribute('aria-label'),
        title: document.getElementById('ex-actions-title').textContent, raw: ${sheet}.textContent + document.querySelector('.btn-ex-more').getAttribute('aria-label'),
        n: ${sheet}.querySelectorAll('#ex-actions-list button:not([hidden])').length,
        over: ${sheet}.querySelector('.modal').scrollWidth <= ${sheet}.querySelector('.modal').clientWidth + 1,
        miss: Object.keys(I18N.en).filter((k) => k.startsWith('exactions.') && I18N[${J(lang)}][k] === undefined) })`);
      check(lang + ': translated retained links, no raw keys or overflow', x.n >= 3 && !/exactions\./.test(x.raw) && !/exsettings\./.test(x.raw) && x.title.length > 0 && x.over && x.miss.length === 0 && x.aria.length > 5, x);
      if (lang === 'ar') {
        check('ar: right-to-left', x.dir === 'rtl');
        if (process.env.GQ_SCREENSHOTS !== '0') {
        const s = await p.c.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(WORK, 'shots', 'sheet-ar.png'), Buffer.from(s.data, 'base64'));
        }
      }
      await esc(); await wait(60);
    }
    await p.eval(`(setLang('en'), true)`);
    for (const theme of ['light', 'dark']) {
      await p.eval(`(document.documentElement.setAttribute('data-theme', ${J(theme)}), renderTrening(), true)`); await wait(150);
      await open(0); await wait(150);
      if (process.env.GQ_SCREENSHOTS !== '0') {
      const s = await p.c.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(WORK, 'shots', 'sheet-' + theme + '.png'), Buffer.from(s.data, 'base64'));
      }
      check(theme + ': sheet items are ≥ 44 px tall', await p.eval(`Array.from(${sheet}.querySelectorAll('#ex-actions-list button:not([hidden])')).every((x) => x.getBoundingClientRect().height >= 44)`));
      await esc(); await wait(60);
    }
    console.log('== outside a session and read-only segments');
    await p.eval(`(clearSession(), selectedPlan = 'xtest', renderTrening(), true)`); await wait(200);
    check('no session: one lone ⋯, no set-count buttons', await p.eval(`(() => { const e = document.querySelector('#exercise-list .exercise'); const r = e.querySelector('.set-count-row'); return !getSession() && !!r && r.querySelectorAll('button').length === 1 && !!r.querySelector('.btn-ex-more') && e.querySelectorAll('.btn-ex-more').length === 1; })()`));
    await open(0);
    check('no session: no swap item, Plates present for the barbell', await p.eval(`!${sheet}.querySelector('.exercise-swap') && !!${sheet}.querySelector('.btn-plates')`), await items());
    await esc(); await wait(60);
    await p.eval(`(ensureSession(getPlan('xtest')), saveState(), renderTrening(), true)`); await wait(200);
    await p.eval(`(${exEl(0)}.querySelectorAll('.set-item:not(.drop-item) .set-btn')[0].click(), true)`);   // 1 hotová séria pred výmenou
    await p.eval(`(${exEl(0)}.querySelector('.btn-add-drop').click(), true)`); await wait(150);
    await p.eval(`(${exEl(0)}.querySelector('.exercise-swap').click(), true)`); await wait(200);
    await p.eval(`(() => { const i = document.getElementById('lib-search'); i.value = 'Hammer curl'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await wait(200);
    await p.eval(`(Array.from(document.querySelectorAll('#modal-library [data-exercise-id="hammer-curl"]')).find((e) => e.checkVisibility()).click(), true)`); await wait(100);
    check('logged set requires confirmation before changing exercise', await p.eval(`!document.getElementById('modal-generic').hidden && /stay|keep|preserv/i.test(document.getElementById('generic-text').textContent)`));
    await p.eval(`(document.getElementById('btn-generic-cancel').click(), true)`);
    check('cancel leaves the original working card unchanged', await p.eval(`!document.querySelector('#exercise-list .exercise-closed') && ${exEl(0)}.querySelector('.exercise-name').innerText.includes('Bench')`));
    await p.eval(`(closeLibrary(), ${exEl(0)}.querySelector('.exercise-swap').click(), true)`); await wait(100);
    await p.eval(`(() => { const i = document.getElementById('lib-search'); i.value = 'Hammer curl'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await wait(200);
    await p.eval(`(Array.from(document.querySelectorAll('#modal-library [data-exercise-id="hammer-curl"]')).find((e) => e.checkVisibility()).click(), true)`); await wait(100);
    await p.eval(`(document.getElementById('btn-generic-ok').click(), true)`); await wait(300);
    check('read-only original keeps drops but offers neither more nor change controls', await p.eval(`(() => { const c = document.querySelector('#exercise-list .exercise.exercise-closed'); return !!c && !c.querySelector('.btn-ex-more, .exercise-swap, .btn-add-drop') && c.querySelectorAll('.drop-item').length >= 1; })()`));
    check('the replacement tile has its own ⋯', await p.eval(`(() => { const t = Array.from(document.querySelectorAll('#exercise-list .exercise:not(.exercise-closed)')); return t.length >= 1 && t.every((e) => e.querySelectorAll('.btn-ex-more').length === 1); })()`));

    console.log('== draft-only replacement and logged extras');
    const freshBench = () => p.eval(`(() => { closeLibrary(); clearSession(); state.plans.xtest.exercises = [{ id: 'bench-press', name: 'Bench', sets: 3, reps: 5, weight: 100 }]; selectedPlan = 'xtest'; ensureSession(getPlan('xtest')); saveState(); renderTrening(); return true; })()`);
    const chooseHammer = async () => {
      await p.eval(`(${exEl(0)}.querySelector('.exercise-swap').click(), true)`); await wait(100);
      await p.eval(`(() => { const i = document.getElementById('lib-search'); i.value = 'Hammer curl'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await wait(200);
      await p.eval(`(Array.from(document.querySelectorAll('#modal-library [data-exercise-id="hammer-curl"]')).find((e) => e.checkVisibility()).click(), true)`); await wait(150);
    };
    await freshBench();
    const unchangedPlan = await p.eval(`JSON.stringify(state.plans.xtest)`);
    await p.eval(`(() => { const i = ${exEl(0)}.querySelector('input.set-weight'); i.scrollIntoView({ block: 'center' }); i.focus({ preventScroll: true }); i.select(); return true; })()`); await wait(250);
    const editScroll = await p.eval(`window.scrollY`);
    await p.c.send('Input.insertText', { text: '95' });
    await p.c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await p.c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await wait(250);
    check('keyboard value editing does not scroll or mark a set', Math.abs((await p.eval(`window.scrollY`)) - editScroll) <= 1 && await p.eval(`totalSetsDone() === 0`));
    await p.eval(`(${exEl(0)}.querySelector('.exercise-swap').click(), true)`); await wait(100);
    check('compact replacement shows search and no visible media or add action', await p.eval(`(() => { const m = document.getElementById('modal-library'); return document.getElementById('lib-search').checkVisibility() && !Array.from(m.querySelectorAll('img, video, iframe, [data-lib-action="add"]')).some((e) => e.checkVisibility()); })()`));
    await p.eval(`(closeLibrary(), true)`);
    await chooseHammer();
    check('draft-only replacement is immediate, without a locked original or confirmation', await p.eval(`document.getElementById('modal-generic').hidden && !document.querySelector('#exercise-list .exercise-closed') && ${exEl(0)}.querySelector('.exercise-name').innerText.includes('Hammer')`));
    check('replacement leaves the plan intact and Add exercise remains separate', await p.eval(`JSON.stringify(state.plans.xtest)`) === unchangedPlan && await p.eval(`document.getElementById('btn-session-add-exercise').checkVisibility()`));
    for (const kind of ['warmup', 'drop']) {
      await freshBench();
      await p.eval(`(() => { const e = getPlan('xtest').exercises[0]; ${kind === 'warmup' ? 'addWarmup(e); updateWarmup(e, 0, { w: 20, r: 5, done: true });' : 'addDrop(e, 0); updateDrop(e, 0, { w: 50, r: 5, done: true });'} renderTrening(); return true; })()`);
      await chooseHammer();
      check(kind + '-only logged work requires confirmation without main sets', await p.eval(`totalSetsDone() === 0 && !document.getElementById('modal-generic').hidden && !document.querySelector('#exercise-list .exercise-closed')`));
      await p.eval(`(document.getElementById('btn-generic-cancel').click(), closeLibrary(), true)`);
    }
    console.log('== saved custom replacement');
    await freshBench();
    const unchangedCustomPlan = await p.eval(`JSON.stringify(state.plans.xtest)`);
    const savedId = await p.eval(`(() => { const r = registerCustomActivity('Zercher squat variant', 'strength', 'biceps'); return r.activity ? r.activity.id : null; })()`);
    check('saved strength activity is replacement-eligible and resolves with its muscle', !!savedId && await p.eval(`(() => { const r = libraryStrengthExercise(${J(savedId)}); return isLibraryReplacementEligible(${J(savedId)}, currentPlan()) && r.kind === 'saved' && r.muscles.primary === 'biceps'; })()`));
    check('plan exercise is not replacement-eligible', await p.eval(`!isLibraryReplacementEligible('bench-press', currentPlan())`));
    await p.eval(`(${exEl(0)}.querySelector('.exercise-swap').click(), true)`); await wait(100);
    await p.eval(`(pickReplacement(${J(savedId)}), true)`); await wait(200);
    check('saved custom replaces the slot without confirmation, plan untouched', await p.eval(`document.getElementById('modal-generic').hidden && ${exEl(0)}.querySelector('.exercise-name').innerText.includes('Zercher')`) && await p.eval(`JSON.stringify(state.plans.xtest)`) === unchangedCustomPlan);
    check('replacement keeps identity and primary muscle and is no longer eligible', await p.eval(`(() => { const s = getSession().substituted; const ex = Object.values(s)[0][0].ex; return ex.id === ${J(savedId)} && ex.muscles.primary === 'biceps' && !isLibraryReplacementEligible(${J(savedId)}, currentPlan()); })()`));

    check('no exceptions', p.errors.length === 0, p.errors);
    check('no console errors', logs.length === 0, logs);
  } catch (e) {
    check('test error', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' | '));
  } finally {
    b.killHard(true);
    await server.close();
  }
  console.log('\n==== checks: ' + pass + ' passed, ' + fail + ' failed ====');
  process.exit(fail ? 1 : 0);
})();
