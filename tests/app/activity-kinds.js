'use strict';
/* GymQuest — Plávanie a vlastné aktivity v trackeri aktivít (real headless Chrome, bez účtov a siete).

     GQ_TEST_PORT=8431 GQ_SCREENSHOTS=0 node tests/app/activity-kinds.js

   Kontroluje: plávanie a vlastná aktivita sa dajú spustiť z výberu aktivity, zapísať ručne, upraviť a zobrazia sa so správnym
   názvom (zoznam, kalendár, nadpis); záznamy majú VŽDY uložený druh 'run' a pravda je v settings.activityExtra (starý
   cleanActivity nezahodí nič, nový druh po prechode cez starý klient obnoví); m / yd a tempo na 100 m / 100 yd; vlastná
   aktivita sa dá vytvoriť, premenovať a zmazať a záznamy ostávajú; vyhradené a duplicitné názvy; denný limit XP (2) platí
   rovnako; 6 jazykov, arabčina (RTL) a 320 px bez pretečenia. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Browser } = require('../sync/lib');

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8124;
const BASE = 'http://localhost:' + PORT + '/';
const WORK = process.env.GQ_WORK || path.join(os.tmpdir(), 'gq-app-activity-kinds');
const DEBUG = Number(process.env.GQ_DEBUG_PORT) || 10371;
const J = JSON.stringify;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + (typeof info === 'string' ? info : J(info)) : '')); }
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const emptyCfg = path.join(WORK, 'community-config.empty.js');
  fs.writeFileSync(emptyCfg, "window.GYMQUEST_COMMUNITY = { supabaseUrl: '', supabaseAnonKey: '' };\n");
  process.env.GQ_COMMUNITY_CONFIG = emptyCfg;
  const server = await startServer(PORT, { new: REPO });
  const b = new Browser('actk-' + Date.now().toString(36), DEBUG, path.join(WORK, 'profiles'));
  try {
    const p = await b.launch();
    await p.navigate(BASE);
    const $ = (id) => `document.getElementById(${J(id)})`;
    const click = (sel) => p.eval(`(() => { const e = document.querySelector(${J(sel)}); if (!e) return false; e.click(); return true; })()`);
    const val = (expr) => p.eval(expr);
    const closeResult = () => p.eval(`(() => { const m = ${$('modal-result')}; if (m && !m.hidden) m.hidden = true; return true; })()`);
    const setInput = (id, v) => p.eval(`(() => { const e = ${$(id)}; e.value = ${J(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    const extra = () => val(`JSON.stringify(state.settings.activityExtra || null)`).then(JSON.parse);
    /* migrateV2toV3 nastaví aj globálny state: pre kontrolu normalizácie ho vrátime späť. */
    const migrate = (obj) => `(() => { const keep = state; try { return migrateV2toV3(${J(obj)}); } finally { state = keep; } })()`;
    const acts = () => val(`JSON.stringify(state.activities)`).then(JSON.parse);

    await p.eval(`(() => { state.settings.lang = 'en'; state.settings.bodyUnits = 'metric'; applyStaticI18n(); saveState(); return true; })()`);

    /* ---------- Plávanie: spustenie z výberu, metre, tempo ---------- */
    await click('#btn-choose-mode'); await wait(100);
    check('picker has a Swim tile with an emoji icon like the other tiles (no SVG)', await val(`(() => { const tiles = Array.from(document.querySelectorAll('#mode-grid .mode-btn')); const b = document.querySelector('#mode-grid [data-mode="swim"]');
      return !!b && !b.querySelector('svg') && b.querySelector('.mode-icon').textContent.trim() === '🏊' && b.textContent.trim() === '🏊Swimming' && tiles.every((x) => !x.querySelector('svg')); })()`));
    check('odd tile count: the last (swim) tile spans the full row, no orphan', await val(`(() => { const g = document.getElementById('mode-grid'); const b = g.querySelector('[data-mode="swim"]'); const gr = g.getBoundingClientRect(), br = b.getBoundingClientRect();
      return g.querySelectorAll('.mode-btn').length % 2 === 1 && br.width > gr.width * 0.95; })()`));
    await click('#mode-grid [data-mode="swim"]'); await wait(150);
    const a1 = JSON.parse(await val(`JSON.stringify(state.activeActivity)`));
    check('running session is stored as legacy kind "run" with mirror entry keyed by its id', a1 && a1.kind === 'run' && (await extra())[a1.id].kind === 'swim', [a1 && a1.kind, await extra()]);
    check('title and distance label use swim name and metres', await val(`${$('activity-title')}.textContent === 'Swimming' && ${$('activity-body')}.textContent.indexOf('Distance (m)') >= 0`));
    await p.eval(`(() => { state.activeActivity.activeMs = 125000; state.activeActivity.runningSince = null; renderActivityModal(); return true; })()`);
    await setInput('act-distance', '100');
    await click('#btn-act-finish'); await wait(300); await closeResult();
    let list = await acts();
    const swim1 = list[list.length - 1];
    check('swim record saved as "run" with canonical km', swim1.kind === 'run' && Math.abs(swim1.distanceKm - 0.1) < 1e-9 && swim1.activeSeconds === 125, swim1);
    let ex = await extra();
    check('mirror moved from the running id to the record id, nothing left over', ex[swim1.id] && ex[swim1.id].kind === 'swim' && !ex[a1.id] && Object.keys(ex).length === 1, ex);
    check('activeActivity cleared', await val(`state.activeActivity === null`));
    await p.eval(`(() => { renderActivities(); return true; })()`);
    check('Pokrok list shows Swimming, metres and pace per 100 m', await val(`(() => { const r = ${$('activities-list')}.textContent; return r.indexOf('Swimming') >= 0 && r.indexOf('100 m') >= 0 && r.indexOf('2:05 /100 m') >= 0; })()`));

    /* Imperial: yardy a tempo na 100 yd */
    await p.eval(`(() => { state.settings.bodyUnits = 'imperial'; saveState(); renderActivities(); return true; })()`);
    check('imperial: yards and pace per 100 yd', await val(`(() => { const r = ${$('activities-list')}.textContent; return r.indexOf('109 yd') >= 0 && r.indexOf('/100 yd') >= 0; })()`), await val(`${$('activities-list')}.textContent`));
    await p.eval(`(() => { openManualActivity(); return true; })()`); await wait(100);
    await click('#act-kind-row [data-act-kind="swim"]');
    check('manual form: swim chip switches label to yards', await val(`${$('activity-body')}.textContent.indexOf('Distance (yd)') >= 0`));
    await setInput('act-h-m', '10'); await setInput('act-h-dist', '50'); await setInput('act-h-date', '2026-01-05');
    await click('#btn-act-manual-save'); await wait(300); await closeResult();
    list = await acts();
    const swim2 = list[list.length - 1];
    check('50 yd stored as km', Math.abs(swim2.distanceKm - 50 / 1093.6132983377078) < 1e-9 && swim2.kind === 'run', swim2);
    await p.eval(`(() => { state.settings.bodyUnits = 'metric'; saveState(); return true; })()`);
    for (const [txt, ok] of [['25,5', true], ['0', false], ['-3', false], ['abc', false], ['500001', false], ['500000', true]]) {
      const r = await val(`JSON.stringify(parseDistanceText(${J(txt)}, 'swim'))`).then(JSON.parse);
      check('swim distance ' + J(txt) + (ok ? ' valid' : ' rejected'), ok ? r.value > 0 && !r.invalid : !!r.invalid, r);
    }
    check('swim 25,5 m = 0.0255 km', Math.abs(JSON.parse(await val(`JSON.stringify(parseDistanceText('25,5', 'swim'))`)).value - 0.0255) < 1e-12);

    /* ---------- Vlastná aktivita: vytvorenie, spustenie, dokončenie ---------- */
    await click('#btn-choose-mode'); await wait(100);
    await click('#btn-custom-new'); await wait(50);
    await setInput('mode-custom-input', 'Boxing'); await click('#mode-custom [data-custom-create]'); await wait(100);
    check('custom created in the shared cardio list', await val(`savedCustomActivities().some((c) => c.name === 'Boxing' && c.type === 'cardio')`));
    check('custom shown in picker', await val(`!!document.querySelector('#mode-custom [data-custom-start]') && ${$('mode-custom')}.textContent.indexOf('Boxing') >= 0`));
    await click('#btn-custom-new'); await setInput('mode-custom-input', 'boxing'); await click('#mode-custom [data-custom-create]');
    check('duplicate name (case-insensitive) rejected with message', await val(`${$('mode-custom-status')} && ${$('mode-custom-status')}.textContent === t('act.customErr.exists') && savedCustomActivities().filter((c) => c.name.toLowerCase() === 'boxing').length === 1`));
    await setInput('mode-custom-input', 'swimming'); await click('#mode-custom [data-custom-create]');
    check('reserved name "swimming" rejected in the tracker', await val(`${$('mode-custom-status')}.textContent === t('act.customErr.reserved') && !savedCustomActivities().some((c) => c.name.toLowerCase() === 'swimming')`));
    await setInput('mode-custom-input', 'Natación'); await click('#mode-custom [data-custom-create]');
    check('reserved name in another language rejected', await val(`${$('mode-custom-status')}.textContent === t('act.customErr.reserved')`));
    await setInput('mode-custom-input', '   '); await click('#mode-custom [data-custom-create]');
    check('blank name rejected', await val(`${$('mode-custom-status')}.textContent === t('act.customErr.invalid')`));
    await click('[data-custom-cancel]');
    await p.eval(`(() => { registerCustomActivity('Swimming', 'cardio'); renderModeGrid(); return true; })()`);
    check('an existing custom "Swimming" is hidden next to the Swim tile', await val(`!Array.from(document.querySelectorAll('#mode-custom [data-custom-start]')).some((e) => e.textContent.trim() === 'Swimming')`));
    check('the hidden "Swimming" stays in the shared list (workout cardio keeps it)', await val(`savedCustomActivities().some((c) => c.name === 'Swimming')`));
    const boxId = await val(`savedCustomActivities().find((c) => c.name === 'Boxing').id`);
    await click('#mode-custom [data-custom-start="' + boxId + '"]'); await wait(150);
    const a2 = JSON.parse(await val(`JSON.stringify(state.activeActivity)`));
    check('custom running session: stored "run", mirror carries name', a2.kind === 'run' && (await extra())[a2.id].kind === 'custom' && (await extra())[a2.id].name === 'Boxing');
    check('modal title = custom name; distance in km', await val(`${$('activity-title')}.textContent === 'Boxing' && ${$('activity-body')}.textContent.indexOf('Distance (km)') >= 0`));
    await p.eval(`(() => { todayISO = () => '2026-01-06'; state.activeActivity.activeMs = 2700000; state.activeActivity.runningSince = null; renderActivityModal(); return true; })()`);
    await setInput('act-distance', '1,5');
    await click('#btn-act-finish'); await wait(300); await closeResult();
    list = await acts();
    const box1 = list[list.length - 1];
    check('custom record saved as "run" with date, distance, XP', box1.kind === 'run' && box1.date === '2026-01-06' && Math.abs(box1.distanceKm - 1.5) < 1e-9 && box1.xp === 22, box1);
    check('custom label from mirror in list, no pace', await val(`(() => { renderActivities(); const r = ${$('activities-list')}.textContent; return r.indexOf('Boxing') >= 0; })()`) && (await val(`activityPaceOrSpeed(state.activities[state.activities.length - 1])`)) === null);
    check('calendar day row uses the custom name', await val(`activityBlock(state.activities[state.activities.length - 1]).textContent.indexOf('Boxing') >= 0`));
    await click('#btn-choose-mode'); await click('#mode-grid [data-mode="walk"]'); await wait(100);
    await click('#mode-grid [data-mode="swim"]');
    check('opening another activity while one runs asks first (conflict text names the running one)', await val(`!${$('modal-generic')}.hidden`));
    await click('#btn-generic-cancel');
    await p.eval(`(() => { discardActivity(); return true; })()`); await wait(100);
    check('discard clears the running session and its mirror entry', await val(`state.activeActivity === null && !Object.keys(state.settings.activityExtra || {}).some((id) => !state.activities.some((a) => a.id === id))`));

    /* ---------- Cloud pull počas bežiaceho plávania: druh ostane, nenahráva sa ---------- */
    await p.eval(`(() => { startActivity('swim'); return true; })()`);
    const runId = await val(`state.activeActivity.id`);
    const scoped = await val(`JSON.stringify(syncScope(state).settings.activityExtra || null)`).then(JSON.parse);
    check('upload scope leaves the running swim entry out, finished records stay', !scoped || (!scoped[runId] && Object.keys(scoped).length >= 1), scoped);
    check('...and the running entry is still in the local mirror', (await extra())[runId].kind === 'swim');
    const pulled = await val(`(async () => { try {
      const payload = JSON.parse(JSON.stringify(syncScope(state)));   // kópia účtu v cloude: bez bežiacej aktivity
      payload.settings.note = 'from-cloud';
      await syncApply(payload, { mode: 'pull', rev: 5, rawHash: 'test-hash' });
      return JSON.stringify({ ok: true, id: state.activeActivity && state.activeActivity.id, kind: activityKindOf(state.activeActivity), unit: parseDistanceText('100', activityKindOf(state.activeActivity)).value });
    } catch (e) { return JSON.stringify({ ok: false, err: String(e && e.stack || e) }); } })()`).then(JSON.parse);
    check('pull during a running swim keeps the same activity as Swimming (metres, not km)', pulled.ok && pulled.id === runId && pulled.kind === 'swim' && Math.abs(pulled.unit - 0.1) < 1e-9, pulled);
    check('the pull really replaced settings from the cloud copy', await val(`state.settings.note === 'from-cloud'`));
    check('mirror entry of the running swim survives the pull and is still not uploaded', (await extra())[runId].kind === 'swim' && await val(`!(syncScope(state).settings.activityExtra || {})[${J(runId)}]`));
    check('modal title still Swimming after the pull', await val(`(() => { openActivityModal(); const ok = ${$('activity-title')}.textContent === 'Swimming'; closeActivityModal(); return ok; })()`));
    await p.eval(`(() => { discardActivity(); delete state.settings.note; saveState(); return true; })()`); await wait(80);

    /* ---------- Premenovanie a zmazanie: záznamy ostávajú ---------- */
    await click('#btn-choose-mode'); await wait(80);
    await click('#mode-custom [data-custom-rename="' + boxId + '"]'); await wait(50);
    await setInput('mode-custom-input', 'Kickboxing'); await click('#mode-custom [data-custom-save]'); await wait(80);
    check('rename keeps the cx- id, changes the saved name', await val(`savedCustomActivities().some((c) => c.id === ${J(boxId)} && c.name === 'Kickboxing')`));
    check('rename never rewrites the record name (snapshot)', await val(`activityLabel(state.activities[state.activities.length - 1]) === 'Boxing'`));
    await click('#mode-custom [data-custom-rename="' + boxId + '"]'); await setInput('mode-custom-input', 'run'); await click('#mode-custom [data-custom-save]');
    check('rename to a reserved name is rejected', await val(`${$('mode-custom-status')}.textContent === t('act.customErr.reserved')`));
    await setInput('mode-custom-input', 'Swimming'); await click('#mode-custom [data-custom-save]');
    check('rename to "Swimming" is rejected (tracker reserved)', await val(`${$('mode-custom-status')}.textContent === t('act.customErr.reserved') && savedCustomActivities().some((c) => c.id === ${J(boxId)} && c.name === 'Kickboxing')`));
    await click('[data-custom-cancel]');
    /* Premenovaná vlastná aktivita počas behu: dlaždica ju znova otvorí (id), nepýta sa na zrušenie */
    await click('#mode-custom [data-custom-start="' + boxId + '"]'); await wait(150);
    const kickRun = await val(`state.activeActivity.id`);
    check('custom tile starts a running "Kickboxing"', await val(`activityLabel(state.activeActivity) === 'Kickboxing' && !${$('modal-activity')}.hidden`));
    await p.eval(`(() => { closeActivityModal(); return true; })()`);
    await click('#btn-choose-mode'); await wait(60);
    check('custom tiles show a neutral icon, not the run icon', await val(`(() => { const s = document.querySelector('#mode-custom [data-custom-start="' + ${J(boxId)} + '"] svg'); const inner = (n) => { const d = document.createElement('div'); d.innerHTML = bentoIcon(n); return d.firstChild.innerHTML; };
      return !!s && s.innerHTML === inner('timer') && s.innerHTML !== inner('run'); })()`));
    await click('#mode-custom [data-custom-rename="' + boxId + '"]'); await setInput('mode-custom-input', 'Kick club'); await click('#mode-custom [data-custom-save]'); await wait(80);
    check('renamed while running', await val(`savedCustomActivities().some((c) => c.id === ${J(boxId)} && c.name === 'Kick club')`));
    await click('#mode-custom [data-custom-start="' + boxId + '"]'); await wait(150);
    check('tapping the renamed custom reopens the running activity, no discard prompt', await val(`${$('modal-generic')}.hidden && !${$('modal-activity')}.hidden && state.activeActivity.id === ${J(kickRun)}`));
    await p.eval(`(() => { closeActivityModal(); return true; })()`);
    await click('#btn-choose-mode'); await wait(60);
    await click('#mode-custom [data-custom-rename="' + boxId + '"]'); await setInput('mode-custom-input', 'Kickboxing'); await click('#mode-custom [data-custom-save]'); await wait(80);
    await click('#mode-grid [data-mode="walk"]'); await wait(80);
    check('a different activity while one runs still asks first', await val(`!${$('modal-generic')}.hidden`));
    await click('#btn-generic-ok'); await wait(150);
    check('confirmed switch drops the old running mirror entry (walk has none)', await val(`activityKindOf(state.activeActivity) === 'walk'`) && !(await extra() || {})[kickRun]);
    await p.eval(`(() => { discardActivity(); return true; })()`); await wait(80);
    await click('#btn-choose-mode'); await wait(60);
    const before = (await acts()).length;
    await click('#mode-custom [data-custom-delete="' + boxId + '"]'); await wait(80);
    check('delete asks for confirmation in the current language', await val(`!${$('modal-generic')}.hidden && ${$('generic-text')}.textContent.indexOf('Kickboxing') >= 0 && ${$('generic-text')}.textContent.indexOf('stay in your history') >= 0`));
    await click('#btn-generic-ok'); await wait(100);
    check('delete removes only the registry entry; records and their names stay', (await acts()).length === before
      && await val(`!savedCustomActivities().some((c) => c.id === ${J(boxId)}) && activityLabel(state.activities[state.activities.length - 1]) === 'Boxing'`));
    check('mirror still has the custom record', Object.values(await extra()).some((e) => e.kind === 'custom' && e.name === 'Boxing'));
    await click('#btn-mode-cancel');

    /* ---------- Úprava záznamov ---------- */
    const boxRec = (await acts()).find((r) => r.date === '2026-01-06');
    await p.eval(`(() => { openActivityEdit(${J(boxRec.id)}); return true; })()`); await wait(80);
    check('edit form: custom record whose name left the registry keeps its own active chip', await val(`(() => { const c = document.querySelector('#act-kind-row .goal-chip.active'); return !!c && c.dataset.actKind === 'custom' && c.textContent === 'Boxing'; })()`));
    await click('#act-kind-row [data-act-kind="swim"]');
    check('edit: switching to swim converts the typed distance to metres', await val(`${$('act-e-dist')}.value === '1500' && ${$('activity-body')}.textContent.indexOf('Distance (m)') >= 0`), await val(`${$('act-e-dist')}.value`));
    await click('#btn-act-edit-save'); await wait(120);
    const editedSwim = (await acts()).find((r) => r.id === boxRec.id);
    check('edit: record is now swim (mirror), distance unchanged, XP unchanged', editedSwim.kind === 'run' && (await extra())[boxRec.id].kind === 'swim' && Math.abs(editedSwim.distanceKm - 1.5) < 1e-9 && editedSwim.xp === 22, [editedSwim, (await extra())[boxRec.id]]);
    await p.eval(`(() => { openActivityEdit(${J(boxRec.id)}); return true; })()`); await wait(60);
    await click('#act-kind-row [data-act-kind="cycle"]'); await click('#btn-act-edit-save'); await wait(100);
    check('edit: switching back to a built-in kind removes the mirror entry', await val(`state.activities.find((a) => a.id === ${J(boxRec.id)}).kind === 'cycle' && activityKindOf(state.activities.find((a) => a.id === ${J(boxRec.id)})) === 'cycle'`) && !(await extra() || {})[boxRec.id]);
    await p.eval(`(() => { openActivityEdit(${J(swim1.id)}); return true; })()`); await wait(60);
    check('edit form of a swim record: swim chip active, metres filled', await val(`document.querySelector('#act-kind-row .goal-chip.active').dataset.actKind === 'swim' && ${$('act-e-dist')}.value === '100'`));
    await click('#btn-act-edit-cancel');
    check('edit of a saved custom: registry entries are offered as chips', await val(`(() => { registerCustomActivity('Yoga flow', 'cardio'); openActivityEdit(${J(swim1.id)}); return !!document.querySelector('#act-kind-row [data-act-kind="custom"][data-act-name="Yoga flow"]'); })()`));
    await click('#act-kind-row [data-act-kind="custom"][data-act-name="Yoga flow"]'); await click('#btn-act-edit-save'); await wait(100);
    check('edit: swim -> saved custom gives name via mirror', await val(`activityLabel(state.activities.find((a) => a.id === ${J(swim1.id)})) === 'Yoga flow'`) && (await acts()).find((r) => r.id === swim1.id).kind === 'run');

    /* ---------- Starý klient: cleanActivity bez nových druhov ---------- */
    const old = JSON.parse(await val(`(() => {
      const OLD = ['run', 'walk', 'cycle'];
      const oldClean = (a) => { if (!a || typeof a !== 'object') return null; const kind = OLD.indexOf(a.kind) >= 0 ? a.kind : null;
        const s = Number(a.startedAt), e = Number(a.endedAt), sec = Math.round(Number(a.activeSeconds));
        if (!kind || !Number.isFinite(s) || !Number.isFinite(e) || !Number.isFinite(sec) || sec <= 0) return null;
        const raw = Number(a.distanceKm);
        return { id: a.id, kind, date: a.date, startedAt: s, endedAt: e, activeSeconds: sec, distanceKm: (Number.isFinite(raw) && raw > 0 && raw <= 500) ? raw : null, note: a.note || '', xp: a.xp || 0 }; };
      const snap = JSON.parse(JSON.stringify(state));
      const kinds = snap.activities.map((a) => [a.id, a.kind, activityKindOf(state.activities.find((x) => x.id === a.id)), activityNameOf(state.activities.find((x) => x.id === a.id))]);
      const cleaned = snap.activities.map(oldClean).filter(Boolean);
      return JSON.stringify({ total: snap.activities.length, kept: cleaned.length, kinds, snap: Object.assign(snap, { activities: cleaned }) });
    })()`));
    check('old cleanActivity keeps every record (all stored as run/walk/cycle)', old.total >= 3 && old.kept === old.total, [old.total, old.kept]);
    const restored = JSON.parse(await val(`JSON.stringify((() => { const o = ${migrate(old.snap)}; return { ids: o.activities.map((a) => a.id), mirror: o.settings.activityExtra }; })())`));
    check('after the old client wrote the state, mirror survives and names the true kinds', old.kinds.every(([id, , kind, name]) => kind === 'run' || kind === 'cycle' || (restored.mirror[id] && restored.mirror[id].kind === kind && (kind !== 'custom' || restored.mirror[id].name === name))), restored);
    const dropped = old.snap.activities.slice(1);
    const pruned = JSON.parse(await val(`JSON.stringify(${migrate(Object.assign({}, old.snap, { activities: dropped }))}.settings.activityExtra || {})`));
    check('mirror entries of records an old client deleted are pruned', !Object.keys(pruned).includes(old.snap.activities[0].id), pruned);
    /* ---------- XP: rovnaký denný limit ---------- */
    const xpDay = '2026-02-10';
    const addManual = async (kindSel, minutes) => {
      await p.eval(`(() => { openManualActivity(); return true; })()`); await wait(60);
      await click(kindSel);
      await setInput('act-h-date', xpDay); await setInput('act-h-h', '0'); await setInput('act-h-m', String(minutes)); await setInput('act-h-s', '0');
      await click('#btn-act-manual-save'); await wait(250); await closeResult();
      return (await acts()).filter((r) => r.date === xpDay).map((r) => r.xp);
    };
    await p.eval(`(() => { registerCustomActivity('Rowing club', 'cardio'); return true; })()`);
    await addManual('#act-kind-row [data-act-kind="swim"]', 45);
    await addManual('#act-kind-row [data-act-kind="custom"][data-act-name="Rowing club"]', 45);
    const xps = await addManual('#act-kind-row [data-act-kind="run"]', 45);
    check('swim and custom earn XP like built-ins; the 3rd activity of the day earns 0', J(xps) === J([22, 22, 0]), xps);
    check('derived XP (what totals use) shows the same cap', await val(`state.activities.filter((a) => a.date === ${J(xpDay)}).map(activityEntryXp).join() === '22,22,0'`));

    /* nový klient po reloade */
    await p.reload();
    const afterReload = await val(`JSON.stringify(state.activities.map((a) => [activityKindOf(a), activityNameOf(a), a.kind]))`).then(JSON.parse);
    check('after a reload swim and custom records keep their true kind (stored kind stays run)',
      afterReload.some((x) => x[0] === 'swim' && x[2] === 'run') && afterReload.some((x) => x[0] === 'custom' && x[1] === 'Rowing club' && x[2] === 'run') && afterReload.some((x) => x[0] === 'custom' && x[1] === 'Yoga flow'), afterReload);
    check('a record without a mirror entry falls back to its stored kind', await val(`activityKindOf({ id: 'nope', kind: 'walk' }) === 'walk'`));
    const imp = JSON.parse(await val(`JSON.stringify((() => { const keep = state; try { return migrateV2toV3(JSON.parse(JSON.stringify(state))).settings.activityExtra; } finally { state = keep; } })())`));
    check('re-normalising (import path) keeps the mirror identical', J(imp) === J(await extra()), imp);

    /* ---------- Jazyky, RTL, 320 px ---------- */
    const keys = ['actKind.swim', 'mode.swim', 'act.customTitle', 'act.customNew', 'act.customName', 'act.customAdd', 'act.customRenameAria', 'act.customDeleteAria', 'act.customDeleteTitle', 'act.customDeleteConfirm', 'act.customErr.exists', 'act.customErr.invalid', 'act.customErr.reserved', 'units.m', 'units.yd', 'units.per100m', 'units.per100yd'];
    const langs = ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar'];
    const missing = await val(`JSON.stringify(${J(langs)}.map((l) => [l, ${J(keys)}.filter((k) => !I18N[l][k])]).filter((x) => x[1].length))`).then(JSON.parse);
    check('all new keys exist in all 6 languages', missing.length === 0, missing);
    const same = await val(`JSON.stringify(['actKind.swim', 'act.customTitle', 'act.customDeleteConfirm'].filter((k) => new Set(${J(langs)}.map((l) => I18N[l][k])).size < 6))`).then(JSON.parse);
    check('main texts differ per language (translated, not copied)', same.length === 0, same);
    check('placeholders {name} kept in every language', await val(`${J(langs)}.every((l) => ['act.customRenameAria', 'act.customDeleteAria', 'act.customDeleteConfirm'].every((k) => I18N[l][k].indexOf('{name}') >= 0))`));
    await p.c.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: true });
    for (const lang of langs) {
      await p.eval(`(() => { setLang(${J(lang)}); registerCustomActivity('Veľmi dlhý názov vlastnej aktivity ' + 'x'.repeat(6), 'cardio'); openActivityChoice(); modeCustomUi = { mode: 'rename', id: savedCustomActivities().slice(-1)[0].id }; renderModeCustom(); return true; })()`);
      await wait(120);
      const r = await val(`(() => { const m = document.querySelector('#modal-mode .modal'); const bad = Array.from(m.querySelectorAll('*')).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => e.className || e.tagName).slice(0, 4);
        return { sw: m.scrollWidth, cw: m.clientWidth, bad, swim: document.querySelector('#mode-grid [data-mode="swim"] .mode-label').textContent.trim(), dir: getComputedStyle(document.documentElement).direction }; })()`);
      check('picker at 320 px in ' + lang + ': no horizontal overflow, swim tile translated' + (lang === 'ar' ? ', RTL' : ''),
        r.sw <= r.cw + 1 && r.bad.length === 0 && r.swim === await val(`I18N[${J(lang)}]['mode.swim']`) && (lang === 'ar') === (r.dir === 'rtl'), r);
      await p.eval(`(() => { modeCustomUi = null; closeModeModal(); openManualActivity(); return true; })()`); await wait(60);
      const m2 = await val(`(() => { const m = document.querySelector('#modal-activity .modal'); return { sw: m.scrollWidth, cw: m.clientWidth, chips: document.querySelectorAll('#act-kind-row .goal-chip').length, label: ${$('activity-body')}.textContent.indexOf(t('units.km')) >= 0 }; })()`);
      check('manual form at 320 px in ' + lang + ': no overflow, chips incl. swim', m2.sw <= m2.cw + 1 && m2.chips >= 5, m2);
      await p.eval(`(() => { closeActivityModal(); return true; })()`);
    }
    await p.c.send('Emulation.clearDeviceMetricsOverride');
    await p.eval(`(() => { setLang('en'); return true; })()`);
    check('no page errors', p.errors.length === 0, p.errors.slice(0, 3));
  } catch (e) {
    check('no exception', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | '));
  } finally {
    b.killHard(true);
    await server.close();
    console.log(`\n==== checks: ${pass} passed, ${fail} failed ====`);
    process.exit(fail ? 1 : 0);
  }
})();
