'use strict';
/* GymQuest — "Train with a friend" plan hand-over, two phones in real headless Chrome against the LOCAL
   test stack (disposable email users only, never production; lib.js refuses non-local URLs).

     GQ_LOCAL_URL / GQ_LOCAL_ANON / GQ_LOCAL_SERVICE / GQ_COMMUNITY_CONFIG=<local config js> \
       GQ_TEST_PORT=82xx GQ_SCREENSHOTS=0 node tests/social/ui-train-plan.js

   Needs 0014 (train together, community_social_version >= 7). Two friends (ada = host, ben = guest with
   a workout history, cyd = third friend for the busy cases), each in its own Chrome profile. The host plan
   "Leg day" has one built-in and two custom exercises (one one-sided, one with a muscle). Every step is a
   real tap on the invitation card / Today / Workout; only the setup (plans, history) and the clock-sensitive
   cases (expiry, offline) use the page or the database directly.

   S1   guest taps "Join with their plan" on Today: fresh copy (rows, flags, custom exercises registered), plan
        selected + pinned, "saved and selected" note, Next up and Start on Today follow it; host Start too
   S1b  rotation unchanged without a live shared session; stale / foreign / deleted pins are ignored; Wear payload
   S2   accept, reload, Start: the shared plan is still the plan (pin restored)
   S2b  restart without a server: stored pin trusted; a pin older than 6 h is not; session ended while offline
   S3   a workout is running: copy saved, not selected, note; after discarding, "Use their plan"
   S4   "Join with my own plan": no copy, no pin; host sees the partner's plan and the "different plan" hint
   S5   naming "Plan (2)" … and no cap, built-in name, 60 characters, existing custom exercise keeps its muscle
   S6   progress of the plan actually trained, nothing published before Start
   S7   cheers both ways, rate limit, toast in the receiver's language
   S8   finish online / offline: fin is retried, the session ends without the host
   S9   end by guest, cancel, decline, expiry, busy friend, busy me
   S11  6 languages (ar RTL) on the invitation card, no raw keys, 390 px without overflow, no console errors
   S12  payload size: 40 long multi-byte exercises still invite and copy (optional keys are dropped, never the plan) */
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('./lib');
const { startServer, Browser, waitFor } = require('../sync/lib');
const HELPERS = require('../sync/helpers');
const { check, section, sql, sqlVal, lit, errText } = L;

const REPO = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.GQ_TEST_PORT) || 8124;
const BASE = 'http://localhost:' + PORT + '/';
const WORK = process.env.GQ_WORK || path.join(os.tmpdir(), 'gq-social-train-plan');
const PROFILES = path.join(WORK, 'profiles');
const SHOTS = path.join(WORK, 'shots');
let nextPort = Number(process.env.GQ_CDP_PORT) || 9970;
const browsers = [];
const pages = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const phone = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
const PIN_KEY = 'gymquest_train_plan';

function attach(p, name) {
  p.logs = [];
  p.c.send('Log.enable');
  p.c.on('Log.entryAdded', (e) => { if (e.entry.level === 'error') p.logs.push(e.entry.text + ' ' + (e.entry.url || '')); });
  const i = pages.findIndex((x) => x[0] === name);
  if (i >= 0) pages[i] = [name, p]; else pages.push([name, p]);
}
async function boot(p, name) {
  attach(p, name);
  await p.navigate(BASE);
  await p.eval(HELPERS);
  await p.c.send('Emulation.setDeviceMetricsOverride', phone);
  return p;
}
async function device(name) {
  const b = new Browser(name + '-' + Date.now().toString(36), nextPort++, PROFILES);
  browsers.push(b);
  return boot(await b.launch(), name);
}
/* Normal close + relaunch of the same profile (the person closes the app; the host is NOT needed any more). */
async function relaunch(p, name) {
  await p.browser.closeGraceful();
  return boot(await p.browser.launch(), name);
}
async function signIn(p, u) {
  await p.eval('window.__gq.signIn(' + J(u.email) + ',' + J(u.password) + ')');
  await p.ready();
  await p.eval(HELPERS);
  await p.eval(`(state.settings.communityOptIn = true, persistState(), setLang('en'), true)`);
  await p.eval(`(switchTab('komunita'), true)`);
  await waitFor(() => p.eval(`!!communityProfile && communityVersion >= 4`), 30000, 'profile');
}
async function click(p, selector) {
  await waitFor(() => p.eval(`(() => { const el = document.querySelector(${J(selector)}); if (!el || el.disabled) return false; el.click(); return true; })()`), 15000, 'element ' + selector);
  await wait(500);
}
const has = (p, selector) => p.eval(`!!document.querySelector(${J(selector)})`);
const tt = (p, key, vars) => p.eval(`t(${J(key)}, ${J(vars || {})})`);
const box = (p) => p.eval(`(() => { const b = document.getElementById('train-box'); return b && !b.hidden ? b.innerText : ''; })()`);
const today = (p) => p.eval(`(() => { const b = document.getElementById('train-today'); return b && !b.hidden ? b.innerText : ''; })()`);
const tileShown = (p) => p.eval(`!document.getElementById('btn-train-tile').hidden`);
const sessionOf = (p) => p.eval(`(() => { const s = getSession(); return s ? { id: s.id, planId: s.planId, done: Object.keys(s.completedSets || {}).length } : null; })()`);
const pinOf = (p) => p.eval(`(() => { try { return JSON.parse(localStorage.getItem(${J(PIN_KEY)})); } catch (e) { return null; } })()`);
const pinned = (p) => p.eval(`typeof trainPinnedPlanId === 'function' ? trainPinnedPlanId() : 'NO_HELPER'`);
const recommended = (p) => p.eval(`recommendedPlan()`);
const planIdsByName = (p, name) => p.eval(`Object.values(state.plans).filter((x) => planDisplayName(x) === ${J(name)}).map((x) => x.id)`);
const planNames = (p) => p.eval(`Object.values(state.plans).map((x) => planDisplayName(x))`);
/* Independent copy of the OLD rotation (what must stay true when no shared session is live). */
const ORACLE = `(() => { const ids = activePlanIds(); if (!ids.length) return null; if (!state.history.length) return ids[0];
  const last = [...state.history].reverse().find((w) => w.planId !== 'quick'); if (!last) return ids[0];
  const i = ids.indexOf(last.planId); return i === -1 ? ids[0] : ids[(i + 1) % ids.length]; })()`;
