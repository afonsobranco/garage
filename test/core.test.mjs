// Run: node test/core.test.mjs
import assert from 'node:assert/strict';
import * as C from '../core.js';

let passed = 0;
const t = (name, fn) => { try { fn(); passed++; } catch (e) { console.error('FAIL', name, '\n ', e.message); process.exitCode = 1; } };
const near = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) < eps, `${msg} ${a} ≠ ${b}`);
const TODAY = '2026-12-04';

function st() {
  const s = C.emptyState();
  const car = C.normalizeCar({ id: 'car1', name: 'Test', plate: 'aa-11-bb', fuel: 'petrol', regDate: '2021-03-10', odometer: 10000, odoDate: '2026-01-01' }).item;
  s.cars.push(car);
  s.settings.activeCarId = 'car1';
  return s;
}
const fill = (s, o) => { const r = C.normalizeFill({ carId: 'car1', unit: 'L', full: true, ...o }, ['car1']); if (!r.item) throw new Error(r.error); s.fills.push(r.item); return r.item; };
const cost = (s, o) => { const r = C.normalizeCost({ carId: 'car1', ...o }, ['car1']); if (!r.item) throw new Error(r.error); s.costs.push(r.item); return r.item; };

/* Numbers */
t('parseNum accepts pt-PT and dot decimals', () => {
  assert.equal(C.parseNum('1 234,56'), 1234.56);
  assert.equal(C.parseNum('1.234,56'), 1234.56);
  assert.equal(C.parseNum('1,234.56'), 1234.56);
  assert.equal(C.parseNum('12,5'), 12.5);
  assert.equal(C.parseNum('0.899'), 0.899);
  assert.equal(C.parseNum('1,859 €'), 1.859);
  assert.equal(C.parseNum('42'), 42);
  assert.ok(Number.isNaN(C.parseNum('abc')));
  assert.ok(Number.isNaN(C.parseNum('')));
  assert.ok(Number.isNaN(C.parseNum('1,2,3x')));
});
t('parseKm treats dots and spaces as thousands', () => {
  assert.equal(C.parseKm('45.300'), 45300);
  assert.equal(C.parseKm('45 300'), 45300);
  assert.equal(C.parseKm('145.300'), 145300);
  assert.equal(C.parseKm('1.234.567'), 1234567);
  assert.equal(C.parseKm('45300 km'), 45300);
});
t('money and km are formatted for pt-PT', () => {
  assert.equal(C.money(1234.56).replace(/\s/g, ' '), '1 234,56 €');
  assert.equal(C.km(123456).replace(/\s/g, ' '), '123 456 km');
  assert.equal(C.num(6.25, 1), '6,3');
  assert.equal(C.fmtDate('2026-12-04'), '04/12/2026');
});
t('relDays labels', () => {
  assert.equal(C.relDays('2026-12-16', TODAY), 'in 12 days');
  assert.equal(C.relDays(TODAY, TODAY), 'today');
  assert.equal(C.relDays('2026-12-05', TODAY), 'tomorrow');
  assert.equal(C.relDays('2026-12-01', TODAY), '3 days overdue');
});
t('addMonths clamps to month end, incl. 29 Feb', () => {
  assert.equal(C.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(C.addYears('2024-02-29', 1), '2025-02-28');
  assert.equal(C.addYears('2024-02-29', 4), '2028-02-29');
  assert.equal(C.addMonths('2026-03-31', -3), '2025-12-31');
});

/* Consumption */
t('full to full: simple', () => {
  const s = st();
  fill(s, { date: '2026-01-01', odo: 10000, qty: 40, total: 70 });
  const b = fill(s, { date: '2026-01-15', odo: 10600, qty: 36, total: 63 });
  const { segments, per } = C.consumption(s.fills, 'car1', 'L');
  assert.equal(segments.length, 1);
  near(segments[0].per100, 6);
  near(per.get(b.id).value, 6);
  near(segments[0].perKm, 63 / 600);
});
t('partial fills add up until the next full fill', () => {
  const s = st();
  fill(s, { date: '2026-01-01', odo: 10000, qty: 40, total: 70 });
  const p = fill(s, { date: '2026-01-08', odo: 10300, qty: 15, total: 26, full: false });
  const f = fill(s, { date: '2026-01-15', odo: 10800, qty: 25, total: 44 });
  const { segments, per } = C.consumption(s.fills, 'car1', 'L');
  assert.equal(segments.length, 1);
  near(segments[0].per100, 40 / 800 * 100); // (15 + 25) L over 800 km = 5,0
  assert.equal(per.get(p.id).state, 'partial');
  near(per.get(f.id).value, 5);
});
t('a missed entry breaks the chain instead of giving a wrong figure', () => {
  const s = st();
  fill(s, { date: '2026-01-01', odo: 10000, qty: 40, total: 70 });
  fill(s, { date: '2026-01-15', odo: 10600, qty: 36, total: 63 });     // 6,0
  // a fill around 11 200 km was never logged
  const m = fill(s, { date: '2026-02-12', odo: 11800, qty: 38, total: 66, missed: true });
  const n = fill(s, { date: '2026-02-26', odo: 12400, qty: 39, total: 68 }); // 6,5 from the missed fill
  const { segments, per } = C.consumption(s.fills, 'car1', 'L');
  assert.equal(segments.length, 2);
  assert.equal(per.get(m.id).state, 'gap');
  near(per.get(n.id).value, 6.5);
  near(C.avgConsumption(segments).per100, (36 + 39) / 1200 * 100);
});
t('missed partial: nothing until the next full fill restarts the chain', () => {
  const s = st();
  fill(s, { date: '2026-01-01', odo: 10000, qty: 40, total: 70 });
  fill(s, { date: '2026-01-10', odo: 10500, qty: 10, total: 17, full: false, missed: true });
  const restart = fill(s, { date: '2026-01-20', odo: 11000, qty: 45, total: 78 });
  const next = fill(s, { date: '2026-02-01', odo: 11500, qty: 30, total: 52 });
  const { segments, per } = C.consumption(s.fills, 'car1', 'L');
  assert.equal(per.get(restart.id).state, 'first');
  assert.equal(segments.length, 1);
  near(per.get(next.id).value, 6);
});
t('partial before the first full fill is ignored; units are separate', () => {
  const s = st();
  fill(s, { date: '2026-01-01', odo: 9900, qty: 10, total: 17, full: false });
  fill(s, { date: '2026-01-02', odo: 10000, qty: 40, total: 70 });
  fill(s, { date: '2026-01-05', odo: 10100, qty: 8, total: 2, unit: 'kWh' });
  fill(s, { date: '2026-01-15', odo: 10500, qty: 30, total: 52 });
  const L = C.consumption(s.fills, 'car1', 'L');
  near(L.segments[0].per100, 6);
  assert.equal(C.consumption(s.fills, 'car1', 'kWh').segments.length, 0);
});
t('average of the last 3 months only uses recent segments', () => {
  const s = st();
  fill(s, { date: '2026-01-01', odo: 10000, qty: 40, total: 70 });
  fill(s, { date: '2026-02-01', odo: 11000, qty: 80, total: 140 });  // 8,0 (old)
  fill(s, { date: '2026-10-01', odo: 12000, qty: 50, total: 85 });   // 5,0
  fill(s, { date: '2026-11-15', odo: 13000, qty: 60, total: 100 });  // 6,0
  const { segments } = C.consumption(s.fills, 'car1', 'L');
  near(C.avgConsumption(segments, C.addMonths(TODAY, -3)).per100, 5.5);
  near(C.avgConsumption(segments).per100, 190 / 3000 * 100);
});
t('price per litre or total: the other is computed', () => {
  const a = C.normalizeFill({ carId: 'c', date: TODAY, odo: 1, qty: 40, ppu: 1.759 }, ['c']).item;
  near(a.total, 70.36, 1e-9);
  const b = C.normalizeFill({ carId: 'c', date: TODAY, odo: 1, qty: 40, total: 70 }, ['c']).item;
  near(b.ppu, 1.75, 1e-9);
  assert.ok(C.normalizeFill({ carId: 'c', date: TODAY, odo: 1, qty: 40 }, ['c']).error);
});

/* Odometer */
t('odometer going backwards is rejected', () => {
  const s = st();
  fill(s, { date: '2026-03-01', odo: 20000, qty: 40, total: 70 });
  fill(s, { date: '2026-04-01', odo: 21000, qty: 40, total: 70 });
  assert.equal(C.checkOdometer(s, 'car1', '2026-05-01', 20500)?.level, 'error');
  assert.equal(C.checkOdometer(s, 'car1', '2026-03-15', 21500)?.level, 'error'); // more than a later reading
  assert.equal(C.checkOdometer(s, 'car1', '2026-03-15', 20400), null);
  assert.equal(C.checkOdometer(s, 'car1', '2026-05-01', 21600), null);
  assert.equal(C.checkOdometer(s, 'car1', '2026-04-03', 25000)?.level, 'warn');
  const f = s.fills[1];
  assert.equal(C.checkOdometer(s, 'car1', f.date, 20900, f.id), null); // editing itself
});
t('a reading lower than the odometer typed on the car is rejected, naming that reading', () => {
  const s = st(); // car reading: 10 000 km on 2026-01-01, no fill-ups yet
  s.cars[0].odometer = 100000; s.cars[0].odoDate = '2026-12-01';
  const r = C.checkOdometer(s, 'car1', '2026-12-04', 5000);
  assert.equal(r?.level, 'error');
  assert.match(r.msg, /100\s000\skm/);
  assert.equal(r.other.src, 'car');
  assert.equal(C.checkOdometer(s, 'car1', '2026-12-04', 100400), null);
  assert.equal(C.checkOdometer(s, 'car1', '2026-06-01', 90000), null); // older entry, earlier than the car reading
  assert.equal(C.checkOdometer(s, 'car1', '2026-06-01', 120000)?.level, 'error'); // older but higher than a later reading
});
t('editing the only fill-up is checked against the car reading, not itself', () => {
  const s = st();
  s.cars[0].odometer = 10000; s.cars[0].odoDate = '2026-12-04';
  const f = fill(s, { date: '2026-12-04', odo: 10500, qty: 40, total: 70 });
  assert.equal(C.checkOdometer(s, 'car1', f.date, 10600, f.id), null);
  assert.equal(C.checkOdometer(s, 'car1', f.date, 9000, f.id)?.level, 'error');
});
t('a stale odometer typed on the car does not break distances', () => {
  const s = st();
  s.cars[0].odometer = 10000; s.cars[0].odoDate = '2026-12-04'; // typed today, then older history was entered
  fill(s, { date: '2026-09-01', odo: 10000, qty: 40, total: 70 });
  fill(s, { date: '2026-11-01', odo: 12000, qty: 40, total: 70 });
  assert.ok(!C.readings(s, 'car1').some(r => r.src === 'car'));
  assert.equal(C.costPerKm(s, 'car1').dist, 2000);
  assert.ok(C.kmPerDay(s, 'car1') > 0);
  assert.equal(C.latestOdo(s, 'car1'), 12000);
});
t('latest odometer and km per day', () => {
  const s = st();
  fill(s, { date: '2026-01-01', odo: 10000, qty: 40, total: 70 });
  fill(s, { date: '2026-04-11', odo: 13000, qty: 40, total: 70 });
  assert.equal(C.latestOdo(s, 'car1'), 13000);
  near(C.kmPerDay(s, 'car1'), 3000 / 100);
});

/* Costs */
t('€/km and monthly and yearly totals', () => {
  const s = st();
  s.cars[0].odoDate = '';
  fill(s, { date: '2025-12-20', odo: 10000, qty: 40, total: 70 });
  fill(s, { date: '2026-11-03', odo: 11000, qty: 40, total: 60 });
  cost(s, { date: '2026-11-10', category: 'tolls', amount: 12.5 });
  cost(s, { date: '2026-12-01', category: 'insurance', amount: 300 });
  const m = C.monthlyTotals(s, 'car1', TODAY, 12);
  assert.equal(m.length, 12);
  assert.equal(m[11].key, '2026-12');
  assert.equal(m[10].fuel, 60);
  assert.equal(m[10].other, 12.5);
  assert.equal(m[11].total, 300);
  assert.equal(m[0].key, '2026-01');
  const y = C.yearlyTotals(s, 'car1');
  assert.deepEqual(y.map(r => [r.year, r.total]), [[2026, 372.5], [2025, 70]]);
  const cpk = C.costPerKm(s, 'car1');
  near(cpk.perKm, 442.5 / 1000);
});

/* Maintenance */
t('maintenance due by km', () => {
  const it = { km: 15000, months: 12, lastKm: 40000, lastDate: '2026-06-01' };
  const r = C.maintStatus(it, 54500, TODAY, 50);
  assert.equal(r.status, 'soon');
  assert.equal(r.kmLeft, 500);
  assert.equal(r.estDate, '2026-12-14');
  assert.equal(r.when, '2026-12-14');
  assert.equal(C.maintStatus(it, 55100, TODAY, 50).status, 'overdue');
  assert.equal(C.maintStatus(it, 45000, TODAY, 20).status, 'ok');
});
t('maintenance due by date', () => {
  const it = { km: 0, months: 12, lastKm: null, lastDate: '2025-12-20' };
  const r = C.maintStatus(it, 0, TODAY, null);
  assert.equal(r.dueDate, '2026-12-20');
  assert.equal(r.status, 'soon');
  assert.equal(C.maintStatus({ ...it, lastDate: '2025-11-20' }, 0, TODAY, null).status, 'overdue');
  assert.equal(C.maintStatus({ ...it, lastDate: '2026-06-20' }, 0, TODAY, null).status, 'ok');
  assert.equal(C.maintStatus({ km: 1000, months: 0, lastKm: null, lastDate: '' }, 0, TODAY, null).status, 'unknown');
});
t('the earlier of date and km estimate wins', () => {
  const r = C.maintStatus({ km: 15000, months: 12, lastKm: 40000, lastDate: '2026-02-01' }, 45000, TODAY, 100);
  assert.equal(r.dueDate, '2027-02-01');
  assert.equal(r.estDate, C.addDays(TODAY, 100));
  assert.equal(r.when, '2027-02-01');
});

/* IPO */
const ipo = (regDate, lastIPO = '') => C.nextIPO({ regDate, lastIPO }, TODAY);
t('IPO: 1-year-old car → first at 4 years', () => {
  const r = ipo('2025-06-15');
  assert.equal(r.due, '2029-06-15'); assert.equal(r.age, 4); assert.equal(r.windowStart, '2029-03-15'); assert.ok(!r.windowOpen);
});
t('IPO: 5-year-old car → at 6 years, window open 3 months before', () => {
  const r = ipo('2021-03-10');
  assert.equal(r.due, '2027-03-10'); assert.equal(r.age, 6); assert.equal(r.windowStart, '2026-12-10'); assert.ok(!r.windowOpen);
  assert.ok(C.nextIPO({ regDate: '2021-02-10' }, TODAY).windowOpen);
});
t('IPO: 7-year-old car → at 8 years', () => {
  const r = ipo('2019-08-20');
  assert.equal(r.due, '2027-08-20'); assert.equal(r.age, 8);
});
t('IPO: 10-year-old car → yearly', () => {
  const r = ipo('2016-05-01');
  assert.equal(r.due, '2027-05-01'); assert.equal(r.age, 11);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(C.ipoAge), [4, 6, 8, 9, 10, 11]);
});
t('IPO: last inspection date drives overdue and early inspections', () => {
  assert.equal(ipo('2016-05-01', '2025-04-20').due, '2026-05-01');           // the 2026 one was never done
  assert.ok(ipo('2016-05-01', '2025-04-20').overdue);
  assert.equal(ipo('2016-05-01', '2026-02-15').due, '2027-05-01');           // done early, inside the window
  assert.equal(ipo('2016-05-01', '2026-07-10').due, '2027-05-01');           // done late still counts for 2026
});
t('IPO: registration on 29 Feb', () => {
  assert.equal(C.nextIPO({ regDate: '2024-02-29' }, TODAY).due, '2028-02-29');
  assert.equal(C.nextIPO({ regDate: '2016-02-29' }, TODAY).due, '2027-02-28'); // 11 years, yearly
});

