'use strict';
// Oberfläche + Firebase. Rechenlogik steckt in logic.js, Zugriffsrechte in firestore.rules.

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem('zeit-' + k); localStorage.setItem('zeit-' + k, v); } catch { return null; } };
const TS = () => firebase.firestore.FieldValue.serverTimestamp();
const fromMs = ms => firebase.firestore.Timestamp.fromMillis(ms);
const day = t => new Date(t).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
const dateTime = t => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const localInput = t => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const mapUrl = l => `https://maps.google.com/?q=${l.lat},${l.lng}`;

let auth, db, me = null, firms = [], firm = null, stamps = [], team = [], teamStamps = [], other = null;
let tab = 'stempeln', view = { kind: 'tag', t: Date.now() }, busy = false, subs = [], locState = 'granted';

// ---------- Start ----------
// iOS ignoriert user-scalable=no, darum Zwei-Finger-Zoom der Seite hier abfangen (die Karte zoomt über eigene Touch-Events weiter)
document.addEventListener('gesturestart', e => e.preventDefault());
function boot() {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg) { $('#app').innerHTML = '<div class="login"><h1>Zeiterfassung</h1><p class="muted">Firebase ist noch nicht verbunden. Die Zugangsdaten gehören in firebase-config.js.</p></div>'; return; }
  firebase.initializeApp(cfg);
  auth = firebase.auth(); db = firebase.firestore();
  auth.getRedirectResult().catch(authError);
  auth.onAuthStateChanged(u => { me = u; stop(); firm = null; u ? loadFirms() : renderLogin(); });
  setInterval(tick, 1000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

function stop() {
  subs.forEach(f => f()); subs = [];
  if (other) { other.unsub(); other = null; }
  stamps = []; team = []; teamStamps = [];
  $('.tabs').hidden = true;
}

// ---------- Anmeldung ----------
const AUTH_MSG = {
  'auth/invalid-email': 'Die E-Mail-Adresse stimmt nicht.',
  'auth/invalid-credential': 'E-Mail oder Passwort falsch.', 'auth/wrong-password': 'E-Mail oder Passwort falsch.', 'auth/user-not-found': 'E-Mail oder Passwort falsch.',
  'auth/email-already-in-use': 'Mit dieser E-Mail gibt es schon ein Konto. Melde dich an.',
  'auth/weak-password': 'Das Passwort braucht mindestens 6 Zeichen.',
  'auth/too-many-requests': 'Zu viele Versuche. Bitte kurz warten.', 'auth/network-request-failed': 'Keine Internetverbindung.',
  'auth/account-exists-with-different-credential': 'Diese E-Mail ist schon anders angemeldet. Nimm den Weg, mit dem du dich zuerst angemeldet hast.',
};
function authError(e) {
  if (!e || ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) return;
  const msg = AUTH_MSG[e.code] || 'Anmeldung fehlgeschlagen: ' + (e.message || e);
  if ($('#lerr')) $('#lerr').textContent = msg; else toast(msg, true);
}

function renderLogin(mode = 'login') {
  const neu = mode === 'neu';
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  $('#app').innerHTML = `<div class="login">
    <img src="icon-192.png" alt="" width="72" height="72" class="logo">
    <h1>Zeiterfassung</h1>
    <p class="muted">Heldenwerker · Gymstar</p>
    <button class="btn google" onclick="oauth('google')">Mit Google anmelden</button>
    ${window.APPLE_LOGIN ? `<button class="btn apple" onclick="oauth('apple')">Mit Apple anmelden</button>` : ''}
    <div class="or">oder mit E-Mail</div>
    ${neu ? '<input id="lname" placeholder="Vor- und Nachname" autocomplete="name">' : ''}
    <input id="lmail" type="email" placeholder="E-Mail" autocomplete="email">
    <input id="lpass" type="password" placeholder="Passwort" autocomplete="${neu ? 'new-password' : 'current-password'}">
    <p id="lerr" class="err" role="alert"></p>
    <button class="btn primary" onclick="${neu ? 'signup()' : 'login()'}">${neu ? 'Konto anlegen' : 'Anmelden'}</button>
    <button class="link" onclick="renderLogin('${neu ? 'login' : 'neu'}')">${neu ? 'Ich habe schon ein Konto' : 'Neu hier? Konto anlegen'}</button>
    ${neu ? '' : '<button class="link" onclick="resetPw()">Passwort vergessen</button>'}
    ${standalone ? '' : '<p class="hint">Tipp: Am iPhone in Safari auf Teilen und „Zum Home-Bildschirm“ tippen. Am Android im Chrome-Menü „App installieren“. Dann startet die Zeiterfassung wie eine App.</p>'}
  </div>`;
}
async function oauth(kind) {
  const p = kind === 'apple' ? new firebase.auth.OAuthProvider('apple.com') : new firebase.auth.GoogleAuthProvider();
  if (kind === 'apple') { p.addScope('email'); p.addScope('name'); } else p.setCustomParameters({ prompt: 'select_account' });
  try { await auth.signInWithPopup(p); }
  catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) return auth.signInWithRedirect(p);
    authError(e);
  }
}
const loginVals = () => ({ mail: $('#lmail').value.trim(), pass: $('#lpass').value });
function login() { const l = loginVals(); auth.signInWithEmailAndPassword(l.mail, l.pass).catch(authError); }
async function signup() {
  const name = $('#lname').value.trim(), l = loginVals();
  if (!name) return authError({ message: 'Bitte deinen Namen eintragen.' });
  try {
    const r = await auth.createUserWithEmailAndPassword(l.mail, l.pass);
    await r.user.updateProfile({ displayName: name });
    r.user.sendEmailVerification().catch(() => {});
  } catch (e) { authError(e); }
}
function resetPw() {
  const mail = $('#lmail').value.trim();
  if (!mail) return authError({ message: 'Trag oben deine E-Mail ein, dann schicken wir dir einen Link.' });
  auth.sendPasswordResetEmail(mail).then(() => { $('#lerr').textContent = ''; toast('Link zum Zurücksetzen ist unterwegs an ' + mail); }).catch(authError);
}
function logout() { if (confirm('Abmelden?')) auth.signOut(); }
const myName = () => firm?.me?.name || me.displayName || (me.email || '').split('@')[0] || 'Ohne Namen';

