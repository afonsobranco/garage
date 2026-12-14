/* Garage core: dates, number parsing and formatting, consumption, costs, maintenance,
   Portuguese deadlines (IPO, IUC, insurance), iCalendar, backup and CSV. No DOM. */

export const DATA_VERSION = 1;
export const APP_ID = 'garage';

/* ---------- Dates (ISO yyyy-mm-dd strings, calendar days, no time zones) ---------- */

export function pad(n) { return String(n).padStart(2, '0'); }
export function todayISO(now = new Date()) { return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; }
export function parseISO(s) { const [y, m, d] = String(s).split('-').map(Number); return { y, m, d }; }
export function toISO(y, m, d) { return `${y}-${pad(m)}-${pad(d)}`; }
export function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
export function isValidISO(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const { y, m, d } = parseISO(s);
  return y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}
export function dayNum(s) { const { y, m, d } = parseISO(s); return Math.round(Date.UTC(y, m - 1, d) / 86400000); }
export function fromDayNum(n) { const dt = new Date(n * 86400000); return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()); }
export function addDays(s, n) { return fromDayNum(dayNum(s) + n); }
export function daysBetween(a, b) { return dayNum(b) - dayNum(a); }
/* Add months, clamping to the month's last day (31 Jan + 1 month = 28/29 Feb; 29 Feb + 1 year = 28 Feb). */
export function addMonths(s, n) {
  const { y, m, d } = parseISO(s);
  const idx = y * 12 + (m - 1) + n;
  const ny = Math.floor(idx / 12), nm = (idx % 12 + 12) % 12 + 1;
  return toISO(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}
export function addYears(s, n) { return addMonths(s, 12 * n); }
export function endOfMonth(y, m) { return toISO(y, m, daysInMonth(y, m)); }
export function monthKey(s) { return String(s).slice(0, 7); }
export function cmpDate(a, b) { return dayNum(a) - dayNum(b); }
/* Whole years between two dates (age on `on`). */
export function yearsBetween(from, on) {
  const a = parseISO(from), b = parseISO(on);
  let y = b.y - a.y;
  if (b.m < a.m || (b.m === a.m && b.d < a.d)) y--;
  return y;
}

/* ---------- Numbers (pt-PT) ---------- */

/* Accepts "1 234,56", "1234.56", "1.234,56", "12,5", "0.89". Returns NaN when it isn't a number. */
export function parseNum(input) {
  if (typeof input === 'number') return Number.isFinite(input) ? input : NaN;
  let s = String(input ?? '').trim().replace(/[\s\u00a0\u202f€]/g, '').replace(/^\+/, '');
  if (!s) return NaN;
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    const dec = lastComma > lastDot ? ',' : '.';
    const thou = dec === ',' ? '.' : ',';
    s = s.split(thou).join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    if ((s.match(/,/g) || []).length > 1) s = s.split(',').join(''); else s = s.replace(',', '.');
  } else if ((s.match(/\./g) || []).length > 1) {
    s = s.split('.').join('');
  }
  if (!/^-?\d*\.?\d+$/.test(s) && !/^-?\d+\.?$/.test(s)) return NaN;
  return Number(s);
}
/* Odometer readings: whole kilometres; "45.300", "45 300" and "45300" all mean 45 300. */
export function parseKm(input) {
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input) : NaN;
  let s = String(input ?? '').trim().replace(/[\s\u00a0\u202f]/g, '').replace(/km$/i, '');
  if (!s) return NaN;
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  const n = parseNum(s);
  return Number.isFinite(n) ? Math.round(n) : NaN;
}

