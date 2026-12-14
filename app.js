import * as C from './core.js';

/* ---------- Storage (keys prefixed: the origin is shared with other tools) ---------- */
const KEY = 'garage-data';
const THEME_KEY = 'garage-theme';
const UI_KEY = 'garage-ui';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = id => `<svg class="i" aria-hidden="true"><use href="#i-${id}"/></svg>`;

function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

let today = C.todayISO();
let state = C.emptyState();
let ui = { year: null, showAllUp: false };

function load() {
  const raw = lsGet(KEY);
  if (raw) {
    try {
      const r = C.normalizeState(JSON.parse(raw));
      state = r.state;
      if (r.errors.length) console.warn('Garage: skipped unreadable records', r.errors);
    } catch (e) {
      lsSet(KEY + '-unreadable-' + Date.now(), raw); // keep what we couldn't read instead of overwriting it
    }
  }
  try { ui = { ...ui, ...JSON.parse(lsGet(UI_KEY) || '{}') }; } catch (e) {}
}
function persist() {
  const ok = lsSet(KEY, JSON.stringify(C.backupObject(state)));
  $('#storage-banner').hidden = ok;
}
/* Every normal save also tells Tuna Sync (Google Drive) that something changed. Pulls from Drive use persist(), so they never echo back. */
function save() {
  persist();
  try { window.TunaSync?.changed('garage'); } catch (e) {}
}
function saveUI() { lsSet(UI_KEY, JSON.stringify({ year: ui.year })); }
function snapshot() { return JSON.parse(JSON.stringify(state)); }
function restore(snap) { state = snap; save(); renderAll(); }

