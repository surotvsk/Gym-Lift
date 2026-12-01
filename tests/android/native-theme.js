'use strict';
/* GymQuest Android — status bar AND navigation bar follow the app theme (headless Chrome + fake Capacitor).

     node tests/android/native-theme.js

   Light → #E9E8E4 + dark icons; Dark → #0E0E0F + light icons on BOTH bars.
   System follows prefers-color-scheme both ways; every theme-chip change re-applies;
   web mode makes no native calls. GymBars.setColors({color, dark}) colours the decor behind
   the transparent system bars; Capacitor SystemBars owns the native content insets. */
const { counter, startServerOnce, openApp, closeAll, nativeCalls, clearNativeCalls } = require('./lib-native');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const t = counter();
const check = t.check;

async function lastBar(p) {
  const gb = await nativeCalls(p, 'GymBars', 'setColors');
  const g = gb.length ? gb[gb.length - 1].args[0] : {};
  return { color: g.color, dark: g.dark };
}

(async () => {
  const server = await startServerOnce(require('os').tmpdir());
  try {
    const { p, errors } = await openApp({ name: 'ntheme', debugPort: 9934, native: true });
    await wait(1000);
    check('startup colours both system bars (GymBars)', (await nativeCalls(p, 'GymBars', 'setColors')).length >= 1);

    await clearNativeCalls(p);
    await p.eval(`(setThemePref('light'), true)`);
    let b = await lastBar(p);
    check('light: #E9E8E4, dark false (dark icons on both bars)', /^#e9e8e4$/i.test(b.color) && b.dark === false, b);

    await clearNativeCalls(p);
    await p.eval(`(setThemePref('dark'), true)`);
    b = await lastBar(p);
    check('dark: #0E0E0F, dark true (light icons on both bars)', /^#0e0e0f$/i.test(b.color) && b.dark === true, b);

    for (const scheme of ['dark', 'light']) {
      await p.c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      await clearNativeCalls(p);
      await p.eval(`(setThemePref('system'), true)`);
      await wait(100);
      b = await lastBar(p);
      check('system (' + scheme + '): both bars follow color and icons',
        b.dark === (scheme === 'dark') && b.color === (scheme === 'dark' ? '#0E0E0F' : '#E9E8E4'), b);
    }

    /* telefón sa prepne do tmavého režimu, kým appka beží na "Systém" */
    await clearNativeCalls(p);
    await p.c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await wait(200);
    b = await lastBar(p);
    check('system: phone switches to dark while running → dark bars', b.dark === true && b.color === '#0E0E0F', b);

    await p.eval(`(openSettings(), true)`);
    await clearNativeCalls(p);
    await p.eval(`(document.querySelector('#theme-chips [data-theme-choice="dark"]').click(), true)`);
    b = await lastBar(p);
    check('theme chip click re-applies color and icons', b.dark === true && b.color === '#0E0E0F', b);

    check('no console errors', errors.length === 0, errors.slice(0, 5));
    closeAll();

    const web = await openApp({ name: 'ntheme-web', debugPort: 9935 });
    await wait(800);
    await web.p.eval(`(setThemePref('dark'), true)`);
    check('web: no Capacitor, no errors', await web.p.eval(`typeof window.Capacitor === 'undefined'`) && web.errors.length === 0, web.errors);
  } catch (e) {
    check('no exception in test', false, String(e && e.stack || e));
  } finally {
    closeAll();
    server.close();
    console.log(`\n${t.pass} passed, ${t.fail} failed`);
    process.exit(t.fail ? 1 : 0);
  }
})();