/* IUC */
const car = (o) => C.normalizeCar({ name: 'X', fuel: 'petrol', ...o }).item;
t('IUC 2026: end of the registration month', () => {
  const d = C.iucDeadlines([car({ id: 'a', regDate: '2015-12-03', iucAmount: 120 })], '2026-12-01', 1);
  assert.equal(d.length, 1); assert.equal(d[0].due, '2026-12-31'); assert.equal(d[0].year, 2026);
  assert.equal(C.iucDeadlines([car({ id: 'b', regDate: '2015-07-03' })], '2026-06-10', 2)[0].due, '2026-07-31');
  assert.equal(C.iucDeadlines([car({ id: 'n', regDate: '2026-05-03' })], '2026-06-10', 6).length, 0); // first year: paid at registration
});
t('IUC 2027 transition: October if ≤ 500 €, July and October above', () => {
  const small = C.iucDeadlines([car({ id: 'a', regDate: '2015-03-03', iucAmount: 180 }), car({ id: 'b', regDate: '2018-06-01', iucAmount: 120 })], TODAY, 11);
  assert.deepEqual(small.map(x => [x.due, x.amount]), [['2027-10-31', 300]]);
  assert.deepEqual(small[0].carIds, ['a', 'b']);
  const big = C.iucDeadlines([car({ id: 'a', regDate: '2015-03-03', iucAmount: 400 }), car({ id: 'b', regDate: '2018-06-01', iucAmount: 200 })], TODAY, 11);
  assert.deepEqual(big.map(x => [x.due, x.amount]), [['2027-07-31', 300], ['2027-10-31', 300]]);
  const unknown = C.iucDeadlines([car({ id: 'a', regDate: '2015-03-03' })], TODAY, 11);
  assert.deepEqual(unknown.map(x => [x.due, x.amount]), [['2027-10-31', null]]);
});
t('IUC 2028+: April, instalments above 100 € and 500 €', () => {
  const at = (amt) => C.iucDeadlines([car({ id: 'a', regDate: '2015-03-03', iucAmount: amt })], '2027-11-15', 12).map(x => x.due);
  assert.deepEqual(at(90), ['2028-04-30']);
  assert.deepEqual(at(250), ['2028-04-30', '2028-10-31']);
  assert.deepEqual(at(600), ['2028-04-30', '2028-07-31', '2028-10-31']);
});
t('IUC: exempt cars and electric default', () => {
  assert.equal(C.iucDeadlines([car({ id: 'a', regDate: '2015-03-03', iucExempt: true })], TODAY, 14).length, 0);
});

