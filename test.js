// Selbsttest der Rechenlogik: node test.js
const assert = require('assert');
const L = require('./logic.js');
const T = (h, m = 0, day = 1) => new Date(2026, 11, day, h, m).getTime();
const st = (type, h, m, day, extra) => ({ type, at: T(h, m, day), ...extra });

// Normaler Tag: 7:00 bis 16:00 mit 45 min Pause = 8:15 h
let s = [st('start', 7, 0), st('pause', 12, 0), st('weiter', 12, 45), st('ende', 16, 0)];
let sh = L.shifts(s);
assert.strictEqual(sh.length, 1);
assert.strictEqual(L.hm(sh[0].work), '8:15 h');
assert.strictEqual(L.hm(sh[0].pause), '0:45 h');
assert.strictEqual(L.current(s, T(17)).state, 'aus');

// Läuft gerade, in Pause
s = [st('start', 7, 0), st('pause', 12, 0)];
let c = L.current(s, T(12, 30));
assert.strictEqual(c.state, 'pause');
assert.strictEqual(L.hm(c.shift.work), '5:00 h');
assert.strictEqual(L.current([st('start', 7, 0)], T(8)).state, 'arbeit');

// Gelöschte Stempel zählen nicht
s = [st('start', 7, 0), st('ende', 9, 0, 1, { deleted: true }), st('ende', 15, 0)];
assert.strictEqual(L.hm(L.shifts(s)[0].work), '8:00 h');

// Feierabend vergessen: nächster Start schließt die alte Schicht als offen
s = [st('start', 7, 0, 1), st('pause', 12, 0, 1), st('start', 7, 0, 2), st('ende', 15, 0, 2)];
sh = L.shifts(s);
assert.strictEqual(sh.length, 2);
assert.strictEqual(sh[0].unclosed, true);
assert.strictEqual(L.hm(sh[0].work), '5:00 h');
assert.strictEqual(L.hm(sh[1].work), '8:00 h');
assert.strictEqual(L.current([st('start', 7, 0, 1)], T(9, 0, 2)).shift.stale, true);

// Zeiträume
assert.deepStrictEqual(L.range('woche', T(10, 0, 3)), { from: new Date(2026, 10, 30).getTime(), to: T(0, 0, 7) }); // Mi 03.12. → Mo 30.11. bis Mo 07.12.
assert.strictEqual(new Date(L.range('monat', T(10, 0, 15)).from).getDate(), 1);
assert.strictEqual(new Date(L.moveRange('monat', T(10, 0, 31), 1)).getMonth(), 0);
assert.strictEqual(L.kw(T(10, 0, 1)), 49);
assert.strictEqual(L.kw(new Date(2026, 0, 1).getTime()), 1);

// Stempelort: 80 m entfernt bei Radius 150 → ok; 2 km → nicht ok
const halle = { name: 'Halle', lat: 50.8, lng: 6.1, r: 150 };
assert.strictEqual(L.placeCheck({ lat: 50.8007, lng: 6.1, acc: 10 }, [halle]).ok, true);
const far = L.placeCheck({ lat: 50.818, lng: 6.1, acc: 10 }, [halle]);
assert.strictEqual(far.ok, false);
assert.ok(far.dist > 1900 && far.dist < 2100);
assert.strictEqual(L.placeCheck({ lat: 50.8, lng: 6.1 }, []), null);
// schlechtes GPS (± 1 km) wird höchstens bis 100 m verziehen
assert.strictEqual(L.placeCheck({ lat: 50.803, lng: 6.1, acc: 1000 }, [halle]).ok, false);

// Tageskarte: Start + Feierabend in der Halle = ein Punkt, Baustelle eigener Punkt, ohne Standort / gelöscht fehlt
const hl = { lat: 50.8, lng: 6.1 }, bau = { lat: 50.81, lng: 6.12 };
const g = L.mapGroups([st('ende', 16, 0, 1, { loc: { lat: 50.8002, lng: 6.1 } }), st('start', 7, 0, 1, { loc: hl }), st('pause', 12, 0, 1, { loc: bau }),
  st('weiter', 12, 30, 1), st('pause', 13, 0, 1, { loc: bau, deleted: true })]);