const nfCache = new Map();
function nf(opts) {
  const k = JSON.stringify(opts);
  if (!nfCache.has(k)) {
    let f;
    try { f = new Intl.NumberFormat('pt-PT', { useGrouping: 'always', ...opts }); new Intl.NumberFormat('pt-PT', { useGrouping: 'always' }).format(1); }
    catch (e) { f = new Intl.NumberFormat('pt-PT', opts); }
    nfCache.set(k, f);
  }
  return nfCache.get(k);
}
export function money(n, digits = 2) { return Number.isFinite(n) ? nf({ style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n) : '–'; }
export function num(n, max = 2, min = 0) { return Number.isFinite(n) ? nf({ minimumFractionDigits: min, maximumFractionDigits: max }).format(n) : '–'; }
export function km(n) { return Number.isFinite(n) ? `${num(Math.round(n), 0)} km` : '–'; }
/* Value for an input field: pt-PT decimals without grouping, e.g. 1,859 */
export function inputNum(n, max = 3) {
  if (!Number.isFinite(n)) return '';
  return new Intl.NumberFormat('pt-PT', { maximumFractionDigits: max, useGrouping: false }).format(n);
}
export function round(n, d = 2) { const f = 10 ** d; return Math.round((n + Number.EPSILON) * f) / f; }
export function fmtDate(iso) { if (!isValidISO(iso)) return '–'; const { y, m, d } = parseISO(iso); return `${pad(d)}/${pad(m)}/${y}`; }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function monthName(m, long = false) { return (long ? MONTHS_LONG : MONTHS)[m - 1]; }
export function fmtMonth(key, long = false) { const [y, m] = key.split('-').map(Number); return `${monthName(m, long)} ${y}`; }

/* "today", "tomorrow", "in 12 days", "3 days overdue", "in 5 months" */
export function relDays(iso, today) {
  const n = daysBetween(today, iso);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return '1 day overdue';
  if (n < 0) return `${-n} days overdue`;
  if (n < 100) return `in ${n} days`;
  const months = Math.round(n / 30.44);
  if (months < 24) return `in ${months} months`;
  return `in ${num(n / 365.25, 1)} years`;
}
export function plural(n, w, ws = w + 's') { return `${n} ${n === 1 ? w : ws}`; }

/* ---------- Model ---------- */

export const FUELS = {
  petrol: { label: 'Petrol', unit: 'L' },
  diesel: { label: 'Diesel', unit: 'L' },
  lpg: { label: 'LPG', unit: 'L' },
  electric: { label: 'Electric', unit: 'kWh' },
  phev: { label: 'Plug-in hybrid', unit: 'L' },
};
export const COST_CATS = {
  maintenance: { label: 'Maintenance', color: '#2563eb' },
  repairs: { label: 'Repairs', color: '#dc2626' },
  tyres: { label: 'Tyres', color: '#475569' },
  inspection: { label: 'Inspection (IPO)', color: '#0891b2' },
  tolls: { label: 'Tolls', color: '#d97706' },
  parking: { label: 'Parking', color: '#7c3aed' },
  insurance: { label: 'Insurance', color: '#059669' },
  tax: { label: 'Tax (IUC)', color: '#db2777' },
  washing: { label: 'Washing', color: '#0ea5e9' },
  other: { label: 'Other', color: '#78716c' },
};
export const FUEL_COLOR = '#1e40af';
/* Categories where logging a cost can mark maintenance items as done. */
export const SERVICE_CATS = ['maintenance', 'repairs', 'tyres'];

export const DEFAULT_MAINT = [
  { key: 'oil', name: 'Oil and filter', km: 15000, months: 12, ice: true },
  { key: 'air', name: 'Air filter', km: 30000, months: 24 },
  { key: 'tyres', name: 'Tyres', km: 40000, months: 60 },
  { key: 'brakes', name: 'Brakes (pads and fluid)', km: 30000, months: 24 },
  { key: 'belt', name: 'Timing belt', km: 120000, months: 72, ice: true },
  { key: 'ac', name: 'A/C service', km: 0, months: 24 },
  { key: 'wipers', name: 'Wipers', km: 0, months: 12 },
];

export function newId() {
  try { return crypto.randomUUID(); } catch (e) { return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); }
}
export function defaultMaintFor(carId, fuel) {
  return DEFAULT_MAINT.filter(d => !(d.ice && fuel === 'electric'))
    .map(d => ({ id: newId(), carId, key: d.key, name: d.name, km: d.km, months: d.months, lastKm: null, lastDate: '' }));
}
export function emptyState() { return { cars: [], fills: [], costs: [], maint: [], settings: defaultSettings() }; }
export function defaultSettings() { return { activeCarId: '', remindDays: 7, lastBackup: '' }; }
export function unitFor(fuel) { return (FUELS[fuel] || FUELS.petrol).unit; }

const str = (v, max) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim().slice(0, max);
const optNum = v => { if (v === '' || v == null) return null; const n = parseNum(v); return Number.isFinite(n) ? n : null; };
const optKm = v => { if (v === '' || v == null) return null; const n = parseKm(v); return Number.isFinite(n) && n >= 0 ? n : null; };
const optDate = v => (isValidISO(v) ? v : '');
const idOk = v => typeof v === 'string' && v.length > 0 && v.length <= 80;

