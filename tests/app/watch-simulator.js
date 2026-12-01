'use strict';
// Browser regression for the instant watch simulator served at / by tools/watch-preview.py.
// Real headless Chrome, real Python server (--serial emulator-9998, no emulator needed), real
// mouse/keyboard/wheel input through DevTools. No mocks and no app state setters: the only
// test-side helpers are a frozen Date shim (advanced explicitly) and plain storage seeding
// before the page loads. Optional argv[2] = scenario-name regex filter.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Browser, waitFor } = require('../sync/lib');

const ROOT = path.resolve(__dirname, '../..');
const PORT = Number(process.env.GQ_SIM_PORT || 8498);
const BASE = 'http://localhost:' + PORT;
const KEY = 'gymquest_watch_simulator_v1';
const CLOCK_KEY = 'gq_test_clock_advance_ms';
const LABEL = 'Browser simulation · sample data · no real account or messages';
const NOON = new Date(2026, 11, 31, 12, 0, 0).getTime();   // local Dec 31 2026: year boundary one tap away
const TODAY = '2026-12-31';
const J = JSON.stringify;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/* ---------- date helpers (Node's real clock is never used for expectations) ---------- */
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const addDays = (date, n) => { const [y, m, d] = date.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)); };

/* ---------- test-only frozen clock: Date.now()/new Date() = base + explicit advance ---------- */
const clockSource = base => `(() => {
  const Real = Date;
  const now = () => ${base} + Number(sessionStorage.getItem(${J(CLOCK_KEY)}) || 0);
  function Fake(...args) {
    if (!new.target) return new Real(now()).toString();
    return args.length ? new Real(...args) : new Real(now());
  }
  Fake.prototype = Real.prototype; Fake.now = now; Fake.parse = Real.parse; Fake.UTC = Real.UTC;
  window.Date = Fake;
})();`;
let shimId = null;
async function setClock(page, base) {
  if (shimId) await page.c.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: shimId });
  shimId = base == null ? null : (await page.c.send('Page.addScriptToEvaluateOnNewDocument', { source: clockSource(base) })).identifier;
}
const advance = (page, ms) => page.eval(`sessionStorage.setItem(${J(CLOCK_KEY)}, String(Number(sessionStorage.getItem(${J(CLOCK_KEY)}) || 0) + ${ms}))`);

/* ---------- page plumbing ---------- */
const q = selector => `document.querySelector(${J(selector)})`;
const attr = (name, value) => `[${name}=${J(value)}]`;
const seen = [];   // every http(s) request the browser made

async function ready(page) {
  await waitFor(() => page.eval(`!!document.body && document.body.dataset.ready === 'true'`), 15000, 'body[data-ready=true]');
}
async function load(page) {
  await page.navigate(BASE + '/', { noReady: true });
  await ready(page);
}
async function reload(page) {
  const before = page.loads;
  await page.c.send('Page.reload', { ignoreCache: false });
  await waitFor(() => page.loads > before, 30000, 'reload');
  await ready(page);
}
/* Clean origin storage (via a same-origin 404 page, no app running), optional seed, optional clock, then boot the app. */
async function fresh(page, clock, storage) {
  await setClock(page, null);
  await page.c.send('Emulation.setDeviceMetricsOverride', { width: 1365, height: 768, deviceScaleFactor: 1, mobile: false });
  await page.navigate(BASE + '/storage-reset', { noReady: true });
  await page.eval(`localStorage.clear(); sessionStorage.clear(); ${Object.entries(storage || {}).map(([k, v]) => `localStorage.setItem(${J(k)}, ${J(v)});`).join(' ')} true`);
  await setClock(page, clock === undefined ? NOON : clock);
  page.errors.length = 0; page.console.length = 0; seen.length = 0;
  await load(page);
}

const pageName = page => page.eval(`${q('#screen-body')}.dataset.page`);
async function waitPage(page, name) {
  try { await waitFor(async () => (await pageName(page)) === name, 5000, name); }
  catch (e) { throw new Error(`expected page "${name}", watch shows "${await pageName(page)}"`); }
}
const bodyText = page => page.eval(`${q('#screen-body')}.innerText`);
const docText = page => page.eval('document.body.innerText');
const isDisabled = (page, selector) => page.eval(`(() => { const e = ${q(selector)}; return !!e && (!!e.disabled || e.getAttribute('aria-disabled') === 'true'); })()`);
const dialogOpen = page => page.eval(`${q('#confirmation')}.open`);

async function mouse(page, x, y) {
  await page.c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await page.c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await page.c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}
/* Real mouse click at the element centre; fails when the control is clipped by the round screen or covered. */
async function click(page, selector) {
  const hit = await page.eval(`(() => {
    const e = ${q(selector)};
    if (!e) return { missing: true };
    e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    return { x, y, area: r.width * r.height, ok: !!top && (top === e || e.contains(top)), covered: top ? (top.id || top.tagName) : null };
  })()`);
  assert.ok(!hit.missing, 'missing control ' + selector);
  assert.ok(hit.area > 0, 'zero-size control ' + selector);
  assert.ok(hit.ok, `${selector} is clipped or covered by ${hit.covered}`);
  await mouse(page, hit.x, hit.y);
}
async function go(page, selector, name) { await click(page, selector); await waitPage(page, name); }
async function home(page) { await click(page, '#sim-home'); await waitPage(page, 'home'); }

const KEYS = { ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, Escape: 27, Enter: 13 };
async function key(page, name) {
  const base = { key: name, code: name, windowsVirtualKeyCode: KEYS[name], nativeVirtualKeyCode: KEYS[name] };
  if (name === 'Enter') await page.c.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, text: '\r' });
  else await page.c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  await page.c.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}
