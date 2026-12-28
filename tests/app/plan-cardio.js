'use strict';
/* Real Chrome: cardio inside a workout plan (editor, library, planned cards in a workout, history, backup, share,
   Wear fingerprint, six languages). GQ_OLD_ROOT optionally points at a disposable older static checkout. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const port = Number(process.env.GQ_TEST_PORT) || 8481;
const debug = Number(process.env.GQ_DEBUG_PORT) || 10481;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-plan-cardio-'));
process.env.GQ_COMMUNITY_CONFIG = path.join(work, 'config.js');
fs.writeFileSync(process.env.GQ_COMMUNITY_CONFIG, "window.GYMQUEST_COMMUNITY = { supabaseUrl: '', supabaseAnonKey: '' };\n");
const { startServer, Browser, waitFor } = require('../sync/lib');
const J = JSON.stringify;
const oldRoot = process.env.GQ_OLD_ROOT;
const rowSel = '#edit-cardio-rows .edit-cardio-row';

function controls(p) {
  const ev = (expr) => p.eval(expr);
  const click = (sel) => ev(`(() => { const el = document.querySelector(${J(sel)}); if (!el || el.disabled || !el.getClientRects().length) throw Error('Unavailable: ' + ${J(sel)}); el.click(); return true; })()`);
  const set = (sel, val) => ev(`(() => { const el = document.querySelector(${J(sel)}); if (!el || !el.getClientRects().length) throw Error('Unavailable: ' + ${J(sel)}); el.value = ${J(val)}; for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true })); return true; })()`);
  const visible = (sel) => ev(`!!document.querySelector(${J(sel)})?.getClientRects().length`);
  const text = (sel) => ev(`document.querySelector(${J(sel)})?.innerText || ''`);
  const open = async (url) => {
    await p.navigate(url);
    await ev(`(() => { const m = document.getElementById('modal-setup'); if (!m.hidden) document.getElementById('btn-setup-ok').click(); setLang('en'); return true; })()`);
  };
  const importJson = async (payload) => {
    await ev(`(importFile(new File([${J(payload)}], 'backup.json', { type:'application/json' })), true)`);
    await waitFor(() => visible('#btn-generic-ok'), 3000, 'JSON restore confirmation');
    await click('#btn-generic-ok');
  };
  return { ev, click, set, visible, text, open, importJson };
}

const PLAN = `(() => {
  const plan = { id: 'pc-plan', customName: 'Cardio mix', builtin: false, exercises: [
    { id: 'bench-press', name: 'Bench', sets: 1, reps: 5, weight: 40, builtin: true },
    { id: 'dumbbell-row', name: 'Row', sets: 1, reps: 8, weight: 10, builtin: true },
    { id: 'barbell-back-squat', name: 'Squat', sets: 1, reps: 5, weight: 60, builtin: true } ] };
  state.plans[plan.id] = plan; state.planOrder.push(plan.id); saveState();
  selectedPlan = plan.id; switchTab('trening'); renderTrening(); return true;
})()`;

(async () => {
  const servers = [], browsers = [];
  const newPage = async (label, dir, hp, dp) => {
    servers.push(await startServer(hp, { new: dir }));
    const b = new Browser(label, dp, work);
    browsers.push(b);
    const p = await b.launch();
    const c = controls(p);
    await c.open('http://localhost:' + hp + '/');
    return { p, ...c };
  };
  try {
    const n = await newPage('new', root, port, debug);
    const { p, ev, click, set, visible, text, importJson } = n;
    await p.c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 });

    /* 1. Pure cleaning: junk dropped, clamped, deduped, capped, sorted, idempotent; plans without cardio stay identical. */
    const pure = await ev(`(() => {
      const raw = [
        { id: 'a', kind: 'run', minutes: 30, distanceKm: 5, before: 2 }, { id: 'a', kind: 'walk', before: 0 },
        { kind: 'flying', before: 1 }, { id: 'c', kind: 'custom', name: '   ', before: 1 }, null, 'x', [],
        { id: 'd', kind: 'stairs', minutes: 9999, distanceKm: 3, before: 99 },
        { id: 'e', kind: 'custom', name: 'Plávanie', distanceKm: 0.4, before: -4 },
        { id: 'f', kind: 'cycle', minutes: 12.4, distanceKm: -1, before: 'x' } ];
      const once = cleanPlanCardio(raw, 3);
      const many = cleanPlanCardio(Array.from({ length: 30 }, (_, i) => ({ kind: 'run', before: i % 3 })), 3);
      const sample = { id: 'x', builtin: false, customName: 'P', exercises: [{ id: 'bench-press', name: 'Bench', sets: 3, reps: 10, weight: 0 }] };
      const saved = JSON.stringify(sample);
      state.plans.x = JSON.parse(saved); normalizePlans();
      return { once, twice: cleanPlanCardio(once, 3), many: many.length, manyIds: new Set(many.map(c => c.id)).size,
        sorted: once.every((c, i) => !i || once[i - 1].before <= c.before),
        legacy: JSON.stringify(state.plans.x) === JSON.stringify(Object.assign({}, JSON.parse(saved))) && !('cardio' in state.plans.x),
        legacyKeys: Object.keys(state.plans.x) };
    })()`);
    assert.deepEqual(pure.twice, pure.once, 'cleaning is idempotent');
    assert.equal(pure.many, 10, 'at most 10 items');
    assert.equal(pure.manyIds, 10, 'unique ids');
    assert.ok(pure.sorted, 'sorted by before');
    assert.deepEqual(pure.once.map((c) => c.kind), ['walk', 'swim', 'run', 'stairs', 'cycle'], 'junk dropped, swim name folded, order by before');
    assert.equal(pure.once.find((c) => c.kind === 'stairs').minutes, undefined, 'minutes above 1440 dropped');
    assert.equal(pure.once.find((c) => c.kind === 'stairs').distanceKm, undefined, 'stairs has no distance');
    assert.equal(pure.once.find((c) => c.kind === 'stairs').before, 3, 'before clamped to the exercise count');
    assert.equal(pure.once.find((c) => c.kind === 'cycle').minutes, 12);
    assert.equal(new Set(pure.once.map((c) => c.id)).size, pure.once.length, 'duplicate ids repaired');
    assert.ok(!pure.legacyKeys.includes('cardio'), 'plan without cardio gets no cardio key: ' + pure.legacyKeys);
    const metrics = await ev(`(() => { state.settings.bodyUnits = 'imperial';
      const km = displayToKmFor(100, 'swim');
      const entry = cleanWorkoutCardio([{ kind: 'custom', name: 'Swimming', seconds: 60, distanceKm: km, before: 0 }], 0)[0];
      const text = formatDistanceValue(entry.distanceKm, cardioEffKind(entry)); state.settings.bodyUnits = 'metric'; return { km: entry.distanceKm, text }; })()`);
    assert.equal(metrics.text, '100 yd', '100 yd survives rounding: ' + metrics.km);
    console.log('PASS pure plan cardio cleaning, defaults and 100 yd rounding');

    /* 2. Editor: library group, machine row hint, saved in the plan, tagged Cardio, re-anchoring, strength rule. */
    await ev(PLAN);
    await ev(`(startEditPlan('pc-plan'), true)`);
    assert.equal(await visible('#btn-edit-add-cardio'), true);
    await click('#btn-edit-add-library');
    assert.equal(await visible('#modal-library'), true);
    const group = await ev(`Array.from(document.querySelectorAll('#library-body .lib-cardio-group .lib-row'), r => [r.dataset.exerciseId, r.querySelector('.lib-tag')?.textContent])`);
    assert.deepEqual(group.map((r) => r[0]), ['cardio:run', 'cardio:walk', 'cardio:cycle', 'cardio:row', 'cardio:elliptical', 'cardio:stairs', 'cardio:swim', 'cardio:own']);
    assert.ok(group.every((r) => r[1] === 'Cardio'), 'cardio rows carry the Cardio tag');
    await set('#lib-search', 'treadmill');
    const machine = await ev(`(() => { const rows = Array.from(document.querySelectorAll('#library-body .lib-row'));
      const i = rows.findIndex(r => r.dataset.exerciseId === 'treadmill-running');
      return { i, above: i > 0 ? rows[i - 1].dataset.exerciseId : null, strengthKept: i >= 0 }; })()`);
    assert.ok(machine.strengthKept, 'machine strength row stays');
    assert.equal(machine.above, 'cardio:run', 'matching cardio row sits above the machine row');
    await set('#lib-search', '');
    await click('#library-body [data-exercise-id="cardio:run"]');
    assert.equal(await visible('#modal-library'), false, 'library closes');
    assert.equal(await ev(`document.querySelectorAll(${J(rowSel)}).length`), 1);
    assert.equal(await ev(`state.plans['pc-plan'].cardio === undefined`), true, 'draft only until saved');
    await set(`${rowSel}:nth-child(1) .ecr-minutes input`, '30');
    await set(`${rowSel}:nth-child(1) .ecr-dist input`, '5');
    await set(`${rowSel}:nth-child(1) .ecr-pos select`, '1');
    await click('#btn-edit-add-library');
    await click('#library-body [data-exercise-id="cardio:swim"]');
    await set(`${rowSel}:nth-child(2) .ecr-dist input`, '400');
    assert.match(await text(`${rowSel}:nth-child(2) .ecr-dist .ecr-label`), /\(m,/, 'swim distance is entered in metres');
    await click('#btn-edit-add-cardio');
    await set(`${rowSel}:nth-child(3) .ecr-kind select`, 'custom');
    await set(`${rowSel}:nth-child(3) .ecr-name input`, 'Rowing machine X');
    await set(`${rowSel}:nth-child(3) .ecr-minutes input`, '15');
    await click('#btn-edit-save');
    const saved = await ev(`state.plans['pc-plan'].cardio`);
    assert.deepEqual(saved.map((c) => [c.kind, c.name || null, c.minutes || null, c.distanceKm || null, c.before]),
      [['run', null, 30, 5, 1], ['swim', null, null, 0.4, 3], ['custom', 'Rowing machine X', 15, null, 3]]);
    assert.ok(await ev(`savedCustomActivities().some(a => a.name === 'Rowing machine X' && a.type === 'cardio')`), 'own name registered');
    await p.reload();
    await ev(`(selectedPlan = 'pc-plan', switchTab('trening'), renderTrening(), true)`);
    const detail = await ev(`Array.from(document.querySelectorAll('#tr-detail-rows .tr-row'), r => r.innerText.replace(/\\s+/g, ' ').trim())`);
    assert.equal(detail.length, 6);
    assert.match(detail[1], /^Run Cardio 30 minutes · 5 km$/);
    assert.match(detail[4], /^Swimming Cardio 400 m$/);
    assert.match(detail[5], /^Rowing machine X Cardio 15 minutes$/);
    assert.match(await ev(`document.querySelector('#plan-chips .chip.active .chip-meta').textContent`), /3 cardio/);
    console.log('PASS editor library entry saves cardio, tagged Cardio, survives reload');

    /* Re-anchoring: deleting rows moves cardio to the next surviving row; Full Body picker does the same. */
    await ev(`(startEditPlan('pc-plan'), true)`);
    assert.equal(await ev(`document.querySelector(${J(rowSel + ':nth-child(1) .ecr-pos select')}).value`), '1');
    await click('#edit-rows .edit-row:nth-child(2) .btn-icon-danger');
    await click('#btn-generic-ok');
    assert.equal(await ev(`document.querySelector(${J(rowSel + ':nth-child(1) .ecr-pos select')}).value`), '1', 'cardio now sits before the former third exercise');
    assert.equal(await ev(`document.querySelector(${J(rowSel + ':nth-child(1) .ecr-pos select')}).selectedOptions[0].textContent`), 'Before Squat');
    await ev(`(openExercisePicker(), editPick.own.forEach(r => { if (r.draftIndex === 1) r.current = false; }), applyExercisePicker(), true)`);
    assert.equal(await ev('editDraft.length'), 1);
    assert.equal(await ev(`document.querySelector(${J(rowSel + ':nth-child(1) .ecr-pos select')}).value`), 'end', 'removed anchor falls back to the end');
    await click('#btn-edit-save');
    assert.deepEqual(await ev(`state.plans['pc-plan'].cardio.map(c => c.before)`), [1, 1, 1]);
    await ev(`(startEditPlan('pc-plan'), true)`);
    await click('#edit-rows .edit-row:nth-child(1) .btn-icon-danger');
    assert.equal(await visible('#btn-generic-ok'), true, 'last exercise cannot be deleted');
    await click('#btn-generic-ok');
    await ev(`(cancelEditPlan(), true)`);
    await ev(`(addPlan(), true)`);
    await click('#btn-edit-add-cardio');
    await click('#btn-edit-save');
    assert.equal(await text('#edit-error'), await ev(`t('plancardio.needStrength')`), 'cardio-only plan is refused with a clear message');
    await ev(`(cancelEditPlan(), true)`);
    /* Validation keeps the plan unchanged. */
    const before = await ev(`JSON.stringify(state.plans['pc-plan'])`);
    await ev(`(startEditPlan('pc-plan'), true)`);
    await set(`${rowSel}:nth-child(1) .ecr-minutes input`, '1.5');
    await click('#btn-edit-save');
    assert.equal(await text('#edit-error'), await ev(`t('plancardio.errMinutes')`));
    await set(`${rowSel}:nth-child(1) .ecr-minutes input`, '30');
    await set(`${rowSel}:nth-child(1) .ecr-dist input`, '0');
    await click('#btn-edit-save');
    assert.equal(await text('#edit-error'), await ev(`t('plancardio.errDistance')`));
    await ev(`(cancelEditPlan(), true)`);
    assert.equal(await ev(`JSON.stringify(state.plans['pc-plan'])`), before, 'failed saves leave the plan untouched');
    /* Put the plan back to three strength exercises for the workout. */
    await ev(`(() => { const pl = state.plans['pc-plan'];
      pl.exercises = [{ id: 'bench-press', name: 'Bench', sets: 1, reps: 5, weight: 40, builtin: true }, { id: 'dumbbell-row', name: 'Row', sets: 1, reps: 8, weight: 10, builtin: true },
        { id: 'barbell-back-squat', name: 'Squat', sets: 1, reps: 5, weight: 60, builtin: true }];
      pl.cardio = [{ id: 'pc-run', kind: 'run', minutes: 30, distanceKm: 5, before: 1 }, { id: 'pc-swim', kind: 'swim', distanceKm: 0.4, before: 3 },
        { id: 'pc-own', kind: 'custom', name: 'Rowing machine X', minutes: 15, before: 3 }];
      normalizePlans(); saveState(); selectedPlan = 'pc-plan'; renderTrening(); return true; })()`);
    console.log('PASS re-anchoring, Full Body picker, cardio-only refusal and validation');

    /* 3. Workout: planned cards, timer, manual log with prefill, skip, pending note, history. */
    await click('#tr-start');
    const cards = await ev(`Array.from(document.querySelectorAll('#exercise-list > .exercise'), e => e.dataset.planCardio || e.querySelector('.exercise-name').textContent)`);
    assert.deepEqual(cards, ['Bench press', 'pc-run', 'Dumbbell row', 'Squat', 'pc-swim', 'pc-own']);
    assert.equal(await ev(`document.querySelectorAll('#exercise-list .cardio-exercise').length`), 0, 'planned cards are not logged entries');
    assert.match(await text('[data-plan-cardio="pc-run"]'), /30 minutes · 5 km/);
    await click('[data-plan-cardio="pc-run"] .cardio-plan-timer');
    assert.equal(await ev(`!!document.querySelector('[data-plan-cardio="pc-run"]')`), false, 'planned card becomes the timer card');
    assert.match(await text('#workout-cardio-timer'), /Target: 30 minutes · 5 km/);
    assert.equal(await ev(`document.querySelector('[data-plan-cardio="pc-swim"] .cardio-plan-timer').disabled`), true, 'one timer at a time');
    await click('#cardio-timer-toggle');
    await click('#cardio-timer-finish');
    await click('#cardio-save');
    assert.equal(await ev(`getSession().cardio[0].ref`), 'pc-run', 'logged entry keeps the plan link during the workout');
    assert.equal(await ev(`getSession().cardio[0].before`), 1);
    assert.equal(await ev(`!!document.querySelector('[data-plan-cardio="pc-run"]')`), false);
    await click('#btn-finish-workout');
    assert.match(await text('#confirm-text'), /2 planned cardio not logged yet/);
    await click('#btn-confirm-cancel');
    await click('[data-plan-cardio="pc-swim"] .cardio-plan-log');
    assert.equal(await ev(`document.getElementById('cardio-kind').value`), 'swim');
    assert.equal(await ev(`document.getElementById('cardio-distance').value`), '400');
    assert.match(await text('#cardio-distance-label'), /\(m\)/);
    await set('#cardio-minutes', '12');
    await click('#cardio-save');
    assert.deepEqual(await ev(`(({ kind, name, distanceKm, seconds, ref }) => ({ kind, name, distanceKm, seconds, ref }))(getSession().cardio.find(c => c.ref === 'pc-swim'))`),
      { kind: 'custom', name: 'Swimming', distanceKm: 0.4, seconds: 720, ref: 'pc-swim' });
    await click('[data-plan-cardio="pc-own"] .cardio-plan-skip');
    await click('#btn-generic-ok');
    assert.equal(await ev(`getSession().cardioPlan.length`), 2, 'skip removes only the session snapshot');
    assert.equal(await ev(`state.plans['pc-plan'].cardio.length`), 3, 'plan unchanged by skip');
    /* Editing the plan during the workout never changes the running one; removing a logged entry brings the card back. */
    await ev(`(state.plans['pc-plan'].cardio = [], saveState(), renderTrening(), true)`);
    assert.equal(await ev(`getSession().cardioPlan.length`), 2);
    await click(`#exercise-list .cardio-exercise[data-cardio-id=${J(await ev('getSession().cardio[1].id'))}] .cardio-remove`);
    await click('#btn-generic-ok');
    assert.equal(await ev(`!!document.querySelector('[data-plan-cardio="pc-swim"]')`), true, 'planned card returns after removing its entry');
    await click('[data-plan-cardio="pc-swim"] .cardio-plan-log');
    await set('#cardio-minutes', '12');
    await click('#cardio-save');
    await click('#btn-finish-workout');
    assert.doesNotMatch(await text('#confirm-text'), /not logged yet/);
    await click('#btn-confirm-ok');
    const record = await ev('state.history.at(-1)');
    assert.equal(record.xp, 0, 'cardio never changes XP');
    assert.deepEqual(record.cardio.map((c) => [c.kind, c.name || null]), [['run', null], ['custom', 'Swimming']]);
    assert.ok(record.cardio.every((c) => !('ref' in c)), 'ref never reaches history');
    assert.ok(record.cardio[0].seconds >= 1);
    assert.equal(record.cardio[1].distanceKm, 0.4);
    if (await visible('#btn-result-close')) await click('#btn-result-close');
    await ev(`(switchTab('pokrok'), setPokrokView('progress'), true)`);
    assert.match(await text('#history-list'), /400 m/);
    console.log('PASS workout: planned cards, timer, prefilled log, skip, pending note, history without ref');

    /* Existing custom "Swimming" (any language) keeps its name and exact distance when edited. */
    await ev(`(() => { const w = state.history.at(-1); w.cardio = [{ id: 'sw1', kind: 'custom', name: 'Plávanie', seconds: 600, distanceKm: 0.4, before: 0 }]; saveState(); return true; })()`);
    await ev(`(openCardioSheet({ mode: 'history', workoutId: state.history.at(-1).id, id: 'sw1' }), true)`);
    assert.equal(await ev(`document.getElementById('cardio-kind').value`), 'swim');
    assert.equal(await ev(`document.getElementById('cardio-distance').value`), '400');
    await set('#cardio-minutes', '11');
    await click('#cardio-save');
    assert.deepEqual(await ev(`(({ name, distanceKm, seconds }) => ({ name, distanceKm, seconds }))(state.history.at(-1).cardio[0])`),
      { name: 'Plávanie', distanceKm: 0.4, seconds: 660 }, 'name and distance preserved');
    console.log('PASS existing custom Swimming keeps name and distance');

    /* 4. Compatibility: backup, sync scope, Wear fingerprint, share. */
    await ev(`(() => { state.plans['pc-plan'].cardio = [{ id: 'pc-run', kind: 'run', minutes: 30, distanceKm: 5, before: 1 }, { id: 'pc-swim', kind: 'swim', distanceKm: 0.4, before: 3 }];
      saveState(); selectedPlan = 'pc-plan'; renderTrening(); return true; })()`);
    const backup = await ev('backupPayload()');
    const wanted = await ev(`state.plans['pc-plan'].cardio`);
    assert.deepEqual(JSON.parse(backup).plans['pc-plan'].cardio, wanted);
    assert.deepEqual(JSON.parse(await ev('JSON.stringify(syncScope(state))')).plans['pc-plan'].cardio, wanted);
    await importJson(backup);
    assert.deepEqual(await ev(`state.plans['pc-plan'].cardio`), wanted, 'backup import keeps plan cardio');
    if (oldRoot) {
      const old = await newPage('old', oldRoot, port + 1, debug + 1);
      await old.importJson(backup);
      await old.ev(`(switchTab('trening'), selectedPlan = 'pc-plan', startEditPlan('pc-plan'), true)`);
      await old.ev(`(editDraft[0].name = 'Bench press renamed', true)`);
      await old.click('#btn-edit-save');
      assert.deepEqual(await old.ev(`state.plans['pc-plan'].cardio`), wanted, 'older release keeps plan cardio when it saves the plan');
      console.log('PASS older release keeps plan cardio');
    }
    const fp = await ev(`(() => { const a = wearPlanFingerprint(getPlan('pc-plan'));
      getPlan('pc-plan').cardio[0].minutes = 45;
      const b = wearPlanFingerprint(getPlan('pc-plan'));
      const tpl = wearTemplate(getPlan('pc-plan'), false);
      getPlan('pc-plan').cardio[0].minutes = 30; return { same: a === b, templateHasCardio: 'cardio' in tpl.plan }; })()`);
    assert.equal(fp.same, true, 'cardio target edits do not change the Wear plan fingerprint');
    assert.equal(fp.templateHasCardio, false, 'watch template carries no cardio');
    const share = await ev(`(() => { const a = shareFromPlan(getPlan('pc-plan'));
      const bytes = new TextEncoder().encode(JSON.stringify(a)).length;
      const html = shareCardHtml(a, 'msg', 1, true);
      const name = shareSaveAsPlan(a, { kind: 'msg', ref: 1 }); const copy = state.plans[shareSavedPlanId];
      const junk = JSON.parse(JSON.stringify(a)); junk.c = [{ k: 'flying' }, null, 7, { k: 'run', m: 'x', b: 'y' }];
      shareSaveAsPlan(junk, null); const junkPlan = state.plans[shareSavedPlanId];
      const big = getPlan('pc-plan'); const saved = big.cardio; big.cardio = Array.from({ length: 10 }, (_, i) => ({ id: 'z' + i, kind: 'custom', name: 'Long cardio name ' + i, minutes: 5, before: 1 }));
      big.exercises = Array.from({ length: 40 }, (_, i) => ({ name: 'Custom exercise with a rather long name number ' + i, sets: 3, reps: 10, weight: 20, plannedFailureSets: [] }));
      const huge = shareFromPlan(big);
      return { c: a.c, bytes, html: /Cardio/.test(html), copy: copy.cardio, junk: junkPlan.cardio, hugeBytes: new TextEncoder().encode(JSON.stringify(huge)).length, hugeC: !!huge.c }; })()`);
    assert.deepEqual(share.c, [{ k: 'run', m: 30, d: 5, b: 1 }, { k: 'swim', d: 0.4, b: 3 }]);
    assert.ok(share.bytes < 11500);
    assert.ok(share.html, 'shared plan card lists cardio');
    assert.deepEqual(share.copy.map((c) => [c.kind, c.minutes || null, c.distanceKm || null, c.before]), [['run', 30, 5, 1], ['swim', null, 0.4, 3]]);
    assert.deepEqual(share.junk.map((c) => c.kind), ['run'], 'garbage cardio in a shared plan is ignored');
    assert.ok(share.hugeBytes < 12000 && share.hugeC === true, 'a full 40-exercise plan with 10 cardio items still fits the server limit');
    console.log('PASS backup, sync scope, Wear fingerprint and share round-trip');

    /* 5. Six languages: keys present, editor and workout render without errors, no overflow in Arabic at 390 px. */
    const keys = ['plancardio.add', 'plancardio.tag', 'plancardio.target', 'plancardio.noTarget', 'plancardio.minutes', 'plancardio.distance',
      'plancardio.position', 'plancardio.positionEnd', 'plancardio.positionBefore', 'plancardio.ownName', 'plancardio.removeConfirm',
      'plancardio.errMinutes', 'plancardio.errDistance', 'plancardio.errName', 'plancardio.errLimit', 'plancardio.needStrength', 'plancardio.log',
      'plancardio.skip', 'plancardio.skipConfirm', 'plancardio.pendingOther', 'plancardio.startTimerAria', 'plancardio.countOther', 'cardio.kind.swim'];
    assert.deepEqual(await ev(`(() => { const out = []; for (const l of LANG_CODES) for (const k of ${J(keys)}) if (I18N[l][k] === undefined) out.push(l + ':' + k); return out; })()`), []);
    assert.deepEqual(await ev(`LANG_CODES.filter(l => I18N[l]['cardio.kind.swim'] !== I18N[l]['actKind.swim'])`), [], 'swim label matches the tracker label');
    await ev(`(() => { const pl = state.plans['pc-plan']; pl.cardio = [{ id: 'pc-run', kind: 'run', minutes: 30, distanceKm: 5, before: 1 }, { id: 'pc-swim', kind: 'swim', distanceKm: 0.4, before: 3 }]; saveState(); return true; })()`);
    for (const lang of await ev('LANG_CODES')) {
      await ev(`(setLang(${J(lang)}), selectedPlan = 'pc-plan', switchTab('trening'), renderTrening(), startEditPlan('pc-plan'), true)`);
      assert.equal(await visible(rowSel), true, lang + ' editor rows');
      const overflow = await ev(`document.documentElement.scrollWidth - innerWidth`);
      assert.ok(overflow <= 0, lang + ' editor overflows by ' + overflow);
      assert.ok(!(await ev(`document.querySelector('#edit-panel').innerText`)).includes('plancardio.'), lang + ' missing key in editor');
      await ev(`(cancelEditPlan(), startSelectedWorkout(), true)`);
      const body = await text('#exercise-list');
      assert.ok(!body.includes('plancardio.') && !body.includes('cardio.kind.'), lang + ' missing key in workout');
      assert.equal(await ev(`document.querySelectorAll('#exercise-list .cardio-planned').length`), 2);
      assert.ok((await ev(`document.documentElement.scrollWidth - innerWidth`)) <= 0, lang + ' workout overflows');
      await ev(`(clearSession(), saveState(), renderTrening(), true)`);
    }
    await ev(`(setLang('en'), true)`);
    assert.deepEqual(p.errors, [], 'no page errors: ' + p.errors.join('\n'));
    console.log('PASS six languages, no missing keys, no overflow, no page errors');
  } finally {
    for (const b of browsers) b.killHard(true);
    await Promise.all(servers.map((s) => s.close()));
    fs.rmSync(work, { recursive: true, force: true });
  }
})().catch((err) => { console.error(err); process.exitCode = 1; });