/* Each normalizer returns { item } or { error }. */
export function normalizeCar(c) {
  if (!c || typeof c !== 'object') return { error: 'not an object' };
  const name = str(c.name, 60);
  if (!name) return { error: 'car without a name' };
  const fuel = FUELS[c.fuel] ? c.fuel : 'petrol';
  const odometer = optKm(c.odometer);
  return { item: {
    id: idOk(c.id) ? c.id : newId(), name, plate: str(c.plate, 16).toUpperCase(), fuel,
    regDate: optDate(c.regDate), odometer: odometer ?? 0, odoDate: optDate(c.odoDate),
    insurance: optDate(c.insurance), insurer: str(c.insurer, 80), lastIPO: optDate(c.lastIPO),
    iucAmount: (x => (x != null && x >= 0 ? round(x, 2) : null))(optNum(c.iucAmount)),
    iucExempt: c.iucExempt === true, created: Number.isFinite(c.created) ? c.created : Date.now(), example: c.example === true || undefined,
  } };
}
export function normalizeFill(f, carIds) {
  if (!f || typeof f !== 'object') return { error: 'not an object' };
  if (!carIds.includes(f.carId)) return { error: 'fill-up for an unknown car' };
  if (!isValidISO(f.date)) return { error: 'fill-up without a valid date' };
  const odo = optKm(f.odo);
  if (odo == null) return { error: 'fill-up without an odometer reading' };
  const qty = optNum(f.qty);
  if (!(qty > 0)) return { error: 'fill-up without a quantity' };
  let ppu = optNum(f.ppu), total = optNum(f.total);
  if (!(total > 0) && ppu > 0) total = round(qty * ppu, 2);
  if (!(ppu > 0) && total > 0) ppu = round(total / qty, 3);
  if (!(total > 0)) return { error: 'fill-up without a price' };
  return { item: {
    id: idOk(f.id) ? f.id : newId(), carId: f.carId, date: f.date, odo, qty: round(qty, 3), unit: f.unit === 'kWh' ? 'kWh' : 'L',
    ppu: round(ppu, 3), total: round(total, 2), full: f.full !== false, missed: f.missed === true, station: str(f.station, 120),
    created: Number.isFinite(f.created) ? f.created : Date.now(),
  } };
}
export function normalizeCost(c, carIds) {
  if (!c || typeof c !== 'object') return { error: 'not an object' };
  if (!carIds.includes(c.carId)) return { error: 'cost for an unknown car' };
  if (!isValidISO(c.date)) return { error: 'cost without a valid date' };
  const amount = optNum(c.amount);
  if (!(amount >= 0)) return { error: 'cost without an amount' };
  return { item: {
    id: idOk(c.id) ? c.id : newId(), carId: c.carId, date: c.date, category: COST_CATS[c.category] ? c.category : 'other',
    amount: round(amount, 2), odo: optKm(c.odo), note: str(c.note, 200),
    done: Array.isArray(c.done) ? c.done.filter(idOk).slice(0, 30) : [], created: Number.isFinite(c.created) ? c.created : Date.now(),
  } };
}
export function normalizeMaint(m, carIds) {
  if (!m || typeof m !== 'object') return { error: 'not an object' };
  if (!carIds.includes(m.carId)) return { error: 'service item for an unknown car' };
  const name = str(m.name, 60);
  if (!name) return { error: 'service item without a name' };
  const kmI = optKm(m.km) || 0, months = Math.min(240, Math.max(0, Math.round(optNum(m.months) || 0)));
  if (!kmI && !months) return { error: 'service item without an interval' };
  return { item: { id: idOk(m.id) ? m.id : newId(), carId: m.carId, key: str(m.key, 20), name, km: kmI, months, lastKm: optKm(m.lastKm), lastDate: optDate(m.lastDate) } };
}
export function normalizeSettings(s) {
  const d = defaultSettings();
  if (!s || typeof s !== 'object') return d;
  const rd = Math.round(Number(s.remindDays));
  return { activeCarId: idOk(s.activeCarId) ? s.activeCarId : '', remindDays: [0, 1, 2, 3, 5, 7, 14].includes(rd) ? rd : d.remindDays, lastBackup: optDate(s.lastBackup) };
}
/* Normalize a whole state; returns { state, errors[] }. */
export function normalizeState(data) {
  const errors = [];
  const out = emptyState();
  if (!data || typeof data !== 'object') return { state: out, errors: ['not a Garage backup'] };
  const take = (arr, fn, into, label) => {
    if (arr != null && !Array.isArray(arr)) { errors.push(`${label} is not a list`); return; }
    (arr || []).forEach((x, i) => { const r = fn(x); if (r.item) into.push(r.item); else errors.push(`${label} ${i + 1}: ${r.error}`); });
  };
  take(data.cars, normalizeCar, out.cars, 'Car');
  const seen = new Set(); out.cars = out.cars.filter(c => !seen.has(c.id) && seen.add(c.id));
  const ids = out.cars.map(c => c.id);
  take(data.fills, x => normalizeFill(x, ids), out.fills, 'Fill-up');
  take(data.costs, x => normalizeCost(x, ids), out.costs, 'Cost');
  take(data.maint, x => normalizeMaint(x, ids), out.maint, 'Service item');
  out.settings = normalizeSettings(data.settings);
  if (!ids.includes(out.settings.activeCarId)) out.settings.activeCarId = ids[0] || '';
  return { state: out, errors };
}

/* ---------- Odometer ---------- */

/* All dated odometer readings for a car, sorted by date then km. */
export function readings(state, carId) {
  const r = [];
  for (const f of state.fills) if (f.carId === carId) r.push({ date: f.date, odo: f.odo, src: 'fill', id: f.id });
  for (const c of state.costs) if (c.carId === carId && c.odo != null) r.push({ date: c.date, odo: c.odo, src: 'cost', id: c.id });
  // The reading typed on the car itself counts only if it agrees with the log (history entered later can supersede it).
  const car = state.cars.find(c => c.id === carId);
  if (car && car.odometer > 0 && isValidISO(car.odoDate)
    && !r.some(x => (cmpDate(x.date, car.odoDate) <= 0 && x.odo > car.odometer) || (cmpDate(x.date, car.odoDate) > 0 && x.odo < car.odometer))) {
    r.push({ date: car.odoDate, odo: car.odometer, src: 'car' });
  }
  return r.sort((a, b) => cmpDate(a.date, b.date) || a.odo - b.odo);
}
export function latestOdo(state, carId) {
  const car = state.cars.find(c => c.id === carId);
  return Math.max(car ? car.odometer || 0 : 0, ...readings(state, carId).map(r => r.odo));
}
/* Checks a new reading against the car's other readings (fill-ups, costs and the reading typed on the car),
   ignoring the record being edited. Compares by date order, so correcting an earlier entry works.
   Returns null when fine, or { level: 'error' | 'warn', msg, other } naming the reading it clashes with. */