assert.deepStrictEqual(g.map(x => x.items.map(i => i.type)), [['start', 'ende'], ['pause']]);

// Urlaub Fr 04.12. bis Di 08.12.2026: Wochenende zählt nicht = 3 Tage; gelöscht zählt nicht; Monatsgrenze schneidet ab
const D = (day, mon = 11) => new Date(2026, mon, day).getTime();
const abs = [{ id: 'u', kind: 'urlaub', from: D(4), to: D(8) }, { id: 'k', kind: 'krank', from: D(30, 10), to: D(1) }, { id: 'x', kind: 'krank', from: D(9), to: D(9), deleted: true }];
const dez = L.range('monat', D(15));
assert.deepStrictEqual(L.absenceDays(abs, dez.from, dez.to).map(d => new Date(d.t).getDate()), [1, 4, 7, 8]);
assert.strictEqual(L.absSummary(L.absenceDays(abs, dez.from, dez.to)), 'Urlaub 3 Tage · Krank 1 Tag');
// über die Zeitumstellung (So 25.10.2026) hinweg kein Tag doppelt oder verloren
assert.strictEqual(L.absenceDays([{ kind: 'urlaub', from: D(23, 9), to: D(27, 9) }], 0, Infinity).length, 3);
// CSV
assert.strictEqual(L.hours(8.25 * 3600e3), '8,25');
assert.strictEqual(L.csvLine(['Max; Muster', 'a"b', 3]), '"Max; Muster";"a""b";3');

// Prüfung: Woche Mo 30.11. bis So 06.12.2026, „jetzt“ = Fr 04.12. 18:00
const W = L.range('woche', D(2)), NOW = new Date(2026, 11, 4, 18).getTime();
const hl2 = { lat: 50.8, lng: 6.1, acc: 10 };
const ok = (day, extra = {}) => [st('start', 7, 0, day, { loc: hl2, place: 'Halle', dist: 5, ...extra }), st('ende', 16, 0, day, { loc: hl2, place: 'Halle', dist: 5 })];
const q = (stamps, abs = [], o = {}) => L.review(stamps, abs, W.from, W.to, { now: NOW, ...o });
// Mo 30.11. Urlaub, Di–Do normal gestempelt → grün; Fr (heute) zählt noch nicht
const base = [...ok(1), ...ok(2), ...ok(3)];
assert.strictEqual(q(base, [{ kind: 'urlaub', from: D(30, 10), to: D(30, 10) }]).level, 'ok');
// ohne Urlaub fehlt Montag → rot
assert.deepStrictEqual(q(base).items.map(i => i.kind), ['missing']);
// vor dem Beitritt fehlt nichts
assert.strictEqual(q(base, [], { joined: D(1) }).level, 'ok');
// nachgetragen → orange
assert.strictEqual(q([...ok(1, { manual: true, edited: true }), ...ok(2), ...ok(3)], [], { joined: D(1) }).level, 'warn');
// Pause ohne Standort → orange, Pause außerhalb (dist ohne place) → orange
assert.deepStrictEqual(q([...base, st('pause', 12, 0, 2), st('weiter', 12, 30, 2, { loc: hl2, dist: 6100 })], [], { joined: D(1) }).items.map(i => i.kind), ['noloc', 'outside']);
// Feierabend vergessen → orange
assert.deepStrictEqual(q([...ok(1), ...ok(2), st('start', 7, 0, 3, { loc: hl2, place: 'Halle', dist: 5 }), st('start', 7, 0, 4, { loc: hl2, place: 'Halle', dist: 5 })], [], { joined: D(1) }).items.map(i => i.kind), ['unclosed']);
// gelöscht → rot, auch wenn sonst alles stimmt
assert.strictEqual(q([...base, st('pause', 9, 0, 2, { loc: hl2, place: 'Halle', dist: 5, deleted: true, edited: true })], [], { joined: D(1) }).level, 'bad');

