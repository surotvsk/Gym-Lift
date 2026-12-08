'use strict';
/* GymQuest — drop sets during a workout (v69), in real headless Chrome. No accounts and no
   network: the app runs with empty Community config.

     node tests/app/drop-sets.js

   Checks: per-set blank drop groups, inline values and validation, column add/remove and cap;
   checked-only linked history, reload, immutable plan, normal set counts and XP;
   History, Calendar, share and history edit; replacement isolation and undo;
   six languages, RTL, 320/390 px and unlinked legacy sessions. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Browser, waitFor } = require('../sync/lib');

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8124;
const BASE = 'http://localhost:' + PORT + '/';
const WORK = process.env.GQ_WORK || path.join(os.tmpdir(), 'gq-app-drops');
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
  const b = new Browser('drops-' + Date.now().toString(36), 9872, path.join(WORK, 'profiles'));
  const p = await b.launch();
  const logs = [];
  await p.c.send('Log.enable');
  p.c.on('Log.entryAdded', (e) => { if (e.entry.level === 'error' && !/favicon/.test(e.entry.url || '')) logs.push(e.entry.text); });
  try {
    await p.navigate(BASE);
    await p.eval(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); setLang('en'); return true; })()`);
    await p.eval(`(() => {
      state.plans['dtest'] = { id: 'dtest', builtin: false, customName: 'Drop test', location: null,
        exercises: [{ id: 'cx-d1', name: 'Curl test', sets: 3, reps: 10, weight: 62.5 },
          { id: 'cx-d2', name: 'Row test', sets: 2, reps: 10, weight: 40 }] };
      if (!state.planOrder.includes('dtest')) state.planOrder.push('dtest');
      selectedPlan = 'dtest'; saveState(); switchTab('trening'); renderTrening(); return true; })()`);
    await wait(300);
    const ex0 = `document.querySelectorAll('#exercise-list .exercise')[0]`;
    const drops = () => p.eval(`Array.from(${ex0}.querySelectorAll('.drop-item')).map((d) => [d.querySelector('.drop-weight').value, d.querySelector('.drop-reps').value, d.querySelector('.drop-done').classList.contains('done')])`);
    const clickIn = (sel, i) => p.eval(`(${ex0}.querySelectorAll(${J(sel)})[${i || 0}].click(), true)`);
    const actIn = (el, sel) => p.eval(`(${el}.querySelector(${J(sel)}).click(), true)`);
    const act = (sel) => actIn(ex0, sel);
    const fill = (i, w, r) => p.eval(`(() => { for (const [sel, value] of [['.drop-weight', ${J(w)}], ['.drop-reps', ${J(r)}]]) { const input = ${ex0}.querySelectorAll('.drop-item')[${i}].querySelector(sel); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);

    console.log('== adding drop groups');
    check('no drop rows before adding', J(await drops()) === '[]');
    await p.eval(`(setSetWeight(getPlan('dtest').exercises[0], 2, '70'), setSetReps(getPlan('dtest').exercises[0], 2, '8'), renderTrening(), true)`);
    check('each working set offers a visible drop action immediately after it', await p.eval(`Array.from(document.querySelectorAll('#exercise-list .sets .set-item')).every((row) => row.nextElementSibling?.matches('.btn-add-drop') && row.nextElementSibling.checkVisibility())`));
    await act('.btn-add-drop');
    check('first nonlast set opens two blank columns linked to set 1', J(await drops()) === J([['', '', false], ['', '', false]]) && await p.eval(`${ex0}.querySelector('.drop-group[data-parent="1"]').querySelectorAll('.drop-item').length === 2`), await drops());
    check('columns are labelled Drop 1 and Drop 2; incomplete checks disabled', await p.eval(`Array.from(${ex0}.querySelectorAll('.drop-label')).map((x) => x.textContent.trim()).join('|') === 'Drop 1|Drop 2' && Array.from(${ex0}.querySelectorAll('.drop-done')).every((x) => x.disabled)`));
    check('adding a drop group starts the workout', !!(await p.eval('getSession()')));
    await fill(0, '0', '0');
    check('zero reps cannot be checked', await p.eval(`${ex0}.querySelector('.drop-done').disabled`));
    await fill(0, '0', '8');
    check('zero kg with positive reps is valid', await p.eval(`!${ex0}.querySelector('.drop-done').disabled`));
    await fill(0, '55', '8');
    await fill(1, '42.5', '6');
    check('inline editing affects only the intended drop', J(await drops()) === J([['55', '8', false], ['42.5', '6', false]]), await drops());
    check('the normal sets did not change', J(await p.eval(`Array.from(${ex0}.querySelectorAll('.sets .set-item input.set-weight')).map((x) => x.value)`)) === J(['62.5', '62.5', '70']));
    for (let k = 0; k < 3; k++) await clickIn('.drop-add-column');
    check('five columns disable every exercise-wide add action', (await drops()).length === 5 && await p.eval(`Array.from(${ex0}.querySelectorAll('.btn-add-drop, .drop-add-column')).every((b) => b.disabled)`));
    await clickIn('.drop-remove', 4);
    await clickIn('.btn-add-drop', 1);
    check('one remaining slot creates one blank column at set 2, respecting the global cap', (await drops()).length === 5 && await p.eval(`${ex0}.querySelector('.drop-group[data-parent="2"]').querySelectorAll('.drop-item').length === 1`));
    for (let k = 0; k < 3; k++) await clickIn('.drop-remove', 4 - k);
    check('blank columns remove immediately without confirmation', (await drops()).length === 2 && await p.eval(`document.getElementById('modal-generic').hidden`));
    await clickIn('.drop-remove', 1);
    check('filled column asks before removal', await p.eval(`!document.getElementById('modal-generic').hidden`));
    await p.eval(`(document.getElementById('btn-generic-cancel').click(), true)`);
    check('cancel preserves the filled column', J(await drops()) === J([['55', '8', false], ['42.5', '6', false]]));
    await clickIn('.drop-add-column');
    await fill(2, '20', '4');
    await clickIn('.drop-done', 2);
    await clickIn('.drop-remove', 2);
    await p.eval(`(document.getElementById('btn-generic-ok').click(), true)`);
    check('confirmed removal deletes only the checked column', J(await drops()) === J([['55', '8', false], ['42.5', '6', false]]));
    await clickIn('.drop-done', 0); await clickIn('.drop-done', 1); await clickIn('.drop-done', 1);
    check('drop check toggles independently', J(await drops()) === J([['55', '8', true], ['42.5', '6', false]]));
    await clickIn('.drop-done', 1);
    await p.eval(`(() => { const f = ${ex0}.querySelector('.drop-weight'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('blur')); return true; })()`);
    check('clearing a checked drop temporarily does not erase the log', J(await drops()) === J([['55', '8', true], ['42.5', '6', true]]));
    /* hotové normálne série 1–3 a Row séria 1 */
    for (const i of [0, 1, 2]) await p.eval(`(${ex0}.querySelectorAll('.set-item:not(.drop-item) .set-btn')[${i}].click(), true)`);
    check('finished exercise is visibly Completed and the next is Current, without collapse', await p.eval(`(() => { const es = document.querySelectorAll('#exercise-list .exercise'); return es[0].classList.contains('ex-done') && es[0].querySelector('.ex-state').innerText.trim() === 'Completed' && es[0].querySelector('.sets').checkVisibility() && es[1].classList.contains('ex-current') && es[1].querySelector('.ex-state').innerText.trim() === 'Current'; })()`));
    await p.eval(`(document.querySelectorAll('#exercise-list .exercise')[1].querySelectorAll('.set-btn')[0].click(), true)`);
    check('the set count ignores drop sets ("4 of 5")', (await p.eval(`totalSetsDone()`)) === 4 && (await p.eval(`planExerciseCount(getPlan('dtest'))`)) === 5);
    await p.reload();
    await p.eval(`(switchTab('trening'), true)`); await wait(300);
    check('drop values, checks and parent survive a reload', J(await drops()) === J([['55', '8', true], ['42.5', '6', true]]) && await p.eval(`!!${ex0}.querySelector('.drop-group[data-parent="1"]')`), await drops());
    check('the plan is unchanged (3 × 10 × 62.5, no drop sets)', await p.eval(`(() => { const e = state.plans['dtest'].exercises[0]; return e.sets === 3 && e.reps === 10 && e.weight === 62.5 && !('drops' in e) && !JSON.stringify(state.plans).includes('drop'); })()`), await p.eval(`state.plans['dtest'].exercises[0]`));
    await p.c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await p.eval(`(${ex0}.querySelector('.drop-group').scrollIntoView({ block: 'center' }), true)`);
    await wait(300);
    check('390 px: no horizontal overflow with drop sets', await p.eval(`document.documentElement.scrollWidth <= innerWidth + 1`));
    await p.c.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 844, deviceScaleFactor: 2, mobile: true });
    check('320 px: drop columns stack without overflow', await p.eval(`(() => { const ds = ${ex0}.querySelectorAll('.drop-item'); const a = ds[0].getBoundingClientRect(), b = ds[1].getBoundingClientRect(); return b.top >= a.bottom - 1 && document.documentElement.scrollWidth <= innerWidth + 1; })()`));
    await p.c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    if (process.env.GQ_SCREENSHOTS !== '0') {
    let s = await p.c.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(WORK, 'shots', 'drops-390.png'), Buffer.from(s.data, 'base64'));
    }
    await p.c.send('Emulation.clearDeviceMetricsOverride');

    console.log('== saved history');
    /* Drop séria 3 pridaná, ale NEDOKONČENÁ → nesmie ísť do histórie. */
    await clickIn('.drop-add-column');
    await fill(2, '30', '5'); // Valid but unchecked: must not be recorded.
    await clickIn('.drop-add-column'); // Blank: must not be recorded either.
    const xpBefore = await p.eval(`workoutXpFor(totalSetsDone())`);
    await p.eval(`(finishWorkout(), confirmFinish(), true)`);
    await wait(300);
    const h = await p.eval(`state.history[state.history.length - 1]`);
    check('only checked drops are saved with their parent set', J(h.exercises[0].drops) === J([{ weight: 55, reps: 8, set: 1 }, { weight: 42.5, reps: 6, set: 1 }]), h.exercises[0].drops);
    check('an exercise without drop sets has none', h.exercises[1].drops === undefined, h.exercises[1]);
    check('XP is the same as without drop sets', h.xp === xpBefore, { xp: h.xp, xpBefore });
    check('setsDone counts only the normal sets', h.exercises[0].setsDone === 3);
    await p.eval(`(document.getElementById('modal-result').hidden = true, switchTab('pokrok'), setPokrokView('progress'), true)`);
    await wait(300);
    const text = 'Drop sets: 55 kg × 8 · 42.5 kg × 6';
    check('Progress history shows both drop values', await p.eval(`document.body.innerText.includes('55 kg × 8') && document.body.innerText.includes('42.5 kg × 6')`));
    await p.eval(`(switchTab('kalendar'), openDay(todayISO()), true)`);
    await wait(300);
    check('the Calendar day window shows both drop values', await p.eval(`document.getElementById('modal-day').innerText.includes('55 kg × 8') && document.getElementById('modal-day').innerText.includes('42.5 kg × 6')`));
    await p.eval(`(closeDay(), true)`);
    const a = await p.eval(`shareFromWorkout(state.history[state.history.length - 1])`);
    check('the shared workout carries the drop sets', J(a.exercises[0].dr) === J([[55, 8], [42.5, 6]]) && a.exercises[1].dr === undefined, a.exercises);
    const card = await p.eval(`(() => { const d = document.createElement('div'); d.innerHTML = shareCardHtml(${J(a)}, 'msg', 1); document.body.appendChild(d); const tx = d.innerText; d.remove(); return tx; })()`);
    check('the shared card shows the drop sets', card.includes(text), card);
    const bad = { kind: 'workout', name: 'X', exercises: [{ n: 'E', s: 1, r: 5, w: 10, d: 1, dr: [['<b>', 3], [20, 0], 'x', [15, 4]] }] };
    const card2 = await p.eval(`(() => { const d = document.createElement('div'); d.innerHTML = shareCardHtml(${J(bad)}, 'msg', 1); return { tx: d.innerText, b: !!d.querySelector('b') }; })()`);
    check('a malformed drop list from someone else is filtered (no HTML, no invalid rows)', !card2.b && card2.tx.includes('15 kg × 4') && !card2.tx.includes('<b>'), card2);
    const id = await p.eval(`state.history[state.history.length - 1].id`);
    await p.eval(`(() => { openHistoryEdit(${J(id)}); const inp = document.querySelector('#he-exercises .he-ex-row input[data-f="weight"]'); inp.value = '65'; inp.dispatchEvent(new Event('input')); saveHistoryEdit(); return true; })()`);
    check('editing history keeps drops and their parent links', J(await p.eval(`state.history.find((w) => w.id === ${J(id)}).exercises[0].drops`)) === J([{ weight: 55, reps: 8, set: 1 }, { weight: 42.5, reps: 6, set: 1 }]));

    console.log('== replacing an exercise');
    await p.eval(`(() => { switchTab('trening'); selectedPlan = 'dtest'; renderTrening(); return true; })()`);
    await p.eval(`(${ex0}.querySelectorAll('.set-item:not(.drop-item) .set-btn')[0].click(), true)`);   // 1 hotová séria pred výmenou
    await act('.btn-add-drop');
    await fill(0, '50', '8'); await clickIn('.drop-done', 0);
    check('drop sets are stored per exercise in the running workout', J(await p.eval(`Object.keys(getSession().drops || {})`)) === J(['cx-d1']));
    await act('.exercise-swap');
    await wait(200);
    await p.eval(`(() => { const i = document.getElementById('lib-search'); i.value = 'Hammer curl'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await wait(200);
    await p.eval(`(Array.from(document.querySelectorAll('#modal-library [data-exercise-id="hammer-curl"]')).find((e) => e.checkVisibility()).click(), true)`);
    check('logged work requires confirmation and stays until accepted', await p.eval(`!document.getElementById('modal-generic').hidden && !document.querySelector('#exercise-list .exercise-closed')`));
    await p.eval(`(document.getElementById('btn-generic-ok').click(), true)`);
    await wait(300);
    const slot = await p.eval(`exerciseSlots(getPlan('dtest'))[0].slot`);
    const subKey = await p.eval(`(() => { const st = substitutionSteps(${J(slot)}); return st.length ? String(st[st.length - 1].key) : null; })()`);
    check('the exercise was replaced', !!subKey, subKey);
    check('original drop values stay locked with no change/add controls', await p.eval(`(() => { const e = document.querySelector('#exercise-list .exercise.exercise-closed'); return !!e && e.querySelector('.drop-weight').value === '50' && Array.from(e.querySelectorAll('.drop-item input, .drop-item button')).every((x) => x.disabled || x.readOnly) && !e.querySelector('.btn-add-drop, .exercise-swap'); })()`));
    await actIn(`document.querySelectorAll('#exercise-list .exercise')[1]`, '.btn-add-drop');
    await wait(200);
    check('replacement has two independent blank drop columns', (await p.eval(`(getSession().drops[${J(subKey)}] || []).length`)) === 2);
    await p.eval(`(requestUndoSubstitution(${J(slot)}), true)`);
    await wait(300);
    if (await p.eval(`!document.getElementById('modal-generic').hidden`)) await p.eval(`(confirmGeneric(), true)`);
    await wait(200);
    check('undo removes replacement drops and preserves original values', await p.eval(`!(getSession().drops || {})[${J(subKey)}] && getSession().drops['cx-d1'][0].w === 50 && getSession().drops['cx-d1'][0].done === true`), await p.eval(`getSession().drops`));

    console.log('== languages');
    for (const lang of ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar']) {
      await p.eval(`(setLang(${J(lang)}), switchTab('trening'), renderTrening(), true)`);
      const r = await p.eval(`(() => { const e = ${ex0}; return { add: e.querySelector('.btn-add-drop').textContent, label: e.querySelector('.drop-label').textContent,
        aria: Array.from(e.querySelectorAll('.drop-item button, .drop-item input')).map((x) => x.getAttribute('aria-label')).join('|'), title: e.querySelector('.btn-add-drop').title,
        hist: historyDropsText(state.history[state.history.length - 1].exercises[0]), dir: document.documentElement.dir }; })()`);
      check(lang + ': drop set texts translated', !/drop\.|setReps\.|setWeight\./.test(r.add + r.label + r.aria + r.title + r.hist) && r.add.includes(await p.eval(`t('drop.add')`)), r);
      if (lang === 'ar') {
        check('ar: right-to-left', r.dir === 'rtl');
        await p.eval(`(${ex0}.querySelector('.drop-group').scrollIntoView({ block: 'center' }), true)`);
        if (process.env.GQ_SCREENSHOTS !== '0') {
        const s2 = await p.c.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(WORK, 'shots', 'drops-ar.png'), Buffer.from(s2.data, 'base64'));
        }
      }
    }
    await p.eval(`(setLang('en'), true)`);
    const legacyHistory = await p.eval(`JSON.stringify(state.history)`);
    await p.eval(`(() => { getSession().drops = { 'cx-d1': [{ w: 25, r: 7, done: true }] }; saveState(); return true; })()`);
    await p.reload();
    await p.eval(`(switchTab('trening'), renderTrening(), true)`);
    check('unlinked legacy drop keeps its values in a legacy group, never assigned a set', await p.eval(`(() => { const g = ${ex0}.querySelector('.drop-group[data-legacy]'); return !!g && !g.hasAttribute('data-parent') && g.querySelector('.drop-weight').value === '25' && g.querySelector('.drop-reps').value === '7'; })()`));
    check('legacy-session reload does not rewrite saved history', await p.eval(`JSON.stringify(state.history)`) === legacyHistory);
    await p.eval(`(() => { clearSession(); const e = getPlan('dtest').exercises[0]; e.unilateral = true; e.startSide = 'left'; ensureSession(getPlan('dtest')); renderTrening(); return true; })()`);
    await p.eval(`(() => { const rows = ${ex0}.querySelectorAll('.sets .set-item'); rows[1].nextElementSibling.click(); return true; })()`);
    check('right-side set opens its own linked two-column group', await p.eval(`${ex0}.querySelector('.drop-group[data-parent="1"][data-side="right"]').querySelectorAll('.drop-item').length === 2`));
    await fill(0, '0', '6'); await clickIn('.drop-done', 0);
    await p.eval(`(${ex0}.querySelector('.sets .set-btn').click(), finishWorkout(), confirmFinish(), true)`); await wait(200);
    check('history preserves zero kg, parent and right side, excluding blank sibling', J(await p.eval(`state.history[state.history.length - 1].exercises[0].drops`)) === J([{ weight: 0, reps: 6, set: 1, side: 'right' }]));

    await p.eval(`(() => {
      document.getElementById('modal-result').hidden = true;
      getPlan('dtest').exercises[0].unilateral = false;
      ensureSession(getPlan('dtest')); switchTab('trening'); renderTrening(); return true;
    })()`);
    await clickIn('.set-btn.sq');
    await clickIn('.btn-add-drop', 2);
    await fill(0, '30', '5'); await clickIn('.drop-done');
    await p.eval(`(() => {
      const { slot } = exerciseSlots(currentPlan())[0];
      const changed = applySessionExerciseSettings(slot, {remaining: 1, reps: 6, weight: 25});
      if (!changed.ok) throw new Error(changed.reason);
      renderTrening(); finishWorkout(); confirmFinish(); return true;
    })()`);
    const closed = await p.eval(`state.history.at(-1).exercises[0]`);
    check('a checked drop under set 3 keeps its parent after changing exercise settings', closed.sets === 3 && closed.setsDone === 1 && J(closed.drops) === J([{ weight: 30, reps: 5, set: 3 }]), closed);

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