export function checkOdometer(state, carId, date, odo, ignoreId) {
  const rest = ignoreId ? { ...state, fills: state.fills.filter(f => f.id !== ignoreId), costs: state.costs.filter(c => c.id !== ignoreId) } : state;
  const rs = readings(rest, carId);
  let before = null, after = null;
  for (const r of rs) {
    if (cmpDate(r.date, date) <= 0) { if (!before || r.odo > before.odo) before = r; }
    else if (!after || r.odo < after.odo) after = r;
  }
  const where = r => (r.src === 'car' ? `entered on the car on ${fmtDate(r.date)}` : `logged on ${fmtDate(r.date)}`);
  if (before && odo < before.odo) return { level: 'error', msg: `Lower than the ${km(before.odo)} ${where(before)}. The odometer can't go backwards.`, other: before };
  if (after && odo > after.odo) return { level: 'error', msg: `Higher than the ${km(after.odo)} ${where(after)}, which is later. Check the date or the reading.`, other: after };
  if (before && odo - before.odo > 3000 && daysBetween(before.date, date) <= 7) return { level: 'warn', msg: `That's ${km(odo - before.odo)} in ${plural(Math.max(1, daysBetween(before.date, date)), 'day')}. Is the reading right?`, other: before };
  return null;
}
/* Average km per day from the first to the last reading (needs at least two weeks of data). */
export function kmPerDay(state, carId) {
  const rs = readings(state, carId);
  if (rs.length < 2) return null;
  const a = rs[0], b = rs[rs.length - 1];
  const days = daysBetween(a.date, b.date), dist = b.odo - a.odo;
  if (days < 14 || dist <= 0) return null;
  return dist / days;
}

/* ---------- Consumption (full tank to full tank) ---------- */

/* Fill-ups of one car and energy unit, oldest first. */
export function sortedFills(fills, carId, unit) {
  return fills.filter(f => f.carId === carId && (!unit || f.unit === unit)).sort((a, b) => a.odo - b.odo || cmpDate(a.date, b.date) || a.created - b.created);
}
/* Walks the fill-ups and returns segments between consecutive full fills, plus a per-fill result map.
   Partial fills add their quantity to the next full fill. A fill flagged "missed" (the one before it
   wasn't logged) breaks the chain: nothing is computed across the gap, and it restarts at that fill if full. */
export function consumption(fills, carId, unit) {
  const list = sortedFills(fills, carId, unit);
  const segments = [];
  const per = new Map(); // fill id -> { state: 'ok'|'first'|'partial'|'gap', value, dist }
  let anchor = null, qty = 0, cost = 0, partials = [];
  for (const f of list) {
    if (f.missed) {
      for (const p of partials) per.set(p.id, { state: 'gap' });
      partials = []; qty = 0; cost = 0;
      anchor = f.full ? f : null;
      per.set(f.id, { state: 'gap' });
      continue;
    }
    if (!anchor) {
      if (f.full) { anchor = f; per.set(f.id, { state: 'first' }); } else per.set(f.id, { state: 'gap' });
      continue;
    }
    qty += f.qty; cost += f.total;
    if (!f.full) { partials.push(f); per.set(f.id, { state: 'partial' }); continue; }
    const dist = f.odo - anchor.odo;
    if (dist > 0) {
      const seg = { from: anchor, to: f, dist, qty, cost, per100: qty / dist * 100, perKm: cost / dist, date: f.date, fills: [...partials.map(p => p.id), f.id] };
      segments.push(seg);
      per.set(f.id, { state: 'ok', value: seg.per100, dist, perKm: seg.perKm });
      for (const p of partials) per.set(p.id, { state: 'partial', closedBy: f.id });
    } else per.set(f.id, { state: 'gap' });
    anchor = f; qty = 0; cost = 0; partials = [];
  }
  return { segments, per };
}
/* Distance-weighted average over segments, optionally only those ending on/after `since`. */
export function avgConsumption(segments, since) {
  const s = since ? segments.filter(x => cmpDate(x.date, since) >= 0) : segments;
  const dist = s.reduce((a, x) => a + x.dist, 0), qty = s.reduce((a, x) => a + x.qty, 0), cost = s.reduce((a, x) => a + x.cost, 0);
  return dist > 0 ? { per100: qty / dist * 100, perKm: cost / dist, dist, count: s.length } : null;
}

/* ---------- Costs ---------- */

