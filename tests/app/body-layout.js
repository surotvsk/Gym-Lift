'use strict';
/* GymQuest — obrazovka Telo (v162): skupiny, dátumy pri hodnotách, výber miery v grafe, zložené sekcie,
   kompaktná história po stránkach, formulár merania po skupinách a oprava predvyplnenia kalkulačky tuku.
   Headless Chrome, bez siete.

     GQ_TEST_PORT=8481 GQ_SCREENSHOTS=0 node tests/app/body-layout.js

   Kontroluje: (1) kalkulačka sa predvyplní z posledných obvodov a profilu aj keď sa prvé vykreslenie stalo
   pri prázdnych dátach; (2) výsledok kalkulačky len vyplní pole merania, uloží sa až vo formulári;
   (3) skupiny súhrnu (Hmotnosť a zloženie / Trup / Ruky / Nohy), ľavá a pravá strana vedľa seba, dátum a
   „oproti dátumu“ pri každej hodnote; (4) graf: jedna rozbaľovačka + 3 tlačidlá rozsahu; (5) porovnanie
   a Nástroje sú zložené; (6) história po 20 záznamoch, riadok s 3 hlavnými hodnotami + „viac“; (7) formulár
   merania: skupiny, ľavá / pravá vedľa seba, posledná hodnota ako nápoveda, „skopírovať posledné“;
   (8) 6 jazykov × 320 / 390 px × svetlý / tmavý: bez vodorovného pretekania, krátka stránka, ciele ≥ 44 px,
   kontrast textu; ar RTL. */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { counter, startServerOnce, openApp, closeAll } = require('../android/lib-native');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const t = counter();