/* ---------- Helpers ---------- */
const car = () => state.cars.find(c => c.id === state.settings.activeCarId) || state.cars[0] || null;
const carById = id => state.cars.find(c => c.id === id);
const per100 = (v, unit) => `${C.num(v, 1, 1)} ${unit}/100 km`;
const eurKm = v => (v == null ? '–' : `${C.money(v, 3)}/km`);
const plural = C.plural;
function ageText(c) {
  if (!C.isValidISO(c.regDate)) return '';
  const y = C.yearsBetween(c.regDate, today);
  if (y < 1) { const m = Math.max(0, Math.floor(C.daysBetween(c.regDate, today) / 30.44)); return m <= 0 ? 'new' : `${plural(m, 'month')} old`; }
  return `${plural(y, 'year')} old`;
}
function plateHTML(p) { return p ? `<span class="plate" aria-label="Plate ${esc(p)}"><span>${esc(p)}</span></span>` : ''; }
function niceMax(v) {
  if (!(v > 0)) return 10;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
function dateBox(iso) { const { m, d } = C.parseISO(iso); return `<span class="dt" aria-hidden="true"><b>${d}</b><span>${C.monthName(m)}</span></span>`; }

/* ---------- Tabs ---------- */
const TABS = ['home', 'fuel', 'costs', 'service', 'settings'];
let tab = 'home';
let shownTab = null;
function setTab(name, { scroll = true } = {}) {
  tab = TABS.includes(name) ? name : 'home';
  if (shownTab && shownTab !== tab) hideToast(); // a toast belongs to the view it appeared on
  shownTab = tab;
  const onboarding = !state.cars.length && tab !== 'settings';
  for (const t of TABS) $(`#view-${t}`).hidden = onboarding || t !== tab;
  $('#view-onboard').hidden = !onboarding;
  $$('[data-tab]').forEach(b => { if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  history.replaceState(null, '', tab === 'home' ? location.pathname + location.search : '#' + tab);
  renderFab(); renderCarbar();
  if (scroll) window.scrollTo(0, 0);
}
function renderFab() {
  const fab = $('#fab');
  const map = { home: ['Fill-up', 'add-fill', 'Log a fill-up'], fuel: ['Fill-up', 'add-fill', 'Log a fill-up'], costs: ['Cost', 'add-cost', 'Log a cost'], service: ['Item', 'add-maint', 'Add a service item'] };
  const m = state.cars.length ? map[tab] : null;
  fab.hidden = !m;
  if (m) { $('#fab-label').textContent = m[0]; fab.dataset.action = m[1]; fab.setAttribute('aria-label', m[2]); }
}

/* ---------- Car switcher ---------- */
function renderCarbar() {
  const bar = $('#carbar');
  bar.hidden = !state.cars.length || tab === 'settings';
  if (bar.hidden) return;
  const active = car();
  bar.innerHTML = state.cars.map(c => `<button type="button" class="chip" data-car="${esc(c.id)}" aria-pressed="${c.id === active.id}">${icon('car')}${esc(c.name)}${c.plate ? ` <small>${esc(c.plate)}</small>` : ''}</button>`).join('')
    + `<button type="button" class="chip add" data-action="add-car">${icon('plus')}Add car</button>`;
}
function setActiveCar(id) {
  if (!carById(id)) return;
  state.settings.activeCarId = id; save(); renderAll();
}

/* ---------- Charts (HTML bars: accessible buttons, stacked fuel + other) ---------- */
function barChart(rows, { id, label, fuelOnly = false }) {
  const max = niceMax(Math.max(...rows.map(r => (fuelOnly ? r.fuel : r.total))));
  const total = rows.reduce((a, r) => a + (fuelOnly ? r.fuel : r.total), 0);
  const withData = rows.filter(r => (fuelOnly ? r.fuel : r.total) > 0).length;
  const bars = rows.map((r, i) => {
    const v = fuelOnly ? r.fuel : r.total;
    const name = C.fmtMonth(r.key, true);
    const aria = `${name}: ${C.money(v)}${!fuelOnly && v > 0 ? ` (fuel ${C.money(r.fuel)}, other ${C.money(r.other)})` : ''}`;
    const other = fuelOnly ? 0 : r.other;
    return `<button type="button" class="bar" data-i="${i}" aria-label="${esc(aria)}" aria-pressed="false">`
      + (other > 0 ? `<span class="s-other" style="height:${(other / max * 100).toFixed(2)}%"></span>` : '')
      + (r.fuel > 0 ? `<span class="s-fuel" style="height:${(r.fuel / max * 100).toFixed(2)}%"></span>` : '')
      + `</button>`;
  }).join('');
  const labels = rows.map(r => { const m = Number(r.key.slice(5, 7)); return `<span aria-hidden="true">${C.monthName(m).slice(0, rows.length > 12 ? 1 : 3)}</span>`; }).join('');
  const summary = `${label}: <strong>${C.money(total)}</strong>${withData ? ` · avg ${C.money(total / Math.max(1, withData))} in months with spending` : ''}`;
  return `<div class="chart" id="${id}" data-summary="${esc(summary)}" data-rows='${esc(JSON.stringify(rows.map(r => ({ k: r.key, f: r.fuel, o: r.other }))))}' data-fuel-only="${fuelOnly}">
    <div class="gridline" style="top:6px"><span>${C.money(max, 0)}</span></div>
    <div class="bars" role="group" aria-label="${esc(label)} per month">${bars}</div>
    <div class="bar-labels">${labels}</div>
    <div class="chart-cap" aria-live="polite"><span>${summary}</span></div>
  </div>`;
}
function onBar(btn) {
  const chart = btn.closest('.chart');
  const rows = JSON.parse(chart.dataset.rows);
  const r = rows[Number(btn.dataset.i)];
  const fuelOnly = chart.dataset.fuelOnly === 'true';
  const was = btn.getAttribute('aria-pressed') === 'true';
  $$('.bar', chart).forEach(b => b.setAttribute('aria-pressed', 'false'));
  const cap = $('.chart-cap', chart);
  if (was) { cap.innerHTML = `<span>${chart.dataset.summary}</span>`; return; }
  btn.setAttribute('aria-pressed', 'true');
  const total = fuelOnly ? r.f : r.f + r.o;
  cap.innerHTML = `<span><strong>${esc(C.fmtMonth(r.k, true))}</strong>: ${C.money(total)}</span>${fuelOnly ? '' : `<span>fuel ${C.money(r.f)} · other ${C.money(r.o)}</span>`}`;
}

/* ---------- Dashboard ---------- */
function consumptionFor(c) {
  const unit = C.unitFor(c.fuel);
  const { segments, per } = C.consumption(state.fills, c.id, unit);
  const all = C.avgConsumption(segments);
  const recent = C.avgConsumption(segments, C.addMonths(today, -3));
  let alt = null;
  if (c.fuel === 'phev') { const k = C.consumption(state.fills, c.id, 'kWh'); alt = C.avgConsumption(k.segments); }
  return { unit, segments, per, all, recent, alt };
}
function kpi(lbl, val, sub = '', unit = '') { return `<div class="kpi"><div class="lbl">${lbl}</div><div class="val">${val}${unit && val !== '–' ? `<small>${unit}</small>` : ''}</div><div class="sub">${sub || '&nbsp;'}</div></div>`; }

function renderHome() {
  const c = car();
  if (!c) return;
  const odo = C.latestOdo(state, c.id);
  const meta = plateHTML(c.plate) + `<span>${esc([C.FUELS[c.fuel].label, ageText(c)].filter(Boolean).join(' · '))}</span>`;
  $('#hero').innerHTML = `<div class="hero">
    <div class="avatar">${icon('car')}</div>
    <div class="hero-main"><h2>${esc(c.name)}</h2><div class="meta">${meta}</div><div class="hero-odo"><b>${C.km(odo)}</b> <span>odometer</span></div></div>
    <button type="button" class="icon-btn sm plain" data-action="edit-car" aria-label="Edit ${esc(c.name)}">${icon('edit')}</button>
  </div>`;

  const cons = consumptionFor(c);
  const cpk = C.costPerKm(state, c.id);
  const months = C.monthlyTotals(state, c.id, today, 12);
  const thisMonth = months[months.length - 1];
  const year = C.yearlyTotals(state, c.id).find(y => y.year === C.parseISO(today).y);
  const u = cons.unit;
  $('#kpis').innerHTML = [
    kpi('Average', cons.all ? C.num(cons.all.per100, 1, 1) : '–', cons.all ? `over ${C.km(cons.all.dist)}${cons.alt ? ` · ${per100(cons.alt.per100, 'kWh')}` : ''}` : 'needs two full tanks', `${u}/100 km`),
    kpi('Last 3 months', cons.recent ? C.num(cons.recent.per100, 1, 1) : '–', cons.recent ? plural(cons.recent.count, u === 'kWh' ? 'charge' : 'tank') : 'no full-to-full yet', `${u}/100 km`),
    kpi(u === 'kWh' ? 'Energy €/km' : 'Fuel €/km', cons.all ? C.money(cons.all.perKm, 3) : '–', cons.all ? `${C.money(cons.all.perKm * 100)} per 100 km` : ''),
    kpi('Overall €/km', cpk.perKm != null ? C.money(cpk.perKm, 3) : '–', cpk.perKm != null ? `all costs over ${C.km(cpk.dist)}` : 'log a few entries first'),
    kpi('This month', C.money(thisMonth.total), `fuel ${C.money(thisMonth.fuel, 0)} · other ${C.money(thisMonth.other, 0)}`),
    kpi(`In ${C.parseISO(today).y}`, C.money(year ? year.total : 0), year ? `fuel ${C.money(year.fuel, 0)} · other ${C.money(year.other, 0)}` : 'nothing logged yet'),
  ].join('');

  renderUpcoming();
  $('#home-chart').innerHTML = barChart(months, { id: 'chart-home', label: 'Last 12 months' });
}

const KIND_ICON = { ipo: 'clipboard', iuc: 'euro', insurance: 'shield', maint: 'wrench' };
function upItemHTML(it, many) {
  const carNames = it.carIds.map(id => carById(id)?.name).filter(Boolean);
  const who = many ? `<small>${esc(carNames.length > 1 ? 'all cars' : carNames[0] || '')}</small>` : '';
  let when, sub = '';
  if (it.date) { when = C.relDays(it.date, today); sub = C.fmtDate(it.date); }
  else if (it.kmLeft != null) { when = it.kmLeft <= 0 ? `${C.km(-it.kmLeft)} over` : `in ${C.km(it.kmLeft)}`; }
  else when = '';
  return `<li><button type="button" class="up-item st-${it.status}" data-up="${esc(it.uid)}">
    <span class="badge">${icon(KIND_ICON[it.kind])}</span>
    <span class="up-main"><span class="nm">${esc(it.title)}${who}</span><span class="wh">${esc(it.detail)}</span></span>
    <span class="when">${esc(when)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>
  </button></li>`;
}
let upCache = [];
function renderUpcoming() {
  upCache = C.comingUp(state, today);
  const many = state.cars.length > 1;
  const list = $('#upcoming');
  if (!upCache.length) {
    list.innerHTML = `<li class="mini-empty">Nothing due. Add the first registration date and insurance renewal to see IPO, IUC and insurance here.<br><button type="button" class="btn small" data-action="edit-car" data-focus="reg">${icon('edit')}Edit car details</button></li>`;
    return;
  }
  const shown = ui.showAllUp ? upCache : upCache.slice(0, 6);
  list.innerHTML = shown.map(it => upItemHTML(it, many)).join('')
    + (upCache.length > 6 ? `<li><button type="button" class="btn small ghost" id="up-more" style="margin-top:6px">${ui.showAllUp ? 'Show less' : `Show all ${upCache.length}`}</button></li>` : '');
}
function openUpcoming(uid) {
  const it = upCache.find(x => x.uid === uid);
  if (!it) return;
  if (it.kind === 'maint') { setActiveCar(it.carIds[0]); openMaint(state.maint.find(m => m.id === it.maintId)); return; }
  if (it.kind === 'iuc' && it.carIds.length > 1) { setTab('service'); return; }
  setActiveCar(it.carIds[0]); openCar(carById(it.carIds[0]), { insurance: 'ins', ipo: 'ipo', iuc: 'iuc' }[it.kind] || 'reg');
}

/* ---------- Fill-ups ---------- */
function renderFuel() {
  const c = car();
  if (!c) return;
  const cons = consumptionFor(c);
  const fills = state.fills.filter(f => f.carId === c.id);
  const totalSpend = fills.reduce((a, f) => a + f.total, 0);
  const unitFills = fills.filter(f => f.unit === cons.unit).sort((a, b) => C.cmpDate(b.date, a.date) || b.odo - a.odo);
  const last = unitFills[0];
  const u = cons.unit;
  $('#fuel-kpis').innerHTML = [
    kpi('Average', cons.all ? C.num(cons.all.per100, 1, 1) : '–', cons.all ? `over ${C.km(cons.all.dist)}` : 'needs two full tanks', `${u}/100 km`),
    kpi('Last 3 months', cons.recent ? C.num(cons.recent.per100, 1, 1) : '–', cons.recent ? plural(cons.recent.count, u === 'kWh' ? 'charge' : 'tank') : '', `${u}/100 km`),
    kpi(u === 'kWh' ? 'Energy €/km' : 'Fuel €/km', cons.all ? C.money(cons.all.perKm, 3) : '–', cons.all ? `${C.money(cons.all.perKm * 100)} per 100 km` : ''),
    kpi('Last price', last ? C.money(last.ppu, 3) : '–', last ? C.fmtDate(last.date) : '', last ? `/${u}` : ''),
    kpi(u === 'kWh' ? 'Energy bought' : 'Fuel bought', C.num(unitFills.reduce((a, f) => a + f.qty, 0), 0), plural(unitFills.length, 'entry', 'entries'), u),
    kpi('Total spent', C.money(totalSpend), cons.alt ? `incl. charging · ${per100(cons.alt.per100, 'kWh')}` : 'on fuel and charging'),
  ].join('');
  const months = C.monthlyTotals(state, c.id, today, 12);
  $('#fuel-chart').innerHTML = barChart(months, { id: 'chart-fuel', label: 'Last 12 months', fuelOnly: true });
  $('#fuel-chart-aside').textContent = '';

  const all = fills.sort((a, b) => C.cmpDate(b.date, a.date) || b.odo - a.odo);
  $('#fill-count').textContent = all.length ? plural(all.length, 'entry', 'entries') : '';
  if (!all.length) {
    $('#fill-list').innerHTML = `<li class="mini-empty">No fill-ups yet. Log every fill from now on, starting with a full tank: consumption appears from the second full tank.<br><button type="button" class="btn small primary" data-action="add-fill">${icon('plus')}Log a fill-up</button></li>`;
    return;
  }
  const perAll = new Map([...cons.per, ...(c.fuel === 'phev' ? C.consumption(state.fills, c.id, 'kWh').per : new Map())]);
  let html = '', curMonth = '';
  const monthTotals = {};
  for (const f of all) monthTotals[C.monthKey(f.date)] = (monthTotals[C.monthKey(f.date)] || 0) + f.total;
  for (const f of all) {
    const mk = C.monthKey(f.date);
    if (mk !== curMonth) { curMonth = mk; html += `<li class="month-li"><div class="month-h"><span>${C.fmtMonth(mk, true)}</span><span>${C.money(monthTotals[mk])}</span></div></li>`; }
    const p = perAll.get(f.id) || { state: 'gap' };
    const pill = p.state === 'ok' ? `<span class="pill accent">${C.num(p.value, 1, 1)} ${f.unit}/100</span>`
      : p.state === 'partial' ? `<span class="pill muted">partial</span>`
      : p.state === 'first' ? `<span class="pill muted">start</span>`
      : `<span class="pill muted">${f.missed ? 'after gap' : '—'}</span>`;
    html += `<li><button type="button" class="row" data-fill="${esc(f.id)}" aria-label="Edit fill-up of ${esc(C.fmtDate(f.date))}">
      ${dateBox(f.date)}
      <span class="row-main"><span class="nm">${C.num(f.qty, 2)} ${f.unit} · ${C.money(f.ppu, 3)}/${f.unit}</span><span class="meta">${C.km(f.odo)}${f.station ? ` · ${esc(f.station)}` : ''}${f.full ? '' : ' · top-up'}</span></span>
      <span class="row-right"><b>${C.money(f.total)}</b>${pill}</span>
    </button></li>`;
  }
  $('#fill-list').innerHTML = html;
}

/* ---------- Costs ---------- */
function renderCosts() {
  const c = car();
  if (!c) return;
  const years = C.yearlyTotals(state, c.id);
  const thisY = C.parseISO(today).y;
  const yearList = [...new Set([thisY, ...years.map(y => y.year)])].sort((a, b) => b - a);
  if (!yearList.includes(ui.year)) ui.year = thisY;
  const sel = ui.year;
  const cpk = C.costPerKm(state, c.id);
  const yr = years.find(y => y.year === sel) || { fuel: 0, other: 0, total: 0, byCat: {} };
  const months = C.monthlyTotals(state, c.id, `${sel}-12-01`, 12);
  const lastM = sel === thisY ? C.parseISO(today).m : 12;
  const firstIdx = months.findIndex(r => r.total > 0);
  const firstM = firstIdx >= 0 ? Math.min(firstIdx + 1, lastM) : 1;
  const monthsElapsed = Math.max(1, lastM - firstM + 1);
  $('#cost-kpis').innerHTML = [
    kpi('Overall €/km', cpk.perKm != null ? C.money(cpk.perKm, 3) : '–', cpk.perKm != null ? `over ${C.km(cpk.dist)}` : 'log a few entries first'),
    kpi(`Total ${sel}`, C.money(yr.total), `fuel ${C.money(yr.fuel, 0)} · other ${C.money(yr.other, 0)}`),
    kpi(`Per month ${sel}`, C.money(yr.total / monthsElapsed), `average over ${plural(monthsElapsed, 'month')}`),
    kpi('All time', C.money(cpk.total), `fuel ${C.money(cpk.fuel, 0)} · other ${C.money(cpk.total - cpk.fuel, 0)}`),
  ].join('');

  $('#year-seg').innerHTML = yearList.slice(0, 6).map(y => `<button type="button" data-year="${y}" aria-pressed="${y === sel}">${y}</button>`).join('');
  $('#year-chart').innerHTML = barChart(months, { id: 'chart-year', label: `Total ${sel}` });
  const cell = v => `<td class="${v ? '' : 'zero'}">${v ? C.money(v) : '–'}</td>`;
  const shownMonths = firstIdx >= 0 ? months.slice(firstM - 1, lastM) : [];
  $('#month-table').innerHTML = `<thead><tr><th scope="col">Month</th><th scope="col">Fuel</th><th scope="col">Other</th><th scope="col">Total</th></tr></thead><tbody>`
    + shownMonths.slice().reverse().map(r => `<tr><td>${C.monthName(Number(r.key.slice(5)), true)}</td>${cell(r.fuel)}${cell(r.other)}${cell(r.total)}</tr>`).join('')
    + `</tbody><tfoot><tr><td>${sel}</td><td>${C.money(yr.fuel)}</td><td>${C.money(yr.other)}</td><td>${C.money(yr.total)}</td></tr></tfoot>`;

  const cats = Object.entries(yr.byCat).sort((a, b) => b[1] - a[1]);
  const catInfo = k => (k === 'fuel' ? { label: c.fuel === 'electric' ? 'Charging' : 'Fuel', color: C.FUEL_COLOR } : C.COST_CATS[k]);
  $('#bk-aside').textContent = String(sel);
  $('#breakdown').innerHTML = !cats.length ? `<p class="mini-empty">Nothing logged in ${sel}.</p>`
    : `<div class="stackbar" aria-hidden="true">${cats.map(([k, v]) => `<span style="flex:${v};background:${catInfo(k).color}"></span>`).join('')}</div>`
      + cats.map(([k, v]) => `<div class="bk-row"><span class="bk-dot" style="background:${catInfo(k).color}"></span><span class="bk-name">${esc(catInfo(k).label)}</span><span class="bk-amt">${C.money(v)}<small>${Math.round(v / yr.total * 100)}%</small></span></div>`).join('');

  $('#year-table').innerHTML = !years.length ? '<tbody><tr><td class="zero">Nothing logged yet.</td></tr></tbody>'
    : `<thead><tr><th scope="col">Year</th><th scope="col">Fuel</th><th scope="col">Other</th><th scope="col">Total</th></tr></thead><tbody>`
      + years.map(y => `<tr><td>${y.year}</td>${cell(y.fuel)}${cell(y.other)}${cell(y.total)}</tr>`).join('') + '</tbody>';

  const costs = state.costs.filter(x => x.carId === c.id && Number(x.date.slice(0, 4)) === sel).sort((a, b) => C.cmpDate(b.date, a.date) || b.created - a.created);
  $('#cost-count').textContent = costs.length ? `${plural(costs.length, 'cost')} in ${sel}` : '';
  $('#cost-list').innerHTML = !costs.length
    ? `<li class="mini-empty">No other costs in ${sel}. Servicing, tolls, parking, insurance, IUC and the rest go here.<br><button type="button" class="btn small primary" data-action="add-cost">${icon('plus')}Log a cost</button></li>`
    : costs.map(x => `<li><button type="button" class="row" data-cost="${esc(x.id)}" aria-label="Edit ${esc(C.COST_CATS[x.category].label)} cost of ${esc(C.fmtDate(x.date))}">
        ${dateBox(x.date)}
        <span class="row-main"><span class="nm"><span class="dot" style="background:${C.COST_CATS[x.category].color}"></span>${esc(C.COST_CATS[x.category].label)}</span><span class="meta">${[x.note && esc(x.note), x.odo != null && C.km(x.odo), x.done.length && `${plural(x.done.length, 'item')} done`].filter(Boolean).join(' · ') || '&nbsp;'}</span></span>
        <span class="row-right"><b>${C.money(x.amount)}</b></span>
      </button></li>`).join('');
}

/* ---------- Service ---------- */
function renderService() {
  const c = car();
  if (!c) return;
  const ipo = C.nextIPO(c, today);
  const iuc = c.iucExempt ? null : C.iucDeadlines(state.cars, today).find(d => d.carIds.includes(c.id));
  const ins = C.nextInsurance(c, today);
  const row = (ic, cls, nm, meta, when, sub) => `<div class="deadline st-${cls}"><span class="badge">${icon(ic)}</span><div><div class="nm">${nm}</div><div class="meta">${meta}</div></div><div class="when">${when}${sub ? `<small>${sub}</small>` : ''}</div></div>`;
  let html = '';
  if (ipo) {
    const st = ipo.overdue ? 'overdue' : ipo.windowOpen ? 'soon' : 'ok';
    const kind = ipo.age === 4 ? 'first inspection, at 4 years' : `${ipo.age}-year inspection`;
    const meta = ipo.overdue ? `Overdue since ${C.fmtDate(ipo.due)} (${kind}). Book it as soon as you can.`
      : ipo.windowOpen ? `You can do it now: window opened ${C.fmtDate(ipo.windowStart)} (${kind})`
      : `Due ${C.fmtDate(ipo.due)} (${kind}). You can do it from ${C.fmtDate(ipo.windowStart)}.`;
    html += row('clipboard', st, 'IPO inspection', esc(meta), esc(C.relDays(ipo.due, today)), C.fmtDate(ipo.due));
  } else html += row('clipboard', 'ok', 'IPO inspection', 'Add the first registration date to work out the inspection dates.', '', '');
  if (c.iucExempt) html += row('euro', 'ok', 'IUC', 'Marked as exempt.', '', '');
  else if (!C.isValidISO(c.regDate)) html += row('euro', 'ok', 'IUC', 'Add the first registration date to see when it is due.', '', '');
  else if (iuc) {
    const st = C.daysBetween(today, iuc.due) <= C.SOON_DAYS ? 'soon' : 'ok';
    const shared = iuc.carIds.length > 1 ? ` · one bill for ${plural(iuc.carIds.length, 'car')}` : '';
    html += row('euro', st, `IUC ${iuc.year}${iuc.part ? ` <small class="hint">(${esc(iuc.part.toLowerCase())})</small>` : ''}`, esc(iuc.note + (iuc.amount != null ? ` · ${C.money(iuc.amount)}` : '') + shared), esc(C.relDays(iuc.due, today)), C.fmtDate(iuc.due));
  } else html += row('euro', 'ok', 'IUC', 'Nothing due in the next year (in the year of first registration it is paid at registration).', '', '');
  if (ins) html += row('shield', C.daysBetween(today, ins) <= C.SOON_DAYS ? 'soon' : 'ok', 'Insurance renewal', esc(c.insurer || 'Every year on this date'), esc(C.relDays(ins, today)), C.fmtDate(ins));
  else html += row('shield', 'ok', 'Insurance renewal', 'Add the renewal date in the car details.', '', '');
  $('#deadlines').innerHTML = html;

  const odo = C.latestOdo(state, c.id), kpd = C.kmPerDay(state, c.id);
  $('#kpd').textContent = kpd ? `≈ ${C.num(kpd, 0)} km a day` : '';
  const items = state.maint.filter(m => m.carId === c.id).map(m => ({ m, s: C.maintStatus(m, odo, today, kpd) }));
  const rank = { overdue: 0, soon: 1, ok: 2, unknown: 3 };
  items.sort((a, b) => rank[a.s.status] - rank[b.s.status] || (a.s.when && b.s.when ? C.cmpDate(a.s.when, b.s.when) : a.s.when ? -1 : b.s.when ? 1 : 0));
  $('#maint-list').innerHTML = !items.length ? `<li class="mini-empty">No service items. Add your own, or the usual ones with “Add missing defaults”.</li>`
    : items.map(({ m, s }) => {
      const every = [m.km && C.km(m.km), m.months && plural(m.months, 'month')].filter(Boolean).join(' or ');
      const label = { ok: 'OK', soon: 'Soon', overdue: 'Overdue', unknown: 'Not logged' }[s.status];
      let meta, frac = 0;
      if (s.status === 'unknown') meta = `Every ${every}. Tap to set when it was last done.`;
      else {
        const bits = [];
        if (s.kmLeft != null) bits.push(s.kmLeft <= 0 ? `${C.km(-s.kmLeft)} over` : `${C.km(s.kmLeft)} left`);
        if (s.when) bits.push(`${C.relDays(s.when, today)}${s.estDate && s.when === s.estDate && s.dueDate !== s.when ? ' (est.)' : ''}`);
        meta = `${bits.join(' · ')}<br><span class="hint small">Every ${every} · last ${[m.lastDate && C.fmtDate(m.lastDate), m.lastKm != null && C.km(m.lastKm)].filter(Boolean).join(' at ')}</span>`;
        const fk = s.kmLeft != null && m.km ? 1 - s.kmLeft / m.km : 0;
        const fd = s.daysLeft != null ? 1 - s.daysLeft / (m.months * 30.44) : 0;
        frac = Math.max(0, Math.min(1, Math.max(fk, fd)));
      }
      return `<li><button type="button" class="svc" data-maint="${esc(m.id)}" aria-label="${esc(m.name)}: ${label}">
        <span class="svc-main"><span class="nm"><span>${esc(m.name)}</span><span class="pill ${s.status}">${label}</span></span>
        <span class="meta">${meta}</span>
        ${s.status === 'unknown' ? '' : `<span class="progress ${s.status}" aria-hidden="true"><span style="width:${(frac * 100).toFixed(1)}%"></span></span>`}</span>
      </button></li>`;
    }).join('');
}

/* ---------- Settings ---------- */
function renderSettings() {
  $('#car-list').innerHTML = state.cars.length ? state.cars.map(c => `<div class="car-row">
      <span class="nm">${esc(c.name)}<small>${[c.plate, C.FUELS[c.fuel].label, C.km(C.latestOdo(state, c.id))].filter(Boolean).map(esc).join(' · ')}</small></span>
      <button type="button" class="btn small" data-edit-car="${esc(c.id)}">${icon('edit')}Edit</button>
    </div>`).join('') : '<p class="mini-empty">No cars yet.</p>';
  $('#remind-days').value = String(state.settings.remindDays);
  $('#last-backup').textContent = state.settings.lastBackup ? `Last backup: ${C.fmtDate(state.settings.lastBackup)}.` : (state.cars.length ? 'No backup yet.' : '');
  $('#share-ics').hidden = !canShareFiles();
  applyTheme();
}

function renderAll() {
  if (state.cars.length && !carById(state.settings.activeCarId)) state.settings.activeCarId = state.cars[0].id;
  setTab(tab, { scroll: false });
  if (state.cars.length) { renderHome(); renderFuel(); renderCosts(); renderService(); }
  renderSettings();
}

/* ---------- Theme ---------- */
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
function themeChoice() { const t = lsGet(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'system'; }
function applyTheme() {
  const c = themeChoice();
  if (c === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = c;
  const eff = c === 'system' ? (darkMQ.matches ? 'dark' : 'light') : c;
  const btn = $('#theme-btn');
  btn.innerHTML = icon(eff === 'dark' ? 'sun' : 'moon');
  btn.setAttribute('aria-label', eff === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  btn.title = btn.getAttribute('aria-label');
  const bg = eff === 'dark' ? '#0c111c' : '#f4f6fa';
  $$('meta[name="theme-color"]').forEach(m => { if (c === 'system') m.content = m.media.includes('dark') ? '#0c111c' : '#f4f6fa'; else m.content = bg; });
  $$('#theme-seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === c)));
}
function setTheme(c) { if (c === 'system') lsDel(THEME_KEY); else lsSet(THEME_KEY, c); applyTheme(); }
darkMQ.addEventListener?.('change', applyTheme);

/* ---------- Toast & confirm ---------- */
let toastTimer;
function toast(text, undo) {
  const el = $('#toast'), btn = $('#toast-btn');
  $('#toast-text').textContent = text;
  btn.hidden = !undo;
  btn.onclick = undo ? () => { undo(); hideToast(); toast('Restored.'); } : null;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undo ? 5000 : 4000);
}
function hideToast() { clearTimeout(toastTimer); $('#toast').hidden = true; }
function confirmDlg({ title = 'Are you sure?', text, ok = 'OK', danger = false, cancel = 'Cancel' }) {
  const d = $('#confirm-dlg');
  $('#cf-title').textContent = title;
  $('#cf-text').textContent = text;
  const yes = $('#cf-yes'), no = $('#cf-no');
  yes.textContent = ok;
  yes.classList.toggle('destructive', danger);
  yes.classList.toggle('primary', !danger);
  no.hidden = cancel === null;
  no.textContent = cancel || '';
  return new Promise(resolve => {
    const done = v => { d.removeEventListener('close', onClose); yes.onclick = no.onclick = null; if (d.open) d.close(); resolve(v); };
    const onClose = () => done(false);
    yes.onclick = () => done(true);
    no.onclick = () => done(false);
    d.addEventListener('close', onClose);
    d.showModal();
    (danger ? no : yes).focus();
  });
}
/* Inline errors: the message element is always in the page (its height is reserved), and the field(s) it belongs to get aria-invalid. */
function setErr(id, msg, fields) {
  $(id).textContent = msg || '';
  for (const f of [].concat(fields || [])) { if (!f) continue; if (msg) f.setAttribute('aria-invalid', 'true'); else f.removeAttribute('aria-invalid'); }
}
/* Re-check a field while the user types, but only once it has been flagged, so errors clear as soon as the value is fixed. */
function live(sel, fn) {
  const el = $(sel);
  const run = () => { if (el.getAttribute('aria-invalid') === 'true') fn(); };
  el.addEventListener('input', run); el.addEventListener('change', run);
}
const MAX_KM = 3000000;
function openDlg(d, focusEl, scrollTo) {
  d.showModal();
  const body = d.querySelector('.dlg-body');
  body?.scrollTo(0, 0);
  if (scrollTo && body) {
    const grp = scrollTo.closest('.fgroup') || scrollTo;
    body.scrollTo(0, Math.max(0, grp.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 12));
    scrollTo.focus({ preventScroll: true });
  } else if (focusEl && matchMedia('(min-width: 900px)').matches) focusEl.focus();
}

/* ---------- Car dialog ---------- */
let editingCar = null;
function openCar(c, focus) {
  editingCar = c || null;
  $('#car-title').textContent = c ? 'Edit car' : 'Add a car';
  $('#car-name').value = c?.name || '';
  $('#car-plate').value = c?.plate || '';
  $('#car-fuel').value = c?.fuel || 'petrol';
  $('#car-reg').value = c?.regDate || '';
  $('#car-odo').value = c ? String(C.latestOdo(state, c.id) || '') : '';
  $('#car-ins').value = c?.insurance || '';
  $('#car-insurer').value = c?.insurer || '';
  $('#car-ipo').value = c?.lastIPO || '';
  $('#car-iuc').value = c?.iucAmount != null ? C.inputNum(c.iucAmount, 2) : '';
  $('#car-iuc-exempt').checked = c ? c.iucExempt : false;
  $('#car-delete').hidden = !c;
  ['name', 'reg', 'odo', 'ipo', 'iuc'].forEach(k => setErr(`#car-${k}-err`, '', $(`#car-${k}`)));
  $('#car-reg').max = today; $('#car-ipo').max = today;
  // "Edit dates" and the deadline rows jump straight to the date they are about.
  openDlg($('#car-dlg'), $('#car-name'), focus ? $('#car-' + focus) : null);
}
function vCarName() { const ok = !!$('#car-name').value.trim(); setErr('#car-name-err', ok ? '' : 'Give the car a name.', $('#car-name')); return ok; }
function vCarReg() {
  const v = $('#car-reg').value;
  const msg = v && (!C.isValidISO(v) || C.cmpDate(v, today) > 0) ? 'The first registration date can’t be in the future.' : '';
  setErr('#car-reg-err', msg, $('#car-reg')); return !msg;
}
function vCarOdo() {
  const raw = $('#car-odo').value.trim();
  const odo = raw ? C.parseKm(raw) : 0;
  let msg = '';
  if (!Number.isFinite(odo) || odo < 0) msg = 'Enter the odometer in km, e.g. 45 300.';
  else if (odo > MAX_KM) msg = `That is more than ${C.km(MAX_KM)}. Check the reading.`;
  else if (editingCar) {
    const last = C.readings(state, editingCar.id).filter(r => r.src !== 'car').sort((a, b) => b.odo - a.odo)[0];
    if (last && odo < last.odo) msg = `Lower than the ${C.km(last.odo)} logged on ${C.fmtDate(last.date)}. The odometer can't go backwards.`;
  }
  setErr('#car-odo-err', msg, $('#car-odo')); return !msg;
}
function vCarIpo() {
  const v = $('#car-ipo').value;
  const msg = v && (!C.isValidISO(v) || C.cmpDate(v, today) > 0) ? 'The last IPO can’t be in the future.' : '';
  setErr('#car-ipo-err', msg, $('#car-ipo')); return !msg;
}
function vCarIuc() {
  const raw = $('#car-iuc').value.trim();
  const v = raw ? C.parseNum(raw) : null;
  const msg = raw && !(v >= 0 && v <= 100000) ? 'Enter the yearly IUC in euros, e.g. 148,32.' : '';
  setErr('#car-iuc-err', msg, $('#car-iuc')); return !msg;
}
function saveCar(e) {
  e.preventDefault();
  const checks = [vCarName(), vCarReg(), vCarOdo(), vCarIpo(), vCarIuc()]; // run all, so every error shows at once
  if (checks.includes(false)) { $('#car-form [aria-invalid="true"]')?.focus(); return; }
  const name = $('#car-name').value.trim();
  const reg = $('#car-reg').value;
  const odoRaw = $('#car-odo').value.trim();
  const odo = odoRaw ? C.parseKm(odoRaw) : 0;
  const iucRaw = $('#car-iuc').value.trim();
  const iuc = iucRaw ? C.parseNum(iucRaw) : null;
  const base = editingCar || { id: C.newId(), created: Date.now() };
  const odoChanged = !editingCar || odo !== C.latestOdo(state, editingCar.id);
  const r = C.normalizeCar({ ...base, name, plate: $('#car-plate').value, fuel: $('#car-fuel').value, regDate: reg, odometer: odo,
    odoDate: odoChanged ? today : base.odoDate, insurance: $('#car-ins').value, insurer: $('#car-insurer').value, lastIPO: $('#car-ipo').value,
    iucAmount: iuc, iucExempt: $('#car-iuc-exempt').checked, example: undefined });
  if (!r.item) return;
  if (editingCar) {
    state.cars = state.cars.map(x => (x.id === r.item.id ? r.item : x));
    toast('Car saved.');
  } else {
    state.cars.push(r.item);
    state.maint.push(...C.defaultMaintFor(r.item.id, r.item.fuel));
    state.settings.activeCarId = r.item.id;
    toast('Car added.');
    if (tab === 'settings' && state.cars.length === 1) tab = 'home';
  }
  save(); $('#car-dlg').close(); renderAll();
}
async function deleteCar() {
  const c = editingCar; if (!c) return;
  const n = state.fills.filter(f => f.carId === c.id).length + state.costs.filter(x => x.carId === c.id).length;
  const ok = await confirmDlg({ title: `Delete ${c.name}?`, text: n ? `This also deletes its ${plural(n, 'entry', 'entries')} and its service schedule. You can undo it right after.` : 'Its service schedule goes too. You can undo it right after.', ok: 'Delete', danger: true });
  if (!ok) return;
  const snap = snapshot();
  state.cars = state.cars.filter(x => x.id !== c.id);
  state.fills = state.fills.filter(x => x.carId !== c.id);
  state.costs = state.costs.filter(x => x.carId !== c.id);
  state.maint = state.maint.filter(x => x.carId !== c.id);
  if (state.settings.activeCarId === c.id) state.settings.activeCarId = state.cars[0]?.id || '';
  save(); $('#car-dlg').close(); renderAll();
  toast(`${c.name} deleted.`, () => restore(snap));
}

/* ---------- Fill-up dialog ---------- */
let editingFill = null, fillUnit = 'L', priceSrc = 'ppu', autoField = null;
function lastFill(carId, unit) { return C.sortedFills(state.fills, carId, unit).filter(f => !editingFill || f.id !== editingFill.id).pop(); }
function setFillUnit(u) {
  fillUnit = u;
  const name = u === 'kWh' ? 'kWh' : 'Litres';
  $('#fill-qty-label').textContent = u === 'kWh' ? 'Energy charged' : name;
  $('#fill-qty-u').textContent = u;
  $('#fill-ppu-label').textContent = u === 'kWh' ? 'Price per kWh' : 'Price per litre';
  $('#fill-ppu-u').textContent = `€/${u}`;
  $('#fill-full-label').textContent = u === 'kWh' ? 'Charged to full' : 'Full tank';
  $('#fill-title').textContent = `${editingFill ? 'Edit' : 'Log a'} ${u === 'kWh' ? 'charge' : 'fill-up'}`;
  $$('#fill-unit button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.unit === u)));
  const lf = lastFill(car().id, u);
  $('#fill-ppu').placeholder = lf ? C.inputNum(lf.ppu, 3) : '0,000';
}
function openFill(f) {
  const c = car(); if (!c) return;
  editingFill = f || null;
  $('#fill-unit-wrap').hidden = c.fuel !== 'phev';
  setFillUnit(f?.unit || C.unitFor(c.fuel));
  $('#fill-date').value = f?.date || today;
  $('#fill-date').max = C.addDays(today, 1);
  $('#fill-odo').value = f ? String(f.odo) : '';
  $('#fill-qty').value = f ? C.inputNum(f.qty, 3) : '';
  $('#fill-ppu').value = f ? C.inputNum(f.ppu, 3) : '';
  $('#fill-total').value = f ? C.inputNum(f.total, 2) : '';
  priceSrc = f ? 'total' : 'ppu'; // the amount paid is what was stored; don't re-round it
  $('#fill-full').checked = f ? f.full : true;
  $('#fill-missed').checked = f ? f.missed : false;
  $('#fill-station').value = f?.station || '';
  $('#fill-delete').hidden = !f;
  $('#fill-ppu-hint').textContent = ''; $('#fill-total-hint').textContent = '';
  autoField = null;
  setErr('#fill-date-err', '', $('#fill-date')); setErr('#fill-qty-err', '', $('#fill-qty')); setErr('#fill-price-err', '', [$('#fill-ppu'), $('#fill-total')]);
  $('#fill-odo').removeAttribute('aria-invalid');
  const odo = C.latestOdo(state, c.id);
  const lf = C.readings(state, c.id).filter(r => r.id !== f?.id).pop();
  $('#fill-odo').placeholder = odo ? String(odo) : '';
  $('#fill-odo-hint').textContent = lf ? `Last reading: ${C.km(lf.odo)} on ${C.fmtDate(lf.date)}` : (odo ? `Car odometer: ${C.km(odo)}` : '');
  checkFillOdo();
  openDlg($('#fill-dlg'), $('#fill-odo'));
}
function recalcPrice(changed) {
  if (changed === 'ppu' || changed === 'total') { priceSrc = changed; if (autoField === changed) autoField = null; }
  const qty = C.parseNum($('#fill-qty').value);
  const ppu = C.parseNum($('#fill-ppu').value), total = C.parseNum($('#fill-total').value);
  $('#fill-ppu-hint').textContent = ''; $('#fill-total-hint').textContent = '';
  $('#fill-ppu-hint').className = 'fhint'; $('#fill-total-hint').className = 'fhint';
  if (!(qty > 0)) { // don't leave a calculated figure behind once the quantity it came from is gone
    if (autoField) { $('#fill-' + autoField).value = ''; autoField = null; }
    return;
  }
  if (priceSrc === 'ppu' && ppu > 0) { $('#fill-total').value = C.inputNum(C.round(qty * ppu, 2), 2); autoField = 'total'; $('#fill-total-hint').textContent = 'Calculated'; $('#fill-total-hint').className = 'fhint auto'; }
  else if (priceSrc === 'total' && total > 0) { $('#fill-ppu').value = C.inputNum(C.round(total / qty, 3), 3); autoField = 'ppu'; $('#fill-ppu-hint').textContent = 'Calculated'; $('#fill-ppu-hint').className = 'fhint auto'; }
}
function odoMsg(target, res) {
  const el = $(target);
  if (!res) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="${res.level === 'error' ? 'ferr' : 'fwarn'}">${esc(res.msg)}</div>`;
}
/* Shared by the fill-up and cost dialogs. `required`: an empty field is an error (fill-ups); optional on costs. */
function checkOdoField(field, msgSel, date, ignoreId, required) {
  const raw = field.value.trim();
  let res = null;
  if (!raw) res = required ? { level: 'error', msg: 'Enter the odometer reading.' } : null;
  else {
    const odo = C.parseKm(raw);
    if (!Number.isFinite(odo) || odo < 0) res = { level: 'error', msg: 'Enter the odometer in km, e.g. 45 300.' };
    else if (odo > MAX_KM) res = { level: 'error', msg: `That is more than ${C.km(MAX_KM)}. Check the reading.` };
    else if (C.isValidISO(date)) res = C.checkOdometer(state, car().id, date, odo, ignoreId);
  }
  odoMsg(msgSel, res);
  if (res?.level === 'error') field.setAttribute('aria-invalid', 'true'); else field.removeAttribute('aria-invalid');
  return res;
}
function checkFillOdo(required = false) { return checkOdoField($('#fill-odo'), '#fill-odo-msg', $('#fill-date').value, editingFill?.id, required === true); }
function vFillDate() {
  const v = $('#fill-date').value;
  const msg = !C.isValidISO(v) ? 'Pick a date.' : C.cmpDate(v, C.addDays(today, 1)) > 0 ? 'Not in the future.' : '';
  setErr('#fill-date-err', msg, $('#fill-date')); return !msg;
}
function vFillQty() {
  const raw = $('#fill-qty').value.trim(), q = C.parseNum(raw);
  const word = fillUnit === 'kWh' ? 'kWh' : 'litres';
  const msg = !(q > 0) ? `Enter how many ${word}, more than 0.` : q > 1000 ? `That is a lot of ${word}. Check the amount.` : '';
  setErr('#fill-qty-err', msg, $('#fill-qty')); return !msg;
}
function vFillPrice() {
  const pr = $('#fill-ppu').value.trim(), tr = $('#fill-total').value.trim();
  const ppu = C.parseNum(pr), total = C.parseNum(tr);
  let msg = '';
  if (pr && !(ppu > 0)) msg = 'The price per unit must be more than 0.';
  else if (tr && !(total > 0)) msg = 'The total paid must be more than 0.';
  else if (!(ppu > 0) && !(total > 0)) msg = 'Enter the price per unit or the total paid.';
  else if (ppu > 20) msg = 'That price per unit looks too high. Check it.';
  else if (total > 10000) msg = 'That total looks too high. Check it.';
  setErr('#fill-price-err', msg, [$('#fill-ppu'), $('#fill-total')]); return !msg;
}
async function saveFill(e) {
  e.preventDefault();
  const c = car();
  recalcPrice();
  const checks = [vFillDate(), checkFillOdo(true)?.level !== 'error', vFillQty(), vFillPrice()];
  if (checks.includes(false)) { $('#fill-form [aria-invalid="true"]')?.focus(); return; }
  const date = $('#fill-date').value;
  const odo = C.parseKm($('#fill-odo').value);
  const qty = C.parseNum($('#fill-qty').value);
  const ppu = C.parseNum($('#fill-ppu').value), total = C.parseNum($('#fill-total').value);
  const chk = checkFillOdo();
  if (chk?.level === 'warn' && !(await confirmDlg({ title: 'Check the odometer', text: chk.msg, ok: 'Save anyway' }))) return;
  const r = C.normalizeFill({ id: editingFill?.id, created: editingFill?.created, carId: c.id, date, odo, qty, unit: fillUnit,
    ppu: priceSrc === 'ppu' ? ppu : null, total: priceSrc === 'total' ? total : (ppu > 0 ? null : total),
    full: $('#fill-full').checked, missed: $('#fill-missed').checked, station: $('#fill-station').value }, [c.id]);
  if (!r.item) return toast(r.error);
  if (editingFill) state.fills = state.fills.map(x => (x.id === r.item.id ? r.item : x)); else state.fills.push(r.item);
  save(); $('#fill-dlg').close(); renderAll();
  const p = C.consumption(state.fills, c.id, r.item.unit).per.get(r.item.id);
  toast(p?.state === 'ok' ? `Saved: ${per100(p.value, r.item.unit)} on this tank.` : r.item.full ? 'Saved.' : 'Saved. Counts towards the next full tank.');
}
function deleteFill() {
  const f = editingFill; if (!f) return;
  const snap = snapshot();
  state.fills = state.fills.filter(x => x.id !== f.id);
  save(); $('#fill-dlg').close(); renderAll();
  toast('Fill-up deleted.', () => restore(snap));
}

/* ---------- Cost dialog ---------- */
let editingCost = null;
function renderDoneList() {
  const cat = $('#cost-cat').value;
  const c = car();
  const items = state.maint.filter(m => m.carId === c.id);
  $('#cost-done-wrap').hidden = !C.SERVICE_CATS.includes(cat) || !items.length;
  const pre = new Set(editingCost?.done || []);
  const kept = new Set($$('#cost-done input:checked').map(i => i.value));
  $('#cost-done').innerHTML = items.map(m => `<label class="check"><input type="checkbox" value="${esc(m.id)}" ${pre.has(m.id) || kept.has(m.id) ? 'checked' : ''}><span>${esc(m.name)}</span></label>`).join('');
  $('#cost-ipo-wrap').hidden = cat !== 'inspection';
}
function openCost(x, preset = {}) {
  const c = car(); if (!c) return;
  editingCost = x || null;
  $('#cost-title').textContent = x ? 'Edit cost' : 'Log a cost';
  $('#cost-cat').innerHTML = Object.entries(C.COST_CATS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  $('#cost-cat').value = x?.category || preset.category || 'maintenance';
  $('#cost-amount').value = x ? C.inputNum(x.amount, 2) : '';
  $('#cost-date').value = x?.date || today;
  $('#cost-date').max = C.addDays(today, 1);
  $('#cost-odo').value = x?.odo != null ? String(x.odo) : '';
  $('#cost-odo').placeholder = String(C.latestOdo(state, c.id) || '');
  $('#cost-note').value = x?.note || '';
  $('#cost-delete').hidden = !x;
  $('#cost-ipo').checked = !x;
  $('#cost-done').innerHTML = '';
  setErr('#cost-amount-err', '', $('#cost-amount')); setErr('#cost-date-err', '', $('#cost-date'));
  odoMsg('#cost-odo-msg', null); $('#cost-odo').removeAttribute('aria-invalid');
  renderDoneList();
  if (preset.done) $$('#cost-done input').forEach(i => { if (i.value === preset.done) i.checked = true; });
  openDlg($('#cost-dlg'), $('#cost-amount'));
}
function checkCostOdo() { return checkOdoField($('#cost-odo'), '#cost-odo-msg', $('#cost-date').value, editingCost?.id, false); }
function vCostAmount() {
  const a = C.parseNum($('#cost-amount').value);
  const msg = !(a > 0) ? 'Enter the amount, more than 0, e.g. 45,90.' : a > 1000000 ? 'That amount looks too high. Check it.' : '';
  setErr('#cost-amount-err', msg, $('#cost-amount')); return !msg;
}
function vCostDate() {
  const v = $('#cost-date').value;
  const msg = !C.isValidISO(v) ? 'Pick a date.' : C.cmpDate(v, C.addDays(today, 1)) > 0 ? 'Not in the future.' : '';
  setErr('#cost-date-err', msg, $('#cost-date')); return !msg;
}
async function saveCost(e) {
  e.preventDefault();
  const c = car();
  const checks = [vCostAmount(), vCostDate(), checkCostOdo()?.level !== 'error'];
  if (checks.includes(false)) { $('#cost-form [aria-invalid="true"]')?.focus(); return; }
  const amount = C.parseNum($('#cost-amount').value);
  const date = $('#cost-date').value;
  const chk = checkCostOdo();
  if (chk?.level === 'warn' && !(await confirmDlg({ title: 'Check the odometer', text: chk.msg, ok: 'Save anyway' }))) return;
  const cat = $('#cost-cat').value;
  const done = C.SERVICE_CATS.includes(cat) ? $$('#cost-done input:checked').map(i => i.value) : [];
  const r = C.normalizeCost({ id: editingCost?.id, created: editingCost?.created, carId: c.id, date, category: cat, amount, odo: $('#cost-odo').value.trim() || null, note: $('#cost-note').value, done }, [c.id]);
  if (!r.item) return toast(r.error);
  const snap = snapshot();
  if (editingCost) state.costs = state.costs.map(x => (x.id === r.item.id ? r.item : x)); else state.costs.push(r.item);
  // Logging service work restarts the ticked items' intervals (never moves them backwards).
  const odoAt = r.item.odo ?? C.latestOdo(state, c.id);
  let marked = 0;
  state.maint = state.maint.map(m => {
    if (!done.includes(m.id) || (m.lastDate && C.cmpDate(m.lastDate, date) > 0)) return m;
    marked++;
    return { ...m, lastDate: date, lastKm: odoAt || m.lastKm };
  });
  let ipoMoved = false;
  if (cat === 'inspection' && $('#cost-ipo').checked && (!c.lastIPO || C.cmpDate(c.lastIPO, date) < 0)) {
    state.cars = state.cars.map(x => (x.id === c.id ? { ...x, lastIPO: date } : x)); ipoMoved = true;
  }
  save(); $('#cost-dlg').close(); renderAll();
  const extra = [marked && `${plural(marked, 'service item')} marked done`, ipoMoved && 'next IPO updated'].filter(Boolean).join(', ');
  toast(`Cost saved${extra ? `: ${extra}` : ''}.`, marked || ipoMoved ? () => restore(snap) : null);
}
function deleteCost() {
  const x = editingCost; if (!x) return;
  const snap = snapshot();
  state.costs = state.costs.filter(y => y.id !== x.id);
  save(); $('#cost-dlg').close(); renderAll();
  toast('Cost deleted.', () => restore(snap));
}

/* ---------- Service item dialog ---------- */
let editingMaint = null;
function openMaint(m) {
  const c = car(); if (!c) return;
  editingMaint = m || null;
  $('#maint-title').textContent = m ? m.name : 'Add a service item';
  $('#maint-name').value = m?.name || '';
  $('#maint-km').value = m?.km ? String(m.km) : '';
  $('#maint-months').value = m?.months ? String(m.months) : '';
  $('#maint-last-date').value = m?.lastDate || '';
  $('#maint-last-date').max = today;
  $('#maint-last-km').value = m?.lastKm != null ? String(m.lastKm) : '';
  $('#maint-last-km').placeholder = String(C.latestOdo(state, c.id) || '');
  $('#maint-delete').hidden = !m;
  setErr('#maint-name-err', '', $('#maint-name')); setErr('#maint-int-err', '', [$('#maint-km'), $('#maint-months')]); setErr('#maint-last-err', '', [$('#maint-last-date'), $('#maint-last-km')]);
  maintPreview();
  openDlg($('#maint-dlg'), $('#maint-name'));
}
/* Reads the interval and last-done fields. Anything typed that isn't usable is reported in `errs`, never quietly dropped. */
function maintFromForm() {
  const kmRaw = $('#maint-km').value.trim(), moRaw = $('#maint-months').value.trim();
  const lkRaw = $('#maint-last-km').value.trim(), ld = $('#maint-last-date').value;
  const errs = {};
  const km = kmRaw ? C.parseKm(kmRaw) : 0, mo = moRaw ? C.parseNum(moRaw) : 0;
  errs.int = [
    kmRaw && !(km > 0 && km <= 1000000) && 'Enter the km interval as a number up to 1 000 000, e.g. 15 000.',
    moRaw && !(Number.isInteger(mo) && mo >= 1 && mo <= 240) && 'Enter the months as a whole number from 1 to 240.',
    !kmRaw && !moRaw && 'Set an interval in km, months or both.',
  ].filter(Boolean).join(' ');
  if (!errs.int) delete errs.int;
  const lk = lkRaw ? C.parseKm(lkRaw) : null;
  if (lkRaw && !(lk >= 0 && lk <= MAX_KM)) errs.last = 'Enter the km at which it was last done, e.g. 45 300.';
  else if (ld && (!C.isValidISO(ld) || C.cmpDate(ld, today) > 0)) errs.last = 'The last-done date can’t be in the future.';
  return { km: km || 0, months: mo || 0, lastDate: C.isValidISO(ld) ? ld : '', lastKm: lk, errs };
}
function maintPreview() {
  const c = car(); const { errs, ...f } = maintFromForm();
  const el = $('#maint-status');
  if (errs.int && ($('#maint-km').value.trim() || $('#maint-months').value.trim()) || errs.last) { el.textContent = 'Fix the highlighted fields to see when it is next due.'; el.classList.add('dim'); return; }
  el.classList.remove('dim');
  const s = C.maintStatus(f, C.latestOdo(state, c.id), today, C.kmPerDay(state, c.id));
  if (s.status === 'unknown') { el.textContent = 'Set when it was last done (date and/or km) to see when it is next due.'; return; }
  const bits = [];
  if (s.dueKm != null) bits.push(`at ${C.km(s.dueKm)}`);
  if (s.dueDate) bits.push(`by ${C.fmtDate(s.dueDate)}`);
  el.textContent = `Next due ${bits.join(' or ')}${s.when ? ` (${C.relDays(s.when, today)})` : ''}.`;
}
function vMaintName() { const ok = !!$('#maint-name').value.trim(); setErr('#maint-name-err', ok ? '' : 'Give it a name.', $('#maint-name')); return ok; }
function vMaintInt() { const { errs } = maintFromForm(); setErr('#maint-int-err', errs.int || '', [$('#maint-km'), $('#maint-months')]); return !errs.int; }
function vMaintLast() { const { errs } = maintFromForm(); setErr('#maint-last-err', errs.last || '', [$('#maint-last-date'), $('#maint-last-km')]); return !errs.last; }
function saveMaint(e) {
  e.preventDefault();
  const c = car();
  const checks = [vMaintName(), vMaintInt(), vMaintLast()];
  if (checks.includes(false)) { $('#maint-form [aria-invalid="true"]')?.focus(); return; }
  const { errs, ...f } = maintFromForm();
  const name = $('#maint-name').value.trim();
  const r = C.normalizeMaint({ ...(editingMaint || {}), carId: c.id, name, ...f }, [c.id]);
  if (!r.item) return toast(r.error);
  if (editingMaint) state.maint = state.maint.map(x => (x.id === r.item.id ? r.item : x)); else state.maint.push(r.item);
  save(); $('#maint-dlg').close(); renderAll(); toast('Service item saved.');
}
function deleteMaint() {
  const m = editingMaint; if (!m) return;
  const snap = snapshot();
  state.maint = state.maint.filter(x => x.id !== m.id);
  save(); $('#maint-dlg').close(); renderAll();
  toast(`${m.name} removed.`, () => restore(snap));
}
function addMissingDefaults() {
  const c = car(); if (!c) return;
  const have = new Set(state.maint.filter(m => m.carId === c.id).map(m => m.key || m.name.toLowerCase()));
  const add = C.defaultMaintFor(c.id, c.fuel).filter(m => !have.has(m.key) && !have.has(m.name.toLowerCase()));
  if (!add.length) return toast('All the default items are already there.');
  state.maint.push(...add); save(); renderAll();
  toast(`Added ${plural(add.length, 'item')}.`);
}

/* ---------- Files ---------- */
function download(name, type, text) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function canShareFiles() {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.ics', { type: 'text/calendar' })] })); } catch (e) { return false; }
}
async function shareFile(name, type, text) {
  try { await navigator.share({ files: [new File([text], name, { type })], title: name }); }
  catch (e) { if (e?.name !== 'AbortError') download(name, type, text); }
}
function exportICS(share = false) {
  if (!state.cars.length) return toast('Add a car first.');
  const n = C.comingUp(state, today, { horizonDays: 365 * 5 }).filter(i => i.date).length;
  if (!n) return toast('No dates to add yet.');
  const text = C.toICS(state, today);
  if (share) shareFile('garage-reminders.ics', 'text/calendar', text); else download('garage-reminders.ics', 'text/calendar;charset=utf-8', text);
  if (!share) toast(`Calendar file with ${plural(n, 'date')} downloaded.`);
}
function exportBackup() {
  state.settings.lastBackup = today; save();
  download(`garage-backup-${today}.json`, 'application/json', C.makeBackup(state));
  renderSettings();
  toast('Backup exported.');
}
function exportCSV() {
  if (!state.fills.length && !state.costs.length) return toast('Nothing to export yet.');
  download(`garage-${today}.csv`, 'text/csv;charset=utf-8', C.toCSV(state));
}

/* ---------- Import ---------- */
let pendingImport = null;
async function startImport(file) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) return confirmDlg({ title: 'Can’t import', text: 'That file is too large to be a Garage backup.', cancel: null });
  const res = C.readBackup(await file.text());
  if (!res.ok) return confirmDlg({ title: 'Can’t import', text: res.error, cancel: null });
  pendingImport = res;
  const d = C.diffCounts(state, res.state);
  const has = state.cars.length > 0;
  const rows = [['Cars', 'cars'], ['Fill-ups', 'fills'], ['Costs', 'costs'], ['Service items', 'maint']]
    .map(([l, k]) => `<tr><td>${l}</td><td>${res.counts[k]}</td>${has ? `<td>${d[k].add}</td><td>${d[k].upd}</td><td>${state[k].length}</td>` : ''}</tr>`).join('');
  $('#im-body').innerHTML = `
    <p style="margin:0 0 4px"><strong>${esc(file.name)}</strong>${res.exported ? ` <span class="hint">· exported ${esc(C.fmtDate(res.exported))}</span>` : ''}</p>
    <p class="hint" style="margin:0">${esc(res.state.cars.map(c => c.name + (c.plate ? ` (${c.plate})` : '')).join(', '))}</p>
    <table class="preview-tbl"><thead><tr><th></th><th>In file</th>${has ? '<th>New</th><th>Updated</th><th>On device</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>
    ${res.errors.length ? `<p class="hint" style="margin:10px 0 0">${plural(res.errors.length, 'record')} couldn't be read and will be skipped:</p><ul class="errs">${res.errors.slice(0, 20).map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
    ${has ? `<hr class="divider">
    <label class="radio"><input type="radio" name="im-mode" value="merge" checked><span><strong>Merge</strong><small>Add what's new; entries that exist on both are replaced by the file's version. Nothing else is removed.</small></span></label>
    <label class="radio"><input type="radio" name="im-mode" value="replace"><span><strong>Replace everything</strong><small>Delete what's on this device and use only the backup.</small></span></label>` : ''}`;
  $('#import-dlg').showModal();
}
function doImport() {
  if (!pendingImport) return;
  const mode = $('input[name="im-mode"]:checked')?.value || 'replace';
  const snap = snapshot();
  state = mode === 'merge' ? C.mergeStates(state, pendingImport.state) : pendingImport.state;
  if (!carById(state.settings.activeCarId)) state.settings.activeCarId = state.cars[0]?.id || '';
  pendingImport = null;
  save(); $('#import-dlg').close();
  if (tab === 'settings' && !snap.cars.length) tab = 'home';
  renderAll();
  toast(mode === 'merge' ? 'Backup merged.' : 'Backup restored.', () => restore(snap));
}

/* ---------- Events ---------- */
function action(name, el) {
  switch (name) {
    case 'add-car': return openCar(null);
    case 'edit-car': return openCar(car(), el?.dataset.focus || null);
    case 'add-fill': return openFill(null);
    case 'add-cost': return openCost(null);
    case 'add-maint': return openMaint(null);
    case 'ics': return exportICS(false);
  }
}
document.addEventListener('click', e => {
  const t = e.target.closest('button, a');
  if (!t) return;
  if (t.dataset.tab) return setTab(t.dataset.tab);
  if (t.dataset.action) return action(t.dataset.action, t);
  if (t.dataset.car) return setActiveCar(t.dataset.car);
  if (t.dataset.editCar) return openCar(carById(t.dataset.editCar));
  if (t.dataset.fill) return openFill(state.fills.find(f => f.id === t.dataset.fill));
  if (t.dataset.cost) return openCost(state.costs.find(x => x.id === t.dataset.cost));
  if (t.dataset.maint) return openMaint(state.maint.find(m => m.id === t.dataset.maint));
  if (t.dataset.up) return openUpcoming(t.dataset.up);
  if (t.dataset.year) { ui.year = Number(t.dataset.year); saveUI(); return renderCosts(); }
  if (t.dataset.themeChoice) return setTheme(t.dataset.themeChoice);
  if (t.dataset.unit) { setFillUnit(t.dataset.unit); return; }
  if (t.classList.contains('bar')) return onBar(t);
  if (t.hasAttribute('data-close')) return t.closest('dialog')?.close();
  if (t.id === 'up-more') { ui.showAllUp = !ui.showAllUp; return renderUpcoming(); }
});
$('#theme-btn').addEventListener('click', () => {
  const eff = document.documentElement.dataset.theme || (darkMQ.matches ? 'dark' : 'light');
  const next = eff === 'dark' ? 'light' : 'dark';
  setTheme(next === (darkMQ.matches ? 'dark' : 'light') ? 'system' : next);
});
$('#car-form').addEventListener('submit', saveCar);
$('#car-delete').addEventListener('click', deleteCar);
$('#car-fuel').addEventListener('change', () => { if (!editingCar) $('#car-iuc-exempt').checked = $('#car-fuel').value === 'electric'; });
$('#fill-form').addEventListener('submit', saveFill);
$('#fill-delete').addEventListener('click', deleteFill);
$('#fill-qty').addEventListener('input', () => recalcPrice());
$('#fill-ppu').addEventListener('input', () => recalcPrice('ppu'));
$('#fill-total').addEventListener('input', () => recalcPrice('total'));
$('#fill-odo').addEventListener('input', () => checkFillOdo());
$('#fill-date').addEventListener('change', () => { checkFillOdo(); if ($('#fill-date').getAttribute('aria-invalid') === 'true') vFillDate(); });
live('#fill-qty', vFillQty); live('#fill-ppu', vFillPrice); live('#fill-total', vFillPrice);
live('#car-name', vCarName); live('#car-reg', vCarReg); live('#car-odo', vCarOdo); live('#car-ipo', vCarIpo); live('#car-iuc', vCarIuc);
live('#cost-amount', vCostAmount); live('#cost-date', vCostDate);
live('#maint-name', vMaintName); live('#maint-km', vMaintInt); live('#maint-months', vMaintInt);
live('#maint-last-date', vMaintLast); live('#maint-last-km', vMaintLast);
$('#cost-form').addEventListener('submit', saveCost);
$('#cost-delete').addEventListener('click', deleteCost);
$('#cost-cat').addEventListener('change', renderDoneList);
$('#cost-odo').addEventListener('input', () => checkCostOdo());
$('#cost-date').addEventListener('change', () => checkCostOdo());
$('#maint-form').addEventListener('submit', saveMaint);
$('#maint-delete').addEventListener('click', deleteMaint);
$('#maint-form').addEventListener('input', maintPreview);
$('#maint-now').addEventListener('click', () => { $('#maint-last-date').value = today; $('#maint-last-km').value = String(C.latestOdo(state, car().id) || ''); setErr('#maint-last-err', '', [$('#maint-last-date'), $('#maint-last-km')]); maintPreview(); });
$('#maint-defaults').addEventListener('click', addMissingDefaults);
$('#remind-days').addEventListener('change', e => { state.settings.remindDays = Number(e.target.value); save(); });
$('#share-ics').addEventListener('click', () => exportICS(true));
$('#export-json').addEventListener('click', exportBackup);
$('#export-csv').addEventListener('click', exportCSV);
$('#import-json').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', e => { startImport(e.target.files[0]); e.target.value = ''; });
$('#im-go').addEventListener('click', doImport);
async function loadExamples() {
  if (state.cars.length && !(await confirmDlg({ title: 'Load example data?', text: 'This replaces what is on this device. You can undo it right after.', ok: 'Load examples', danger: true }))) return;
  const snap = snapshot();
  state = C.exampleState(today); save();
  tab = 'home'; renderAll();
  toast('Example data loaded.', () => restore(snap));
}
$('#try-examples').addEventListener('click', loadExamples);
$('#load-examples').addEventListener('click', loadExamples);
$('#wipe').addEventListener('click', async () => {
  if (!state.cars.length) return toast('There is nothing to delete.');
  const ok = await confirmDlg({ title: 'Delete everything?', text: 'Every car, fill-up, cost and service item on this device will be removed. Export a backup first if you might want it back.', ok: 'Delete everything', danger: true });
  if (!ok) return;
  const snap = snapshot();
  state = C.emptyState(); save(); renderAll();
  toast('Everything deleted.', () => restore(snap));
});
// Refresh "today" when the app comes back to the foreground on another day.
document.addEventListener('visibilitychange', () => { if (!document.hidden && C.todayISO() !== today) { today = C.todayISO(); renderAll(); } });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (TABS.includes(h) && h !== tab) setTab(h); });
window.addEventListener('storage', e => { if (e.key === KEY) { load(); renderAll(); } });

/* ---------- Drive sync (Tuna Sync) ---------- */
function registerSync() {
  const ts = window.TunaSync;
  if (!ts || !ts.register) return; // the shared script is missing (offline first visit, blocked): the app works as before
  const replaceState = (next) => {
    state = next;
    persist();
    // The data under the screen was replaced: drop the old undo and any dialog that was editing the old copy.
    hideToast();
    for (const id of ['car-dlg', 'fill-dlg', 'cost-dlg', 'maint-dlg', 'import-dlg', 'confirm-dlg']) { const d = $('#' + id); if (d.open) d.close(); }
    pendingImport = null;
    renderAll();
  };
  ts.register({
    app: 'garage', title: 'Garage', schemaVersion: C.DATA_VERSION,
    // Same shape as the manual backup file (minus its export date), and the same normalizer on the way back.
    exportData: () => JSON.parse(JSON.stringify(C.backupObject(state))),
    importData: (d) => replaceState(d ? C.normalizeState(d).state : C.emptyState()),
    clearData: () => replaceState(C.emptyState()),
    isEmpty: (d) => !d || !Array.isArray(d.cars) || d.cars.length === 0,
    summarize: (d) => {
      const n = k => (Array.isArray(d[k]) ? d[k].length : 0);
      return `${plural(n('cars'), 'car')} · ${plural(n('fills'), 'fill-up')} · ${plural(n('costs'), 'cost')}`;
    },
  });
}

/* ---------- Start ---------- */
load();
const hash = location.hash.slice(1);
tab = TABS.includes(hash) ? hash : 'home';
renderAll();
if (hash === 'fill' && state.cars.length) openFill(null);
if (hash === 'cost' && state.cars.length) { setTab('costs'); openCost(null); }

registerSync();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