// ---------- Firma laden / beitreten / anlegen ----------
async function loadFirms(pick) {
  $('#app').innerHTML = '<div class="login muted">Lädt …</div>';
  try {
    const u = await db.doc('users/' + me.uid).get();
    if (!u.exists) await db.doc('users/' + me.uid).set({ name: myName() }, { merge: true });
    const ids = u.data()?.firms || [];
    firms = (await Promise.all(ids.map(async id => {
      try {   // nach dem Entfernen aus einer Firma schlägt das Lesen fehl, die Firma fällt dann einfach raus
        const [f, m] = await Promise.all([db.doc('firms/' + id).get(), db.doc(`firms/${id}/members/${me.uid}`).get()]);
        return f.exists && m.exists ? { id, ...f.data(), me: m.data() } : null;
      } catch { return null; }
    }))).filter(Boolean);
  } catch (e) { return fail(e); }
  if (!firms.length) { $('#app').innerHTML = `<div class="login">${joinForm(true)}</div>`; return; }
  useFirm(pick || ls('firm') || firms[0].id);
}

function useFirm(id) {
  stop(); closeSheet();
  firm = firms.find(f => f.id === id) || firms[0];
  ls('firm', firm.id);
  const F = db.collection('firms').doc(firm.id);
  subs.push(F.onSnapshot(s => { if (s.exists) { Object.assign(firm, s.data()); render(); } }, fail));
  subs.push(F.collection('stamps').where('uid', '==', me.uid).onSnapshot(s => { stamps = s.docs.map(toStamp); render(); }, fail));
  if (chef()) {
    subs.push(F.collection('members').onSnapshot(s => { team = s.docs.map(d => ({ uid: d.id, ...d.data() })); render(); }, fail));
    subs.push(F.collection('stamps').where('at', '>=', fromMs(Date.now() - 36 * 3600e3)).onSnapshot(s => { teamStamps = s.docs.map(toStamp); render(); }, fail));
  }
  if (tab === 'team' && !chef()) tab = 'stempeln';
  checkLocPermission();
  render();
}
const chef = () => firm?.me?.role === 'chef';

function toStamp(d) {
  const x = d.data({ serverTimestamps: 'estimate' });
  return { ...x, id: d.id, raw: { at: x.at, origAt: x.origAt ?? null }, at: x.at ? x.at.toMillis() : Date.now(), origAt: x.origAt ? x.origAt.toMillis() : null };
}

function joinForm(first) {
  return `<h1>Firma beitreten</h1>
    <p class="muted">Den Code bekommst du von deinem Chef.</p>
    <input id="jcode" class="codein" maxlength="6" autocapitalize="characters" autocomplete="off" placeholder="CODE" aria-label="Firmen-Code">
    <button class="btn primary" onclick="join()">Beitreten</button>
    <p id="jerr" class="err" role="alert"></p>
    <details><summary>Ich bin Chef und lege eine Firma an</summary>
      <input id="fname" placeholder="Firmenname, z. B. Heldenwerker GmbH" aria-label="Firmenname">
      <button class="btn" onclick="createFirm()">Firma anlegen</button>
    </details>
    ${first ? '<button class="link" onclick="auth.signOut()">Abmelden</button>' : ''}`;
}
const jerr = m => { $('#jerr').textContent = m; };

async function join() {
  const code = $('#jcode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) return jerr('Der Code hat 6 Zeichen.');
  try {
    const c = await db.doc('codes/' + code).get();
    if (!c.exists) return jerr('Diesen Code gibt es nicht. Frag deinen Chef nach dem aktuellen Code.');
    const f = c.data().firm;
    if (firms.some(x => x.id === f)) return jerr('Du bist schon in dieser Firma.');
    const b = db.batch();
    b.set(db.doc(`firms/${f}/members/${me.uid}`), { name: me.displayName || myName(), email: me.email || '', role: 'team', code, joined: TS() });
    b.set(db.doc('users/' + me.uid), { firms: firebase.firestore.FieldValue.arrayUnion(f) }, { merge: true });
    await b.commit();
    loadFirms(f);
  } catch (e) { jerr(e.code === 'permission-denied' ? 'Der Code ist nicht mehr gültig.' : e.message); }
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
async function freeCode() {
  for (;;) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => CODE_CHARS[b % CODE_CHARS.length]).join('');
    if (!(await db.doc('codes/' + code).get()).exists) return code;
  }
}

async function createFirm() {
  const name = $('#fname').value.trim();
  if (!name) return jerr('Bitte einen Firmennamen eintragen.');
  try {
    if (!me.emailVerified) {
      await me.reload(); await me.getIdToken(true);
      if (!auth.currentUser.emailVerified) { auth.currentUser.sendEmailVerification().catch(() => {}); return jerr('Bitte bestätige zuerst deine E-Mail. Wir haben dir einen Link geschickt.'); }
    }
    const ref = db.collection('firms').doc(), code = await freeCode(), b = db.batch();
    b.set(ref, { name, code, places: [], createdBy: me.uid });
    b.set(ref.collection('members').doc(me.uid), { name: me.displayName || myName(), email: me.email || '', role: 'chef', code, joined: TS() });
    b.set(db.doc('codes/' + code), { firm: ref.id });
    b.set(db.doc('users/' + me.uid), { firms: firebase.firestore.FieldValue.arrayUnion(ref.id) }, { merge: true });
    await b.commit();
    // Neu laden statt loadFirms: direkt nach der E-Mail-Bestätigung (frisches Token) lieferte das Nachlesen live keine Firma (01.12.)
    ls('firm', ref.id); location.reload();
  } catch (e) { jerr(e.message); }
}