async function type(page, selector, text) {
  await click(page, selector);
  await page.eval(`${q(selector)}.select && ${q(selector)}.select()`);
  await page.c.send('Input.insertText', { text });
}

async function confirmDialog(page) {
  await waitFor(() => dialogOpen(page), 3000, 'confirmation dialog opens');
  await click(page, '#confirm-action');
  await waitFor(async () => !(await dialogOpen(page)), 3000, 'confirmation dialog closes');
}
async function cancelDialog(page) {
  await waitFor(() => dialogOpen(page), 3000, 'confirmation dialog opens');
  await click(page, '#cancel-action');
  await waitFor(async () => !(await dialogOpen(page)), 3000, 'confirmation dialog closes');
}

/* ---------- workouts ---------- */
async function startPlan(page, id) {
  await home(page);
  await go(page, '#go-workouts', 'plans');
  await go(page, `[data-plan="${id}"]`, 'session');
}
const setKeys = page => page.eval(`[...document.querySelectorAll('[data-set-key]')].map(b => b.dataset.setKey)`);
const pressedKeys = page => page.eval(`[...document.querySelectorAll('[data-set-key]')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.setKey)`);
async function markSets(page, count) {
  const keys = (await setKeys(page)).slice(0, count);
  for (const k of keys) {
    await click(page, attr('data-set-key', k));
    await waitFor(async () => (await pressedKeys(page)).includes(k), 3000, 'set marked done');
    assert.equal(await pageName(page), 'session', 'marking a set must stay on the session page');
  }
  return keys;
}
async function resume(page, id) { if ((await pageName(page)) !== 'session') await startPlan(page, id); }
async function finishWorkout(page) {
  await click(page, '#finish-workout');
  await confirmDialog(page);
  await waitFor(async () => (await pageName(page)) !== 'session', 3000, 'left session after finishing');
}
async function discardWorkout(page) {
  await click(page, '#discard-workout');
  await confirmDialog(page);
  await waitFor(async () => (await pageName(page)) !== 'session', 3000, 'left session after discarding');
}

/* ---------- calendar ---------- */
async function shownMonth(page) {
  return page.eval(`(() => { const c = {}; document.querySelectorAll('[data-day]').forEach(b => { const m = b.dataset.day.slice(0, 7); c[m] = (c[m] || 0) + 1; });
    return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || null; })()`);
}
async function openCalendar(page) { await home(page); await go(page, '#go-calendar', 'calendar'); }
async function openDay(page, date) {
  const target = date.slice(0, 7);
  for (let i = 0; i < 60; i++) {
    const shown = await shownMonth(page);
    assert.ok(shown, 'calendar shows no day buttons');
    if (shown === target) return go(page, `[data-day="${date}"]`, 'day');
    await click(page, shown < target ? '#month-next' : '#month-prev');
    await waitFor(async () => (await shownMonth(page)) !== shown, 3000, 'month changed');
  }
  throw new Error('could not reach ' + date);
}
const dayReport = page => page.eval(`({ statuses: [...document.querySelectorAll('#screen-body [data-event-status]')].map(e => e.dataset.eventStatus), text: ${q('#screen-body')}.innerText })`);
/* Opens each day from the calendar page and comes back with the Back side button. */
async function scanDays(page, dates) {
  await openCalendar(page);
  const out = {};
  for (const date of dates) {
    await openDay(page, date);
    out[date] = await dayReport(page);
    await click(page, '#sim-back');
    await waitPage(page, 'calendar');
  }
  return out;
}
async function completedToday(page) {
  const report = (await scanDays(page, [TODAY]))[TODAY];
  return report;
}

/* ---------- connection / timers ---------- */
const toggleLabel = page => page.eval(`${q('#connection-toggle')}.textContent.trim()`);
async function setConnected(page, wanted) {
  const label = await toggleLabel(page);
  if ((label === 'Disconnect demo phone') === wanted) return;
  await click(page, '#connection-toggle');
  await waitFor(async () => (await toggleLabel(page)) === (wanted ? 'Disconnect demo phone' : 'Connect demo phone'), 3000, 'connection toggle label');
}
async function secs(page) {
  const m = /(\d+):(\d{2})/.exec(await page.eval(`${q('#timer-value')}.textContent`));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
async function expectSecs(page, expected, what) {
  try { await waitFor(async () => (await secs(page)) === expected, 6000, what); }
  catch (e) { throw new Error(`${what}: expected ${expected}s, timer shows ${await secs(page)}s`); }
}
async function timerPage(page, which) {
  const now = await pageName(page);
  if (now === 'timer') { await click(page, '#sim-back'); await waitPage(page, 'rest'); }
  else if (now !== 'rest') { await home(page); await go(page, '#go-rest', 'rest'); }
  await go(page, '#timer-' + which, 'timer');
}

/* ---------- raw HTTP (Host header control) ---------- */
function rawHttp(pathname, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: pathname, method, headers: { Host: 'localhost:' + PORT, ...headers } }, res => {
      res.resume(); res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject); req.end();
  });
}

/* ---------- scenarios ---------- */
const scenarios = [];
const scenario = (name, fn) => scenarios.push([name, fn]);

scenario('static allowlist, host and origin checks', async () => {
  for (const p of ['/index.html', '/AGENTS.md', '/tools/watch-preview.py', '/design-concepts/watch-simulator/simulator.js',
    '/fonts/space-grotesk-latin.woff2', '/../AGENTS.md', '/%2e%2e/AGENTS.md', '/demo-default-workouts.json/../../../AGENTS.md']) {
    assert.equal(await rawHttp(p), 404, p + ' must not be served');
  }
  assert.equal(await rawHttp('/', { headers: { Host: 'evil.example' } }), 403, 'foreign Host header');
  assert.equal(await rawHttp('/screen'), 403, '/screen needs the viewer token');
  assert.equal(await rawHttp('/action', { method: 'POST', headers: { Origin: 'http://evil.example', 'Content-Type': 'application/json', 'Content-Length': '2' } }), 403, 'foreign Origin');
});

