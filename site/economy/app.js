/* AIGAMERIA Economy OS — the page.
 *
 * One screen for a whole economy. Every figure, balance, chart point,
 * commission, sponsor record and recommendation is read from /api/economy;
 * the page never invents a number and never adds money up itself.
 *
 * Identity: a signed-in AIGAMERIA account (its session token from
 * `aigameria.token`) reads its own ledger; a guest workspace reads the sample
 * workspace, and the page says "Sample workspace — demo data" wherever a
 * sample figure appears.
 *
 * This is a plain browser script: no imports, nothing loaded from another
 * origin. */
(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  // ---------- DOM ----------
  function append(node, children) {
    for (const child of children) {
      if (child == null || child === false || child === true) continue;
      if (Array.isArray(child)) append(node, child);
      else if (child instanceof Node) node.append(child);
      else node.append(document.createTextNode(String(child)));
    }
    return node;
  }

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value == null) continue;
        if (key === 'class') { node.className = value; continue; }
        if (key === 'text') { node.textContent = String(value); continue; }
        if (key === 'html') { node.innerHTML = String(value); continue; }
        if (key === 'on') { for (const [name, handler] of Object.entries(value)) node.addEventListener(name, handler); continue; }
        if (key === 'dataset') { Object.assign(node.dataset, value); continue; }
        if (key === 'style' && typeof value === 'object') { Object.assign(node.style, value); continue; }
        if (key === 'value') { node.value = value; continue; }
        if (key === 'hidden' || key === 'disabled' || key === 'checked' || key === 'required') { node[key] = Boolean(value); continue; }
        if (value === false) { node.setAttribute(key, 'false'); continue; }
        node.setAttribute(key, value === true ? '' : String(value));
      }
    }
    append(node, children);
    if (props && props.value != null && (tag === 'input' || tag === 'select' || tag === 'textarea')) node.value = props.value;
    return node;
  }

  function svgEl(tag, attrs = {}, ...children) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null) continue;
      if (key === 'on') { for (const [name, handler] of Object.entries(value)) node.addEventListener(name, handler); continue; }
      node.setAttribute(key, String(value));
    }
    for (const child of children) {
      if (child == null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function icon(name, cls = 'ic') {
    const svg = svgEl('svg', { class: cls, 'aria-hidden': 'true', focusable: 'false' });
    svg.append(svgEl('use', { href: `#i-${name}` }));
    return svg;
  }

  // ---------- formatting ----------
  const usdFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const usdWhole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const dayFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const dateTimeFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  function money(cents) { return usdFormat.format((Number(cents) || 0) / 100); }
  function moneyCompact(cents) {
    const value = (Number(cents) || 0) / 100;
    const abs = Math.abs(value);
    if (abs >= 1000000) return `$${(value / 1000000).toFixed(1)}M`;
    if (abs >= 1000) return `$${(value / 1000).toFixed(1)}k`;
    return usdWhole.format(value);
  }
  function formatDate(value) { const t = Date.parse(value); return Number.isFinite(t) ? dateFormat.format(new Date(t)) : String(value || ''); }
  function formatDay(value) { const t = Date.parse(value); return Number.isFinite(t) ? dayFormat.format(new Date(t)) : ''; }
  function formatDateTime(value) { const t = Date.parse(value); return Number.isFinite(t) ? dateTimeFormat.format(new Date(t)) : ''; }
  function percentChange(value) { const n = Number(value); return Number.isFinite(n) ? `${n > 0 ? '+' : ''}${n}%` : '—'; }
  function isoDay(date) { return date.toISOString().slice(0, 10); }
  function shortHash(value) { const text = String(value || ''); return text.length > 14 ? `${text.slice(0, 10)}…` : text; }

  // ---------- device storage ----------
  const KEYS = {
    workspace: 'aigameria.economy.workspace',
    motion: 'aigameria.economy.motion',
    token: 'aigameria.token',
    deviceKey: 'aigameria.economy.devicekey.',
  };
  function readStorage(key) { try { return window.localStorage.getItem(key); } catch { return null; } }
  function writeStorage(key, value) { try { window.localStorage.setItem(key, value); } catch { /* a browser without storage still reads the economy */ } }

  function workspaceId() {
    let id = readStorage(KEYS.workspace);
    if (!id || !/^[a-z0-9][a-z0-9-]{2,39}$/.test(id)) {
      const bytes = new Uint8Array(8);
      if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
      else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
      id = `eco-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
      writeStorage(KEYS.workspace, id);
    }
    return id;
  }

  function motionOff() {
    return readStorage(KEYS.motion) === 'reduce' || Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // ---------- the API ----------
  const api = {
    async request(method, route, options = {}) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const url = new URL(`/api/economy/${route}`, window.location.origin);
        if (options.query) {
          for (const [key, value] of Object.entries(options.query)) {
            if (value != null && value !== '') url.searchParams.set(key, value);
          }
        }
        const headers = { accept: 'application/json' };
        const token = readStorage(KEYS.token);
        if (token) headers['x-aigameria-token'] = token;
        else headers['x-economy-workspace'] = workspaceId();
        if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
        if (options.body !== undefined) headers['content-type'] = 'application/json';
        const answer = await fetch(url, {
          method,
          headers,
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          signal: controller.signal,
          cache: 'no-store',
        });
        const text = await answer.text();
        let json = null;
        try { json = JSON.parse(text); } catch { json = null; }
        if (!answer.ok) {
          const message = (json && json.error) || `The economy service answered ${answer.status}.`;
          const error = new Error(message);
          error.status = answer.status;
          throw error;
        }
        if (!json) throw new Error('The economy service answered something that is not JSON. Try again.');
        return json;
      } catch (error) {
        if (error && error.name === 'AbortError') throw new Error('The economy service took too long to answer. Try again.');
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
    get(route, query) { return this.request('GET', route, { query }); },
    post(route, body, options = {}) { return this.request('POST', route, { body, idempotencyKey: options.idempotencyKey }); },
    del(route) { return this.request('DELETE', route); },
  };

  // ---------- state ----------
  const VIEWS = ['overview', 'earnings', 'guide', 'gaming', 'wallet', 'referral', 'business', 'reports', 'settings'];
  const VIEW_LABELS = {
    overview: 'Overview', earnings: 'Earnings', guide: 'AI Advisor', gaming: 'Gaming & Quests',
    wallet: 'Wallet', referral: 'Referral Network', business: 'Business & Sponsors', reports: 'Reports', settings: 'Settings',
  };
  const VIEW_ICONS = {
    overview: 'overview', earnings: 'earnings', guide: 'guide', gaming: 'gaming',
    wallet: 'wallet', referral: 'referral', business: 'business', reports: 'reports', settings: 'settings',
  };
  const RANGES = [['7d', '7D'], ['30d', '30D'], ['1m', '1M'], ['3m', '3M'], ['6m', '6M'], ['1y', '1Y'], ['2y', '2Y'], ['3y', '3Y'], ['all', 'ALL'], ['custom', 'Custom']];
  const SERIES = [['gross', 'Gross'], ['net', 'Net'], ['expenses', 'Expenses'], ['referral', 'Referral'], ['gaming', 'Gaming'], ['crypto', 'Crypto'], ['creator', 'Creator']];
  const SOURCE_ICONS = { gaming: 'gaming', creator: 'spark', referral: 'referral', crypto: 'wallet', translation: 'reports', sponsor: 'handshake', quest: 'trophy', wallet: 'send' };

  const today = new Date();
  const DATA = {};
  const state = {
    seriesRange: '30d',
    seriesKey: 'gross',
    customFrom: isoDay(new Date(today.getTime() - 30 * 86400000)),
    customTo: isoDay(today),
    referralRange: '1m',
    questCategory: 'All',
    earningsFilter: 'all',
    businessPath: null,
    treeQuery: '',
    treeZoom: 0.85,
    treeCollapsed: new Set(),
    treeSelected: null,
    rendered: new Set(),
    busy: false,
  };
  let currentView = 'overview';
  const refs = {};
  const overlays = [];

  // ---------- overlays ----------
  function focusable(root) {
    return Array.from(root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
      .filter((node) => !node.disabled && node.getClientRects().length > 0);
  }
  function openOverlay(node, options = {}) {
    if (!node.hidden) {
      const existing = overlays.find((entry) => entry.node === node);
      if (existing) {
        const target = options.focus || focusable(node)[0];
        if (target && target.focus) target.focus({ preventScroll: true });
        return;
      }
    }
    node.hidden = false;
    const lastFocus = document.activeElement;
    overlays.push({ node, lastFocus, onClose: options.onClose || null });
    const target = options.focus || focusable(node)[0];
    if (target && target.focus) setTimeout(() => target.focus({ preventScroll: true }), 40);
  }
  function closeOverlay(node) {
    const index = overlays.findIndex((entry) => entry.node === node);
    if (index < 0) return;
    const [entry] = overlays.splice(index, 1);
    node.hidden = true;
    if (entry.onClose) entry.onClose();
    if (entry.lastFocus && entry.lastFocus.focus) entry.lastFocus.focus({ preventScroll: true });
  }
  function closeTopOverlay() { const entry = overlays[overlays.length - 1]; if (entry) closeOverlay(entry.node); }

  function openPanel(title, ...body) {
    refs.panelTitle.textContent = title;
    refs.panelBody.replaceChildren();
    append(refs.panelBody, body);
    const card = refs.panel.querySelector('.panel-card');
    if (card) card.scrollTop = 0;
    openOverlay(refs.panel);
  }
  function openModal(title, ...body) {
    refs.modalTitle.textContent = title;
    refs.modalBody.replaceChildren();
    append(refs.modalBody, body);
    const card = refs.modal.querySelector('.modal-card');
    if (card) card.scrollTop = 0;
    openOverlay(refs.modal);
  }
  let toastTimer = null;
  function toast(text, ms = 4600) {
    refs.toastText.textContent = text;
    refs.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { refs.toast.hidden = true; }, ms);
  }

  // ---------- shared components ----------
  function pageHead({ eyebrow, title, sub, actions }) {
    return el('header', { class: 'page-head' },
      eyebrow ? el('span', { class: 'eyebrow' }, icon('emblem', 'ic ic--sm'), eyebrow) : null,
      el('div', { class: 'head-row' }, el('h1', { class: 'page-title' }, title), actions ? el('div', { class: 'head-actions' }, actions) : null),
      sub ? el('p', { class: 'page-sub' }, sub) : null);
  }
  function sampleNote(text) {
    if (!DATA.summary || !DATA.summary.demo) return document.createDocumentFragment();
    return el('p', { class: 'sample-note' }, icon('info', 'ic ic--sm'),
      el('span', {}, el('strong', {}, 'Sample workspace — demo data. '), text || 'These figures come from a sample event log and a sample network, not from real income.'));
  }
  function fact(label, value) { return el('div', { class: 'fact' }, el('span', { class: 'fact-label' }, label), el('span', { class: 'fact-value' }, value)); }
  function pill(text, kind) { return el('span', { class: `pill ${kind || ''}` }, text); }
  function tile({ label, value, sub, tone = '', figure = null }) {
    return el('div', { class: `tile ${tone && tone !== 'gold' ? `tile--${tone}` : ''}` },
      el('span', { class: 'tile-label' }, label),
      el('strong', { class: `tile-value ${tone === 'gold' ? 'tile-value--gold' : ''}`, 'data-figure': figure || undefined }, value),
      sub ? el('span', { class: 'tile-sub' }, sub) : null);
  }
  function card(title, iconName, body, options = {}) {
    return el('section', { class: `card ${options.class || ''}` },
      title ? el('header', { class: 'card-head' }, el('h2', { class: 'card-title' }, icon(iconName || 'info'), title), options.aside || null) : null,
      body);
  }
  function emptyState(iconName, title, text, actionNode) {
    return el('div', { class: 'empty' }, icon(iconName, 'ic'), el('h3', {}, title), el('p', {}, text), actionNode || null);
  }
  function errorCard(view, message) {
    return el('div', { class: 'page' },
      pageHead({ eyebrow: 'Economy OS', title: VIEW_LABELS[view] || 'Overview' }),
      el('div', { class: 'error-card', role: 'alert' },
        el('h3', {}, 'The economy service could not be read.'),
        el('p', {}, message || 'Try again in a moment.'),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'btn btn--gold', on: { click: () => paint(view, { force: true }) } }, 'Try again'),
          el('button', { type: 'button', class: 'btn btn--ghost', on: { click: () => paint('overview', { force: true }) } }, 'Back to overview'))));
  }
  function skeletonPage() {
    return el('div', { class: 'page', 'aria-hidden': 'true' },
      el('div', { class: 'sk-card' }, el('span', { class: 'sk-line sk-line--title' }), el('span', { class: 'sk-line sk-line--short' })),
      el('div', { class: 'sk-card' }, el('span', { class: 'sk-line sk-line--hero' }), el('span', { class: 'sk-line' }), el('span', { class: 'sk-line sk-line--short' })),
      el('div', { class: 'sk-card' }, el('span', { class: 'sk-line' }), el('span', { class: 'sk-line' }), el('span', { class: 'sk-line sk-line--short' })));
  }
  function downloadFile(name, contents, type) {
    const blob = new Blob([contents], { type });
    const href = URL.createObjectURL(blob);
    const link = el('a', { href, download: name, style: { display: 'none' } });
    document.body.append(link);
    link.click();
    setTimeout(() => { URL.revokeObjectURL(href); link.remove(); }, 600);
  }
  function action(fn) {
    return async (event) => {
      if (event && event.preventDefault) event.preventDefault();
      try { await fn(event); } catch (error) { toast((error && error.message) || 'Something went wrong. Try again.'); }
    };
  }
  function citationRow(citations) {
    if (!citations || !citations.length) return null;
    const row = el('div', { class: 'citations' }, el('span', {}, 'Ledger events:'));
    for (const id of citations.slice(0, 8)) row.append(el('span', { class: 'citation' }, id));
    return row;
  }
  function navButton(view, cls) {
    return el('button', { type: 'button', class: cls, dataset: { view, focusKey: `${cls}-${view}` }, on: { click: () => navigate(view) } },
      icon(VIEW_ICONS[view]), el('span', {}, VIEW_LABELS[view]));
  }

  // ---------- routing, world and navigation ----------
  function viewFromHash() {
    const match = window.location.hash.match(/^#\/?([a-z]+)/);
    const view = match ? match[1] : 'overview';
    return VIEWS.includes(view) ? view : 'overview';
  }
  function navigate(view, options = {}) {
    const target = VIEWS.includes(view) ? view : 'overview';
    if (window.location.hash === `#/${target}`) paint(target, options);
    else window.location.hash = `#/${target}`;
  }
  function applyWorld() {
    document.documentElement.dataset.world = currentView === 'business' ? 'business' : 'frontier';
    if (currentView === 'business') state.businessPath = state.businessPath || 'creator';
    for (const button of document.querySelectorAll('[data-world-btn]')) {
      button.setAttribute('aria-pressed', String(button.dataset.worldBtn === document.documentElement.dataset.world));
    }
  }
  function markNav(view) {
    for (const button of document.querySelectorAll('.rail-key[data-view]')) {
      if (button.dataset.view === view) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    }
    for (const button of document.querySelectorAll('.dock-key[data-view]')) {
      if (button.dataset.view === view) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    }
    const more = document.querySelector('.dock-key[data-more]');
    if (more) {
      const primary = ['overview', 'earnings', 'guide', 'wallet'].includes(view);
      if (primary) more.removeAttribute('aria-current'); else more.setAttribute('aria-current', 'page');
      more.setAttribute('aria-label', primary ? 'More sections' : `More sections — ${VIEW_LABELS[view]} is open`);
    }
  }

  // ---------- loaders ----------
  const LOADERS = {
    async overview() {
      DATA.summary = await api.get('summary');
      DATA.series = await api.get('series', { range: state.seriesRange, series: state.seriesKey, from: state.seriesRange === 'custom' ? state.customFrom : undefined, to: state.seriesRange === 'custom' ? state.customTo : undefined });
    },
    async earnings() {
      DATA.summary = await api.get('summary');
      DATA.ledger = await api.get('ledger');
    },
    async guide() {
      DATA.summary = await api.get('summary');
      DATA.advisor = await api.get('advisor');
    },
    async gaming() {
      DATA.summary = await api.get('summary');
      DATA.quests = await api.get('quests');
    },
    async wallet() {
      DATA.summary = await api.get('summary');
      DATA.wallet = await api.get('wallet');
    },
    async referral() {
      DATA.summary = await api.get('summary');
      DATA.referrals = await api.get('referrals');
      DATA.commissions = await api.get('commissions');
      DATA.referralSeries = await api.get('series', { range: state.referralRange, series: 'referral' });
    },
    async business() {
      DATA.summary = await api.get('summary');
      DATA.sponsors = await api.get('sponsors');
    },
    async reports() {
      DATA.summary = await api.get('summary');
      DATA.reports = await api.get('reports');
      DATA.audit = await api.get('audit');
    },
    async settings() {
      DATA.summary = await api.get('summary');
      DATA.session = await api.get('session');
    },
  };

  async function buildView(view) {
    try { await LOADERS[view](); } catch (error) { return errorCard(view, (error && error.message) || 'Try again.'); }
    switch (view) {
      case 'overview': return renderOverview();
      case 'earnings': return renderEarnings();
      case 'guide': return renderGuide();
      case 'gaming': return renderGaming();
      case 'wallet': return renderWallet();
      case 'referral': return renderReferral();
      case 'business': return renderBusiness();
      case 'reports': return renderReports();
      case 'settings': return renderSettings();
      default: return renderOverview();
    }
  }

  async function paint(view, options = {}) {
    const target = VIEWS.includes(view) ? view : 'overview';
    const previousFocus = options.focusKey || (document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.focusKey : null) || null;
    currentView = target;
    applyWorld();
    markNav(target);
    document.title = `${VIEW_LABELS[target]} — AIGAMERIA Economy OS`;
    if (!state.rendered.has(target) && !options.force) refs.view.replaceChildren(skeletonPage());
    const page = await buildView(target);
    if (currentView !== target) return;
    refs.view.replaceChildren(page);
    page.classList.add('view-enter');
    state.rendered.add(target);
    if (previousFocus) {
      const next = refs.view.querySelector(`[data-focus-key="${previousFocus}"]`);
      if (next && next.focus) next.focus({ preventScroll: true });
    }
    updateSampleBadge();
    if (target === 'referral') restoreTreeScroll();
  }
  function updateSampleBadge() {
    const demo = Boolean(DATA.summary && DATA.summary.demo);
    refs.sampleBadge.hidden = !demo;
  }
  function refreshCurrent(options = {}) { return paint(currentView, { force: true, ...options }); }

  // ---------- the chart ----------
  function setRange(range) {
    state.seriesRange = range;
    if (range === 'custom') {
      if (!state.customFrom) state.customFrom = isoDay(new Date(Date.now() - 30 * 86400000));
      if (!state.customTo) state.customTo = isoDay(new Date());
    }
    paint('overview', { force: true, focusKey: `range-${range}` });
  }
  function setSeries(series) { state.seriesKey = series; paint('overview', { force: true, focusKey: `series-${series}` }); }
  function setReferralRange(range) { state.referralRange = range; paint('referral', { force: true, focusKey: `ref-range-${range}` }); }

  function chartCard(options) {
    const { title, subtitle, points, seriesLabel, range, onRange, seriesKey, onSeries, ranges = RANGES, seriesList = SERIES, focusPrefix = 'range', idPrefix = 'chart' } = options;
    const wrap = el('div', { class: 'chart-wrap' });
    const values = points.map((point) => point.cents);
    const hasData = values.some((value) => value !== 0);

    const rangeRow = el('div', { class: 'chips', role: 'group', 'aria-label': 'Time range' });
    for (const [key, label] of ranges) {
      rangeRow.append(el('button', { type: 'button', class: 'chip chip--sm', 'aria-pressed': String(range === key), dataset: { focusKey: `${focusPrefix}-${key}` }, on: { click: () => onRange(key) } }, label));
    }
    const controls = el('div', { class: 'chart-controls' }, el('div', { class: 'control-row' }, el('span', { class: 'control-label' }, 'Range'), rangeRow));
    if (seriesList && onSeries) {
      const seriesRow = el('div', { class: 'chips', role: 'group', 'aria-label': 'Income series' });
      for (const [key, label] of seriesList) {
        seriesRow.append(el('button', { type: 'button', class: 'chip chip--sm', 'aria-pressed': String(seriesKey === key), dataset: { focusKey: `${idPrefix}-series-${key}` }, on: { click: () => onSeries(key) } }, label));
      }
      controls.append(el('div', { class: 'control-row' }, el('span', { class: 'control-label' }, 'Series'), seriesRow));
    }
    if (idPrefix === 'chart' && range === 'custom') {
      const fromInput = el('input', { type: 'date', id: 'customFrom', value: state.customFrom, max: state.customTo });
      const toInput = el('input', { type: 'date', id: 'customTo', value: state.customTo, max: isoDay(new Date()) });
      controls.append(el('div', { class: 'custom-range' },
        el('div', { class: 'field' }, el('label', { for: 'customFrom' }, 'From'), fromInput),
        el('div', { class: 'field' }, el('label', { for: 'customTo' }, 'To'), toInput),
        el('button', { type: 'button', class: 'btn btn--gold btn--sm', dataset: { focusKey: 'range-custom-apply' }, on: { click: () => {
          const from = fromInput.value;
          const to = toInput.value;
          if (!from || !to) { toast('Choose both dates for the custom range.'); return; }
          if (from > to) { toast('The end date must come after the start date.'); return; }
          state.customFrom = from;
          state.customTo = to;
          paint('overview', { force: true, focusKey: 'range-custom-apply' });
        } } }, 'Apply range')));
    }

    const foot = el('p', { class: 'chart-foot' }, `${points.length} point${points.length === 1 ? '' : 's'} · computed from your ledger${DATA.summary && DATA.summary.demo ? ' · sample data' : ''}. Tap or use the arrow keys on the chart for each point.`);
    if (!hasData) {
      wrap.append(emptyState('reports', 'Nothing recorded in this window', 'No approved income in this range yet. Widen the range or pick another series.'));
      return card(title, 'reports', el('div', { class: 'chart-card' }, subtitle ? el('p', { class: 'card-sub' }, subtitle) : null, controls, wrap, foot));
    }

    const compact = window.innerWidth < 640;
    const W = compact ? 380 : 720;
    const H = compact ? 230 : 260;
    const left = compact ? 44 : 52;
    const right = compact ? 10 : 14;
    const top = 16;
    const bottom = compact ? 26 : 30;
    const axisClass = compact ? 'chart-axis-text chart-axis-text--compact' : 'chart-axis-text';
    const innerW = W - left - right;
    const innerH = H - top - bottom;
    const min = Math.min(0, ...values);
    const max = Math.max(0, ...values);
    const span = max - min || 1;
    const xOf = (index) => (points.length === 1 ? left + innerW / 2 : left + (index / (points.length - 1)) * innerW);
    const yOf = (value) => top + ((max - value) / span) * innerH;
    const zeroY = yOf(0);

    const svg = svgEl('svg', {
      class: 'chart-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: '0',
      'aria-label': `${title}: ${seriesLabel}. ${points.length} points, total ${money(values.reduce((sum, value) => sum + value, 0))}. Use the arrow keys to read each point.`,
      'data-focus-key': `${idPrefix}-canvas`,
      on: {
        keydown: (event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          if (event.key === 'ArrowLeft') setActive(Math.max(0, active - 1));
          else if (event.key === 'ArrowRight') setActive(Math.min(points.length - 1, active + 1));
          else if (event.key === 'Home') setActive(0);
          else setActive(points.length - 1);
        },
        pointermove: (event) => { const box = svg.getBoundingClientRect(); if (!box.width) return; const ratio = ((((event.clientX - box.left) / box.width) * W) - left) / innerW; setActive(Math.round(Math.min(1, Math.max(0, ratio)) * (points.length - 1))); },
        pointerdown: (event) => { const box = svg.getBoundingClientRect(); if (!box.width) return; const ratio = ((((event.clientX - box.left) / box.width) * W) - left) / innerW; setActive(Math.round(Math.min(1, Math.max(0, ratio)) * (points.length - 1))); },
        pointerleave: () => { if (!keyboardActive) hideTip(); },
        blur: () => { keyboardActive = false; hideTip(); },
      },
    });
    const gradId = `${idPrefix}-fill`;
    svg.append(svgEl('defs', {}, svgEl('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' },
      svgEl('stop', { offset: '0', 'stop-color': '#d24534', 'stop-opacity': '0.3' }),
      svgEl('stop', { offset: '1', 'stop-color': '#d24534', 'stop-opacity': '0' }))));
    for (let step = 0; step <= 4; step += 1) {
      const value = min + ((max - min) * (4 - step)) / 4;
      const y = yOf(value);
      svg.append(svgEl('line', { class: 'chart-grid-line', x1: left, x2: W - right, y1: y, y2: y }));
      svg.append(svgEl('text', { class: axisClass, x: left - 8, y: y + 4, 'text-anchor': 'end' }, moneyCompact(value)));
    }
    svg.append(svgEl('line', { class: 'chart-zero', x1: left, x2: W - right, y1: zeroY, y2: zeroY }));
    const labelIndexes = [...new Set([0, Math.floor((points.length - 1) / 3), Math.floor(((points.length - 1) * 2) / 3), points.length - 1])];
    for (const index of labelIndexes) {
      const point = points[index];
      const anchor = index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle';
      svg.append(svgEl('text', { class: axisClass, x: xOf(index), y: H - 10, 'text-anchor': anchor }, (point.label || '').slice(5)));
    }
    const linePoints = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${xOf(index).toFixed(1)} ${yOf(point.cents).toFixed(1)}`).join(' ');
    const areaPath = `${linePoints} L${xOf(points.length - 1).toFixed(1)} ${zeroY.toFixed(1)} L${xOf(0).toFixed(1)} ${zeroY.toFixed(1)} Z`;
    svg.append(svgEl('path', { class: 'chart-area', d: areaPath, fill: `url(#${gradId})` }));
    svg.append(svgEl('path', { class: `chart-line ${seriesKey === 'expenses' ? 'chart-line--expenses' : seriesKey === 'net' ? 'chart-line--net' : ''}`, d: linePoints }));
    const cross = svgEl('line', { class: 'chart-cross', x1: 0, x2: 0, y1: top, y2: H - bottom });
    const dot = svgEl('circle', { class: 'chart-dot', r: 5, cx: 0, cy: 0 });
    svg.append(cross, dot, svgEl('rect', { class: 'chart-hit', x: left, y: top, width: innerW, height: innerH }));

    const tip = el('div', { class: 'chart-tip', hidden: true, role: 'status' });
    const live = el('div', { class: 'chart-live', 'aria-live': 'polite' });
    wrap.append(svg, tip, live);
    let active = points.length - 1;
    let keyboardActive = false;
    function hideTip() { tip.hidden = true; dot.setAttribute('class', 'chart-dot'); cross.setAttribute('class', 'chart-cross'); }
    function setActive(index) {
      active = Math.min(points.length - 1, Math.max(0, index));
      const point = points[active];
      const x = xOf(active);
      const y = yOf(point.cents);
      dot.setAttribute('cx', x.toFixed(1)); dot.setAttribute('cy', y.toFixed(1)); dot.setAttribute('class', 'chart-dot chart-dot--on');
      cross.setAttribute('x1', x.toFixed(1)); cross.setAttribute('x2', x.toFixed(1)); cross.setAttribute('class', 'chart-cross chart-cross--on');
      tip.replaceChildren(el('span', {}, formatDate(point.t)), el('strong', {}, money(point.cents)), el('span', { class: 'faint' }, seriesLabel));
      tip.hidden = false;
      tip.style.left = `${Math.min(88, Math.max(12, (x / W) * 100))}%`;
      tip.style.top = `${Math.max(14, (y / H) * 100)}%`;
      live.textContent = `${formatDate(point.t)}: ${seriesLabel} ${money(point.cents)}`;
    }
    svg.addEventListener('focus', () => { keyboardActive = true; });
    return card(title, 'reports', el('div', { class: 'chart-card' }, subtitle ? el('p', { class: 'card-sub' }, subtitle) : null, controls, wrap, foot));
  }

  // ---------- the Frontier Guide character ----------
  const GUIDE_SVG = `
<svg class="guide-svg" viewBox="0 0 220 260" role="img" aria-label="The Frontier Guide, a weathered western guide holding a ledger card">
  <ellipse class="g-shadow" cx="110" cy="244" rx="70" ry="11"></ellipse>
  <g class="g-bob">
    <ellipse class="g-glow" cx="110" cy="150" rx="96" ry="90"></ellipse>
    <path class="g-coat" d="M34 252 Q38 192 76 168 L144 168 Q182 192 186 252 Z"></path>
    <path class="g-lapel" d="M86 168 L110 200 L134 168 L124 166 L110 184 L96 166 Z"></path>
    <path class="g-bandana" d="M82 166 L138 166 L110 196 Z"></path>
    <g class="g-hand-wave">
      <path d="M158 214 Q172 202 178 188" fill="none" stroke="#5a4636" stroke-width="9" stroke-linecap="round"></path>
      <rect class="g-card" x="166" y="140" width="32" height="42" rx="2" transform="rotate(8 182 161)"></rect>
      <path d="M173 152 H191 M173 160 H189 M173 168 H186" stroke="#7d5c3f" stroke-width="2" stroke-linecap="round" transform="rotate(8 182 161)"></path>
      <ellipse class="g-hand" cx="180" cy="184" rx="8" ry="7"></ellipse>
    </g>
    <g class="g-head-tilt">
      <ellipse class="g-ear" cx="77" cy="114" rx="6" ry="9"></ellipse>
      <ellipse class="g-ear" cx="143" cy="114" rx="6" ry="9"></ellipse>
      <ellipse class="g-face" cx="110" cy="112" rx="33" ry="37"></ellipse>
      <path class="g-hat-crown" d="M76 76 Q82 30 110 28 Q138 30 144 76 Q110 66 76 76 Z"></path>
      <path class="g-hat-brim" d="M48 80 Q110 58 172 80 Q110 96 48 80 Z"></path>
      <path class="g-hat-band" d="M78 70 Q110 61 142 70 L142 78 Q110 69 78 78 Z"></path>
      <g class="g-eyes">
        <ellipse class="g-eye-white" cx="97" cy="108" rx="7" ry="5"></ellipse>
        <ellipse class="g-eye-white" cx="123" cy="108" rx="7" ry="5"></ellipse>
        <circle class="g-pupil" cx="98" cy="109" r="2.8"></circle>
        <circle class="g-pupil" cx="124" cy="109" r="2.8"></circle>
      </g>
      <path class="g-brow g-brow--l" d="M88 97 Q97 93 105 97"></path>
      <path class="g-brow g-brow--r" d="M115 97 Q123 93 132 97"></path>
      <path class="g-nose" d="M110 110 Q106 121 112 124"></path>
      <path class="g-mustache" d="M92 131 Q102 124 110 129 Q118 124 128 131 Q120 138 110 133 Q100 138 92 131 Z"></path>
      <g class="g-mouth">
        <path class="g-mouth-line" d="M101 140 Q110 143 119 140"></path>
        <path class="g-smile" d="M98 137 Q110 149 122 137"></path>
        <path class="g-frown" d="M100 144 Q110 138 120 144"></path>
      </g>
    </g>
  </g>
</svg>`;

  let moodTimer = null;
  function setGuideMood(mood = 'idle', resetMs = 0) {
    const stage = refs.view.querySelector('#guideStage');
    if (!stage) return;
    stage.dataset.mood = mood;
    clearTimeout(moodTimer);
    if (resetMs > 0) moodTimer = setTimeout(() => { if (stage.isConnected) stage.dataset.mood = 'idle'; }, resetMs);
  }

  // ---------- ledger rows ----------
  function sourceIcon(source) { return SOURCE_ICONS[source] || 'earnings'; }
  function txRow(entry, onOpen) {
    const out = entry.kind === 'expense' || entry.kind === 'payout' || entry.kind === 'reversal';
    const pending = entry.status === 'pending';
    const amountClass = pending ? 'tx-amount tx-amount--pending' : out ? 'tx-amount tx-amount--out' : 'tx-amount tx-amount--in';
    return el('button', { type: 'button', class: 'row-item', on: { click: () => onOpen(entry) }, 'aria-label': `${entry.label}, ${money(entry.amountCents)}, ${entry.status}. Open details.` },
      el('span', { class: `tx-icon ${out ? 'tx-icon--out' : ''}` }, icon(sourceIcon(entry.source), 'ic ic--sm')),
      el('span', { class: 'tx-main' },
        el('span', { class: 'tx-label' }, entry.label),
        el('span', { class: 'tx-meta' }, pill(entry.status, `pill--${entry.status}`), entry.sourceLabel, formatDay(entry.at), entry.eventId ? el('span', { class: 'citation' }, entry.eventId) : null)),
      el('span', { class: amountClass }, `${out ? '−' : '+'}${money(entry.amountCents)}`));
  }
  function statusExplain(entry) {
    if (entry.kind === 'reversal') return 'Reversal: a new event corrects an earlier verified earning. The original entry is unchanged; this negative entry carries the correction.';
    if (entry.status === 'pending') {
      if (entry.kind === 'payout') return 'Pending payout: a transfer request is recorded in your ledger. It is subtracted from Available balance only once its transaction is confirmed.';
      if (entry.kind === 'commission') return 'Pending commission: it was generated by a verified earning of a referred account and waits for approval before it can be withdrawn.';
      return 'Pending: the source verified this earning, and it waits for approval before it is in Available balance.';
    }
    if (entry.status === 'paid') return 'Paid: this commission has already been paid out, so it is part of your lifetime earnings and not of Available balance.';
    if (entry.status === 'confirmed') {
      if (entry.kind === 'expense') return 'Confirmed expense: it is already subtracted from Available balance.';
      if (entry.kind === 'payout') return 'Confirmed payout: its transaction was confirmed and it is already subtracted from Available balance.';
      if (entry.kind === 'commission') return 'Confirmed commission: approved, and counted in Available balance.';
      return 'Confirmed: this verified earning is approved, and counted in Total verified earnings and in Available balance.';
    }
    return 'This entry comes from your ledger.';
  }
  function openTransactionPanel(entry) {
    const out = entry.kind === 'expense' || entry.kind === 'payout' || entry.kind === 'reversal';
    const verification = entry.verification ? `${entry.verification.method || 'method'} · ${entry.verification.reference || ''}` : null;
    const body = el('div', { class: 'stack' },
      el('div', { class: 'row' }, pill(entry.status, `pill--${entry.status}`), pill(entry.kind, 'pill--info')),
      el('strong', { class: 'hero-figure', style: { fontSize: '30px' } }, `${out ? '−' : '+'}${money(entry.amountCents)}`),
      el('p', { class: 'muted small' }, statusExplain(entry)),
      el('div', { class: 'card' },
        fact('Description', entry.label),
        fact('Source', entry.sourceLabel),
        fact('Recorded', formatDateTime(entry.at)),
        fact('Asset', entry.asset),
        fact('Entry id', entry.id),
        entry.eventId ? fact('Event id', entry.eventId) : null,
        entry.externalId ? fact('Source reference', entry.externalId) : null,
        entry.type ? fact('Event type', entry.type) : null,
        entry.sourceEventId ? fact('From event', entry.sourceEventId) : null,
        entry.level ? fact('Commission level', `${entry.level} · rate ${Math.round((entry.rate || 0) * 1000) / 10}%`) : null,
        verification ? fact('Verification', verification) : null,
        entry.approvalEventId ? fact('Approval event', entry.approvalEventId) : null,
        entry.txHash ? fact('Transaction hash', entry.txHash) : null,
        entry.ref ? fact('Reference', entry.ref) : null,
        DATA.summary && DATA.summary.demo ? fact('Data', 'Sample workspace (demo)') : fact('Data', 'Account ledger')));
    openPanel(entry.label, body);
  }

  // ---------- recommendations ----------
  function insightFields(insight) {
    return el('dl', { class: 'insight-grid' },
      el('div', { class: 'insight-field insight-field--wide' }, el('dt', {}, 'Why this opportunity'), el('dd', {}, insight.why)),
      el('div', { class: 'insight-field' }, el('dt', {}, 'Expected time'), el('dd', {}, `${insight.expectedMinutes} min`)),
      el('div', { class: 'insight-field' }, el('dt', {}, 'Risk level'), el('dd', {}, insight.risk)),
      el('div', { class: 'insight-field' }, el('dt', {}, 'Potential gross income'), el('dd', {}, money(insight.potentialGrossCents))),
      el('div', { class: 'insight-field' }, el('dt', {}, 'Estimated net income'), el('dd', {}, money(insight.estimatedNetCents))),
      el('div', { class: 'insight-field' }, el('dt', {}, 'Required investment'), el('dd', {}, money(insight.requiredInvestmentCents))),
      el('div', { class: 'insight-field' }, el('dt', {}, 'Fees'), el('dd', {}, money(insight.feesCents))),
      el('div', { class: 'insight-field insight-field--wide' }, el('dt', {}, 'Verification status'), el('dd', {}, insight.verification)),
      el('div', { class: 'insight-field insight-field--wide' }, el('dt', {}, 'Source'), el('dd', {}, insight.source)));
  }
  function estimateNote() {
    const demo = DATA.summary && DATA.summary.demo;
    return el('p', { class: 'estimate-note' }, icon('alert', 'ic ic--sm'),
      el('span', {}, `Estimate — not guaranteed.${demo ? ' Sample estimate from the catalogue and your sample ledger.' : ' Computed from your ledger.'}`));
  }
  function insightCard(insight) {
    return el('article', { class: 'insight', dataset: { insightId: insight.id } },
      el('div', { class: 'row row--between' }, el('h3', { class: 'insight-title' }, insight.title), pill('Estimate', 'pill--pending')),
      el('p', { class: 'insight-summary' }, insight.summary),
      insightFields(insight),
      citationRow(insight.citations),
      el('div', { class: 'row' },
        insight.nextAction && insight.nextAction.view
          ? el('button', { type: 'button', class: 'btn btn--gold', on: { click: () => handleNextAction(insight.nextAction) } }, insight.nextAction.label || 'Open')
          : null),
      estimateNote());
  }
  function handleNextAction(nextAction) {
    closeTopOverlay();
    if (nextAction.view === 'gaming' && nextAction.id) {
      navigate('gaming');
      setTimeout(() => {
        const quest = DATA.quests && DATA.quests.quests ? DATA.quests.quests.find((row) => row.id === nextAction.id) : null;
        if (quest) openQuestPanel(quest);
      }, 500);
      return;
    }
    if (nextAction.view === 'earnings') state.earningsFilter = nextAction.action === 'pending' ? 'pending' : 'all';
    navigate(nextAction.view || 'overview');
  }

  // ---------- the Command Center (overview) ----------
  function renderOverview() {
    const summary = DATA.summary;
    const page = el('div', { class: 'page' });
    page.append(pageHead({
      eyebrow: 'Frontier Economy',
      title: 'Your economy, at a glance',
      sub: 'Every figure on this screen is computed from your event ledger. Open a card for the detail behind it.',
      actions: el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => refreshCurrent() } }, icon('refresh', 'ic ic--sm'), 'Refresh'),
    }));
    page.append(sampleNote());
    page.append(renderHero(summary));
    page.append(chartCard({
      title: 'Income over time',
      subtitle: `${DATA.series.seriesLabel} · ${DATA.series.from.slice(0, 10)} to ${DATA.series.to.slice(0, 10)}`,
      points: DATA.series.points, seriesLabel: DATA.series.seriesLabel,
      range: state.seriesRange, onRange: setRange, seriesKey: state.seriesKey, onSeries: setSeries,
      focusPrefix: 'range', idPrefix: 'chart',
    }));
    const below = el('div', { class: 'grid grid--2' });
    below.append(renderSourcesCard(summary.sources));
    below.append(renderRecommendationCard(summary.recommendation));
    below.append(renderReferralMini(summary.referral));
    below.append(renderQuestMini(summary.quests));
    below.append(renderRecentCard(summary.recent));
    below.append(renderAuditMini(summary.audit));
    page.append(below);
    return page;
  }

  function renderHero(summary) {
    const totals = summary.totals;
    const perf = totals.monthlyPerformance;
    const crypto = summary.crypto;
    const change = perf.changePct;
    const changeTone = change == null ? '' : change >= 0 ? 'good' : 'bad';
    return el('section', { class: 'hero-card', 'aria-label': 'Your economy at a glance' },
      el('div', { class: 'hero-grid' },
        el('div', { class: 'hero-main' },
          el('span', { class: 'hero-label' }, 'Total verified earnings'),
          el('strong', { class: 'hero-figure hero-figure--gold', 'data-figure': 'total-earned' }, money(totals.totalEarnedCents)),
          el('p', { class: 'hero-explain' }, summary.demo ? 'Approved verified earnings and commission in your sample ledger.' : `Approved verified earnings and commission in the ledger of ${summary.account || 'your account'}.`),
          el('div', { class: 'tile tile--solid' },
            el('span', { class: 'tile-label' }, 'Available balance'),
            el('strong', { class: 'tile-value tile-value--gold', 'data-figure': 'available' }, money(totals.availableCents)),
            el('span', { class: 'tile-sub' }, 'Available to withdraw now. Confirmed expenses and confirmed payouts are already subtracted.')),
          el('p', { class: 'hero-explain' }, 'Pending earnings are verified, and they are not available to withdraw until they are approved.')),
        el('div', { class: 'hero-side' },
          tile({ label: 'Pending earnings', value: money(totals.pendingCents), sub: 'Verified, waiting for approval — not withdrawable yet.', tone: 'pending', figure: 'pending' }),
          tile({ label: 'Monthly performance', value: change == null ? '—' : percentChange(change), sub: `This month ${money(perf.currentCents)} against last month ${money(perf.previousCents)}.`, tone: changeTone, figure: 'performance' }),
          tile({
            label: 'Total crypto assets',
            value: crypto.totalUsdCents == null ? 'Unavailable' : money(crypto.totalUsdCents),
            sub: crypto.source === 'live' ? 'Read live from the wallet service. Market value — kept apart from your ledger balance.'
              : crypto.source === 'sample' ? 'Sample portfolio value — the wallet service was not read.'
                : `${crypto.reason || 'The wallet service did not answer.'} No sample figure stands in for it.`,
            figure: 'crypto',
          }),
          tile({ label: 'Income sources', value: String(summary.sources.length), sub: 'Where your approved income comes from.', figure: 'sources' }))));
  }

  function renderSourcesCard(sources) {
    const body = el('div', { class: 'stack' });
    if (!sources.length) body.append(emptyState('earnings', 'No approved income yet', 'Income appears here as soon as a verified earning is approved in your ledger.'));
    else {
      for (const row of sources) {
        body.append(el('div', { class: 'source-row' },
          el('div', { class: 'source-head' }, el('span', { class: 'source-name' }, row.label), el('span', { class: 'source-value' }, money(row.cents))),
          el('div', { class: 'source-bar', role: 'img', 'aria-label': `${row.label}: ${row.share}% of approved income` }, el('div', { class: 'source-fill', style: { width: `${Math.max(2, row.share)}%` } })),
          el('div', { class: 'source-meta' }, el('span', {}, `${row.share}% of approved income`), el('span', {}, 'Approved only'))));
      }
    }
    body.append(el('div', { class: 'card-foot' }, el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => navigate('earnings') } }, 'Open earnings', icon('chevron', 'ic ic--sm'))));
    return card('Income sources', 'earnings', body);
  }

  function renderRecommendationCard(recommendation) {
    if (!recommendation) return card('Recommended next step', 'spark', emptyState('spark', 'No recommendation yet', 'Record a verified earning and the Frontier Guide will read the next step from it.'));
    const body = el('div', { class: 'stack' },
      el('div', { class: 'row' }, pill('Estimate — not guaranteed', 'pill--pending')),
      el('h3', { class: 'insight-title' }, recommendation.title),
      el('p', { class: 'insight-summary' }, recommendation.summary),
      el('div', { class: 'grid grid--2' },
        tile({ label: 'Potential gross', value: money(recommendation.potentialGrossCents), sub: 'Before fees and time.' }),
        tile({ label: 'Estimated net', value: money(recommendation.estimatedNetCents), sub: 'What is left after known fees.' })),
      el('p', { class: 'small muted' }, `About ${recommendation.expectedMinutes} minutes · Risk: ${recommendation.risk.toLowerCase()} · Source: ${recommendation.source}`),
      citationRow(recommendation.citations),
      estimateNote(),
      el('div', { class: 'card-foot' },
        recommendation.nextAction && recommendation.nextAction.view
          ? el('button', { type: 'button', class: 'btn btn--gold btn--sm', on: { click: () => handleNextAction(recommendation.nextAction) } }, recommendation.nextAction.label || 'Open')
          : null,
        el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => navigate('guide') } }, icon('guide', 'ic ic--sm'), 'Ask the Guide')));
    return card('Recommended next step', 'spark', body);
  }

  function renderReferralMini(referral) {
    const commission = referral.commission;
    const body = el('div', { class: 'stack' },
      el('div', { class: 'grid grid--3' },
        tile({ label: 'Direct', value: String(referral.directReferrals), sub: 'People you invited.' }),
        tile({ label: 'Network', value: String(referral.totalMembers), sub: `${referral.activeMembers} active members.` }),
        tile({ label: 'Pending commission', value: money(commission.pendingCents), sub: 'Waiting for approval.', tone: 'pending' })),
      el('div', { class: 'card-foot' }, el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => navigate('referral') } }, 'Open referral network', icon('chevron', 'ic ic--sm'))));
    return card('Referral network', 'referral', body);
  }

  function renderQuestMini(quests) {
    const body = el('div', { class: 'stack' });
    body.append(el('div', { class: 'row row--between' },
      el('span', { class: 'muted small' }, `Level ${quests.progress.level} · ${quests.progress.xpIntoLevel}/${quests.progress.xpForNext} XP`),
      el('span', { class: 'faint small' }, `${quests.available} quests open`)));
    if (quests.active.length) {
      const list = el('div', { class: 'list' });
      for (const quest of quests.active) {
        list.append(el('div', { class: 'row-item' }, el('span', { class: 'tx-icon' }, icon('gaming', 'ic ic--sm')),
          el('span', { class: 'tx-main' }, el('span', { class: 'tx-label' }, quest.title), el('span', { class: 'tx-meta' }, pill('Active', 'pill--active'), quest.platform))));
      }
      body.append(list);
    } else {
      body.append(el('p', { class: 'muted small' }, 'No quest is in progress. Pick one from the quest board to track its XP and points here.'));
    }
    body.append(el('div', { class: 'card-foot' }, el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => navigate('gaming') } }, 'Open quests', icon('chevron', 'ic ic--sm'))));
    return card('Active quests', 'gaming', body);
  }

  function renderRecentCard(recent) {
    const body = el('div', { class: 'stack' });
    if (!recent.length) body.append(emptyState('earnings', 'No transactions yet', 'Entries appear here as soon as a verified earning event is recorded in your ledger.'));
    else {
      const list = el('div', { class: 'list' });
      for (const entry of recent) list.append(txRow(entry, openTransactionPanel));
      body.append(list);
    }
    body.append(el('div', { class: 'card-foot' }, el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => navigate('earnings') } }, 'All earnings', icon('chevron', 'ic ic--sm'))));
    return card('Recent transactions', 'reports', body);
  }

  function renderAuditMini(audit) {
    const body = el('div', { class: 'stack' },
      el('div', { class: 'row row--between' },
        el('span', { class: 'small muted' }, `${audit.length} events · hash chain ${audit.integrity ? 'verified' : 'broken'}`),
        pill(audit.integrity ? 'Integrity verified' : 'Tamper found', audit.integrity ? 'pill--confirmed' : 'pill--failed')),
      el('p', { class: 'small faint', style: { margin: '0' } }, `Head: ${shortHash(audit.head)}`),
      el('div', { class: 'card-foot' }, el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => navigate('reports') } }, 'Open the audit trail', icon('chevron', 'ic ic--sm'))));
    return card('Ledger audit trail', 'shield', body);
  }

  // ---------- Earnings ----------
  function renderEarnings() {
    const ledger = DATA.ledger;
    const totals = ledger.totals;
    const page = el('div', { class: 'page' });
    page.append(pageHead({
      eyebrow: 'My earnings',
      title: 'Every entry, every source',
      sub: 'The full ledger behind your balances. Every entry came from a verified earning event; open one for its events, or export the ledger.',
      actions: [
        el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => refreshCurrent() } }, icon('refresh', 'ic ic--sm'), 'Refresh'),
        el('button', { type: 'button', class: 'btn btn--gold btn--sm', on: { click: exportLedgerCsv } }, icon('reports', 'ic ic--sm'), 'Export CSV'),
      ],
    }));
    page.append(sampleNote());
    page.append(el('div', { class: 'grid grid--4' },
      tile({ label: 'Total verified earnings', value: money(totals.totalEarnedCents), sub: 'Approved verified earnings and commission.', tone: 'gold' }),
      tile({ label: 'Available balance', value: money(totals.availableCents), sub: 'Available to withdraw now.', tone: 'good' }),
      tile({ label: 'Pending earnings', value: money(totals.pendingCents), sub: 'Verified, waiting for approval.', tone: 'pending' }),
      tile({ label: 'Expenses', value: money(totals.expensesCents), sub: 'Already subtracted from available.', tone: 'bad' }),
      tile({ label: 'Confirmed payouts', value: money(totals.payoutsCents), sub: 'Already subtracted from available.' }),
      tile({ label: 'Pending payouts', value: money(totals.pendingPayoutsCents ?? 0), sub: 'Transfer requests waiting for confirmation.' })));
    page.append(el('p', { class: 'sample-note' }, icon('info', 'ic ic--sm'),
      el('span', {}, 'Every entry here comes from a verified earning event in your ledger. A verified earning waits for approval before it is available to withdraw; a reversal is its own entry and never rewrites the one it corrects.')));
    page.append(renderSourcesCard(DATA.summary.sources));

    const filterRow = el('div', { class: 'chips', role: 'group', 'aria-label': 'Filter transactions' });
    for (const [key, label] of [['all', 'All'], ['income', 'Income'], ['pending', 'Pending'], ['outgoing', 'Outgoing']]) {
      filterRow.append(el('button', { type: 'button', class: 'chip chip--sm', 'aria-pressed': String(state.earningsFilter === key), dataset: { focusKey: `earnings-filter-${key}` },
        on: { click: () => { state.earningsFilter = key; paint('earnings', { force: true, focusKey: `earnings-filter-${key}` }); } } }, label));
    }
    const rows = ledger.entries.filter((entry) => {
      if (state.earningsFilter === 'income') return entry.kind === 'income' || entry.kind === 'commission' || entry.kind === 'reversal';
      if (state.earningsFilter === 'pending') return entry.status === 'pending';
      if (state.earningsFilter === 'outgoing') return entry.kind === 'expense' || entry.kind === 'payout';
      return true;
    });
    const list = el('div', { class: 'list' });
    if (rows.length) for (const entry of rows) list.append(txRow(entry, openTransactionPanel));
    else list.append(emptyState('reports', 'Nothing in this filter', 'Choose another filter to see the rest of your ledger.'));
    page.append(card('Income history', 'reports', el('div', { class: 'stack' },
      el('div', { class: 'row row--between' },
        el('p', { class: 'card-sub', style: { margin: '0' } }, `${rows.length} of ${ledger.entries.length} entries`),
        filterRow),
      list)));
    page.append(el('div', { class: 'card' },
      el('header', { class: 'card-head' }, el('h2', { class: 'card-title' }, icon('earnings'), 'Source detail')),
      el('div', { class: 'stack' },
        ...DATA.summary.sources.map((row) => fact(row.label, `${money(row.cents)} · ${row.share}%`)),
        fact('Expenses', money(totals.expensesCents)),
        fact('Confirmed payouts', money(totals.payoutsCents)),
        fact('Ledger integrity', ledger.integrity && ledger.integrity.ok ? 'Hash chain verified' : 'Hash chain broken — open Reports'),
        el('p', { class: 'small faint' }, 'Every one of these figures is computed by the economy service from the events in your ledger.'))));
    return page;
  }

  function exportLedgerCsv() {
    const ledger = DATA.ledger;
    if (!ledger || !ledger.entries.length) { toast('There is nothing in your ledger to export yet.'); return; }
    const quote = (value) => `"${String(value == null ? '' : value).replace(/"/g, '""')}"`;
    const lines = ['entry_id,event_id,recorded,kind,source,label,amount_cents,amount_usd,status,asset,reference,exchange,approval_event,tx_hash'];
    for (const entry of ledger.entries) {
      lines.push([
        quote(entry.id), quote(entry.eventId || ''), quote(entry.at), quote(entry.kind), quote(entry.source), quote(entry.label),
        String(entry.amountCents), quote((entry.amountCents / 100).toFixed(2)), quote(entry.status), quote(entry.asset),
        quote(entry.ref || ''), quote(entry.sourceEventId || ''), quote(entry.approvalEventId || ''), quote(entry.txHash || ''),
      ].join(','));
    }
    downloadFile('aigameria-economy-ledger.csv', `${lines.join('\n')}\n`, 'text/csv;charset=utf-8');
    toast('Your ledger was exported as a CSV file.');
  }

  // ---------- the Frontier Guide ----------
  function renderGuide() {
    const advisor = DATA.advisor;
    const page = el('div', { class: 'page' });
    page.append(pageHead({
      eyebrow: 'AIGAMERIA Frontier AI',
      title: 'The Frontier Guide',
      sub: 'Ask about your economy. Every answer comes from your ledger and cites its event ids; every suggestion is an estimate, not a guarantee.',
      actions: el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => refreshCurrent() } }, icon('refresh', 'ic ic--sm'), 'Refresh'),
    }));
    page.append(sampleNote());
    const lastGuide = [...advisor.messages].reverse().find((message) => message.role === 'guide');
    page.append(el('section', { class: 'card', 'aria-label': 'The Frontier Guide' },
      el('div', { class: 'guide-hero' },
        el('div', { class: 'guide-stage', id: 'guideStage', dataset: { mood: 'idle' }, html: GUIDE_SVG }),
        el('div', { class: 'guide-bubble' },
          el('span', { class: 'bubble-tag' }, icon('spark', 'ic ic--sm'), 'Your guide'),
          el('h2', {}, 'How can I help your economy?'),
          el('p', {}, lastGuide ? lastGuide.text : 'Ask me about pending earnings, your income sources, referrals or the wallet.'),
          lastGuide ? citationRow(lastGuide.citations) : null))));

    const chatLog = el('div', { class: 'chat', id: 'chatLog', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation with the Frontier Guide' });
    for (const message of advisor.messages) chatLog.append(messageRow(message));
    const input = el('input', { id: 'guideInput', name: 'question', type: 'text', placeholder: 'Ask about pending earnings, income sources, referrals or the wallet', autocomplete: 'off', 'aria-label': 'Your question for the Frontier Guide', dataset: { focusKey: 'guide-input' } });
    const form = el('form', { class: 'composer', on: { submit: async (event) => {
      event.preventDefault();
      const question = input.value.trim();
      if (!question) { toast('Ask the Guide a question first.'); return; }
      if (state.busy) return;
      state.busy = true;
      setGuideMood('talking');
      try {
        const answer = await api.post('advisor/ask', { question });
        if (answer && answer.messages) DATA.advisor.messages = answer.messages;
        state.busy = false;
        await paint('guide', { force: true, focusKey: 'guide-input' });
        setGuideMood(answer && answer.recommendation ? 'happy' : answer && answer.error ? 'warning' : 'idle', 5000);
        scrollChatToEnd();
        toast(answer && answer.source === 'model' ? 'The Guide answered from your ledger with a model.' : 'The Guide answered from your ledger.');
      } catch (error) {
        state.busy = false;
        setGuideMood('warning', 3200);
        toast((error && error.message) || 'The Guide could not answer. Try again.');
      }
    } } }, input, el('button', { type: 'submit', class: 'btn btn--gold', 'aria-label': 'Send your question' }, icon('send', 'ic ic--sm')));

    const suggestions = el('div', { class: 'suggestions' });
    for (const suggestion of advisor.suggestions) {
      suggestions.append(el('button', { type: 'button', class: 'chip', on: { click: () => { const field = document.getElementById('guideInput'); if (field) { field.value = suggestion; field.focus(); } } } }, suggestion));
    }
    page.append(card('Conversation', 'guide', el('div', { class: 'stack' },
      chatLog, form, suggestions,
      el('p', { class: 'small faint' }, advisor.modelConfigured
        ? 'A model endpoint is configured: its answer is kept only when it cites a ledger event and every figure in it exists in your ledger; otherwise the answer computed from the ledger stands.'
        : 'No model endpoint is configured: every answer is computed from your ledger and cites its event ids. A model never invents income, balances or opportunities.'))));
    const insights = el('div', { class: 'stack' });
    if (advisor.insights.length) for (const insight of advisor.insights) insights.append(insightCard(insight));
    else insights.append(emptyState('spark', 'No recommendations yet', 'Once there is income in your ledger, the Guide lists the next steps it reads from it.'));
    page.append(card('Recommended next steps', 'spark', insights));
    return page;
  }

  function messageRow(message) {
    const guide = message.role === 'guide';
    const source = message.source === 'model' ? `written by ${message.model || 'a model'}` : message.source === 'deterministic' ? 'computed from your ledger' : '';
    return el('div', { class: `msg ${guide ? 'msg--guide' : 'msg--user'} msg-enter` },
      el('div', { class: 'msg-text' }, message.text),
      guide ? citationRow(message.citations) : null,
      message.groundingError ? el('span', { class: 'small faint' }, `A model answer was not kept: ${message.groundingError}`) : null,
      el('span', { class: 'msg-time' }, `${guide ? 'Frontier Guide' : 'You'} · ${formatDateTime(message.at)}${source ? ` · ${source}` : ''}`));
  }
  function scrollChatToEnd() { const chat = document.getElementById('chatLog'); if (chat) chat.scrollTop = chat.scrollHeight; }

  // ---------- Gaming & Quests ----------
  function renderGaming() {
    const quests = DATA.quests;
    const page = el('div', { class: 'page' });
    page.append(pageHead({
      eyebrow: 'Gaming income',
      title: 'Quests, XP and rewards',
      sub: 'Quests carry XP and points. Money is paid only from a verified earning event of the quest source — completing a quest never creates money.',
      actions: el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => refreshCurrent() } }, icon('refresh', 'ic ic--sm'), 'Refresh'),
    }));
    page.append(sampleNote());
    page.append(renderProgressCard(quests.progress));

    const categoryChips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Quest categories' });
    for (const category of ['All', ...quests.categories]) {
      categoryChips.append(el('button', { type: 'button', class: 'chip', 'aria-pressed': String(state.questCategory === category), dataset: { focusKey: `quest-cat-${category}` },
        on: { click: () => { state.questCategory = category; paint('gaming', { force: true, focusKey: `quest-cat-${category}` }); } } }, category));
    }
    page.append(card('Quest categories', 'gaming', categoryChips));
    const visible = quests.quests.filter((quest) => state.questCategory === 'All' || quest.category === state.questCategory);
    const grid = el('div', { class: 'quest-grid' });
    if (visible.length) for (const quest of visible) grid.append(renderQuestCard(quest));
    else grid.append(emptyState('gaming', 'No quest in this category', 'Pick another category to see the quests that are open.'));
    page.append(grid);
    return page;
  }

  function renderProgressCard(progress) {
    const xpPct = Math.round((progress.xpIntoLevel / progress.xpForNext) * 100);
    const badges = el('div', { class: 'badge-row' });
    for (const achievement of progress.achievements) {
      badges.append(el('span', { class: `badge ${achievement.earned ? '' : 'badge--locked'}`, title: achievement.earned ? achievement.note : `Locked — ${achievement.note}` },
        icon(achievement.earned ? 'trophy' : 'lock', 'ic ic--sm'), `${achievement.name}${achievement.earned ? '' : ' — locked'}`));
    }
    const body = el('div', { class: 'progress-card' },
      el('div', { class: 'level-row' },
        el('div', { class: 'level-seal', 'aria-label': `Level ${progress.level}` }, String(progress.level)),
        el('div', { class: 'stack', style: { flex: '1 1 200px' } },
          el('div', { class: 'row row--between' }, el('strong', {}, `Level ${progress.level}`), el('span', { class: 'faint small' }, `${progress.completed} quests completed`)),
          el('div', { class: 'xp-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(progress.xpForNext), 'aria-valuenow': String(progress.xpIntoLevel), 'aria-label': 'XP to the next level' },
            el('div', { class: 'xp-fill', style: { width: `${xpPct}%` } })),
          el('div', { class: 'xp-meta' }, el('span', {}, `${progress.xpIntoLevel} / ${progress.xpForNext} XP`), el('span', {}, `Next level at ${progress.xpForNext} XP`)))),
      el('div', { class: 'grid grid--3' },
        tile({ label: 'XP', value: String(progress.xp), sub: 'Progress toward your next level. XP is not money.' }),
        tile({ label: 'Points', value: String(progress.points), sub: 'Points for rewards and badges. Points are not cash.' }),
        tile({ label: 'Quest money in ledger', value: money(progress.pendingRewardsCents + progress.confirmedRewardsCents), sub: `${money(progress.pendingRewardsCents)} pending approval, ${money(progress.confirmedRewardsCents)} approved — from verified earning events only.`, tone: 'gold' })),
      badges);
    return card('Your trail progress', 'trophy', body);
  }

  function renderQuestCard(quest) {
    const meta = el('dl', { class: 'quest-meta' },
      el('div', { class: 'quest-bit' }, el('dt', {}, 'Time'), el('dd', {}, `~${quest.minutes} min`)),
      el('div', { class: 'quest-bit' }, el('dt', {}, 'Difficulty'), el('dd', {}, quest.difficulty)),
      el('div', { class: 'quest-bit' }, el('dt', {}, 'XP reward'), el('dd', {}, `${quest.xp} XP`)),
      el('div', { class: 'quest-bit' }, el('dt', {}, 'Points reward'), el('dd', {}, `${quest.points} points`)),
      el('div', { class: 'quest-bit' }, el('dt', {}, 'Reward on offer'), el('dd', {}, quest.rewardCents > 0 ? money(quest.rewardCents) : 'None — XP and points only')),
      el('div', { class: 'quest-bit' }, el('dt', {}, 'Payment asset'), el('dd', {}, quest.asset)),
      el('div', { class: 'quest-bit' }, el('dt', {}, 'Verification'), el('dd', {}, quest.verification)),
      el('div', { class: 'quest-bit' }, el('dt', {}, 'Withdrawal'), el('dd', {}, quest.withdrawal)));
    const actions = el('div', { class: 'quest-actions' });
    if (quest.status === 'available') {
      actions.append(el('button', { type: 'button', class: 'btn btn--gold btn--sm', dataset: { focusKey: `quest-accept-${quest.id}` }, on: { click: action(async () => { await acceptQuest(quest); }) } }, 'Accept quest'));
    } else if (quest.status === 'active') {
      actions.append(el('button', { type: 'button', class: 'btn btn--gold btn--sm', dataset: { focusKey: `quest-complete-${quest.id}` }, on: { click: action(async () => { await completeQuest(quest); }) } }, 'Mark complete'));
    }
    actions.append(el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => openQuestPanel(quest) } }, 'Details'));
    return el('article', {
      class: `quest ${quest.status === 'active' ? 'quest--active' : ''} ${quest.status === 'completed' ? 'quest--completed' : ''}`,
      dataset: { questId: quest.id },
    },
      el('div', { class: 'quest-head' }, el('span', { class: 'pill pill--info' }, quest.category),
        pill(quest.status === 'available' ? 'Open' : quest.status === 'active' ? 'Active' : 'Completed', quest.status === 'completed' ? 'pill--confirmed' : quest.status === 'active' ? 'pill--pending' : '')),
      el('h3', { class: 'quest-title' }, quest.title),
      el('p', { class: 'small faint' }, quest.platform),
      el('p', { class: 'quest-desc' }, quest.description),
      meta, actions);
  }

  function openQuestPanel(quest) {
    const body = el('div', { class: 'stack' },
      el('div', { class: 'row' }, pill(quest.category, 'pill--info'), pill(quest.status === 'available' ? 'Open' : quest.status === 'active' ? 'Active' : 'Completed', quest.status === 'completed' ? 'pill--confirmed' : quest.status === 'active' ? 'pill--pending' : '')),
      el('p', { class: 'quest-desc' }, quest.description),
      el('div', { class: 'card' },
        fact('Platform', quest.platform),
        fact('Estimated time', `~${quest.minutes} minutes`),
        fact('Difficulty', quest.difficulty),
        fact('XP reward', `${quest.xp} XP (level progress, not money)`),
        fact('Points reward', `${quest.points} points (non-cash rewards)`),
        fact('Reward on offer', quest.rewardCents > 0 ? `${money(quest.rewardCents)} — paid only when a verified earning event of the quest source arrives` : 'None — XP and points only'),
        fact('Payment asset', quest.asset),
        fact('Verification status', quest.verification),
        fact('Withdrawal conditions', quest.withdrawal),
        fact('What completing it adds', 'XP and points only. Completing a quest never creates money in your ledger.')));
    openPanel(quest.title, body);
  }

  async function acceptQuest(quest) {
    const answer = await api.post(`quests/${quest.id}/accept`, {});
    if (answer && answer.quest) quest.status = answer.quest.status;
    if (answer && answer.progress && DATA.quests) DATA.quests.progress = answer.progress;
    await paint('gaming', { force: true, focusKey: `quest-accept-${quest.id}` });
    toast(`“${quest.title}” is now active. Finish it and mark it complete.`);
  }
  async function completeQuest(quest) {
    const answer = await api.post(`quests/${quest.id}/complete`, {});
    await paint('gaming', { force: true, focusKey: `quest-complete-${quest.id}` });
    flashQuest(quest.id, quest.xp);
    if (answer && answer.levelUp) openLevelUp(answer.levelUp, answer.progress);
    toast(answer && answer.rewardNote ? answer.rewardNote : 'Quest marked complete: XP and points were added and no money was created.');
  }
  function flashQuest(questId, xp) {
    const node = refs.view.querySelector(`[data-quest-id="${questId}"]`);
    if (!node) return;
    node.classList.add('quest--flash');
    if (xp > 0 && !motionOff()) node.append(el('span', { class: 'coin-pop', 'aria-hidden': 'true' }, `+${xp} XP`));
    setTimeout(() => node.classList.remove('quest--flash'), 1000);
  }
  function openLevelUp(levelUp, progress) {
    openModal('Level up!', el('div', { class: 'stack', style: { textAlign: 'center' } },
      el('div', { class: 'level-seal level-seal--up', style: { margin: '0 auto' } }, String(levelUp.to)),
      el('h3', { class: 'insight-title' }, `You reached level ${levelUp.to}`),
      el('p', { class: 'muted small' }, `XP moved you from level ${levelUp.from} to level ${levelUp.to}. XP is progress, not money — your points and pending rewards are counted separately.`),
      el('p', { class: 'faint small' }, progress ? `${progress.points} points · ${progress.completed} quests completed` : ''),
      el('button', { type: 'button', class: 'btn btn--gold', on: { click: () => closeOverlay(refs.modal) } }, 'Keep going')));
  }

  // ---------- Wallet ----------
  function renderWallet() {
    const wallet = DATA.wallet;
    const ledger = wallet.ledger;
    const page = el('div', { class: 'page' });
    page.append(pageHead({
      eyebrow: 'Wallet centre',
      title: 'Crypto assets and transfers',
      sub: 'Market value, available balance, locked assets and unconfirmed income are four different numbers — each one is shown on its own, and a missing figure is never replaced with a sample one.',
      actions: el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => refreshCurrent() } }, icon('refresh', 'ic ic--sm'), 'Refresh'),
    }));
    page.append(sampleNote(wallet.note));
    page.append(el('div', { class: 'grid grid--4' },
      tile({
        label: 'Market value',
        value: ledger.marketValueCents == null ? 'Unavailable' : money(ledger.marketValueCents),
        sub: wallet.source === 'live' ? 'Read live from the wallet service.' : wallet.source === 'sample' ? 'Sample portfolio value — not a live quote.' : `${wallet.reason || 'The wallet service did not answer.'} No sample figure is shown.`,
        tone: 'gold',
      }),
      tile({ label: 'Available ledger balance', value: money(ledger.availableCents), sub: 'Cash you can request to withdraw.' }),
      tile({ label: 'Locked in staking', value: ledger.lockedCents == null ? 'Unavailable' : money(ledger.lockedCents), sub: ledger.lockedCents == null ? 'No staking position is read.' : 'Not transferable until it unlocks.' }),
      tile({ label: 'Unconfirmed income', value: money(ledger.pendingIncomeCents), sub: 'Verified earnings waiting for approval — not in the wallet yet.', tone: 'pending' })));
    const sourcePill = wallet.source === 'live' ? pill('Live wallet service', 'pill--live') : wallet.source === 'sample' ? pill('Sample portfolio', 'pill--sample') : pill('Wallet unavailable', 'pill--info');
    page.append(el('div', { class: 'wallet-head' },
      el('div', { class: 'row' }, sourcePill, wallet.reason ? el('span', { class: 'faint small' }, wallet.reason) : null),
      el('span', { class: 'faint small' }, 'Watch-only: AIGAMERIA holds no key and signs nothing.')));

    const walletsCard = el('div', { class: 'stack' });
    for (const row of wallet.portfolio.tokens) {
      walletsCard.append(el('div', { class: 'wallet-row' },
        el('div', { class: 'wallet-row-main' },
          el('span', { class: 'wallet-name' }, `${row.symbol || row.chain} wallet`, row.live ? pill('Live', 'pill--live') : pill('Sample', 'pill--sample')),
          row.address ? el('span', { class: 'address' }, row.address) : el('span', { class: 'faint small' }, row.label || 'Sample position'),
          row.usdReason ? el('span', { class: 'inline-error' }, row.usdReason) : null),
        el('strong', { class: 'tx-amount' }, row.usdCents == null ? 'No dollar value' : money(row.usdCents))));
    }
    for (const linked of wallet.linked) {
      walletsCard.append(el('div', { class: 'wallet-row' },
        el('div', { class: 'wallet-row-main' },
          el('span', { class: 'wallet-name' }, linked.label || `${linked.chain} wallet`, pill(linked.selfCustody ? 'Self-custody · watch-only' : 'Watch-only', 'pill--info')),
          el('span', { class: 'address' }, linked.address),
          el('span', { class: 'faint small' }, 'Address only — no key is kept on the server.')),
        el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: action(async () => { await api.del(`wallet/${linked.id}`); await paint('wallet', { force: true }); toast('The wallet was removed from this workspace.'); }) } }, 'Remove')));
    }
    if (!walletsCard.children.length) walletsCard.append(emptyState('wallet', 'No wallet yet', wallet.source === 'unavailable' ? 'The wallet service is unavailable, and no address is linked to this account yet.' : 'Connect an address you already hold, or create a self-custody wallet on this device.'));

    const networkOptions = wallet.networks.map((network) => el('option', { value: network.id }, `${network.name} (${network.symbol})`));
    const connectNetwork = el('select', { name: 'chain' }, ...networkOptions);
    const connectAddress = el('input', { name: 'address', type: 'text', placeholder: 'Wallet address', autocomplete: 'off', spellcheck: 'false' });
    const connectLabel = el('input', { name: 'label', type: 'text', placeholder: 'Name this wallet (optional)', maxlength: '40', autocomplete: 'off' });
    const connectForm = el('form', { class: 'form', on: { submit: async (event) => {
      event.preventDefault();
      const address = connectAddress.value.trim();
      if (!address) { toast('Enter a wallet address first.'); return; }
      try {
        await api.post('wallet/link', { address, chain: connectNetwork.value, label: connectLabel.value });
        await paint('wallet', { force: true });
        toast('The address is linked as watch-only. Only the address was sent.');
      } catch (error) { toast((error && error.message) || 'That wallet could not be linked. Check the address and network, then try again.'); }
    } } },
      el('div', { class: 'field-row' },
        el('div', { class: 'field' }, el('label', {}, 'Network'), connectNetwork),
        el('div', { class: 'field' }, el('label', {}, 'Wallet name'), connectLabel)),
      el('div', { class: 'field' }, el('label', {}, 'Address'), connectAddress, el('p', { class: 'field-hint' }, 'The address is checked against its own network before it is kept.')),
      el('div', { class: 'form-actions' }, el('button', { type: 'submit', class: 'btn' }, icon('link', 'ic ic--sm'), 'Connect existing wallet')));

    const createLabel = el('input', { name: 'label', type: 'text', placeholder: 'Name this wallet (optional)', maxlength: '40', autocomplete: 'off' });
    const createForm = el('form', { class: 'form', on: { submit: async (event) => {
      event.preventDefault();
      try { await createSelfCustodyWallet(createLabel.value); } catch (error) { toast((error && error.message) || 'The wallet could not be created on this device. Try again, or connect an existing wallet.'); }
    } } },
      el('div', { class: 'field' }, el('label', {}, 'Wallet name'), createLabel),
      el('p', { class: 'field-hint' }, 'The key is made on this device on the Solana network with the browser’s own Web Crypto. It never reaches the server: only the address is sent.'),
      el('div', { class: 'form-actions' }, el('button', { type: 'submit', class: 'btn' }, icon('lock', 'ic ic--sm'), 'Create self-custody wallet')));

    page.append(el('div', { class: 'grid grid--2' },
      card('Wallets', 'wallet', walletsCard),
      el('div', { class: 'stack' }, card('Connect an existing wallet', 'link', connectForm), card('Create a self-custody wallet', 'lock', createForm))));

    const portfolio = el('div', { class: 'grid grid--2' });
    const tokensCard = el('div', { class: 'asset-grid' });
    for (const row of wallet.portfolio.tokens) {
      tokensCard.append(el('div', { class: 'asset' },
        el('span', { class: 'asset-symbol' }, row.symbol || row.chain, row.live ? pill('Live', 'pill--live') : pill('Sample', 'pill--sample')),
        el('span', { class: 'asset-amount' }, row.amount == null ? 'Balance' : `${row.amount} ${row.symbol || ''}`),
        el('strong', { class: 'asset-usd' }, row.usdCents == null ? 'No dollar value' : money(row.usdCents)),
        row.usdReason ? el('span', { class: 'inline-error' }, row.usdReason) : null));
    }
    if (!tokensCard.children.length) tokensCard.append(emptyState('wallet', wallet.source === 'unavailable' ? 'No live balance is shown' : 'No tokens', wallet.source === 'unavailable' ? `${wallet.reason || 'The wallet service did not answer.'} The ledger below is still yours.` : 'No token position is read for this wallet.'));
    portfolio.append(card('Tokens', 'wallet', tokensCard));
    const othersCard = el('div', { class: 'stack' });
    const sections = [
      ['NFT portfolio', wallet.portfolio.nfts, (row) => `${row.name} · ${row.chain || ''} · ${row.usdCents ? money(row.usdCents) : 'No dollar value'} · ${row.note || ''}`],
      ['Staking', wallet.portfolio.staking, (row) => `${row.amount} ${row.asset} · ${money(row.usdCents)} · locked until ${formatDate(row.lockedUntil)} · ${row.note || ''}`],
      ['Vesting', wallet.portfolio.vesting, (row) => `${row.amount} ${row.asset} · ${row.usdCents ? money(row.usdCents) : 'No dollar value'} · ${row.note || ''}`],
    ];
    for (const [title, rows, line] of sections) {
      if (!rows.length) { othersCard.append(el('p', { class: 'small faint' }, `${title}: nothing is read for this wallet.`)); continue; }
      othersCard.append(el('h3', { class: 'section-title' }, title));
      const list = el('div', { class: 'list' });
      for (const row of rows) list.append(el('div', { class: 'row-item' }, el('span', { class: 'tx-icon' }, icon('wallet', 'ic ic--sm')), el('span', { class: 'tx-main' }, el('span', { class: 'tx-label' }, title), el('span', { class: 'tx-meta' }, line(row)))));
      othersCard.append(list);
    }
    portfolio.append(card('NFTs, staking and vesting', 'lock', othersCard));
    page.append(portfolio);
    page.append(renderTransferCard(wallet));
    page.append(renderTransfersList(wallet));
    return page;
  }

  function renderTransferCard(wallet) {
    const networkOptions = wallet.networks.map((network) => el('option', { value: network.id }, `${network.name} (${network.symbol})`));
    const amountInput = el('input', { name: 'amount', id: 'transferAmount', type: 'number', min: '0.01', step: '0.01', placeholder: '0.00', inputmode: 'decimal', value: '' });
    const chain = el('select', { name: 'chain', id: 'transferChain' }, ...networkOptions);
    const address = el('input', { name: 'address', id: 'transferAddress', type: 'text', placeholder: 'Destination wallet address', autocomplete: 'off', spellcheck: 'false' });
    const asset = el('select', { name: 'asset', id: 'transferAsset' },
      el('option', { value: 'USD' }, 'USD — from your ledger balance'),
      el('option', { value: 'BTC' }, 'BTC'), el('option', { value: 'ETH' }, 'ETH'), el('option', { value: 'SOL' }, 'SOL'), el('option', { value: 'TRX' }, 'TRX'));
    const form = el('form', { class: 'form', on: { submit: async (event) => {
      event.preventDefault();
      const centsValue = Math.round(Number(amountInput.value) * 100);
      if (!Number.isFinite(centsValue) || centsValue <= 0) { toast('Enter an amount above zero.'); return; }
      const destination = address.value.trim();
      if (!destination) { toast('Enter the destination address first.'); return; }
      try {
        const estimate = await api.post('wallet/estimate', { chain: chain.value, amountCents: centsValue });
        const network = wallet.networks.find((row) => row.id === chain.value) || {};
        openTransferConfirm({ chain: chain.value, chainName: network.name || chain.value, symbol: network.symbol || '', address: destination, asset: asset.value, amountCents: centsValue, feeCents: estimate.feeCents, finalCents: estimate.finalCents, feeNote: estimate.note, sample: wallet.demo });
      } catch (error) { toast((error && error.message) || 'The fee could not be estimated. Try again.'); }
    } } },
      el('div', { class: 'field-row' },
        el('div', { class: 'field' }, el('label', {}, 'Network'), chain),
        el('div', { class: 'field' }, el('label', {}, 'Asset'), asset)),
      el('div', { class: 'field' }, el('label', {}, 'Destination address'), address),
      el('div', { class: 'field' }, el('label', {}, 'Amount (USD)'), amountInput,
        el('p', { class: 'field-hint' }, `Your available ledger balance is ${money(wallet.ledger.availableCents)}. The network fee is added to the amount and shown before you confirm.`)),
      el('div', { class: 'form-actions' }, el('button', { type: 'submit', class: 'btn btn--gold' }, icon('send', 'ic ic--sm'), 'Review transfer')));
    return card('Send a transfer', 'send', form);
  }

  function openTransferConfirm(transfer) {
    const body = el('div', { class: 'confirm-sheet' },
      el('div', { class: 'card' },
        fact('Destination', transfer.address),
        fact('Network', `${transfer.chainName} (${transfer.chain})`),
        fact('Asset', transfer.asset),
        fact('Amount', money(transfer.amountCents)),
        fact('Network fee', `${money(transfer.feeCents)} · ${transfer.feeNote}`),
        fact('Final amount', money(transfer.finalCents))),
      el('div', { class: 'confirm-total' },
        el('span', { class: 'tile-label' }, 'Final amount including the fee'),
        el('strong', { class: 'tile-value tile-value--gold' }, money(transfer.finalCents)),
        el('span', { class: 'tile-sub' }, 'Check the address one more time. Nothing is sent until you confirm.')),
      el('ul', { class: 'warning-list' },
        el('li', {}, icon('shield', 'ic ic--sm'), el('span', {}, 'AIGAMERIA holds no key. A real account transfer is signed in your own wallet, and no transaction hash exists until you broadcast it.')),
        el('li', {}, icon('clock', 'ic ic--sm'), el('span', {}, 'The request is pending until its transaction is confirmed, so it does not lower your Available balance yet.')),
        el('li', {}, icon('alert', 'ic ic--sm'), el('span', {}, 'A crypto transfer cannot be undone once it is broadcast from your own wallet.'))),
      el('div', { class: 'form-actions' },
        el('button', { type: 'button', class: 'btn btn--gold', dataset: { focusKey: 'transfer-confirm' }, on: { click: action(async () => {
          if (transfer.sample) { await confirmTransfer(transfer); } else { await createTransferIntent(transfer); }
        }) } }, transfer.sample ? 'Confirm transfer' : 'Create transfer intent'),
        el('button', { type: 'button', class: 'btn btn--ghost', on: { click: () => closeOverlay(refs.modal) } }, 'Cancel')));
    openModal('Confirm your transfer', body);
  }

  async function confirmTransfer(transfer) {
    const answer = await api.post('wallet/transfer', { chain: transfer.chain, address: transfer.address, asset: transfer.asset, amountCents: transfer.amountCents, confirm: true });
    closeOverlay(refs.modal);
    await paint('wallet', { force: true });
    toast(answer && answer.note ? answer.note : 'The sample transfer request is recorded in your ledger.');
  }

  async function createTransferIntent(transfer) {
    const answer = await api.post('wallet/transfer', { chain: transfer.chain, address: transfer.address, asset: transfer.asset, amountCents: transfer.amountCents, confirm: true });
    closeOverlay(refs.modal);
    await paint('wallet', { force: true });
    openTransferSign(answer.transfer);
  }

  function deviceKeyFor(address) {
    const saved = readStorage(`${KEYS.deviceKey}${address}`);
    if (!saved) return null;
    try {
      const raw = Uint8Array.from(window.atob(saved), (char) => char.charCodeAt(0));
      return { raw };
    } catch { return null; }
  }

  function openTransferSign(transfer) {
    const linked = (DATA.wallet && DATA.wallet.linked) || [];
    const signer = linked.find((wallet) => wallet.selfCustody && wallet.chain === 'sol' && deviceKeyFor(wallet.address)) || null;
    const txInput = el('input', { type: 'text', id: 'transferTxHash', placeholder: 'Transaction hash after you broadcast it', autocomplete: 'off', spellcheck: 'false' });
    const signatureInput = el('input', { type: 'text', id: 'transferSignature', placeholder: 'Signature (base64)', autocomplete: 'off', spellcheck: 'false' });
    const signerInput = el('input', { type: 'text', id: 'transferSigner', placeholder: 'Signing wallet address', value: signer ? signer.address : (linked[0] && linked[0].address) || '', autocomplete: 'off', spellcheck: 'false' });
    const body = el('div', { class: 'stack' },
      el('p', { class: 'small muted' }, `Transfer ${money(transfer.amountCents)} + fee ${money(transfer.feeCents)} = ${money(transfer.finalCents)} to ${transfer.address}. Step ${transfer.status === 'signed' ? '2' : '1'} of 2.`),
      el('ol', { class: 'step-list' },
        el('li', {}, 'Copy the payload below and sign it in your own wallet. The key never leaves your wallet.'),
        el('li', {}, 'Broadcast the signed transaction in your wallet, then paste its transaction hash.')),
      el('span', { class: 'tile-label' }, 'Signing payload'),
      el('code', { class: 'recovery-key', id: 'transferPayload' }, transfer.signPayload || ''),
      el('div', { class: 'form-actions' },
        el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: action(async () => { await navigator.clipboard.writeText(transfer.signPayload || ''); toast('The signing payload was copied.'); }) } }, icon('copy', 'ic ic--sm'), 'Copy payload'),
        signer ? el('button', { type: 'button', class: 'btn btn--gold btn--sm', on: { click: action(async () => { await signWithDevice(transfer, signer); }) } }, icon('lock', 'ic ic--sm'), 'Sign with device wallet') : null));
    if (!signer) {
      body.append(el('div', { class: 'field-row' },
        el('div', { class: 'field' }, el('label', {}, 'Signer address'), signerInput),
        el('div', { class: 'field' }, el('label', {}, 'Signature (base64)'), signatureInput)),
        el('div', { class: 'form-actions' }, el('button', { type: 'button', class: 'btn', on: { click: action(async () => {
          const signature = signatureInput.value.trim();
          if (!signature) { toast('Paste the signature from your wallet first.'); return; }
          await api.post(`wallet/transfer/${transfer.id}/signature`, { signature, signer: signerInput.value.trim() || undefined });
          await paint('wallet', { force: true });
          toast('The signature is recorded. Broadcast the transaction, then submit its hash.');
        }) } }, 'Submit signature')));
    } else {
      body.append(el('p', { class: 'field-hint' }, `The device wallet ${signer.address.slice(0, 10)}… signs locally with its own key.`));
    }
    body.append(el('div', { class: 'field' }, el('label', {}, 'Transaction hash'), txInput),
      el('div', { class: 'form-actions' },
        el('button', { type: 'button', class: 'btn btn--gold', on: { click: action(async () => {
          const txHash = txInput.value.trim();
          if (!txHash) { toast('Paste the transaction hash after you broadcast it.'); return; }
          await api.post(`wallet/transfer/${transfer.id}/txhash`, { txHash });
          await paint('wallet', { force: true });
          toast('The transaction hash is recorded. It stays submitted until the chain confirms it — it is not paid yet.');
        }) } }, 'Submit transaction hash'),
        el('button', { type: 'button', class: 'btn btn--ghost', on: { click: () => closeOverlay(refs.modal) } }, 'Close')));
    openModal('Sign and broadcast the transfer', body);
  }

  async function signWithDevice(transfer, signer) {
    const key = deviceKeyFor(signer.address);
    if (!key) { toast('No device key was found for that wallet. Paste a signature instead.'); return; }
    const subtle = window.crypto && window.crypto.subtle;
    if (!subtle) { toast('This browser has no Web Crypto, so the device key cannot sign here.'); return; }
    const imported = await subtle.importKey('pkcs8', key.raw, { name: 'Ed25519' }, false, ['sign']);
    const signatureBytes = new Uint8Array(await subtle.sign({ name: 'Ed25519' }, imported, new TextEncoder().encode(transfer.signPayload || '')));
    let binary = '';
    for (const byte of signatureBytes) binary += String.fromCharCode(byte);
    const signature = window.btoa(binary);
    await api.post(`wallet/transfer/${transfer.id}/signature`, { signature, signer: signer.address });
    await paint('wallet', { force: true });
    openTransferSign({ ...transfer, status: 'signed' });
    toast('The payload is signed with the device wallet. Broadcast it in your wallet, then submit its hash.');
  }

  function renderTransfersList(wallet) {
    const body = el('div', { class: 'stack' });
    if (!wallet.transfers.length) {
      body.append(emptyState('send', 'No transfer requests yet', 'A transfer you confirm is recorded here with its fee, its signature, its hash and its status.'));
      return card('Transfer history', 'send', body);
    }
    const label = (transfer) => {
      if (transfer.status === 'intent') return 'Intent — waiting for your signature';
      if (transfer.status === 'signed') return 'Signed — not broadcast';
      if (transfer.status === 'submitted') return 'Submitted — awaiting confirmation';
      if (transfer.status === 'recorded') return 'Recorded — not broadcast';
      if (transfer.status === 'confirmed') return 'Confirmed';
      return transfer.status;
    };
    const list = el('div', { class: 'list' });
    for (const transfer of wallet.transfers) {
      const pending = transfer.status !== 'confirmed';
      list.append(el('div', { class: 'row-item' },
        el('span', { class: 'tx-icon tx-icon--out' }, icon('send', 'ic ic--sm')),
        el('span', { class: 'tx-main' },
          el('span', { class: 'tx-label' }, `${transfer.symbol || transfer.chain} to ${transfer.address.length > 16 ? `${transfer.address.slice(0, 8)}…${transfer.address.slice(-4)}` : transfer.address}`),
          el('span', { class: 'tx-meta' }, pill(label(transfer), pending ? `pill--${transfer.status}` : 'pill--confirmed'), formatDateTime(transfer.at), `fee ${money(transfer.feeCents)}`, transfer.txHash ? el('span', { class: 'citation' }, shortHash(transfer.txHash)) : null),
          transfer.status === 'signed' ? el('button', { type: 'button', class: 'btn btn--gold btn--sm', on: { click: () => openTransferSign(transfer) } }, 'Open the signing step') : null,
          transfer.status === 'submitted' ? el('button', { type: 'button', class: 'btn btn--gold btn--sm', on: { click: action(async () => {
            await api.post(`wallet/transfer/${transfer.id}/confirm`, {});
            await paint('wallet', { force: true });
            toast('The transfer is confirmed and recorded as a payout in your ledger.');
          }) } }, 'Check confirmation') : null),
        el('span', { class: `tx-amount ${pending ? 'tx-amount--pending' : 'tx-amount--out'}` }, `−${money(transfer.finalCents)}`)));
    }
    body.append(list);
    body.append(el('p', { class: 'small faint' }, wallet.demo
      ? 'A sample transfer request is recorded in your sample ledger. No key is held and nothing is broadcast on-chain.'
      : 'A real transfer is signed in your own wallet. The payout is recorded in your ledger only after its transaction is confirmed.'));
    return card('Transfer history', 'send', body);
  }

  // Self-custody: the key is made on the device, the address is sent, the key stays.
  const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  function base58(bytes) {
    let n = 0n;
    for (const byte of bytes) n = (n << 8n) + BigInt(byte);
    let out = '';
    while (n > 0n) { out = BASE58[Number(n % 58n)] + out; n /= 58n; }
    let zeros = 0;
    for (const byte of bytes) { if (byte === 0) zeros += 1; else break; }
    return '1'.repeat(zeros) + out;
  }
  function base64(bytes) { let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte); return window.btoa(binary); }

  async function createSelfCustodyWallet(label) {
    if (!(window.crypto && window.crypto.subtle && window.crypto.subtle.generateKey)) {
      toast('This browser has no Web Crypto on the page, so a key cannot be made here. Connect an existing wallet instead.');
      return;
    }
    let keyPair;
    try { keyPair = await window.crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']); }
    catch (error) { toast('This browser could not make an Ed25519 key. Connect an existing wallet instead.'); return; }
    const rawPublic = new Uint8Array(await window.crypto.subtle.exportKey('raw', keyPair.publicKey));
    const address = base58(rawPublic);
    const pkcs8 = new Uint8Array(await window.crypto.subtle.exportKey('pkcs8', keyPair.privateKey));
    const recovery = base64(pkcs8);
    writeStorage(`${KEYS.deviceKey}${address}`, recovery);
    try { await api.post('wallet/link', { address, chain: 'sol', label: label || 'Self-custody wallet', selfCustody: true }); }
    catch (error) { toast((error && error.message) || 'The wallet address was not linked. Try again.'); return; }
    openModal('Your self-custody wallet', el('div', { class: 'stack' },
      el('p', { class: 'muted small' }, 'A new Ed25519 key was made on this device. Only the address was sent to AIGAMERIA; the key is kept in this browser only.'),
      el('span', { class: 'tile-label' }, 'Address (Solana)'), el('code', { class: 'recovery-key' }, address),
      el('span', { class: 'tile-label' }, 'Recovery key — save it now'), el('code', { class: 'recovery-key', id: 'recoveryKey' }, recovery),
      el('p', { class: 'estimate-note' }, icon('alert', 'ic ic--sm'), el('span', {}, 'This key is shown once and kept in this browser. Copy it to a safe place. Anyone who has it controls the wallet. AIGAMERIA never receives it.')),
      el('div', { class: 'form-actions' },
        el('button', { type: 'button', class: 'btn btn--gold', on: { click: action(async () => { await navigator.clipboard.writeText(`${address}\n${recovery}`); toast('The address and the recovery key were copied.'); }) } }, icon('copy', 'ic ic--sm'), 'Copy both'),
        el('button', { type: 'button', class: 'btn btn--ghost', on: { click: () => closeOverlay(refs.modal) } }, 'Done'))));
    await paint('wallet', { force: true });
  }

  // ---------- Referral network ----------
  function renderReferral() {
    const referrals = DATA.referrals;
    const dashboard = referrals.dashboard;
    const commission = dashboard.commission;
    const page = el('div', { class: 'page' });
    page.append(pageHead({
      eyebrow: 'Referral economy',
      title: 'Your network, member by member',
      sub: 'Commission is read from your ledger and was generated only by verified earnings of a referred account. Rates come from the commission engine, not from this page.',
      actions: el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => refreshCurrent() } }, icon('refresh', 'ic ic--sm'), 'Refresh'),
    }));
    page.append(sampleNote());
    page.append(el('div', { class: 'grid grid--4' },
      tile({ label: 'Direct referrals', value: String(dashboard.directReferrals), sub: 'People you invited directly.' }),
      tile({ label: 'Total network members', value: String(dashboard.totalMembers), sub: `${dashboard.activeMembers} active in the last 30 days.` }),
      tile({ label: 'Network revenue', value: money(dashboard.networkRevenueCents), sub: referrals.demo ? 'Volume recorded by your sample network.' : 'Verified earnings of the accounts in your network.' }),
      tile({ label: 'My referral commission', value: money(commission.lifetimeCents), sub: 'Pending, confirmed and paid added up.', tone: 'gold' }),
      tile({ label: 'Pending commission', value: money(commission.pendingCents), sub: 'Waiting for approval.', tone: 'pending' }),
      tile({ label: 'Confirmed commission', value: money(commission.confirmedCents), sub: 'Approved and available.', tone: 'good' }),
      tile({ label: 'Paid commission', value: money(commission.paidCents), sub: 'Already paid out.' }),
      tile({ label: 'Commission rates', value: `${Math.round((referrals.rates.direct || 0) * 1000) / 10}% / ${Math.round((referrals.rates.network || 0) * 1000) / 10}%`, sub: `Direct / network · commission engine v${referrals.configVersion || 1}.` })));

    if (referrals.code) {
      page.append(el('div', { class: 'card' },
        el('header', { class: 'card-head' }, el('h2', { class: 'card-title' }, icon('referral'), 'Your referral code')),
        el('div', { class: 'row row--between' },
          el('code', { class: 'address' }, referrals.code),
          el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: action(async () => { await navigator.clipboard.writeText(referrals.code); toast('Your referral code was copied.'); }) } }, icon('copy', 'ic ic--sm'), 'Copy')),
        el('p', { class: 'small faint', style: { marginTop: '8px' } }, 'A referred account claims this code once. A referral never points at its own account and never makes a circle.')));
    }

    page.append(renderTreeCard(referrals));
    page.append(chartCard({
      title: 'Referral commission over time',
      subtitle: `${DATA.referralSeries.seriesLabel} · ${DATA.referralSeries.from.slice(0, 10)} to ${DATA.referralSeries.to.slice(0, 10)}`,
      points: DATA.referralSeries.points, seriesLabel: DATA.referralSeries.seriesLabel,
      range: state.referralRange, onRange: setReferralRange,
      ranges: RANGES.filter(([key]) => key !== 'custom'), seriesKey: 'referral', seriesList: null,
      focusPrefix: 'ref-range', idPrefix: 'refChart',
    }));

    const commissionEntries = (DATA.commissions && DATA.commissions.commissions) || [];
    const pendingCommissions = commissionEntries.filter((entry) => entry.status === 'pending');
    if (pendingCommissions.length) {
      const list = el('div', { class: 'list' });
      for (const entry of pendingCommissions) {
        list.append(el('div', { class: 'row-item' },
          el('span', { class: 'tx-icon' }, icon('referral', 'ic ic--sm')),
          el('span', { class: 'tx-main' }, el('span', { class: 'tx-label' }, entry.label),
            el('span', { class: 'tx-meta' }, pill('Pending', 'pill--pending'), `level ${entry.level || 1} · ${Math.round((entry.rate || 0) * 1000) / 10}%`, entry.sourceEventId ? el('span', { class: 'citation' }, entry.sourceEventId) : null)),
          el('span', { class: 'tx-amount tx-amount--pending' }, `+${money(entry.amountCents)}`),
          el('button', { type: 'button', class: 'btn btn--gold btn--sm', on: { click: action(async () => {
            await api.post(`commissions/${entry.eventId}/approve`, {});
            await paint('referral', { force: true });
            toast('The commission was approved and is now in your Available balance.');
          }) } }, 'Approve')));
      }
      page.append(card('Pending commission approvals', 'referral', list));
    }

    const history = el('div', { class: 'stack' });
    if (referrals.history.length) {
      const list = el('div', { class: 'list' });
      for (const entry of referrals.history) list.append(txRow(entry, openTransactionPanel));
      history.append(list);
    } else {
      history.append(emptyState('referral', 'No commission yet', 'Referral commission appears here as soon as a verified earning of a referred account generates it.'));
    }
    page.append(card('Commission history', 'reports', history));
    return page;
  }

  function treeState() { return { collapsed: state.treeCollapsed, query: state.treeQuery.trim().toLowerCase(), zoom: Math.min(1.4, Math.max(0.45, state.treeZoom)), selected: state.treeSelected }; }
  function visibleMembers(referrals, collapsed) {
    const members = referrals.tree.members;
    const byParent = new Map();
    for (const member of members) {
      const parent = member.level === 1 ? 'root' : member.parentId;
      if (!byParent.has(parent)) byParent.set(parent, []);
      byParent.get(parent).push(member);
    }
    const visible = [];
    const maxLevel = Math.max(1, ...members.map((member) => member.level));
    function walk(parentId, level) {
      for (const child of byParent.get(parentId) || []) {
        visible.push(child);
        if (level < maxLevel && !collapsed.has(child.id)) walk(child.id, level + 1);
      }
    }
    walk('root', 1);
    return { visible, byParent };
  }

  function renderTreeCard(referrals) {
    const tools = el('div', { class: 'tree-tools' });
    const search = el('input', { type: 'search', class: 'tree-search', placeholder: 'Find a member by name', 'aria-label': 'Find a member by name', value: state.treeQuery, dataset: { focusKey: 'tree-search' } });
    search.addEventListener('input', () => { state.treeQuery = search.value; const holder = document.getElementById('treeHolder'); if (holder) renderTreeInto(holder, referrals); });
    tools.append(search,
      el('button', { type: 'button', class: 'key', 'aria-label': 'Zoom out', on: { click: () => { state.treeZoom = Math.max(0.45, state.treeZoom - 0.15); refreshTree(referrals); } } }, icon('zoom-out', 'ic')),
      el('span', { class: 'tree-zoom', 'aria-live': 'polite' }, `${Math.round(treeState().zoom * 100)}%`),
      el('button', { type: 'button', class: 'key', 'aria-label': 'Zoom in', on: { click: () => { state.treeZoom = Math.min(1.4, state.treeZoom + 0.15); refreshTree(referrals); } } }, icon('zoom-in', 'ic')),
      el('button', { type: 'button', class: 'key', 'aria-label': 'Reset the tree view', on: { click: () => { state.treeZoom = 0.85; state.treeCollapsed = new Set(); refreshTree(referrals); } } }, icon('refresh', 'ic')));
    const holder = el('div', { class: 'tree-viewport', id: 'treeHolder' });
    renderTreeInto(holder, referrals);
    return card('Interactive referral tree', 'referral', el('div', { class: 'tree-card' }, tools, holder,
      el('p', { class: 'tree-hint' }, 'Tap a member for their details. Use the + and − on a member to open or close a branch. Only the commission your network earns for you is shown — a member’s own income stays private.')));
  }
  function refreshTree(referrals) {
    const holder = document.getElementById('treeHolder');
    if (holder) renderTreeInto(holder, referrals);
    const zoomLabel = refs.view.querySelector('.tree-zoom');
    if (zoomLabel) zoomLabel.textContent = `${Math.round(treeState().zoom * 100)}%`;
  }
  function restoreTreeScroll() {
    const holder = document.getElementById('treeHolder');
    if (holder && state.treeScroll) { holder.scrollLeft = state.treeScroll.left; holder.scrollTop = state.treeScroll.top; }
  }

  function renderTreeInto(holder, referrals) {
    const scrollLeft = holder.scrollLeft;
    const scrollTop = holder.scrollTop;
    const { visible, byParent } = visibleMembers(referrals, state.treeCollapsed);
    const query = state.treeQuery.trim().toLowerCase();
    const maxLevel = Math.max(1, ...visible.map((member) => member.level));
    const nodeW = 168;
    const nodeH = 56;
    const colGap = 46;
    const rowGap = 16;
    const colX = (level) => 24 + level * (nodeW + colGap);
    const width = Math.max(560, colX(maxLevel) + nodeW + 24);
    const columns = new Map();
    for (const member of visible) { if (!columns.has(member.level)) columns.set(member.level, []); columns.get(member.level).push(member); }
    const positions = new Map();
    let height = 120;
    for (let level = 1; level <= maxLevel; level += 1) {
      const column = columns.get(level) || [];
      column.sort((a, b) => (positions.get(a.parentId) || 0) - (positions.get(b.parentId) || 0));
      column.forEach((member, index) => { const y = 16 + index * (nodeH + rowGap); positions.set(member.id, y); height = Math.max(height, y + nodeH + 24); });
    }
    const firstColumn = columns.get(1) || [];
    const rootY = Math.max(12, firstColumn.length ? (nodeH + rowGap) * Math.max(0, Math.floor((firstColumn.length - 1) / 2)) : 12);
    const zoom = treeState().zoom;
    const svg = svgEl('svg', { class: 'tree-svg', viewBox: `0 0 ${width} ${height}`, width: Math.round(width * zoom), height: Math.round(height * zoom), role: 'group', 'aria-label': 'Referral network tree' });
    const edges = svgEl('g');
    const nodes = svgEl('g');
    const rootX = 24;
    for (const member of visible) {
      const parentX = member.level === 1 ? rootX + nodeW : colX(member.level - 1);
      const parentY = member.level === 1 ? rootY : positions.get(member.parentId) || 0;
      const x = colX(member.level);
      const y = positions.get(member.id) || 0;
      const x1 = parentX;
      const y1 = parentY + nodeH / 2;
      const x2 = x;
      const y2 = y + nodeH / 2;
      const mid = (x1 + x2) / 2;
      edges.append(svgEl('path', { class: 'tree-edge', d: `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}` }));
    }
    if (!visible.length) nodes.append(svgEl('text', { class: 'tree-node-meta', x: 28, y: 40 }, 'No member is visible in this branch.'));
    for (const member of visible) {
      const x = colX(member.level);
      const y = positions.get(member.id) || 0;
      const matches = query && member.name.toLowerCase().includes(query);
      const dim = query && !matches;
      const hasChildren = (byParent.get(member.id) || []).length > 0;
      const collapsed = state.treeCollapsed.has(member.id);
      const group = svgEl('g', {
        class: `tree-node tree-node--${member.status} ${matches ? 'tree-node--match' : ''} ${dim ? 'tree-node--dim' : ''}`,
        transform: `translate(${x} ${y})`, tabindex: '0', role: 'button',
        'aria-label': `${member.name}, level ${member.level}, ${member.status}. Open details.`,
        on: {
          click: (event) => { event.stopPropagation(); openMemberPanel(member, referrals); },
          keydown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openMemberPanel(member, referrals); } },
        },
      },
        svgEl('rect', { class: 'tree-node-box', width: nodeW, height: nodeH, rx: 2 }),
        svgEl('circle', { class: 'tree-node-dot', cx: 20, cy: 19, r: 5 }),
        svgEl('text', { class: 'tree-node-name', x: 33, y: 23 }, member.name),
        svgEl('text', { class: 'tree-node-meta', x: 18, y: 41 }, `Level ${member.level} · ${member.status} · ${moneyCompact(member.volumeCents)}`));
      if (hasChildren) {
        group.append(svgEl('g', {
          class: 'tree-toggle', role: 'button', tabindex: '0',
          'aria-label': collapsed ? `Open ${member.name}’s branch` : `Close ${member.name}’s branch`,
          transform: `translate(${nodeW - 26} ${nodeH / 2 - 11})`,
          on: {
            click: (event) => { event.stopPropagation(); if (collapsed) state.treeCollapsed.delete(member.id); else state.treeCollapsed.add(member.id); refreshTree(referrals); },
            keydown: (event) => { if (event.key !== 'Enter' && event.key !== ' ') return; event.preventDefault(); event.stopPropagation(); if (collapsed) state.treeCollapsed.delete(member.id); else state.treeCollapsed.add(member.id); refreshTree(referrals); },
          },
        },
          svgEl('circle', { cx: 11, cy: 11, r: 10, fill: 'rgba(232,222,199,0.06)', stroke: 'currentColor', 'stroke-opacity': '0.4' }),
          svgEl('text', { x: 11, y: 15, 'text-anchor': 'middle', fill: 'currentColor', 'font-size': '13' }, collapsed ? '+' : '−')));
      }
      nodes.append(group);
    }
    const rootGroup = svgEl('g', { class: 'tree-node tree-node--root', transform: `translate(${rootX} ${rootY})` },
      svgEl('rect', { class: 'tree-node-box', width: nodeW, height: nodeH, rx: 2 }),
      svgEl('text', { class: 'tree-node-name', x: 16, y: 24 }, referrals.tree.root || 'You'),
      svgEl('text', { class: 'tree-node-meta', x: 16, y: 42 }, `Root · ${referrals.dashboard.totalMembers} members`));
    svg.append(edges, rootGroup, nodes);
    holder.replaceChildren();
    holder.append(svg);
    holder.scrollLeft = scrollLeft;
    holder.scrollTop = scrollTop;
    state.treeScroll = { left: holder.scrollLeft, top: holder.scrollTop };
    if (query && query.length >= 2) {
      const first = visible.find((member) => member.name.toLowerCase().includes(query));
      if (first) {
        const x = colX(first.level) * zoom;
        const y = (positions.get(first.id) || 0) * zoom;
        if (x < holder.scrollLeft) holder.scrollLeft = Math.max(0, x - 24);
        if (y < holder.scrollTop) holder.scrollTop = Math.max(0, y - 24);
      }
    }
  }

  function openMemberPanel(member, referrals) {
    state.treeSelected = member.id;
    const commission = (referrals.history || []).filter((entry) => entry.memberId === member.id);
    const sum = (status) => commission.filter((entry) => entry.status === status).reduce((total, entry) => total + entry.amountCents, 0);
    const body = el('div', { class: 'stack' },
      el('div', { class: 'row' }, pill(member.status, `pill--${member.status}`), pill(`Level ${member.level}`, 'pill--info')),
      el('div', { class: 'card' },
        fact('Member', member.name),
        fact('Joined', formatDate(member.joinedAt)),
        fact('Branch volume', money(member.volumeCents)),
        fact('Your pending commission', money(sum('pending'))),
        fact('Your confirmed commission', money(sum('confirmed'))),
        fact('Your paid commission', money(sum('paid')))),
      el('p', { class: 'small faint' }, 'Only the commission your network earns for you is shown. A member’s own personal income stays private.'),
      commission.length ? el('div', { class: 'list' }, ...commission.slice(0, 8).map((entry) => txRow(entry, openTransactionPanel))) : el('p', { class: 'small faint' }, 'No commission entry is recorded for this member yet.'));
    openPanel(member.name, body);
  }

  // ---------- Sports Business (the same visual system at dusk) ----------
  function renderBusiness() {
    const sponsors = DATA.sponsors;
    const page = el('div', { class: 'page' });
    page.append(el('section', { class: 'business-hero', 'aria-label': 'Sponsor desk' },
      el('span', { class: 'business-tag' }, icon('handshake', 'ic ic--sm'), 'AIGAMERIA Sports Business'),
      el('h1', {}, 'The Sponsor Desk'),
      el('p', {}, 'Run your brand partnerships like a club manager: build a profile, send proposals, negotiate offers, sign contracts and watch every milestone pay through a verified earning event.')));
    page.append(sampleNote());
    const pathCreator = state.businessPath !== 'brand';
    page.append(el('div', { class: 'paths' },
      el('button', { type: 'button', class: 'path-card', 'aria-pressed': String(pathCreator), dataset: { focusKey: 'path-creator' }, on: { click: () => { state.businessPath = 'creator'; paint('business', { force: true, focusKey: 'path-creator' }); } } },
        icon('trophy', 'ic'), el('span', { class: 'path-tag' }, 'I need a sponsor'), el('h3', {}, 'Find a sponsor for my channel or team'),
        el('p', {}, 'Build a sponsorship profile, browse real brand accounts, get AI sponsor matching, receive offers, negotiate and sign contracts.')),
      el('button', { type: 'button', class: 'path-card', 'aria-pressed': String(!pathCreator), dataset: { focusKey: 'path-brand' }, on: { click: () => { state.businessPath = 'brand'; paint('business', { force: true, focusKey: 'path-brand' }); } } },
        icon('business', 'ic'), el('span', { class: 'path-tag' }, 'I want to sponsor'), el('h3', {}, 'Sponsor creators and teams'),
        el('p', {}, 'Create a brand profile and campaign, review applications and proposals, send offers, manage contracts, track performance and ROI.'))));
    page.append(renderSponsorProfileCard(sponsors));
    page.append(renderSponsorPerformance(sponsors));
    if (pathCreator) { page.append(renderSponsorBrowse(sponsors)); page.append(renderOffers(sponsors)); }
    else { page.append(renderBrandCampaigns(sponsors)); page.append(renderApplications(sponsors)); }
    page.append(renderProposals(sponsors, pathCreator));
    page.append(renderContracts(sponsors));
    return page;
  }

  function renderSponsorProfileCard(sponsors) {
    const profile = sponsors.profile;
    const role = state.businessPath === 'brand' ? 'brand' : 'creator';
    const roleSelect = el('select', { name: 'role' }, el('option', { value: 'creator' }, 'Creator or team (I need a sponsor)'), el('option', { value: 'brand' }, 'Brand or company (I want to sponsor)'));
    roleSelect.value = (profile && profile.role) || role;
    const name = el('input', { name: 'name', type: 'text', placeholder: 'Your name or brand name', maxlength: '60', value: profile ? profile.name : '', autocomplete: 'off' });
    const category = el('input', { name: 'category', type: 'text', placeholder: 'Arena commentary, gaming gear…', maxlength: '60', value: profile ? profile.category : '', autocomplete: 'off' });
    const audience = el('input', { name: 'audience', type: 'text', placeholder: 'Who you reach', maxlength: '80', value: profile ? profile.audience : '', autocomplete: 'off' });
    const platforms = el('input', { name: 'platforms', type: 'text', placeholder: 'Arena, Social, Game Sub', maxlength: '80', value: profile ? profile.platforms : '', autocomplete: 'off' });
    const contact = el('input', { name: 'contact', type: 'email', placeholder: 'Contact email (optional)', maxlength: '80', value: profile ? profile.contact : '', autocomplete: 'off' });
    const form = el('form', { class: 'form', on: { submit: async (event) => {
      event.preventDefault();
      if (!name.value.trim()) { toast('Enter your name or brand name first.'); return; }
      try {
        await api.post('sponsors/profile', { role: roleSelect.value, name: name.value, category: category.value, audience: audience.value, platforms: platforms.value, contact: contact.value });
        await paint('business', { force: true });
        toast('Your sponsorship profile was saved.');
      } catch (error) { toast((error && error.message) || 'The profile could not be saved. Try again.'); }
    } } },
      el('div', { class: 'field-row' }, el('div', { class: 'field' }, el('label', {}, 'I am a'), roleSelect), el('div', { class: 'field' }, el('label', {}, 'Name'), name)),
      el('div', { class: 'field-row' }, el('div', { class: 'field' }, el('label', {}, 'Category'), category), el('div', { class: 'field' }, el('label', {}, 'Audience'), audience)),
      el('div', { class: 'field-row' }, el('div', { class: 'field' }, el('label', {}, 'Platforms'), platforms), el('div', { class: 'field' }, el('label', {}, 'Contact'), contact)),
      el('div', { class: 'form-actions' }, el('button', { type: 'submit', class: 'btn btn--blue' }, profile ? 'Update profile' : 'Create profile')));
    return el('section', { class: 'club-panel' },
      el('h2', {}, profile ? `Profile · ${profile.name}` : 'Your sponsorship profile'),
      el('p', { class: 'card-sub' }, sponsors.mode === 'guest' ? 'A brand and a creator both start here. The guest workspace matches against the demo sponsor catalogue.' : 'A brand and a creator both start here, and the profile is listed in the real sponsor directory for other accounts.'),
      form);
  }

  function renderSponsorPerformance(sponsors) {
    const performance = sponsors.performance;
    return el('div', { class: 'grid grid--4' },
      tile({ label: 'Confirmed sponsor income', value: money(performance.confirmedCents), sub: 'Approved sponsor earnings in your ledger.', tone: 'gold' }),
      tile({ label: 'Budget', value: money(performance.budgetCents), sub: 'Campaign budgets in this workspace.' }),
      tile({ label: 'ROI', value: performance.roiPct == null ? '—' : `${performance.roiPct}%`, sub: 'Confirmed sponsor income divided by the budget.' }),
      tile({ label: 'Active contracts', value: String(performance.activeContracts), sub: `${money(performance.pendingCents)} sponsor income pending approval.` }));
  }

  function renderSponsorBrowse(sponsors) {
    const body = el('div', { class: 'stack' });
    if (!sponsors.matches || !sponsors.matches.length) {
      body.append(emptyState('business', 'No sponsor match yet', sponsors.mode === 'guest' ? 'Create your sponsorship profile and the match list is built from it.' : 'No other account has a brand profile yet. A brand profile listed in the directory appears here.'));
    } else {
      const list = el('div', { class: 'list' });
      for (const brand of sponsors.matches) {
        list.append(el('div', { class: 'offer-card' },
          el('div', { class: 'offer-top' },
            el('span', { class: 'offer-mark' }, (brand.name || '?').slice(0, 2).toUpperCase()),
            el('span', { style: { flex: '1 1 auto', minWidth: 0 } }, el('span', { class: 'offer-name' }, brand.name), el('span', { class: 'offer-sub' }, `${brand.industry || brand.category || ''} · ${brand.audience || ''}`)),
            el('span', { class: 'match-score' }, `Match ${brand.matchScore}%`, el('span', { class: 'match-meter', 'aria-hidden': 'true' }, el('span', { style: { width: `${brand.matchScore}%` } })))),
          el('p', { class: 'small muted', style: { margin: '0' } }, `${brand.category || 'Sponsor'}${brand.budgetCents ? ` · budget ${money(brand.budgetCents)}` : ''}${sponsors.demo ? ' · demo sponsor catalogue' : ' · real brand account'}`),
          el('div', { class: 'form-actions' },
            el('button', { type: 'button', class: 'btn btn--blue btn--sm', on: { click: () => openProposalForm({ targetKey: brand.accountKey || brand.id, target: brand.name, suggestedCents: Math.round((brand.budgetCents || 100000) * 0.5), suggestedMonths: 2 }) } }, 'Send a proposal'),
            sponsors.demo ? el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: action(async () => {
              const answer = await api.post('sponsors/offers/request', { sponsorId: brand.id, months: 2 });
              await paint('business', { force: true });
              toast(answer && answer.note ? answer.note : 'A sample offer arrived from the demo sponsor catalogue.');
            }) } }, 'Ask for an offer') : null)));
      }
      body.append(list);
    }
    body.append(el('p', { class: 'small faint' }, sponsors.demo ? 'The sponsor catalogue and the match score are sample data.' : 'The profiles and the match score are read from the real sponsor directory.'));
    return el('section', { class: 'club-panel' }, el('h2', {}, 'AI sponsor matching'), el('p', { class: 'card-sub' }, 'Opportunities ranked by what your profile says.'), body);
  }

  function renderOffers(sponsors) {
    const body = el('div', { class: 'stack' });
    if (!sponsors.offers.length) {
      body.append(emptyState('handshake', 'No offer yet', sponsors.demo ? 'Ask for an offer from a matched sponsor and it arrives here in its own sheet.' : 'An offer from a brand account arrives here with its signing step.'));
    } else {
      const list = el('div', { class: 'list' });
      for (const offer of sponsors.offers) {
        list.append(el('div', { class: 'offer-card offer-card--new' },
          el('div', { class: 'offer-top' },
            el('span', { class: 'offer-mark' }, (offer.brand && offer.brand.mark) || offer.from.slice(0, 2).toUpperCase()),
            el('span', { style: { flex: '1 1 auto', minWidth: 0 } }, el('span', { class: 'offer-name' }, offer.from), el('span', { class: 'offer-sub' }, `${offer.months} month${offer.months === 1 ? '' : 's'} · ${offer.kpi}`))),
          el('div', { class: 'row row--between' },
            el('strong', { class: 'offer-amount' }, money(offer.counter ? offer.counter.amountCents : offer.amountCents)),
            pill(offer.status === 'offered' ? 'New offer' : offer.status, `pill--${offer.status}`)),
          offer.counter ? el('p', { class: 'estimate-note' }, icon('info', 'ic ic--sm'), el('span', {}, `You countered ${money(offer.counter.amountCents)} for ${offer.counter.months} month${offer.counter.months === 1 ? '' : 's'}. Open the offer to accept or reject.`)) : null,
          el('div', { class: 'form-actions' }, el('button', { type: 'button', class: 'btn btn--blue btn--sm', on: { click: () => openOfferSheet(offer) } }, offer.status === 'offered' || offer.status === 'countered' ? 'Open the offer' : 'Review the offer'))));
      }
      body.append(list);
    }
    return el('section', { class: 'club-panel' }, el('h2', {}, 'Sponsorship offers'), el('p', { class: 'card-sub' }, 'Every offer opens in its own sheet with the brand, the money, the obligations and the KPI — the place where a decision is made.'), body);
  }

  function openOfferSheet(offer) {
    const active = offer.status === 'offered' || offer.status === 'countered';
    const shown = offer.counter && offer.status === 'countered' ? offer.counter.amountCents : offer.amountCents;
    const shownMonths = offer.counter && offer.status === 'countered' ? offer.counter.months : offer.months;
    const terms = el('div', { class: 'offer-sheet-terms' },
      fact('Proposed amount', money(shown)),
      fact('Duration', `${shownMonths} month${shownMonths === 1 ? '' : 's'}`),
      fact('Target audience', offer.audience || '—'),
      fact('KPI', offer.kpi || '—'),
      fact('Payment terms', offer.paymentTerms || '—'),
      fact('Starts', offer.startDate || '—'),
      fact('Ends', offer.endDate || '—'));
    const obligations = el('ul', { class: 'warning-list' });
    for (const item of offer.obligations || []) obligations.append(el('li', {}, icon('check', 'ic ic--sm'), el('span', {}, item)));
    const sheet = el('div', { class: 'offer-sheet' },
      el('div', { class: 'offer-sheet-brand' },
        el('span', { class: 'offer-mark' }, (offer.brand && offer.brand.mark) || offer.from.slice(0, 2).toUpperCase()),
        el('span', {}, el('div', { class: 'offer-name' }, offer.from), el('div', { class: 'offer-sub' }, (offer.brand && offer.brand.industry) || 'Sponsor'))),
      el('strong', { class: 'offer-sheet-amount' }, money(shown)),
      el('p', { class: 'small muted', style: { margin: '0' } }, `${shownMonths} month${shownMonths === 1 ? '' : 's'} · ${offer.note || 'Offer from the sponsor desk'}`),
      el('h3', { class: 'section-title' }, 'Obligations'),
      obligations.children.length ? obligations : el('p', { class: 'small faint' }, 'No obligations were written on this offer.'),
      terms,
      offer.demo ? el('p', { class: 'estimate-note' }, icon('info', 'ic ic--sm'), el('span', {}, 'This is a sample offer: the brand, the amount and the KPI come from the demo sponsor catalogue and are not a signed agreement.')) : null);
    if (active) {
      const counterBox = el('div', { class: 'stack', hidden: true },
        el('div', { class: 'field-row' },
          el('div', { class: 'field' }, el('label', {}, 'Counter amount (USD)'), el('input', { type: 'number', id: 'counterAmount', min: '0.01', step: '0.01', value: (shown / 100).toFixed(2) })),
          el('div', { class: 'field' }, el('label', {}, 'Months'), el('input', { type: 'number', id: 'counterMonths', min: '1', max: '36', step: '1', value: String(shownMonths) }))),
        el('div', { class: 'field' }, el('label', {}, 'Note to the sponsor (optional)'), el('input', { type: 'text', id: 'counterNote', maxlength: '300', placeholder: 'What changes with your counter?' })),
        el('div', { class: 'form-actions' }, el('button', { type: 'button', class: 'btn btn--blue', on: { click: action(async () => {
          const amountCents = Math.round(Number(document.getElementById('counterAmount').value) * 100);
          const months = Math.round(Number(document.getElementById('counterMonths').value));
          const note = document.getElementById('counterNote').value;
          if (!Number.isFinite(amountCents) || amountCents <= 0) { toast('Enter a counter amount above zero.'); return; }
          if (!Number.isFinite(months) || months < 1 || months > 36) { toast('A counter offer can run from 1 to 36 months.'); return; }
          await api.post(`sponsors/offers/${offer.id}/respond`, { action: 'counter', amountCents, months, note });
          await paint('business', { force: true });
          toast('Your counter offer was sent. Open the offer again to accept or reject it.');
        }) } }, 'Send counter offer')));
      sheet.append(counterBox,
        el('div', { class: 'offer-sheet-actions' },
          el('button', { type: 'button', class: 'btn btn--blue', dataset: { focusKey: 'offer-accept' }, on: { click: action(async () => {
            closeOverlay(refs.modal);
            openContractConfirm(offer, { amountCents: offer.counter && offer.status === 'countered' ? offer.counter.amountCents : offer.amountCents, months: offer.counter && offer.status === 'countered' ? offer.counter.months : offer.months });
          }) } }, 'Accept contract'),
          el('button', { type: 'button', class: 'btn', on: { click: () => { counterBox.hidden = false; const field = document.getElementById('counterAmount'); if (field) field.focus(); } } }, 'Negotiate'),
          el('button', { type: 'button', class: 'btn btn--danger', on: { click: action(async () => {
            await api.post(`sponsors/offers/${offer.id}/respond`, { action: 'reject' });
            await paint('business', { force: true });
            toast('The offer was rejected.');
          }) } }, 'Decline')));
    } else {
      sheet.append(el('div', { class: 'row' }, pill(offer.status === 'accepted' ? 'Contract signed' : offer.status, `pill--${offer.status}`)));
    }
    openModal(`Offer from ${offer.from}`, sheet);
  }

  function openContractConfirm(offer, terms) {
    openModal('Accept the contract?', el('div', { class: 'stack' },
      el('p', { class: 'muted' }, `You are about to sign a ${terms.months}-month contract with ${offer.from} for ${money(terms.amountCents)}.`),
      el('ul', { class: 'warning-list' },
        el('li', {}, icon('check', 'ic ic--sm'), el('span', {}, 'Each month becomes a milestone. Nothing is paid until you mark it delivered and the sponsor confirms it with a verified earning event.')),
        el('li', {}, icon('check', 'ic ic--sm'), el('span', {}, 'A confirmed milestone is recorded as a verified earning in your ledger, and its commission follows your referral chain.')),
        el('li', {}, icon('alert', 'ic ic--sm'), el('span', {}, 'A milestone confirmation is a new event in the audit trail; it never edits an earlier one.'))),
      el('div', { class: 'form-actions' },
        el('button', { type: 'button', class: 'btn btn--blue', dataset: { focusKey: 'contract-confirm' }, on: { click: action(async () => {
          const answer = await api.post(`sponsors/offers/${offer.id}/respond`, { action: 'accept' });
          refs.modalBody.replaceChildren();
          refs.modalBody.append(el('div', { class: 'stack', style: { alignItems: 'center', textAlign: 'center' } },
            el('span', { class: 'stamp' }, icon('stamp', 'ic ic--sm'), 'Contract accepted'),
            el('h3', { class: 'insight-title' }, `${offer.from} · ${money(answer && answer.contract ? answer.contract.amountCents : terms.amountCents)}`),
            el('p', { class: 'muted small' }, 'The contract is on your desk now. Each month is a milestone: mark it delivered, then the sponsor confirms it.'),
            el('button', { type: 'button', class: 'btn btn--blue', on: { click: () => closeOverlay(refs.modal) } }, 'Go to the contract')));
          await paint('business', { force: true });
        }) } }, 'Sign contract'),
        el('button', { type: 'button', class: 'btn btn--ghost', on: { click: () => closeOverlay(refs.modal) } }, 'Not yet'))));
  }

  function renderBrandCampaigns(sponsors) {
    const name = el('input', { name: 'name', type: 'text', placeholder: 'Campaign name', maxlength: '80', autocomplete: 'off' });
    const budget = el('input', { name: 'budget', type: 'number', min: '1', step: '1', placeholder: '5000', inputmode: 'decimal' });
    const audience = el('input', { name: 'audience', type: 'text', placeholder: 'Who the campaign should reach', maxlength: '100', autocomplete: 'off' });
    const features = el('input', { name: 'features', type: 'text', placeholder: 'Arena takeover, social reels…', maxlength: '160', autocomplete: 'off' });
    const goal = el('input', { name: 'goal', type: 'text', placeholder: 'What success looks like', maxlength: '160', autocomplete: 'off' });
    const form = el('form', { class: 'form', on: { submit: async (event) => {
      event.preventDefault();
      const budgetCents = Math.round(Number(budget.value) * 100);
      if (!name.value.trim()) { toast('Name the campaign first.'); return; }
      if (!Number.isFinite(budgetCents) || budgetCents <= 0) { toast('Enter a budget above zero.'); return; }
      try {
        await api.post('sponsors/campaigns', { name: name.value, budgetCents, audience: audience.value, features: features.value, goal: goal.value });
        await paint('business', { force: true });
        toast('The campaign was created.');
      } catch (error) { toast((error && error.message) || 'The campaign could not be created. Try again.'); }
    } } },
      el('div', { class: 'field-row' }, el('div', { class: 'field' }, el('label', {}, 'Campaign name'), name), el('div', { class: 'field' }, el('label', {}, 'Budget (USD)'), budget)),
      el('div', { class: 'field' }, el('label', {}, 'Target audience'), audience),
      el('div', { class: 'field-row' }, el('div', { class: 'field' }, el('label', {}, 'Features'), features), el('div', { class: 'field' }, el('label', {}, 'Goal'), goal)),
      el('div', { class: 'form-actions' }, el('button', { type: 'submit', class: 'btn btn--blue' }, icon('plus', 'ic ic--sm'), 'Create campaign')));
    const campaigns = el('div', { class: 'stack' });
    if (!sponsors.campaigns.length) campaigns.append(emptyState('business', 'No campaign yet', 'Create a campaign and its budget, features and goal are kept here.'));
    for (const campaign of sponsors.campaigns) {
      campaigns.append(el('div', { class: 'offer-card' },
        el('div', { class: 'row row--between' }, el('strong', {}, campaign.name), pill(campaign.status, `pill--${campaign.status}`)),
        el('span', { class: 'offer-amount' }, money(campaign.budgetCents)),
        el('p', { class: 'small muted', style: { margin: '0' } }, `${campaign.audience || 'Audience not set'} · ${campaign.features || 'No features set'} · ${campaign.goal || 'No goal set'}`)));
    }
    return el('div', { class: 'grid grid--2' },
      el('section', { class: 'club-panel' }, el('h2', {}, 'Campaigns'), el('p', { class: 'card-sub' }, 'Build a campaign before you review creators.'), campaigns),
      el('section', { class: 'club-panel' }, el('h2', {}, 'Create a campaign'), el('p', { class: 'card-sub' }, 'A budget, an audience and a goal — the desk keeps it and tracks ROI against it.'), form));
  }

  function renderApplications(sponsors) {
    const body = el('div', { class: 'stack' });
    if (!sponsors.applications.length) body.append(emptyState('business', 'No applications yet', sponsors.demo ? 'Applications from creators appear here when the sponsors API sends them.' : 'A creator proposal sent to your brand account arrives here.'));
    for (const application of sponsors.applications) {
      const actions = el('div', { class: 'form-actions' });
      if (application.status === 'received') {
        actions.append(
          el('button', { type: 'button', class: 'btn btn--blue btn--sm', on: { click: action(async () => {
            const answer = await api.post(`sponsors/applications/${application.id}/respond`, { action: 'accept' });
            await paint('business', { force: true });
            toast(`A contract with ${application.name || application.fromName} was created.`);
            if (answer && answer.contract) openContractConfirmDone(application.name || application.fromName, answer.contract);
          }) } }, 'Accept application'),
          el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: action(async () => {
            await api.post(`sponsors/applications/${application.id}/respond`, { action: 'reject' });
            await paint('business', { force: true });
            toast('The application was rejected.');
          }) } }, 'Reject'));
      } else {
        actions.append(pill(application.status === 'accepted' ? 'Accepted' : 'Rejected', `pill--${application.status === 'accepted' ? 'accepted' : 'rejected'}`));
      }
      body.append(el('div', { class: 'offer-card' },
        el('div', { class: 'offer-top' },
          el('span', { class: 'offer-mark' }, (application.name || application.fromName || '?').slice(0, 2).toUpperCase()),
          el('span', { style: { flex: '1 1 auto', minWidth: 0 } }, el('span', { class: 'offer-name' }, application.name || application.fromName), el('span', { class: 'offer-sub' }, `${application.category || application.kind || 'Creator'} · ${application.months} month${application.months === 1 ? '' : 's'}`))),
        el('strong', { class: 'offer-amount' }, money(application.amountCents)),
        el('p', { class: 'small muted', style: { margin: '0' } }, application.note || ''),
        actions));
    }
    return el('section', { class: 'club-panel' }, el('h2', {}, 'Applications from creators'), el('p', { class: 'card-sub' }, sponsors.demo ? 'Applications are sample data from the demo creator catalogue.' : 'Applications are real proposals from other accounts.'), body);
  }

  function openContractConfirmDone(name, contract) {
    openModal('Contract signed', el('div', { class: 'stack', style: { alignItems: 'center', textAlign: 'center' } },
      el('span', { class: 'stamp' }, icon('stamp', 'ic ic--sm'), 'Contract accepted'),
      el('h3', { class: 'insight-title' }, `${name} · ${money(contract.amountCents)}`),
      el('p', { class: 'muted small' }, 'Each month is a milestone: mark it delivered, then confirm it to move the money into your ledger.'),
      el('button', { type: 'button', class: 'btn btn--blue', on: { click: () => closeOverlay(refs.modal) } }, 'Done')));
  }

  function openProposalForm({ targetKey, target, suggestedCents, suggestedMonths }) {
    const amount = el('input', { type: 'number', id: 'proposalAmount', min: '0.01', step: '0.01', value: ((suggestedCents || 10000) / 100).toFixed(2) });
    const months = el('input', { type: 'number', id: 'proposalMonths', min: '1', max: '36', step: '1', value: String(suggestedMonths || 2) });
    const note = el('input', { type: 'text', id: 'proposalNote', maxlength: '300', placeholder: 'What you will deliver' });
    openModal(`Proposal for ${target}`, el('div', { class: 'stack' },
      el('div', { class: 'field-row' }, el('div', { class: 'field' }, el('label', {}, 'Amount (USD)'), amount), el('div', { class: 'field' }, el('label', {}, 'Months'), months)),
      el('div', { class: 'field' }, el('label', {}, 'Note'), note),
      el('div', { class: 'form-actions' },
        el('button', { type: 'button', class: 'btn btn--blue', on: { click: action(async () => {
          const amountCents = Math.round(Number(amount.value) * 100);
          const count = Math.round(Number(months.value));
          if (!Number.isFinite(amountCents) || amountCents <= 0) { toast('Enter a proposal amount above zero.'); return; }
          if (!Number.isFinite(count) || count < 1 || count > 36) { toast('A proposal can run from 1 to 36 months.'); return; }
          await api.post('sponsors/proposals', { targetKey, target, amountCents, months: count, note: note.value });
          closeOverlay(refs.modal);
          await paint('business', { force: true });
          toast(`Your proposal to ${target} was sent.`);
        }) } }, 'Send proposal'),
        el('button', { type: 'button', class: 'btn btn--ghost', on: { click: () => closeOverlay(refs.modal) } }, 'Cancel'))));
  }

  function renderProposals(sponsors, creatorPath) {
    const body = el('div', { class: 'stack' });
    if (!sponsors.proposals.length) {
      body.append(emptyState('business', 'No proposal yet', creatorPath ? 'Pick a matched sponsor and send a proposal, or ask for an offer.' : 'Send a proposal to a creator from the brand path.'));
    } else {
      const list = el('div', { class: 'list' });
      for (const proposal of sponsors.proposals) {
        list.append(el('div', { class: 'offer-card' },
          el('div', { class: 'row row--between' }, el('strong', {}, `You → ${proposal.targetName || proposal.target || 'a sponsor'}`), el('span', { class: 'offer-amount' }, money(proposal.amountCents))),
          el('span', { class: 'offer-sub' }, `${proposal.months} month${proposal.months === 1 ? '' : 's'} · from ${proposal.fromName || proposal.from || 'you'} · ${proposal.note || 'No note'}`),
          el('div', { class: 'form-actions' }, pill(proposal.status === 'sent' ? 'Waiting for an answer' : proposal.status, `pill--${proposal.status}`))));
      }
      body.append(list);
    }
    return el('section', { class: 'club-panel' }, el('h2', {}, 'Proposals'), el('p', { class: 'card-sub' }, 'A proposal becomes a contract when it is accepted.'), body);
  }

  function renderContracts(sponsors) {
    const body = el('div', { class: 'stack' });
    if (!sponsors.contracts.length) {
      body.append(emptyState('handshake', 'No contract yet', 'Accept an offer or a proposal and its contract appears here with one milestone per month.'));
      return el('section', { class: 'club-panel' }, el('h2', {}, 'Contracts and milestones'), el('p', { class: 'card-sub' }, 'Every month is a milestone: deliver, then confirm, and a verified earning event is recorded in the creator ledger.'), body);
    }
    for (const contract of sponsors.contracts) {
      const paidCents = contract.milestones.filter((row) => row.status === 'paid').reduce((sum, row) => sum + row.amountCents, 0);
      const milestones = el('div', { class: 'milestones' });
      for (const milestone of contract.milestones) {
        const actions = el('div', { class: 'form-actions' });
        if (milestone.status === 'pending') {
          actions.append(el('button', { type: 'button', class: 'btn btn--blue btn--sm', on: { click: action(async () => {
            const answer = await api.post(`sponsors/contracts/${contract.id}/milestone`, { milestoneId: milestone.id, action: 'deliver' });
            await paint('business', { force: true });
            toast(answer && answer.note ? answer.note : 'The milestone is marked delivered.');
          }) } }, 'Mark delivered'));
        } else if (milestone.status === 'delivered') {
          actions.append(el('button', { type: 'button', class: 'btn btn--gold btn--sm', on: { click: action(async () => {
            const answer = await api.post(`sponsors/contracts/${contract.id}/milestone`, { milestoneId: milestone.id, action: 'confirm' });
            await paint('business', { force: true });
            toast(answer && answer.note ? answer.note : 'The milestone was confirmed and recorded as a verified earning.');
          }) } }, 'Confirm milestone'));
        } else {
          actions.append(pill(`Paid${milestone.payingEventId ? ` · ${milestone.payingEventId}` : ''}`, 'pill--paid'));
        }
        milestones.append(el('div', { class: 'milestone' },
          el('span', { class: 'milestone-main' }, el('span', { class: 'milestone-name' }, milestone.title), el('span', { class: 'faint small' }, `${money(milestone.amountCents)} · ${milestone.status} · ${milestone.paymentStatus || 'unpaid'}`)),
          actions));
      }
      body.append(el('article', { class: 'contract' },
        el('div', { class: 'contract-head' },
          el('span', { class: 'contract-title' }, el('span', { class: 'offer-mark' }, (contract.brand && contract.brand.mark) || contract.brandName.slice(0, 2).toUpperCase()), contract.brandName),
          el('span', { class: 'row' }, pill('Active', 'pill--active'), el('strong', {}, money(contract.amountCents)))),
        el('p', { class: 'small muted', style: { margin: '0' } }, `KPI: ${contract.kpi} · Payment: ${contract.paymentTerms}`),
        el('p', { class: 'small faint', style: { margin: '0' } }, `Starts ${contract.startDate} · ends ${contract.endDate} · ${money(paidCents)} paid of ${money(contract.amountCents)}`),
        milestones));
    }
    return el('section', { class: 'club-panel' }, el('h2', {}, 'Contracts and milestones'), el('p', { class: 'card-sub' }, 'Every month is a milestone: deliver, then confirm — a confirmed milestone is a verified earning event in the audit trail.'), body);
  }

  // ---------- Reports and the audit trail ----------
  function renderReports() {
    const reports = DATA.reports;
    const audit = DATA.audit;
    const page = el('div', { class: 'page' });
    page.append(pageHead({
      eyebrow: 'Financial reports',
      title: 'Weekly, monthly and lifetime',
      sub: 'Reports are computed from your ledger by the economy service. The audit trail is the append-only event log every entry came from.',
      actions: [
        el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: () => refreshCurrent() } }, icon('refresh', 'ic ic--sm'), 'Refresh'),
        el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: exportLedgerCsv } }, icon('reports', 'ic ic--sm'), 'Export CSV'),
        el('button', { type: 'button', class: 'btn btn--gold btn--sm', on: { click: exportReportJson } }, icon('reports', 'ic ic--sm'), 'Export report'),
      ],
    }));
    page.append(sampleNote());
    const grid = el('div', { class: 'grid grid--3' });
    for (const report of reports.reports) {
      grid.append(card(report.title, 'reports', el('div', { class: 'report-card' },
        el('span', { class: 'report-range' }, `${report.from.slice(0, 10)} → ${report.to.slice(0, 10)}`),
        el('div', { class: 'stack' }, fact('Gross income', money(report.grossCents)), fact('Expenses', money(report.expensesCents)), fact('Net income', money(report.netCents))),
        el('p', { class: 'small faint' }, 'Income counts approved verified earnings and approved or paid commission. Pending earnings are not in a report yet.'))));
    }
    page.append(grid);
    page.append(renderSourcesCard(reports.sources));

    const auditList = el('div', { class: 'audit-list' });
    for (const event of audit.events.slice().reverse().slice(0, 40)) {
      auditList.append(el('div', { class: 'audit-row' },
        el('span', {}, el('span', { class: 'audit-type' }, `#${event.seq} ${event.type}`), event.amountCents != null ? el('span', { class: 'small muted' }, ` · ${money(event.amountCents)}`) : null),
        el('span', { class: 'audit-meta' }, `${event.id} · ${shortHash(event.hash)} · ${formatDateTime(event.at)}`)));
    }
    page.append(card('Audit trail', 'shield', el('div', { class: 'stack' },
      el('div', { class: 'row row--between' },
        el('span', { class: 'small muted' }, `${audit.length} events · numbered in order and hash-chained`),
        pill(audit.integrity.ok ? 'Integrity verified' : 'Tamper detected', audit.integrity.ok ? 'pill--confirmed' : 'pill--failed')),
      audit.integrity.ok
        ? el('p', { class: 'small faint', style: { margin: '0' } }, `Every hash was recomputed from the first event. Head: ${audit.head}`)
        : el('p', { class: 'small', style: { margin: '0', color: 'var(--red-bright)' } }, `The chain broke at event #${audit.integrity.at}: ${audit.integrity.reason}`),
      auditList,
      el('p', { class: 'small faint', style: { margin: '0' } }, 'No event is ever edited or deleted: a correction is a new event (a reversal or an approval) appended after it.'))));
    return page;
  }

  function exportReportJson() {
    const payload = { exportedAt: new Date().toISOString(), demo: Boolean(DATA.summary && DATA.summary.demo), totals: DATA.summary ? DATA.summary.totals : null, reports: DATA.reports ? DATA.reports.reports : [], sources: DATA.reports ? DATA.reports.sources : [], audit: DATA.audit ? { length: DATA.audit.length, head: DATA.audit.head, integrity: DATA.audit.integrity } : null };
    downloadFile('aigameria-economy-report.json', JSON.stringify(payload, null, 2), 'application/json');
    toast('The report was downloaded as JSON.');
  }

  // ---------- Settings ----------
  function renderSettings() {
    const summary = DATA.summary;
    const session = DATA.session || {};
    const motionReduced = readStorage(KEYS.motion) === 'reduce';
    const page = el('div', { class: 'page' });
    page.append(pageHead({ eyebrow: 'Settings', title: 'How your economy behaves', sub: 'The visual world, the motion, the account you read, and the data behind the figures.' }));
    page.append(sampleNote());
    if (session.mode === 'guest') {
      page.append(el('p', { class: 'sample-note' }, icon('info', 'ic ic--sm'), el('span', {}, 'You are reading a guest workspace. It keeps sample data; sign in with an AIGAMERIA account to read a real ledger.')));
    }
    page.append(el('section', { class: 'card' },
      el('header', { class: 'card-head' }, el('h2', { class: 'card-title' }, icon('settings'), 'Preferences')),
      el('div', { class: 'setting-row' },
        el('div', { class: 'setting-main' }, el('span', { class: 'setting-name' }, 'Visual world'), el('span', { class: 'setting-note' }, 'Frontier is the dark western ledger. Business is the same desk at dusk — one design system, never a second style.')),
        el('div', { class: 'seg', role: 'group', 'aria-label': 'Visual world' },
          el('button', { type: 'button', 'aria-pressed': String(document.documentElement.dataset.world !== 'business'), on: { click: () => navigate('overview') } }, 'Frontier'),
          el('button', { type: 'button', 'aria-pressed': String(document.documentElement.dataset.world === 'business'), on: { click: () => navigate('business') } }, 'Business'))),
      el('div', { class: 'setting-row' },
        el('div', { class: 'setting-main' }, el('span', { class: 'setting-name' }, 'Reduce motion'), el('span', { class: 'setting-note' }, 'Pause the short rises and the guide’s movement. The device setting “Reduce Motion” is always honoured too.')),
        el('div', { class: 'seg', role: 'group', 'aria-label': 'Motion' },
          el('button', { type: 'button', 'aria-pressed': String(!motionReduced), on: { click: () => { writeStorage(KEYS.motion, 'full'); document.documentElement.dataset.motion = 'full'; paint('settings', { force: true }); } } }, 'Full'),
          el('button', { type: 'button', 'aria-pressed': String(motionReduced), on: { click: () => { writeStorage(KEYS.motion, 'reduce'); document.documentElement.dataset.motion = 'reduce'; paint('settings', { force: true }); } } }, 'Reduced'))),
      el('div', { class: 'setting-row' },
        el('div', { class: 'setting-main' }, el('span', { class: 'setting-name' }, 'You are reading'), el('span', { class: 'setting-note' }, session.mode === 'account' ? `Account ${session.account || ''}` : 'A guest workspace with sample data')),
        el('div', { class: 'row' },
          el('code', { class: 'address' }, session.mode === 'account' ? (session.accountKey || summary.workspace) : workspaceId()),
          el('button', { type: 'button', class: 'btn btn--ghost btn--sm', on: { click: action(async () => { await navigator.clipboard.writeText(session.mode === 'account' ? (session.accountKey || '') : workspaceId()); toast('The id was copied.'); }) } }, icon('copy', 'ic ic--sm'), 'Copy'))),
      el('div', { class: 'setting-row' },
        el('div', { class: 'setting-main' }, el('span', { class: 'setting-name' }, 'Reset the sample workspace'), el('span', { class: 'setting-note' }, session.mode === 'account' ? 'A real account is never reset to sample data.' : 'Brings back the sample event log, the sample network and the demo offer.')),
        el('button', { type: 'button', class: 'btn btn--danger btn--sm', disabled: session.mode === 'account', on: { click: () => openModal('Reset this workspace?', resetBody()) } }, 'Reset…'))));

    page.append(el('section', { class: 'card' },
      el('header', { class: 'card-head' }, el('h2', { class: 'card-title' }, icon('shield'), 'What is real and what is sample')),
      el('div', { class: 'stack' },
        fact('Money and balances', 'Computed by /api/economy from the verified earning events in your ledger'),
        fact('A verified earning', 'Posted by its source with a verification method and reference; a duplicate (source, externalId, type) is refused'),
        fact('Quest completion', 'Adds XP and points only — it never creates money'),
        fact('A commission', 'Generated only by a verified earning of a referred account; approved by you, paid by the service'),
        fact('This ledger', summary && summary.demo ? 'A guest sample workspace (sample events, marked demo)' : `Account ${summary.account || ''} — real ledger, never sample data`),
        fact('Wallet portfolio', (DATA.wallet && DATA.wallet.source) === 'live' ? 'Live and watch-only from the wallet service' : (summary && summary.demo) ? 'Sample portfolio marked Sample' : 'Unavailable — no sample figure stands in for it'),
        fact('A transfer', 'Signed in your own wallet; recorded as a payout only after the transaction is confirmed'),
        fact('Private keys', 'Made on this device only; the server keeps addresses, never keys'),
        fact('AI advisor', (DATA.advisor && DATA.advisor.modelConfigured) ? 'A configured model rewrites an answer that cites ledger events and uses only ledger figures' : 'No model endpoint: answers are computed from your ledger with event citations'))));
    return page;
  }

  function resetBody() {
    return el('div', { class: 'stack' },
      el('p', { class: 'muted' }, 'This replaces the guest event log, quests, wallets, transfers and sponsor records with the sample data again.'),
      el('div', { class: 'form-actions' },
        el('button', { type: 'button', class: 'btn btn--danger', on: { click: action(async () => {
          await api.post('workspace/reset', {});
          closeOverlay(refs.modal);
          state.rendered.clear();
          await paint('settings', { force: true });
          toast('The sample workspace was restored.');
        }) } }, 'Reset workspace'),
        el('button', { type: 'button', class: 'btn btn--ghost', on: { click: () => closeOverlay(refs.modal) } }, 'Cancel')));
  }

  // ---------- the command palette ----------
  let paletteItems = [];
  let paletteIndex = 0;
  function paletteCommands() {
    const commands = [];
    for (const view of VIEWS) commands.push({ group: 'Sections', name: VIEW_LABELS[view], sub: 'Open this section', icon: VIEW_ICONS[view], run: () => navigate(view) });
    commands.push({ group: 'Actions', name: 'Ask the Frontier Guide', sub: 'Open the advisor and its question field', icon: 'guide', run: () => { navigate('guide'); setTimeout(() => { const field = document.getElementById('guideInput'); if (field) field.focus(); }, 450); } });
    commands.push({ group: 'Actions', name: 'Export ledger as CSV', sub: 'Needs the Earnings view to be loaded', icon: 'reports', run: () => { if (DATA.ledger) exportLedgerCsv(); else { navigate('earnings'); setTimeout(exportLedgerCsv, 700); } } });
    for (const quest of DATA.quests && DATA.quests.quests ? DATA.quests.quests : []) {
      commands.push({ group: 'Quests', name: quest.title, sub: `${quest.category} · ${quest.rewardCents > 0 ? money(quest.rewardCents) : 'XP and points'} · ${quest.status}`, icon: 'gaming', run: () => { navigate('gaming'); setTimeout(() => { const row = DATA.quests && DATA.quests.quests ? DATA.quests.quests.find((item) => item.id === quest.id) : null; if (row) openQuestPanel(row); }, 600); } });
    }
    for (const offer of DATA.sponsors && DATA.sponsors.offers ? DATA.sponsors.offers : []) {
      commands.push({ group: 'Sponsor offers', name: `${offer.from} — ${money(offer.amountCents)}`, sub: `${offer.months} months · ${offer.status}`, icon: 'handshake', run: () => { navigate('business'); setTimeout(() => openOfferSheet(offer), 650); } });
    }
    for (const entry of DATA.ledger && DATA.ledger.entries ? DATA.ledger.entries.slice(0, 30) : []) {
      commands.push({ group: 'Transactions', name: entry.label, sub: `${money(entry.amountCents)} · ${entry.status} · ${formatDay(entry.at)}`, icon: sourceIcon(entry.source), run: () => { navigate('earnings'); setTimeout(() => openTransactionPanel(entry), 650); } });
    }
    return commands;
  }
  function openPalette() {
    if (!refs.palette.hidden) { refs.paletteInput.focus(); return; }
    refs.paletteInput.value = '';
    renderPalette('');
    openOverlay(refs.palette, { focus: refs.paletteInput });
    loadPaletteData();
  }
  async function loadPaletteData() {
    try { if (!DATA.quests) DATA.quests = await api.get('quests'); } catch { /* the palette still searches the sections */ }
    try { if (!DATA.ledger) DATA.ledger = await api.get('ledger'); } catch { /* the palette still searches the sections */ }
    try { if (!DATA.sponsors) DATA.sponsors = await api.get('sponsors'); } catch { /* the palette still searches the sections */ }
    if (!refs.palette.hidden) renderPalette(refs.paletteInput.value);
  }
  function renderPalette(query) {
    const text = String(query || '').trim().toLowerCase();
    paletteItems = paletteCommands().filter((item) => !text || `${item.group} ${item.name} ${item.sub}`.toLowerCase().includes(text)).slice(0, 40);
    paletteIndex = Math.min(paletteIndex, Math.max(0, paletteItems.length - 1));
    if (!paletteItems.length) { refs.paletteBody.replaceChildren(el('div', { class: 'empty' }, icon('search', 'ic'), el('h3', {}, 'Nothing matches'), el('p', {}, 'Try “wallet”, “quest”, “referral” or “sponsor”.'))); return; }
    const rows = paletteItems.map((item, index) => el('button', { type: 'button', class: `palette-item ${index === paletteIndex ? 'palette-item--active' : ''}`, role: 'option', 'aria-selected': String(index === paletteIndex),
      on: { click: () => { closeOverlay(refs.palette); item.run(); }, mouseenter: () => { paletteIndex = index; } } },
      icon(item.icon, 'ic'),
      el('span', { class: 'palette-item-main' }, el('span', { class: 'palette-item-name' }, item.name), el('span', { class: 'palette-item-sub' }, `${item.group} · ${item.sub}`))));
    refs.paletteBody.replaceChildren(...rows);
  }
  function movePalette(direction) {
    if (!paletteItems.length) return;
    paletteIndex = (paletteIndex + direction + paletteItems.length) % paletteItems.length;
    renderPalette(refs.paletteInput.value);
    const active = refs.paletteBody.querySelector('.palette-item--active');
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
  }

  // ---------- boot ----------
  function wireShell() {
    refs.view = document.getElementById('view');
    refs.panel = document.getElementById('panel');
    refs.panelTitle = document.getElementById('panelTitle');
    refs.panelBody = document.getElementById('panelBody');
    refs.modal = document.getElementById('modal');
    refs.modalTitle = document.getElementById('modalTitle');
    refs.modalBody = document.getElementById('modalBody');
    refs.navSheet = document.getElementById('navSheet');
    refs.navSheetBody = document.getElementById('navSheetBody');
    refs.palette = document.getElementById('palette');
    refs.paletteInput = document.getElementById('paletteInput');
    refs.paletteBody = document.getElementById('paletteBody');
    refs.toast = document.getElementById('toast');
    refs.toastText = document.getElementById('toastText');
    refs.sampleBadge = document.getElementById('sampleBadge');
    refs.quickPanel = document.getElementById('quickPanel');
    refs.quickToggle = document.getElementById('quickToggle');

    document.getElementById('panelClose').addEventListener('click', () => closeOverlay(refs.panel));
    document.getElementById('modalClose').addEventListener('click', () => closeOverlay(refs.modal));
    document.getElementById('navSheetClose').addEventListener('click', () => closeOverlay(refs.navSheet));
    document.getElementById('paletteClose').addEventListener('click', () => closeOverlay(refs.palette));
    document.getElementById('toastClose').addEventListener('click', () => { refs.toast.hidden = true; });
    for (const node of [refs.panel, refs.modal, refs.navSheet, refs.palette]) node.addEventListener('click', (event) => { if (event.target === node) closeOverlay(node); });
    document.getElementById('searchOpen').addEventListener('click', () => openPalette());
    document.getElementById('guideJump').addEventListener('click', () => navigate('guide'));

    for (const button of document.querySelectorAll('[data-world-btn]')) {
      button.addEventListener('click', () => {
        const world = button.dataset.worldBtn;
        if (world === 'business') navigate('business');
        else if (currentView === 'business') navigate('overview');
        else applyWorld();
      });
    }
    for (const button of document.querySelectorAll('.rail-key[data-view], .dock-key[data-view]')) button.addEventListener('click', () => navigate(button.dataset.view));

    const more = document.querySelector('.dock-key[data-more]');
    if (more) {
      more.addEventListener('click', () => {
        refs.navSheetBody.replaceChildren();
        for (const view of VIEWS) {
          const button = navButton(view, 'rail-key');
          button.addEventListener('click', () => { closeOverlay(refs.navSheet); navigate(view); });
          refs.navSheetBody.append(button);
        }
        openOverlay(refs.navSheet);
      });
    }
    refs.quickToggle.addEventListener('click', () => {
      const open = refs.quickPanel.hidden;
      refs.quickPanel.hidden = !open;
      refs.quickToggle.setAttribute('aria-expanded', String(open));
    });
    for (const button of refs.quickPanel.querySelectorAll('[data-quick]')) {
      button.addEventListener('click', () => {
        refs.quickPanel.hidden = true;
        refs.quickToggle.setAttribute('aria-expanded', 'false');
        const target = button.dataset.quick;
        if (target === 'guide') { navigate('guide'); setTimeout(() => { const field = document.getElementById('guideInput'); if (field) field.focus(); }, 450); }
        else if (target === 'earnings') { state.earningsFilter = 'all'; navigate('earnings'); }
        else navigate(target);
      });
    }
    document.addEventListener('click', (event) => {
      if (refs.quickPanel.hidden) return;
      if (refs.quickPanel.contains(event.target) || refs.quickToggle.contains(event.target)) return;
      refs.quickPanel.hidden = true;
      refs.quickToggle.setAttribute('aria-expanded', 'false');
    });
    document.addEventListener('keydown', (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); openPalette(); return; }
      if (event.key === 'Escape' && overlays.length) { event.preventDefault(); closeTopOverlay(); return; }
      if (event.key === 'Tab' && overlays.length) {
        const top = overlays[overlays.length - 1].node;
        const dialog = top.querySelector('[role="dialog"]') || top;
        const items = focusable(dialog);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
    refs.paletteInput.addEventListener('input', () => { paletteIndex = 0; renderPalette(refs.paletteInput.value); });
    refs.paletteInput.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') { event.preventDefault(); movePalette(1); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); movePalette(-1); }
      else if (event.key === 'Enter') { event.preventDefault(); const item = paletteItems[paletteIndex]; if (item) { closeOverlay(refs.palette); item.run(); } }
    });
    window.addEventListener('hashchange', () => { paint(viewFromHash()); });
    window.addEventListener('online', () => { toast('Connection restored. Refresh a section to read the economy again.'); });
    window.addEventListener('offline', () => { toast('Connection lost. The figures shown are the last ones read.'); });
    if (window.matchMedia) {
      const media = window.matchMedia('(prefers-reduced-motion: reduce)');
      const listener = () => { if (media.matches) document.documentElement.dataset.motion = 'reduce'; else document.documentElement.dataset.motion = readStorage(KEYS.motion) === 'reduce' ? 'reduce' : 'full'; };
      if (media.addEventListener) media.addEventListener('change', listener);
      listener();
    }
    document.documentElement.dataset.motion = readStorage(KEYS.motion) === 'reduce' ? 'reduce' : 'full';
  }

  function boot() {
    wireShell();
    workspaceId();
    const initial = viewFromHash();
    paint(initial).catch(() => { refs.view.replaceChildren(errorCard(initial, 'The economy service could not be reached. Try again.')); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