// ---------- Rahmen ----------
function setTab(t) {
  if (other && t !== 'team') closeMember(true);
  if (t === 'zeiten' && tab !== 'zeiten') view = { kind: 'tag', t: Date.now() };
  tab = t; render(); $('#app').scrollTop = 0;
}
function render() {
  if (!firm) return;
  const tabs = $('.tabs');
  tabs.hidden = false;
  tabs.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'); });
  tabs.querySelector('[data-tab=team]').hidden = !chef();
  $('#app').innerHTML = tab === 'stempeln' ? stempelnHtml() : tab === 'zeiten' ? zeitenHtml(stamps) : tab === 'team' ? teamHtml() : kontoHtml();
  if ($('#daymap')) drawDayMap(dayMap);
}

// ---------- Tageskarte: nur die Stempelpunkte, keine Ortung dazwischen ----------
let dayMap = [], leaflet = null;
const loadLeaflet = () => leaflet ||= new Promise((ok, no) => {
  const base = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
  document.head.insertAdjacentHTML('beforeend', `<link rel="stylesheet" href="${base}leaflet.min.css">`);
  const s = document.createElement('script');
  s.src = base + 'leaflet.min.js'; s.onload = ok; s.onerror = () => { leaflet = null; no(); };
  document.head.append(s);
});
async function drawDayMap(groups) {
  try { await loadLeaflet(); } catch { $('#daymap')?.remove(); return; }
  const el = $('#daymap');
  if (!el || el._map) return;
  // Am Handy nur mit zwei Fingern zoomen/schieben, sonst bleibt man beim Scrollen in der Karte hängen
  const map = el._map = L.map(el, { zoomControl: false, dragging: !L.Browser.mobile, tap: false });
  // shortcut: freie OSM-Kacheln (Fair Use, reicht für zwei kleine Firmen); bei viel Last eigenen Kachel-Anbieter mit Schlüssel nehmen
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  const ll = groups.map(g => [g.lat, g.lng]);
  // Weg in zeitlicher Reihenfolge (Luftlinie zwischen den Stempeln, nicht die echte Strecke)
  const path = groups.flatMap(g => g.items.map(s => ({ s, p: [g.lat, g.lng] }))).sort((a, b) => a.s.at - b.s.at).map(x => x.p);
  if (ll.length > 1) L.polyline(path, { color: '#0a84ff', weight: 3, opacity: .7, dashArray: '6 8' }).addTo(map);
  groups.forEach((g, i) => L.marker(ll[i], { icon: L.divIcon({ className: 'pin', iconSize: [0, 0], html: `<span class="${g.items[0].type}">${g.items.map(s => clock(s.at)).join(' · ')}</span>` }) })
    .bindPopup(g.items.map(s => `<b>${clock(s.at)}</b> ${NAMES[s.type]}${s.place ? ' · ' + esc(s.place) : ''}`).join('<br>') + `<br><a href="${mapUrl(g)}" target="_blank" rel="noopener">In Google Maps öffnen</a>`).addTo(map));
  map.fitBounds(ll, { padding: [40, 40], maxZoom: 16 });
}
function tick() {
  const el = tab === 'stempeln' && $('#timer');
  if (!el) return;
  const { shift } = current(stamps);
  el.textContent = timer(shift ? shift.work : 0);
}
function openSheet(html) { $('#sheet .card').innerHTML = html + '<button class="link" onclick="closeSheet()">Abbrechen</button>'; $('#sheet').hidden = false; }
function closeSheet() { $('#sheet').hidden = true; }
function toast(msg, bad) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.className = ''; }, bad ? 6000 : 3500);
}
function fail(e) { console.error(e); toast(e.code === 'permission-denied' ? 'Dafür fehlt dir die Berechtigung.' : (e.message || String(e)), true); }

// ---------- Standort ----------
const locate = () => new Promise((ok, no) => {
  if (!navigator.geolocation) return no({ code: 2 });
  navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }), no,
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
});
const locErr = e => e.code === 1
  ? 'Standort ist nicht erlaubt. iPhone: Einstellungen → Datenschutz → Ortungsdienste → Safari-Websites → „Beim Verwenden“. Android: Chrome → Website-Einstellungen → Standort.'
  : 'Standort nicht gefunden. Geh kurz ins Freie oder versuch es gleich nochmal.';
async function checkLocPermission() {
  try { const p = await navigator.permissions.query({ name: 'geolocation' }); locState = p.state; p.onchange = () => { locState = p.state; render(); }; }
  catch { locState = ls('locok') ? 'granted' : 'prompt'; }
  render();
}
async function allowLoc() {
  try { await locate(); ls('locok', '1'); locState = 'granted'; toast('Standort ist erlaubt'); }
  catch (e) { locState = 'denied'; toast(locErr(e), true); }
  render();
}
async function testLoc() {
  toast('Suche Standort …');
  try {
    const loc = await locate(), chk = placeCheck(loc, firm.places);
    toast(`Standort gefunden (± ${loc.acc} m)` + (chk ? `. ${chk.place.name}: ${dist(chk.dist)} entfernt, ${chk.ok ? 'Stempeln möglich' : 'zu weit weg'}` : ''), chk && !chk.ok);
  } catch (e) { toast(locErr(e), true); }
}

