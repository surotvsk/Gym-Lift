'use strict';
/* Real Chromium: shared picker, constrained visual viewport, and reusable custom activities. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer, Browser, waitFor } = require('../sync/lib');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-library-'));
const root = path.resolve(__dirname, '../..');
const port = Number(process.env.GQ_TEST_PORT) || 8472;
const debug = Number(process.env.GQ_DEBUG_PORT) || 10472;
const J = JSON.stringify;
const lib = '#modal-library';
const picker = '#library-body';
const search = '#lib-search';
const strengthRow = id => `${picker} [data-exercise-id="${id}"]`;
process.env.GQ_COMMUNITY_CONFIG = path.join(work, 'config.js');
fs.writeFileSync(process.env.GQ_COMMUNITY_CONFIG, "window.GYMQUEST_COMMUNITY = { supabaseUrl: '', supabaseAnonKey: '' };\n");

(async () => {
  const servers = [], browsers = [];
  async function launch(label, dir, hp, dp) {
    servers.push(await startServer(hp, { new: dir }));
    const browser = new Browser(label, dp, work);
    browsers.push(browser);
    const p = await browser.launch();
    await p.navigate(`http://localhost:${hp}/`);
    await p.eval(`(() => { if (!document.getElementById('modal-setup').hidden) document.getElementById('btn-setup-ok').click(); setLang('en'); })()`);
    const ev = expr => p.eval(expr);
    const visible = sel => ev(`!!document.querySelector(${J(sel)})?.checkVisibility()`);
    const click = sel => ev(`(() => { const b = document.querySelector(${J(sel)}); if (!b?.checkVisibility() || b.disabled) throw Error('Unavailable: ' + ${J(sel)}); b.click(); })()`);
    const set = (sel, val) => ev(`(() => { const field = document.querySelector(${J(sel)}); field.value = ${J(val)}; field.dispatchEvent(new Event('input',{bubbles:true})); field.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    const importJson = async payload => {
      await ev(`importFile(new File([${J(payload)}], 'backup.json', {type:'application/json'}))`);
      await waitFor(() => visible('#btn-generic-ok'), 3000, 'JSON restore confirmation');
      await click('#btn-generic-ok');
    };
    return { p, ev, click, visible, set, importJson };
  }
  try {
    const { p, ev, click, visible, set, importJson } = await launch('library', root, port, debug);
    const size = (width, height) => p.c.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: true, deviceScaleFactor: 1 });
    await size(390, 844);
    await ev(`(localStorage.setItem('gymquest_tiles_more_open', '1'), switchTab('trening'), renderTrening(), setAvailableEquipment(['none']))`);   // „Viac“ je na localhost zložené; táto skúška potrebuje dlaždicu Knižnica
    await click('#btn-exercise-library');
    assert.equal(await visible(`${picker} [data-chip-group]`), false);
    assert.equal(await visible('#lib-active'), true);
    await set(search, 'bench-press');
    assert.match(await ev(`document.querySelector('${picker} .empty-state').textContent`), /No exercises found for “bench-press”/);
    await click('#btn-library-filters');
    await click(`${picker} [data-chip-group="muscle"][data-chip-value="legs"]`);
    await click('#btn-library-results');
    await click(`${picker} .lib-empty [data-lib-action="reset"]`);
    assert.equal(await ev(`document.querySelector('${search}').value`), 'bench-press');
    assert.deepEqual(await ev('availableEquipment()'), ['none']);
    assert.equal(await visible(strengthRow('bench-press')), false, 'clearing a facet leaves saved equipment applied');
    await click(`${picker} .lib-empty [data-lib-action="equipment"]`);
    assert.equal(await visible(strengthRow('bench-press')), true, 'explicit equipment bypass restores the result');
    assert.deepEqual(await ev('availableEquipment()'), ['none']);
    await click('#btn-library-filters');
    assert.equal(await visible(search), false, 'filters replace the list');
    assert.equal(await visible(`${picker} .lib-row`), false);
    for (const group of ['muscle', 'location', 'equip', 'difficulty', 'pattern', 'category']) {
      assert.equal(await visible(`${picker} [data-chip-group="${group}"]`), true, group);
    }
    await click(`${picker} [data-chip-group="muscle"][data-chip-value="chest"]`);
    await click('#btn-library-results');
    assert.equal(await visible('#lib-active [data-facet="muscle"]'), true);
    await set(search, '');
    await ev(`document.querySelector('${search}').focus()`);
    await size(390, 300);
    await p.c.send('Input.insertText', { text: 'bench-press' });
    const fit = await ev(`(() => { const row = document.querySelector('${picker} .lib-row'); const v = visualViewport, r = row.getBoundingClientRect(); return {id:row.dataset.exerciseId, fits:r.top>=v.offsetTop && r.bottom<=v.offsetTop+v.height, focused:document.activeElement.id}; })()`);
    assert.deepEqual(fit, { id: 'bench-press', fits: true, focused: 'lib-search' }, 'first live match fits in a keyboard-sized viewport with active filters');
    for (const lang of ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar']) {
      await size(320, 300);
      const layout = await ev(`(() => { setLang(${J(lang)}); renderLibrary(); const controls = Array.from(document.querySelectorAll('#lib-toolbar .btn, #lib-active .btn')); return {fit:controls.every(b=>{const r=b.getBoundingClientRect();return r.height>=44&&r.left>=0&&r.right<=innerWidth;}),first:document.querySelector('${picker} .lib-row').getBoundingClientRect().bottom<=visualViewport.height,dir:document.documentElement.dir,keys:Object.keys(CUSTOM_LIBRARY_I18N.en).every(k=>Object.hasOwn(I18N[${J(lang)}],k))}; })()`);
      assert.deepEqual(layout, { fit: true, first: true, dir: lang === 'ar' ? 'rtl' : 'ltr', keys: true }, lang);
    }
    await size(390, 844);
    await ev(`setLang('en'); setAvailableEquipment(null);`);
    await click('#btn-library-close');
    console.log('PASS live search, visible first match, six locales, active filters and durable equipment');

    const planBefore = await ev(`(() => {
      state.plans.pickerTest = {id:'pickerTest',builtin:false,customName:'Picker test',exercises:[{id:'bench-press',name:'Bench',sets:3,reps:5,weight:25}]};
      state.planOrder.push('pickerTest'); selectedPlan = 'pickerTest'; ensureSession(getPlan('pickerTest'));
      state.history.push({id:'recent',date:todayISO(),exercises:[{exId:'hammer-curl',name:'Hammer curl',sets:1,reps:5,setsDone:1}]});
      switchTab('trening'); return JSON.stringify(getPlan('pickerTest'));
    })()`);
    const createStrength = async (term, name, muscle) => {
      await set(search, term);
      await click(`${picker} .lib-empty [data-lib-action="create"]`);
      assert.equal(await ev(`document.getElementById('lib-custom-name').value`), term);
      await set('#lib-custom-name', name);
      await set('#lib-custom-muscle', muscle);
      await click('#lib-create-form [type="submit"]');
    };
    await click('#btn-session-add-exercise');
    await createStrength('Wall pike pushh', 'Wall pike push', 'shoulders');
    assert.equal(await visible(lib), false, 'creating in Add mode returns to the workout');
    assert.equal(await ev(`getSession().extraExercises.at(-1).muscles.primary`), 'shoulders');
    assert.equal(await ev(`JSON.stringify(getPlan('pickerTest'))`), planBefore);
    await ev(`setAvailableEquipment(['dumbbells'])`);
    await click('#exercise-list .exercise-swap');
    assert.equal(await ev(`document.querySelector('${picker} .lib-row').dataset.exerciseId`), 'hammer-curl', 'eligible recents lead replacement even with saved equipment');
    assert.equal(await ev(`document.querySelectorAll('${strengthRow('hammer-curl')}').length`), 1, 'recent does not repeat below');
    assert.equal(await visible(strengthRow('bench-press')), false, 'the source exercise cannot replace itself');
    await click('#btn-library-close');
    await click('#exercise-list .set-btn');
    await click('#exercise-list .exercise-swap');
    await createStrength('Supported press test', 'Supported press test', 'chest');
    assert.equal(await visible('#modal-generic'), true, 'creating a replacement still asks before replacing worked sets');
    await click('#btn-generic-cancel');
    assert.equal(await visible(`${picker} .lib-row-own`), true, 'cancel leaves the new item selectable in the same picker');
    await click(`${picker} .lib-row-own`);
    await click('#btn-generic-ok');
    assert.equal(await visible('#exercise-list .exercise-closed'), true, 'logged original remains visible');
    assert.equal(await ev(`JSON.stringify(getPlan('pickerTest'))`), planBefore);
    await ev(`(clearSession(), startEditPlan('pickerTest'))`);
    await click('#btn-edit-add-library');
    await createStrength('Cable hold test', 'Cable hold test', 'back');
    assert.equal(await ev(`editDraft.at(-1).muscles.primary`), 'back');
    assert.equal(await ev(`JSON.stringify(getPlan('pickerTest'))`), planBefore, 'library edits only the draft until plan save');
    await click('#btn-edit-cancel');
    console.log('PASS create and add, replace with recents and logged-work confirmation, plan editor draft isolation');

    await ev(`(switchTab('trening'), openLibrary('browse'))`);
    await set(search, 'Jump rope');
    await click('#btn-library-create');
    await set('#lib-custom-type', 'cardio');
    assert.equal(await visible('#lib-custom-muscle'), false);
    await click('#lib-create-form [type="submit"]');
    assert.equal(await ev(`document.querySelector('${picker} .lib-row-own').textContent.includes('Jump rope')`), true);
    await click(`${picker} [data-library-cardio]`);
    assert.equal(await visible('#modal-cardio'), true);
    assert.equal(await ev(`document.querySelector('#cardio-kind').selectedOptions[0].textContent`), 'Jump rope');
    await click('#cardio-manual');
    await set('#cardio-minutes', '5');
    await click('#cardio-save');
    assert.equal(await ev(`getSession().cardio[0].name`), 'Jump rope');
    assert.equal(await ev(`getSession().cardio[0].distanceKm`), undefined);
    await p.reload();
    await ev(`switchTab('trening')`);
    await click('#btn-add-cardio');
    assert.equal(await ev(`Array.from(document.querySelector('#cardio-kind').options).filter(o=>o.textContent==='Jump rope').length`), 1);
    await click('#btn-cardio-cancel');
    const restoredPlan = await ev(`JSON.stringify(getPlan('pickerTest'))`);
    await ev(`clearSession(); startEditPlan('pickerTest'); editDraft.push({name:'Júmp rope',sets:3,reps:5,weight:0}); renderEditPanel();`);
    await click('#btn-edit-save');
    assert.match(await ev(`document.getElementById('edit-error').textContent`), /name is already in use/);
    assert.equal(await ev(`JSON.stringify(getPlan('pickerTest'))`), restoredPlan);
    await click('#btn-edit-cancel');
    await ev(`(selectedPlan='pickerTest', ensureSession(getPlan('pickerTest')), renderTrening())`);
    await click('#btn-session-add-exercise');
    await ev(`clearSession()`);
    await createStrength('New lift after end', 'New lift after end', 'core');
    assert.match(await ev(`document.querySelector('${picker} [role="status"]').textContent`), /workout changed/);
    assert.equal(await ev('getSession()'), null, 'saving a custom activity cannot start a workout from stale Add mode');
    await click('#btn-library-close');
    if (process.env.GQ_V127_ROOT) {
      const old = await launch('v127', process.env.GQ_V127_ROOT, port + 1, debug + 1);
      const backup = await ev('backupPayload()');
      await old.importJson(backup);
      await old.ev('saveState()');
      await old.p.reload();
      const fromOld = await old.ev('backupPayload()');
      await importJson(fromOld);
      assert.deepEqual(JSON.parse(await ev('backupPayload()')).customActivities, JSON.parse(backup).customActivities);
      assert.deepEqual(old.p.errors, []);
      console.log('PASS v128 → v127 restore, save and reload → v128 restore retains registry');
    }
    assert.deepEqual(p.errors, []);
    console.log('PASS library-created cardio is selectable, duration-only and reusable after reload');
  } finally {
    for (const b of browsers) b.killHard(true);
    await Promise.all(servers.map(s => s.close()));
    fs.rmSync(work, { recursive: true, force: true });
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