const oracle = (p) => p.eval(ORACLE);
const sessRow = (host, guest) => sql(`select status || '|' || coalesce(plan->>'name', '-') from public.train_sessions where host_id = ${lit(host.id)} and guest_id = ${lit(guest.id)} order by created_at desc limit 1`).split('\n')[0];
const lastSid = (host, guest) => sqlVal(`select id from public.train_sessions where host_id = ${lit(host.id)} and guest_id = ${lit(guest.id)} order by created_at desc limit 1`);
async function blockServer(p, on) { await p.c.send('Network.setBlockedURLs', { urls: on ? ['*127.0.0.1:54321*'] : [] }); }
const fireOnline = (p) => p.eval(`(window.dispatchEvent(new Event('online')), true)`);
async function member(tag, name) {
  const u = await L.newUser('uitp-' + tag);
  u.name = name + '_' + L.runTag.slice(-5);
  const r = await u.c.from('profiles').update({ username: u.name }).eq('id', u.id).select('id');
  if (r.error) throw new Error('rename ' + errText(r));
  await u.c.rpc('community_join');
  return u;
}
async function befriend(x, y) {
  const req = await x.c.from('friend_requests').insert({ from_id: x.id, to_id: y.id }).select('id').single();
  await y.c.rpc('accept_friend_request', { p_request: req.data.id });
}
async function reload(p) {
  await p.reload();
  await p.eval(HELPERS);
  await p.c.send('Emulation.setDeviceMetricsOverride', phone);
}
async function waitTrainLoaded(p, ms) {
  await waitFor(() => p.eval(`!!trainUid && trainState !== undefined && communityVersion >= 7`), ms || 30000, 'train started');
}
/* Local workout of this device: gone like "Discard" (the real two-step dialog). */
async function discardWorkout(p) {
  if (!(await p.eval(`!!getSession()`))) return;
  await p.eval(`(switchTab('trening'), requestDiscardSession(), true)`);
  await click(p, '#btn-generic-ok');
  await wait(600);
  await click(p, '#btn-generic-ok');
  await waitFor(() => p.eval(`!getSession()`), 10000, 'workout discarded');
}
async function genericOk(p) { await click(p, '#btn-generic-ok'); }
async function uiEnd(p) {
  await click(p, '[data-train-action="end"]');
  await waitFor(() => p.eval(`!document.getElementById('modal-generic').hidden`), 10000, 'end dialog');
  await genericOk(p);
}
async function markSets(p, n) {
  await p.eval(`(switchTab('trening'), true)`);
  for (let i = 0; i < n; i++) {
    await waitFor(() => p.eval(`(() => { const ex = document.querySelectorAll('#exercise-list .exercise')[0]; if (!ex) return false; const b = ex.querySelectorAll('.set-btn')[${i}]; if (!b) return false; b.click(); return true; })()`), 10000, 'set button ' + i);
    await wait(300);
  }
}
async function plainFinish(p) {
  await p.eval(`(switchTab('trening'), finishWorkout(), confirmFinish(), document.getElementById('modal-result').hidden = true, switchTab('trening'), true)`);
  await wait(500);
}
async function lang(p, code) { await p.eval(`(setLang(${J(code)}), switchTab(activeTab), trainRender(), true)`); }

let A, B, C, pA, pB, pC;
let blocked = false;
/* Every step reports its own failure and the run goes on (state is reset between scenarios). */
async function step(name, fn) {
  try { await fn(); } catch (e) { check(name + ': error', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); }
}
async function resetAll(note) {
  await blockServer(pA, false); await blockServer(pB, false);
  await pB.offline(false); await pA.offline(false);
  sql(`update public.train_sessions set status = 'ended' where status in ('invited', 'active') and (host_id in (${[A, B, C].map((u) => lit(u.id)).join(',')}) or guest_id in (${[A, B, C].map((u) => lit(u.id)).join(',')}))`);
  for (const p of [pA, pB]) {
    await p.eval(`(getSession() && (clearSession(), stopTimer(), saveState()), true)`).catch(() => {});
    await p.eval(`(trainNote = '', trainPickerOpen = false, trainRefresh())`).catch(() => {});
    await waitFor(() => p.eval(`trainState === null`), 25000, 'train state cleared').catch(() => {});
    await p.eval(`(localStorage.removeItem(${J(PIN_KEY)}), trainNote = '', trainRender(), true)`).catch(() => {});
  }
  console.log('  (reset' + (note ? ': ' + note : '') + ')');
}
/* Host: pick a plan, open the picker, invite the friend. Returns the session id. */
async function invite(p, host, friend, planId) {
  await p.eval(`(selectedPlan = ${J(planId)}, saveState(), switchTab('trening'), renderTrening(), true)`);
  await waitFor(() => tileShown(p), 20000, 'train tile');
  if (!(await has(p, '[data-train-action="invite"]'))) await click(p, '[data-train-action="open"]');
  await waitFor(() => has(p, `[data-train-action="invite"][data-user="${friend.id}"]`), 15000, 'friend in picker');
  await click(p, `[data-train-action="invite"][data-user="${friend.id}"]`);
  await waitFor(() => box(p).then((x) => x.includes('Waiting for')), 20000, 'waiting card');
  return lastSid(host, friend);
}
async function inviteOnToday(p, host) {
  await p.eval(`(switchTab('dnes'), true)`);
  await waitFor(() => today(p).then((x) => x.includes(host.name + ' wants to train with you')), 80000, 'invite on Today');
}
/* The guest accepts with the host's plan: the new button, the old `join` only to keep a HEAD run going. */
async function joinTheirs(p, where) {
  const root = where === 'box' ? '#train-box' : '#train-today';
  const ok = await has(p, root + ' [data-train-action="join-theirs"]');
  check('the invitation card offers "Join with their plan" (join-theirs)', ok);
  await click(p, root + (ok ? ' [data-train-action="join-theirs"]' : ' [data-train-action="join"]'));
}
async function joinOwn(p, where) {
  const root = where === 'box' ? '#train-box' : '#train-today';
  const ok = await has(p, root + ' [data-train-action="join-own"]');
  check('the invitation card offers "Join with my own plan" (join-own)', ok);
  await click(p, root + (ok ? ' [data-train-action="join-own"]' : ' [data-train-action="join"]'));
}
async function activeOn(p, sid) {
  await waitFor(() => p.eval(`!!trainState && trainState.id === ${J(sid)} && trainState.status === 'active'`), 30000, 'session active on device');
}