// Pause pauschal (z. B. Heldenwerker 30 min): beim Feierabend abgezogen, gestempelte Pause zählt, wenn sie länger ist
let pz = L.shifts([st('start', 7, 0), st('ende', 16, 0)], T(17), 30);
assert.strictEqual(L.hm(pz[0].work), '8:30 h'); assert.strictEqual(L.hm(pz[0].pause), '0:30 h'); assert.strictEqual(pz[0].pauschal, true);
pz = L.shifts([st('start', 7, 0), st('pause', 12, 0), st('weiter', 12, 45), st('ende', 16, 0)], T(17), 30);
assert.strictEqual(L.hm(pz[0].work), '8:15 h'); assert.strictEqual(L.hm(pz[0].pause), '0:45 h');
pz = L.shifts([st('start', 7, 0)], T(8), 30);   // läuft noch: Uhr zählt die echte Zeit
assert.strictEqual(L.hm(pz[0].work), '1:00 h');
assert.strictEqual(L.hm(L.shifts([st('start', 7, 0), st('ende', 7, 20)], T(17), 30)[0].work), '0:00 h');
assert.strictEqual(L.hm(L.shifts([st('start', 7, 0), st('ende', 16, 0)], T(17))[0].work), '9:00 h');
assert.strictEqual(L.current([st('start', 7, 0), st('ende', 16, 0)], T(17), 30).state, 'aus');

// Feiertage Rheinland-Pfalz und NRW (gleiche Liste), Ostern 2026 = 5. April, 2027 = 28. März
const ft = y => Object.values(L.feiertage(y)).length;
assert.strictEqual(ft(2026), 11);
const F = (y, m, d) => L.feiertag(new Date(y, m - 1, d, 10).getTime());
assert.strictEqual(F(2026, 4, 3), 'Karfreitag'); assert.strictEqual(F(2026, 4, 6), 'Ostermontag');
assert.strictEqual(F(2026, 5, 14), 'Christi Himmelfahrt'); assert.strictEqual(F(2026, 5, 25), 'Pfingstmontag');
assert.strictEqual(F(2026, 6, 4), 'Fronleichnam'); assert.strictEqual(F(2026, 11, 1), 'Allerheiligen');
assert.strictEqual(F(2026, 12, 25), '1. Weihnachtstag'); assert.strictEqual(F(2027, 3, 26), 'Karfreitag');
assert.strictEqual(F(2026, 12, 24), null); assert.strictEqual(F(2026, 10, 31), null);   // Heiligabend und Reformationstag nicht
// Urlaub über Weihnachten: nur Werktage ohne Feiertag (24., 28.), Feiertag gilt nicht als „nicht gestempelt“
assert.deepStrictEqual(L.absenceDays([{ kind: 'urlaub', from: D(24), to: D(28) }], D(1), D(31)).map(d => new Date(d.t).getDate()), [24, 28]);
assert.ok(!L.review([], [], D(25), D(26), { now: D(27) }).items.some(i => i.kind === 'missing'));
assert.strictEqual(L.todayStatus([{ uid: 'x', joined: D(1, 10) }], [], [], T(10, 0, 25))[0].state, 'feiertag');

// Übersicht für Chefs: wer ist heute da, Urlaub, krank, fehlt (1.12.2026 ist ein Dienstag)
const M = uid => ({ uid, joined: D(1, 10) });
const heute = [
  { uid: 'a', type: 'start', at: T(7, 0, 1) },
  { uid: 'b', type: 'start', at: T(7, 0, 1) }, { uid: 'b', type: 'pause', at: T(9, 30, 1) },
  { uid: 'f', type: 'start', at: T(6, 0, 1) }, { uid: 'f', type: 'ende', at: T(9, 0, 1) },
];
const abw = [{ uid: 'c', kind: 'urlaub', from: D(1), to: D(1) }, { uid: 'd', kind: 'krank', from: D(1), to: D(2) }];
const ts = Object.fromEntries(L.todayStatus([M('a'), M('b'), M('c'), M('d'), M('e'), M('f'), { uid: 'g', joined: D(2) }], heute, abw, T(10, 0, 1)).map(x => [x.uid, x]));
assert.deepStrictEqual(Object.fromEntries(Object.entries(ts).map(([k, v]) => [k, v.state])), { a: 'da', b: 'da', c: 'urlaub', d: 'krank', e: 'fehlt', f: 'feierabend', g: 'frei' });
assert.strictEqual(ts.a.since, T(7, 0, 1)); assert.strictEqual(ts.b.pause, true); assert.strictEqual(ts.f.until, T(9, 0, 1));
assert.strictEqual(L.todayStatus([M('e')], [], [], T(10, 0, 5))[0].state, 'frei');   // Samstag

