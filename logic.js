// Reine Rechenlogik ohne Firebase. Läuft im Browser und in test.js (node test.js).
// Ein Stempel: { type: 'start' | 'pause' | 'weiter' | 'ende', at: ms, deleted?: true }

const NAMES = { start: 'Start', pause: 'Pause', weiter: 'Weiter', ende: 'Feierabend' };
const STALE_MS = 16 * 3600e3;   // länger offen = Feierabend vermutlich vergessen

// Stempel → Schichten [{ start, end, pauses: [{ s, e }], stamps, pause, work, running, unclosed, stale, pauschal }]
// pauschal: feste Pause in Minuten (Firmeneinstellung), wird beim Feierabend abgezogen; eine längere gestempelte Pause zählt stattdessen
function shifts(stamps, now = Date.now(), pauschal = 0) {
  const list = stamps.filter(s => !s.deleted).sort((a, b) => a.at - b.at);
  const out = [];
  let cur = null;
  const close = (t, unclosed) => {
    const p = cur.pauses[cur.pauses.length - 1];
    if (p && p.e == null) p.e = t;
    cur.end = t; cur.unclosed = unclosed; out.push(cur); cur = null;
  };
  for (const s of list) {
    if (s.type === 'start') {
      if (cur) close(cur.stamps[cur.stamps.length - 1].at, true);   // neuer Start ohne Feierabend davor
      cur = { start: s.at, end: null, pauses: [], stamps: [s], unclosed: false, running: false };
      continue;
    }
    if (!cur) continue;   // Pause/Weiter/Feierabend ohne Start zählt nicht, bleibt in der Stempelliste sichtbar
    cur.stamps.push(s);
    const p = cur.pauses[cur.pauses.length - 1], pausing = p && p.e == null;
    if (s.type === 'pause' && !pausing) cur.pauses.push({ s: s.at, e: null });
    else if (s.type === 'weiter' && pausing) p.e = s.at;
    else if (s.type === 'ende') close(s.at, false);
  }
  if (cur) { cur.running = true; out.push(cur); }
  for (const sh of out) {
    const end = sh.end ?? now;
    sh.pause = sh.pauses.reduce((n, p) => n + Math.max(0, (p.e ?? end) - p.s), 0);   // nie negativ, auch bei schief gehender Handyuhr
    // laufende Schicht: Uhr zählt die echte Zeit, sonst stünde sie die erste halbe Stunde auf 0
    if (pauschal > 0 && !sh.running && pauschal * 60e3 > sh.pause) { sh.pause = pauschal * 60e3; sh.pauschal = true; }
    sh.work = Math.max(0, end - sh.start - sh.pause);
    sh.stale = sh.running && now - sh.start > STALE_MS;
  }
  return out;
}

// Aktueller Zustand: 'aus' | 'arbeit' | 'pause'
function current(stamps, now = Date.now(), pauschal = 0) {
  const sh = shifts(stamps, now, pauschal), last = sh[sh.length - 1];
  if (!last || !last.running) return { state: 'aus', shift: null };
  const p = last.pauses[last.pauses.length - 1];
  return { state: p && p.e == null ? 'pause' : 'arbeit', shift: last };
}

function dayStart(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }

// Gesetzliche Feiertage, gleiche Liste für Rheinland-Pfalz (Heldenwerker) und NRW (Gymstar).
// shortcut: andere Bundesländer weichen ab (z. B. Reformationstag), bei einer Firma dort pro Firma einstellbar machen
const FT_CACHE = {};
function feiertage(y) {
  if (FT_CACHE[y]) return FT_CACHE[y];
  // Ostersonntag nach Meeus/Jones/Butcher
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const om = Math.floor((h + l - 7 * m + 114) / 31), od = (h + l - 7 * m + 114) % 31 + 1;
  const ostern = (n) => new Date(y, om - 1, od + n).getTime();
  const fest = (mo, da) => new Date(y, mo - 1, da).getTime();
  return FT_CACHE[y] = {
    [fest(1, 1)]: 'Neujahr', [ostern(-2)]: 'Karfreitag', [ostern(1)]: 'Ostermontag', [fest(5, 1)]: 'Tag der Arbeit',
    [ostern(39)]: 'Christi Himmelfahrt', [ostern(50)]: 'Pfingstmontag', [ostern(60)]: 'Fronleichnam',
    [fest(10, 3)]: 'Tag der Deutschen Einheit', [fest(11, 1)]: 'Allerheiligen', [fest(12, 25)]: '1. Weihnachtstag', [fest(12, 26)]: '2. Weihnachtstag',
  };
}
const feiertag = t => feiertage(new Date(t).getFullYear())[dayStart(t)] || null;

