'use strict';
/* v143 – malé zmeny rozhrania v skutočnom headless Chrome (falošný Capacitor pre natívny režim, falošný Supabase klient, bez siete).

     GQ_TEST_PORT=8180 GQ_SCREENSHOTS=0 node tests/app/v143-ui.js

   Kontroluje:
   - Karta Tréning: odsek .failure-hint je v DOM pred #exercise-list (priamo pred ním, nie za tlačidlami pod zoznamom), jeho vypočítaná
     veľkosť písma je 12 px (svetlá aj tmavá téma, všetkých 6 jazykov) a počas tréningu je viditeľný tesne nad zoznamom cvikov.
   - Karta prihlásenia v natívnej appke: prvý ovládací prvok je tlačidlo .btn-google s svg.google-g a textContent === t('google.signin')
     (vo všetkých 6 jazykoch), .auth-divider je za ním a pred #community-email.
   - Web (bez Capacitoru): žiadne tlačidlo Google, žiadne logo G, žiadny .auth-divider; prvý ovládací prvok karty je pole e-mailu. */
const { counter, startServerOnce, openApp, closeAll } = require('../android/lib-native');
const { waitFor } = require('../sync/lib');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const t = counter();
const check = t.check;
const LANGS = ['en', 'sk', 'es', 'pt-BR', 'fr', 'ar'];

const FAKE_SB = `(() => {
  const sb = { auth: { getSession: async () => ({ data: { session: null } }) }, rpc: async () => ({ data: null, error: null }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }), channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {} };
  communityConfigured = () => true; communityClient = () => sb; communitySb = () => sb;
  state.settings.communityOptIn = true;
  localStorage.setItem('gymquest_tutorial', '{"v":1,"status":"done","at":0}');
  return true; })()`;
const PLAN = `(() => {
  state.plans['v143'] = { id: 'v143', builtin: false, customName: 'v143 plan', location: null,
    exercises: [{ id: 'bench-press', name: 'Bench', sets: 3, reps: 5, weight: 100 }, { id: 'back-squat', name: 'Squat', sets: 3, reps: 5, weight: 80 }] };
  if (!state.planOrder.includes('v143')) state.planOrder.push('v143');
  selectedPlan = 'v143'; saveState(); return true; })()`;