export function carEntries(state, carId) {
  const out = [];
  for (const f of state.fills) if (f.carId === carId) out.push({ date: f.date, amount: f.total, cat: 'fuel' });
  for (const c of state.costs) if (c.carId === carId) out.push({ date: c.date, amount: c.amount, cat: c.category });
  return out;
}
/* Totals per month: [{ key: 'yyyy-mm', fuel, other, total, byCat }] for the `n` months ending with today's month. */
export function monthlyTotals(state, carId, today, n = 12) {
  const { y, m } = parseISO(today);
  const keys = [];
  for (let i = n - 1; i >= 0; i--) { const idx = y * 12 + (m - 1) - i; keys.push(`${Math.floor(idx / 12)}-${pad(idx % 12 + 1)}`); }
  const map = new Map(keys.map(k => [k, { key: k, fuel: 0, other: 0, total: 0, byCat: {} }]));
  for (const e of carEntries(state, carId)) {
    const row = map.get(monthKey(e.date));
    if (!row) continue;
    if (e.cat === 'fuel') row.fuel += e.amount; else row.other += e.amount;
    row.total += e.amount;
    row.byCat[e.cat] = (row.byCat[e.cat] || 0) + e.amount;
  }
  return keys.map(k => map.get(k));
}
/* Totals per calendar year, newest first: [{ year, fuel, other, total, byCat }] */
export function yearlyTotals(state, carId) {
  const map = new Map();
  for (const e of carEntries(state, carId)) {
    const y = Number(e.date.slice(0, 4));
    if (!map.has(y)) map.set(y, { year: y, fuel: 0, other: 0, total: 0, byCat: {} });
    const row = map.get(y);
    if (e.cat === 'fuel') row.fuel += e.amount; else row.other += e.amount;
    row.total += e.amount;
    row.byCat[e.cat] = (row.byCat[e.cat] || 0) + e.amount;
  }
  return [...map.values()].sort((a, b) => b.year - a.year);
}
/* Overall €/km: everything spent divided by the distance covered by your records. */
export function costPerKm(state, carId) {
  const rs = readings(state, carId);
  const entries = carEntries(state, carId);
  const total = entries.reduce((a, e) => a + e.amount, 0);
  const fuel = entries.filter(e => e.cat === 'fuel').reduce((a, e) => a + e.amount, 0);
  if (rs.length < 2) return { total, fuel, dist: 0, perKm: null };
  const odos = rs.map(r => r.odo);
  const dist = Math.max(...odos) - Math.min(...odos);
  return { total, fuel, dist, perKm: dist > 0 ? total / dist : null };
}

/* ---------- Maintenance ---------- */

export const SOON_KM = 1000, SOON_DAYS = 30;
/* Status of a service item: { status: 'unknown'|'ok'|'soon'|'overdue', dueKm, dueDate, kmLeft, daysLeft, estDate, when } */
export function maintStatus(item, odo, today, kpd) {
  const hasKm = item.km > 0 && item.lastKm != null;
  const hasDate = item.months > 0 && isValidISO(item.lastDate);
  if (!hasKm && !hasDate) return { status: 'unknown' };
  const r = { status: 'ok' };
  if (hasKm) {
    r.dueKm = item.lastKm + item.km;
    r.kmLeft = r.dueKm - odo;
    if (kpd > 0) r.estDate = addDays(today, Math.max(0, Math.round(r.kmLeft / kpd)));
  }
  if (hasDate) { r.dueDate = addMonths(item.lastDate, item.months); r.daysLeft = daysBetween(today, r.dueDate); }
  // The date it's due: the calendar date or the estimate from km, whichever comes first.
  const cands = [r.dueDate, r.kmLeft != null && r.kmLeft <= 0 ? today : r.estDate].filter(Boolean);
  r.when = cands.length ? cands.sort(cmpDate)[0] : null;
  if ((r.kmLeft != null && r.kmLeft <= 0) || (r.daysLeft != null && r.daysLeft <= 0)) r.status = 'overdue';
  else if ((r.kmLeft != null && r.kmLeft <= SOON_KM) || (r.daysLeft != null && r.daysLeft <= SOON_DAYS) || (r.when && daysBetween(today, r.when) <= SOON_DAYS)) r.status = 'soon';
  return r;
}

/* ---------- IPO (inspeção periódica obrigatória), light passenger cars ----------
   First at 4 years after first registration, then every 2 years until 8 years, then every year.
   Due by the day and month of first registration; may be done in the 3 months before that date
   without changing the cycle. Source: gov.pt "Levar o carro à inspeção" (updated 19 Oct 2026). */
export function ipoAge(k) { return k < 3 ? 4 + 2 * k : 8 + (k - 2); } // 4, 6, 8, 9, 10, …
export function ipoDue(regDate, age) { return addYears(regDate, age); }
export function nextIPO(car, today) {
  if (!car || !isValidISO(car.regDate)) return null;
  for (let k = 0; k < 200; k++) {
    const age = ipoAge(k);
    const due = ipoDue(car.regDate, age);
    const windowStart = addMonths(due, -3);
    const covered = isValidISO(car.lastIPO) ? cmpDate(car.lastIPO, windowStart) >= 0 : cmpDate(due, today) < 0;
    if (!covered) return { due, windowStart, age, first: age === 4, overdue: cmpDate(due, today) < 0, windowOpen: cmpDate(today, windowStart) >= 0 };
  }
  return null;
}

/* ---------- IUC (imposto único de circulação) ----------
   Up to and including 2026: due by the end of the month of the registration anniversary (CIUC art. 17).
   From 2027 (Decreto-Lei 161/2026): one yearly liquidation per taxpayer, for all their vehicles.
   2027 (transition): October if the total is ≤ 500 €, otherwise July and October (or all in July).
   From 2028: April if ≤ 100 €; April and October if ≤ 500 €; April, July and October above that
   (or everything in April). The year a car is first registered, it's paid within 30 days of registration. */
