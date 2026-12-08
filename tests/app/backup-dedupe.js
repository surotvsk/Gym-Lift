'use strict';
/* GymQuest — automatická záloha nestiahne ten istý obsah dvakrát (v133), v reálnom headless Chrome.
   Bez účtov a siete: prázdna Community konfigurácia, zariadenie sa nesynchronizuje, takže automatika je aktívna.

     GQ_TEST_PORT=8190 node tests/app/backup-dedupe.js

   Checks: prvá záloha sa stiahne; rovnaký obsah po ďalšej ponuke nevytvorí nový súbor, no posunie ponuku;
   zmenený obsah sa stiahne; ručné "Uložiť" vždy vytvorí súbor. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Browser } = require('../sync/lib');

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8124;
const WORK = process.env.GQ_WORK || path.join(os.tmpdir(), 'gq-app-backup-dedupe');
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const emptyCfg = path.join(WORK, 'community-config.empty.js');
  fs.writeFileSync(emptyCfg, "window.GYMQUEST_COMMUNITY = { supabaseUrl: '', supabaseAnonKey: '' };\n");
  process.env.GQ_COMMUNITY_CONFIG = emptyCfg;
  const server = await startServer(PORT, { new: REPO });
  const b = new Browser('dedupe-' + Date.now().toString(36), 9893, path.join(WORK, 'profiles'));
  try {
    const p = await b.launch();
    await p.navigate('http://localhost:' + PORT + '/');
    await p.eval(`(() => {
      window.__downloads = [];
      tourOpen = () => false; document.querySelectorAll('.modal-backdrop').forEach((e) => { e.hidden = true; });
      const original = downloadBackupFile;
      downloadBackupFile = (text, name) => { window.__downloads.push(name); return true; };
      state.history = Array.from({ length: 5 }, (_, i) => ({ id: 'h' + i, date: '2026-12-0' + (i + 1), exercises: [] }));
      state.settings.autoBackupOfferedAt = 0; state.settings.autoBackupWorkoutCount = 0;
      localStorage.removeItem(BACKUP_HASH_KEY); hideBackupStrip();
      return autoBackupActive();
    })()`).then((active) => check('automatic backup is active on this unsynced device', active === true, active));
    const offer = (reset) => p.eval(`(() => {
      ${reset ? 'state.settings.autoBackupOfferedAt = 0; state.settings.autoBackupWorkoutCount = 0;' : ''}
      hideBackupStrip(); refreshBackupOffer(); return { n: window.__downloads.length, offered: state.settings.autoBackupOfferedAt, count: state.settings.autoBackupWorkoutCount };
    })()`);
    let r = await offer(false);
    check('first due backup is downloaded', r.n === 1 && r.offered > 0, r);
    r = await offer(true);
    check('same content is not downloaded again, but the offer moves forward', r.n === 1 && r.offered > 0 && r.count === 5, r);
    await p.eval(`(state.history.push({ id: 'h5', date: '2026-12-06', exercises: [] }), true)`);
    r = await offer(true);
    check('changed content is downloaded', r.n === 2, r);
    r = await p.eval(`(saveBackupNow(), saveBackupNow(), window.__downloads.length)`);
    check('manual save always creates a file', r === 4, r);
    check('no page errors', p.errors.length === 0, p.errors);
  } finally { b.killHard(true); await server.close(); }
  console.log('\n==== checks: ' + pass + ' passed, ' + fail + ' failed ====');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