// Statistik eines Zeitraums: Stunden, Tage, Ø Beginn, Urlaub/Krank, Tage über 10 h, Prüfpunkt
const woche = L.range('woche', T(12, 0, 1));
const sa = [
  { uid: 'a', type: 'start', at: T(7, 0, 1) }, { uid: 'a', type: 'ende', at: T(16, 0, 1) },
  { uid: 'a', type: 'start', at: T(7, 10, 2) }, { uid: 'a', type: 'ende', at: T(18, 30, 2) },
];
const stat = L.teamStats([M('a'), M('e')], sa, [{ uid: 'a', kind: 'urlaub', from: D(3), to: D(3) }], woche.from, woche.to, { now: T(12, 0, 6), pauschal: 30 });
const ra = stat.rows.find(r => r.uid === 'a'), re = stat.rows.find(r => r.uid === 'e');
assert.strictEqual(L.hm(ra.work), '19:20 h'); assert.strictEqual(ra.days, 2); assert.strictEqual(ra.avgStart, 7 * 60 + 5);
assert.strictEqual(ra.urlaub, 1); assert.strictEqual(ra.krank, 0); assert.strictEqual(ra.over10, 1); assert.strictEqual(ra.level, 'bad');
assert.strictEqual(re.work, 0); assert.strictEqual(re.days, 0); assert.strictEqual(re.avgStart, null);
assert.strictEqual(L.hm(stat.total.work), '19:20 h'); assert.strictEqual(L.hm(stat.total.avgPerDay), '9:40 h'); assert.strictEqual(stat.total.urlaub, 1); assert.strictEqual(stat.total.over10, 1);

// Überall stempeln: Chefs immer, Mitarbeiter nur mit Freigabe
assert.strictEqual(L.mayStampAnywhere({ role: 'chef' }), true);
assert.strictEqual(L.mayStampAnywhere({ role: 'team', anywhere: true }), true);
assert.strictEqual(L.mayStampAnywhere({ role: 'team' }), false);
assert.strictEqual(L.mayStampAnywhere(null), false);
// außerhalb ist für Freigegebene kein Prüfpunkt
const aus = [st('start', 7, 0, 1, { loc: hl2, place: null, dist: 6100 }), st('ende', 15, 0, 1, { loc: hl2, place: 'Halle', dist: 5 })];
assert.deepStrictEqual(q(aus, [], { joined: D(1) }).items.filter(i => i.kind === 'outside').length, 1);
assert.deepStrictEqual(q(aus, [], { joined: D(1), anywhere: true }).items.filter(i => i.kind === 'outside').length, 0);

// Hallenwecker: Orte aller Firmen, Mindestradius 100 m, Firmen ohne Orte fallen weg
const hp = L.hallenPlaces([
  { id: 'f1', name: 'Heldenwerker GmbH', places: [{ name: 'Halle', lat: 50.1, lng: 6.1, r: 50 }, { name: 'Lager', lat: 50.2, lng: 6.2, r: 150 }] },
  { id: 'f2', name: 'Gymstar' },
]);
assert.strictEqual(hp.length, 2);
assert.strictEqual(hp[0].id, 'f1:0');
assert.strictEqual(hp[0].r, 100);
assert.strictEqual(hp[1].r, 150);
assert.strictEqual(hp[0].firmName, 'Heldenwerker GmbH');
assert.deepStrictEqual(L.hallenPlaces([]), []);
// Stempelorte pro Mitarbeiter: ohne Zuweisung für alle, keinem zugewiesen = alle
const H = { name: 'Halle', lat: 50.1, lng: 6.1, r: 50 }, LA = { name: 'Lager', lat: 50.2, lng: 6.2, r: 80, uids: ['b'] }, BA = { name: 'Baustelle', lat: 50.3, lng: 6.3, r: 80, uids: ['c'] };
assert.deepStrictEqual(L.myPlaces([H, LA], 'a').map(p => p.name), ['Halle']);
assert.deepStrictEqual(L.myPlaces([H, LA], 'b').map(p => p.name), ['Halle', 'Lager']);
assert.deepStrictEqual(L.myPlaces([LA, BA], 'c').map(p => p.name), ['Baustelle']);
assert.deepStrictEqual(L.myPlaces([LA, BA], 'x').map(p => p.name), ['Lager', 'Baustelle']);
assert.deepStrictEqual(L.myPlaces(undefined, 'a'), []);
const hp2 = L.hallenPlaces([{ id: 'f1', name: 'HW', places: [LA, BA] }], 'c');
assert.strictEqual(hp2.length, 1);
assert.strictEqual(hp2[0].id, 'f1:1');
assert.strictEqual(hp2[0].name, 'Baustelle');