export function iucDeadlines(cars, today, horizonMonths = 14) {
  const out = [];
  const end = addMonths(today, horizonMonths);
  const liable = cars.filter(c => !c.iucExempt && isValidISO(c.regDate));
  const { y: ty } = parseISO(today);
  for (let y = ty; y <= parseISO(end).y; y++) {
    if (y <= 2026) {
      for (const c of liable) {
        const { y: ry, m: rm } = parseISO(c.regDate);
        if (ry >= y) continue;
        const due = endOfMonth(y, rm);
        if (cmpDate(due, today) >= 0 && cmpDate(due, end) <= 0) out.push({ due, year: y, carIds: [c.id], amount: c.iucAmount, part: '', note: `Pay during ${monthName(rm, true)} (registration month)` });
      }
      continue;
    }
    const cs = liable.filter(c => parseISO(c.regDate).y < y);
    if (!cs.length) continue;
    const known = cs.filter(c => c.iucAmount != null);
    const total = known.reduce((a, c) => a + c.iucAmount, 0);
    const allKnown = known.length === cs.length;
    const ids = cs.map(c => c.id);
    let parts;
    if (y === 2027) {
      if (allKnown && total > 500) parts = [[7, 'Instalment 1 of 2', total / 2], [10, 'Instalment 2 of 2', total / 2]];
      else parts = [[10, '', allKnown ? total : null]];
    } else {
      if (allKnown && total > 500) parts = [[4, 'Instalment 1 of 3', total / 3], [7, 'Instalment 2 of 3', total / 3], [10, 'Instalment 3 of 3', total / 3]];
      else if (allKnown && total > 100) parts = [[4, 'Instalment 1 of 2', total / 2], [10, 'Instalment 2 of 2', total / 2]];
      else parts = [[4, '', allKnown ? total : null]];
    }
    const note = y === 2027
      ? (allKnown ? (total > 500 ? 'Transition year: July and October, or everything in July' : 'Transition year: one payment in October') : 'Transition year: October, or July and October if your total is over 500 €')
      : (allKnown ? (total > 500 ? 'Three instalments, or everything in April' : total > 100 ? 'Two instalments, or everything in April' : 'One payment in April') : 'April; split into instalments above 100 €');
    for (const [m, part, amount] of parts) {
      const due = endOfMonth(y, m);
      if (cmpDate(due, today) >= 0 && cmpDate(due, end) <= 0) out.push({ due, year: y, carIds: ids, amount: amount == null ? null : round(amount, 2), part, note, total: allKnown ? round(total, 2) : null });
    }
  }
  return out.sort((a, b) => cmpDate(a.due, b.due));
}

/* Next insurance renewal: the date entered, rolled forward a year at a time once it has passed. */
export function nextInsurance(car, today) {
  if (!car || !isValidISO(car.insurance)) return null;
  let d = car.insurance, i = 0;
  while (cmpDate(d, today) < 0 && i++ < 200) d = addYears(car.insurance, i);
  return d;
}

/* ---------- Coming up ---------- */

/* Everything with a date for the dashboard and the calendar, sorted, overdue first. */
export function comingUp(state, today, { horizonDays = 400 } = {}) {
  const items = [];
  const limit = addDays(today, horizonDays);
  for (const car of state.cars) {
    const ipo = nextIPO(car, today);
    if (ipo && cmpDate(ipo.due, limit) <= 0) {
      items.push({ uid: `${car.id}-ipo`, kind: 'ipo', carIds: [car.id], date: ipo.due, title: 'IPO inspection',
        detail: ipo.overdue ? `Was due ${fmtDate(ipo.due)}` : ipo.windowOpen ? `You can do it now (since ${fmtDate(ipo.windowStart)})` : `Can be done from ${fmtDate(ipo.windowStart)}`,
        status: ipo.overdue ? 'overdue' : ipo.windowOpen ? 'soon' : 'ok', ipo });
    }
    const ins = nextInsurance(car, today);
    if (ins && cmpDate(ins, limit) <= 0) items.push({ uid: `${car.id}-insurance`, kind: 'insurance', carIds: [car.id], date: ins, title: 'Insurance renewal', detail: car.insurer || 'Check your policy and compare quotes', status: daysBetween(today, ins) <= SOON_DAYS ? 'soon' : 'ok' });
    const odo = latestOdo(state, car.id), kpd = kmPerDay(state, car.id);
    for (const m of state.maint.filter(x => x.carId === car.id)) {
      const st = maintStatus(m, odo, today, kpd);
      if (st.status === 'unknown') continue;
      if (st.when && cmpDate(st.when, limit) > 0 && st.status === 'ok') continue;
      const bits = [];
      if (st.kmLeft != null) bits.push(st.kmLeft <= 0 ? `${km(-st.kmLeft)} over` : `${km(st.kmLeft)} to go`);
      if (st.dueDate) bits.push(`by ${fmtDate(st.dueDate)}`);
      if (st.estDate && (!st.dueDate || cmpDate(st.estDate, st.dueDate) < 0) && st.kmLeft > 0) bits.push(`est. ${fmtDate(st.estDate)} at your pace`);
      items.push({ uid: `${car.id}-maint-${m.id}`, kind: 'maint', carIds: [car.id], date: st.when, title: m.name, detail: bits.join(' · '), status: st.status, maintId: m.id, kmLeft: st.kmLeft });
    }
  }
  for (const d of iucDeadlines(state.cars, today)) {
    if (cmpDate(d.due, limit) > 0) continue;
    const amt = d.amount != null ? ` · ${money(d.amount)}` : '';
    items.push({ uid: d.carIds.length === 1 && d.year <= 2026 ? `${d.carIds[0]}-iuc-${d.year}` : `iuc-${d.due}`, kind: 'iuc', carIds: d.carIds, date: d.due,
      title: `IUC ${d.year}${d.part ? ` (${d.part.toLowerCase()})` : ''}`, detail: d.note + amt, status: daysBetween(today, d.due) <= SOON_DAYS ? 'soon' : 'ok', iuc: d });
  }
  const rank = { overdue: 0, soon: 1, ok: 2 };
  return items.sort((a, b) => {
    if ((a.status === 'overdue') !== (b.status === 'overdue')) return rank[a.status] - rank[b.status];
    if (!a.date || !b.date) return a.date ? -1 : b.date ? 1 : (a.kmLeft ?? 0) - (b.kmLeft ?? 0);
    return cmpDate(a.date, b.date);
  });
}