// Zeitraum 'tag' | 'woche' (Mo bis So) | 'monat', der t enthält
function range(kind, t) {
  const d = new Date(dayStart(t));
  if (kind === 'woche') d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  if (kind === 'monat') d.setDate(1);
  const e = new Date(d);
  if (kind === 'tag') e.setDate(e.getDate() + 1);
  else if (kind === 'woche') e.setDate(e.getDate() + 7);
  else e.setMonth(e.getMonth() + 1);
  return { from: d.getTime(), to: e.getTime() };
}
function moveRange(kind, t, n) {
  const d = new Date(range(kind, t).from);
  if (kind === 'tag') d.setDate(d.getDate() + n);
  else if (kind === 'woche') d.setDate(d.getDate() + 7 * n);
  else d.setMonth(d.getMonth() + n);
  return d.getTime();
}
function kw(t) {   // ISO-Kalenderwoche
  const d = new Date(dayStart(t));
  d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7);
  const w1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d - w1) / 864e5 - 3 + (w1.getDay() + 6) % 7) / 7);
}

function meters(a, b) {   // Luftlinie in Metern
  const R = 6371000, r = x => x * Math.PI / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// Tageskarte: Stempel mit Standort zeitlich sortiert, nahe beieinander (≤ near m) landen auf einem Punkt
function mapGroups(stamps, near = 50) {
  const groups = [];
  for (const s of stamps.filter(s => s.loc && !s.deleted).sort((a, b) => a.at - b.at)) {
    const g = groups.find(g => meters(g, s.loc) <= near);
    if (g) g.items.push(s); else groups.push({ lat: s.loc.lat, lng: s.loc.lng, items: [s] });
  }
  return groups;
}
// Nächster Stempelort zu loc { lat, lng, acc }. ok = im Radius; GPS-Ungenauigkeit wird bis 100 m verziehen.
function placeCheck(loc, places) {
  let best = null;
  for (const p of places || []) {
    const d = meters(loc, p);
    if (!best || d - p.r < best.dist - best.place.r) best = { place: p, dist: Math.round(d) };
  }
  if (best) best.ok = best.dist <= best.place.r + Math.min(loc.acc || 0, 100);
  return best;
}

// Stempelorte eines Mitarbeiters: Orte ohne Zuweisung (uids) gelten für alle.
// Ist er keinem Ort zugewiesen, gelten alle Orte, damit niemand aus Versehen überall stempeln kann.
function myPlaces(places, uid) {
  const all = places || [], mine = all.filter(p => !p.uids?.length || p.uids.includes(uid));
  return mine.length ? mine : all;
}

// Hallenwecker: die eigenen Stempelorte aller Firmen als Geofences, Radius mindestens 100 m (Systemgrenze für verlässliche Meldungen)
function hallenPlaces(firms, uid) {
  return firms.flatMap(f => {
    const mine = myPlaces(f.places, uid);
    return (f.places || []).flatMap((p, i) => mine.includes(p) ? [{ id: f.id + ':' + i, firmId: f.id, firmName: f.name, name: p.name, lat: p.lat, lng: p.lng, r: Math.max(p.r || 0, 100) }] : []);
  });
}

// Urlaub/Krank { kind, from, to (ms, jeweils Tagesanfang), deleted? } → einzelne Arbeitstage Mo–Fr im Bereich [from, to)
const ABS = { urlaub: 'Urlaub', krank: 'Krank' };
function absenceDays(abs, from, to) {
  const out = [];
  for (const a of abs) {
    if (a.deleted) continue;
    for (let t = dayStart(Math.max(a.from, from)); t <= a.to && t < to; t = dayStart(t + 36 * 3600e3)) {   // +36 h, dann Tagesanfang: sicher über Zeitumstellung
      const wd = new Date(t).getDay();
      if (wd !== 0 && wd !== 6 && !feiertag(t)) out.push({ t, kind: a.kind, id: a.id });   // Feiertag kostet keinen Urlaubstag
    }
  }
  return out.sort((x, y) => x.t - y.t);
}
const days = n => n === 1 ? '1 Tag' : n + ' Tage';
// „Urlaub 3 Tage · Krank 1 Tag“
const absSummary = ad => Object.keys(ABS).map(k => [k, ad.filter(d => d.kind === k).length]).filter(([, n]) => n).map(([k, n]) => `${ABS[k]} ${days(n)}`).join(' · ');

// Prüfung für den Chef: Was ist im Zeitraum [from, to) auffällig?
// bad (rot): gelöscht oder Arbeitstag Mo–Fr ganz ohne Stempel (Urlaub/Krank, heute und Tage vor dem Beitritt zählen nicht)
// warn (orange): nachgetragen, geändert, Feierabend fehlt, ohne Standort oder außerhalb des Stempelorts gestempelt
const LEVEL = { ok: 0, warn: 1, bad: 2 };
// Chefs stempeln überall, Mitarbeiter nur mit Freigabe des Chefs (members.anywhere), sonst nur an den Stempelorten
const mayStampAnywhere = m => !!m && (m.role === 'chef' || m.anywhere === true);

// anywhere: Person darf überall stempeln, dann ist "außerhalb" kein Prüfpunkt
function review(stamps, abs, from, to, { now = Date.now(), joined = 0, anywhere = false } = {}) {
  const items = [], inR = t => t >= from && t < to;
  for (const s of stamps) {
    // auch ältere Stempel, die im Zeitraum geändert oder gelöscht wurden
    if (!inR(s.at) && !(s.editedAt && inR(s.editedAt))) continue;
    if (s.deleted) { items.push({ t: s.at, level: 'bad', kind: 'deleted', s }); continue; }
    if (s.manual) items.push({ t: s.at, level: 'warn', kind: 'manual', s });
    else {
      if (s.edited) items.push({ t: s.at, level: 'warn', kind: 'edited', s });
      if (!s.loc) items.push({ t: s.at, level: 'warn', kind: 'noloc', s });
      else if (!anywhere && s.dist != null && !s.place) items.push({ t: s.at, level: 'warn', kind: 'outside', s });
    }
  }
  for (const sh of shifts(stamps, now)) if (inR(sh.start) && (sh.unclosed || sh.stale)) items.push({ t: sh.start, level: 'warn', kind: 'unclosed' });
  const absent = new Set(absenceDays(abs, from, to).map(d => d.t));
  const worked = new Set(stamps.filter(s => !s.deleted).map(s => dayStart(s.at)));
  const today = dayStart(now);
  for (let d = Math.max(from, joined ? dayStart(joined) : 0); d < to && d < today; d = dayStart(d + 36 * 3600e3)) {
    const wd = new Date(d).getDay();
    if (wd !== 0 && wd !== 6 && !feiertag(d) && !absent.has(d) && !worked.has(d)) items.push({ t: d, level: 'bad', kind: 'missing' });
  }
  items.sort((a, b) => a.t - b.t);
  return { level: items.reduce((m, i) => LEVEL[i.level] > LEVEL[m] ? i.level : m, 'ok'), items };
}

// Übersicht für Chefs: Stand heute pro Mitarbeiter
// 'da' (eingestempelt, since, pause), 'feierabend' (heute schon fertig, since/until), 'urlaub', 'krank', 'fehlt' (Werktag ohne alles), 'frei' (Wochenende oder noch nicht dabei)
function todayStatus(members, stamps, abs, now = Date.now(), pauschal = 0) {
  const t0 = dayStart(now), wd = new Date(now).getDay();
  return members.map(m => {
    const mine = stamps.filter(s => s.uid === m.uid);
    const { state, shift } = current(mine, now, pauschal);
    if (state !== 'aus') return { uid: m.uid, state: 'da', since: shift.start, pause: state === 'pause' };
    const done = shifts(mine, now, pauschal).filter(s => s.start >= t0 && s.start < now);
    if (done.length) return { uid: m.uid, state: 'feierabend', since: done[0].start, until: done[done.length - 1].end };
    if (feiertag(now)) return { uid: m.uid, state: 'feiertag', name: feiertag(now) };
    const ab = absenceDays(abs.filter(a => a.uid === m.uid), t0, range('tag', now).to)[0];
    if (ab) return { uid: m.uid, state: ab.kind };
    const frei = wd === 0 || wd === 6 || (m.joined && dayStart(m.joined) > t0);
    return { uid: m.uid, state: frei ? 'frei' : 'fehlt' };
  });
}

// Statistik eines Zeitraums pro Mitarbeiter und für das Team: Stunden, Arbeitstage, Ø Beginn (Minuten ab Mitternacht),
// Urlaub/Krank (Werktage), Tage über 10 h (gesetzliche Grenze), Auffälligkeiten aus review()
function teamStats(members, stamps, abs, from, to, { now = Date.now(), pauschal = 0 } = {}) {
  const rows = members.map(m => {
    const mine = stamps.filter(s => s.uid === m.uid), myAbs = abs.filter(a => a.uid === m.uid);
    const perDay = new Map();
    for (const s of shifts(mine, now, pauschal)) {
      if (s.start < from || s.start >= to) continue;
      const k = dayStart(s.start), d = perDay.get(k) || { work: 0, start: s.start };
      d.work += s.work; d.start = Math.min(d.start, s.start); perDay.set(k, d);
    }
    const tage = [...perDay.values()], starts = tage.map(d => { const x = new Date(d.start); return x.getHours() * 60 + x.getMinutes(); });
    const ad = absenceDays(myAbs, from, to);
    const rv = review(mine, myAbs, from, to, { now, joined: m.joined || 0, anywhere: mayStampAnywhere(m) });
    return {
      uid: m.uid, work: tage.reduce((n, d) => n + d.work, 0), days: tage.length,
      avgStart: starts.length ? Math.round(starts.reduce((a, b) => a + b, 0) / starts.length) : null,
      urlaub: ad.filter(d => d.kind === 'urlaub').length, krank: ad.filter(d => d.kind === 'krank').length,
      over10: tage.filter(d => d.work > 10 * 3600e3).length, issues: rv.items.length, level: rv.level,
    };
  });
  const sum = k => rows.reduce((n, r) => n + r[k], 0), work = sum('work'), days = sum('days');
  return { rows, total: { work, days, avgPerDay: days ? Math.round(work / days) : 0, urlaub: sum('urlaub'), krank: sum('krank'), over10: sum('over10'), issues: sum('issues') } };
}

// ---------- Gymstar-Abrechnung (Monatsabschluss am 26.) ----------
// Zeitraum, der t enthält: 27. des Vormonats bis einschließlich 26.; key = Monat, in dem er endet. n verschiebt um Zeiträume.
function abrPeriode(t, n = 0) {
  const d = new Date(t), m = d.getMonth() + (d.getDate() > 26 ? 1 : 0) + n;
  const to = new Date(d.getFullYear(), m, 27), from = new Date(d.getFullYear(), m - 1, 27);
  return { key: `${to.getFullYear()}-${String(to.getMonth() + 1).padStart(2, '0')}`, from: from.getTime(), to: to.getTime() };
}
// Beträge auf 2 Nachkommastellen, ohne Gleitkomma-Ausreißer (1,005 → 1,01)
const r2 = x => Math.sign(x) * Math.round(Math.abs(x) * 100 + 1e-7) / 100;
const BONUS = { vertrag: 15, google: 20, pt: 10, kursZiel: 30 };
// Eine Person, ein Zeitraum. Stunden in Dezimalstunden, Beträge in €. grenze 0 = ohne Entgeltgrenze.
// Boni werden immer voll ausgewiesen, der Rest bis zur Grenze als Stunden; was nicht reinpasst, geht aufs Überstundenkonto.
function abrechnung({ lohn = 0, hReg = 0, vertraege = 0, google = 0, pt = 0, kursH = 0, uebVor = 0, grenze = 603 }) {
  const bonus = { vertraege: r2(vertraege * BONUS.vertrag), google: r2(google * BONUS.google), pt: r2(pt * BONUS.pt), kurs: r2(kursH * Math.max(0, BONUS.kursZiel - lohn)) };
  bonus.gesamt = r2(bonus.vertraege + bonus.google + bonus.pt + bonus.kurs);
  hReg = r2(hReg); uebVor = r2(uebVor);
  const hinweise = [], B = bonus.gesamt;
  if (!(lohn > 0)) return { bonus, hReg, hVerg: 0, regellohn: 0, gesamt: B, uebVor, uebDelta: 0, uebNeu: uebVor, hinweise: ['ohneLohn'] };
  let hVerg = hReg;
  if (grenze > 0) {
    let hMax = r2(Math.max(0, grenze - B) / lohn);
    while (hMax > 0 && r2(B + r2(hMax * lohn)) > grenze + 0.03) hMax = r2(hMax - 0.01);   // Toleranz 3 Cent
    hVerg = Math.min(hMax, r2(hReg + Math.max(0, uebVor)));
    if (B > grenze) hinweise.push('bonusUeberGrenze');
  }
  const regellohn = r2(hVerg * lohn), uebDelta = r2(hReg - hVerg);
  return { bonus, hReg, hVerg, regellohn, gesamt: r2(regellohn + B), uebVor, uebDelta, uebNeu: r2(uebVor + uebDelta), hinweise };
}

// Reguläre Stunden aus der App: gestempelte Arbeit (Schichtbeginn im Zeitraum) und Urlaub/Krank (Werktage × Stunden pro Tag)
function abrStunden(stamps, abs, from, to, tagSoll = 0, pauschal = 0, now = Date.now()) {
  const app = shifts(stamps, now, pauschal).filter(s => s.start >= from && s.start < to).reduce((n, s) => n + s.work, 0) / 36e5;
  const ad = absenceDays(abs, from, to), u = ad.filter(d => d.kind === 'urlaub').length, k = ad.filter(d => d.kind === 'krank').length;
  return { app: r2(app), urlaubTage: u, krankTage: k, urlaub: r2(u * tagSoll), krank: r2(k * tagSoll) };
}

// Lexware/Excel: Dezimalstunden mit Komma, Felder mit ; oder " in Anführungszeichen
const hours = ms => (Math.round(ms / 36e3) / 100).toFixed(2).replace('.', ',');
const csvCell = v => /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
const csvLine = cells => cells.map(csvCell).join(';');

const pad = n => String(n).padStart(2, '0');
const hm = ms => { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)}:${pad(m % 60)} h`; };
const timer = ms => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
const clock = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const dist = m => m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;

if (typeof module !== 'undefined') module.exports = { abrStunden, abrPeriode, abrechnung, r2, BONUS, NAMES, ABS, shifts, current, dayStart, range, moveRange, kw, meters, placeCheck, mapGroups, myPlaces, hallenPlaces, mayStampAnywhere, todayStatus, teamStats, feiertage, feiertag, absenceDays, absSummary, review, hours, csvLine, hm, timer, dist };