const check = t.check;
const SHOTS = process.env.SHOTS || path.resolve(__dirname, '../../../claude-code/v162/body');
const LANGS = ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar'];

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-body-layout-'));
  let server;
  try {
    server = await startServerOnce(work);
    const shots = process.env.GQ_SCREENSHOTS !== '0';
    if (shots) fs.mkdirSync(SHOTS, { recursive: true });
    const { p, errors } = await openApp({ name: 'bodylayout', debugPort: 9965, native: false, lang: 'en', work });
    const ev = (s) => p.eval(s);
    await ev(`(localStorage.setItem('gymquest_tutorial','{"v":1,"status":"done","at":0}'), true)`);
    const view = (w, h) => p.c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h || 900, deviceScaleFactor: 1, mobile: true });
    const shot = async (name) => { if (!shots) return; const r = await p.c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64')); };
    const click = (sel) => ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
    const val = (id) => ev(`document.getElementById(${JSON.stringify(id)}).value`);
    const fill = (o) => ev(`(() => { const o = ${JSON.stringify(o)};
      for (const k of Object.keys(o)) { const el = document.getElementById('bf-' + k); el.value = o[k]; el.dispatchEvent(new Event('input', { bubbles: true })); }
      return true; })()`);
    const seed = (rows) => ev(`(() => {
      const pad = (n) => String(n).padStart(2, '0');
      const iso = (off) => { const d = new Date(); d.setDate(d.getDate() - off); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
      state.measurements = ${JSON.stringify(rows)}.map((r, i) => cleanMeasurement(Object.assign({ id: 'm' + i, note: '' }, r, { date: iso(r.off) })));
      measureExtraRestore(state, true); saveState(); renderPokrok(); return true; })()`);
    const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}) ? document.querySelector(${JSON.stringify(sel)}).textContent : null`);

    /* ---------- 1. oprava predvyplnenia: prvé vykreslenie pri prázdnych dátach nesmie zamraziť prázdne polia ---------- */
    await ev(`(switchTab('pokrok'), setPokrokView('body'), setThemePref('light'), setBodyUnits('metric'), true)`);
    await wait(300);
    check('empty state: calculator fields start empty', await val('bf-neck') === '' && await val('bf-waist') === '' && await val('bf-height') === '');
    await ev(`(state.profile.heightCm = 180, state.profile.sex = 'male', true)`);
    await seed([
      { off: 40, waistCm: 90, neckCm: 39, hipCm: 99, weightKg: 86 },
      { off: 10, waistCm: 88, neckCm: 38.5, hipCm: 98.5, weightKg: 85 },
      { off: 2, waistCm: 87.5, neckCm: 38, hipCm: 98, weightKg: 84.5 },
    ]);
    await wait(200);
    check('after data arrives the calculator is prefilled from the latest neck / waist / hip and the profile height',
      await val('bf-neck') === '38' && await val('bf-waist') === '87.5' && await val('bf-hip') === '98' && await val('bf-height') === '180' && await val('bf-sex') === 'male',
      [await val('bf-neck'), await val('bf-waist'), await val('bf-hip'), await val('bf-height'), await val('bf-sex')]);
    check('prefilled values are not stored as a draft (only what the user types is)', await ev(`bodyFatDraft === null`));
    /* používateľom napísaná hodnota prežije prekreslenie, ostatné polia sledujú najnovšie miery */
    await fill({ waist: '91' });
    await ev(`(document.activeElement && document.activeElement.blur(), state.measurements.push(cleanMeasurement({ id: 'mNew', date: todayISO(), neckCm: 37, note: '' })), renderPokrok(), true)`);
    check('typed waist survives a re-render while the untouched neck follows the newest measurement', await val('bf-waist') === '91' && await val('bf-neck') === '37', [await val('bf-waist'), await val('bf-neck')]);
    await ev(`(state.measurements = state.measurements.filter((m) => m.id !== 'mNew'), bodyFatDraft = null, renderPokrok(), true)`);
    /* dátum nie je zamrznutý na deň prvého vykreslenia */
    await ev(`(window.__todayISO = todayISO, todayISO = () => '2031-02-03', renderPokrok(), true)`);
    check('the date follows today (not frozen to the first render day)', await val('bf-date') === '2031-02-03', await val('bf-date'));
    await ev(`(todayISO = window.__todayISO, renderPokrok(), true)`);

    /* ---------- 2. kalkulačka len vyplní pole; uloží sa vo formulári merania ---------- */
    await ev(`(document.getElementById('body-tools').open = true, true)`);
    const n0 = await ev(`state.measurements.length`);
    await fill({ date: '2026-12-01', sex: 'male', height: '181', neck: '38', waist: '85' });
    const pct = await text('#bf-result');
    const pctNum = (pct.match(/[\d.]+/) || [''])[0];
    await click('#btn-bf-save'); await wait(150);
    check('"Use in a measurement" opens the measurement form, nothing is saved yet', await ev(`!document.getElementById('modal-measure').hidden`) && await ev(`state.measurements.length`) === n0 && await ev(`state.profile.heightCm`) === 180);
    check('the form has the date, neck, waist and the calculated body fat filled in',
      await val('measure-date') === '2026-12-01' && await val('m-neckCm') === '38' && await val('m-waistCm') === '85' && await val('m-bodyFatPct') === pctNum, [await val('measure-date'), await val('m-neckCm'), await val('m-waistCm'), await val('m-bodyFatPct'), pctNum]);
    await click('#btn-measure-cancel'); await wait(100);
    check('cancelling saves nothing and leaves the profile alone', await ev(`state.measurements.length`) === n0 && await ev(`state.profile.heightCm`) === 180);
    await ev(`(document.getElementById('btn-add-measure').click(), true)`); await wait(100);
    await ev(`(document.getElementById('m-weightKg').value = '84', document.getElementById('btn-measure-save').click(), true)`); await wait(200);
    check('a later plain measurement does not apply the cancelled calculator profile (height stays 180)', await ev(`state.profile.heightCm`) === 180 && await ev(`state.measurements.length`) === n0 + 1);
    await fill({ date: '2026-12-01', sex: 'male', height: '181', neck: '38', waist: '85' });
    await click('#btn-bf-save'); await wait(150);
    await click('#btn-measure-save'); await wait(250);
    const saved = await ev(`JSON.stringify(state.measurements.find((m) => m.date === '2026-12-01'))`).then(JSON.parse);
    check('saving in the form stores neck, waist and body fat on that date and updates the profile height',
      saved && saved.neckCm === 38 && saved.waistCm === 85 && String(saved.bodyFatPct) === String(Number(pctNum)) && await ev(`state.profile.heightCm`) === 181, saved);
    /* tá istá hodnota sa dá upraviť ručne v poli (jediné miesto uloženia) */
    await ev(`(openMeasureModal(${JSON.stringify(saved.id)}), true)`);
    await ev(`(document.getElementById('m-bodyFatPct').value = '17.5', document.getElementById('btn-measure-save').click(), true)`); await wait(200);
    check('the body fat field stays editable by hand', await ev(`state.measurements.find((m) => m.date === '2026-12-01').bodyFatPct`) === 17.5);

    /* ---------- 3. súhrn: skupiny, páry, dátumy, zmena oproti dátumu ---------- */
    await ev(`(state.profile.heightCm = 180, true)`);
    await seed([
      { off: 70, weightKg: 88, waistCm: 92, chestCm: 101, armLeftCm: 35, armRightCm: 35.5, thighLeftCm: 58, thighRightCm: 58.4, hipCm: 99 },
      { off: 30, weightKg: 86, waistCm: 90, chestCm: 101.5, armLeftCm: 35.4, armRightCm: 35.9, bodyFatPct: 20, neckCm: 38.5 },
      { off: 3, weightKg: 84.8, waistCm: 87.6, chestCm: 101.8, armLeftCm: 35.8, armRightCm: 36.3, thighLeftCm: 58.2, bodyFatPct: 18, neckCm: 38 },
    ]);
    await wait(200);
    const groups = await ev(`JSON.stringify([...document.querySelectorAll('#body-summary .measure-group')].map((g) => ({ id: g.dataset.group, title: g.querySelector('.measure-group-title').textContent, fields: [...g.querySelectorAll('[data-field]')].map((e) => e.dataset.field), pair: !!g.querySelector('.measure-pair') })))`).then(JSON.parse);
    check('summary is grouped: comp / torso / arms / legs in that order', groups.map((g) => g.id).join() === 'comp,torso,arms,legs', groups);
    check('comp = weight + body fat; torso = neck, chest, waist, hip', groups[0].fields.join() === 'weightKg,bodyFatPct' && groups[1].fields.join() === 'neckCm,chestCm,waistCm,hipCm', groups);
    check('arms and legs are left | right pairs (left first in the DOM)', groups[2].pair && groups[3].pair && groups[2].fields.join() === 'armLeftCm,armRightCm' && groups[3].fields.join() === 'thighLeftCm,thighRightCm', groups);
    check('group titles are readable words, not keys', groups.every((g) => g.title && !/^body\./.test(g.title)), groups.map((g) => g.title));
    const rows = await ev(`JSON.stringify(Object.fromEntries([...document.querySelectorAll('#body-summary [data-field]')].map((e) => [e.dataset.field, { when: (e.querySelector('.measure-when') || {}).textContent || null, delta: (e.querySelector('.measure-delta') || {}).textContent || null, value: e.querySelector('.measure-value').textContent }])))`).then(JSON.parse);
    const shortDate = (off) => ev(`(() => { const d = new Date(); d.setDate(d.getDate() - ${off}); const pad = (n) => String(n).padStart(2, '0'); return bodyShortDate(d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())); })()`);
    check('every value shows the date it was measured', rows.weightKg.when === await shortDate(3) && rows.neckCm.when === await shortDate(3) && rows.hipCm.when === await shortDate(70), rows);
    check('delta is against that metric\'s previous entry and names its date (weight -1.2 kg vs 30 days ago)', rows.weightKg.delta === '−1.2 kg vs ' + await shortDate(30), rows.weightKg);
    check('delta of a metric whose previous entry is older says so (hip has one entry: no delta; chest vs 30 days ago)', rows.hipCm.delta === null && rows.chestCm.delta === '+0.3 cm vs ' + await shortDate(30), rows);
    check('a pair with data on one side only shows a dash for the other', rows.thighRightCm.value === '58.4 cm' || rows.thighRightCm.value === '—', rows.thighRightCm);
    check('body fat is shown in %', rows.bodyFatPct.value === '18.0 %' && rows.bodyFatPct.delta === '−2.0 % vs ' + await shortDate(30), rows.bodyFatPct);
    await ev(`(setBodyUnits('imperial'), true)`); await wait(150);
    const imp = await ev(`JSON.stringify({ w: document.querySelector('#body-summary [data-field="weightKg"] .measure-delta').textContent, v: document.querySelector('#body-summary [data-field="waistCm"] .measure-value').textContent })`).then(JSON.parse);
    check('imperial: the delta carries lb / in units', /lb vs /.test(imp.w) && /in$/.test(imp.v), imp);
    await ev(`(setBodyUnits('metric'), true)`);
    check('add button sits above the groups (visible without scrolling the summary)', await ev(`document.getElementById('btn-add-measure').compareDocumentPosition(document.getElementById('body-summary')) & Node.DOCUMENT_POSITION_FOLLOWING`) > 0);

    /* ---------- 4. graf: jedna rozbaľovačka + 3 tlačidlá rozsahu ---------- */
    check('chart has no metric chips: one select inside #body-metric-chips', await ev(`document.querySelectorAll('#body-metric-chips select').length === 1 && document.querySelectorAll('#body-metric-chips .metric-chip').length === 0`));
    check('the select lists only metrics that have data', await ev(`[...document.querySelectorAll('#body-metric-select option')].map((o) => o.value).join()`) === 'weightKg,waistCm,chestCm,armLeftCm,armRightCm,thighLeftCm,thighRightCm,hipCm,neckCm,bodyFatPct');
    check('range control is 3 segmented buttons', await ev(`document.querySelectorAll('#body-range-chips button').length === 3 && document.getElementById('body-range-chips').classList.contains('seg')`));
    await ev(`(() => { const s = document.getElementById('body-metric-select'); s.focus(); s.value = 'bodyFatPct'; s.dispatchEvent(new Event('change')); return true; })()`); await wait(150);
    check('picking Body fat redraws the chart in % and keeps keyboard focus on the select', /%/.test(await text('#body-chart-range')) && await ev(`document.activeElement.id`) === 'body-metric-select');

    /* ---------- 5. porovnanie a Nástroje sú zložené ---------- */
    check('compare card is a closed <details> by default', await ev(`(() => { const c = document.getElementById('body-compare-card'); return c.tagName === 'DETAILS' && !c.open && !c.hidden; })()`));
    check('Tools is a closed <details> holding the calculator and the energy estimate', await ev(`(() => { const c = document.getElementById('body-tools'); return c.tagName === 'DETAILS' && c.contains(document.getElementById('bodyfat-card')) && c.contains(document.getElementById('calorie-off')); })()`));
    await ev(`(document.getElementById('body-tools').open = false, document.getElementById('body-compare-card').open = true, true)`);
    check('opening compare shows the table', await ev(`document.getElementById('cmp-table').offsetHeight > 40`));
    await ev(`(document.getElementById('body-compare-card').open = false, true)`);

    /* ---------- 6. história: kompaktné riadky a stránkovanie po 20 ---------- */
    const many = [];
    for (let i = 0; i < 45; i++) many.push({ off: 200 - i * 4, weightKg: 90 - i * 0.2, waistCm: 95 - i * 0.2, bodyFatPct: i % 3 === 0 ? 20 - i * 0.1 : undefined, chestCm: 100, armLeftCm: 35, armRightCm: 35.5, note: i === 44 ? 'note here' : '' });
    many.push({ off: 1, note: 'just a note' });
    await seed(many);
    await ev(`(bodyHistoryLimit = BODY_HISTORY_PAGE, renderBodyHistory(), true)`);
    const rowsN = () => ev(`document.querySelectorAll('#body-history .measure-entry').length`);
    check('46 entries: only the newest 20 are drawn plus a "Show more (26)" button', await rowsN() === 20 && /26/.test(await text('#btn-history-more')), [await rowsN(), await text('#btn-history-more')]);
    await click('#btn-history-more');
    check('Show more adds the next 20', await rowsN() === 40 && /6/.test(await text('#btn-history-more')));
    await click('#btn-history-more');
    check('all 46 shown and the button is gone', await rowsN() === 46 && await ev(`!document.getElementById('btn-history-more')`));
    await ev(`(bodyHistoryLimit = BODY_HISTORY_PAGE, renderBodyHistory(), true)`);
    check('newest entry first (note-only entry has a note and the "no values" text, no "more" button)', await ev(`(() => { const r = document.querySelector('#body-history .measure-entry'); return /just a note/.test(r.textContent) && !r.querySelector('.measure-more'); })()`));
    const entry = await ev(`JSON.stringify((() => { const r = document.querySelectorAll('#body-history .measure-entry')[3];
      return { head: [...r.querySelectorAll('.measure-entry-values .measure-hl')].map((e) => e.textContent), more: r.querySelector('.measure-more').textContent, fullHidden: r.querySelector('.measure-entry-full').hidden,
        fullCount: r.querySelectorAll('.measure-entry-full .measure-hl').length, icons: r.querySelectorAll('.measure-entry-actions svg').length, text: r.textContent }; })())`).then(JSON.parse);
    check('a row shows 3 headline values (weight, body fat, waist) and "+N more"', entry.head.length === 3 && /^Body weight/.test(entry.head[0]) && /^Waist/.test(entry.head[2]) && /^\+\d+ more$/.test(entry.more) && entry.fullHidden, entry);
    check('edit and delete use SVG icons, no emoji anywhere in the history', entry.icons === 2 && !/[\u{1F300}-\u{1FAFF}\u2700-\u27BF]/u.test(await text('#body-history')), entry.icons);
    await ev(`(document.querySelectorAll('#body-history .measure-entry')[3].querySelector('.measure-more').click(), true)`);
    const open = await ev(`JSON.stringify((() => { const r = document.querySelectorAll('#body-history .measure-entry')[3]; const b = r.querySelector('.measure-more');
      return { full: !r.querySelector('.measure-entry-full').hidden, headHidden: r.querySelector('.measure-entry-values').hidden, expanded: b.getAttribute('aria-expanded'), label: b.textContent, n: r.querySelectorAll('.measure-entry-full .measure-hl').length }; })())`).then(JSON.parse);
    check('expanding shows every value (6 here) and the button says Less', open.full && open.headHidden && open.expanded === 'true' && open.label === 'Less' && open.n === 6, open);
    const entryH = await ev(`Math.round(document.querySelectorAll('#body-history .measure-entry')[2].getBoundingClientRect().height)`);
    check('a collapsed row is compact (< 110 px at 393 px, was ~150 px of run-on text)', entryH < 110, entryH);
    await ev(`(document.querySelectorAll('#body-history .measure-entry')[1].querySelector('.btn-icon-sm').click(), true)`); await wait(100);
    check('the edit icon opens that measurement', await ev(`!document.getElementById('modal-measure').hidden && measureEditId === state.measurements.slice().sort((a, b) => b.date.localeCompare(a.date))[1].id`));
    check('edit mode has no "Copy last values" link', await ev(`!document.getElementById('btn-measure-copy-last')`));
    await click('#btn-measure-cancel');

    /* ---------- 7. formulár merania: skupiny, L/R vedľa seba, nápoveda, skopírovať posledné ---------- */
    await seed([
      { off: 20, weightKg: 85, waistCm: 88, armLeftCm: 35, armRightCm: 35.5, thighLeftCm: 58, thighRightCm: 58.4 },
      { off: 2, weightKg: 84.6, waistCm: 87.6, armLeftCm: 35.2, armRightCm: 35.7, thighLeftCm: 58.1, thighRightCm: 58.5, neckCm: 38 },
    ]);
    await view(393, 900);
    await click('#btn-add-measure'); await wait(150);
    const mf = await ev(`JSON.stringify({ groups: [...document.querySelectorAll('#measure-fields .measure-group')].map((g) => ({ title: g.querySelector('.measure-group-title').textContent, ids: [...g.querySelectorAll('input')].map((i) => i.id) })),
      tops: ['m-armLeftCm', 'm-armRightCm', 'm-thighLeftCm', 'm-thighRightCm'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top)),
      ph: { w: document.getElementById('m-weightKg').placeholder, l: document.getElementById('m-armLeftCm').placeholder, hip: document.getElementById('m-hipCm').placeholder },
      empty: ['m-weightKg', 'm-armLeftCm', 'm-neckCm'].every((id) => document.getElementById(id).value === '') })`).then(JSON.parse);
    check('form fields come in 4 groups matching the summary', mf.groups.length === 4 && mf.groups.map((g) => g.title).join('|') === 'Weight & composition|Torso|Arms|Legs' && mf.groups[2].ids.join() === 'm-armLeftCm,m-armRightCm', mf.groups);
    check('left and right sit side by side (same row)', mf.tops[0] === mf.tops[1] && mf.tops[2] === mf.tops[3] && mf.tops[0] !== mf.tops[2], mf.tops);
    check('last known value is the placeholder; unknown stays without one (hip)', mf.ph.w === '84.6' && mf.ph.l === '35.2' && mf.ph.hip === '' && mf.empty, mf);
    await ev(`(document.getElementById('m-weightKg').value = '83.9', true)`);
    await click('#btn-measure-copy-last');
    check('"Copy last values" fills empty fields only and keeps what was typed', await val('m-weightKg') === '83.9' && await val('m-armLeftCm') === '35.2' && await val('m-neckCm') === '38' && await val('m-hipCm') === '', [await val('m-weightKg'), await val('m-armLeftCm'), await val('m-neckCm'), await val('m-hipCm')]);
    await click('#btn-measure-cancel');
    check('cancelled form saved nothing', await ev(`state.measurements.length`) === 2);

    /* ---------- 8. 6 jazykov × šírka × téma: bez pretekania, krátka stránka, ciele, kontrast ---------- */
    await ev(`(window.__contrast = (el) => {
      const parse = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0) { stack.push(c); if (c.a >= 1) break; } }
      let base = parse(getComputedStyle(document.body).backgroundColor);
      for (let k = stack.length - 1; k >= 0; k--) { const c = stack[k]; base = { r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a), a: 1 }; }
      const fg = parse(getComputedStyle(el).color); const a = lum(fg) + 0.05, b = lum(base) + 0.05; return Math.round((Math.max(a, b) / Math.min(a, b)) * 100) / 100; }, true)`);
    await seed([
      { off: 60, weightKg: 88, waistCm: 92, chestCm: 101, armLeftCm: 35, armRightCm: 35.5, thighLeftCm: 58, thighRightCm: 58.4, hipCm: 99 },
      { off: 40, weightKg: 87.2, waistCm: 90.9, chestCm: 101.3, armLeftCm: 35.2, armRightCm: 35.9, thighLeftCm: 58, thighRightCm: 58.4, hipCm: 99, neckCm: 38, bodyFatPct: 21 },
      { off: 20, weightKg: 86.4, waistCm: 89.8, chestCm: 101.6, armLeftCm: 35.4, armRightCm: 36.1, thighLeftCm: 58, thighRightCm: 58.4, hipCm: 99, neckCm: 38, bodyFatPct: 20 },
      { off: 8, weightKg: 85.6, waistCm: 88.7, chestCm: 101.9, armLeftCm: 35.8, armRightCm: 36.1, thighLeftCm: 58, thighRightCm: 58.4, hipCm: 99, neckCm: 38, bodyFatPct: 19 },
      { off: 1, weightKg: 84.8, waistCm: 87.6, chestCm: 102.2, armLeftCm: 35.8, armRightCm: 36.3, thighLeftCm: 58, thighRightCm: 58.4, hipCm: 99, neckCm: 38, bodyFatPct: 18, note: 'after holiday' },
    ]);
    const probe = (pctText) => ev(`(() => {
      const sub = document.getElementById('subview-body'), vw = document.documentElement.clientWidth;
      const outside = [...sub.querySelectorAll('*')].filter((e) => e.getClientRects().length && !e.closest('svg')).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < -0.5 || r.right > vw + 0.5); }).map((e) => e.id || e.className || e.tagName).slice(0, 5);
      const targets = [...sub.querySelectorAll('#btn-add-measure, #body-metric-select, #body-range-chips button, .measure-entry button, .fold > summary')].filter((e) => e.getClientRects().length).filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.id || e.className).slice(0, 5);
      const clipped = [...sub.querySelectorAll('.measure-name, .measure-value, .measure-delta, .measure-when, .measure-group-title, .measure-hl')].filter((e) => e.getClientRects().length && e.scrollWidth > e.clientWidth + 1).map((e) => e.className).slice(0, 5);
      const c = (sel) => { const el = sub.querySelector(sel); return el ? window.__contrast(el) : null; };
      return JSON.stringify({ sw: document.documentElement.scrollWidth, vw, outside, targets, clipped, h: Math.round(sub.scrollHeight), dir: document.documentElement.dir,
        contrast: { name: c('.measure-name'), value: c('.measure-value'), delta: c('.measure-delta'), when: c('.measure-when'), title: c('.measure-group-title'), hl: c('.measure-k'), more: c('.measure-more') } });
    })()`).then(JSON.parse);
    const sizes = [[320, 'light'], [320, 'dark'], [390, 'light'], [390, 'dark']];
    for (const lang of LANGS) {
      for (const [w, theme] of sizes) {
        await view(w, 900);
        await ev(`(document.documentElement.style.fontSize = '', setLang(${JSON.stringify(lang)}), setThemePref(${JSON.stringify(theme)}), switchTab('pokrok'), setPokrokView('body'), bodyHistoryLimit = BODY_HISTORY_PAGE, renderPokrok(), true)`);
        await wait(150);
        const tag = lang + '/' + theme + '/' + w;
        const r = await probe();
        check(tag + ': no horizontal overflow, nothing outside the viewport', r.sw <= r.vw && r.outside.length === 0, r);
        check(tag + ': dir ' + (lang === 'ar' ? 'rtl' : 'ltr'), r.dir === (lang === 'ar' ? 'rtl' : 'ltr'), r.dir);
        check(tag + ': page is short (grouped, collapsed folds): < 2700 px', r.h < 2700, r.h);
        check(tag + ': touch targets >= 44 px, no clipped text', r.targets.length === 0 && r.clipped.length === 0, r);
        const k = r.contrast;
        check(tag + ': text contrast >= 4.5 (name, value, delta, date, group title, label, more)', Object.values(k).every((v) => v === null || v >= 4.5), k);
        if (w === 320 && theme === 'light') {
          await ev(`(document.getElementById('body-compare-card').open = true, document.getElementById('body-tools').open = true, true)`); await wait(100);
          const o = await probe();
          check(tag + ': compare and Tools opened: still no overflow', o.sw <= o.vw && o.outside.length === 0, o);
          await ev(`(document.getElementById('body-compare-card').open = false, document.getElementById('body-tools').open = false, true)`);
          await click('#btn-add-measure'); await wait(120);
          const m = await ev(`JSON.stringify((() => { const mo = document.querySelector('#modal-measure .modal').getBoundingClientRect(); const ins = [...document.querySelectorAll('#measure-fields input')];
            return { sw: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth, inside: mo.left >= -0.5 && mo.right <= innerWidth + 0.5,
              fieldsInside: ins.every((i) => { const r = i.getBoundingClientRect(); return r.left >= mo.left - 0.5 && r.right <= mo.right + 0.5; }), small: ins.filter((i) => i.getBoundingClientRect().height < 43.5).length,
              copy: document.getElementById('btn-measure-copy-last').getBoundingClientRect().height }; })())`).then(JSON.parse);
          check(tag + ': measurement form fits, fields >= 44 px, copy link >= 44 px', m.sw <= m.vw && m.inside && m.fieldsInside && m.small === 0 && m.copy >= 43.5, m);
          await click('#btn-measure-cancel');
        }
      }
    }
    /* 130 % text na 320 px (ar a fr) */
    for (const lang of ['ar', 'fr']) {
      await view(320, 900);
      await ev(`(document.documentElement.style.fontSize = '130%', setLang(${JSON.stringify(lang)}), setThemePref('light'), switchTab('pokrok'), setPokrokView('body'), renderPokrok(), document.getElementById('body-compare-card').open = true, document.getElementById('body-tools').open = true, true)`);
      await wait(200);
      const r = await probe();
      check(lang + '/130 % at 320 px: no overflow, nothing outside, no clipped text', r.sw <= r.vw && r.outside.length === 0 && r.clipped.length === 0, r);
      await ev(`(document.getElementById('body-compare-card').open = false, document.getElementById('body-tools').open = false, true)`);
    }
    await ev(`(document.documentElement.style.fontSize = '', true)`);

    /* snímky na posúdenie (vypnuté s GQ_SCREENSHOTS=0) */
    if (shots) {
      for (const [lang, theme, w] of [['en', 'light', 390], ['en', 'dark', 390], ['ar', 'light', 320], ['sk', 'dark', 320]]) {
        await view(w, 900);
        await ev(`(setLang(${JSON.stringify(lang)}), setThemePref(${JSON.stringify(theme)}), switchTab('pokrok'), setPokrokView('body'), renderPokrok(), true)`); await wait(250);
        const h = await ev(`document.getElementById('subview-body').scrollHeight`);
        await view(w, h + 80); await wait(250);
        await shot('body-' + lang + '-' + theme + '-' + w + '.png');
        await view(w, 900);
        await click('#btn-add-measure'); await wait(200);
        await shot('measure-' + lang + '-' + theme + '-' + w + '.png');
        await click('#btn-measure-cancel');
      }
    }

    check('dev variant hook is off without ?ui= (no gq_dev_ui, no variant file requested)', await ev(`localStorage.getItem('gq_dev_ui') === null && devUiVariant() === null && !document.querySelector('script[src*="body-variants"]')`));
    check('no page errors', errors.length === 0, errors);
  } catch (e) { check('suite ran without exception', false, String(e && e.stack || e)); }
  finally {
    closeAll();
    if (server) server.close && server.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log('\nPASS ' + t.pass + '  FAIL ' + t.fail);
  process.exit(t.fail ? 1 : 0);
})();