// Brücke zum Hallenwecker mit Fake-Plugin, das Aufrufe mitschreibt
const N = require('./native.js');
const fake = () => { const calls = []; const f = n => a => { calls.push([n, a]); return Promise.resolve(); }; return { calls, setPlaces: f('setPlaces'), setState: f('setState'), disable: f('disable') }; };
const firmsA = [{ id: 'f1', name: 'Heldenwerker GmbH', places: [{ name: 'Halle', lat: 50.1, lng: 6.1, r: 50 }] }];
const texts = { arrive: '{p}: Einstempeln?', leave: '{p}: Feierabend stempeln?' };
// Gymstar-Abrechnung: Zeitraum 27. bis 26., 603-€-Grenze, Überstundenkonto
{
  const p = L.abrPeriode(new Date(2026, 10, 26, 12).getTime());
  assert.strictEqual(p.key, '2026-11');
  assert.strictEqual(p.from, new Date(2026, 9, 27).getTime());
  assert.strictEqual(p.to, new Date(2026, 10, 27).getTime());
  assert.strictEqual(L.abrPeriode(new Date(2026, 10, 27).getTime()).key, '2026-12');
  assert.strictEqual(L.abrPeriode(new Date(2026, 11, 28).getTime()).key, '2027-01');
  assert.strictEqual(L.abrPeriode(new Date(2026, 0, 5).getTime()).from, new Date(2025, 11, 27).getTime());
  assert.strictEqual(L.abrPeriode(Date.now(), -1).to, L.abrPeriode(Date.now()).from);

  // Kurs-Aufschlag auf 30 €/h: 18 € Lohn → 12 €/h, 15 € → 15 €/h, über 30 € nichts
  assert.strictEqual(L.abrechnung({ lohn: 18, hReg: 0, kursH: 1 }).bonus.kurs, 12);
  assert.strictEqual(L.abrechnung({ lohn: 15, hReg: 0, kursH: 2 }).bonus.kurs, 30);
  assert.strictEqual(L.abrechnung({ lohn: 32, hReg: 0, kursH: 2 }).bonus.kurs, 0);

  // 603 €: Boni zuerst, Rest als Stunden, überzählige Stunden aufs Konto
  let a = L.abrechnung({ lohn: 15, hReg: 40, vertraege: 2, google: 1, pt: 0, kursH: 0, uebVor: 0, grenze: 603 });
  assert.strictEqual(a.bonus.gesamt, 50);
  assert.strictEqual(a.hVerg, 36.86);           // 36,87 h ergäbe 603,05 €, über der Toleranz → 0,01 h weniger
  assert.strictEqual(a.regellohn, 552.9);
  assert.strictEqual(a.gesamt, 602.9);
  assert.strictEqual(a.uebDelta, 3.14);
  assert.strictEqual(a.uebNeu, 3.14);
  // genau getroffen: 12 € Lohn, 603 € = 50,25 h
  a = L.abrechnung({ lohn: 12, hReg: 60, uebVor: 0, grenze: 603 });
  assert.strictEqual(a.hVerg, 50.25); assert.strictEqual(a.gesamt, 603); assert.strictEqual(a.uebNeu, 9.75);
  // Abfeiern: weniger gearbeitet, Polster aus dem Vormonat füllt auf
  a = L.abrechnung({ lohn: 15, hReg: 30, uebVor: 5, grenze: 603 });
  assert.strictEqual(a.hVerg, 35); assert.strictEqual(a.uebDelta, -5); assert.strictEqual(a.uebNeu, 0);
  a = L.abrechnung({ lohn: 15, hReg: 30, uebVor: 20, grenze: 603 });
  assert.strictEqual(a.hVerg, 40.2); assert.strictEqual(a.uebNeu, 9.8);
  // Minusstunden im Vormonat füllen nichts auf, bleiben aber stehen
  a = L.abrechnung({ lohn: 15, hReg: 10, uebVor: -2, grenze: 603 });
  assert.strictEqual(a.hVerg, 10); assert.strictEqual(a.uebNeu, -2);
  // Boni allein über der Grenze: keine Stunden bezahlt, alles aufs Konto, Hinweis
  a = L.abrechnung({ lohn: 15, hReg: 8, vertraege: 41, grenze: 603 });
  assert.strictEqual(a.hVerg, 0); assert.strictEqual(a.gesamt, 615); assert.strictEqual(a.uebNeu, 8); assert.ok(a.hinweise.includes('bonusUeberGrenze'));
  // ohne Grenze: alle regulären Stunden werden bezahlt, Konto bleibt
  a = L.abrechnung({ lohn: 20, hReg: 100.5, google: 2, uebVor: 4, grenze: 0 });
  assert.strictEqual(a.regellohn, 2010); assert.strictEqual(a.gesamt, 2050); assert.strictEqual(a.uebNeu, 4);
  // ohne Stundenlohn keine Rechnung
  assert.ok(L.abrechnung({ lohn: 0, hReg: 10 }).hinweise.includes('ohneLohn'));
  // Stunden aus der App: Schichten im Zeitraum, Urlaub/Krank × Stunden pro Tag
  const P = { from: new Date(2026, 11, 1).getTime(), to: new Date(2026, 11, 8).getTime() };   // Di 1.12. bis Mo 7.12.
  const z = L.abrStunden([st('start', 8, 0, 1), st('ende', 12, 30, 1), st('start', 8, 0, 9), st('ende', 10, 0, 9)],
    [{ kind: 'urlaub', from: new Date(2026, 11, 2).getTime(), to: new Date(2026, 11, 3).getTime() }, { kind: 'krank', from: new Date(2026, 11, 4).getTime(), to: new Date(2026, 11, 4).getTime() }],
    P.from, P.to, 4);
  assert.deepStrictEqual(z, { app: 4.5, urlaubTage: 2, krankTage: 1, urlaub: 8, krank: 4 });
  // Ergebnis liegt nie über Grenze + 3 Cent
  for (let l = 12.5; l < 30; l += 0.37) for (const b of [0, 15, 35, 70]) {
    const x = L.abrechnung({ lohn: Math.round(l * 100) / 100, hReg: 80, vertraege: b / 15 | 0, grenze: 603 });
    assert.ok(x.gesamt <= 603.03, 'zu viel bei ' + l);
  }
}

