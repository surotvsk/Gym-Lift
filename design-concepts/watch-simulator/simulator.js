'use strict';
/* GymLift browser watch simulation. Everything here is simulated and local:
   no network except the one static fixture request, no real phone, account or messages. */
(() => {
  const KEY = 'gymquest_watch_simulator_v1';
  const PLAN_IDS = ['push', 'pull', 'legs'];
  const QUICK_REPLIES = ['OK', 'On my way', 'Running late', 'Thanks!'];
  const MAX_REPLY = 280;
  const MAX_MSGS = 200;
  const MAX_RECORDS = 500;

  const $ = (id) => document.getElementById(id);
  const screen = $('screen-body');
  const dlg = $('confirmation');

  let plans = null;
  let state = null;
  let nav = [{ page: 'home' }];
  let calMonth = null;
  let notice = '';
  let timerUI = null;
  let pending = null;
  let opener = null;

  /* ---------- Small helpers ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const ds = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const startOfToday = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
  const fmtLong = (d) => d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const fmtShort = (d) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const fmtTime = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const fmtLeft = (ms) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const setText = (el, s) => { if (el && el.textContent !== s) el.textContent = s; };
  const announce = (msg) => setText($('sim-status'), msg);

  /* DOM builder: text only ever goes through text nodes, never innerHTML. */
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
        else e.setAttribute(k, v === true ? '' : String(v));
      }
    }
    const add = (kid) => {
      if (kid === null || kid === undefined || kid === false) return;
      if (Array.isArray(kid)) kid.forEach(add);
      else e.append(typeof kid === 'object' ? kid : document.createTextNode(String(kid)));
    };
    kids.forEach(add);
    return e;
  }

  /* ---------- Fixture ---------- */
  function buildPlans(json) {
    const out = {};
    for (const p of json.plans) {
      if (!PLAN_IDS.includes(p.planId)) continue;
      out[p.planId] = {
        id: p.planId,
        name: String(p.name),
        slots: p.slots.map((s) => ({
          key: s.slotKey,
          name: String(s.name),
          sets: s.sets.map((x) => ({ key: x.setKey, index: x.index, weight: x.weight, reps: x.reps })),
        })),
      };
    }
    if (PLAN_IDS.some((id) => !out[id])) throw new Error('fixture incomplete');
    return out;
  }
  const planSets = (plan) => plan.slots.flatMap((s) => s.sets);
  const planTotal = (plan) => planSets(plan).length;
  const fmtSet = (st) => (st.weight > 0 ? `${st.weight} kg × ${st.reps}` : `Bodyweight × ${st.reps}`);

  /* ---------- State ---------- */
  const SEED_THREADS = [
    { id: 'alex', name: 'Alex', unread: 2, msgs: [
      { dir: 'out', from: 'You', text: 'Leg day done. Feeling it already.', ago: 1500 },
      { dir: 'in', from: 'Alex', text: 'Nice! Are you training tonight?', ago: 95 },
      { dir: 'in', from: 'Alex', text: 'I booked the squat rack for 18:30.', ago: 92 },
    ] },
    { id: 'mia', name: 'Mia', unread: 1, msgs: [
      { dir: 'out', from: 'You', text: 'Pull day was brutal. Cable rows are mean.', ago: 2900 },
      { dir: 'in', from: 'Mia', text: 'Same time on Friday for legs?', ago: 180 },
    ] },
    { id: 'crew', name: 'GymLift crew', unread: 3, msgs: [
      { dir: 'in', from: 'Sam', text: 'Push day challenge starts tomorrow.', ago: 400 },
      { dir: 'in', from: 'Priya', text: 'I am in. Bench press PRs only!', ago: 380 },
      { dir: 'in', from: 'Sam', text: 'Sample thread: nobody here is real.', ago: 370 },
    ] },
  ];

  function seedThreads() {
    const now = Date.now();
    const out = {};
    for (const s of SEED_THREADS) {
      out[s.id] = {
        name: s.name,
        unread: s.unread,
        msgs: s.msgs.map((m) => ({ dir: m.dir, from: m.from, text: m.text, t: now - m.ago * 60000 })),
      };
    }
    return out;
  }

  const idleTimer = () => ({ endAt: null, pausedLeft: null });

  function defaults() {
    return {
      v: 1,
      connected: true,
      session: null,
      queue: [],
      phone: [],
      synced: 0,
      lastSync: null,
      timers: { phone: idleTimer(), watch: idleTimer() },
      threads: seedThreads(),
    };
  }

  function normRecord(r) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || r.id.length > 80) return null;
    if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null;
    const plan = plans[r.planId];
    if (!plan) return null;
    return { id: r.id, date: r.date, planId: plan.id, name: plan.name, sets: isNum(r.sets) ? Math.max(0, Math.floor(r.sets)) : 0, total: planTotal(plan), finishedAt: isNum(r.finishedAt) ? r.finishedAt : Date.now() };
  }

  function normRecords(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const x of list) {
      const r = normRecord(x);
      if (r && !seen.has(r.id)) { seen.add(r.id); out.push(r); }
    }
    return out.slice(-MAX_RECORDS);
  }

  function normThread(raw, seed) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.msgs)) return seed;
    const msgs = raw.msgs
      .filter((m) => m && (m.dir === 'in' || m.dir === 'out') && typeof m.text === 'string')
      .map((m) => ({ dir: m.dir, from: typeof m.from === 'string' ? m.from.slice(0, 40) : '', text: m.text.slice(0, 1000), t: isNum(m.t) ? m.t : Date.now() }))
      .slice(-MAX_MSGS);
    const unread = isNum(raw.unread) ? Math.min(99, Math.max(0, Math.floor(raw.unread))) : 0;
    return { name: seed.name, unread, msgs };
  }

  function normalize(raw) {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const s = d;
    s.connected = raw.connected !== false;
    const rs = raw.session;
    if (rs && typeof rs === 'object' && typeof rs.id === 'string' && rs.id.length <= 80 && plans[rs.planId]) {
      const valid = new Set(planSets(plans[rs.planId]).map((x) => x.key));
      const marks = {};
      if (rs.marks && typeof rs.marks === 'object') {
        for (const k of Object.keys(rs.marks)) if (valid.has(k) && rs.marks[k] === true) marks[k] = true;
      }
      s.session = { id: rs.id, planId: rs.planId, startedAt: isNum(rs.startedAt) ? rs.startedAt : Date.now(), marks };
    }
    for (const w of ['phone', 'watch']) {
      const t = raw.timers && raw.timers[w];
      if (!t || typeof t !== 'object') continue;
      if (isNum(t.pausedLeft) && t.pausedLeft >= 0) s.timers[w] = { endAt: null, pausedLeft: t.pausedLeft };
      else if (isNum(t.endAt)) s.timers[w] = { endAt: t.endAt, pausedLeft: null };
    }
    s.queue = normRecords(raw.queue);
    s.phone = normRecords(raw.phone);
    s.synced = isNum(raw.synced) ? Math.max(0, Math.floor(raw.synced)) : 0;
    s.lastSync = isNum(raw.lastSync) ? raw.lastSync : null;
    if (raw.threads && typeof raw.threads === 'object') {
      const seeds = seedThreads();
      for (const id of Object.keys(seeds)) s.threads[id] = normThread(raw.threads[id], seeds[id]);
    }
    return s;
  }

  function load() {
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
    if (!raw) return defaults();
    try { return normalize(JSON.parse(raw)); } catch (e) { return defaults(); }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { announce('Could not save simulation data in this browser.'); }
  }

  /* ---------- Calendar data ---------- */
  const PAST_OFFSETS = [2, 4, 6, 9, 11, 13, 16, 18, 20, 23, 25, 27, 30, 32, 34, 37, 39, 41];
  const FUTURE_OFFSETS = [1, 3, 5, 8, 10, 12, 15, 17, 19, 22, 24, 26, 29, 31, 33, 36, 38, 40];

  function seedEvents() {
    const base = startOfToday();
    const out = [];
    PAST_OFFSETS.forEach((o, i) => {
      const plan = plans[PLAN_IDS[i % 3]];
      out.push({ id: `sample-done-${o}`, date: ds(addDays(base, -o)), status: 'completed', planId: plan.id, name: plan.name, source: 'sample' });
    });
    FUTURE_OFFSETS.forEach((o, i) => {
      const plan = plans[PLAN_IDS[(i + 1) % 3]];
      out.push({ id: `sample-plan-${o}`, date: ds(addDays(base, o)), status: 'planned', planId: plan.id, name: plan.name, source: 'sample' });
    });
    return out;
  }

  function eventsOn(date, seeds) {
    const own = state.phone.filter((r) => r.date === date).map((r) => ({ id: r.id, date: r.date, status: 'completed', planId: r.planId, name: r.name, source: 'watch', sets: r.sets, total: r.total }));
    const all = (seeds || seedEvents()).filter((e) => e.date === date).concat(own);
    return all.sort((a, b) => (a.status === b.status ? 0 : a.status === 'completed' ? -1 : 1));
  }

  /* ---------- Session ---------- */
  const doneCount = () => (state.session ? Object.keys(state.session.marks).length : 0);

  function startPlan(planId) {
    if (state.session && state.session.planId !== planId) return;
    if (!state.session) {
      state.session = { id: `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, planId, startedAt: Date.now(), marks: {} };
      save();
    }
    go('session');
  }

  function finishWorkout() {
    const s = state.session;
    if (!s || doneCount() < 1) return;
    const plan = plans[s.planId];
    const rec = { id: s.id, date: ds(new Date()), planId: plan.id, name: plan.name, sets: doneCount(), total: planTotal(plan), finishedAt: Date.now() };
    state.session = null;
    if (state.connected) {
      if (!state.phone.some((r) => r.id === rec.id)) { state.phone.push(rec); state.synced += 1; }
      state.lastSync = Date.now();
      notice = `${plan.name} saved. It now shows as completed today in the simulated phone calendar.`;
    } else if (!state.queue.some((r) => r.id === rec.id) && !state.phone.some((r) => r.id === rec.id)) {
      state.queue.push(rec);
      notice = `${plan.name} saved on the watch. It waits in the queue until the demo phone reconnects.`;
    }
    save();
    nav = [{ page: 'home' }];
    render();
    announce(notice);
  }

  function discardWorkout() {
    if (!state.session) return;
    const name = plans[state.session.planId].name;
    state.session = null;
    save();
    notice = `${name} discarded. Nothing was saved.`;
    nav = [{ page: 'home' }];
    render();
    announce(notice);
  }

  function syncQueue() {
    let added = 0;
    for (const r of state.queue) {
      if (!state.phone.some((p) => p.id === r.id)) { state.phone.push(r); state.synced += 1; added += 1; }
    }
    state.queue = [];
    if (added) state.lastSync = Date.now();
    return added;
  }

  function setConnected(v) {
    if (state.connected === v) return;
    state.connected = v;
    let synced = 0;
    if (v) synced = syncQueue();
    else if (pending && pending.needsPhone) closeDialog();
    save();
    const top = nav[nav.length - 1].page;
    if (top === 'timer') { normalizeNav(); if (nav[nav.length - 1].page === 'timer') syncTimer(); else render(); }
    else if (top !== 'session' && top !== 'plans') render({ keepScroll: true });
    updateChrome();
    announce(v
      ? `Demo phone connected (simulated).${synced ? ` ${synced} queued workout${synced === 1 ? '' : 's'} synced.` : ''}`
      : 'Demo phone disconnected (simulated). Phone calendar and messages are hidden.');
  }

  /* ---------- Timers ---------- */
  const tStatus = (t, now) => (t.pausedLeft !== null ? 'paused' : t.endAt !== null ? (t.endAt > now ? 'running' : 'done') : 'idle');
  const tLeft = (t, now) => (t.pausedLeft !== null ? t.pausedLeft : t.endAt !== null ? Math.max(0, t.endAt - now) : 0);
  const timerName = (w) => (w === 'phone' ? 'Phone timer' : 'Watch timer');
  const timerOff = (w) => w === 'phone' && !state.connected;

  function timerLine(w) {
    const t = state.timers[w];
    const now = Date.now();
    const st = tStatus(t, now);
    const base = st === 'idle' ? 'Ready' : st === 'done' ? 'Done' : `${st === 'paused' ? 'Paused' : 'Running'} · ${fmtLeft(tLeft(t, now))}`;
    return timerOff(w) ? `${base} · phone offline` : base;
  }

  function timerSummary() {
    const now = Date.now();
    const parts = ['phone', 'watch']
      .filter((w) => tStatus(state.timers[w], now) !== 'idle')
      .map((w) => `${w === 'phone' ? 'Phone' : 'Watch'} ${tStatus(state.timers[w], now) === 'done' ? 'done' : fmtLeft(tLeft(state.timers[w], now))}`);
    return parts.length ? parts.join(' · ') : 'Phone · Watch';
  }

  function syncTimer() {
    if (!timerUI) return;
    const { which, value, status, starts, pause, add, stop } = timerUI;
    const t = state.timers[which];
    const now = Date.now();
    const st = tStatus(t, now);
    const off = timerOff(which);
    setText(value, fmtLeft(tLeft(t, now)));
    if (value.dataset.state !== st) value.dataset.state = st;
    setText(status, (st === 'idle' ? 'Ready' : st === 'done' ? 'Done' : st === 'paused' ? 'Paused' : 'Running')
      + (off ? ' · Demo phone disconnected: phone timer controls are unavailable.' : ''));
    starts.forEach((b) => { b.disabled = off; });
    pause.disabled = off || (st !== 'running' && st !== 'paused');
    setText(pause, st === 'paused' ? 'Resume' : 'Pause');
    add.disabled = off || st === 'idle';
    stop.disabled = off || st === 'idle';
  }

  function timerCommit() { save(); syncTimer(); }
  function timerStart(w, sec) {
    if (timerOff(w)) return;
    state.timers[w] = { endAt: Date.now() + sec * 1000, pausedLeft: null };
    timerCommit();
  }
  function timerPause(w) {
    if (timerOff(w)) return;
    const t = state.timers[w];
    const now = Date.now();
    const st = tStatus(t, now);
    if (st === 'running') state.timers[w] = { endAt: null, pausedLeft: t.endAt - now };
    else if (st === 'paused') state.timers[w] = { endAt: now + t.pausedLeft, pausedLeft: null };
    else return;
    timerCommit();
  }
  function timerAdd(w) {
    if (timerOff(w)) return;
    const t = state.timers[w];
    const now = Date.now();
    const st = tStatus(t, now);
    if (st === 'running') t.endAt += 15000;
    else if (st === 'paused') t.pausedLeft += 15000;
    else if (st === 'done') state.timers[w] = { endAt: now + 15000, pausedLeft: null };
    else return;
    timerCommit();
  }
  function timerStopAsk(w) {
    if (timerOff(w) || tStatus(state.timers[w], Date.now()) === 'idle') return;
    ask({
      title: `Stop ${timerName(w).toLowerCase()}?`,
      message: 'The simulated countdown will be cleared.',
      confirm: 'Stop timer',
      needsPhone: w === 'phone',
      action: () => { state.timers[w] = idleTimer(); timerCommit(); },
    });
  }

  /* ---------- Confirmation dialog ---------- */
  function ask(opts) {
    if (dlg.open) dlg.close();
    pending = opts;
    opener = document.activeElement;
    setText($('confirm-title'), opts.title);
    setText($('confirm-message'), opts.message);
    setText($('confirm-action'), opts.confirm);
    dlg.showModal();
    $('cancel-action').focus();
  }
  function closeDialog() {
    pending = null;
    if (dlg.open) dlg.close();
  }

  /* ---------- Navigation ---------- */
  function normalizeNav() {
    while (nav.length > 1) {
      const top = nav[nav.length - 1];
      const bad = (!state.connected && (top.page === 'chat' || top.page === 'day'))
        || (top.page === 'session' && !state.session)
        || (top.page === 'chat' && !state.threads[top.id]);
      if (!bad) break;
      nav.pop();
    }
  }
  function go(page, params) { notice = ''; nav.push({ page, ...params }); render(); }
  function goHome() { notice = ''; nav = [{ page: 'home' }]; render(); }
  function back() {
    if (nav.length > 1) { notice = ''; nav.pop(); render(); }
  }

  function updateChrome() {
    $('connection-toggle').textContent = state.connected ? 'Disconnect demo phone' : 'Connect demo phone';
    setText($('connection-state'), state.connected ? 'Demo phone: connected (simulated)' : 'Demo phone: disconnected (simulated)');
    $('watch').dataset.connected = String(state.connected);
    $('sim-back').setAttribute('aria-disabled', nav.length > 1 ? 'false' : 'true');
  }

  function render(o = {}) {
    normalizeNav();
    const cur = nav[nav.length - 1];
    const keep = screen.scrollTop;
    timerUI = null;
    screen.dataset.page = cur.page;
    screen.replaceChildren(...PAGES[cur.page](cur).flat(Infinity).filter(Boolean));
    screen.scrollTop = o.keepScroll ? keep : 0;
    if (o.focus) {
      const t = $(o.focus);
      if (t && !t.disabled) t.focus({ preventScroll: true });
    }
    updateChrome();
  }

  /* ---------- Pages ---------- */
  function tile(id, label, sub, onClick, extra, active) {
    return h('button', { id, type: 'button', class: `tile${active ? ' active' : ''}`, on: { click: onClick } },
      h('span', { class: 'tile-main' },
        h('span', { class: 'tile-label', text: label }),
        sub === null || sub === undefined ? null : typeof sub === 'object' ? sub : h('span', { class: 'tile-sub', text: sub })),
      extra);
  }

  function totalUnread() { return Object.values(state.threads).reduce((n, t) => n + t.unread, 0); }

  function pageHome() {
    const sess = state.session;
    const unread = totalUnread();
    const nextPlanned = state.connected
      ? seedEvents().filter((e) => e.status === 'planned').sort((a, b) => (a.date < b.date ? -1 : 1))[0]
      : null;
    return [
      h('h2', { text: 'GymLift' }),
      h('p', { id: 'phone-status', class: 'center muted', text: state.connected ? 'Simulated phone linked to Demo account' : 'Simulated phone disconnected' }),
      notice ? h('p', { id: 'home-notice', class: 'notice ok', text: notice }) : null,
      state.queue.length ? h('p', { id: 'queue-status', class: 'notice', text: `${state.queue.length} finished workout${state.queue.length === 1 ? '' : 's'} waiting for the demo phone.` }) : null,
      h('div', { class: 'stack' },
        tile('go-workouts', 'Workouts', sess ? `Resume ${plans[sess.planId].name} · ${doneCount()}/${planTotal(plans[sess.planId])} sets` : 'Push · Pull · Legs', () => go('plans'), null, !!sess),
        tile('go-calendar', 'Calendar', nextPlanned ? `Next: ${nextPlanned.name} · ${fmtShort(parseDay(nextPlanned.date))}` : 'Phone calendar hidden', () => { calMonth = null; go('calendar'); }),
        tile('go-messages', 'Messages', state.connected ? (unread ? `${unread} unread` : 'Demo threads') : 'Hidden while disconnected', () => go('messages'),
          state.connected && unread ? h('span', { class: 'badge', id: 'unread-badge', 'aria-label': `${unread} unread`, text: String(unread) }) : null),
        tile('go-link', 'Phone link', state.connected ? 'Linked (simulated)' : 'Disconnected', () => go('link')),
        tile('go-rest', 'Rest timer', h('span', { class: 'tile-sub', 'data-timer-summary': '', text: timerSummary() }), () => go('rest'))),
    ];
  }

  function pagePlans() {
    const sess = state.session;
    return [
      h('h2', { text: 'Workouts' }),
      sess ? h('p', { class: 'center muted', text: `Workout in progress: ${plans[sess.planId].name}` }) : h('p', { class: 'center muted', text: 'Sample plans from the demo fixture.' }),
      h('div', { class: 'stack' }, PLAN_IDS.map((id) => {
        const plan = plans[id];
        const mine = sess && sess.planId === id;
        const blocked = sess && !mine;
        const sub = mine
          ? `Resume · ${doneCount()}/${planTotal(plan)} sets`
          : blocked ? `Finish or discard ${plans[sess.planId].name} first`
            : `${plan.slots.length} exercises · ${planTotal(plan)} sets`;
        const b = tile(null, plan.name, sub, () => startPlan(id), null, mine);
        b.setAttribute('data-plan', id);
        b.disabled = !!blocked;
        return b;
      })),
    ];
  }

  function pageSession() {
    const s = state.session;
    const plan = plans[s.planId];
    const total = planTotal(plan);
    const progress = h('p', { id: 'session-progress', class: 'center muted' });
    const hint = h('p', { id: 'finish-hint', class: 'center muted' });
    const finish = h('button', { id: 'finish-workout', type: 'button', class: 'btn primary', text: 'Finish workout', on: { click: () => {
      const n = doneCount();
      if (n < 1) return;
      ask({
        title: `Finish ${plan.name}?`,
        message: `${n} of ${total} sets done. ${state.connected ? 'It will appear as completed today in the simulated phone calendar.' : 'The demo phone is disconnected, so it will wait in the watch queue until reconnect.'}`,
        confirm: 'Finish workout',
        action: finishWorkout,
      });
    } } });
    const discard = h('button', { id: 'discard-workout', type: 'button', class: 'btn danger', text: 'Discard workout', on: { click: () => ask({
      title: `Discard ${plan.name}?`,
      message: 'Progress will be lost and nothing will be saved to the calendar.',
      confirm: 'Discard',
      action: discardWorkout,
    }) } });
    const upd = () => {
      const n = doneCount();
      setText(progress, `${n} of ${total} sets done`);
      finish.disabled = n < 1;
      setText(hint, n < 1 ? 'Mark at least one set to finish.' : '');
    };
    const exercises = plan.slots.map((slot) => h('section', { class: 'exercise' },
      h('h3', { text: slot.name }),
      h('div', { class: 'sets' }, slot.sets.map((st) => {
        const on = !!s.marks[st.key];
        const check = h('span', { class: 'set-check', 'aria-hidden': 'true', text: on ? '✓' : '' });
        const b = h('button', { type: 'button', class: 'set', 'data-set-key': st.key, 'aria-pressed': on ? 'true' : 'false', 'aria-label': `${slot.name}, set ${st.index + 1}, ${fmtSet(st)}` },
          h('span', { class: 'set-no', text: `Set ${st.index + 1}` }),
          h('span', { class: 'set-val', text: fmtSet(st) }),
          check);
        b.addEventListener('click', () => {
          const now = !s.marks[st.key];
          if (now) s.marks[st.key] = true; else delete s.marks[st.key];
          b.setAttribute('aria-pressed', now ? 'true' : 'false');
          setText(check, now ? '✓' : '');
          save();
          upd();
        });
        return b;
      }))));
    upd();
    return [
      h('h2', { id: 'session-title', text: plan.name }),
      progress,
      exercises,
      h('div', { class: 'stack' }, hint, finish, discard),
    ];
  }

  function pageRest() {
    return [
      h('h2', { text: 'Rest timer' }),
      h('p', { class: 'center muted', text: 'Phone and watch timers are independent.' }),
      h('div', { class: 'stack' }, ['phone', 'watch'].map((w) =>
        tile(`timer-${w}`, timerName(w), h('span', { class: 'tile-sub', 'data-timer-live': w, text: timerLine(w) }), () => go('timer', { which: w })))),
    ];
  }

  function pageTimer(cur) {
    const which = cur.which;
    const value = h('p', { id: 'timer-value', class: 'timer-value', text: '0:00' });
    const status = h('p', { id: 'timer-state', class: 'center muted' });
    const mk = (id, text, fn, cls, label) => h('button', { id, type: 'button', class: `btn${cls ? ` ${cls}` : ''}`, text, 'aria-label': label, on: { click: fn } });
    const starts = [60, 90, 120].map((sec) => mk(`timer-start-${sec}`, `${sec} s`, () => timerStart(which, sec), '', `Start ${sec} second timer`));
    const pause = mk('timer-pause', 'Pause', () => timerPause(which));
    const add = mk('timer-add', '+15 s', () => timerAdd(which), '', 'Add 15 seconds');
    const stop = mk('timer-stop', 'Stop', () => timerStopAsk(which), 'danger');
    timerUI = { which, value, status, starts, pause, add, stop };
    syncTimer();
    return [
      h('h2', { id: 'timer-title', text: timerName(which) }),
      value,
      status,
      h('div', { class: 'row' }, starts),
      h('div', { class: 'row' }, pause, add),
      h('div', { class: 'stack' }, stop),
    ];
  }

  function monthShift(delta) { calMonth = { y: calMonth.y, m: calMonth.m + delta }; const d = new Date(calMonth.y, calMonth.m, 1); calMonth = { y: d.getFullYear(), m: d.getMonth() }; }

  function pageCalendar() {
    if (!state.connected) {
      return [
        h('h2', { text: 'Calendar' }),
        h('p', { id: 'calendar-offline', class: 'notice', text: 'The simulated phone calendar is hidden while the demo phone is disconnected. Reconnect to see sample and synced workouts.' }),
        state.queue.length ? h('p', { class: 'notice', text: `${state.queue.length} finished workout${state.queue.length === 1 ? '' : 's'} queued on the watch. They sync when you reconnect.` }) : null,
      ];
    }
    if (!calMonth) { const t = new Date(); calMonth = { y: t.getFullYear(), m: t.getMonth() }; }
    const { y, m } = calMonth;
    const first = new Date(y, m, 1);
    const days = new Date(y, m + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7;
    const today = ds(new Date());
    const seeds = seedEvents();
    const cells = [];
    for (let i = 0; i < lead; i += 1) cells.push(h('span', { 'aria-hidden': 'true' }));
    for (let d = 1; d <= days; d += 1) {
      const date = `${y}-${pad(m + 1)}-${pad(d)}`;
      const evs = eventsOn(date, seeds);
      const statuses = [...new Set(evs.map((e) => e.status))];
      const label = `${fmtShort(new Date(y, m, d))}${evs.length ? `, ${evs.map((e) => `${e.status} ${e.name}`).join(', ')}` : ', no workout'}`;
      cells.push(h('button', { type: 'button', class: 'day', 'data-day': date, 'data-events': statuses.join(' '), 'aria-label': label, 'aria-current': date === today ? 'date' : false, on: { click: () => go('day', { date }) } },
        h('span', { text: String(d) }),
        h('span', { class: 'dots', 'aria-hidden': 'true' }, statuses.map((s) => h('i', { class: `dot ${s}` })))));
    }
    const nav2 = (id, text, label, delta) => h('button', { id, type: 'button', class: 'btn', text, 'aria-label': label, on: { click: () => { monthShift(delta); render({ focus: id }); } } });
    return [
      h('div', { class: 'cal-head' },
        nav2('month-prev', '‹', 'Previous month', -1),
        h('h2', { id: 'calendar-title', 'aria-live': 'polite', text: first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) }),
        nav2('month-next', '›', 'Next month', 1)),
      h('div', { class: 'weekdays', 'aria-hidden': 'true' }, ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => h('span', { text: x }))),
      h('div', { class: 'grid' }, cells),
      h('p', { class: 'legend muted' }, h('span', { class: 'dot completed' }), ' completed ', h('span', { class: 'dot planned' }), ' planned'),
      h('p', { class: 'center muted', text: 'Sample data from the simulated phone calendar.' }),
      h('div', { class: 'stack' }, h('button', { id: 'calendar-today', type: 'button', class: 'btn', text: 'Today', on: { click: () => { calMonth = null; render({ focus: 'calendar-today' }); } } })),
    ];
  }

  function pageDay(cur) {
    const d = parseDay(cur.date);
    const evs = eventsOn(cur.date);
    const step = (id, text, label, delta) => h('button', { id, type: 'button', class: 'btn', text, 'aria-label': label, on: { click: () => {
      const nd = addDays(parseDay(cur.date), delta);
      cur.date = ds(nd);
      calMonth = { y: nd.getFullYear(), m: nd.getMonth() };
      render({ focus: id });
    } } });
    return [
      h('h2', { id: 'day-title', text: fmtLong(d) }),
      h('div', { class: 'row' }, step('day-prev', '‹', 'Previous day', -1), step('day-next', '›', 'Next day', 1)),
      evs.length
        ? evs.map((e) => {
          const plan = plans[e.planId];
          return h('article', { class: 'event', 'data-event-status': e.status },
            h('h3', { class: 'event-name', text: e.name }),
            h('p', { class: 'event-status', text: e.status === 'completed' ? 'Completed' : 'Planned' }),
            h('p', { class: 'muted', text: e.source === 'watch' ? `Finished on this watch · ${e.sets}/${e.total} sets · synced to demo phone` : 'Sample entry from the simulated phone calendar' }),
            h('ul', null, plan.slots.map((s) => h('li', { text: `${s.name} · ${s.sets.length} sets` }))));
        })
        : h('p', { id: 'day-empty', class: 'notice', text: 'No workout on this day in the sample calendar.' }),
    ];
  }

  function pageMessages() {
    if (!state.connected) {
      return [
        h('h2', { text: 'Messages' }),
        h('p', { id: 'messages-offline', class: 'notice', text: 'Private conversations are hidden while the demo phone is disconnected. Reconnect to see the sample threads.' }),
      ];
    }
    const ids = Object.keys(state.threads).sort((a, b) => lastT(state.threads[b]) - lastT(state.threads[a]));
    return [
      h('h2', { text: 'Messages' }),
      h('p', { class: 'center muted', text: 'Fictional sample threads. Nothing is sent.' }),
      h('div', { class: 'stack' }, ids.map((id) => {
        const th = state.threads[id];
        const last = th.msgs[th.msgs.length - 1];
        const b = tile(null, th.name, last ? last.text : 'No messages', () => {
          th.unread = 0;
          save();
          go('chat', { id });
        }, th.unread ? h('span', { class: 'badge', 'aria-label': `${th.unread} unread`, text: String(th.unread) }) : null);
        b.setAttribute('data-chat-id', id);
        b.querySelector('.tile-sub').style.cssText = 'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden';
        return b;
      })),
    ];
  }
  const lastT = (th) => (th.msgs.length ? th.msgs[th.msgs.length - 1].t : 0);

  function bubble(th, m) {
    const out = m.dir === 'out';
    return h('li', { class: 'bubble', 'data-direction': out ? 'outgoing' : 'incoming' },
      h('span', { class: 'from', text: out ? 'You · demo reply, not sent' : (m.from || th.name) }),
      h('span', { class: 'text', text: m.text }),
      h('span', { class: 'time', text: fmtTime(m.t) }));
  }

  function askReply(id, text, custom) {
    const clean = text.trim().slice(0, MAX_REPLY);
    if (!state.connected || !clean) return;
    ask({
      title: 'Add demo reply?',
      message: `“${clean}”\n\nThis only adds a bubble to the simulated chat. Demo reply; not sent to anyone.`,
      confirm: 'Add demo reply',
      needsPhone: true,
      action: () => addReply(id, clean, custom),
    });
  }

  function addReply(id, text, custom) {
    const th = state.threads[id];
    if (!state.connected || !th) return;
    const msg = { dir: 'out', from: 'You', text, t: Date.now() };
    th.msgs.push(msg);
    if (th.msgs.length > MAX_MSGS) th.msgs.splice(0, th.msgs.length - MAX_MSGS);
    save();
    const top = nav[nav.length - 1];
    const list = $('bubbles');
    if (top.page === 'chat' && top.id === id && list) {
      const node = bubble(th, msg);
      list.append(node);
      const ta = $('reply-text');
      if (custom && ta && ta.value.trim().slice(0, MAX_REPLY) === text) {
        ta.value = '';
        ta.dispatchEvent(new Event('input'));
      }
      node.scrollIntoView({ block: 'nearest' });
    }
    announce('Demo reply added to the simulated chat. Not sent to anyone.');
  }

  function pageChat(cur) {
    const id = cur.id;
    const th = state.threads[id];
    const list = h('ul', { id: 'bubbles', class: 'bubbles', 'aria-label': `Conversation with ${th.name}` }, th.msgs.map((m) => bubble(th, m)));
    const ta = h('textarea', { id: 'reply-text', maxlength: String(MAX_REPLY), rows: '2', placeholder: 'Type a demo reply', 'aria-label': 'Custom demo reply' });
    const send = h('button', { id: 'send-reply', type: 'button', class: 'btn primary', text: 'Send demo reply', disabled: true, on: { click: () => askReply(id, ta.value, true) } });
    ta.addEventListener('input', () => { send.disabled = !state.connected || !ta.value.trim(); });
    return [
      h('h2', { id: 'chat-title', text: th.name }),
      list,
      h('div', { class: 'reply' },
        h('p', { class: 'center muted', text: 'Demo reply · not sent to anyone' }),
        h('div', { class: 'stack' }, QUICK_REPLIES.map((q) => h('button', { type: 'button', class: 'btn', 'data-quick-reply': q, text: q, on: { click: () => askReply(id, q, false) } }))),
        ta,
        send),
    ];
  }

  function pageLink() {
    const on = state.connected;
    const n = state.queue.length;
    const previewUnlink = (ev) => ask({
      title: 'Unlink watch?',
      message: 'Calendar and messages will stop. Link again from your phone.'
        + (n > 0 ? `\n\nUnlinking deletes ${n === 1 ? 'this 1 pending workout' : `these ${n} pending workouts`} from this watch. Cancel to keep ${n === 1 ? 'it' : 'them'}.` : '')
        + '\n\nSimulation only: nothing is unlinked or deleted.',
      confirm: 'Preview unlink',
      action: () => { notice = 'Simulation only: no watch was unlinked.'; render(); announce(notice); },
    });
    return [
      h('p', { class: 'center muted', text: 'Phone link' }),
      h('h2', { id: 'link-status', text: on ? 'Phone connected' : 'Phone unavailable' }),
      n > 0 ? h('p', { class: 'notice', text: `${n} workout${n === 1 ? '' : 's'} not yet imported into phone history` }) : null,
      h('p', { class: 'center muted', text: on ? 'Your phone is available now.' : 'Saved work stays on this watch.' }),
      notice ? h('p', { class: 'notice ok', text: notice }) : null,
      h('details', { class: 'help' },
        h('summary', { class: 'btn', text: 'Help & unlink' }),
        h('p', { class: 'muted', text: 'On your paired phone, open Gym-Lift → Settings → Watch. Approve this watch to share workouts and calendar. This screen does not grant consent.' }),
        h('button', { type: 'button', class: 'btn danger', id: 'preview-unlink', text: 'Unlink watch (preview)', on: { click: previewUnlink } })),
    ];
  }


  const PAGES = { home: pageHome, plans: pagePlans, session: pageSession, rest: pageRest, timer: pageTimer, calendar: pageCalendar, day: pageDay, messages: pageMessages, chat: pageChat, link: pageLink };

  /* ---------- Clock ---------- */
  function tick() {
    setText($('watch-clock'), fmtTime(Date.now()));
    screen.querySelectorAll('[data-timer-live]').forEach((el) => setText(el, timerLine(el.getAttribute('data-timer-live'))));
    const sum = screen.querySelector('[data-timer-summary]');
    if (sum) setText(sum, timerSummary());
    syncTimer();
  }

  /* ---------- Wiring ---------- */
  function isEditing(el) {
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
  }

  function bind() {
    $('sim-home').addEventListener('click', goHome);
    $('sim-back').addEventListener('click', back);
    $('connection-toggle').addEventListener('click', () => setConnected(!state.connected));
    $('scroll-up').addEventListener('click', () => screen.scrollBy({ top: -Math.round(screen.clientHeight * 0.6) }));
    $('scroll-down').addEventListener('click', () => screen.scrollBy({ top: Math.round(screen.clientHeight * 0.6) }));
    $('reset-demo').addEventListener('click', () => ask({
      title: 'Reset demo data?',
      message: 'This removes the saved simulation (workout, calendar entries, messages, timers) from this browser. Nothing else is touched.',
      confirm: 'Reset demo',
      action: () => {
        try { localStorage.removeItem(KEY); } catch (e) { /* storage unavailable */ }
        state = defaults();
        nav = [{ page: 'home' }];
        calMonth = null;
        notice = 'Demo data reset.';
        render();
        announce('Demo data reset.');
      },
    }));

    $('confirm-action').addEventListener('click', () => {
      const p = pending;
      pending = null;
      dlg.close();
      if (p && (!p.needsPhone || state.connected)) p.action();
    });
    $('cancel-action').addEventListener('click', closeDialog);
    dlg.addEventListener('close', () => {
      pending = null;
      const o = opener;
      opener = null;
      if (o && o.isConnected && !o.disabled) o.focus({ preventScroll: true });
      else screen.focus({ preventScroll: true });
    });

    document.addEventListener('keydown', (e) => {
      if (dlg.open || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape') {
        if (isEditing(e.target) && e.target.value) { e.target.blur(); return; }
        e.preventDefault();
        back();
        return;
      }
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : e.key === 'PageDown' ? 3 : e.key === 'PageUp' ? -3 : 0;
      if (!step || isEditing(e.target)) return;
      e.preventDefault();
      const unit = Math.abs(step) === 1 ? screen.clientHeight * 0.25 : screen.clientHeight * 0.25 * 3;
      screen.scrollBy({ top: Math.sign(step) * Math.round(unit) });
    });

    window.addEventListener('storage', (e) => {
      if (e.key !== KEY && e.key !== null) return;
      closeDialog();
      state = load();
      render({ keepScroll: true });
    });
  }

  async function boot() {
    try {
      const res = await fetch('demo-default-workouts.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      plans = buildPlans(await res.json());
    } catch (e) {
      screen.replaceChildren(h('p', { id: 'fixture-error', class: 'notice', text: 'Demo workouts could not be loaded. Reload the page to try again.' }));
      document.body.dataset.ready = 'error';
      return;
    }
    state = load();
    bind();
    render();
    tick();
    setInterval(tick, 250);
    document.body.dataset.ready = 'true';
  }

  boot();
})();
