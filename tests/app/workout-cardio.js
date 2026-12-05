'use strict';
/* Real Chrome: cardio timer, manual logging, workout history and a legacy round-trip.
   GQ_OLD_ROOT optionally points at a disposable pre-stopwatch static checkout. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const port = Number(process.env.GQ_TEST_PORT) || 8471;
const debug = Number(process.env.GQ_DEBUG_PORT) || 10471;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-workout-cardio-'));
process.env.GQ_COMMUNITY_CONFIG = path.join(work, 'config.js');
fs.writeFileSync(process.env.GQ_COMMUNITY_CONFIG, "window.GYMQUEST_COMMUNITY = { supabaseUrl: '', supabaseAnonKey: '' };\n");
const { startServer, Browser, waitFor } = require('../sync/lib');
const J = JSON.stringify;
const oldRoot = process.env.GQ_OLD_ROOT;
const strength = '#exercise-list .exercise:not(.cardio-exercise)';
const cardio = '#exercise-list .cardio-exercise';
const base = (p) => 'http://localhost:' + p + '/';

function controls(p) {
  const ev = (expr) => p.eval(expr);
  const click = (sel) => ev(`(() => { const el = document.querySelector(${J(sel)}); if (!el || el.disabled || !el.getClientRects().length) throw Error('Unavailable: ' + ${J(sel)}); el.click(); return true; })()`);
  const set = (sel, val) => ev(`(() => { const el = document.querySelector(${J(sel)}); if (!el || !el.getClientRects().length) throw Error('Unavailable: ' + ${J(sel)}); el.value = ${J(val)}; for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true })); return true; })()`);
  const visible = (sel) => ev(`!!document.querySelector(${J(sel)})?.getClientRects().length`);
  const text = (sel) => ev(`document.querySelector(${J(sel)})?.innerText || ''`);
  const order = () => ev(`Array.from(document.querySelectorAll(${J(cardio)}), el => el.dataset.cardioId)`);
  const open = async (url) => {
    await p.navigate(url);
    await ev(`(() => { const m = document.getElementById('modal-setup'); if (!m.hidden) document.getElementById('btn-setup-ok').click(); setLang('en'); return true; })()`);
  };
  const importJson = async (payload) => {
    await ev(`(importFile(new File([${J(payload)}], 'backup.json', { type:'application/json' })), true)`);
    await waitFor(() => visible('#btn-generic-ok'), 3000, 'JSON restore confirmation');
    await click('#btn-generic-ok');
  };
  const add = async (opener, kind, minutes, populate) => {
    await click(opener);
    await set('#cardio-kind', kind);
    await click('#cardio-manual');
    await set('#cardio-minutes', String(minutes));
    if (populate) await populate();
    await click('#cardio-save');
    assert.equal(await visible('#modal-cardio'), false);
  };
  return { ev, click, set, visible, text, order, open, importJson, add };
}

(async () => {
  const servers = [], browsers = [];
  const newPage = async (label, dir, hp, dp) => {
    servers.push(await startServer(hp, { new: dir }));
    const b = new Browser(label, dp, work);
    browsers.push(b);
    const p = await b.launch();
    const c = controls(p);
    await c.open(base(hp));
    return { p, ...c };
  };
  try {
    const n = await newPage('new', root, port, debug);
    const { p, ev, click, set, visible, text, order, add, importJson } = n;
    await p.c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 });
    await ev(`(switchTab('trening'), true)`);
    assert.equal(await ev(`document.getElementById('btn-start-cardio').getBoundingClientRect().bottom < innerHeight`), true, 'cardio entry on the first mobile screen');
    const baseline = await ev(`({activities: state.activities.length, history: state.history.length})`);
    await click('#btn-start-cardio');
    assert.equal(await visible('#modal-cardio'), true);
    const kinds = await ev(`Array.from(document.querySelector('#cardio-kind').options, o => o.value)`);
    for (const kind of ['run', 'walk', 'cycle', 'row', 'elliptical', 'stairs', 'custom']) assert.ok(kinds.includes(kind), kind);
    await set('#cardio-kind', 'stairs');
    await click('#cardio-manual');
    assert.equal(await visible('#cardio-distance'), false, 'stairs does not ask for distance');
    await set('#cardio-kind', 'custom');
    assert.equal(await visible('#cardio-custom'), true);
    await ev(`document.getElementById('cardio-save').click()`);
    assert.equal(await visible('#modal-cardio'), true, 'empty duration cannot start a workout');
    assert.equal(await ev('!!getSession()'), false);
    await set('#cardio-kind', 'run');
    await set('#cardio-minutes', '10');
    await set('#cardio-distance', '1.5');
    await click('#cardio-save');
    await add('#btn-add-cardio', 'cycle', 20, () => set('#cardio-distance', '5'));
    await add('#btn-add-cardio', 'run', 3);
    const initial = await order();
    assert.equal(new Set(initial).size, 3, 'repeating a machine creates a new entry');
    await click(`${cardio}[data-cardio-id=${J(initial[1])}] .cardio-up`);
    const reordered = [initial[1], initial[0], initial[2]];
    assert.deepEqual(await order(), reordered);
    await p.reload();
    await ev(`(switchTab('trening'), true)`);
    assert.deepEqual(await order(), reordered, 'same order after reload');
    assert.equal(await ev('totalSetsDone()'), 0);
    await click('#btn-finish-workout');
    await click('#btn-confirm-ok');
    const record = await ev('state.history.at(-1)');
    assert.deepEqual(record.exercises, []);
    assert.equal(record.xp, 0);
    assert.deepEqual(record.cardio.map(({ kind, seconds }) => [kind, seconds]), [['cycle', 1200], ['run', 600], ['run', 180]]);
    assert.deepEqual(await ev(`({activities: state.activities.length, history: state.history.length})`), { ...baseline, history: baseline.history + 1 });
    if (await visible('#btn-result-close')) await click('#btn-result-close');
    await ev(`(switchTab('pokrok'), setPokrokView('progress'), true)`);
    const history = await text('#history-list');
    assert.match(history, /bike|cycl/i);
    assert.match(history, /treadmill|run/i);
    assert.match(history, /33/);
    assert.ok(history.search(/bike|cycl/i) < history.search(/treadmill|run/i));
    console.log('PASS cardio-only, three machine logs, reorder, reload, history and one save');

    const backup = await ev('backupPayload()');
    const sync = await ev('JSON.stringify(syncScope(state))');
    assert.deepEqual(JSON.parse(backup).history.at(-1).cardio, record.cardio);
    assert.deepEqual(JSON.parse(sync).history.at(-1).cardio, record.cardio);
    await importJson(backup);
    assert.deepEqual(await ev('state.history.at(-1).cardio'), record.cardio);
    if (oldRoot) {
      const old = await newPage('old', oldRoot, port + 1, debug + 1);
      await old.importJson(backup);
      await old.ev(`(openHistoryEdit(${J(record.id)}), true)`);
      await old.set('#he-note', 'Edited in the older release');
      await old.click('#btn-he-save');
      const oldSync = await old.ev('JSON.stringify(syncScope(state))');
      assert.deepEqual(JSON.parse(oldSync).history.at(-1).cardio, record.cardio);
      await importJson(oldSync);
      assert.equal(await ev('state.history.at(-1).note'), 'Edited in the older release');
      assert.deepEqual(await ev('state.history.at(-1).cardio'), record.cardio);
      console.log('PASS older release JSON restore, history edit and legacy sync payload round-trip');
    }

    await ev(`(() => {
      const plan = { id: 'cardio-mixed', customName: 'Mixed', builtin: false, exercises: [
        { id:'bench-press', name:'Bench', sets:1, reps:5, weight:40 },
        { id:'dumbbell-row', name:'Row', sets:1, reps:8, weight:10 }
      ] };
      state.plans[plan.id] = plan; state.planOrder.push(plan.id);
      selectedPlan = plan.id; switchTab('trening'); renderTrening(); return true;
    })()`);
    await click('#tr-start');
    await click(`${strength} .set-btn.sq`);
    await add('#btn-add-cardio', 'custom', 5, () => set('#cardio-custom', 'Ski erg'));
    const mixedId = (await order())[0];
    await click(`${cardio}[data-cardio-id=${J(mixedId)}] .cardio-up`);
    assert.deepEqual(await ev(`Array.from(document.querySelectorAll('#exercise-list .exercise'), e => e.querySelector('.exercise-name')?.textContent || e.dataset.cardioId)`), ['Bench press', 'Ski erg', 'Dumbbell row']);
    assert.equal(await ev('totalSetsDone()'), 1);
    await click('#btn-finish-workout');
    await click('#btn-confirm-ok');
    const mixed = await ev('state.history.at(-1)');
    assert.equal(mixed.cardio[0].before, 1);
    assert.equal(mixed.exercises.reduce((n, ex) => n + ex.setsDone, 0), 1);
    assert.equal(await ev('state.activities.length'), baseline.activities);
    if (await visible('#btn-result-close')) await click('#btn-result-close');
    await ev(`(openHistoryEdit(${J(mixed.id)}), true)`);
    await set('#he-exercises input[data-f="weight"]', '90');
    const historyEdit = '#he-cardio [data-he-cardio]';
    await click(historyEdit);
    await set('#cardio-distance', '0.001');
    await click('#cardio-save');
    await click(historyEdit);
    await set('#cardio-minutes', '7');
    await click('#cardio-save');
    await click('#btn-he-cancel');
    await p.reload();
    const edited = await ev(`state.history.find(w => w.id === ${J(mixed.id)})`);
    assert.equal(edited.exercises[0].weight, mixed.exercises[0].weight, 'cardio save does not commit draft strength changes');
    assert.equal(edited.cardio[0].distanceKm, 0.001, 'editing duration preserves exact distance');
    assert.equal(edited.cardio[0].seconds, 420);

    await ev(`(selectedPlan = 'cardio-mixed', switchTab('trening'), renderTrening(), true)`);
    await click('#tr-start');
    await click(`${strength} .exercise-swap`);
    await set('#lib-search', 'machine chest press');
    const picked = await ev(`document.querySelector('#library-body .lib-row').dataset.exerciseId`);
    await click('#library-body .lib-row');
    await click(`${strength} .set-btn.sq`);
    await add('#btn-add-cardio', 'run', 3);
    await click(`${cardio} .cardio-up`);
    const rebuilt = await ev(`(async () => {
      const s = getSession(), at = Date.now(), template = wearTemplate(currentPlan(), true);
      const watch = await wearFinalizeTemplate(template);
      const j = wearReconstruct({ sessionId: s.id, planId: s.planId, baselineRevision: template.baselineRevision, template,
        ackSeq: 2, ops: [{seq: 1, type: 'start', at}, {seq: 2, type: 'finish', at}] });
      return { names: watch.slots.map(slot => slot.name), exercises: j.template.exercises.map(e => e.exId),
        cardio: j.template.cardio, latest: wearSessionRevision(s) };
    })()`);
    assert.deepEqual(rebuilt.exercises, [picked, 'dumbbell-row']);
    assert.equal(rebuilt.names.length, 2, 'watch does not expose a closed, unused exercise');
    assert.equal(rebuilt.cardio[0].before, 1, 'watch history keeps cardio between the same saved strength rows');
    await click(`${cardio} .cardio-edit`);
    await set('#cardio-minutes', '4');
    await click('#cardio-save');
    assert.notEqual(await ev('wearSessionRevision(getSession())'), rebuilt.latest, 'cardio edits invalidate an older watch baseline');
    await click('#btn-finish-workout');
    await click('#btn-confirm-ok');
    const phone = await ev('state.history.at(-1)');
    assert.deepEqual(phone.exercises.map(e => e.exId), rebuilt.exercises);
    assert.equal(phone.cardio[0].before, rebuilt.cardio[0].before);
    console.log('PASS isolated History drafts, exact distance, Wear order and stale baseline');

    /* Reusable custom cardio: inline create, preserved draft, optional distance, duplicates, library entry, backup. */
    if (await visible('#btn-result-close')) await click('#btn-result-close');
    await ev(`(switchTab('trening'), true)`);
    await click('#btn-start-cardio');
    await click('#cardio-manual');
    await set('#cardio-minutes', '12');
    await set('#cardio-distance', '3');
    await ev(`document.getElementById('cardio-more').open = true`);
    await set('#cardio-seconds', '13');
    await set('#cardio-calories', '50');
    await set('#cardio-hr', '135');
    await set('#cardio-speed', '13.5');
    await set('#cardio-incline', '4.5');
    await click('#cardio-create-btn');
    assert.equal(await visible('#cardio-new-field'), true);
    assert.equal(await visible('#cardio-save'), false, 'only the activity can be saved while entering its name');
    assert.equal(await ev('nativeBack()'), 'view');
    assert.equal(await visible('#cardio-new-field'), false, 'Back leaves the workout detail form open');
    assert.equal(await ev(`document.getElementById('cardio-minutes').value`), '12');
    await click('#cardio-create-btn');
    await set('#cardio-new-name', 'Run');
    await ev(`document.getElementById('cardio-new-name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    assert.equal(await visible('#cardio-new-error'), true, 'built-in name is rejected');
    await set('#cardio-new-name', 'Ski erg');
    await ev(`document.getElementById('cardio-new-name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    assert.equal(await visible('#modal-cardio'), true, 'Enter in the name field does not save the workout');
    assert.equal(await ev('!!getSession()'), false);
    assert.equal(await visible('#cardio-new-field'), false);
    assert.deepEqual(await ev(`({ kind: document.getElementById('cardio-kind').value.startsWith('saved:'), min: document.getElementById('cardio-minutes').value, dist: document.getElementById('cardio-distance').value })`), { kind: true, min: '12', dist: '3' });
    assert.equal(await ev('savedCustomActivities().length'), 1);
    await click('#cardio-create-btn');
    await set('#cardio-new-name', '  ski   ERG ');
    await click('#cardio-new-save');
    assert.equal(await ev('savedCustomActivities().length'), 1, 'identical name reuses the saved activity');
    assert.equal(await ev(`Array.from(document.querySelector('#cardio-kind').options).filter(o => o.textContent === 'Ski erg').length`), 1);
    await click('#cardio-save');
    assert.deepEqual(await ev(`(({ kind, name, seconds, distanceKm, calories, heartRate, speedKmh, incline }) => ({ kind, name, seconds, distanceKm, calories, heartRate, speedKmh, incline }))(getSession().cardio[0])`),
      { kind: 'custom', name: 'Ski erg', seconds: 733, distanceKm: 3, calories: 50, heartRate: 135, speedKmh: 13.5, incline: 4.5 });
    const savedValue = await ev(`Array.from(document.querySelector('#cardio-kind').options).find(o => o.textContent === 'Ski erg').value`);
    await add('#btn-add-cardio', savedValue, 5);
    assert.equal(await ev('getSession().cardio[1].distanceKm'), undefined, 'distance stays optional');
    assert.equal(await ev('getSession().cardio[1].name'), 'Ski erg');
    assert.deepEqual(await ev(`registerCustomActivity('ski erg', 'strength', MUSCLE_CODES[0]).error`), 'library.customDuplicate');
    const lib = await ev(`(() => { const a = savedCustomActivities()[0]; openLibrary('browse'); return a; })()`);
    assert.equal(await ev(`openLibraryCardio({ id: 'cx-missing' })`), false);
    assert.equal(await visible('#modal-library'), true, 'invalid context keeps the library open');
    assert.equal(await ev(`openLibraryCardio(${J(lib)})`), true);
    assert.equal(await visible('#modal-library'), false);
    assert.equal(await ev(`document.getElementById('cardio-kind').value`), 'saved:' + lib.id);
    assert.equal(await ev('cardioSheetCtx.mode'), 'add', 'running session opens Add cardio');
    await click('#btn-cardio-cancel');
    await click('#btn-add-cardio');
    await click('#cardio-manual');
    await set('#cardio-minutes', '9');
    await ev('clearSession()');
    await click('#cardio-save');
    assert.equal(await visible('#modal-cardio'), true);
    assert.equal(await ev('getSession()'), null, 'an Add sheet left open after workout finish cannot start a new one');
    assert.match(await text('#cardio-error'), /workout changed/);
    await click('#btn-cardio-cancel');
    const backupCustom = await ev('backupPayload()');
    assert.deepEqual(JSON.parse(backupCustom).customActivities, [lib]);
    await importJson(backupCustom);
    assert.deepEqual(await ev('savedCustomActivities()'), [lib]);
    assert.equal(await ev('stateMeaningful({ customActivities: savedCustomActivities() })'), true);
    console.log('PASS reusable custom cardio, preserved fields, duplicates, library entry and backup');

    await ev(`(switchTab('trening'), true)`);
    const clock = '#workout-cardio-clock';
    const step = (ms) => ev(`(Date.now = (() => { const time = Date.now() + ${ms}; return () => time; })(), true)`);
    const reloadAt = async (ms) => {
      const time = await ev(`Date.now() + ${ms}`);
      const { identifier } = await p.c.send('Page.addScriptToEvaluateOnNewDocument', { source: `Date.now = () => ${time};` });
      await p.reload();
      await p.c.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
      await ev(`(switchTab('trening'), true)`);
    };
    await step(0);
    await click('#btn-start-cardio');
    assert.equal(await visible('#cardio-minutes'), false, 'the activity and stopwatch are the first step');
    for (const lang of ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar']) {
      await ev(`(setLang(${J(lang)}), true)`);
      assert.notEqual(await text('#cardio-start-timer'), 'cardio.timerStart', lang);
      assert.notEqual(await text('#cardio-manual'), 'cardio.manual', lang);
      assert.equal(await ev(`document.querySelector('#cardio-start-timer').getBoundingClientRect().right <= innerWidth`), true, lang);
    }
    await ev(`(setLang('en'), true)`);
    await set('#cardio-kind', 'cycle');
    await click('#cardio-start-timer');
    const timerId = await ev('getSession().cardioTimer.id');
    await reloadAt(65000);
    await click('#cardio-timer-toggle');
    assert.equal(await text(clock), '1:05');
    await reloadAt(180000);
    assert.equal(await text(clock), '1:05', 'paused background time must not count');
    await click('#cardio-timer-toggle');
    await step(12000);
    await click('#cardio-timer-finish');
    assert.equal(await ev('getSession().cardioTimer.runningSince'), null);
    assert.deepEqual(await ev(`['cardio-minutes', 'cardio-seconds'].map(id => document.getElementById(id).value)`), ['1', '17']);
    await click('#btn-cardio-cancel');
    await reloadAt(20000);
    assert.equal(await text(clock), '1:17', 'cancel and reload leave the finished timer paused');
    await click('#btn-finish-workout');
    assert.equal(await visible('#modal-confirm'), false, 'no workout completion before the duration is saved');
    const pausedDisk = await ev('JSON.parse(localStorage.getItem(STORAGE_KEY)).activeSession');
    assert.equal(await ev(`Object.hasOwn(JSON.parse(backupPayload()), 'activeSession') || Object.hasOwn(syncScope(state), 'activeSession')`), false);
    await ev(`(sessionStorage.setItem('gq_test_lsfail', JSON.stringify([STORAGE_KEY])), true)`);
    try { await click('#cardio-save'); }
    finally { await ev(`(sessionStorage.removeItem('gq_test_lsfail'), true)`); }
    assert.equal(await visible('#modal-cardio'), true, 'failed save leaves details available to retry');
    assert.equal(await visible('#cardio-error'), true);
    assert.deepEqual(await ev('getSession().cardioTimer'), pausedDisk.cardioTimer);
    assert.deepEqual(await ev('JSON.parse(localStorage.getItem(STORAGE_KEY)).activeSession'), pausedDisk);
    assert.deepEqual(await ev('sessionCardio()'), []);
    await click('#cardio-save');
    assert.equal(await visible('#modal-confirm'), true);
    await click('#btn-confirm-ok');
    const timed = await ev('state.history.at(-1)');
    assert.equal(timed.exercises.length, 0);
    assert.deepEqual(timed.cardio, [{ id: timerId, kind: 'cycle', before: 0, seconds: 77 }]);
    if (await visible('#btn-result-close')) await click('#btn-result-close');
    await ev(`(switchTab('trening'), true)`);
    await ev(`(startActivity('run'), true)`);
    const standalone = await ev('getActiveActivity()');
    await click('#btn-start-cardio');
    await click('#cardio-start-timer');
    await click('#btn-generic-cancel');
    assert.deepEqual(await ev('getActiveActivity()'), standalone, 'declining leaves the existing standalone run intact');
    assert.equal(await ev('getSession()'), null);
    await click('#cardio-start-timer');
    await click('#btn-generic-ok');
    assert.equal(await ev('getActiveActivity()'), null);
    await click('#cardio-timer-discard');
    await click('#btn-generic-ok');
    assert.equal(await ev('getSession()'), null, 'discard an otherwise-empty quick workout');
    assert.equal(await ev('state.history.at(-1).id'), timed.id);
    console.log('PASS mobile stopwatch, running and paused reload, save before finish, optional distance and discard');
    assert.deepEqual(p.errors, []);
    const storageErrors = p.console.filter(line => /^error:/.test(line));
    assert.equal(storageErrors.length, 1);
    assert.match(storageErrors[0], /Nepodarilo sa uložiť dáta.*QuotaExceededError/);
    console.log('PASS failed write retained the paused timer; retry saved exactly once');
    console.log('PASS mixed cardio, custom label, strength totals and saved order');
  } finally {
    for (const b of browsers) b.killHard(true);
    await Promise.all(servers.map((s) => s.close()));
    fs.rmSync(work, { recursive: true, force: true });
  }
})().catch((err) => { console.error(err); process.exitCode = 1; });