(async () => {
  const server = await startServerOnce(require('os').tmpdir());
  try {
    /* ---------------- native: sign-in card ---------------- */
    const nat = await openApp({ name: 'v143-native', debugPort: 9943, native: true, lang: 'en',
      returns: { 'LocalNotifications.checkPermissions': { display: 'granted' }, 'LocalNotifications.getPending': { notifications: [] }, 'PushNotifications.checkPermissions': { receive: 'granted' } } });
    const np = nat.p;
    await wait(800);
    await np.eval(FAKE_SB);
    await np.eval(`(switchTab('komunita'), true)`);
    await waitFor(() => np.eval(`!!document.getElementById('community-email')`), 10000, 'native sign-in card');
    const probe = `(() => {
      const email = document.getElementById('community-email');
      const card = email.closest('.card');
      const first = card.querySelector('button, input, select, textarea, a[href]');
      const age = card.querySelector('#community-age16');
      const g = card.querySelector('.btn-google'), div = card.querySelector('.auth-divider');
      const pos = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      return { native: isNativeApp(), firstIsGoogle: first === g, ageFirst: first === age, firstButtonIsGoogle: card.querySelector('button') === g, ageBeforeGoogle: !!(age && g && pos(age, g)), g: !!g, svg: !!(g && g.querySelector('svg.google-g')), text: g && g.textContent, want: t('google.signin'),
        action: g && g.dataset.communityAction, count: card.querySelectorAll('.btn-google').length, divider: !!div,
        googleBeforeDivider: !!(g && div && pos(g, div)), dividerBeforeEmail: !!(div && pos(div, email)), googleBeforeEmail: !!(g && pos(g, email)),
        svgHidden: !!(g && g.querySelector('svg.google-g').getAttribute('aria-hidden') === 'true'), titleFirst: card.firstElementChild.classList.contains('card-title') };
    })()`;
    for (const lang of LANGS) {
      await np.eval(`(setLang(${J(lang)}), renderCommunity().then(() => true))`);
      await waitFor(() => np.eval(`!!document.getElementById('community-email')`), 10000, lang + ' card');
      const r = await np.eval(probe);
      check('native ' + lang + ': the first control is the 16+ checkbox, directly followed by the Google button (.btn-google) with svg.google-g', r.native && r.ageFirst && r.ageBeforeGoogle && r.firstButtonIsGoogle && r.g && r.svg && r.count === 1 && r.action === 'google-signin', r);
      check('native ' + lang + ': its textContent is exactly t("google.signin") = "' + r.want + '" (logo adds no text, svg aria-hidden)', r.text === r.want && r.want && !/google\.signin/.test(r.text) && r.svgHidden, r);
      check('native ' + lang + ': .auth-divider sits after the button and before #community-email', r.divider && r.googleBeforeDivider && r.dividerBeforeEmail && r.googleBeforeEmail, r);
    }
    check('native: card title still comes first, then the 16+ checkbox above the Google block', (await np.eval(probe)).titleFirst);
    check('native: no console errors / exceptions', nat.errors.length === 0, nat.errors.slice(0, 5));
    closeAll();

    /* ---------------- web: no Google block; Tréning failure hint ---------------- */
    const web = await openApp({ name: 'v143-web', debugPort: 9944, native: false, lang: 'en' });
    const wp = web.p;
    await wait(800);
    await wp.eval(FAKE_SB);
    await wp.eval(`(switchTab('komunita'), true)`);
    await waitFor(() => wp.eval(`!!document.getElementById('community-email')`), 10000, 'web sign-in card');
    for (const lang of LANGS) {
      await wp.eval(`(setLang(${J(lang)}), renderCommunity().then(() => true))`);
      await waitFor(() => wp.eval(`!!document.getElementById('community-email')`), 10000, lang + ' web card');
      const r = await wp.eval(`(() => { const body = document.getElementById('community-body'); const email = document.getElementById('community-email'); const card = email.closest('.card');
        const first = card.querySelector('button, input, select, textarea, a[href]');
        return { native: isNativeApp(), btn: body.querySelectorAll('.btn-google').length, svg: body.querySelectorAll('svg.google-g, .google-g').length, div: body.querySelectorAll('.auth-divider').length,
          act: body.querySelectorAll('[data-community-action="google-signin"]').length, firstIsAge: first === card.querySelector('#community-age16'),
          ageBeforeEmail: !!(first.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING) }; })()`);
      check('web ' + lang + ': no Google button, no G logo, no .auth-divider, no google-signin action; the 16+ checkbox comes before the e-mail field', !r.native && r.btn === 0 && r.svg === 0 && r.div === 0 && r.act === 0 && r.firstIsAge && r.ageBeforeEmail, r);
    }
    await wp.eval(`(setLang('en'), true)`);
    await wp.eval(PLAN);
    const hint = (theme) => `(() => { const h = document.querySelector('.failure-hint'); const list = document.getElementById('exercise-list'); const cs = getComputedStyle(h);
      const lr = list.getBoundingClientRect(), hr = h.getBoundingClientRect(); const pos = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      return { theme: document.documentElement.dataset.theme, count: document.querySelectorAll('.failure-hint').length, before: pos(h, list), directlyBefore: h.nextElementSibling === list,
        notAfterButtons: !pos(document.getElementById('btn-add-cardio'), h) && !pos(document.getElementById('btn-session-add-exercise'), h), size: cs.fontSize,
        visible: h.checkVisibility(), above: hr.bottom <= lr.top + 1, text: h.textContent.trim(), want: t('trening.failureHint'), lang: document.documentElement.lang }; })()`;
    for (const theme of ['light', 'dark']) {
      await wp.eval(`(setThemePref(${J(theme)}), switchTab('trening'), renderTrening(), true)`);
      const r = await wp.eval(hint(theme));
      check(theme + ': exactly one .failure-hint, before #exercise-list in the DOM (directly, not after the Add buttons)', r.count === 1 && r.before && r.directlyBefore && r.notAfterButtons, r);
      check(theme + ': its computed font-size is 12px (one-line caption)', r.size === '12px', r);
    }
    await wp.eval(`(setThemePref('light'), startSelectedWorkout(), true)`);
    await wait(250);
    let r = await wp.eval(hint('light'));
    check('during a workout the hint is visible and sits above the exercise list', r.visible && r.above && r.size === '12px', r);
    for (const lang of LANGS) {
      await wp.eval(`(setLang(${J(lang)}), true)`);
      r = await wp.eval(hint('light'));
      check(lang + ': hint text is translated (no raw key), 12px, still before the list', r.text === r.want && r.text && r.text !== 'trening.failureHint' && r.size === '12px' && r.before && r.directlyBefore, r);
    }
    await wp.eval(`(setLang('en'), true)`);
    check('web: no console errors / exceptions', web.errors.length === 0, web.errors.slice(0, 5));
  } catch (e) {
    check('no exception in test', false, String(e && e.stack || e));
  } finally {
    closeAll();
    server.close();
    console.log(`\n${t.pass} passed, ${t.fail} failed`);
    process.exit(t.fail ? 1 : 0);
  }
})();