scenario('boot: labels, real date, persistent disclosure, native link, no network after load', async ({ page }) => {
  await fresh(page, null);   // real clock
  assert.equal(await page.eval('document.title'), 'GymLift · Watch simulator');
  assert.equal(await toggleLabel(page), 'Disconnect demo phone', 'simulated phone starts connected');
  assert.match(await page.eval(`${q('#phone-status')}.textContent`), /demo account/i);
  assert.equal(await pageName(page), 'home');
  // The simulation disclosure lives outside the watch screen and is visible.
  assert.deepEqual(await page.eval(`(() => {
    const norm = s => s.replace(/\\s+/g, ' ').trim();
    const el = [...document.querySelectorAll('body *')].filter(e => norm(e.textContent).includes(${J(LABEL)})).pop();
    if (!el) return { found: false };
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return { found: true, outside: !el.closest('#screen-body'), visible: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' };
  })()`), { found: true, outside: true, visible: true });
  const link = await page.eval(`(() => { const a = document.querySelector('a[href="/native"]'); return a && { text: a.textContent.trim(), h: a.getBoundingClientRect().height }; })()`);
  assert.ok(link && /Live Android emulator \(slower\)/.test(link.text) && link.h > 0, 'visible /native link labelled Live Android emulator (slower)');
  // Real local calendar date, not a fixture date.
  const real = await page.eval(`(() => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })()`);
  await go(page, '#go-calendar', 'calendar');
  assert.equal(await page.eval(`!!document.querySelector('[data-day="${real}"]')`), true, 'calendar contains the real local today');
  assert.equal(await page.eval(`${q('#screen-body')}.querySelectorAll('[data-day]').length >= 28`), true);
});

scenario('zero polling; every action is instant and local', async ({ page }) => {
  await fresh(page);
  await sleep(800);   // let the font request finish
  const paths = [...new Set(seen.filter(u => /^https?:/.test(u)).map(u => new URL(u)))];
  for (const u of paths) assert.equal(u.origin, BASE, 'cross-origin request ' + u);
  const allowed = ['/', '/simulator.css', '/simulator.js', '/demo-default-workouts.json', '/space-grotesk.woff2', '/favicon.ico'];
  for (const u of paths) assert.ok(allowed.includes(u.pathname), 'unexpected request ' + u.pathname);
  const baseline = seen.length;
  // Click + DOM change inside one evaluation: no network round trip can fit in it.
  const steps = [
    ['#go-calendar', `${q('#screen-body')}.dataset.page === 'calendar'`],
    ['#sim-home', `${q('#screen-body')}.dataset.page === 'home'`],
    ['#go-messages', `${q('#screen-body')}.dataset.page === 'messages'`],
    ['#sim-back', `${q('#screen-body')}.dataset.page === 'home'`],
    ['#go-link', `${q('#screen-body')}.dataset.page === 'link'`],
    ['#sim-back', `${q('#screen-body')}.dataset.page === 'home'`],
    ['#go-rest', `${q('#screen-body')}.dataset.page === 'rest'`],
    ['#sim-back', `${q('#screen-body')}.dataset.page === 'home'`],
    ['#go-workouts', `${q('#screen-body')}.dataset.page === 'plans'`],
    ['[data-plan="push"]', `${q('#screen-body')}.dataset.page === 'session'`],
    ['[data-set-key]', `${q('[data-set-key]')}.getAttribute('aria-pressed') === 'true'`],
    ['#connection-toggle', `${q('#connection-toggle')}.textContent.trim() === 'Connect demo phone'`],
    ['#connection-toggle', `${q('#connection-toggle')}.textContent.trim() === 'Disconnect demo phone'`],
  ];
  for (const [selector, done] of steps) {
    const r = await page.eval(`(async () => {
      const e = ${q(selector)}, t0 = performance.now();
      e.click();
      while (!(${done}) && performance.now() - t0 < 400) await new Promise(r => setTimeout(r, 2));
      return { done: !!(${done}), ms: performance.now() - t0 };
    })()`);
    assert.ok(r.done, `${selector}: DOM did not change`);
    assert.ok(r.ms < 200, `${selector}: UI took ${Math.round(r.ms)} ms`);
  }
  await sleep(2500);
  assert.equal(seen.length, baseline, 'requests after load: ' + seen.slice(baseline).join(', '));
  assert.ok(!seen.some(u => /\/(screen|action)(\?|$)/.test(u)), 'simulator must never poll /screen or /action');
});