// ---------- Stempeln ----------
async function stamp(type) {
  if (busy) return;
  if (!navigator.onLine) return toast('Keine Internetverbindung. Stempeln geht nur online, damit die Uhrzeit stimmt.', true);
  busy = true; document.querySelectorAll('.big').forEach(b => { b.disabled = true; });
  try {
    // Start und Feierabend nur mit Standort, damit der Chef den Ort immer sieht; Stempelorte prüfen nur, wenn welche eingetragen sind
    const places = firm.places || [], strict = type === 'start' || type === 'ende';
    let loc = null;
    try { loc = await locate(); } catch (e) { if (strict) throw new Error(locErr(e)); }
    const chk = loc && placeCheck(loc, places);
    if (strict && chk && !chk.ok) throw new Error(`Du bist ${dist(chk.dist)} von ${chk.place.name} entfernt. ${NAMES[type]} geht nur vor Ort.` + (loc.acc > 100 ? ' Dein GPS ist gerade ungenau, warte kurz und versuch es nochmal.' : ''));
    // at = Serverzeit, damit niemand die Handyuhr verstellen kann (firestore.rules prüft das)
    await db.collection(`firms/${firm.id}/stamps`).add({ uid: me.uid, type, at: TS(), loc, place: chk?.ok ? chk.place.name : null, dist: chk ? chk.dist : null, edited: false });
    if (navigator.vibrate) navigator.vibrate(30);
    toast({ start: 'Eingestempelt. Gute Schicht!', pause: 'Pause gestartet', weiter: 'Weiter geht’s', ende: 'Feierabend gestempelt. Schönen Feierabend!' }[type]);
  } catch (e) { toast(e.message, true); }
  finally { busy = false; render(); }
}

function stempelnHtml() {
  const { state, shift } = current(stamps), t0 = range('tag', Date.now());
  const todays = stamps.filter(s => s.at >= t0.from && s.at < t0.to).sort((a, b) => a.at - b.at);
  const worked = shifts(stamps).filter(s => s.start >= t0.from).reduce((n, s) => n + s.work, 0);
  const places = firm.places || [];
  const pause = shift && shift.pauses[shift.pauses.length - 1];
  const sub = state === 'pause' ? 'Pause seit ' + clock(pause.s) : state === 'arbeit' ? 'seit ' + clock(shift.start) + ' Uhr' : 'Heute gearbeitet: ' + hm(worked);
  const btns = state === 'aus'
    ? `<button class="big go" onclick="stamp('start')">Start</button>`
    : `<div class="row2"><button class="big stop" onclick="stamp('ende')">Feierabend</button>${state === 'pause' ? `<button class="big weiter" onclick="stamp('weiter')">Weiter</button>` : `<button class="big pause" onclick="stamp('pause')">Pause</button>`}</div>`;
  // Uhr und Knöpfe unten im Daumenbereich, Liste darüber
  return `<div class="stempeln">
    <div class="muted small">${esc(firm.name)}</div>
    <h1>Hallo ${esc(myName().split(' ')[0])}</h1>
    ${shift?.stale ? `<div class="warn">Deine Zeit läuft seit ${day(shift.start)}, ${clock(shift.start)} Uhr. Feierabend vergessen? Trag ihn unter Zeiten nach.</div>` : ''}
    ${locState !== 'granted' ? `<div class="warn">Die App braucht beim Stempeln deinen Standort.${locState === 'denied' ? ' Er ist gerade blockiert. Erlaube ihn in den Einstellungen deines Handys.' : ''}<button class="btn" onclick="allowLoc()">Standort erlauben</button></div>` : ''}
    <h2>Heute</h2>
    <div class="verlauf">${todays.length ? `<div class="list">${todays.map(stampRow).join('')}</div>` : '<p class="muted">Noch keine Stempel heute.</p>'}</div>
    <div class="dock">
      <section class="clock ${state}">
        <div class="state">${{ aus: 'Nicht eingestempelt', arbeit: 'Arbeitszeit läuft', pause: 'Pause' }[state]}</div>
        <div id="timer" class="timer" role="timer">${timer(shift ? shift.work : 0)}</div>
        <div class="muted">${sub}</div>
      </section>
      ${btns}
      ${places.length ? `<p class="hint center">Start und Feierabend nur vor Ort: ${places.map(p => esc(p.name)).join(', ')}</p>` : ''}
    </div>
  </div>`;
}

function stampRow(s) {
  const mark = s.deleted ? '<span class="tag red">gelöscht</span>'
    : s.manual ? '<span class="tag orange">nachgetragen</span>'
    : s.edited ? `<span class="tag orange">geändert${s.origAt ? ', vorher ' + clock(s.origAt) : ''}</span>` : '';
  const by = s.edited && s.editedBy && s.editedBy !== s.uid ? ' <span class="tag">vom Chef</span>' : '';
  const where = s.place ? '📍 ' + esc(s.place) : s.loc ? (s.dist != null ? '📍 außerhalb, ' + dist(s.dist) : '📍 Standort') : s.manual ? '' : '📍 ohne Standort';
  return `<div class="item ${s.deleted ? 'del' : ''}">
    <button class="itemmain" onclick="editStamp('${s.id}')"><span class="t">${clock(s.at)}</span><span class="grow"><b>${NAMES[s.type]}</b><span class="muted small">${where} ${mark}${by}${s.note ? ' · ' + esc(s.note) : ''}</span></span></button>
    ${s.loc && chef() ? `<a class="small" href="${mapUrl(s.loc)}" target="_blank" rel="noopener">Karte</a>` : ''}
  </div>`;
}