/* Insurance */
t('insurance renewal rolls forward a year at a time', () => {
  assert.equal(C.nextInsurance({ insurance: '2025-03-15' }, TODAY), '2027-03-15');
  assert.equal(C.nextInsurance({ insurance: '2026-12-16' }, TODAY), '2026-12-16');
});

/* Coming up + ICS */
t('coming up and .ics with VEVENT and VALARM', () => {
  const s = st();
  s.cars[0].insurance = '2026-12-16';
  s.cars[0].iucAmount = 150;
  s.maint = C.defaultMaintFor('car1', 'petrol');
  s.maint[0].lastDate = '2025-12-01'; // oil: 12 months → overdue
  const items = C.comingUp(s, TODAY);
  assert.equal(items[0].kind, 'maint'); assert.equal(items[0].status, 'overdue');
  const ins = items.find(i => i.kind === 'insurance');
  assert.equal(C.relDays(ins.date, TODAY), 'in 12 days');
  assert.ok(items.find(i => i.kind === 'ipo' && i.date === '2027-03-10'));
  assert.ok(items.find(i => i.kind === 'iuc' && i.date === '2027-10-31'));
  s.settings.remindDays = 3;
  const ics = C.toICS(s, TODAY, new Date('2026-12-04T10:00:00Z'));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
  const events = ics.split('BEGIN:VEVENT').length - 1;
  assert.equal(events, C.comingUp(s, TODAY, { horizonDays: 365 * 5 }).filter(i => i.date).length);
  assert.equal(ics.split('BEGIN:VALARM').length - 1, events);
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261216'));
  assert.ok(ics.includes('TRIGGER:-P2DT15H'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261204'), 'overdue items are put on today');
  assert.ok(ics.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75));
  s.settings.remindDays = 0;
  assert.ok(!C.toICS(s, TODAY).includes('VALARM'));
});

/* Backup */
t('backup round trip', () => {
  const s = C.exampleState(TODAY);
  const text = C.makeBackup(s);
  const r = C.readBackup(text);
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.state, JSON.parse(JSON.stringify(s)));
  assert.equal(r.counts.cars, 2);
});
t('backup validation', () => {
  assert.ok(!C.readBackup('nope').ok);
  assert.ok(!C.readBackup('{"app":"other","cars":[]}').ok);
  assert.ok(!C.readBackup('{"app":"garage","version":99,"cars":[{"name":"x"}]}').ok);
  const r = C.readBackup(JSON.stringify({ app: 'garage', version: 1, cars: [{ id: 'a', name: 'A' }], fills: [{ carId: 'zzz', date: TODAY, odo: 1, qty: 1, total: 1 }, { carId: 'a', date: 'bad' }] }));
  assert.ok(r.ok);
  assert.equal(r.errors.length, 2);
  assert.equal(r.state.fills.length, 0);
});
t('merge replaces same ids and keeps the rest', () => {
  const a = st(); fill(a, { id: 'f1', date: TODAY, odo: 1, qty: 1, total: 1 });
  const b = st(); b.cars[0].name = 'Renamed'; fill(b, { id: 'f2', date: TODAY, odo: 2, qty: 1, total: 1 });
  const d = C.diffCounts(a, b);
  assert.deepEqual(d.cars, { add: 0, upd: 1 }); assert.deepEqual(d.fills, { add: 1, upd: 0 });
  const m = C.mergeStates(a, b);
  assert.equal(m.cars.length, 1); assert.equal(m.cars[0].name, 'Renamed'); assert.equal(m.fills.length, 2);
});
t('CSV: semicolons, decimal commas, BOM, formula guard', () => {
  const s = st();
  fill(s, { date: TODAY, odo: 10500, qty: 40.5, ppu: 1.759, station: 'Galp; A1' });
  cost(s, { date: TODAY, category: 'tolls', amount: 12.3, note: '=HYPERLINK()' });
  const csv = C.toCSV(s);
  assert.ok(csv.startsWith('﻿Type;Car;'));
  assert.ok(csv.includes('Fill-up;Test;AA-11-BB;2026-12-04;10500;Fuel;40,50;L;1,759;71,24;yes;no;"Galp; A1"'));
  assert.ok(csv.includes(`"'=HYPERLINK()"`));
});
t('example data is valid', () => {
  const s = C.exampleState(TODAY);
  const r = C.normalizeState(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(r.errors, []);
  const { segments } = C.consumption(s.fills, s.cars[0].id, 'L');
  assert.ok(segments.length > 5);
  const a = C.avgConsumption(segments).per100;
  assert.ok(a > 4 && a < 8, String(a));
  for (const c of s.cars) { const rs = C.readings(s, c.id); for (let i = 1; i < rs.length; i++) assert.ok(rs[i].odo >= rs[i - 1].odo, 'monotonic odometer'); }
});

/* Drive sync shares the manual backup's format and validator */
t('backupObject: no time-dependent fields; round-trips through normalizeState / readBackup unchanged', () => {
  const s = C.exampleState(TODAY);
  const o = C.backupObject(s);
  assert.ok(!('exported' in o));
  const { state, errors } = C.normalizeState(JSON.parse(JSON.stringify(o)));
  assert.deepEqual(errors, []);
  assert.deepEqual(state, s);
  assert.deepEqual(C.backupObject(state), o, 'export → import → export is identical');
  const res = C.readBackup(C.makeBackup(s, new Date('2026-12-09T10:00:00Z')));
  assert.ok(res.ok); assert.deepEqual(res.state, s);
  const file = JSON.parse(C.makeBackup(s, new Date('2026-12-09T10:00:00Z'))); delete file.exported;
  assert.deepEqual(file, JSON.parse(JSON.stringify(o)), 'manual backup file = Drive copy + export time');
});

console.log(`${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