scenario('responsive layout: controls visible, hit-testable, screen scrolls by wheel and keys', async ({ page }) => {
  await fresh(page);
  for (const [width, height] of [[1365, 768], [390, 844], [320, 700]]) {
    const tag = ` at ${width}x${height}`;
    await page.c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
    await home(page);
    const report = await page.eval(`(() => {
      const bad = [], tools = [...document.querySelectorAll('.tools button, .tools a[href]')];
      for (const b of tools) {
        const r = b.getBoundingClientRect();
        if (!(r.width >= 44 && r.height >= 44 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth)) bad.push((b.id || b.textContent.trim()) + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
      }
      const inView = id => { const r = document.getElementById(id).getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth; };
      const s = document.getElementById('screen-body').getBoundingClientRect();
      return { bad, count: tools.length, toggleInTools: !!document.querySelector('.tools #connection-toggle'),
        crown: inView('sim-home'), side: inView('sim-back'), screen: s.top >= 0 && s.left >= 0 && s.bottom <= innerHeight && s.right <= innerWidth && s.width > 120,
        noSideScroll: document.documentElement.scrollWidth <= innerWidth };
    })()`);
    assert.deepEqual(report.bad, [], 'tool controls out of view or under 44px' + tag);
    assert.ok(report.count >= 1 && report.toggleInTools, 'connection toggle inside .tools' + tag);
    assert.ok(report.crown && report.side && report.screen && report.noSideScroll, 'frame controls visible' + tag + ' ' + J(report));
    // Home buttons are not clipped by the circle: left, centre and right of every button hit the button itself.
    for (const id of ['go-workouts', 'go-calendar', 'go-messages', 'go-link', 'go-rest']) {
      const hit = await page.eval(`(() => {
        const e = document.getElementById(${J(id)});
        e.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = e.getBoundingClientRect();
        return [0.15, 0.5, 0.85].map(f => { const t = document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2); return !!t && e.contains(t); });
      })()`);
      assert.deepEqual(hit, [true, true, true], `#${id} clipped by the watch edge${tag}`);
    }
    await startPlan(page, 'push');
    const sc = await page.eval(`(() => { const b = ${q('#screen-body')}; b.scrollTop = 0; return { over: b.scrollHeight > b.clientHeight + 40, x: b.getBoundingClientRect().left + b.clientWidth / 2, y: b.getBoundingClientRect().top + b.clientHeight / 2 }; })()`);
    assert.ok(sc.over, 'push session must overflow and scroll' + tag);
    await page.c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: sc.x, y: sc.y, deltaX: 0, deltaY: 160 });
    await waitFor(() => page.eval(`${q('#screen-body')}.scrollTop > 20`), 3000, 'wheel scrolls the watch screen' + tag);
    const afterWheel = await page.eval(`${q('#screen-body')}.scrollTop`);
    await page.c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: sc.x, y: sc.y, deltaX: 0, deltaY: -160 });
    await waitFor(() => page.eval(`${q('#screen-body')}.scrollTop < ${afterWheel}`), 3000, 'wheel scrolls back' + tag);
    await page.eval(`${q('#screen-body')}.scrollTop = 0`);
    await page.eval('document.activeElement && document.activeElement.blur()');
    for (let i = 0; i < 3; i++) await key(page, 'ArrowDown');
    await waitFor(() => page.eval(`${q('#screen-body')}.scrollTop > 20`), 3000, 'ArrowDown scrolls' + tag);
    const afterKeys = await page.eval(`${q('#screen-body')}.scrollTop`);
    for (let i = 0; i < 3; i++) await key(page, 'ArrowUp');
    await waitFor(() => page.eval(`${q('#screen-body')}.scrollTop < ${afterKeys}`), 3000, 'ArrowUp scrolls back' + tag);
  }
});

scenario('keyboard: Enter activates, Escape closes dialog before Back, arrows leave text fields alone', async ({ page }) => {
  await fresh(page);
  await page.eval(`${q('#go-messages')}.focus()`);
  await key(page, 'Enter');
  await waitPage(page, 'messages');
  const id = await page.eval(`${q('[data-chat-id]')}.dataset.chatId`);
  await go(page, attr('data-chat-id', id), 'chat');
  const before = await page.eval(`document.querySelectorAll('[data-direction="outgoing"]').length`);
  await type(page, '#reply-text', 'keyboard check');
  // Arrow keys while editing must keep default text-field behaviour.
  await page.eval(`window.__prevented = []; window.addEventListener('keydown', e => window.__prevented.push(e.key + ':' + e.defaultPrevented));`);
  await key(page, 'ArrowLeft'); await key(page, 'ArrowDown'); await key(page, 'ArrowUp');
  assert.deepEqual(await page.eval('window.__prevented'), ['ArrowLeft:false', 'ArrowDown:false', 'ArrowUp:false']);
  assert.equal(await page.eval(`${q('#reply-text')}.value`), 'keyboard check');
  await click(page, '#send-reply');
  await waitFor(() => dialogOpen(page), 3000, 'reply confirmation');
  await key(page, 'Escape');
  await waitFor(async () => !(await dialogOpen(page)), 3000, 'Escape closes the dialog');
  await sleep(200);
  assert.equal(await pageName(page), 'chat', 'Escape that closes a dialog must not also go Back');
  assert.equal(await page.eval(`document.querySelectorAll('[data-direction="outgoing"]').length`), before, 'cancelled reply was not added');
  await page.eval('document.activeElement && document.activeElement.blur()');
  await key(page, 'Escape');
  await waitPage(page, 'messages');
  await key(page, 'Escape');
  await waitPage(page, 'home');
  // Crown goes Home from deep pages.
  await go(page, '#go-link', 'link');
  await home(page);
});