// ---------- Zeiten ----------
const KIND = { tag: 'Tag', woche: 'Woche', monat: 'Monat' };
function rangeLabel(kind, r) {
  if (kind === 'tag') return dayStart(Date.now()) === r.from ? 'Heute' : new Date(r.from).toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  if (kind === 'woche') return `KW ${kw(r.from)} · ${day(r.from)} bis ${day(r.to - 1)}`;
  return new Date(r.from).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
}
function setKind(k) { view.kind = k; render(); }
function move(n) { view.t = moveRange(view.kind, view.t, n); render(); }
function openDay(t) { view = { kind: 'tag', t }; render(); $('#app').scrollTop = 0; }

function zeitenHtml(list, who) {
  const r = range(view.kind, view.t), sh = shifts(list).filter(s => s.start >= r.from && s.start < r.to);
  const total = sh.reduce((n, s) => n + s.work, 0);
  let body;
  if (view.kind === 'tag') {
    const raw = list.filter(s => s.at >= r.from && s.at < r.to).sort((a, b) => a.at - b.at);
    const pause = sh.reduce((n, s) => n + s.pause, 0);
    dayMap = mapGroups(raw);
    body = raw.length ? `${dayMap.length ? '<div id="daymap" class="daymap" aria-label="Karte mit den Stempelorten des Tages"></div>' : ''}<div class="list">${raw.map(stampRow).join('')}</div>${pause ? `<p class="muted small">Pause gesamt: ${hm(pause)}</p>` : ''}` : '<p class="muted center">Keine Stempel an diesem Tag.</p>';
  } else {
    const days = new Map();
    for (const s of sh) { const k = dayStart(s.start); if (!days.has(k)) days.set(k, []); days.get(k).push(s); }
    body = days.size ? `<div class="list">${[...days].map(([k, ss]) => dayRow(k, ss, list)).join('')}</div>` : '<p class="muted center">Keine Zeiten in diesem Zeitraum.</p>';
  }
  const admin = who && who.uid !== me.uid ? `<h2>Mitarbeiter</h2>
    <button class="btn" onclick="toggleChef()">${who.role === 'chef' ? 'Chef-Rechte entfernen' : 'Zum Chef machen'}</button>
    <button class="btn danger" onclick="removeMember()">Aus der Firma entfernen</button>` : '';
  return `${who ? `<button class="back" onclick="closeMember()">‹ Team</button><h1>${esc(who.name)}</h1>` : '<h1>Meine Zeiten</h1>'}
    <div class="seg" role="tablist">${Object.keys(KIND).map(k => `<button role="tab" aria-selected="${view.kind === k}" class="${view.kind === k ? 'on' : ''}" onclick="setKind('${k}')">${KIND[k]}</button>`).join('')}</div>
    <div class="nav"><button onclick="move(-1)" aria-label="Zurück">‹</button><span>${rangeLabel(view.kind, r)}</span><button onclick="move(1)" aria-label="Weiter">›</button></div>
    <div class="sum"><span class="muted">Arbeitszeit</span><b>${hm(total)}</b></div>
    ${body}
    <div class="row2"><button class="btn" onclick="addSheet()">Zeit nachtragen</button><button class="btn" onclick="exportPdf()">PDF teilen</button></div>
    ${admin}`;
}
function dayRow(k, ss, list) {
  const work = ss.reduce((n, s) => n + s.work, 0), pause = ss.reduce((n, s) => n + s.pause, 0);
  const edited = list.some(x => x.edited && dayStart(x.at) === k), missing = ss.some(s => s.unclosed);
  const times = ss.map(s => `${clock(s.start)}–${s.running ? 'läuft' : s.unclosed ? '?' : clock(s.end)}`).join(', ');
  return `<button class="item" onclick="openDay(${k})"><span class="t">${day(k)}</span><span class="grow">${times}<span class="muted small">Pause ${hm(pause)}${edited ? ' <span class="tag orange">geändert</span>' : ''}${missing ? ' <span class="tag red">Feierabend fehlt</span>' : ''}</span></span><b>${hm(work)}</b></button>`;
}

// Bearbeiten: Jede Änderung setzt edited = true und behält die Originalzeit (firestore.rules erzwingt das)
const findStamp = id => [...stamps, ...(other ? other.stamps : []), ...teamStamps].find(s => s.id === id);
function editStamp(id) {
  const s = findStamp(id);
  if (!s) return;
  openSheet(`<h2>${NAMES[s.type]} bearbeiten</h2>
    ${s.origAt ? `<p class="hint">Ursprünglich gestempelt: ${dateTime(s.origAt)} Uhr</p>` : ''}
    ${s.loc ? `<p class="hint">Gestempelt ${s.place ? 'bei ' + esc(s.place) : s.dist != null ? 'außerhalb' : 'mit Standort'} (±${s.loc.acc} m) · <a href="${mapUrl(s.loc)}" target="_blank" rel="noopener">Auf der Karte</a></p>` : ''}
    <label>Art<select id="etype">${Object.keys(NAMES).map(k => `<option value="${k}" ${k === s.type ? 'selected' : ''}>${NAMES[k]}</option>`).join('')}</select></label>
    <label>Datum und Uhrzeit<input id="eat" type="datetime-local" value="${localInput(s.at)}"></label>
    <label>Grund (sieht der Chef)<input id="enote" value="${esc(s.note || '')}" placeholder="z. B. Stempeln vergessen"></label>
    <p class="hint">Jede Änderung wird markiert und ist für den Chef sichtbar.</p>
    <button class="btn primary" onclick="saveEdit('${id}')">Speichern</button>
    ${s.deleted ? `<button class="btn" onclick="saveEdit('${id}', false)">Wiederherstellen</button>` : `<button class="btn danger" onclick="saveEdit('${id}', true)">Stempel löschen</button>`}`);
}
async function saveEdit(id, del) {
  const s = findStamp(id), at = new Date($('#eat').value).getTime();
  if (!at) return toast('Bitte Datum und Uhrzeit angeben.', true);
  const type = $('#etype').value, note = $('#enote').value.trim(), sameMinute = Math.floor(at / 60000) === Math.floor(s.at / 60000);
  if (del === undefined && sameMinute && type === s.type && note === (s.note || '')) return closeSheet();
  const upd = { type, at: sameMinute ? s.raw.at : fromMs(at), note, edited: true, origAt: s.edited ? s.raw.origAt : s.raw.at, editedBy: me.uid, editedAt: TS() };
  if (del !== undefined) upd.deleted = del;
  try { await db.doc(`firms/${firm.id}/stamps/${id}`).update(upd); closeSheet(); toast(del ? 'Stempel gelöscht' : 'Gespeichert'); }
  catch (e) { fail(e); }
}

