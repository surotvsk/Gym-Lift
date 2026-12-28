'use strict';
/* v164 – Google button is disabled until "I am 16 or older" is ticked (real headless Chrome, fake Capacitor, mocked Supabase client, no network).

     GQ_TEST_PORT=8181 GQ_SCREENSHOTS=0 node tests/app/age-gate.js

   Checks: DOM order (title, 16+ box, Google button, divider, e-mail); button disabled/enabled with the box without a re-render (typed
   e-mail kept); direct communityGoogleSignIn(false) while unticked never opens Google; a finished attempt never re-enables the button
   while unticked; the device flag (localStorage gymquest_age16: pre-tick, backfill from a registry owner, set after sign-in, kept after
   sign-out and account deletion); Settings "Connect Google" is not gated; web has the box above the e-mail field and no Google block;
   the new hint in all six languages. */
const { counter, startServerOnce, openApp, closeAll, nativeCalls, clearNativeCalls } = require('../android/lib-native');
const fs = require('fs');
const work = '/tmp/gq-age-gate';
fs.mkdirSync(work, { recursive: true });
const J = JSON.stringify;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LANGS = ['en', 'sk', 'es', 'pt-BR', 'fr', 'ar'];
const KEY = 'gymquest_age16';
const MOCK = `(() => {
  window.__ga = { session: null, calls: [] };
  GYMQUEST_COMMUNITY = { supabaseUrl: 'http://127.0.0.1:54321', supabaseAnonKey: 'synthetic', googleWebClientId: '123-test.apps.googleusercontent.com' };
  localStorage.setItem('gymquest_tutorial', '{"v":1,"status":"done","at":0}');
  renderCommunity = () => { document.getElementById('community-body').innerHTML = communityAuthHtml(); };
  wsBindSession = async () => { __ga.calls.push('bind'); };
  communityClientRef = {
    rpc: async (fn) => { if (fn === 'community_social_version') return { error: { code: '42501', message: 'permission denied' } };
      if (fn === 'age_ticket_supported') return { data: true, error: null }; __ga.calls.push('rpc:' + fn); return { data: null, error: null }; },
    auth: {
      getSession: async () => ({ data: { session: __ga.session }, error: null }),
      signInWithIdToken: async () => { __ga.calls.push('signin'); __ga.session = { user: { id: 'u1' } }; return { data: __ga.session, error: null }; },
      signOut: async () => { __ga.session = null; return { error: null }; } } };
  __nativeReturns['GymGoogle.signIn'] = { token: 'h.' + btoa(JSON.stringify({ email: 'age.gate@example.test' })).replace(/=+$/, '') + '.s', nonce: 'n' };
  return true; })()`;