scenario('calendar: real month grid, year/leap navigation, seeded completed and planned days', async ({ page }) => {
  await fresh(page);
  await openCalendar(page);
  const title = () => page.eval(`${q('#calendar-title')}.textContent`);
  assert.match(await title(), /2026/);
  assert.equal(await shownMonth(page), '2026-12');
  for (let d = 1; d <= 31; d++) assert.ok(await page.eval(`!!${q(`[data-day="2026-12-${pad(d)}"]`)}`), 'December day ' + d);
  assert.ok(await page.eval(`!!${q(`[data-day="${TODAY}"]`)}`));
  await click(page, '#month-next');
  await waitFor(async () => /2027/.test(await title()), 3000, 'December → January crosses the year');
  assert.equal(await shownMonth(page), '2027-01');
  await click(page, '#month-next');
  await waitFor(async () => (await shownMonth(page)) === '2027-02', 3000, 'February 2027');
  assert.ok(await page.eval(`!!${q('[data-day="2027-02-28"]')} && !${q('[data-day="2027-02-29"]')}`), '2027 is not a leap year');
  for (let i = 0; i < 12; i++) await click(page, '#month-next');
  await waitFor(async () => (await shownMonth(page)) === '2028-02', 5000, 'February 2028');
  assert.ok(await page.eval(`!!${q('[data-day="2028-02-29"]')}`), '2028 is a leap year');
  await click(page, '#calendar-today');
  await waitFor(async () => (await shownMonth(page)) === '2026-12' && /2026/.test(await title()), 3000, 'Today returns to the current month');
  for (let i = 0; i < 12; i++) await click(page, '#month-prev');
  await waitFor(async () => (await shownMonth(page)) === '2025-12' && /2025/.test(await title()), 5000, 'twelve months back');
  await click(page, '#calendar-today');
  await waitFor(async () => (await shownMonth(page)) === '2026-12', 3000, 'Today again');
  // Seeded phone calendar is not empty: completed history before today, planned Push/Pull/Legs after.
  const past = Array.from({ length: 14 }, (_, i) => addDays(TODAY, -(i + 1)));
  const future = Array.from({ length: 21 }, (_, i) => addDays(TODAY, i + 1));
  const reports = await scanDays(page, [...past, ...future]);
  assert.ok(past.some(d => reports[d].statuses.includes('completed')), 'seeded completed workouts in the recent past');
  assert.ok(!future.some(d => reports[d].statuses.includes('completed')), 'nothing is completed in the future');
  const planned = future.filter(d => reports[d].statuses.includes('planned'));
  for (const name of ['push', 'pull', 'legs']) {
    assert.ok(planned.some(d => reports[d].text.toLowerCase().includes(name)), 'planned ' + name + ' day ahead');
  }
  const sample = past.find(d => reports[d].statuses.includes('completed'));
  assert.ok(new RegExp('\\b' + Number(sample.slice(8)) + '\\b').test(reports[sample].text), 'day screen shows its date');
  assert.ok(/push|pull|legs/i.test(reports[sample].text), 'day screen names the workout');
});

scenario('workout plans use the exact Push/Pull/Legs fixture sets', async ({ page }) => {
  const fixture = await (await fetch(BASE + '/demo-default-workouts.json')).json();
  assert.deepEqual(fixture.plans.map(p => p.planId), ['push', 'pull', 'legs']);
  await fresh(page);
  for (const plan of fixture.plans) {
    await startPlan(page, plan.planId);
    const expected = plan.slots.flatMap(slot => slot.sets.map(s => ({ slot: slot.name, weight: s.weight, reps: s.reps, key: s.setKey })));
    const rows = await page.eval(`[...document.querySelectorAll('[data-set-key]')].map(b => {
      let n = b;
      while (n.parentElement && n.parentElement.querySelectorAll('[data-set-key]').length === 1) n = n.parentElement;
      return { key: b.dataset.setKey, text: (n.innerText + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.title || '')).toLowerCase() };
    })`);
    assert.deepEqual(rows.map(r => r.key), expected.map(e => e.key), plan.name + ' set keys and order');
    const body = (await bodyText(page)).toLowerCase();
    for (const slot of plan.slots) assert.ok(body.includes(slot.name.toLowerCase()), `${plan.name}: exercise "${slot.name}" listed`);
    expected.forEach((e, i) => {
      const num = n => new RegExp('(^|[^\\d.])' + String(n).replace('.', '\\.') + '([^\\d]|$)');
      const weightShown = e.weight === 0
        ? /bodyweight/.test(rows[i].text) || num(0).test(rows[i].text)
        : num(e.weight).test(rows[i].text);
      assert.ok(weightShown && num(e.reps).test(rows[i].text), `${plan.name}/${e.slot} set ${i + 1} shows ${e.weight} x ${e.reps}: "${rows[i].text}"`);
    });
    assert.deepEqual(await pressedKeys(page), [], 'a fresh session has no done sets');
    await discardWorkout(page);
  }
});

scenario('workout: finish needs a done set, survives reload, lands in calendar once, discard leaves no history', async ({ page }) => {
  await fresh(page);
  await startPlan(page, 'push');
  const keys = await setKeys(page);
  // Finish with nothing done is refused.
  await click(page, '#finish-workout');
  await sleep(300);
  assert.equal(await dialogOpen(page), false, 'finish with zero done sets must not open the confirmation');
  assert.equal(await pageName(page), 'session');
  const done = await markSets(page, 2);
  assert.deepEqual(await pressedKeys(page), done);
  // A second plan must not silently replace the active workout.
  await home(page);
  await go(page, '#go-workouts', 'plans');
  await click(page, '[data-plan="pull"]');
  await sleep(300);
  if (await dialogOpen(page)) await cancelDialog(page);
  await resume(page, 'push');
  assert.deepEqual(await setKeys(page), keys, 'active Push workout silently replaced');
  assert.deepEqual(await pressedKeys(page), done, 'attempting a different plan preserves completed sets');
  // Reload restores progress.
  await reload(page);
  await resume(page, 'push');
  assert.deepEqual(await setKeys(page), keys);
  assert.deepEqual(await pressedKeys(page), done, 'done sets survive a reload');
  assert.deepEqual(await page.eval('Object.keys(localStorage).filter(k => k !== ' + J(KEY) + ')'), [], 'only the simulator key is written');
  // Cancel keeps the session, confirm finishes.
  await click(page, '#finish-workout');
  await cancelDialog(page);
  assert.equal(await pageName(page), 'session');
  assert.deepEqual(await pressedKeys(page), done);
  await finishWorkout(page);
  let today = await completedToday(page);
  assert.equal(today.statuses.filter(s => s === 'completed').length, 1, 'finished workout appears once on today');
  assert.match(today.text.toLowerCase(), /push/);
  // The finished workout is gone from the session; a new Push starts clean, and discarding it leaves history untouched.
  await startPlan(page, 'push');
  assert.deepEqual(await pressedKeys(page), [], 'finished workout does not resume');
  await markSets(page, 1);
  await click(page, '#discard-workout');
  await cancelDialog(page);
  assert.equal(await pageName(page), 'session');
  assert.equal((await pressedKeys(page)).length, 1, 'cancelled discard keeps progress');
  await discardWorkout(page);
  today = await completedToday(page);
  assert.equal(today.statuses.filter(s => s === 'completed').length, 1, 'discard must not create completed history');
  // Reconnecting or reloading never duplicates it.
  await setConnected(page, false);
  await setConnected(page, true);
  await reload(page);
  today = await completedToday(page);
  assert.equal(today.statuses.filter(s => s === 'completed').length, 1, 'still once after reconnect and reload');
});