function addSheet() {
  const d = new Date(range('tag', view.kind === 'tag' ? view.t : Date.now()).from);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  openSheet(`<h2>Zeit nachtragen${other ? ' für ' + esc(other.name) : ''}</h2>
    <label>Was?<select id="mtype" onchange="manualFields()"><option value="schicht">Ganze Arbeitszeit</option>${Object.keys(NAMES).map(k => `<option value="${k}">Nur ${NAMES[k]}</option>`).join('')}</select></label>
    <label>Datum<input id="mdate" type="date" value="${date}"></label>
    <div id="mfields"></div>
    <label>Grund (sieht der Chef)<input id="mnote" placeholder="z. B. Stempeln vergessen"></label>
    <p class="hint">Nachgetragene Zeiten sind für den Chef als „nachgetragen“ markiert.</p>
    <button class="btn primary" onclick="saveManual()">Speichern</button>`);
  manualFields();
}
function manualFields() {
  $('#mfields').innerHTML = $('#mtype').value === 'schicht'
    ? `<div class="row2"><label>Von<input id="mfrom" type="time" value="07:00"></label><label>Bis<input id="mto" type="time" value="16:00"></label></div>
       <label>Pause in Minuten<input id="mpause" type="number" min="0" step="5" value="30" inputmode="numeric"></label>`
    : '<label>Uhrzeit<input id="mfrom" type="time" value="07:00"></label>';
}
async function saveManual() {
  const kind = $('#mtype').value, date = $('#mdate').value, at = t => new Date(`${date}T${t}`).getTime();
  const from = at($('#mfrom').value);
  if (!date || !from) return toast('Bitte Datum und Uhrzeit angeben.', true);
  let list = [[kind, from]];
  if (kind === 'schicht') {
    let to = at($('#mto').value);
    if (!to) return toast('Bitte das Ende angeben.', true);
    if (to <= from) to += 864e5;   // über Mitternacht
    const p = Math.max(0, +$('#mpause').value || 0) * 60000;
    if (p >= to - from) return toast('Die Pause ist länger als die Arbeitszeit.', true);
    const ps = Math.round((from + (to - from) / 2 - p / 2) / 60000) * 60000;   // Pause in die Mitte legen
    list = [['start', from], ...(p ? [['pause', ps], ['weiter', ps + p]] : []), ['ende', to]];
  }
  const note = $('#mnote').value.trim(), uid = other ? other.uid : me.uid, b = db.batch();
  for (const [type, t] of list) b.set(db.collection(`firms/${firm.id}/stamps`).doc(),
    { uid, type, at: fromMs(t), loc: null, place: null, dist: null, edited: true, manual: true, origAt: null, editedBy: me.uid, editedAt: TS(), note });
  try { await b.commit(); closeSheet(); toast('Nachgetragen'); view = { kind: 'tag', t: from }; render(); }
  catch (e) { fail(e); }
}