(async () => {
  const t = counter(), server = await startServerOnce(work);
  const check = t.check;
  try {
    const { p, errors } = await openApp({ name: 'age-gate', debugPort: 9945, native: true, lang: 'en', work });
    const ev = (s) => p.eval(s);
    const setup = async () => { await ev(MOCK); await ev(`renderCommunity(); true`); };
    const btn = `document.querySelector('[data-community-action="google-signin"]')`;
    const box = `document.getElementById('community-age16')`;
    const msg = () => ev(`(document.getElementById('community-status') || {}).textContent || ''`);
    const flag = () => ev(`localStorage.getItem(${J(KEY)})`);
    const reload = async () => { await p.navigate('http://localhost:' + (Number(process.env.GQ_TEST_PORT) || 8124) + '/'); await setup(); };

    /* ---------- clean profile ---------- */
    await ev(`localStorage.removeItem(${J(KEY)}); true`);
    await reload();
    check('clean profile: no flag, box unticked', (await flag()) === null && await ev(`${box}.checked === false`));
    check('DOM order: title, 16+ box, Google button, divider, e-mail', await ev(`(() => {
      const card = ${box}.closest('.card'), g = ${btn}, d = card.querySelector('.auth-divider'), e = document.getElementById('community-email');
      const pos = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      return card.firstElementChild.classList.contains('card-title') && pos(${box}, g) && pos(g, d) && pos(d, e); })()`));
    check('unticked: Google button disabled, hint is google.tickFirst, aria-describedby points at it', await ev(`(() => { const g = ${btn}, h = document.getElementById(g.getAttribute('aria-describedby'));
      return g.disabled === true && !!h && h.textContent === t('google.tickFirst'); })()`));

    await ev(`(document.getElementById('community-email').value = 'typed@example.test', document.getElementById('community-password').value = 'secret-pw-1', true)`);
    await ev(`${box}.click(); true`);
    check('tick: button enabled without a re-render (typed e-mail and password kept)', await ev(`${btn}.disabled === false && document.getElementById('community-email').value === 'typed@example.test'
      && document.getElementById('community-password').value === 'secret-pw-1' && document.getElementById('google-age-hint').textContent !== t('google.tickFirst')`));
    await ev(`${box}.click(); true`);
    check('untick: disabled again, hint back, typed values kept', await ev(`${btn}.disabled === true && document.getElementById('google-age-hint').textContent === t('google.tickFirst')
      && document.getElementById('community-email').value === 'typed@example.test'`));

    /* ---------- unticked direct call ---------- */
    await ev(`__ga.calls = []; true`); await clearNativeCalls(p);
    await ev(`communityGoogleSignIn(false)`);
    await wait(150);
    check('unticked: communityGoogleSignIn(false) never opens Google, never calls auth or RPC', (await nativeCalls(p, 'GymGoogle', 'signIn')).length === 0 && await ev(`__ga.calls.length === 0`));
    check('unticked: the status shows google.ageFirst', (await msg()) === await ev(`t('google.ageFirst')`), await msg());
    check('unticked: nothing was remembered', (await flag()) === null);

    /* ---------- busy state ---------- */
    await ev(`communityAge16 = null; renderCommunity(); ${box}.click(); __nativeReturns['GymGoogle.signIn'] = { __delay: 250, value: { cancelled: true } }; true`);
    check('ticked before the attempt: button enabled', await ev(`${btn}.disabled === false`));
    await ev(`window.__run = communityGoogleSignIn(false); true`);
    await wait(60);
    check('busy: button disabled while the chooser is open', await ev(`${btn}.disabled === true && googleAuthBusy`));
    await ev(`${box}.click(); true`);   // untick while busy
    await ev(`window.__run`);
    check('attempt finished while unticked: button stays disabled', await ev(`!googleAuthBusy && ${btn}.disabled === true`));
    await ev(`${box}.click(); true`);
    check('ticked again after the attempt: enabled', await ev(`${btn}.disabled === false`));

    /* ---------- successful sign-in remembers the confirmation ---------- */
    await ev(`__nativeReturns['GymGoogle.signIn'] = { token: 'h.' + btoa(JSON.stringify({ email: 'age.gate@example.test' })).replace(/=+$/, '') + '.s', nonce: 'n' }; __ga.calls = []; true`);
    await ev(`communityGoogleSignIn(false)`);
    check('ticked: sign-in goes through (signin, bind)', await ev(`__ga.calls.includes('signin') && __ga.calls.includes('bind')`), await ev('__ga.calls'));
    check('successful Google sign-in sets the device flag', (await flag()) === '1');

    /* ---------- flag pre-ticks ---------- */
    await reload();
    check('flag set: box pre-ticked after reload, button enabled', await ev(`${box}.checked === true && ${btn}.disabled === false`));
    await ev(`${box}.click(); true`);
    check('pre-ticked box can be unticked (button disabled, flag untouched)', await ev(`${box}.checked === false && ${btn}.disabled === true`) && (await flag()) === '1');

    /* ---------- registry backfill ---------- */
    await ev(`localStorage.removeItem(${J(KEY)}); true`);
    await reload();
    check('no flag and no owner in the registry: unticked', (await flag()) === null && await ev(`${box}.checked === false`));
    await ev(`(() => { const s = wsCreateAccountSlot({ id: 'age-gate-owner', email: 'x@example.test' }); wsSaveRegistry(wsRegistry); localStorage.removeItem(${J(KEY)}); return !!s; })()`);
    check('precondition: registry has a slot with an owner and the flag is absent', await ev(`Object.values(JSON.parse(localStorage.getItem(WS_REGISTRY_KEY)).slots).some(s => s.owner === 'age-gate-owner')`) && (await flag()) === null);
    await reload();
    check('registry with an owner (signed-out device that had an account): flag backfilled to 1 and box pre-ticked', (await flag()) === '1' && await ev(`${box}.checked === true && ${btn}.disabled === false`));

    /* ---------- sign-out and account deletion keep the flag ---------- */
    await ev(`__ga.session = { user: { id: 'age-gate-owner' } }; true`);
    await ev(`communitySignOut()`);
    await wait(300);
    check('communitySignOut ran (session cleared) and keeps the flag and the slot owner', await ev('__ga.session === null') && (await flag()) === '1' && await ev(`Object.values(wsRegistry.slots).some(s => s.owner === 'age-gate-owner')`));
    await ev(`wsDetachAfterAccountDeletion('age-gate-owner'); true`);
    check('after account deletion the owner is gone; the flag stays (device-level, documented)', await ev(`!Object.values(JSON.parse(localStorage.getItem(WS_REGISTRY_KEY)).slots).some(s => s.owner === 'age-gate-owner')`) && (await flag()) === '1');

    /* ---------- Settings "Connect Google" is not gated ---------- */
    await ev(`communityAge16 = false; renderCommunity(); wsSlot.owner = 'signed-in-uid'; renderGoogleAccount(); true`);
    check('Settings Connect Google is enabled for a signed-in slot while the box is unticked', await ev(`(() => { const b = document.getElementById('btn-google-connect'); return !document.getElementById('google-account-row').hidden && b.disabled === false && ${box}.checked === false; })()`));
    await ev(`wsSlot.owner = null; true`);

    /* ---------- all six languages ---------- */
    for (const lang of LANGS) {
      await ev(`communityAge16 = false; setLang(${J(lang)}); renderCommunity(); true`);
      const r = await ev(`(() => { const g = ${btn}, h = document.getElementById('google-age-hint');
        return { dis: g.disabled, hint: h.textContent, want: t('google.tickFirst'), raw: /^google\\./.test(h.textContent), first: I18N[${J(lang)}]['google.ageFirst'], tick: I18N[${J(lang)}]['google.tickFirst'] }; })()`);
      check(lang + ': tickFirst hint shown while unticked, translated, differs from ageFirst', r.dis && r.hint === r.want && !r.raw && r.tick && r.first && r.tick !== r.first && !/^google\./.test(r.first), r);
    }
    await ev(`setLang('en'); true`);
    check('no console errors (native)', errors.length === 0, errors.slice(0, 5));
    closeAll();

    /* ---------- web: no Google block, the box is above the e-mail field ---------- */
    const web = await openApp({ name: 'age-gate-web', debugPort: 9946, native: false, lang: 'en', work });
    await web.p.eval(`(localStorage.setItem('gymquest_tutorial', '{"v":1,"status":"done","at":0}'), GYMQUEST_COMMUNITY = { supabaseUrl: 'http://127.0.0.1:54321', supabaseAnonKey: 'synthetic' },
      renderCommunity = () => { document.getElementById('community-body').innerHTML = communityAuthHtml(); }, renderCommunity(), true)`);
    check('web: box above the e-mail field, no Google button or hint', await web.p.eval(`(() => { const b = document.getElementById('community-age16'), e = document.getElementById('community-email');
      return !!(b.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) && !document.querySelector('[data-community-action="google-signin"]') && !document.getElementById('google-age-hint'); })()`));
    check('no console errors (web)', web.errors.length === 0, web.errors.slice(0, 5));
    console.log(`\n${t.pass} passed, ${t.fail} failed`);
    process.exitCode = t.fail ? 1 : 0;
  } catch (e) {
    console.log('  FAIL exception: ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally { closeAll(); server.close(); }
})();
