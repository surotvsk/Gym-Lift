'use strict';
// Regression: replacing the old offline app with the browser watch simulator (at /) and the
// native watch viewer (at /native) must release cached navigation without erasing saved data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Browser, waitFor } = require('../sync/lib');
const ROOT = path.resolve(__dirname, '../..');
const PORT = Number(process.env.GQ_TEST_PORT || 8497);
const BASE = 'http://localhost:' + PORT;
const OLD_PAGE = '<title>Old offline preview</title><p>Old offline preview</p>';
const OLD_WORKER = `
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open('preview-regression');
  await cache.put('/', new Response(${JSON.stringify(OLD_PAGE)}, {headers:{'Content-Type':'text/html'}}));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(caches.match('/'));
});`;

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-watch-preview-'));
  const browser = new Browser('cache-migration', Number(process.env.GQ_DEBUG_PORT || 10141), work);
  let viewer;
  const legacy = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': req.url === '/sw.js' ? 'application/javascript' : 'text/html', 'Cache-Control': 'no-store' });
    res.end(req.url === '/sw.js' ? OLD_WORKER : OLD_PAGE);
  });
  try {
    await new Promise(resolve => legacy.listen(PORT, '127.0.0.1', resolve));
    const page = await browser.launch();
    await page.navigate(BASE + '/', { noReady: true });
    await page.eval(`(async () => {
      localStorage.setItem('saved-workout', 'keep');
      await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
    })()`);
    await waitFor(() => page.eval('!!navigator.serviceWorker.controller'), 10000, 'legacy worker controls navigation');
    await page.navigate(BASE + '/', { noReady: true });
    assert.equal(await page.eval('document.title'), 'Old offline preview');
    legacy.closeAllConnections();
    await new Promise(resolve => legacy.close(resolve));
    // Use the real viewer; never send inputs to the user's running emulator.
    viewer = spawn('python3', [path.join(ROOT, 'tools/watch-preview.py'), '--port', String(PORT), '--serial', 'emulator-9998'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    viewer.stdout.on('data', data => { output += data; });
    viewer.stderr.on('data', data => { output += data; });
    await waitFor(() => output.includes('Watch viewer ready:'), 10000, 'viewer startup: ' + output);
    await page.eval('(async () => { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); })()');
    await waitFor(() => page.eval('document.title === "GymLift · Watch simulator"'), 10000, 'cached app replaced by the simulator');
    assert.equal(await page.eval('localStorage.getItem("saved-workout")'), 'keep');
    assert.equal(await page.eval('(async () => (await navigator.serviceWorker.getRegistrations()).length)()'), 0);
    assert.equal(await page.eval('(async () => (await caches.match("/")).text())()'), OLD_PAGE);
    await waitFor(() => page.eval('document.body.dataset.ready === "true"'), 10000, 'simulator fixture loaded');
    console.log('PASS cached navigation migrates to the simulator; saved data and caches remain intact');
    await page.navigate(BASE + '/native', { noReady: true });
    assert.equal(await page.eval('document.title'), 'GymLift · Watch');
    assert.equal(await page.eval('localStorage.getItem("saved-workout")'), 'keep');
    for (const [width, height] of [[1365, 768], [390, 844]]) {
      await page.c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      assert.equal(await page.eval(`Array.from(document.querySelectorAll('.tools button')).every(b => {
        const r = b.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && r.height >= 44;
      })`), true, 'viewer controls visible at ' + width + 'x' + height);
      console.log('PASS Wake and scroll controls are visible at ' + width + 'x' + height);
    }
  } finally {
    browser.killHard(true);
    if (viewer) { viewer.kill(); await new Promise(resolve => viewer.once('exit', resolve)); }
    legacy.closeAllConnections();
    if (legacy.listening) await new Promise(resolve => legacy.close(resolve));
    fs.rmSync(work, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