(async () => {
  assert.strictEqual(N.isNative(), false);
  assert.strictEqual(await N.hallenSync({ enabled: true, firms: firmsA, clockedIn: {}, texts }, null), 'off');
  let p = fake();
  assert.strictEqual(await N.hallenSync({ enabled: false, firms: firmsA, clockedIn: {}, texts }, p), 'off');
  assert.deepStrictEqual(p.calls.map(c => c[0]), ['disable']);
  p = fake();
  assert.strictEqual(await N.hallenSync({ enabled: true, firms: [{ id: 'f2', name: 'Gymstar' }], clockedIn: {}, texts }, p), 'none');
  assert.deepStrictEqual(p.calls.map(c => c[0]), ['disable']);
  p = fake();
  assert.strictEqual(await N.hallenSync({ enabled: true, firms: firmsA, clockedIn: { f1: true }, texts }, p), 'on');
  assert.deepStrictEqual(p.calls.map(c => c[0]), ['setPlaces', 'setState']);
  assert.deepStrictEqual(p.calls[0][1], { places: L.hallenPlaces(firmsA) });
  assert.deepStrictEqual(p.calls[1][1], { clockedIn: { f1: true }, texts });
  console.log('Alle Tests grün');
})().catch(e => { console.error(e); process.exit(1); });