// ---------- PDF ----------
const placeText = s => s ? (s.place || (s.loc ? (s.dist != null ? 'außerhalb ' + dist(s.dist) : 'Standort') : s.manual ? 'nachgetragen' : '–')) : '';
async function makePdf(people, r, label, fileName) {
  if (!window.jspdf?.jsPDF) return toast('Das PDF-Modul ist nicht geladen. Öffne die App einmal mit Internet.', true);
  const doc = new jspdf.jsPDF();
  people.forEach((p, i) => {
    if (i) doc.addPage();
    const sh = shifts(p.list).filter(s => s.start >= r.from && s.start < r.to), total = sh.reduce((n, s) => n + s.work, 0);
    doc.setFontSize(16); doc.text(`Arbeitszeiten ${p.name}`, 14, 18);
    doc.setFontSize(10); doc.text(`${firm.name} · ${label}`, 14, 25);
    const body = sh.map(s => {
      const end = s.stamps.find(x => x.type === 'ende');
      const hint = [s.stamps.some(x => x.manual) ? 'nachgetragen' : s.stamps.some(x => x.edited) ? 'geändert' : '', s.unclosed ? 'Feierabend fehlt' : s.running ? 'läuft noch' : ''].filter(Boolean).join(', ');
      return [day(s.start), clock(s.start), s.running ? '' : s.unclosed ? '?' : clock(s.end), hm(s.pause), hm(s.work), placeText(s.stamps[0]) + (end ? ' / ' + placeText(end) : ''), hint];
    });
    doc.autoTable({ startY: 30, head: [['Datum', 'Beginn', 'Ende', 'Pause', 'Arbeit', 'Ort Start / Ende', 'Hinweis']], body,
      foot: [['Summe', '', '', '', hm(total), '', '']], styles: { fontSize: 9 }, headStyles: { fillColor: [30, 30, 30] }, footStyles: { fillColor: [235, 235, 235], textColor: 20 } });
    doc.setFontSize(8);
    doc.text(`Erstellt am ${dateTime(Date.now())} Uhr. „geändert“ und „nachgetragen“ = von Hand korrigiert, Original in der App einsehbar.`, 14, doc.lastAutoTable.finalY + 8);
  });
  const file = new File([doc.output('blob')], fileName, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file], title: fileName }); }
    catch (e) { if (e.name === 'AbortError') return; }   // NotAllowedError u. a. → Download
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = fileName; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const safe = s => s.replace(/[^\wäöüÄÖÜß -]/g, '').trim().replace(/\s+/g, '-');
function exportPdf() {
  const r = range(view.kind, view.t), who = other || { name: myName(), stamps }, label = rangeLabel(view.kind, r);
  makePdf([{ name: who.name, list: who.stamps }], r, label, `Arbeitszeiten-${safe(who.name)}-${safe(label)}.pdf`);
}
function exportAllSheet() {
  const d = new Date(); if (d.getDate() <= 10) d.setMonth(d.getMonth() - 1);   // Anfang des Monats meist der Vormonat
  openSheet(`<h2>Monat als PDF, alle Mitarbeiter</h2>
    <label>Monat<input id="xmonth" type="month" value="${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}"></label>
    <div id="xout"><button class="btn primary" onclick="exportAllLoad()">PDF erstellen</button></div>`);
}
let exportData = null;
async function exportAllLoad() {
  const [y, m] = $('#xmonth').value.split('-').map(Number);
  if (!y) return;
  const r = range('monat', new Date(y, m - 1, 1).getTime());
  $('#xout').innerHTML = '<p class="muted">Lädt …</p>';
  try {
    const s = await db.collection(`firms/${firm.id}/stamps`).where('at', '>=', fromMs(r.from)).where('at', '<', fromMs(r.to)).get();
    const all = s.docs.map(toStamp), label = rangeLabel('monat', r);
    const people = team.slice().sort((a, b) => a.name.localeCompare(b.name)).map(t => ({ name: t.name, list: all.filter(x => x.uid === t.uid) }));
    exportData = [people, r, label, `Arbeitszeiten-${safe(firm.name)}-${safe(label)}.pdf`];
    // Teilen braucht einen frischen Tipp (Safari), darum zweiter Knopf statt direkt teilen
    $('#xout').innerHTML = `<button class="btn primary" onclick="makePdf(...exportData)">PDF teilen (${people.length} Personen)</button>`;
  } catch (e) { fail(e); $('#xout').innerHTML = ''; }
}

