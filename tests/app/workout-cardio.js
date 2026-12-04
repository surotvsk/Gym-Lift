'use strict';
/* Real Chrome: cardio-only and mixed sessions, workout history and v126 round-trip.
   GQ_OLD_ROOT optionally points at a disposable v126 static checkout. */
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
    const baseline = await ev(`({activities: state.activities.length, history: state.history.length})`);
    await click('#btn-start-cardio');
    assert.equal(await visible('#modal-cardio'), true);
    const kinds = await ev(`Array.from(document.querySelector('#cardio-kind').options, o => o.value)`);
    for (const kind of ['run', 'walk', 'cycle', 'row', 'elliptical', 'stairs', 'custom']) assert.ok(kinds.includes(kind), kind);
    await set('#cardio-kind', 'stairs');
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
      await old.set('#he-note', 'Edited on v126');
      await old.click('#btn-he-save');
      const oldSync = await old.ev('JSON.stringify(syncScope(state))');
      assert.deepEqual(JSON.parse(oldSync).history.at(-1).cardio, record.cardio);
      await importJson(oldSync);
      assert.equal(await ev('state.history.at(-1).note'), 'Edited on v126');
      assert.deepEqual(await ev('state.history.at(-1).cardio'), record.cardio);
      console.log('PASS v126 JSON restore, history edit and legacy sync payload round-trip');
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
    assert.deepEqual(p.errors, []);
    assert.equal(p.console.some((line) => /^error:/.test(line)), false);
    console.log('PASS mixed cardio, custom label, strength totals and saved order');
  } finally {
    for (const b of browsers) b.killHard(true);
    await Promise.all(servers.map((s) => s.close()));
    fs.rmSync(work, { recursive: true, force: true });
  }
})().catch((err) => { console.error(err); process.exitCode = 1; });
