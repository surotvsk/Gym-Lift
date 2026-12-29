'use strict';
/* Gym-Lift — série a objem podľa svalovej skupiny (gym-basics fáza 2, úloha 4), v reálnom headless Chrome. Bez účtov, bez siete.

     node tests/app/muscles.js

   Kontroluje: muscleShare (hlavný sval 1, pomocné 0.5, vlastný/neznámy cvik = other), muscleWeek (pracovné série + drop série,
   objem = váha × opakovania × podiel, asistované len série, rozcvičky nikdy), muscleTrend (8 týždňov, najstarší prvý),
   hranicu týždňa cez weekKey (nedeľa 23:00 patrí do rovnakého týždňa ako v dlaždici Týždeň), presne jednu novú dlaždicu v Stats,
   list Svaly (navigácia ‹ ›, bez budúcich týždňov, štandard listu: dialóg, Esc, fokus, isBusy, späť), prázdny stav bez NaN,
   6 jazykov + RTL, svetlý/tmavý režim na 390 px, žiadne chyby v konzole. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Browser } = require('../sync/lib');

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8124;
const BASE = 'http://localhost:' + PORT + '/';
const WORK = process.env.GQ_WORK || path.join(os.tmpdir(), 'gq-app-muscles');
const J = JSON.stringify;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + (typeof info === 'string' ? info : J(info)) : '')); }
}
const near = (a, b) => typeof a === 'number' && Math.abs(a - b) < 1e-9;

(async () => {
  fs.mkdirSync(path.join(WORK, 'shots'), { recursive: true });
  const emptyCfg = path.join(WORK, 'community-config.empty.js');
  fs.writeFileSync(emptyCfg, "window.GYMQUEST_COMMUNITY = { supabaseUrl: '', supabaseAnonKey: '' };\n");
  process.env.GQ_COMMUNITY_CONFIG = emptyCfg;
  const server = await startServer(PORT, { new: REPO });
  const b = new Browser('muscles-' + Date.now().toString(36), 9876, path.join(WORK, 'profiles'));
  const p = await b.launch();
  const logs = [];
  await p.c.send('Log.enable');
  p.c.on('Log.entryAdded', (e) => { if (e.entry.level === 'error' && !/favicon/.test(e.entry.url || '')) logs.push(e.entry.text); });
  p.c.on('Runtime.exceptionThrown', (e) => logs.push('exception ' + JSON.stringify(e.exceptionDetails && e.exceptionDetails.text)));
  await p.c.send('Runtime.enable');
  const sheet = `document.getElementById('modal-muscles')`;
  const ev = (s) => p.eval(s);
  const esc = () => p.eval(`(document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true)`);
  const hidden = () => p.eval(`${sheet}.hidden`);
  const text = () => p.eval(`${sheet}.innerText`);
  const DAY = `const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };`;
  try {
    await p.navigate(BASE);
    await p.eval(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); setLang('en'); return true; })()`);

    console.log('== empty user');
    await p.eval(`(state.history = [], saveState(), switchTab('pokrok'), setPokrokView('stats'), renderStatsGrid(), true)`);
    await wait(200);
    const cnt0 = await ev(`document.querySelectorAll('#stats-grid .bt').length`);
    check('empty: tile says "No sets this week"', /No sets this week/.test(await ev(`document.querySelector('#stats-grid [data-go="muscles"]').innerText`)), await ev(`(document.querySelector('#stats-grid [data-go="muscles"]') || document.body).innerText`));
    check('empty: no NaN anywhere on Stats', !/NaN|undefined/.test(await ev(`document.getElementById('stats-grid').innerText`)));
    await p.eval(`(openMuscles(), true)`); await wait(150);
    check('empty: sheet opens with the empty text, no NaN/undefined/raw key', !(await hidden()) && /No sets this week/.test(await text()) && !/NaN|undefined|muscles\./.test(await text()), await text());
    check('empty: total volume 0 kg', /0 kg/.test(await text()), await text());
    await esc(); await wait(60);

    console.log('== data helpers');
    await p.eval(`(() => { ${DAY}
      state.history = [
        { id: 'a1', date: day(0), planId: 'pp', planName: 'Push', exercises: [
          { name: 'Bench Press', exId: 'bench-press', sets: 3, reps: 5, weight: 100, setsDone: 3, warmups: [{ weight: 40, reps: 10 }, { weight: 60, reps: 5 }] },
          { name: 'Zottman curl', sets: 2, reps: 10, weight: 12, setsDone: 2 }] },
        { id: 'a2', date: day(0), planId: 'pp', planName: 'Pull', exercises: [
          { name: 'Assisted Pull-ups', exId: 'assisted-pull-ups', sets: 2, reps: 8, weight: 30, setsDone: 2, assisted: true }] },
        { id: 'a3', date: day(0), planId: 'pp', planName: 'Drops', exercises: [
          { name: 'Lateral Raises', exId: 'lateral-raises', sets: 1, reps: 10, weight: 10, setsDone: 1, drops: [{ weight: 6, reps: 12 }] }] },
        { id: 'p1', date: day(7), planId: 'pp', planName: 'Legs', exercises: [
          { name: 'Squat', exId: 'squats', sets: 4, reps: 5, weight: 120, setsDone: 4 }] }];
      saveState(); return true; })()`);
    const share = await ev(`JSON.stringify({ bench: muscleShare({ name: 'Bench Press', exId: 'bench-press' }), custom: muscleShare({ name: 'Zottman curl' }), junk: muscleShare(null), keys: MUSCLE_KEYS })`);
    const sh = JSON.parse(share);
    check('bench loads chest and triceps, not biceps', sh.bench.chest === 1 && sh.bench.triceps === 0.5 && sh.bench.shoulders === 0.5 && !sh.bench.biceps && !sh.bench.arms, sh.bench);
    check('muscleShare custom / junk -> { other: 1 }', J(sh.custom) === '{"other":1}' && J(sh.junk) === '{"other":1}', sh);
    const wk = JSON.parse(await ev(`JSON.stringify(muscleWeek(currentWeekKey()))`));
    check('this week: chest 3 (bench) , other 2 (custom curl)', near(wk.sets.chest, 3) && near(wk.sets.other, 2), wk.sets);
    check('push and pull helpers stay separate: triceps 1.5, biceps 1', near(wk.sets.triceps, 1.5) && near(wk.sets.biceps, 1) && !wk.sets.arms, wk.sets);
    /* shoulders: bench 3×0.5 = 1.5; lateral raises (primary shoulders): 1 set + 1 drop = 2 */
    check('shoulders = 1.5 (bench helper) + 2 (lateral raise + its drop) = 3.5', near(wk.sets.shoulders, 3.5), wk.sets);
    check('assisted pull-ups add 2 sets to back (library primary), warm-ups never counted', near(wk.sets.back, 2) && near(wk.sets.chest, 3), wk.sets);
    /* Objem: bench 1500 → hrudník 1500, triceps 750, ramená 750; neznámy curl Other 240. */
    check('volume keeps push helpers in triceps and unknown curls in Other', near(wk.volume.chest, 1500) && near(wk.volume.triceps, 750) && !wk.volume.biceps && !wk.volume.arms && near(wk.volume.other, 240), wk.volume);
    check('volume: shoulders = 750 + 172 (drop counted)', near(wk.volume.shoulders, 922), wk.volume);
    check('assisted: back volume 0 (sets only)', !wk.volume.back, wk.volume);
    check('total volume of the week = 1500 + 240 + 172', near(wk.totalVolume, 1912), wk.totalVolume);
    check('no NaN in the week data', !/NaN|null/.test(J(wk)), wk);
    const prevKey = await ev(`weekKey(addDays(new Date(), -7))`);
    const pw = JSON.parse(await ev(`JSON.stringify(muscleWeek(${J(prevKey)}))`));
    check('previous week: squat work belongs to Thighs, not general Legs', near(pw.sets.thighs, 4) && !pw.sets.legs && !pw.sets.chest, pw.sets);
    const tr = JSON.parse(await ev(`JSON.stringify(muscleTrend())`));
    check('muscleTrend: 8 weeks, oldest first, ends with the current week', tr.length === 8, tr.map((x) => x.week));
    const curKey = await ev(`currentWeekKey()`);
    check('trend last = current week, previous = last week; sets match', tr[7].week === curKey && tr[6].week === prevKey && near(tr[7].sets.chest, 3) && near(tr[6].sets.thighs, 4), tr.slice(6));
    check('trend weeks are ascending', tr.every((x, i) => i === 0 || tr[i - 1].week < x.week), tr.map((x) => x.week));

    const armProfiles = await ev(`({
      curl: muscleShare({ name: 'Bicep curls', exId: 'bicep-curls' }),
      extension: muscleShare({ name: 'Rope triceps pushdown', exId: 'rope-triceps-pushdown' }),
      legacy: muscleShare({ name: 'Old custom arm exercise', muscles: { primary: 'arms', secondary: ['core'] } }),
      manual: muscleShare({ name: 'My extension', muscles: { primary: 'triceps', secondary: ['biceps'] } })
    })`);
    check('known curls and extensions classify into different arm muscles', armProfiles.curl.biceps === 1 && !armProfiles.curl.triceps && armProfiles.extension.triceps === 1 && !armProfiles.extension.biceps, armProfiles);
    check('legacy unspecified Arms is preserved, never silently split or doubled', J(armProfiles.legacy) === J({ arms: 1, core: 0.5 }), armProfiles.legacy);
    check('custom assignments accept separate main/helper arm muscles', J(armProfiles.manual) === J({ triceps: 1, biceps: 0.5 }), armProfiles.manual);

    console.log('== name-only history, completed counts and private breakdown');
    const reported = await ev(`(() => { ${DAY}
      const names = ['Hack squat', 'Leg press', 'Bulgarian split squat', 'Lying leg curl', 'Hip thrust', 'Hip abductor', 'Hip adductor', 'Calf raises'];
      const completed = [3, 3, 2, 3, 3, 3, 3, 3];
      state.history = [
        { id: 'reported', date: day(0), planName: 'Reported names', exercises: names.map((name, i) => ({ name, sets: completed[i], setsDone: completed[i], reps: i === 0 || i === 1 ? 10 : 12, weight: [20,20,10,25,20,35,35,10][i] })) },
        { id: 'excluded', date: day(7), planName: 'Outside selected week', exercises: [{ name: 'Hack squat', sets: 10, setsDone: 10, reps: 10, weight: 20 }] }
      ];
      const before = JSON.stringify(state.history);
      window.__muscleHistoryBefore = before;
      const week = muscleWeek(currentWeekKey());
      return { week, ids: state.history[0].exercises.map(e => muscleProfile(e).id), completed: state.history[0].exercises.map(e => muscleSetTotals(e).completed),
        unchanged: before === JSON.stringify(state.history) };
    })()`);
    check('all eight exact names resolve without rewriting names or adding IDs to history', reported.unchanged && J(reported.ids) === J(['hack-squat','leg-press','bulgarian-split-squat','lying-leg-curl','hip-thrust','abductor-machine','adductor-machine','calf-raises']), reported);
    check('completed lower-body work separates thighs, glutes, calves and hip muscles without forcing a single Legs total', near(reported.week.sets.thighs, 12.5) && near(reported.week.sets.glutes, 8.5) && near(reported.week.sets.calves, 3)
      && near(reported.week.sets.abductors, 3) && near(reported.week.sets.adductors, 3) && !reported.week.sets.legs && !reported.week.sets.other && reported.completed.reduce((a,b) => a+b,0) === 23, reported);
    const counts = await ev(`(() => {
      const base = { name: 'Bulgarian split squat', sets: 3, setsDone: 6, reps: 12, weight: 10, unilateral: true };
      return {
        marked: muscleSetTotals(Object.assign({}, base, { sidesDone: { left: [1,2,2,9], right: [1] } })),
        unmarked: muscleSetTotals(Object.assign({}, base, { setsDone: 3 })),
        partial: muscleSetTotals({ name: 'Hack squat', sets: 3, setsDone: 1, reps: 10, weight: 20 }),
        missing: muscleSetTotals({ name: 'Lying leg curl', sets: 3, setsDone: 2 })
      };
    })()`);
    check('only actual valid side marks count: three completed sides become 1.5 paired sets', counts.marked.completed === 3 && near(counts.marked.working, 1.5), counts);
    check('unilateral counter without side arrays is halved once, not assumed to contain both sides', counts.unmarked.completed === 3 && near(counts.unmarked.working, 1.5), counts);
    check('planned sets do not inflate one completed set', counts.partial.completed === 1 && counts.partial.sets === 1, counts.partial);
    check('completed sets without numeric metrics remain counted, with zero volume and a visible explanation', counts.missing.sets === 2 && counts.missing.volume === 0 && counts.missing.missingMetrics, counts.missing);
    await ev(`(openMuscles(), document.querySelector('#muscles-breakdown > summary').click(), true)`);
    await wait(120);
    const trace = await ev(`(() => {
      const body = document.getElementById('muscles-breakdown-body');
      return { text: body.innerText, rows: [...body.querySelectorAll('.mu-trace-row')].map(r => r.innerText),
        excluded: body.querySelector('.mu-excluded').textContent, unchanged: JSON.stringify(state.history) === window.__muscleHistoryBefore };
    })()`);
    check('expanded breakdown shows all eight included exercises and exact saved counts', trace.rows.length === 8 && trace.rows.every((r,i) => r.includes('Saved completed-set count: ' + [3,3,2,3,3,3,3,3][i])), trace);
    const lowerLabels = await ev(`({ thighs: muscleLabel('thighs'), glutes: muscleLabel('glutes'), abductors: muscleLabel('abductors') })`);
    check('breakdown separates hip-thrust and abduction primaries from half-weighted helpers', trace.rows[4].includes(lowerLabels.thighs + ': 1.5') && trace.rows[4].includes(lowerLabels.glutes + ': 3')
      && trace.rows[5].includes(lowerLabels.abductors + ': 3') && trace.rows[5].includes(lowerLabels.glutes + ': 1.5'), trace.rows.slice(4,6));
    check('selected date range excludes the other-week workout without changing history', /Included dates:/.test(trace.text) && /Outside selected week/.test(trace.excluded) && trace.unchanged, trace);
    await ev(`(() => {
      state.history[0].exercises = [
        { name: 'Bulgarian split squat', sets: 3, setsDone: 3, unilateral: true, reps: 12, weight: 10 },
        { name: 'Lying leg curl', sets: 3, setsDone: 2 }
      ];
      renderMuscles(); return true;
    })()`);
    const fallbackTrace = await ev(`document.getElementById('muscles-breakdown-body').innerText`);
    check('missing side arrays are labelled unknown rather than falsely reporting left 0 + right 0', /no side-by-side record/.test(fallbackTrace) && /Completed sides: 3\. Working sets \(sides ÷ 2\): 1\.5\./.test(fallbackTrace) && !/Left 0, right 0/.test(fallbackTrace), fallbackTrace);
    check('missing metrics explanation is displayed for counted completed sets', /counted/.test(fallbackTrace) && await ev(`document.querySelectorAll('#muscles-breakdown-body .mu-trace-row .card-note').length >= 3`), fallbackTrace);
    await ev(`(document.querySelector('#muscles-breakdown > summary').click(), true)`);
    await esc(); await wait(60);

    console.log('== week boundary = weekKey (Sunday 23:00 workout)');
    const bd = (await ev(`(() => { ${DAY}
      const now = new Date(); const mon = new Date(now); mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
      const fmt = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      const sun = new Date(mon); sun.setDate(mon.getDate() + 6); const lastSun = new Date(mon); lastSun.setDate(mon.getDate() - 1);
      state.history = [{ id: 'b1', date: fmt(sun), planId: 'pp', planName: 'Sun', endedAt: new Date(sun.getFullYear(), sun.getMonth(), sun.getDate(), 23, 0).getTime(), exercises: [{ name: 'Bench Press', exId: 'bench-press', sets: 2, reps: 5, weight: 50, setsDone: 2 }] },
        { id: 'b2', date: fmt(lastSun), planId: 'pp', planName: 'LastSun', exercises: [{ name: 'Squat', exId: 'squats', sets: 3, reps: 5, weight: 50, setsDone: 3 }] }];
      saveState(); renderStatsGrid();
      const cur = muscleWeek(currentWeekKey()), prev = muscleWeek(weekKey(addDays(new Date(), -7)));
      const weekTile = document.querySelector('#stats-grid .bt-lime .bt-v').firstChild.textContent;
      return { chestCur: cur.sets.chest || 0, thighsCur: cur.sets.thighs || 0, thighsPrev: prev.sets.thighs || 0, weekTile, sunKey: weekKey(parseDate(fmt(sun))), cur: currentWeekKey() }; })()`));
    check('Sunday workout is in the current week (as the Week tile counts it: 1 workout)', bd.chestCur === 2 && bd.sunKey === bd.cur && String(bd.weekTile).trim() === '1', bd);
    check('last week\'s Sunday belongs to the previous week only', bd.thighsCur === 0 && bd.thighsPrev === 3, bd);

    console.log('== Stats tile');
    await p.eval(`(() => { ${DAY}
      const mon = (n) => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      state.history = [
        { id: 'a1', date: day(0), planId: 'pp', planName: 'Push', exercises: [
          { name: 'Bench Press', exId: 'bench-press', sets: 3, reps: 5, weight: 100, setsDone: 3 },
          { name: 'Zottman curl', sets: 2, reps: 10, weight: 12, setsDone: 2 }] },
        { id: 'p1', date: mon(7), planId: 'pp', planName: 'Legs', exercises: [{ name: 'Squat', exId: 'squats', sets: 4, reps: 5, weight: 120, setsDone: 4 }] },
        { id: 'p2', date: mon(14), planId: 'pp', planName: 'Legs', exercises: [{ name: 'Squat', exId: 'squats', sets: 4, reps: 5, weight: 120, setsDone: 4 }] },
        { id: 'p3', date: mon(13), planId: 'pp', planName: 'Legs', exercises: [{ name: 'Squat', exId: 'squats', sets: 4, reps: 5, weight: 120, setsDone: 4 }] }];
      saveState(); switchTab('pokrok'); setPokrokView('stats'); renderStatsGrid(); return true; })()`);
    await wait(150);
    const tileTxt = (await ev(`document.querySelector('#stats-grid [data-go="muscles"]').innerText.replace(/\\s+/g, ' ').trim()`));
    check('tile reads "Chest · 3 sets"', /Chest · 3 sets/.test(tileTxt), tileTxt);
    const total = await ev(`document.querySelectorAll('#stats-grid .bt').length`);
    const recent = await ev(`document.querySelectorAll('#stats-grid [data-day]').length`);
    check('exactly one new tile vs f9590a9 (12 fixed tiles + recent days + 1 = ' + (12 + recent + 1) + ')', total === 12 + recent + 1 && (await ev(`document.querySelectorAll('#stats-grid [data-go="muscles"]').length`)) === 1, { total, recent, empty: cnt0 });
    check('tile is neutral: no colour class (bt-lime/lav/peach/sky/dark)', await ev(`!/bt-(lime|lav|peach|sky|dark)/.test(document.querySelector('#stats-grid [data-go="muscles"]').className)`));
    check('tile sits after the Records / Achievements tiles', await ev(`(() => { const l = [...document.querySelectorAll('#stats-grid .bt')]; const i = l.findIndex((x) => x.dataset.go === 'muscles'); return l[i - 1].dataset.go === 'motivation'; })()`));

    console.log('== sheet: open, navigate, standard');
    await p.eval(`(() => { const t = document.querySelector('#stats-grid [data-go="muscles"]'); t.focus(); t.click(); return true; })()`); await wait(200);
    check('tap on the tile opens #modal-muscles', !(await hidden()));
    check('labelled modal dialog', await ev(`(() => { const d = ${sheet}.querySelector('.modal'); const l = d.getAttribute('aria-labelledby'); return d.getAttribute('role') === 'dialog' && d.getAttribute('aria-modal') === 'true' && !!document.getElementById(l) && document.getElementById(l).textContent.trim().length > 0; })()`));
    check('focus moved into the sheet', await ev(`${sheet}.contains(document.activeElement)`));
    check('isBusy() is true while open', await ev(`isBusy()`));
    const rows = await ev(`Array.from(${sheet}.querySelectorAll('.mu-row')).map((r) => r.innerText.replace(/\\s+/g, ' ').trim())`);
    check('rows sorted by sets: Chest 3, Other 2, then deltoids and triceps 1.5', rows.length === 4 && /^Chest/.test(rows[0]) && /^Other/.test(rows[1]), rows);
    check('zero muscles are hidden (no Back, Legs, Glutes, Core)', !rows.some((r) => /Back|Legs|Glutes|Core/.test(r)), rows);
    check('helper contribution appears as 1.5 triceps sets', rows.some((r) => /Triceps 1\.5/.test(r)), rows);
    check('each row has a sparkline (8 weeks, 1 polyline) and a bar', await ev(`Array.from(${sheet}.querySelectorAll('.mu-row')).every((r) => r.querySelectorAll('svg.xp-compact polyline').length === 1 && !!r.querySelector('.mu-bar'))`));
    check('week label "This week"; next is disabled; no future weeks', /This week/.test(await ev(`document.getElementById('muscles-week').textContent`)) && await ev(`document.getElementById('btn-muscles-next').disabled`));
    check('total volume shown in kg: 1500 + 240 = 1740 kg', /1740 kg/.test(await text()), await text());
    check('note: counting rule and 10–20 guidance, no target/colour', /1 set/.test(await text()) && /10–20 sets/.test(await text()), await text());
    await p.eval(`(document.getElementById('btn-muscles-prev').click(), true)`); await wait(100);
    const rows1 = await ev(`Array.from(${sheet}.querySelectorAll('.mu-row')).map(r => ({ muscle: MUSCLE_KEYS.find(code => muscleLabel(code) === r.querySelector('.mu-name').textContent), sets: Number(r.querySelector('.mu-val bdi').textContent) }))`);
    check('previous-week chart ranks four thigh sets above their two-set glute/core helpers', J(rows1) === J([{muscle:'thighs',sets:4},{muscle:'glutes',sets:2},{muscle:'core',sets:2}]), rows1);
    check('next is enabled after ‹', await ev(`!document.getElementById('btn-muscles-next').disabled`));
    await p.eval(`(document.getElementById('btn-muscles-prev').click(), true)`); await wait(100);
    check('two weeks ago chart combines both squat days into eight thigh sets', await ev(`(() => {const row=document.querySelector('#muscles-list .mu-row');return row.querySelector('.mu-name').textContent===muscleLabel('thighs')&&Number(row.querySelector('.mu-val bdi').textContent)===8;})()`));
    await p.eval(`(() => { for (let i = 0; i < 30; i++) { const bt = document.getElementById('btn-muscles-prev'); if (bt.disabled) break; bt.click(); } return true; })()`); await wait(100);
    check('‹ stops at the oldest week of the history (disabled)', await ev(`document.getElementById('btn-muscles-prev').disabled`));
    check('focus is not lost when a button becomes disabled (stays inside the sheet)', await ev(`${sheet}.contains(document.activeElement) && document.activeElement !== document.body`));
    await p.eval(`(() => { for (let i = 0; i < 30; i++) { const bt = document.getElementById('btn-muscles-next'); if (bt.disabled) break; bt.click(); } return true; })()`); await wait(100);
    check('› returns to this week and stops there', /This week/.test(await ev(`document.getElementById('muscles-week').textContent`)) && await ev(`document.getElementById('btn-muscles-next').disabled && ${sheet}.contains(document.activeElement)`));
    check('buttons are >= 44 px', await ev(`['btn-muscles-prev', 'btn-muscles-next', 'btn-muscles-close'].every((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.width >= 43.5 && r.height >= 43.5; })`));
    check('no colour judgement: bars use one accent colour only', await ev(`new Set(Array.from(${sheet}.querySelectorAll('.mu-bar > i')).map((i) => getComputedStyle(i).backgroundColor)).size === 1`));
    check('no NaN / undefined anywhere in the sheet', !/NaN|undefined|\[object/.test(await text()));
    await esc(); await wait(100);
    check('Escape closes, focus returns to the Muscles tile', (await hidden()) && await ev(`document.activeElement.dataset.go === 'muscles'`));
    await p.eval(`(document.querySelector('#stats-grid [data-go="muscles"]').click(), true)`); await wait(100);
    check('reopens on This week (state reset)', /This week/.test(await ev(`document.getElementById('muscles-week').textContent`)));
    await p.eval(`(document.getElementById('btn-muscles-close').click(), true)`); await wait(60);
    check('close button closes; isBusy() false again', (await hidden()) && !(await ev(`isBusy()`)));
    check('listed in NATIVE_BACK_CLOSE', await ev(`NATIVE_BACK_CLOSE.some((e) => e[0] === 'modal-muscles' && !!document.querySelector(e[1]))`));
    await p.eval(`(openMuscles(), true)`); await wait(60);
    await p.eval(`(history.back && 0, document.querySelector(NATIVE_BACK_CLOSE.find((e) => e[0] === 'modal-muscles')[1]).click(), true)`); await wait(60);
    check('native back selector closes the sheet', await hidden());
    check('bentoGo("muscles") opens the sheet', await ev(`(bentoGo('muscles'), !${sheet}.hidden)`));
    await esc(); await wait(60);

    console.log('== 1000 entries are fast');
    const t = await ev(`(() => { ${DAY}
      const bak = state.history; state.history = [];
      for (let i = 0; i < 1000; i++) state.history.push({ id: 'k' + i, date: day(i % 400), planId: 'pp', planName: 'X', exercises: [
        { name: 'Bench Press', exId: 'bench-press', sets: 3, reps: 5, weight: 80, setsDone: 3 }, { name: 'Squat', exId: 'squats', sets: 3, reps: 5, weight: 100, setsDone: 3 }, { name: 'Zottman', sets: 2, reps: 8, weight: 10, setsDone: 2 }] });
      const t0 = performance.now(); renderStatsGrid(); openMuscles(); const t1 = performance.now(); closeMuscles(); state.history = bak; return t1 - t0; })()`);
    check('Stats render + open sheet with 1000 entries < 300 ms (' + Math.round(t) + ' ms)', t < 300, t);

    console.log('== languages / RTL / themes at 390 px');
    await p.eval(`(() => { ${DAY}
      state.history = [
        { id: 'a1', date: day(0), planId: 'pp', planName: 'Push', exercises: [{ name: 'Bench Press', exId: 'bench-press', sets: 3, reps: 5, weight: 100, setsDone: 3 }, { name: 'Zottman curl', sets: 2, reps: 10, weight: 12, setsDone: 2 }, { name: 'Squat', exId: 'squats', sets: 4, reps: 5, weight: 120, setsDone: 4 }] },
        { id: 'p1', date: day(7), planId: 'pp', planName: 'Pull', exercises: [{ name: 'Bent Over Rows', exId: 'bent-over-rows', sets: 4, reps: 8, weight: 60, setsDone: 4 }] },
        { id: 'p2', date: day(14), planId: 'pp', planName: 'Pull', exercises: [{ name: 'Bent Over Rows', exId: 'bent-over-rows', sets: 3, reps: 8, weight: 60, setsDone: 3 }] }];
      saveState(); return true; })()`);
    await p.c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    for (const lang of ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar']) {
      await p.eval(`(setLang(${J(lang)}), switchTab('pokrok'), setPokrokView('stats'), renderStatsGrid(), openMuscles(), true)`); await wait(150);
      const x = await ev(`(() => { const m = ${sheet}.querySelector('.modal'); const tile = document.querySelector('#stats-grid [data-go="muscles"]').innerText;
        return { dir: document.documentElement.dir, raw: ${sheet}.innerText + ' ' + tile, over: m.scrollWidth <= m.clientWidth + 1, rows: ${sheet}.querySelectorAll('.mu-row').length,
          miss: Object.keys(I18N.en).filter((k) => k.startsWith('muscles.') && I18N[${J(lang)}][k] === undefined), same: ${J(lang)} !== 'en' && ${J(lang)} !== 'sk' ? Object.keys(I18N.en).filter((k) => k.startsWith('muscles.') && I18N[${J(lang)}][k] === I18N.en[k]) : [] }; })()`);
      check(lang + ': no raw key / NaN / undefined, no overflow, rows drawn, all muscles.* keys translated', !/muscles\.|NaN|undefined/.test(x.raw) && x.over && x.rows >= 4 && x.miss.length === 0, x);
      if (lang === 'ar') {
        check('ar: right-to-left', x.dir === 'rtl');
        if (process.env.GQ_SCREENSHOTS !== '0') {
        const s = await p.c.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(WORK, 'shots', 'muscles-ar.png'), Buffer.from(s.data, 'base64'));
        }
      }
      await esc(); await wait(60);
    }
    await p.eval(`(setLang('en'), true)`);
    for (const theme of ['light', 'dark']) {
      await p.eval(`(document.documentElement.setAttribute('data-theme', ${J(theme)}), switchTab('pokrok'), setPokrokView('stats'), renderStatsGrid(), openMuscles(), true)`); await wait(200);
      if (process.env.GQ_SCREENSHOTS !== '0') {
      const s = await p.c.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(WORK, 'shots', 'muscles-' + theme + '.png'), Buffer.from(s.data, 'base64'));
      }
      check(theme + ': sheet fits 390 px', await ev(`(() => { const m = ${sheet}.querySelector('.modal'); return m.scrollWidth <= m.clientWidth + 1 && m.getBoundingClientRect().width <= 390; })()`));
      await esc(); await wait(60);
    }
    check('no console errors', logs.length === 0, logs);
  } catch (e) { fail++; console.log('  FAIL threw ' + (e && e.stack || e)); }
  b.killHard(true); await server.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