/* ---------- iCalendar (.ics) ---------- */

function icsEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
/* Fold lines at 75 octets (RFC 5545 §3.1), never splitting a UTF-8 character. */
export function icsFold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '', bytes = 0, limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > limit) { out.push(cur); cur = ''; bytes = 0; limit = 74; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const ymd = s => s.replace(/-/g, '');
function stamp(now) { return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
/* All-day events start at 00:00; the alarm fires at 09:00, `days` days before. */
function alarm(days, text) {
  if (!(days > 0)) return [];
  return ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(text)}`, `TRIGGER:-P${days > 1 ? `${days - 1}D` : ''}T15H`, 'END:VALARM'];
}
export function toICS(state, today, now = new Date()) {
  const days = state.settings.remindDays;
  const names = ids => ids.map(id => state.cars.find(c => c.id === id)).filter(Boolean).map(c => c.name + (c.plate ? ` (${c.plate})` : '')).join(', ');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//afonsobranco//Garage//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Garage'];
  for (const it of comingUp(state, today, { horizonDays: 365 * 5 })) {
    if (!it.date) continue;
    const date = cmpDate(it.date, today) < 0 ? today : it.date;
    const who = names(it.carIds);
    const summary = `${it.title}: ${who}`;
    const desc = [it.detail, it.kind === 'maint' ? 'Due date estimated from the km interval and your average km per day.' : '', 'From Garage: https://afonsobranco.github.io/garage/'].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${it.uid}@garage.afonsobranco.github.io`, `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${ymd(date)}`, `DTEND;VALUE=DATE:${ymd(addDays(date, 1))}`,
      `SUMMARY:${icsEscape(summary)}`, `DESCRIPTION:${icsEscape(desc)}`, 'TRANSP:TRANSPARENT',
      ...alarm(days, `${it.title} in ${plural(days, 'day')}: ${who}`), 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

/* ---------- Backup ---------- */

/* The backup as a plain object with nothing time-dependent in it: the manual backup file and the Drive copy share this one format. */
export function backupObject(state) {
  return { app: APP_ID, version: DATA_VERSION, cars: state.cars, fills: state.fills, costs: state.costs, maint: state.maint, settings: state.settings };
}
export function makeBackup(state, now = new Date()) {
  const { app, version, ...rest } = backupObject(state);
  return JSON.stringify({ app, version, exported: now.toISOString(), ...rest }, null, 2);
}
/* Parses a backup file's text. Returns { ok, state, errors, counts } or { ok: false, error }. */
export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { return { ok: false, error: 'This file isn’t valid JSON.' }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: 'This file isn’t a Garage backup.' };
  if (data.app !== APP_ID || !Array.isArray(data.cars)) return { ok: false, error: 'This file isn’t a Garage backup (it has no cars list).' };
  if (Number(data.version) > DATA_VERSION) return { ok: false, error: 'This backup comes from a newer version of Garage. Reload the app and try again.' };
  const { state, errors } = normalizeState(data);
  if (!state.cars.length) return { ok: false, error: 'This backup has no cars in it.' };
  return { ok: true, state, errors, exported: typeof data.exported === 'string' ? data.exported.slice(0, 10) : '',
    counts: { cars: state.cars.length, fills: state.fills.length, costs: state.costs.length, maint: state.maint.length } };
}
/* Merge: items in the backup replace items with the same id; everything else is kept. */
export function mergeStates(base, incoming) {
  const mergeList = (a, b) => { const map = new Map(a.map(x => [x.id, x])); for (const x of b) map.set(x.id, x); return [...map.values()]; };
  return { cars: mergeList(base.cars, incoming.cars), fills: mergeList(base.fills, incoming.fills), costs: mergeList(base.costs, incoming.costs), maint: mergeList(base.maint, incoming.maint),
    settings: { ...base.settings, activeCarId: base.settings.activeCarId || incoming.settings.activeCarId } };
}
export function diffCounts(base, incoming) {
  const count = key => { const ids = new Set(base[key].map(x => x.id)); const upd = incoming[key].filter(x => ids.has(x.id)).length; return { add: incoming[key].length - upd, upd }; };
  return { cars: count('cars'), fills: count('fills'), costs: count('costs'), maint: count('maint') };
}

/* ---------- CSV (semicolon-separated with decimal commas, for Excel in Portugal) ---------- */

function csvCell(v) { const s = String(v ?? ''); return /[;"\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; }
const dec = (n, d) => (Number.isFinite(n) ? n.toFixed(d).replace('.', ',') : '');
export function toCSV(state, carId) {
  const cars = new Map(state.cars.map(c => [c.id, c]));
  const keep = x => !carId || x.carId === carId;
  const head = ['Type', 'Car', 'Plate', 'Date', 'Odometer (km)', 'Category', 'Quantity', 'Unit', 'Price per unit (€)', 'Total (€)', 'Full tank', 'Missed previous', 'Note'];
  const rows = [];
  for (const f of state.fills.filter(keep)) { const c = cars.get(f.carId); rows.push({ d: f.date, r: ['Fill-up', c?.name, c?.plate, f.date, f.odo, f.unit === 'kWh' ? 'Charge' : 'Fuel', dec(f.qty, 2), f.unit, dec(f.ppu, 3), dec(f.total, 2), f.full ? 'yes' : 'no', f.missed ? 'yes' : 'no', f.station] }); }
  for (const x of state.costs.filter(keep)) { const c = cars.get(x.carId); rows.push({ d: x.date, r: ['Cost', c?.name, c?.plate, x.date, x.odo ?? '', COST_CATS[x.category].label, '', '', '', dec(x.amount, 2), '', '', x.note] }); }
  rows.sort((a, b) => cmpDate(a.d, b.d));
  return '\ufeff' + [head, ...rows.map(x => x.r)].map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

/* ---------- Example data ---------- */

export function exampleState(today) {
  const car = normalizeCar({ name: 'Family car', plate: 'AB-12-CD', fuel: 'diesel', regDate: addMonths(addDays(today, 40), -12 * 8), odometer: 0, insurance: addDays(today, 23), insurer: 'Example insurer', iucAmount: 148.32, example: true }).item;
  const ev = normalizeCar({ name: 'City EV', plate: 'AA-00-ZZ', fuel: 'electric', regDate: addMonths(today, -14), odometer: 0, iucExempt: true, example: true }).item;
  const s = emptyState();
  s.cars = [car, ev];
  s.maint = [...defaultMaintFor(car.id, car.fuel), ...defaultMaintFor(ev.id, ev.fuel)];
  let odo = 118200, d = addDays(today, -200);
  const prices = [1.689, 1.659, 1.702, 1.645, 1.619, 1.672, 1.631, 1.655];
  let i = 0;
  while (cmpDate(d, today) < 0) {
    const dist = 480 + ((i * 137) % 260);
    const full = i % 5 !== 3;
    odo += dist;
    const qty = round(dist * (5.4 + ((i * 31) % 12) / 10) / 100 * (full ? 1 : 0.55), 2);
    const ppu = prices[i % prices.length];
    s.fills.push(normalizeFill({ carId: car.id, date: d, odo, qty, ppu, full, unit: 'L', station: ['Galp, A1', 'Repsol', 'Prio', 'BP Benfica'][i % 4] }, [car.id]).item);
    d = addDays(d, 11 + (i % 6)); i++;
  }
  const lastOdo = odo;
  // Odometer on a given day, interpolated between fill-ups.
  const odoAt = dd => { const date = addDays(today, dd); const f = s.fills.filter(x => cmpDate(x.date, date) <= 0).pop(); return f ? f.odo + 20 : 118200; };
  const add = (dd, category, amount, note, withOdo) => s.costs.push(normalizeCost({ carId: car.id, date: addDays(today, dd), category, amount, note, odo: withOdo ? odoAt(dd) : null }, [car.id]).item);
  add(-170, 'maintenance', 189.9, 'Annual service', true);
  add(-140, 'tolls', 23.45, 'Via Verde');
  add(-95, 'washing', 12, '');
  add(-60, 'tolls', 31.2, 'Via Verde');
  add(-40, 'parking', 18.5, 'Airport');
  add(-25, 'tyres', 340, '2 front tyres', true);
  add(-12, 'tolls', 14.9, 'Via Verde');
  const oil = s.maint.find(m => m.carId === car.id && m.key === 'oil'); oil.lastKm = odoAt(-170); oil.lastDate = addDays(today, -170);
  const ty = s.maint.find(m => m.carId === car.id && m.key === 'tyres'); ty.lastKm = odoAt(-25); ty.lastDate = addDays(today, -25);
  const wip = s.maint.find(m => m.carId === car.id && m.key === 'wipers'); wip.lastDate = addMonths(today, -11);
  const belt = s.maint.find(m => m.carId === car.id && m.key === 'belt'); belt.lastKm = lastOdo - 119300; belt.lastDate = addMonths(today, -60);
  car.lastIPO = addMonths(car.regDate, 12 * 6);
  car.odometer = lastOdo; car.odoDate = today;
  let eo = 9000; d = addDays(today, -120); i = 0;
  while (cmpDate(d, today) < 0) {
    const dist = 210 + ((i * 53) % 90); eo += dist;
    s.fills.push(normalizeFill({ carId: ev.id, date: d, odo: eo, qty: round(dist * (15 + (i % 4)) / 100, 1), ppu: i % 3 ? 0.18 : 0.42, full: true, unit: 'kWh', station: i % 3 ? 'Home' : 'Fast charger' }, [ev.id]).item);
    d = addDays(d, 9); i++;
  }
  ev.odometer = eo; ev.odoDate = today;
  s.settings.activeCarId = car.id;
  return s;
}