(async () => {
  if (Number(sqlVal('select public.community_social_version()')) < 7) throw new Error('0014 must be applied');
  if (!process.env.GQ_COMMUNITY_CONFIG) throw new Error('GQ_COMMUNITY_CONFIG required');
  fs.mkdirSync(PROFILES, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await startServer(PORT, { new: REPO });
  A = await member('a', 'ada'); B = await member('b', 'ben'); C = await member('c', 'cyd');
  await befriend(A, B); await befriend(A, C); await befriend(B, C);
  try {
    pA = await device('A'); await signIn(pA, A);
    pB = await device('B'); await signIn(pB, B);
    pC = null;
    /* ---- seed: ada's plan "Leg day" (1 built-in + 2 custom: one-sided / with a muscle), both have history ---- */
    const seedAda = () => pA.eval(`(() => {
      state.plans['leg'] = { id: 'leg', builtin: false, customName: 'Leg day', location: null, exercises: [
        { id: 'squats', name: 'Squats', builtin: true, sets: 3, reps: 5, weight: 80 },
        { name: 'Cable flyes', sets: 2, reps: 12, weight: 15, unilateral: true, startSide: 'left', muscles: { primary: 'chest', secondary: [] } },
        { name: 'Zercher carry', sets: 2, reps: 10, weight: 40 }] };
      if (!state.planOrder.includes('leg')) state.planOrder.push('leg');
      selectedPlan = 'leg'; saveState(); return true; })()`);
    await seedAda();
    for (const p of [pA, pB]) await p.eval(`(window.__gq.addWorkout('h1'), window.__gq.addWorkout('h2'), window.__gq.addWorkout('h3'), true)`);
    await pA.eval(`(switchTab('dnes'), true)`);
    await waitFor(() => pA.eval(`document.querySelectorAll('#bt-friends-avs .k-av').length === 2`), 20000, 'friend avatars A');

    /* ================= S1b: rotation unchanged without a live shared session ================= */
    section('S1b rotation unchanged (no shared session)');
    await step('S1b', async () => {
      await waitTrainLoaded(pB);
      const cases = await pB.eval(`(() => {
        const keep = state.history; const out = [];
        const orc = () => ${ORACLE};
        const mk = (planId) => ({ id: 'h-' + planId + '-' + Math.random(), planId, planName: planId, date: todayISO(), xp: 1, note: '', exercises: [] });
        const scen = { empty: [], push: [mk('push')], pull: [mk('push'), mk('pull')], legs: [mk('legs')], quickLast: [mk('pull'), mk('quick')], deleted: [mk('gone-plan')] };
        for (const k of Object.keys(scen)) { state.history = scen[k]; out.push([k, recommendedPlan(), orc(), typeof rotationPlan === 'function' ? rotationPlan() : 'NO_ROTATION']); }
        state.history = keep; return out; })()`);
      check('recommendedPlan() equals the old rotation for six histories', cases.every((c) => c[1] === c[2]), J(cases));
      check('rotationPlan() exists and equals it (pure rotation, no pin)', cases.every((c) => c[3] === c[2]), J(cases));
      check('Ben (no shared session): trainPinnedPlanId() is null', (await pinned(pB)) === null, await pinned(pB));
      /* Pins that must be ignored: deleted plan, another account, a session the server does not know */
      const ghost = '00000000-0000-0000-0000-000000000000';
      const rot = await oracle(pB);
      const results = [];
      for (const [label, pin] of [['deleted plan', { uid: B.id, sid: ghost, planId: 'gone-plan', at: Date.now() }],
        ['other account', { uid: A.id, sid: ghost, planId: 'pull', at: Date.now() }],
        ['session unknown to the server', { uid: B.id, sid: ghost, planId: 'pull', at: Date.now() }]]) {
        await pB.eval(`(localStorage.setItem(${J(PIN_KEY)}, ${J(J(pin))}), true)`);
        results.push([label, await recommended(pB), await pinned(pB)]);
      }
      await pB.eval(`(localStorage.removeItem(${J(PIN_KEY)}), true)`);
      check('a pin for a deleted plan / another account / an unknown session is ignored', results.every((r) => r[1] === rot && r[2] === null), J(results) + ' rot=' + rot);
    });
    const recommended_ = recommended;   // (keeps the name short below)

    /* ================= cycle A: S1, S6, S7, S2, S2b, S8 ================= */
    section('S1 ada invites with "Leg day", ben (with history) joins with their plan on Today');
    let sidA = null, copyId = null, benRotation = null;
    await resetAll('cycle A');
    await step('S1 invite', async () => {
      benRotation = await oracle(pB);
      check('ben\'s rotation plan is not a plan he is about to receive (sanity)', !!benRotation && benRotation !== 'leg');
      sidA = await invite(pA, A, B, 'leg');
      check('the invitation is saved with the plan "Leg day"', sessRow(A, B) === 'invited|Leg day', sessRow(A, B));
      check('S1 host: ada\'s plan is pinned for the session', (await pinned(pA)) === 'leg' && (await pinOf(pA) || {}).sid === sidA, J(await pinOf(pA)));
    });
    await step('S1 guest accepts', async () => {
      await inviteOnToday(pB, A);
      const card = await today(pB);
      check('Today card names ada, the plan "Leg day" and the three exercises', card.includes(A.name) && card.includes('Leg day') && /3/.test(card), card);
      check('Today card has the three actions join-theirs / join-own / decline', (await has(pB, '#train-today [data-train-action="join-theirs"]')) && (await has(pB, '#train-today [data-train-action="join-own"]')) && (await has(pB, '#train-today [data-train-action="decline"]')));
      check('no duplicate id between #train-box and #train-today', await pB.eval(`(() => { const seen = new Set(); let dup = false; for (const el of document.querySelectorAll('#train-box [id], #train-today [id]')) { if (seen.has(el.id)) dup = true; seen.add(el.id); } return !dup; })()`));
      await joinTheirs(pB, 'today');
      await activeOn(pB, sidA);
      await waitFor(() => planIdsByName(pB, 'Leg day').then((x) => x.length === 1), 15000, 'copy saved').catch(() => {});
      const ids = await planIdsByName(pB, 'Leg day');
      copyId = ids[0] || null;
      check('ben got ONE fresh copy named "Leg day"', ids.length === 1, J(ids));
      const same = await pB.eval(`(() => { const p = state.plans[${J(copyId)}], q = state.plans['leg'] || null; if (!p) return 'no copy';
        return J_(p.exercises.map((e) => [e.id || null, exerciseDisplayName(e), e.sets, e.reps, e.weight, e.unilateral === true]));})()`);
      const mine = await pA.eval(`J_(getPlan('leg').exercises.map((e) => [e.id || null, exerciseDisplayName(e), e.sets, e.reps, e.weight, e.unilateral === true]))`);
      check('exercise list and flags equal the host\'s (builtin id, one-sided flag, sets/reps/weights)', same === mine, same + ' vs ' + mine);
      check('the copy remembers where it came from (source train + session id)', await pB.eval(`(() => { const s = (state.plans[${J(copyId)}] || {}).source || {}; return s.kind === 'train' && s.ref === ${J(sidA)}; })()`));
      const acts = await pB.eval(`J_((state.customActivities || []).map((a) => [a.name, a.type, a.muscle]).sort())`);
      check('custom exercises are registered in "My exercises" (Cable flyes = chest, Zercher carry = other)', acts === J([['Cable flyes', 'strength', 'chest'], ['Zercher carry', 'strength', 'other']]), acts);
      check('selectedPlan is the copy and the plan is pinned (uid, sid, planId, at)', await pB.eval(`selectedPlan === ${J(copyId)}`) && (await pinned(pB)) === copyId
        && J(Object.keys((await pinOf(pB)) || {}).sort()) === J(['at', 'planId', 'sid', 'uid']) && (await pinOf(pB)).uid === B.id && (await pinOf(pB)).sid === sidA, J(await pinOf(pB)));
      const saved = await tt(pB, 'train.planSaved', { name: 'Leg day' });
      await waitFor(() => box(pB).then((x) => x.includes(saved)), 8000, 'note').catch(() => {});
      check('the note "saved and selected" is still visible after the refresh', (await box(pB)).includes(saved), await box(pB));
      check('ada sees that ben joined', await waitFor(() => box(pA).then((x) => x.includes('Training with ' + B.name)), 30000, 'A active').then(() => true, () => false));
    });
    await step('S6a no progress before Start', async () => {
      await wait(4500);
      const rows = sqlVal(`select count(*) from public.train_progress where session_id = ${lit(sidA)}`);
      check('nothing is published before either side starts (no train_progress rows)', rows === '0', rows + ' rows');
      const waitB = await tt(pB, 'train.partnerNotStarted', { name: A.name });
      const waitA = await tt(pA, 'train.partnerNotStarted', { name: B.name });
      check('both cards say "<name> hasn\'t started yet"', (await box(pB)).includes(waitB) && (await box(pA)).includes(waitA), (await box(pB)) + ' || ' + (await box(pA)));
    });
    await step('S1 Today follows the shared plan', async () => {
      await pB.eval(`(switchTab('dnes'), true)`);
      await wait(400);
      check('ben: Next up on Today shows "Leg day" although the rotation says otherwise', (await pB.eval(`document.getElementById('bt-next-name').textContent`)) === 'Leg day'
        && (await recommended(pB)) === copyId && (await oracle(pB)) === benRotation, await pB.eval(`document.getElementById('bt-next-name').textContent`));
      await click(pB, '#btn-start-workout');
      const s = await sessionOf(pB);
      check('ben: Start on Today starts the copy (getSession().planId = copy)', !!s && s.planId === copyId, J(s));
      const wear = await pB.eval(`J_(wearBuildPayload().plans.filter((p) => p.recommended).map((p) => p.id))`);
      check('Wear payload recommends the pinned plan while the session is live', wear === J([copyId]), wear);
      await pA.eval(`(switchTab('dnes'), true)`);
      await wait(400);
      check('ada (host, has history): Next up shows "Leg day"', (await pA.eval(`document.getElementById('bt-next-name').textContent`)) === 'Leg day');
      await click(pA, '#btn-start-workout');
      const sa = await sessionOf(pA);
      check('ada: Start on Today starts her shared plan "Leg day"', !!sa && sa.planId === 'leg', J(sa));
    });
    section('S6 progress of the plan actually trained');
    await step('S6', async () => {
      await markSets(pA, 2);
      const total = await pA.eval(`planExerciseCount(getPlan('leg'))`);
      const setsOf = await tt(pB, 'train.setsOf', { done: 2, total });
      const last = await tt(pB, 'train.lastSet', { reps: 5, kg: 80 });
      await waitFor(() => box(pB).then((x) => x.includes(setsOf)), 30000, 'ada progress on B');
      const seen = await box(pB);
      check('ben sees ada\'s exercise, "2 of N sets" and the last set', seen.includes(await tt(pB, 'exercise.squats')) && seen.includes(setsOf) && seen.includes(last), seen);
      const stored = JSON.parse(sqlVal(`select data::text from public.train_progress where user_id = ${lit(A.id)} and session_id = ${lit(sidA)}`));
      check('progress.plan is the plan trained ("Leg day"); only the small summary is shared', stored.plan === 'Leg day' && J(Object.keys(stored).sort()) === J(['done', 'ex', 'exId', 'last', 'plan', 'total']), J(stored));
      check('the partner card names the plan (train.partnerPlan)', seen.includes(await tt(pB, 'train.partnerPlan', { plan: 'Leg day' })), seen);
      check('same plan: no "different plan" hint', !seen.includes(await tt(pB, 'train.planDiffers', { name: A.name })));
      await markSets(pB, 1);
      const setsOfA = await tt(pA, 'train.setsOf', { done: 1, total: await pB.eval(`planExerciseCount(getSession() && getPlan(getSession().planId))`) });
      await waitFor(() => box(pA).then((x) => x.includes(setsOfA)), 30000, 'ben progress on A');
      check('ada sees ben\'s progress as well', (await box(pA)).includes(setsOfA), await box(pA));
    });
    section('S7 cheers');
    await step('S7', async () => {
      await pB.eval(`(setLang('es'), renderTrening(), trainRender(), true)`);
      await click(pA, '#train-box .train-cheer[data-emoji="🔥"]');
      const toast = await tt(pB, 'train.cheerFrom', { name: A.name, emoji: '🔥' });
      await waitFor(() => box(pB).then((x) => x.includes(toast)), 30000, 'cheer toast on B');
      check('ada → ben: the toast is in ben\'s language (es), not English', (await box(pB)).includes(toast) && !/sends you/.test(await box(pB)) && toast !== await pA.eval(`t('train.cheerFrom', { name: ${J(A.name)}, emoji: '🔥' })`), toast);
      await pB.eval(`(setLang('en'), renderTrening(), trainRender(), true)`);
      await click(pB, '#train-box .train-cheer[data-emoji="💪"]');
      check('ben → ada: "💪 sent to ada"', (await box(pB)).includes('💪 sent to ' + A.name));
      await waitFor(() => box(pA).then((x) => x.includes('sends you 💪')), 30000, 'cheer on A');
      check('ada sees "ben sends you 💪"', (await box(pA)).includes(B.name + ' sends you 💪'));
      const limit = await tt(pB, 'community.errRateLimited');
      for (let i = 0; i < 36; i++) {
        if ((await box(pB)).includes(limit)) break;
        await pB.eval(`(() => { const b = document.querySelector('#train-box .train-cheer[data-emoji="💪"]'); if (b) b.click(); return true; })()`);
        await wait(260);
      }
      const n = sqlVal(`select count(*) from public.train_cheers where session_id = ${lit(sidA)} and from_id = ${lit(B.id)}`);
      check('after 30 cheers in 10 minutes the 31st shows the rate-limit message', (await box(pB)).includes(limit) && n === '30', n + ' cheers; ' + (await box(pB)));
    });
    section('S2 accept, reload, Start (pin restored)');
    await step('S2', async () => {
      await discardWorkout(pB);
      await reload(pB);
      await waitTrainLoaded(pB);
      await waitFor(() => pB.eval(`selectedPlan === ${J(copyId)}`), 20000, 'selectedPlan restored').catch(() => {});
      check('after the reload the shared plan is selected again (selectedPlan restored by the pin)', await pB.eval(`selectedPlan === ${J(copyId)}`), await pB.eval(`selectedPlan`));
      check('…and recommendedPlan() / trainPinnedPlanId() are the copy', (await recommended(pB)) === copyId && (await pinned(pB)) === copyId, (await recommended(pB)) + ' / ' + (await pinned(pB)));
      await pB.eval(`(switchTab('dnes'), true)`);
      await wait(500);
      check('Today: Next up after the reload is "Leg day"', (await pB.eval(`document.getElementById('bt-next-name').textContent`)) === 'Leg day');
      await click(pB, '#btn-start-workout');
      const s = await sessionOf(pB);
      check('Start after the reload starts the copy', !!s && s.planId === copyId, J(s));
      await discardWorkout(pB);
    });
    section('S2b restart without the server');
    await step('S2b', async () => {
      await blockServer(pB, true);
      await reload(pB);
      check('offline restart: the stored pin is trusted (recommendedPlan() = copy)', (await recommended(pB)) === copyId, (await recommended(pB)) + ' pin ' + J(await pinOf(pB)));
      await pB.eval(`(switchTab('dnes'), true)`);
      await wait(500);
      check('offline restart: Today Next up shows "Leg day"', (await pB.eval(`document.getElementById('bt-next-name').textContent`)) === 'Leg day');
      await click(pB, '#btn-start-workout');
      const s = await sessionOf(pB);
      check('offline restart: Start starts the copy', !!s && s.planId === copyId, J(s));
      await discardWorkout(pB);
      /* a pin older than 6 h is not trusted without the server */
      const old = Object.assign({}, await pinOf(pB), { at: Date.now() - 7 * 3600 * 1000 });
      await pB.eval(`(localStorage.setItem(${J(PIN_KEY)}, ${J(J(old))}), true)`);
      await reload(pB);
      check('offline, pin older than 6 h: rotation again', (await recommended(pB)) === benRotation, (await recommended(pB)) + ' vs ' + benRotation);
      await pB.eval(`(localStorage.setItem(${J(PIN_KEY)}, ${J(J(Object.assign(old, { at: Date.now() })))}), true)`);
      await blockServer(pB, false);
      await reload(pB);
      await waitTrainLoaded(pB);
      await wait(1500);
      check('back online the same session keeps the pin', (await pinned(pB)) === copyId && (await recommended(pB)) === copyId, (await pinned(pB)) + '');
      await pB.eval(`(switchTab('dnes'), true)`);
      await click(pB, '#btn-start-workout');
      check('Start (online again) is the copy', (await sessionOf(pB) || {}).planId === copyId);
      await markSets(pB, 1);
    });
    section('S8 finish online and offline; the session ends without the host');
    await step('S8', async () => {
      await pA.eval(`(switchTab('trening'), finishWorkout(), confirmFinish(), document.getElementById('modal-result').hidden = true, true)`);
      await wait(500);
      const h = await pA.eval(`state.history[state.history.length - 1]`);
      check('ada\'s workout is saved with "trainedWith: ben" and shows in History', h.trainedWith === B.name, h.trainedWith);
      await waitFor(() => box(pB).then((x) => x.includes('finished the workout')), 30000, 'ada finished on B');
      check('ben sees "ada · finished the workout ✓" (fin visible online)', (await box(pB)).includes('finished the workout ✓'));
      await pB.offline(true);
      await plainFinish(pB);
      const trained = await pB.eval(`state.history[state.history.length - 1].trainedWith`);
      check('ben finishes OFFLINE: his workout is saved locally with "trained with ada"', trained === A.name, trained);
      const finBefore = sqlVal(`select coalesce(data->>'fin', 'no') from public.train_progress where user_id = ${lit(B.id)} and session_id = ${lit(sidA)}`);
      check('…and the server does not know yet (offline)', finBefore !== 'true', finBefore);
      pA = await relaunch(pA, 'A');   // ada closes the app: the host is not available any more
      await pB.offline(false);
      await fireOnline(pB);
      await waitFor(() => Promise.resolve(sessRow(A, B).startsWith('ended|')), 70000, 'session ended without the host').catch(() => {});
      check('back online: ben\'s fin is retried', sqlVal(`select coalesce(data->>'fin', 'no') from public.train_progress where user_id = ${lit(B.id)} and session_id = ${lit(sidA)}`) === 'true');
      check('both finished → the session ended by itself although the host app is closed', sessRow(A, B).startsWith('ended|'), sessRow(A, B));
      await waitFor(() => pinned(pB).then((x) => x === null), 30000, 'pin cleared').catch(() => {});
      check('after the session the pin is gone and the rotation is back (ben)', (await pinned(pB)) === null && (await recommended(pB)) === (await oracle(pB)), (await pinned(pB)) + '');
      const wear = await pB.eval(`J_(wearBuildPayload().plans.filter((p) => p.recommended).map((p) => p.id))`);
      check('Wear payload is back to the rotation', wear === J([await oracle(pB)]), wear);
    });
    /* ada's page was relaunched: a ready, signed-in page again */
    await step('relaunch ada', async () => {
      await pA.ready();
      await pA.eval(HELPERS);
      await waitFor(() => pA.eval(`!!communityProfile && communityVersion >= 7`), 40000, 'ada back');
      if (!(await pA.eval(`!!getPlan('leg')`))) await seedAda();
      await pA.eval(`(setLang('en'), true)`);
    });

    /* ================= S3: a workout is running when the invitation is accepted ================= */
    section('S3 running workout: copy saved, not selected');
    await resetAll('S3');
    await step('S3', async () => {
      await pB.eval(`(selectedPlan = 'pull', saveState(), true)`);
      await markSets(pB, 1);
      const before = await sessionOf(pB);
      const sid = await invite(pA, A, B, 'leg');
      await pB.eval(`(switchTab('trening'), true)`);
      await waitFor(() => box(pB).then((x) => x.includes('wants to train') || x.includes('Not now')), 40000, 'invite on Workout');
      await joinTheirs(pB, 'box');
      await activeOn(pB, sid);
      const names = await planNames(pB);
      const copy = 'Leg day (2)';
      check('S3: a fresh numbered copy "Leg day (2)" is saved although a workout is running', names.includes(copy) && names.filter((x) => x === 'Leg day').length === 1, J(names));
      const after = await sessionOf(pB);
      check('S3: the running workout is untouched (same session, plan and sets)', !!after && after.id === before.id && after.planId === 'pull' && after.done === before.done, J(before) + J(after));
      check('S3: the copy is NOT selected / pinned', (await pB.eval(`selectedPlan`)) === 'pull' && (await pinned(pB)) === null, (await pB.eval(`selectedPlan`)) + ' / ' + (await pinned(pB)));
      const busy = await tt(pB, 'train.planSavedBusy', { name: copy });
      await waitFor(() => box(pB).then((x) => x.includes(busy)), 8000, 'busy note').catch(() => {});
      check('S3: the note says it was saved but a workout is running', (await box(pB)).includes(busy), await box(pB));
      await discardWorkout(pB);
      await pB.eval(`(switchTab('trening'), renderTrening(), trainRender(), true)`);
      await wait(800);
      const hasBtn = await has(pB, '#train-box [data-train-action="use-theirs"], #train-today [data-train-action="use-theirs"]');
      check('S3: after discarding, the active card offers "Use <name>\'s plan" (use-theirs)', hasBtn, await box(pB));
      if (hasBtn) {
        await click(pB, '[data-train-action="use-theirs"]');
        await wait(800);
        const sel = await pB.eval(`selectedPlan`);
        const mineSource = await pB.eval(`Object.values(state.plans).filter((p) => p.source && p.source.ref === ${J(sid)}).map((p) => p.id)`);
        check('S3: use-theirs selects the saved copy and does not create a second one', mineSource.length === 1 && sel === mineSource[0] && (await pinned(pB)) === sel, J(mineSource) + ' sel ' + sel);
      }
    });

    /* ================= S4: join with my own plan ================= */
    section('S4 join with my own plan');
    await resetAll('S4');
    await step('S4', async () => {
      const plansBefore = (await planNames(pB)).length;
      const sid = await invite(pA, A, B, 'leg');
      await inviteOnToday(pB, A);
      await joinOwn(pB, 'today');
      await activeOn(pB, sid);
      await wait(1200);
      check('S4: no plan was copied, no pin', (await planNames(pB)).length === plansBefore && (await pinned(pB)) === null, (await planNames(pB)).length + ' vs ' + plansBefore);
      await pB.eval(`(selectedPlan = 'pull', saveState(), switchTab('trening'), renderTrening(), true)`);
      await markSets(pB, 1);
      await pA.eval(`(switchTab('dnes'), true)`);
      await click(pA, '#btn-start-workout');
      await markSets(pA, 1);
      const pullName = await pB.eval(`planDisplayName(getPlan('pull'))`);
      const totalPull = await pB.eval(`planExerciseCount(getPlan('pull'))`);
      const setsOf = await tt(pA, 'train.setsOf', { done: 1, total: totalPull });
      await waitFor(() => box(pA).then((x) => x.includes(setsOf)), 40000, 'ben (pull) progress on A');
      const seen = await box(pA);
      check('S4: ada\'s card shows ben\'s plan name and progress totals follow ben\'s plan', seen.includes(await tt(pA, 'train.partnerPlan', { plan: pullName })) && seen.includes(setsOf), seen);
      check('S4: ada gets the "different plan" hint', seen.includes(await tt(pA, 'train.planDiffers', { name: B.name })), seen);
      const stored = JSON.parse(sqlVal(`select data::text from public.train_progress where user_id = ${lit(B.id)} and session_id = ${lit(sid)}`));
      check('S4: ben\'s progress.plan is the plan he trains', stored.plan === pullName && stored.total === totalPull, J(stored));
    });

    /* ================= S5 naming, S11 languages ================= */
    section('S5 naming, S11 languages');
    await resetAll('S5');
    const names = { };
    await step('S5 built-in name', async () => {
      const base = await pA.eval(`planDisplayName(getPlan('push'))`);
      const sid = await invite(pA, A, B, 'push');
      await inviteOnToday(pB, A);
      /* S11: the invitation card in all languages (ben), no raw keys, no overflow at 390 px */
      for (const code of ['sk', 'en', 'es', 'pt-BR', 'fr', 'ar']) {
        await lang(pB, code);
        await pB.eval(`(switchTab('dnes'), true)`);
        await wait(300);
        const txtToday = await today(pB);
        const joinT = await tt(pB, 'train.joinTheirs'), joinO = await tt(pB, 'train.joinOwn'), hint = await tt(pB, 'train.copyHint');
        const okToday = !/train\.|bento\.|community\./.test(txtToday) && txtToday.includes(joinT) && txtToday.includes(joinO) && joinT !== 'train.joinTheirs' && joinO !== 'train.joinOwn';
        const fitToday = await pB.eval(`document.documentElement.scrollWidth <= innerWidth + 1`);
        await pB.eval(`(switchTab('trening'), true)`);
        await wait(300);
        const txtBox = await box(pB);
        const fitBox = await pB.eval(`document.documentElement.scrollWidth <= innerWidth + 1`);
        const rtl = code !== 'ar' || await pB.eval(`document.documentElement.dir === 'rtl'`);
        check('S11 ' + code + ': invitation card translated (both buttons, copy hint, no raw keys), fits 390 px, RTL for ar',
          okToday && txtBox.includes(joinT) && txtBox.includes(hint) && !/train\./.test(txtBox) && fitToday && fitBox && rtl && hint !== 'train.copyHint',
          J({ okToday, fitToday, fitBox, rtl, txtBox: txtBox.slice(0, 200) }));
      }
      await lang(pB, 'en');
      await pB.eval(`(switchTab('dnes'), true)`);
      await joinTheirs(pB, 'today');
      await activeOn(pB, sid);
      await wait(1000);
      const ns = await planNames(pB);
      check('S5: an existing built-in name gets "(2)": "' + base + ' (2)"', ns.includes(base + ' (2)') && ns.filter((x) => x === base).length === 1, J(ns));
    });
    await resetAll('S5 long');
    await step('S5 60 characters', async () => {
      const long60 = 'Ab'.repeat(30);
      await pA.eval(`(state.plans['long'] = { id: 'long', builtin: false, customName: ${J(long60)}, location: null, exercises: [{ id: 'squats', name: 'Squats', builtin: true, sets: 3, reps: 5, weight: 80 }] }, state.planOrder.push('long'), saveState(), true)`);
      const s1 = await invite(pA, A, B, 'long');
      await inviteOnToday(pB, A);
      await joinTheirs(pB, 'today');
      await activeOn(pB, s1);
      await wait(800);
      let ns = await planNames(pB);
      check('S5: a free 60-character name is kept unchanged', ns.includes(long60), J(ns.filter((x) => x.length > 40)));
      await pA.eval(`(switchTab('trening'), true)`);
      await uiEnd(pA);
      await waitFor(() => Promise.resolve(sessRow(A, B).startsWith('ended|')), 20000, 'ended');
      await resetAll('S5 long #2');
      const s2 = await invite(pA, A, B, 'long');
      await inviteOnToday(pB, A);
      await joinTheirs(pB, 'today');
      await activeOn(pB, s2);
      await wait(800);
      ns = await planNames(pB);
      const second = ns.find((x) => x !== long60 && x.startsWith('AbAb') && x.endsWith(' (2)'));
      check('S5: the second copy of a 60-character plan is "<name…> (2)" and still ≤ 60 characters', !!second && second.length <= 60, J(ns.filter((x) => x.startsWith('AbAb')).map((x) => x.length + ':' + x)));
    });
    await resetAll('S5 numbering');
    await step('S5 numbering and custom exercise reuse', async () => {
      /* ada adds a third custom exercise to "Leg day"; ben already has it with ANOTHER muscle */
      await pA.eval(`(getPlan('leg').exercises.push({ name: 'Landmine press', sets: 3, reps: 8, weight: 30, muscles: { primary: 'shoulders', secondary: [] } }), saveState(), true)`);
      const reg = await pB.eval(`(() => { const r = registerCustomActivity('Landmine press', 'strength', 'chest'); return !!r.activity; })()`);
      check('(setup) ben already has a custom exercise "Landmine press" = chest', reg);
      const before = await pB.eval(`J_((state.customActivities || []).map((a) => [a.name, a.muscle]).sort())`);
      const wanted = ['Leg day (3)', 'Leg day (4)', 'Leg day (5)'];
      for (let i = 0; i < wanted.length; i++) {
        if (i) await resetAll('S5 round ' + (i + 1));
        const sid = await invite(pA, A, B, 'leg');
        await inviteOnToday(pB, A);
        await joinTheirs(pB, 'today');
        await activeOn(pB, sid);
        await wait(800);
        const ns = await planNames(pB);
        check('S5: ben owns "Leg day", "Leg day (2)"… → the new copy is "' + wanted[i] + '"', ns.includes(wanted[i]) && ns.filter((x) => x === wanted[i]).length === 1, J(ns.filter((x) => /^Leg day/.test(x))));
      }
      const acts = await pB.eval(`J_((state.customActivities || []).map((a) => [a.name, a.muscle]).sort())`);
      const lm = JSON.parse(acts).find((a) => a[0] === 'Landmine press');
      check('S5 [R6]: the existing "Landmine press" keeps its muscle (chest), nothing is overwritten or duplicated', !!lm && lm[1] === 'chest' && JSON.parse(acts).filter((a) => a[0] === 'Landmine press').length === 1
        && JSON.parse(before).every((x) => JSON.parse(acts).some((y) => y[0] === x[0] && y[1] === x[1])), acts);
    });

    /* ================= S12: payload size ================= */
    section('S12 payload size (R4)');
    await resetAll('S12');
    await step('S12', async () => {
      const big = Array.from({ length: 40 }, (_, i) => ({ name: ('漢字' + i + '-').padEnd(80, '漢'), sets: 3, reps: 10, weight: 20 + i, muscles: { primary: 'chest', secondary: [] } }));
      await pA.eval(`(state.plans['big'] = { id: 'big', builtin: false, customName: 'Big plan', location: null, exercises: ${J(big)} }, state.planOrder.push('big'), saveState(), true)`);
      const sid = await invite(pA, A, B, 'big');
      check('S12: a 40-exercise plan with 80-character multi-byte names still invites with the plan', sessRow(A, B) === 'invited|Big plan', sessRow(A, B) + ' ' + (await box(pA)).slice(0, 120));
      await inviteOnToday(pB, A);
      await joinTheirs(pB, 'today');
      await activeOn(pB, sid);
      await wait(1200);
      const ids = await planIdsByName(pB, 'Big plan');
      const rows = ids.length ? await pB.eval(`state.plans[${J(ids[0])}].exercises.length`) : 0;
      check('S12: ben\'s copy has all 40 exercises', ids.length === 1 && rows === 40, ids.length + ' copies, ' + rows + ' rows');
      const bytes = Number(sqlVal(`select octet_length(plan::text) from public.train_sessions where id = ${lit(sid)}`));
      check('S12: the stored plan is within the 12000-byte server limit', bytes > 0 && bytes <= 12000, bytes + ' bytes');
    });

    /* ================= S9: end / cancel / decline / expiry / busy ================= */
    section('S9 end, cancel, decline, expiry, busy');
    await resetAll('S9a');
    await step('S9a guest ends mid-session', async () => {
      const sid = await invite(pA, A, B, 'leg');
      await inviteOnToday(pB, A);
      await joinOwn(pB, 'today');
      await activeOn(pB, sid);
      await pB.eval(`(switchTab('trening'), true)`);
      await uiEnd(pB);
      await waitFor(() => Promise.resolve(sessRow(A, B).startsWith('ended|')), 20000, 'ended');
      const note = await tt(pA, 'train.ended', { name: B.name });
      await waitFor(() => box(pA).then((x) => x.includes(note)), 40000, 'host told').catch(() => {});
      check('S9a: ben ends the session → ada is told "Training together with ben has ended."; both cards clear', (await box(pA)).includes(note) && !(await box(pA)).includes('Training with') && !(await box(pB)).includes('Training with'), await box(pA));
    });
    await resetAll('S9b');
    await step('S9b host cancels the invitation', async () => {
      await invite(pA, A, B, 'leg');
      await inviteOnToday(pB, A);
      await uiEnd(pA);
      await waitFor(() => Promise.resolve(/^(ended|cancelled)\|/.test(sessRow(A, B))), 20000, 'ended or cancelled');
      await waitFor(() => today(pB).then((x) => !x.includes('wants to train')), 40000, 'invite gone on B');
      check('S9b: host cancels → the invitation is gone for ben and ada\'s waiting card clears', !(await today(pB)).includes('wants to train') && !(await box(pA)).includes('Waiting for'), (await today(pB)) + '|' + (await box(pA)));
    });
    await resetAll('S9c');
    await step('S9c decline', async () => {
      await invite(pA, A, B, 'leg');
      await inviteOnToday(pB, A);
      await click(pB, '#train-today [data-train-action="decline"]');
      check('S9c: ben declines → declined in the database, his card clears', sessRow(A, B).startsWith('declined|') && !(await today(pB)).includes('wants to train'), sessRow(A, B));
      const note = await tt(pA, 'train.noAnswer', { name: B.name });
      await waitFor(() => box(pA).then((x) => x.includes(note)), 40000, 'A told');
      check('S9c: ada is told the invitation is no longer valid', (await box(pA)).includes(note), await box(pA));
    });
    await resetAll('S9d');
    await step('S9d expiry', async () => {
      await invite(pA, A, B, 'leg');
      await inviteOnToday(pB, A);
      await pB.offline(true);   // ben's phone has not heard of the expiry yet
      sql(`update public.train_sessions set created_at = now() - interval '31 minutes' where host_id = ${lit(A.id)} and guest_id = ${lit(B.id)} and status = 'invited'`);
      await pB.offline(false);
      const expired = await tt(pB, 'train.errExpired');
      await pB.eval(`(() => { const b = document.querySelector('#train-today [data-train-action="join-own"], #train-today [data-train-action="join"]'); if (b) b.click(); return true; })()`);
      await waitFor(() => Promise.resolve(true), 1);
      await wait(1500);
      const seen = (await box(pB)) + ' ' + (await today(pB));
      check('S9d: tapping Join on an expired invitation says "no longer valid"', seen.includes(expired), seen);
      await waitFor(() => today(pB).then((x) => !x.includes('wants to train')), 40000, 'B card cleared').catch(() => {});
      await waitFor(() => box(pA).then((x) => !x.includes('Waiting for')), 40000, 'A card cleared').catch(() => {});
      check('S9d: after the expiry both cards are gone', !(await today(pB)).includes('wants to train') && !(await box(pA)).includes('Waiting for'), (await today(pB)) + '|' + (await box(pA)));
    });
    await resetAll('S9e');
    await step('S9e busy', async () => {
      /* cyd invites ben; ben is in a session with cyd; ada cannot invite ben */
      const r1 = await C.c.rpc('train_invite', { p_friend: B.id, p_plan: null });
      check('(setup) cyd invites ben by RPC', !r1.error, errText(r1));
      await B.c.rpc('train_respond', { p_session: r1.data, p_accept: true });
      await pB.eval(`(trainRefresh(), true)`);
      await pA.eval(`(switchTab('trening'), true)`);
      await waitFor(() => tileShown(pA), 20000, 'tile');
      await click(pA, '[data-train-action="open"]');
      await waitFor(() => has(pA, `[data-train-action="invite"][data-user="${B.id}"]`), 15000, 'ben in picker');
      await click(pA, `[data-train-action="invite"][data-user="${B.id}"]`);
      const busyF = await tt(pA, 'train.errBusyFriend', { name: B.name });
      await waitFor(() => box(pA).then((x) => x.includes(busyF)), 15000, 'busy friend').catch(() => {});
      check('S9e: inviting a friend who trains with someone else → "ben is training with someone else right now."', (await box(pA)).includes(busyF), await box(pA));
      /* busy me: ada's picker is open on a stale screen while cyd invites her */
      await C.c.rpc('train_end', { p_session: r1.data });
      await resetAll('S9e busy me');
      await pA.eval(`(switchTab('trening'), true)`);
      if (!(await has(pA, '[data-train-action="invite"]'))) await click(pA, '[data-train-action="open"]');
      await waitFor(() => has(pA, `[data-train-action="invite"][data-user="${B.id}"]`), 15000, 'picker');
      await pA.offline(true);
      const r2 = await C.c.rpc('train_invite', { p_friend: A.id, p_plan: null });
      check('(setup) cyd invites ada while her phone is offline', !r2.error, errText(r2));
      await pA.offline(false);
      await pA.eval(`(() => { const b = document.querySelector('[data-train-action="invite"][data-user="${B.id}"]'); if (b) b.click(); return true; })()`);
      const busyM = await tt(pA, 'train.errBusyMe');
      await waitFor(() => box(pA).then((x) => x.includes(busyM)), 15000, 'busy me').catch(() => {});
      check('S9e: inviting while already invited elsewhere → "You already have a session or an invitation running."', (await box(pA)).includes(busyM), await box(pA));
    });

    /* ================= S2c: pin dropped when the server says the session is over ================= */
    section('S2c session ended while ben was offline');
    await resetAll('S2c');
    await step('S2c', async () => {
      const sid = await invite(pA, A, B, 'leg');
      await inviteOnToday(pB, A);
      await joinTheirs(pB, 'today');
      await activeOn(pB, sid);
      await wait(800);
      const rot = await oracle(pB);
      const was = await pinned(pB);
      await blockServer(pB, true);
      sql(`update public.train_sessions set status = 'ended' where id = ${lit(sid)}`);
      await blockServer(pB, false);
      await fireOnline(pB);
      await waitFor(() => pinned(pB).then((x) => x === null), 60000, 'pin dropped').catch(() => {});
      check('S2c: the pin was set, and is dropped once the server answers "no such session"', !!was && (await pinned(pB)) === null && (await recommended(pB)) === rot, was + ' → ' + (await pinned(pB)));
    });

    section('no errors');
    for (const [name, p] of pages) {
      check(name + ': no exceptions', p.errors.length === 0, J(p.errors));
      const errs = p.logs.filter((l) => !/favicon|127\.0\.0\.1:54321\/(auth|rest|functions)\/v1\/.*(400|401|404)|404 \(Not Found\) http:\/\/127\.0\.0\.1:54321\/rest\/v1\/rpc\/leaderboard_submit|net::ERR_(INTERNET_DISCONNECTED|BLOCKED_BY_CLIENT|FAILED)|WebSocket connection to .* failed|503 \(Service Temporarily Unavailable\) http:\/\/127\.0\.0\.1:54321\/functions\/v1\/push|expired|train_expired|train_busy|rate_limited|400 \(Bad Request\)|409 \(Conflict\)|403 \(Forbidden\)/.test(l));
      check(name + ': no console errors', errs.length === 0, J(errs));
    }
  } catch (e) {
    check('test error', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | '));
  } finally {
    for (const b of browsers) b.killHard(true);
    await server.close();
  }
  console.log('\n==== checks: ' + L.results.pass + ' passed, ' + L.results.fail + ' failed ====');
  process.exit(L.results.fail ? 1 : 0);
})().catch((e) => { console.error(e); for (const b of browsers) b.killHard(true); process.exit(2); });
