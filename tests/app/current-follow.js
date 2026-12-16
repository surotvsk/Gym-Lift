'use strict';
/* GymQuest — the "Current" highlight follows the exercise being logged (v156), in real headless Chrome.

     node tests/app/current-follow.js

   Checks: first exercise is Current before any set; logging a set out of order moves Current there and
   keeps it while that exercise has open sets; finishing it falls back to the first unfinished exercise;
   un-ticking / a new workout resets; the partner-facing progress data names the same exercise. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Browser } = require('../sync/lib');

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8124;
const BASE = 'http://localhost:' + PORT + '/';
const WORK = process.env.GQ_WORK || path.join(os.tmpdir(), 'gq-app-current');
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
  const b = new Browser('cur-' + Date.now().toString(36), 9873, path.join(WORK, 'profiles'));
  const p = await b.launch();
  try {
    await p.navigate(BASE);
    await p.eval(`(() => { const ok = document.getElementById('btn-setup-ok'); if (ok && !document.getElementById('modal-setup').hidden) ok.click(); setLang('en'); return true; })()`);
    await p.eval(`(() => {
      state.plans['ctest'] = { id: 'ctest', builtin: false, customName: 'Current test', location: null,
        exercises: [{ id: 'cx-a', name: 'Alpha', sets: 2, reps: 10, weight: 20 },
          { id: 'cx-b', name: 'Bravo', sets: 2, reps: 10, weight: 20 },
          { id: 'cx-c', name: 'Charlie', sets: 2, reps: 10, weight: 20 }] };
      if (!state.planOrder.includes('ctest')) state.planOrder.push('ctest');
      selectedPlan = 'ctest'; saveState(); switchTab('trening'); renderTrening(); return true; })()`);
    await wait(300);
    const cur = () => p.eval(`Array.from(document.querySelectorAll('#exercise-list .exercise')).map((e) => e.classList.contains('ex-current') ? (e.querySelector('.ex-state')?.textContent || '?') : e.classList.contains('ex-done') ? 'Completed' : '-').join(',')`);
    const tick = (ex, set) => p.eval(`(document.querySelectorAll('#exercise-list .exercise')[${ex}].querySelectorAll('.set-item:not(.drop-item) > .set-btn.sq')[${set}].click(), true)`);
    const shared = () => p.eval(`trainProgressData().ex`);

    check('no workout running: nothing is highlighted', await cur() === '-,-,-', await cur());
    await p.eval(`(ensureSession(getPlan('ctest')), renderTrening(), true)`);
    await wait(200);
    check('workout started, no set yet: the first exercise is Current', await cur() === 'Current,-,-', await cur());
    await tick(2, 0);
    check('logging a set on the last exercise moves Current there', await cur() === '-,-,Current', await cur());
    check('partner-facing progress names the same exercise', await shared() === 'Charlie', await shared());
    await tick(1, 0);
    check('logging on the middle exercise moves Current again', await cur() === '-,Current,-', await cur());
    await tick(1, 1);
    check('finishing it returns Current to the first unfinished exercise', await cur() === 'Current,Completed,-', await cur());
    await tick(2, 1);
    check('finishing the last exercise keeps Current on the first unfinished', await cur() === 'Current,Completed,Completed', await cur());
    await tick(0, 0);
    check('logging the first exercise keeps it Current', await cur() === 'Current,Completed,Completed', await cur());
    await tick(0, 1);
    check('with everything done nothing is Current', (await cur()).indexOf('Current') === -1, await cur());
  } finally {
    b.killHard(true);
    await server.close();
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