scenario('offline: calendar hidden, queued workouts sync exactly once on reconnect', async ({ page }) => {
  await fresh(page);
  const connectedStatus = await page.eval(`${q('#phone-status')}.textContent`);
  await setConnected(page, false);
  assert.notEqual(await page.eval(`${q('#phone-status')}.textContent`), connectedStatus, 'home reflects the disconnected phone');
  await go(page, '#go-link', 'link');
  const linkOffline = await bodyText(page);
  await home(page);
  await go(page, '#go-calendar', 'calendar');
  assert.equal(await page.eval(`document.querySelectorAll('[data-day]').length`), 0, 'phone calendar hidden while disconnected');
  assert.match(await bodyText(page), /connect/i, 'explains why the calendar is hidden');
  await home(page);
  // The workout queue keeps working offline.
  await startPlan(page, 'legs');
  await markSets(page, 2);
  await finishWorkout(page);
  await startPlan(page, 'push');
  await markSets(page, 1);
  await finishWorkout(page);
  await go(page, '#go-link', 'link');
  await setConnected(page, true);
  assert.notEqual(await bodyText(page), linkOffline, 'link details change when reconnected');
  const names = async () => {
    const today = await completedToday(page);
    const lower = today.text.toLowerCase();
    return { completed: today.statuses.filter(s => s === 'completed').length, legs: lower.includes('legs'), push: lower.includes('push') };
  };
  assert.deepEqual(await names(), { completed: 2, legs: true, push: true }, 'both queued workouts synced once each');
  for (let i = 0; i < 2; i++) { await setConnected(page, false); await setConnected(page, true); }
  assert.equal((await names()).completed, 2, 'no duplicates after more reconnects');
  await reload(page);
  assert.equal((await names()).completed, 2, 'no duplicates after reload');
});

scenario('messages: threads, unread, safe custom text, quick reply, cancel, disconnect race', async ({ page }) => {
  await fresh(page);
  await go(page, '#go-messages', 'messages');
  const ids = await page.eval(`[...document.querySelectorAll('[data-chat-id]')].map(b => b.dataset.chatId)`);
  assert.ok(ids.length >= 2, 'multiple sample conversations are available');
  assert.equal(new Set(ids).size, ids.length, 'each conversation has a distinct identity');
  const threadTexts = () => page.eval(`[...document.querySelectorAll('[data-chat-id]')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())`);
  const unreadBefore = await threadTexts();
  for (const id of ids) {
    await go(page, attr('data-chat-id', id), 'chat');
    assert.ok(await page.eval(`document.querySelectorAll('[data-direction="incoming"]').length >= 1`), 'seeded incoming message in ' + id);
    const text = await bodyText(page);
    assert.match(text, /demo reply/i);
    assert.match(text, /not sent to anyone/i);
    await click(page, '#sim-back');
    await waitPage(page, 'messages');
  }
  const unreadAfter = await threadTexts();
  assert.notDeepEqual(unreadAfter, unreadBefore, 'opening threads clears their unread counts');

  await go(page, attr('data-chat-id', ids[0]), 'chat');
  const outgoing = () => page.eval(`[...document.querySelectorAll('[data-direction="outgoing"]')].map(e => e.textContent)`);
  const baseline = (await outgoing()).length;
  // Quick reply: cancel adds nothing, confirm adds exactly one outgoing bubble.
  const quick = await page.eval(`(() => { const b = ${q('[data-quick-reply]')}; return { label: b.textContent.trim(), value: b.dataset.quickReply }; })()`);
  await click(page, '[data-quick-reply]');
  await cancelDialog(page);
  assert.equal((await outgoing()).length, baseline, 'cancelled quick reply is not added');
  await click(page, '[data-quick-reply]');
  await confirmDialog(page);
  await waitFor(async () => (await outgoing()).length === baseline + 1, 3000, 'confirmed quick reply appears');
  const last = (await outgoing()).pop();
  assert.ok(last.includes(quick.label) || (quick.value && last.includes(quick.value)), 'outgoing bubble carries the quick reply: ' + last);
  // Hostile text is rendered as text.
  const evil = `<img src=x onerror="window.__xss=1"><script>window.__xss=2</script></div><b id="pwn">x</b>`;
  const scriptsBefore = await page.eval(`document.scripts.length`);
  await type(page, '#reply-text', 'a'.repeat(300));
  assert.equal(await page.eval(`${q('#reply-text')}.value.length`), 280, 'custom reply limited to 280 characters');
  await type(page, '#reply-text', evil);
  await click(page, '#send-reply');
  await confirmDialog(page);
  await waitFor(async () => (await outgoing()).length === baseline + 2, 3000, 'custom reply appears');
  assert.ok((await outgoing()).pop().includes(evil), 'hostile text shown literally');
  await sleep(300);
  assert.deepEqual(await page.eval(`({ xss: typeof window.__xss, img: !!document.querySelector('img[src="x"]'), pwn: !!document.getElementById('pwn'), scripts: document.scripts.length })`),
    { xss: 'undefined', img: false, pwn: false, scripts: scriptsBefore });
  // Disconnect while the reply confirmation is open: it closes, nothing is sent, private text disappears.
  const privateText = await page.eval(`${q('[data-direction="incoming"] .text')}.textContent.trim()`);
  await type(page, '#reply-text', 'should never be sent');
  await click(page, '#send-reply');
  await waitFor(() => dialogOpen(page), 3000, 'confirmation open before the race');
  await page.eval(`(() => { const confirm = ${q('#confirm-action')}; ${q('#connection-toggle')}.click(); confirm.click(); })()`);
  await waitFor(async () => (await toggleLabel(page)) === 'Connect demo phone', 3000, 'disconnected');
  assert.equal(await dialogOpen(page), false, 'disconnect closes the reply confirmation');
  assert.equal(await page.eval(`document.querySelectorAll('[data-direction]').length`), 0, 'private conversation hidden');
  assert.ok(!(await docText(page)).includes(privateText), 'private message text not visible while disconnected');
  await home(page);
  await go(page, '#go-messages', 'messages');
  assert.equal(await page.eval(`document.querySelectorAll('[data-chat-id]').length`), 0, 'threads unavailable while disconnected');
  assert.match(await bodyText(page), /connect/i);
  await setConnected(page, true);
  assert.deepEqual(await page.eval(`[...document.querySelectorAll('[data-chat-id]')].map(b => b.dataset.chatId).sort()`), [...ids].sort(), 'reconnect restores the same conversations');
  await go(page, attr('data-chat-id', ids[0]), 'chat');
  assert.ok(!(await outgoing()).some(t => t.includes('should never be sent')), 'raced reply was not sent');
  assert.ok((await docText(page)).includes(privateText));
});

