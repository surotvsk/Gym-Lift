/* GymQuest — vývojárske varianty UI (iba localhost; načíta ich script.js cez devUiApply(), nie sú súčasťou aplikácie).
   ?ui=body:b,icons:on,home:dense,controls:seg  (uložené v localStorage gq_dev_ui; ?ui=menu = len prepínač; ?ui=0 = reset)
   body     a = Dlaždice | b = Zoznam v štýle Zdravie | c = Mapa tela na body-anatomy.webp
   icons    on = jednofarebné SVG ikony namiesto emoji (DOM dekorácia, vratná)
   home     dense = hustejšia obrazovka Dnes (len CSS)
   controls seg = segmentové prepínače + jeden súhrnný riadok namiesto kariet (len CSS)
   Všetko tu používa len verejné globály aplikácie (measureSeries, bodyLatestInfo, openMeasureModal, …). */
(function () {
  'use strict';
  if (window.GQ_DEV_UI) return;

  const KEY = 'gq_dev_ui';
  const POS_KEY = 'gq_dev_ui_pos';

  /* ---------- Texty (všetkých 6 jazykov) ---------- */
  const TEXT = {
    sk: {
      'dvx.title': 'Varianty UI', 'dvx.body': 'Rozloženie Tela', 'dvx.icons': 'Ikony', 'dvx.home': 'Obrazovka Dnes', 'dvx.controls': 'Ovládacie prvky',
      'dvx.off': 'Vyp.', 'dvx.bodyA': 'Dlaždice', 'dvx.bodyB': 'Zoznam', 'dvx.bodyC': 'Mapa', 'dvx.iconsOn': 'Čiarové', 'dvx.homeDense': 'Husté', 'dvx.ctlSeg': 'Pokojné',
      'dvx.allOff': 'Všetko vypnúť', 'dvx.remove': 'Skryť tlačidlo', 'dvx.move': 'Presunúť', 'dvx.note': 'Lokálny náhľad. Reset: ?ui=0',
      'dvx.tabOverview': 'Prehľad', 'dvx.tabTrends': 'Trendy', 'dvx.tabLog': 'Záznam',
      'dvx.historyOf': 'História: {name}', 'dvx.hist': 'História', 'dvx.compare': 'Porovnať', 'dvx.tools': 'Nástroje', 'dvx.allHist': 'Celá história',
      'dvx.noValue': 'Zatiaľ bez hodnoty', 'dvx.prev': 'Predchádzajúca miera', 'dvx.next': 'Ďalšia miera', 'dvx.update': 'Aktualizovať', 'dvx.overall': 'Celkovo',
      'dvx.mapHint': 'Pohľad spredu: ľavá strana obrázka je tvoja pravá strana.', 'dvx.mapAria': 'Mapa tela s ťukateľnými bodmi mier',
    },
    en: {
      'dvx.title': 'UI variants', 'dvx.body': 'Body layout', 'dvx.icons': 'Icons', 'dvx.home': 'Today screen', 'dvx.controls': 'Controls',
      'dvx.off': 'Off', 'dvx.bodyA': 'Tiles', 'dvx.bodyB': 'List', 'dvx.bodyC': 'Map', 'dvx.iconsOn': 'Line', 'dvx.homeDense': 'Dense', 'dvx.ctlSeg': 'Calm',
      'dvx.allOff': 'All off', 'dvx.remove': 'Hide button', 'dvx.move': 'Move', 'dvx.note': 'Local preview. Reset: ?ui=0',
      'dvx.tabOverview': 'Overview', 'dvx.tabTrends': 'Trends', 'dvx.tabLog': 'Log',
      'dvx.historyOf': '{name} history', 'dvx.hist': 'History', 'dvx.compare': 'Compare', 'dvx.tools': 'Tools', 'dvx.allHist': 'All history',
      'dvx.noValue': 'No value yet', 'dvx.prev': 'Previous measure', 'dvx.next': 'Next measure', 'dvx.update': 'Update', 'dvx.overall': 'Overall',
      'dvx.mapHint': 'Front view: the left of the picture is your right side.', 'dvx.mapAria': 'Body map with tappable measurement points',
    },
    es: {
      'dvx.title': 'Variantes de UI', 'dvx.body': 'Diseño de Cuerpo', 'dvx.icons': 'Iconos', 'dvx.home': 'Pantalla Hoy', 'dvx.controls': 'Controles',
      'dvx.off': 'No', 'dvx.bodyA': 'Tarjetas', 'dvx.bodyB': 'Lista', 'dvx.bodyC': 'Mapa', 'dvx.iconsOn': 'Línea', 'dvx.homeDense': 'Denso', 'dvx.ctlSeg': 'Sereno',
      'dvx.allOff': 'Todo apagado', 'dvx.remove': 'Ocultar botón', 'dvx.move': 'Mover', 'dvx.note': 'Vista local. Restablecer: ?ui=0',
      'dvx.tabOverview': 'Resumen', 'dvx.tabTrends': 'Tendencias', 'dvx.tabLog': 'Registro',
      'dvx.historyOf': 'Historial: {name}', 'dvx.hist': 'Historial', 'dvx.compare': 'Comparar', 'dvx.tools': 'Herramientas', 'dvx.allHist': 'Todo el historial',
      'dvx.noValue': 'Aún sin valor', 'dvx.prev': 'Medida anterior', 'dvx.next': 'Medida siguiente', 'dvx.update': 'Actualizar', 'dvx.overall': 'General',
      'dvx.mapHint': 'Vista frontal: la izquierda de la imagen es tu lado derecho.', 'dvx.mapAria': 'Mapa del cuerpo con puntos de medida tocables',
    },
    'pt-BR': {
      'dvx.title': 'Variantes de UI', 'dvx.body': 'Layout de Corpo', 'dvx.icons': 'Ícones', 'dvx.home': 'Tela Hoje', 'dvx.controls': 'Controles',
      'dvx.off': 'Não', 'dvx.bodyA': 'Cartões', 'dvx.bodyB': 'Lista', 'dvx.bodyC': 'Mapa', 'dvx.iconsOn': 'Linha', 'dvx.homeDense': 'Denso', 'dvx.ctlSeg': 'Calmo',
      'dvx.allOff': 'Desligar tudo', 'dvx.remove': 'Ocultar botão', 'dvx.move': 'Mover', 'dvx.note': 'Prévia local. Redefinir: ?ui=0',
      'dvx.tabOverview': 'Resumo', 'dvx.tabTrends': 'Tendências', 'dvx.tabLog': 'Registro',
      'dvx.historyOf': 'Histórico: {name}', 'dvx.hist': 'Histórico', 'dvx.compare': 'Comparar', 'dvx.tools': 'Ferramentas', 'dvx.allHist': 'Todo o histórico',
      'dvx.noValue': 'Ainda sem valor', 'dvx.prev': 'Medida anterior', 'dvx.next': 'Próxima medida', 'dvx.update': 'Atualizar', 'dvx.overall': 'Geral',
      'dvx.mapHint': 'Vista frontal: a esquerda da imagem é o seu lado direito.', 'dvx.mapAria': 'Mapa do corpo com pontos de medida tocáveis',
    },
    fr: {
      'dvx.title': 'Variantes d’interface', 'dvx.body': 'Mise en page Corps', 'dvx.icons': 'Icônes', 'dvx.home': 'Écran Aujourd’hui', 'dvx.controls': 'Commandes',
      'dvx.off': 'Non', 'dvx.bodyA': 'Tuiles', 'dvx.bodyB': 'Liste', 'dvx.bodyC': 'Carte', 'dvx.iconsOn': 'Filaires', 'dvx.homeDense': 'Dense', 'dvx.ctlSeg': 'Épuré',
      'dvx.allOff': 'Tout désactiver', 'dvx.remove': 'Masquer le bouton', 'dvx.move': 'Déplacer', 'dvx.note': 'Aperçu local. Réinitialiser : ?ui=0',
      'dvx.tabOverview': 'Aperçu', 'dvx.tabTrends': 'Tendances', 'dvx.tabLog': 'Journal',
      'dvx.historyOf': 'Historique : {name}', 'dvx.hist': 'Historique', 'dvx.compare': 'Comparer', 'dvx.tools': 'Outils', 'dvx.allHist': 'Tout l’historique',
      'dvx.noValue': 'Pas encore de valeur', 'dvx.prev': 'Mesure précédente', 'dvx.next': 'Mesure suivante', 'dvx.update': 'Mettre à jour', 'dvx.overall': 'Global',
      'dvx.mapHint': 'Vue de face : la gauche de l’image est votre côté droit.', 'dvx.mapAria': 'Carte du corps avec points de mesure cliquables',
    },
    ar: {
      'dvx.title': 'متغيرات الواجهة', 'dvx.body': 'تخطيط الجسم', 'dvx.icons': 'الأيقونات', 'dvx.home': 'شاشة اليوم', 'dvx.controls': 'عناصر التحكم',
      'dvx.off': 'إيقاف', 'dvx.bodyA': 'بطاقات', 'dvx.bodyB': 'قائمة', 'dvx.bodyC': 'خريطة', 'dvx.iconsOn': 'خطية', 'dvx.homeDense': 'مضغوط', 'dvx.ctlSeg': 'هادئ',
      'dvx.allOff': 'إيقاف الكل', 'dvx.remove': 'إخفاء الزر', 'dvx.move': 'نقل', 'dvx.note': 'معاينة محلية. إعادة الضبط: ?ui=0',
      'dvx.tabOverview': 'نظرة عامة', 'dvx.tabTrends': 'الاتجاهات', 'dvx.tabLog': 'السجل',
      'dvx.historyOf': 'السجل: {name}', 'dvx.hist': 'السجل', 'dvx.compare': 'مقارنة', 'dvx.tools': 'الأدوات', 'dvx.allHist': 'كل السجل',
      'dvx.noValue': 'لا توجد قيمة بعد', 'dvx.prev': 'القياس السابق', 'dvx.next': 'القياس التالي', 'dvx.update': 'تحديث', 'dvx.overall': 'عام',
      'dvx.mapHint': 'منظر أمامي: يسار الصورة هو جانبك الأيمن.', 'dvx.mapAria': 'خريطة الجسم بنقاط قياس قابلة للنقر',
    },
  };
  for (const lang of Object.keys(TEXT)) Object.assign(I18N[lang] || (I18N[lang] = {}), TEXT[lang]);

  /* ---------- Výber (localStorage gq_dev_ui) ---------- */
  const OFF = { body: '0', icons: '0', home: '0', controls: '0' };
  function readSpec() {
    const c = Object.assign({}, OFF);
    let v = '';
    try { v = localStorage.getItem(KEY) || ''; } catch (e) { /* nič */ }
    for (const tok of v.split(',')) {
      if (!tok) continue;
      const i = tok.indexOf(':');
      const k = i < 0 ? tok : tok.slice(0, i), val = i < 0 ? '' : tok.slice(i + 1);
      if (i < 0) { if (/^[abc]$/.test(k)) c.body = k; continue; }   // ?ui=b = body:b
      if (k === 'body' && /^[abc]$/.test(val)) c.body = val;
      else if (k === 'icons' && val === 'on') c.icons = 'on';
      else if (k === 'home' && val === 'dense') c.home = 'dense';
      else if (k === 'controls' && val === 'seg') c.controls = 'seg';
    }
    return c;
  }
  function writeSpec(c) {
    const parts = [];
    if (c.body !== '0') parts.push('body:' + c.body);
    if (c.icons !== '0') parts.push('icons:' + c.icons);
    if (c.home !== '0') parts.push('home:' + c.home);
    if (c.controls !== '0') parts.push('controls:' + c.controls);
    try { localStorage.setItem(KEY, parts.length ? parts.join(',') : 'menu'); } catch (e) { /* nič */ }
  }

  /* ---------- Pomocníci ---------- */
  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function button(cls, label, text) {
    const b = h('button', cls, text);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    return b;
  }
  function reducedMotion() { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  function reveal(el) { if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }); }
  const bodyView = () => document.getElementById('subview-body');

  /* ===================== Telo: spoločné ===================== */
  const hasData = (f) => measureSeries(f).length > 0;
  const allFields = () => BODY_GROUPS.reduce((a, g) => a.concat(g.fields), []);
  let sel = null;          // vybraná miera (aj bez dát)
  let seg = 'overview';    // variant B: overview | trends | log

  function selected() {
    const all = allFields();
    if (!sel || all.indexOf(sel) < 0) sel = all.indexOf(chartField) >= 0 ? chartField : (all.find(hasData) || all[0]);
    return sel;
  }
  function rerender() { renderVariant(readSpec().body); }
  function pick(field) {
    sel = field;
    if (hasData(field)) { chartField = field; renderBodyChart(); }
    rerender();
  }
  function metaOf(field) { return measureMeta(field); }

  /* Hodnota s malou jednotkou: <span class="gqb-v">84.8 <small>kg</small></span> */
  function valueEl(meta, value, cls) {
    const v = h('span', cls || 'gqb-v');
    v.appendChild(document.createTextNode(formatMeasure(value, meta.kind)));
    v.appendChild(h('small', '', ' ' + measureUnit(meta.kind)));
    return v;
  }
  function signed(diff) { return (diff > 0 ? '+' : (diff < 0 ? '−' : '±')) + Math.abs(diff).toFixed(1); }

  /* Zmena za posledných ~60 dní ("−3.2 kg vs 24 Oct"), inak oproti predošlému záznamu. */
  function changeText(field, days) {
    const meta = metaOf(field), s = measureSeries(field);
    if (s.length < 2) return '';
    const last = s[s.length - 1], cut = chartDayNum(last.date) - days;
    let from = s.find((p) => chartDayNum(p.date) >= cut);
    if (!from || from === last) from = s[s.length - 2];
    const diff = Math.round((measureToDisplay(last.value, meta.kind) - measureToDisplay(from.value, meta.kind)) * 10) / 10;
    return t('body.vsDate', { delta: signed(diff) + ' ' + measureUnit(meta.kind), date: bodyShortDate(from.date) });
  }

  function spark(field) {
    const meta = metaOf(field), s = measureSeries(field).slice(-14);
    if (s.length < 2) return null;
    const v = s.map((p) => measureToDisplay(p.value, meta.kind));
    const lo = Math.min.apply(null, v), hi = Math.max.apply(null, v), span = (hi - lo) || 1;
    const W = 120, H = 40;
    const d = v.map((x, i) => (i ? 'L' : 'M') + (i * W / (v.length - 1)).toFixed(1) + ' ' + (H - 4 - ((x - lo) / span) * (H - 8)).toFixed(1)).join(' ');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'gqb-spark');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
    return svg;
  }

  /* Dlaždica miery (A) */
  function tile(field, wide) {
    const meta = metaOf(field), info = bodyLatestInfo(meta);
    const b = button('gqb-tile' + (wide ? ' wide' : '') + (selected() === field ? ' on' : ''));
    b.dataset.field = field;
    b.setAttribute('aria-pressed', selected() === field ? 'true' : 'false');
    b.appendChild(h('span', 'gqb-k', t(meta.key)));
    if (info) b.appendChild(valueEl(meta, info.last.value));
    else b.appendChild(h('span', 'gqb-v', '—'));
    b.appendChild(h('span', 'gqb-d', info ? (info.delta || bodyShortDate(info.last.date)) : ''));
    b.addEventListener('click', () => { pick(field); reveal(document.getElementById('body-chart-card')); });
    return b;
  }
  function half(field) {
    const meta = metaOf(field), info = bodyLatestInfo(meta);
    const b = button('gqb-half' + (selected() === field ? ' on' : ''));
    b.dataset.field = field;
    b.setAttribute('aria-pressed', selected() === field ? 'true' : 'false');
    b.appendChild(h('span', 'gqb-side', t(field.indexOf('Left') > 0 ? 'unilateral.left' : 'unilateral.right')));
    if (info) b.appendChild(valueEl(meta, info.last.value));
    else b.appendChild(h('span', 'gqb-v', '—'));
    b.appendChild(h('span', 'gqb-d', info ? (info.delta || bodyShortDate(info.last.date)) : ''));
    b.addEventListener('click', () => { pick(field); reveal(document.getElementById('body-chart-card')); });
    return b;
  }
  function pairTile(g) {
    const box = h('div', 'gqb-tile gqb-pair');
    box.appendChild(h('span', 'gqb-k', t(g.key)));
    const row = h('div', 'gqb-halves');
    g.fields.forEach((f) => row.appendChild(half(f)));
    box.appendChild(row);
    return box;
  }

  /* Záznamy jednej miery (A, C, B/Trendy): dátum, hodnota, zmena oproti staršiemu, upraviť / zmazať. */
  function metricLog(field) {
    const meta = metaOf(field);
    const box = h('section', 'gqb-log');
    box.appendChild(h('h3', 'gqb-log-title', t('dvx.historyOf', { name: t(meta.key) })));
    const rows = sortedMeasurements().filter((m) => m[field] !== null && m[field] !== undefined).reverse();
    if (!rows.length) {
      box.appendChild(h('p', 'gqb-empty', t('dvx.noValue')));
      return box;
    }
    rows.slice(0, 6).forEach((m, i) => {
      const r = h('div', 'gqb-log-row');
      const older = rows[i + 1];
      const main = h('span', 'gqb-log-main');
      const top = h('span', 'gqb-log-top');
      top.appendChild(valueEl(meta, m[field], 'gqb-log-v'));
      if (older) {
        const diff = Math.round((measureToDisplay(m[field], meta.kind) - measureToDisplay(older[field], meta.kind)) * 10) / 10;
        top.appendChild(h('span', 'gqb-log-d', signed(diff)));
      }
      main.append(top, h('span', 'gqb-log-when', bodyShortDate(m.date)));
      const acts = h('span', 'gqb-log-acts');
      acts.append(
        bodyIconButton('edit', 'btn-icon-sm', t('body.editTitle'), () => openMeasureModal(m.id)),
        bodyIconButton('trash', 'btn-icon-sm btn-icon-danger', t('body.deleteTitle'), () => requestDeleteMeasurement(m.id)),
      );
      r.append(main, acts);
      box.appendChild(r);
    });
    if (rows.length > 6) {
      const more = button('gqb-link', '', t('dvx.allHist'));
      more.addEventListener('click', () => { const v = bodyView(); if (v) { v.dataset.gqbHist = '1'; rerender(); reveal(document.querySelector('.gqb-histcard')); } });
      box.appendChild(more);
    }
    return box;
  }

  /* Riadok akcií: História / Porovnať / Nástroje (otvoria pôvodné karty). */
  function actions() {
    const view = bodyView();
    const row = h('div', 'gqb-actions');
    const histOpen = view && view.dataset.gqbHist === '1';
    const hist = button('gqb-act', '', t('dvx.hist'));
    hist.setAttribute('aria-expanded', histOpen ? 'true' : 'false');
    hist.addEventListener('click', () => {
      view.dataset.gqbHist = histOpen ? '0' : '1';
      rerender();
      if (!histOpen) reveal(document.querySelector('.gqb-histcard'));
    });
    row.appendChild(hist);
    const fold = (key, id, label) => {
      const card = document.getElementById(id);
      if (!card || card.hidden) return;
      const on = view.dataset[key] === '1';
      const b = button('gqb-act', '', t(label));
      b.setAttribute('aria-expanded', on ? 'true' : 'false');
      b.addEventListener('click', () => {
        view.dataset[key] = on ? '0' : '1';
        if (!on) card.open = true;
        rerender();
        if (!on) reveal(card);
      });
      row.appendChild(b);
    };
    fold('gqbCmp', 'body-compare-card', 'dvx.compare');
    fold('gqbTools', 'body-tools', 'dvx.tools');
    return row;
  }

  function emptyState() {
    const box = h('div', 'gqb-emptybox');
    box.appendChild(h('p', 'gqb-empty', t('body.empty')));
    return box;
  }
  const anyData = () => MEASURE_META.some((m) => hasData(m.field));

  /* ---------- A: Dlaždice ---------- */
  const SINGLE_ORDER = ['waistCm', 'bodyFatPct', 'chestCm', 'hipCm', 'neckCm'];
  function renderA(top, bottom) {
    if (!anyData()) { top.appendChild(emptyState()); return; }
    const heroField = hasData('weightKg') ? 'weightKg' : allFields().find(hasData);
    const meta = metaOf(heroField), info = bodyLatestInfo(meta);
    const hero = button('gqb-hero' + (selected() === heroField ? ' on' : ''));
    hero.dataset.field = heroField;
    hero.setAttribute('aria-pressed', selected() === heroField ? 'true' : 'false');
    const left = h('span', 'gqb-hero-main');
    left.appendChild(h('span', 'gqb-k', t(meta.key)));
    left.appendChild(valueEl(meta, info.last.value, 'gqb-hero-v'));
    left.appendChild(h('span', 'gqb-d', changeText(heroField, 60) || bodyShortDate(info.last.date)));
    hero.appendChild(left);
    const sp = spark(heroField);
    if (sp) hero.appendChild(sp);
    hero.addEventListener('click', () => { pick(heroField); reveal(document.getElementById('body-chart-card')); });
    top.appendChild(hero);

    const grid = h('div', 'gqb-grid');
    const singles = SINGLE_ORDER.filter((f) => f !== heroField && hasData(f));
    singles.forEach((f, i) => grid.appendChild(tile(f, singles.length % 2 === 1 && i === singles.length - 1)));
    BODY_GROUPS.filter((g) => g.pair && g.fields.some(hasData)).forEach((g) => grid.appendChild(pairTile(g)));
    top.appendChild(grid);

    bottom.appendChild(metricLog(selected()));
    bottom.appendChild(actions());
  }

  /* ---------- B: Zoznam v štýle Zdravie ---------- */
  function segmented() {
    const box = h('div', 'gqb-seg');
    box.setAttribute('role', 'group');
    [['overview', 'dvx.tabOverview'], ['trends', 'dvx.tabTrends'], ['log', 'dvx.tabLog']].forEach(([id, key]) => {
      const b = button('gqb-seg-btn' + (seg === id ? ' on' : ''), '', t(key));
      b.dataset.seg = id;
      b.setAttribute('aria-pressed', seg === id ? 'true' : 'false');
      b.addEventListener('click', () => { seg = id; rerender(); });
      box.appendChild(b);
    });
    return box;
  }
  function listRow(field) {
    const meta = metaOf(field), info = bodyLatestInfo(meta);
    const b = button('gqb-row');
    b.dataset.field = field;
    const left = h('span', 'gqb-row-main');
    left.appendChild(h('span', 'gqb-row-name', t(meta.key)));
    left.appendChild(h('span', 'gqb-row-sub', info ? bodyShortDate(info.last.date) + (info.delta ? ' · ' + info.delta : '') : t('dvx.noValue')));
    b.appendChild(left);
    if (info) b.appendChild(valueEl(meta, info.last.value, 'gqb-row-v'));
    const chev = h('span', 'gqb-chev');
    chev.innerHTML = bentoIcon('chevron');
    b.appendChild(chev);
    b.addEventListener('click', () => { sel = field; seg = 'trends'; if (hasData(field)) { chartField = field; renderBodyChart(); } rerender(); reveal(document.getElementById('gq-dev-top')); });
    return b;
  }
  function listPair(g) {
    const row = h('div', 'gqb-row gqb-row-pair');
    g.fields.forEach((f) => {
      const meta = metaOf(f), info = bodyLatestInfo(meta);
      const b = button('gqb-cell');
      b.dataset.field = f;
      b.appendChild(h('span', 'gqb-row-sub', t(f.indexOf('Left') > 0 ? 'unilateral.left' : 'unilateral.right') + (info ? ' · ' + bodyShortDate(info.last.date) : '')));
      if (info) b.appendChild(valueEl(meta, info.last.value, 'gqb-row-v')); else b.appendChild(h('span', 'gqb-row-v', '—'));
      b.addEventListener('click', () => { sel = f; seg = 'trends'; if (hasData(f)) { chartField = f; renderBodyChart(); } rerender(); reveal(document.getElementById('gq-dev-top')); });
      row.appendChild(b);
    });
    return row;
  }
  function renderB(top, bottom) {
    const view = bodyView();
    view.dataset.gqbSeg = seg;
    top.appendChild(segmented());
    if (!anyData()) { top.appendChild(emptyState()); return; }
    if (seg === 'overview') {
      BODY_GROUPS.forEach((g) => {
        if (!g.fields.some(hasData)) return;
        const sec = h('section', 'gqb-group');
        sec.appendChild(h('h4', 'gqb-group-title', t(g.key)));
        const list = h('div', 'gqb-list');
        if (g.pair) list.appendChild(listPair(g));
        else g.fields.filter(hasData).forEach((f) => list.appendChild(listRow(f)));
        sec.appendChild(list);
        top.appendChild(sec);
      });
    } else if (seg === 'trends') {
      bottom.appendChild(metricLog(selected()));
    }
  }

  /* ---------- C: Mapa tela na body-anatomy.webp (572 × 1024) ----------
     Fotografia je spredu: jej ľavá strana je pravá strana človeka. Súradnice sú v pixeloch fotografie. */
  const SPOTS = {
    neckCm: { x: 274, y: 158, tag: 'r', line: [232, 316] },
    chestCm: { x: 274, y: 232, tag: 'r', line: [172, 376] },
    waistCm: { x: 274, y: 350, tag: 'r', line: [196, 352] },
    hipCm: { x: 274, y: 470, tag: 'r', line: [176, 372] },
    armRightCm: { x: 150, y: 285, tag: 'l' },
    armLeftCm: { x: 398, y: 285, tag: 'r' },
    thighRightCm: { x: 200, y: 545, tag: 'l' },
    thighLeftCm: { x: 348, y: 545, tag: 'r' },
  };
  function stepSel(dir) {
    const all = allFields();
    const i = all.indexOf(selected());
    pick(all[(i + dir + all.length) % all.length]);
  }
  function renderC(top, bottom) {
    if (!anyData()) { top.appendChild(emptyState()); return; }
    const f = selected();

    const overall = h('div', 'gqc-overall');
    ['weightKg', 'bodyFatPct'].filter(hasData).forEach((fld) => {
      const meta = metaOf(fld), info = bodyLatestInfo(meta);
      const b = button('gqc-chip' + (f === fld ? ' on' : ''));
      b.dataset.field = fld;
      b.setAttribute('aria-pressed', f === fld ? 'true' : 'false');
      b.appendChild(h('span', 'gqb-k', t(meta.key)));
      b.appendChild(valueEl(meta, info.last.value, 'gqc-chip-v'));
      b.addEventListener('click', () => { pick(fld); reveal(document.getElementById('body-chart-card')); });
      overall.appendChild(b);
    });
    if (overall.childNodes.length) top.appendChild(overall);

    const stage = h('div', 'gqc-stage');
    stage.setAttribute('role', 'group');
    stage.setAttribute('aria-label', t('dvx.mapAria'));
    const img = document.createElement('img');
    img.src = 'body-anatomy.webp';
    img.alt = '';
    img.width = 572; img.height = 1024;
    img.draggable = false;
    stage.appendChild(img);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'gqc-lines');
    svg.setAttribute('viewBox', '0 0 572 1024');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    Object.keys(SPOTS).forEach((fld) => {
      const s = SPOTS[fld];
      if (!s.line) return;
      const l = document.createElementNS(ns, 'line');
      l.setAttribute('x1', s.line[0]); l.setAttribute('x2', s.line[1]); l.setAttribute('y1', s.y); l.setAttribute('y2', s.y);
      l.setAttribute('class', fld === f ? 'on' : '');
      svg.appendChild(l);
    });
    stage.appendChild(svg);
    Object.keys(SPOTS).forEach((fld) => {
      const s = SPOTS[fld], meta = metaOf(fld), info = bodyLatestInfo(meta);
      const label = t(meta.key) + (info ? ', ' + formatMeasureValue(info.last.value, meta.kind) : ', ' + t('dvx.noValue'));
      const b = button('gqc-dot ' + s.tag + (info ? '' : ' empty') + (f === fld ? ' on' : ''), label);
      b.dataset.field = fld;
      b.setAttribute('aria-pressed', f === fld ? 'true' : 'false');
      b.style.left = (s.x / 572 * 100).toFixed(2) + '%';
      b.style.top = (s.y / 1024 * 100).toFixed(2) + '%';
      b.appendChild(h('i', 'gqc-pt'));
      if (info) b.appendChild(h('span', 'gqc-tag', formatMeasure(info.last.value, meta.kind)));
      b.addEventListener('click', () => pick(fld));
      stage.appendChild(b);
    });
    top.appendChild(stage);
    top.appendChild(h('p', 'gqc-hint', t('dvx.mapHint')));

    const meta = metaOf(f), info = bodyLatestInfo(meta);
    const read = h('div', 'gqc-read');
    read.setAttribute('role', 'status');
    const prev = button('gqc-nav prev', t('dvx.prev'));
    prev.innerHTML = bentoIcon('back');
    prev.addEventListener('click', () => stepSel(-1));
    const next = button('gqc-nav next', t('dvx.next'));
    next.innerHTML = bentoIcon('chevron');
    next.addEventListener('click', () => stepSel(1));
    const mid = h('div', 'gqc-info');
    mid.appendChild(h('span', 'gqb-k', t(meta.key)));
    if (info) {
      mid.appendChild(valueEl(meta, info.last.value, 'gqc-val'));
      mid.appendChild(h('span', 'gqb-d', bodyShortDate(info.last.date) + (info.delta ? ' · ' + info.delta : '')));
    } else mid.appendChild(h('span', 'gqb-d', t('dvx.noValue')));
    const upd = button('gqb-act gqc-upd', '', t('dvx.update'));
    upd.addEventListener('click', () => openMeasureModal());
    read.append(prev, mid, next);
    top.appendChild(read);
    top.appendChild(upd);

    bottom.appendChild(metricLog(f));
    bottom.appendChild(actions());
  }

  /* ---------- Telo: kostra (hostiteľské prvky, značky na pôvodných kartách) ---------- */
  function tagCards(view) {
    const sum = document.getElementById('body-summary');
    const histBox = document.getElementById('body-history');
    const tips = document.getElementById('btn-tips');
    [[sum, 'gqb-sumcard'], [histBox, 'gqb-histcard'], [tips, 'gqb-tips']].forEach(([el, cls]) => {
      const card = el && el.closest('.card');
      if (card && card.parentNode === view) card.classList.add(cls);
    });
  }
  function host(view, id, before) {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('div'); el.id = id; view.insertBefore(el, before || null); }
    return el;
  }
  function renderVariant(v) {
    const view = bodyView();
    if (!view) return;
    const top = document.getElementById('gq-dev-top'), bottom = document.getElementById('gq-dev-bottom');
    if (v === '0') {
      [top, bottom].forEach((e) => { if (e) e.remove(); });
      ['devUi', 'gqbSeg', 'gqbHist', 'gqbCmp', 'gqbTools'].forEach((k) => { delete view.dataset[k]; });
      return;
    }
    view.dataset.devUi = v;
    ['gqbHist', 'gqbCmp', 'gqbTools'].forEach((k) => { if (!view.dataset[k]) view.dataset[k] = '0'; });
    if (v !== 'b') delete view.dataset.gqbSeg;
    tagCards(view);
    const T = host(view, 'gq-dev-top', document.getElementById('body-chart-card'));
    const B = host(view, 'gq-dev-bottom', document.getElementById('body-compare-card'));
    T.className = 'gqb gqb-' + v; B.className = 'gqb gqb-' + v;
    const focusId = document.activeElement && view.contains(document.activeElement) ? document.activeElement.dataset.field : null;
    const keepScroll = window.scrollY;
    T.replaceChildren(); B.replaceChildren();
    selected();
    if (v === 'a') renderA(T, B); else if (v === 'b') renderB(T, B); else renderC(T, B);
    if (focusId) { const again = view.querySelector('#gq-dev-top [data-field="' + focusId + '"]'); if (again) again.focus({ preventScroll: true }); }
    if (Math.abs(window.scrollY - keepScroll) > 1) window.scrollTo(0, keepScroll);
  }

  /* ===================== Ikony: jednofarebné SVG namiesto emoji ===================== */
  const S = (d) => '<svg class="gq-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + d + '</svg>';
  const ICON = {
    dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
    home: '<path d="M3.5 11 12 4l8.5 7M5.5 9.5V20h13V9.5M10 20v-6h4v6"/>',
    tree: '<path d="M12 21v-7M12 14c-4 0-6.5-2.5-6.5-5.5S8 3 12 3s6.5 2.5 6.5 5.5S16 14 12 14ZM12 11l2-2"/>',
    run: '<circle cx="14" cy="4.5" r="1.8"/><path d="m8 21 3-6 3 2v5M6 11l3-3h4l2 4 3 1M11 15l-1.5-3"/>',
    walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="m9.5 21 2.3-6.2L9.5 12l1.4-4.2 3.6 1.3 1.8 3.4M11.8 14.8l3 2 1 4.2M10.9 7.8 8 11"/>',
    cycle: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="m6 16 4-7h5l3 7M10 9 9 6.5H7M15 9l-3 7"/>',
    swim: '<circle cx="16.5" cy="5.5" r="1.8"/><path d="m4 12.5 5-3 4 2 3-3.5M3 16c1.5 0 1.5 1 3 1s1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1M3 20.5c1.5 0 1.5 1 3 1s1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4ZM8 6H4.5v1.5A3 3 0 0 0 8 10.5M16 6h3.5v1.5a3 3 0 0 1-3.5 3M12 13v4M8.5 20.5h7M9.5 17h5"/>',
    clipboard: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 4.5V3.5h6v1M8.5 10h7M8.5 14h7M8.5 17.5h4"/>',
    medal: '<circle cx="12" cy="14.5" r="5.5"/><path d="M8.5 9.8 6.5 3.5h4l1.5 3 1.5-3h4l-2 6.3M12 12v5"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M21.5 12h-3M5.5 12h-3M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1M18.7 18.7l-2.1-2.1M7.4 7.4 5.3 5.3"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    flame: '<path d="M12 21c-3.7 0-6-2.4-6-5.6 0-2.6 1.6-4.2 3-5.9.6 1.4 1.4 2 2.3 2.2C11 8 12.5 5.5 13 3c3.5 2.3 5 5.8 5 9 0 5.5-2.7 9-6 9Z"/>',
    bolt: '<path d="M13 3 5.5 13.5H11L10 21l8-11h-5.5L13 3Z"/>',
    crown: '<path d="M4 18.5 3.5 8l5 4 3.5-6 3.5 6 5-4-.5 10.5h-16Z"/>',
    rocket: '<path d="M12 3c3.5 2 5 5.5 4.5 10l-2.5 2.5h-4L7.5 13C7 8.5 8.5 5 12 3ZM9.5 15.5 7 19M14.5 15.5 17 19M12 9.5h.01"/>',
    gem: '<path d="M6.5 4h11L21 9.5 12 20 3 9.5 6.5 4ZM3 9.5h18M9 4l-1.5 5.5L12 20M15 4l1.5 5.5L12 20"/>',
    check: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>',
    star: '<path d="m12 3.5 2.6 5.5 6 .8-4.4 4.1 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.8l6-.8L12 3.5Z"/>',
    trendUp: '<path d="M3.5 19.5h17M4.5 15l5-5 3.5 3.5 6.5-7M15 6.5h4.5V11"/>',
    bars: '<path d="M5 20V12M12 20V5M19 20v-9M3.5 20.5h17"/>',
    back: '<path d="m15 5-7 7 7 7"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 2.5h5"/>',
    puzzle: '<path d="M9 4.5a2 2 0 0 1 4 0V6h4.5v4.5H19a2 2 0 0 1 0 4h-1.5V19H13v-1.5a2 2 0 0 0-4 0V19H4.5v-4.5H6a2 2 0 0 0 0-4H4.5V6H9V4.5Z"/>',
    person: '<circle cx="12" cy="5" r="2"/><path d="M12 8v7M8.5 10.5 12 9l3.5 1.5M9.5 21 12 15l2.5 6"/>',
    compass: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>',
    scale: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8.5 9a5 5 0 0 1 7 0l-2.3 2.6a1.6 1.6 0 0 0-2.4 0L8.5 9Z"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1.2-3.5 3.6-5 6.5-5s5.3 1.5 6.5 5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.3 2.2 4 5"/>',
    stretch: '<circle cx="12" cy="4.5" r="1.8"/><path d="M12 7v6M4.5 8.5 12 10l7.5-1.5M12 13l-4 7.5M12 13l4 7.5"/>',
    sunCloud: '<circle cx="9" cy="9" r="3"/><path d="M9 3v1.5M3 9h1.5M4.8 4.8l1 1M13.2 4.8l-1 1M8 20h9a3.5 3.5 0 0 0 .5-7 4.5 4.5 0 0 0-8.5 1A3 3 0 0 0 8 20Z"/>',
    sprout: '<path d="M12 21v-8M12 13c0-3.5-2.5-6-6.5-6 0 3.5 2.5 6 6.5 6ZM12 15c0-3 2-5.5 6-5.5 0 3.2-2 5.5-6 5.5Z"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12h.01"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    drop: '<path d="M12 3.5c3.5 4.5 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 2.5-6.5 6-11Z"/>',
    utensils: '<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2 1.5-3 4-3 7v4h3"/>',
    book: '<path d="M4 4.5h6a2 2 0 0 1 2 2V20a2 2 0 0 0-2-2H4V4.5ZM20 4.5h-6a2 2 0 0 0-2 2V20a2 2 0 0 1 2-2h6V4.5Z"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
  };
  /* Emoji (bez variačného selektora U+FE0F) -> ikona. Reakcie v správach a texty používateľov sa nikdy nemenia. */
  const EMOJI = {
    '🏋': 'dumbbell', '💪': 'dumbbell', '🏠': 'home', '🌳': 'tree', '🏃': 'run', '🚶': 'walk', '🚴': 'cycle',
    '🏆': 'trophy', '📋': 'clipboard', '🎖': 'medal', '🏅': 'medal', '🥇': 'medal', '⚙': 'gear', '✏': 'edit', '🗑': 'trash',
    '🔥': 'flame', '⚡': 'bolt', '👑': 'crown', '🚀': 'rocket', '💎': 'gem', '💯': 'check', '✅': 'check', '🌟': 'star', '⭐': 'star',
    '📈': 'trendUp', '📊': 'bars', '🔙': 'back', '⏱': 'timer', '🧩': 'puzzle', '🧍': 'person', '🧭': 'compass', '⚖': 'scale',
    '👥': 'users', '🤸': 'stretch', '🌤': 'sunCloud', '🌿': 'sprout', '🌱': 'sprout', '🎯': 'target',
    '📅': 'calendar', '📆': 'calendar', '🗓': 'calendar', '💧': 'drop', '🍽': 'utensils', '📚': 'book', '✕': 'x',
  };
  const EMOJI_RE = new RegExp('(' + Object.keys(EMOJI).join('|') + ')\\uFE0F?', 'gu');
  const SKIP_PARENT = /^(SCRIPT|STYLE|TITLE|OPTION|TEXTAREA|NOSCRIPT)$/;
  const SKIP_CLOSEST = '#screen-komunita, #screen-ty, #gq-dev-ui, [class*="react"], [class*="cmsg"], [class*="cpost"], .ccomposer, [contenteditable], textarea, input';
  let observer = null, busy = false, pending = new Set(), raf = 0;

  function decorateText(node) {
    const v = node.nodeValue;
    EMOJI_RE.lastIndex = 0;
    if (!v || !EMOJI_RE.test(v)) return;
    const p = node.parentElement;
    if (!p || SKIP_PARENT.test(p.tagName) || p.closest(SKIP_CLOSEST)) return;
    EMOJI_RE.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0, m;
    while ((m = EMOJI_RE.exec(v))) {
      if (m.index > last) frag.appendChild(document.createTextNode(v.slice(last, m.index)));
      const sp = h('span', 'gq-ico');
      sp.dataset.gqE = m[0];
      sp.setAttribute('aria-hidden', 'true');
      sp.innerHTML = S(ICON[EMOJI[m[1]]]);
      last = m.index + m[0].length;
      if (v.charAt(last) === ' ') { sp.dataset.gqS = ' '; last += 1; }
      frag.appendChild(sp);
    }
    if (last < v.length) frag.appendChild(document.createTextNode(v.slice(last)));
    node.replaceWith(frag);
  }
  function decorate(root) {
    if (!root || !root.isConnected) return;
    if (root.nodeType === 3) { decorateText(root); return; }
    if (root.nodeType !== 1 || root.closest('#gq-dev-ui')) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) nodes.push(n);
    nodes.forEach(decorateText);
  }
  function flush() {
    raf = 0;
    busy = true;
    const roots = Array.from(pending); pending = new Set();
    roots.forEach(decorate);
    busy = false;
    if (observer) observer.takeRecords();
  }
  function iconsOn(on) {
    document.documentElement.classList.toggle('gq-ui-icons', on);
    if (on) {
      if (!observer) {
        observer = new MutationObserver((muts) => {
          if (busy) return;
          muts.forEach((mu) => { if (mu.type === 'characterData') pending.add(mu.target); else mu.addedNodes.forEach((n) => pending.add(n)); });
          if (!raf) raf = requestAnimationFrame(flush);
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
        decorate(document.body);
      } else if (!document.querySelector('.gq-ico')) decorate(document.body);
    } else if (observer) {
      observer.disconnect(); observer = null; pending = new Set();
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      const parents = new Set();
      document.querySelectorAll('.gq-ico[data-gq-e]').forEach((sp) => {
        parents.add(sp.parentNode);
        sp.replaceWith(document.createTextNode(sp.dataset.gqE + (sp.dataset.gqS || '')));
      });
      parents.forEach((pn) => pn && pn.normalize());
    }
  }

  /* ===================== Prepínač (malé plávajúce „UI“) ===================== */
  function ensureSwitcher(cfg) {
    let root = document.getElementById('gq-dev-ui');
    const wasOpen = !!(root && !root.querySelector('.gqd-panel').hidden);
    const ae = document.activeElement;
    const refocus = root && ae && root.contains(ae) ? (ae.dataset.k ? '[data-k="' + ae.dataset.k + '"][data-v="' + ae.dataset.v + '"]' : '.gqd-fab') : null;
    if (root) root.remove();
    root = h('div', 'gqd');
    root.id = 'gq-dev-ui';
    let pos = 'end';
    try { pos = localStorage.getItem(POS_KEY) === 'start' ? 'start' : 'end'; } catch (e) { /* nič */ }
    root.dataset.pos = pos;
    const fab = button('gqd-fab', t('dvx.title'), 'UI');
    fab.setAttribute('aria-expanded', wasOpen ? 'true' : 'false');
    fab.setAttribute('aria-controls', 'gqd-panel');
    const panel = h('div', 'gqd-panel');
    panel.id = 'gqd-panel';
    panel.hidden = !wasOpen;
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', t('dvx.title'));
    panel.appendChild(h('p', 'gqd-title', t('dvx.title')));
    const rows = [
      ['body', 'dvx.body', [['0', t('dvx.off')], ['a', t('dvx.bodyA')], ['b', t('dvx.bodyB')], ['c', t('dvx.bodyC')]]],
      ['icons', 'dvx.icons', [['0', t('dvx.off')], ['on', t('dvx.iconsOn')]]],
      ['home', 'dvx.home', [['0', t('dvx.off')], ['dense', t('dvx.homeDense')]]],
      ['controls', 'dvx.controls', [['0', t('dvx.off')], ['seg', t('dvx.ctlSeg')]]],
    ];
    rows.forEach(([k, labelKey, opts]) => {
      const row = h('div', 'gqd-row');
      row.appendChild(h('span', 'gqd-lab', t(labelKey)));
      const segEl = h('div', 'gqd-seg');
      segEl.setAttribute('role', 'group');
      segEl.setAttribute('aria-label', t(labelKey));
      opts.forEach(([val, text]) => {
        const b = button('gqd-opt' + (cfg[k] === val ? ' on' : ''), '', text);
        b.dataset.k = k; b.dataset.v = val;
        b.setAttribute('aria-pressed', cfg[k] === val ? 'true' : 'false');
        b.addEventListener('click', () => { const c = readSpec(); c[k] = val; writeSpec(c); apply(); });
        segEl.appendChild(b);
      });
      row.appendChild(segEl);
      panel.appendChild(row);
    });
    const foot = h('div', 'gqd-foot');
    const off = button('gqd-btn', '', t('dvx.allOff'));
    off.addEventListener('click', () => { writeSpec(OFF); apply(); });
    const mv = button('gqd-btn', '', t('dvx.move'));
    mv.addEventListener('click', () => {
      try { localStorage.setItem(POS_KEY, root.dataset.pos === 'end' ? 'start' : 'end'); } catch (e) { /* nič */ }
      root.dataset.pos = root.dataset.pos === 'end' ? 'start' : 'end';
    });
    const rm = button('gqd-btn', '', t('dvx.remove'));
    rm.addEventListener('click', () => { try { localStorage.removeItem(KEY); } catch (e) { /* nič */ } teardown(); });
    foot.append(off, mv, rm);
    panel.appendChild(foot);
    panel.appendChild(h('p', 'gqd-note', t('dvx.note')));
    fab.addEventListener('click', () => { panel.hidden = !panel.hidden; fab.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true'); });
    root.append(fab, panel);
    document.body.appendChild(root);
    if (refocus) { const again = root.querySelector(refocus); if (again) again.focus({ preventScroll: true }); }
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const root = document.getElementById('gq-dev-ui');
    const panel = root && root.querySelector('.gqd-panel');
    if (panel && !panel.hidden) { panel.hidden = true; root.querySelector('.gqd-fab').setAttribute('aria-expanded', 'false'); root.querySelector('.gqd-fab').focus(); }
  });
  document.addEventListener('click', (e) => {
    const root = document.getElementById('gq-dev-ui');
    const panel = root && root.querySelector('.gqd-panel');
    if (panel && !panel.hidden && !(e.target.closest && e.target.closest('.gqd'))) { panel.hidden = true; root.querySelector('.gqd-fab').setAttribute('aria-expanded', 'false'); }
  });

  /* ===================== Použitie výberu ===================== */
  function setClasses(cfg) {
    const c = document.documentElement.classList;
    c.toggle('gq-ui-home-dense', cfg.home === 'dense');
    c.toggle('gq-ui-controls-seg', cfg.controls === 'seg');
  }
  function apply() {
    const cfg = readSpec();
    setClasses(cfg);
    iconsOn(cfg.icons === 'on');
    renderVariant(cfg.body);
    ensureSwitcher(cfg);
  }
  /* „Skryť tlačidlo“: odstráni všetky úpravy aj prepínač (rovnako ako ?ui=0), appka ostane bez nich. */
  function teardown() {
    iconsOn(false);
    document.documentElement.classList.remove('gq-ui-home-dense', 'gq-ui-controls-seg', 'gq-ui-icons');
    renderVariant('0');
    const root = document.getElementById('gq-dev-ui');
    if (root) root.remove();
  }

  window.GQ_DEV_UI = { apply, teardown, readSpec };
})();