// ---------- Team (nur Chef) ----------
function teamHtml() {
  if (other) return zeitenHtml(other.stamps, other);
  const t0 = range('tag', Date.now()).from;
  const rows = team.slice().sort((a, b) => a.name.localeCompare(b.name)).map(m => {
    const mine = teamStamps.filter(s => s.uid === m.uid), { state, shift } = current(mine);
    const today = shifts(mine).filter(s => s.start >= t0).reduce((n, s) => n + s.work, 0);
    const last = mine.filter(s => !s.deleted).sort((a, b) => b.at - a.at)[0];
    const txt = state === 'arbeit' ? `arbeitet seit ${clock(shift.start)}` : state === 'pause' ? 'in Pause' : last?.type === 'ende' && last.at >= t0 ? `Feierabend ${clock(last.at)}` : 'nicht eingestempelt';
    const where = shift ? placeText(shift.stamps[0]) : '';
    return `<button class="item" onclick="openMember('${m.uid}')"><span class="dot ${state}" aria-hidden="true"></span><span class="grow"><b>${esc(m.name)}${m.role === 'chef' ? ' <span class="tag">Chef</span>' : ''}</b><span class="muted small">${txt}${where ? ' · 📍 ' + esc(where) : ''}</span></span><b>${hm(today)}</b></button>`;
  }).join('');
  const places = (firm.places || []).map((p, i) => `<div class="item"><span class="grow"><b>${esc(p.name)}</b><span class="muted small">Radius ${p.r} m · <a href="${mapUrl(p)}" target="_blank" rel="noopener">Karte</a></span></span><button class="x" onclick="delPlace(${i})" aria-label="${esc(p.name)} entfernen">✕</button></div>`).join('');
  return `<h1>Team</h1>
    <div class="list">${rows || '<p class="muted item">Noch niemand da. Teile den Code unten.</p>'}</div>
    <button class="btn" onclick="exportAllSheet()">Monat als PDF (alle)</button>
    <h2>Einladen</h2>
    <div class="box"><div class="code">${esc(firm.code)}</div><p class="muted small center">Mitarbeiter öffnen die App, melden sich an und geben diesen Code ein.</p>
      <div class="row2"><button class="btn" onclick="shareCode()">Code teilen</button><button class="btn" onclick="rotateCode()">Neuer Code</button></div></div>
    <h2>Stempelorte</h2>
    ${places ? `<div class="list">${places}</div>` : '<p class="muted">Noch kein Ort. Solange keiner eingetragen ist, kann überall gestempelt werden.</p>'}
    <button class="btn" onclick="placeSheet()">Stempelort hinzufügen</button>`;
}
function openMember(uid) {
  const m = team.find(t => t.uid === uid);
  other = { uid, name: m.name, role: m.role, stamps: [], unsub: () => {} };
  other.unsub = db.collection(`firms/${firm.id}/stamps`).where('uid', '==', uid).onSnapshot(s => { if (other?.uid === uid) { other.stamps = s.docs.map(toStamp); render(); } }, fail);
  view = { kind: 'woche', t: Date.now() };
  render(); $('#app').scrollTop = 0;
}
function closeMember(quiet) { if (other) other.unsub(); other = null; if (!quiet) render(); }
async function toggleChef() {
  const role = other.role === 'chef' ? 'team' : 'chef';
  if (!confirm(role === 'chef' ? `${other.name} zum Chef machen? Chefs sehen alle Zeiten und können sie ändern.` : `${other.name} die Chef-Rechte entziehen?`)) return;
  try { await db.doc(`firms/${firm.id}/members/${other.uid}`).update({ role }); other.role = role; render(); } catch (e) { fail(e); }
}
async function removeMember() {
  if (!confirm(`${other.name} aus der Firma entfernen? Die gestempelten Zeiten bleiben gespeichert.`)) return;
  try { await db.doc(`firms/${firm.id}/members/${other.uid}`).delete(); closeMember(); } catch (e) { fail(e); }
}
async function shareCode() {
  const text = `Zeiterfassung ${firm.name}: Öffne ${location.origin + location.pathname}, melde dich an und gib den Code ${firm.code} ein.`;
  try { if (navigator.share) return await navigator.share({ text }); } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('Einladung kopiert'); } catch { prompt('Einladung kopieren:', text); }
}
async function rotateCode() {
  if (!confirm('Neuen Code erzeugen? Der alte Code funktioniert dann nicht mehr. Wer schon drin ist, bleibt drin.')) return;
  try {
    const code = await freeCode(), b = db.batch();
    b.set(db.doc('codes/' + code), { firm: firm.id });
    b.update(db.doc('firms/' + firm.id), { code });
    b.delete(db.doc('codes/' + firm.code));
    await b.commit(); toast('Neuer Code: ' + code);
  } catch (e) { fail(e); }
}
function placeSheet() {
  openSheet(`<h2>Stempelort hinzufügen</h2>
    <label>Name<input id="pname" placeholder="z. B. Halle"></label>
    <label>Koordinaten<input id="pcoord" placeholder="50.12345, 6.12345" autocomplete="off"></label>
    <button class="btn" onclick="hereCoords()">📍 Meinen Standort übernehmen</button>
    <p class="hint" id="pacc">Am einfachsten: In der Halle stehen und „Meinen Standort übernehmen“ tippen. Oder in Google Maps den Finger auf den Ort halten und die Zahlen kopieren.</p>
    <label>Radius in Metern<input id="prad" type="number" value="150" min="30" max="2000" inputmode="numeric"></label>
    <button class="btn primary" onclick="savePlace()">Speichern</button>`);
}
async function hereCoords() {
  $('#pacc').textContent = 'Suche Standort …';
  try { const l = await locate(); $('#pcoord').value = `${l.lat.toFixed(6)}, ${l.lng.toFixed(6)}`; $('#pacc').textContent = `Gefunden, Genauigkeit ± ${l.acc} m.` + (l.acc > 50 ? ' Für einen genaueren Wert kurz warten und nochmal tippen.' : ''); }
  catch (e) { $('#pacc').textContent = locErr(e); }
}
async function savePlace() {
  const name = $('#pname').value.trim(), m = $('#pcoord').value.match(/(-?\d+\.\d+)[,;\s]+(-?\d+\.\d+)/), r = Math.round(+$('#prad').value);
  if (!name) return toast('Bitte einen Namen eintragen.', true);
  if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) return toast('Koordinaten im Format 50.12345, 6.12345 eintragen.', true);
  if (!(r >= 30 && r <= 2000)) return toast('Radius zwischen 30 und 2000 Metern.', true);
  try { await db.doc('firms/' + firm.id).update({ places: [...(firm.places || []), { name, lat: +m[1], lng: +m[2], r }] }); closeSheet(); toast('Stempelort gespeichert'); }
  catch (e) { fail(e); }
}
async function delPlace(i) {
  const p = firm.places[i];
  if (!confirm(`Stempelort „${p.name}“ entfernen?`)) return;
  try { await db.doc('firms/' + firm.id).update({ places: firm.places.filter((_, j) => j !== i) }); } catch (e) { fail(e); }
}

// ---------- Konto ----------
function kontoHtml() {
  return `<h1>Konto</h1>
    <div class="list"><div class="item"><span class="grow"><b>${esc(myName())}</b><span class="muted small">${esc(me.email || '')}</span></span><button class="btn small" onclick="nameSheet()">Ändern</button></div></div>
    <h2>Firma</h2>
    <div class="list">${firms.map(f => `<button class="item" onclick="useFirm('${f.id}')"><span class="grow"><b>${esc(f.name)}</b><span class="muted small">${f.me.role === 'chef' ? 'Chef' : 'Mitarbeiter'}</span></span>${f.id === firm.id ? '<span class="tag green">aktiv</span>' : ''}</button>`).join('')}</div>
    <button class="btn" onclick="openSheet(joinForm())">Weitere Firma beitreten oder anlegen</button>
    <h2>Standort</h2>
    <p class="muted small">Die App fragt deinen Standort nur in dem Moment ab, in dem du stempelst. Eine Ortung im Hintergrund gibt es nicht.</p>
    <button class="btn" onclick="testLoc()">Standort prüfen</button>
    <h2>&nbsp;</h2>
    <button class="btn danger" onclick="logout()">Abmelden</button>`;
}
function nameSheet() {
  openSheet(`<h2>Name ändern</h2><label>Vor- und Nachname<input id="nname" value="${esc(myName())}" autocomplete="name"></label><button class="btn primary" onclick="saveName()">Speichern</button>`);
}
async function saveName() {
  const name = $('#nname').value.trim();
  if (!name) return;
  try {
    await me.updateProfile({ displayName: name });
    await Promise.all([db.doc('users/' + me.uid).set({ name }, { merge: true }), ...firms.map(f => db.doc(`firms/${f.id}/members/${me.uid}`).update({ name }))]);
    firms.forEach(f => { f.me.name = name; });
    closeSheet(); render();
  } catch (e) { fail(e); }
}

boot();