scenario('timers: phone and watch are independent, pause/add/stop and reload keep absolute deadlines', async ({ page }) => {
  await fresh(page);
  await timerPage(page, 'phone');
  await click(page, '#timer-start-60');
  await expectSecs(page, 60, 'phone start');
  await timerPage(page, 'watch');
  await click(page, '#timer-start-90');
  await expectSecs(page, 90, 'watch start');
  await timerPage(page, 'phone');
  await expectSecs(page, 60, 'phone timer unaffected by watch timer');
  // Clock ticks update text only; the rest of the screen keeps its DOM nodes.
  await page.eval(`document.querySelectorAll('#screen-body *').forEach(e => { e.__kept = true; })`);
  await advance(page, 15000);                                     // t = 15
  await expectSecs(page, 45, 'phone after 15s');
  assert.equal(await page.eval(`[...document.querySelectorAll('#screen-body *')].every(e => e.isConnected && e.__kept === true) && document.querySelectorAll('#screen-body *').length > 0`), true, 'tick must not re-render the screen');
  await click(page, '#timer-add');
  await expectSecs(page, 60, 'add 15s while running');
  await click(page, '#timer-pause');
  await advance(page, 30000);                                     // t = 45
  await sleep(1300);
  await expectSecs(page, 60, 'paused timer does not count down');
  await click(page, '#timer-add');
  await expectSecs(page, 75, 'add 15s while paused');
  await timerPage(page, 'watch');
  await expectSecs(page, 45, 'watch kept counting while phone was paused');
  await timerPage(page, 'phone');
  await click(page, '#timer-pause');                              // resume
  await advance(page, 10000);                                     // t = 55
  await expectSecs(page, 65, 'resumed phone timer');
  await advance(page, 10000);                                     // t = 65
  await expectSecs(page, 55, 'phone t=65');
  await reload(page);
  await timerPage(page, 'phone');
  await expectSecs(page, 55, 'reload does not restart the phone timer');
  await timerPage(page, 'watch');
  await expectSecs(page, 25, 'reload does not restart the watch timer');
  await timerPage(page, 'phone');
  await click(page, '#timer-pause');
  await advance(page, 20000);                                     // t = 85
  await reload(page);
  await timerPage(page, 'phone');
  await sleep(1300);
  await expectSecs(page, 55, 'paused deadline survives reload');
  await timerPage(page, 'watch');
  await expectSecs(page, 5, 'watch after 85s');
  // Stop is confirmed; cancel keeps the timer, confirm clears only that timer.
  await timerPage(page, 'phone');
  await click(page, '#timer-stop');
  await cancelDialog(page);
  await expectSecs(page, 55, 'cancelled stop keeps the timer');
  await click(page, '#timer-stop');
  await confirmDialog(page);
  await timerPage(page, 'watch');
  await expectSecs(page, 5, 'stopping the phone timer leaves the watch timer running');
  await timerPage(page, 'phone');
  assert.notEqual(await secs(page), 55, 'stopped phone timer is cleared');
  await click(page, '#timer-start-60');
  await expectSecs(page, 60, 'a stopped phone timer can start fresh');
  assert.deepEqual(await page.eval('Object.keys(localStorage).filter(k => k !== ' + J(KEY) + ')'), []);
});

scenario('timers: a clock tick never steals focus or text from the reply field', async ({ page }) => {
  await fresh(page);
  await timerPage(page, 'watch');
  await click(page, '#timer-start-60');
  await expectSecs(page, 60, 'watch start');
  await home(page);
  await go(page, '#go-messages', 'messages');
  await go(page, '[data-chat-id]', 'chat');
  await type(page, '#reply-text', 'half-typed draft');
  await page.eval(`${q('#send-reply')}.__kept = true; ${q('#reply-text')}.__kept = true;`);
  await advance(page, 3000);
  await sleep(1600);
  assert.deepEqual(await page.eval(`({ focus: document.activeElement && document.activeElement.id, value: ${q('#reply-text')}.value, kept: !!${q('#send-reply')}.__kept && !!${q('#reply-text')}.__kept })`),
    { focus: 'reply-text', value: 'half-typed draft', kept: true });
});

