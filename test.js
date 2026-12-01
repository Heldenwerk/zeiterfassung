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

console.log('Alle Tests grün');