scenario('disconnect: phone timer controls disabled, watch timer independent, reconnect restores', async ({ page }) => {
  await fresh(page);
  await setConnected(page, false);
  await timerPage(page, 'phone');
  for (const id of ['#timer-start-60', '#timer-start-90', '#timer-start-120']) {
    assert.equal(await page.eval(`!!${q(id)}`), true, id + ' exists');
    assert.equal(await isDisabled(page, id), true, id + ' disabled while disconnected');
  }
  for (const id of ['#timer-pause', '#timer-add', '#timer-stop']) {
    if (await page.eval(`!!${q(id)}`)) assert.equal(await isDisabled(page, id), true, id + ' disabled while disconnected');
  }
  await timerPage(page, 'watch');
  assert.equal(await isDisabled(page, '#timer-start-60'), false, 'watch timer works offline');
  await click(page, '#timer-start-60');
  await expectSecs(page, 60, 'watch timer offline');
  await advance(page, 5000);
  await expectSecs(page, 55, 'watch timer counts offline');
  await setConnected(page, true);
  await timerPage(page, 'phone');
  assert.equal(await isDisabled(page, '#timer-start-60'), false, 'phone timer controls return on reconnect');
  await click(page, '#timer-start-60');
  await expectSecs(page, 60, 'phone timer after reconnect');
  await timerPage(page, 'watch');
  await expectSecs(page, 55, 'watch timer unaffected by phone start');
});

scenario('storage: corrupt or foreign data is survived and unrelated keys are untouched', async ({ page }) => {
  for (const bad of ['{broken', '[1,2]', 'null', '{"sessions":"x"}']) {
    await fresh(page, NOON, { 'unrelated-key': 'keep', [KEY]: bad });
    assert.equal(await pageName(page), 'home', 'boots to home with ' + bad);
    await go(page, '#go-calendar', 'calendar');
    assert.ok(await page.eval(`document.querySelectorAll('[data-day]').length >= 28`), 'seeded calendar after ' + bad);
    assert.equal(await page.eval(`localStorage.getItem('unrelated-key')`), 'keep');
    await startPlan(page, 'push');
    await markSets(page, 1);
    await reload(page);
    assert.equal(await page.eval(`localStorage.getItem('unrelated-key')`), 'keep');
  }
});

scenario('reset demo (when offered) confirms and clears only simulator data', async ({ page }) => {
  await fresh(page, NOON, { 'unrelated-key': 'keep' });
  const findReset = async () => page.eval(`(() => {
    document.querySelectorAll('[data-qa-reset]').forEach(e => e.removeAttribute('data-qa-reset'));
    const b = [...document.querySelectorAll('button')].find(b => /reset/i.test(b.textContent + ' ' + (b.getAttribute('aria-label') || '')));
    if (b) b.setAttribute('data-qa-reset', '1');
    return !!b;
  })()`);
  let offered = await findReset();
  if (!offered) { await go(page, '#go-link', 'link'); offered = await findReset(); }
  if (!offered) { console.log('SKIP reset demo: no reset control offered by the simulator'); return; }
  await home(page);
  await startPlan(page, 'push');
  await markSets(page, 2);
  await home(page);
  if (!(await findReset())) { await go(page, '#go-link', 'link'); assert.ok(await findReset()); }
  await click(page, '[data-qa-reset]');
  await cancelDialog(page);
  await startPlan(page, 'push');
  assert.equal((await pressedKeys(page)).length, 2, 'cancelled reset keeps progress');
  await home(page);
  if (!(await findReset())) { await go(page, '#go-link', 'link'); assert.ok(await findReset()); }
  await click(page, '[data-qa-reset]');
  await confirmDialog(page);
  await sleep(500);
  await ready(page);
  assert.equal(await page.eval(`localStorage.getItem('unrelated-key')`), 'keep', 'unrelated storage untouched');
  await home(page);
  await startPlan(page, 'push');
  assert.deepEqual(await pressedKeys(page), [], 'reset discards the simulated workout');
});

/* ---------- runner ---------- */
(async () => {
  const only = process.argv[2] ? new RegExp(process.argv[2]) : null;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-watch-simulator-'));
  const browser = new Browser('simulator', Number(process.env.GQ_DEBUG_PORT || 10142), work);
  let viewer;
  try {
    // Own preview process on its own port; --serial points at an emulator that does not exist, so nothing can be driven.
    viewer = spawn('python3', [path.join(ROOT, 'tools/watch-preview.py'), '--port', String(PORT), '--serial', 'emulator-9998'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    viewer.stdout.on('data', data => { output += data; });
    viewer.stderr.on('data', data => { output += data; });
    await waitFor(() => output.includes('Watch viewer ready:'), 10000, 'viewer startup: ' + output);
    const page = await browser.launch();
    page.c.on('Network.requestWillBeSent', p => { seen.push(p.request.url); });
    for (const [name, fn] of scenarios) {
      if (only && !only.test(name)) continue;
      await fn({ page });
      assert.deepEqual(page.errors, [], 'uncaught page errors in "' + name + '"');
      assert.deepEqual(page.console.filter(line => /^(error|assert):/.test(line)), [], 'console errors in "' + name + '"');
      console.log('PASS ' + name);
    }
  } finally {
    browser.killHard(true);
    if (viewer) { viewer.kill(); await new Promise(resolve => viewer.once('exit', resolve)); }
    fs.rmSync(work, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
