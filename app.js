'use strict';
// Oberfläche + Firebase. Rechenlogik steckt in logic.js, Übersetzungen in i18n.js, Zugriffsrechte in firestore.rules.

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem('zeit-' + k); localStorage.setItem('zeit-' + k, v); } catch { return null; } };
const TS = () => firebase.firestore.FieldValue.serverTimestamp();
const fromMs = ms => firebase.firestore.Timestamp.fromMillis(ms);
const day = t => new Date(t).toLocaleDateString(loc(), { weekday: 'short', day: '2-digit', month: '2-digit' });
const dateTime = t => new Date(t).toLocaleString(loc(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const localInput = t => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const mapUrl = l => `https://maps.google.com/?q=${l.lat},${l.lng}`;
// Anzeige in der gewählten Sprache (logic.js rechnet und benennt auf Deutsch)
const nm = k => t(NAMES[k]);
const ab = k => t(ABS[k]);
const hmL = ms => hm(ms).replace(/ h$/, ' ' + t('h'));
const absSummaryL = ad => Object.keys(ABS).map(k => [k, ad.filter(d => d.kind === k).length]).filter(([, n]) => n).map(([k, n]) => `${ab(k)} ${daysL(n)}`).join(' · ');

let auth, db, me = null, firms = [], firm = null, stamps = [], team = [], former = [], teamStamps = [], other = null, absences = [], changes = [];
let tab = 'stempeln', view = { kind: 'tag', t: Date.now() }, busy = false, subs = [], locState = 'granted';

// ---------- Start ----------
// iOS ignoriert user-scalable=no, darum Zwei-Finger-Zoom der Seite hier abfangen (die Karte zoomt über eigene Touch-Events weiter)
document.addEventListener('gesturestart', e => e.preventDefault());
function boot() {
  applyLang();
  if (isNative()) document.documentElement.classList.add('native');
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg) { $('#app').innerHTML = `<div class="login"><h1>${t('Zeiterfassung')}</h1><p class="muted">Firebase ist noch nicht verbunden. Die Zugangsdaten gehören in firebase-config.js.</p></div>`; return; }
  // Einladungslink …/?code=ABC123: Code merken (überlebt die Anmeldung), Adresse wieder sauber machen
  const inv = new URLSearchParams(location.search).get('code');
  if (inv) { ls('invite', inv.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)); history.replaceState(null, '', location.pathname); }
  firebase.initializeApp(cfg);
  auth = firebase.auth(); db = firebase.firestore();
  auth.getRedirectResult().catch(authError);
  auth.onAuthStateChanged(u => { me = u; stop(); firm = null; if (!u) hallenOff(); u ? loadFirms() : renderLogin(); });
  hallenListen();
  setInterval(tick, 1000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

function stop() {
  subs.forEach(f => f()); subs = [];
  if (other) { other.unsub(); other = null; }
  stamps = []; stampsReady = false; team = []; former = []; teamStamps = []; absences = []; changes = [];
  $('.tabs').hidden = true;
}

// ---------- Sprache ----------
// Menüleiste und <html lang> an die Sprache anpassen
function applyLang() {
  document.documentElement.lang = LANG;
  document.querySelectorAll('.tabs button').forEach(b => { b.lastChild.textContent = t(b.dataset.label); });
  $('.tabs').setAttribute('aria-label', t('Hauptmenü'));
}
function setLang(l) {
  LANG = l; ls('lang', l); applyLang(); syncHallen();
  firm ? render() : me ? loadFirms() : renderLogin(renderLogin.mode);
}
const langPicker = () => `<div class="seg langs" role="group" aria-label="${t('Sprache')}">${Object.keys(LANGS).map(k => `<button class="${LANG === k ? 'on' : ''}" aria-pressed="${LANG === k}" onclick="setLang('${k}')">${LANGS[k]}</button>`).join('')}</div>`;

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
  const msg = AUTH_MSG[e.code] ? t(AUTH_MSG[e.code]) : t('Anmeldung fehlgeschlagen: {m}', { m: e.message || e });
  if ($('#lerr')) $('#lerr').textContent = msg; else toast(msg, true);
}

// iPads melden sich als Mac, verraten sich aber über den Touchscreen
const handy = () => /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function renderLogin(mode = 'login') {
  renderLogin.mode = mode;
  const neu = mode === 'neu';
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  $('#app').innerHTML = `<div class="login">
    ${langPicker()}
    <img src="icon-192.png" alt="" width="72" height="72" class="logo">
    <h1>${t('Zeiterfassung')}</h1>
    <p class="muted">Heldenwerker · Gymstar</p>
    ${ls('invite') ? `<p class="warn">${t('Du wurdest eingeladen. Melde dich an oder leg ein Konto an, danach trittst du der Firma mit einem Tipp bei.')}</p>` : ''}
    <button class="btn google" onclick="oauth('google')">${t('Mit Google anmelden')}</button>
    ${window.APPLE_LOGIN ? `<button class="btn apple" onclick="oauth('apple')">${t('Mit Apple anmelden')}</button>` : ''}
    <div class="or">${t('oder mit E-Mail')}</div>
    ${neu ? `<input id="lname" placeholder="${t('Vor- und Nachname')}" autocomplete="name">` : ''}
    <input id="lmail" type="email" placeholder="${t('E-Mail')}" autocomplete="email">
    <div class="pw"><input id="lpass" type="password" placeholder="${t('Passwort')}" autocomplete="${neu ? 'new-password' : 'current-password'}"><button type="button" class="eye" onclick="togglePw()" aria-pressed="false" aria-label="${t('Passwort anzeigen')}">${EYE}</button></div>
    <p id="lerr" class="err" role="alert"></p>
    <button class="btn primary" onclick="${neu ? 'signup()' : 'login()'}">${neu ? t('Konto anlegen') : t('Anmelden')}</button>
    <button class="link" onclick="renderLogin('${neu ? 'login' : 'neu'}')">${neu ? t('Ich habe schon ein Konto') : t('Neu hier? Konto anlegen')}</button>
    ${neu ? '' : `<button class="link" onclick="resetPw()">${t('Passwort vergessen')}</button>`}
    ${standalone || isNative() ? '' : `<p class="hint">${handy() ? t('Tipp: Am iPhone in Safari auf Teilen und „Zum Home-Bildschirm“ tippen. Am Android im Chrome-Menü „App installieren“. Dann startet die Zeiterfassung wie eine App.') : t('Tipp: Am Rechner in Chrome oder Edge rechts in der Adressleiste auf das Installieren-Symbol klicken. Am Mac in Safari auf Ablage und „Zum Dock hinzufügen“. Dann startet die Zeiterfassung wie ein Programm.')}</p>`}
  </div>`;
}
// Auge im Passwortfeld: Passwort sichtbar machen und wieder verbergen
const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10.5 10.5 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7c1.9 0 3.5-.6 4.9-1.4M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
function togglePw() {
  const i = $('#lpass'), b = $('.eye'), show = i.type === 'password';
  i.type = show ? 'text' : 'password';
  b.innerHTML = show ? EYE_OFF : EYE;
  b.setAttribute('aria-pressed', show);
  b.setAttribute('aria-label', t(show ? 'Passwort verbergen' : 'Passwort anzeigen'));
  i.focus();
}
async function oauth(kind) {
  if (isNative()) return oauthNative(kind);
  const p = kind === 'apple' ? new firebase.auth.OAuthProvider('apple.com') : new firebase.auth.GoogleAuthProvider();
  if (kind === 'apple') { p.addScope('email'); p.addScope('name'); } else p.setCustomParameters({ prompt: 'select_account' });
  try { await auth.signInWithPopup(p); }
  catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) return auth.signInWithRedirect(p);
    authError(e);
  }
}
// In der App: Google/Apple über den Dialog des Handys, danach mit dem Token bei Firebase im Web-Teil anmelden (skipNativeAuth)
async function oauthNative(kind) {
  const fa = nativePlugin('FirebaseAuthentication');
  try {
    if (kind === 'apple') {
      const r = await fa.signInWithApple();
      await auth.signInWithCredential(new firebase.auth.OAuthProvider('apple.com').credential({ idToken: r.credential.idToken, rawNonce: r.credential.nonce }));
    } else {
      const r = await fa.signInWithGoogle();
      await auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(r.credential.idToken));
    }
  } catch (e) {
    // shortcut: Abbruch erkennt man nur am Text bzw. Code des Plugins, beim Gerätetest (Task 12) gegenprüfen
    if (!/cancel/i.test(`${e.code || ''} ${e.message || ''}`)) authError(e);
  }
}
const loginVals = () => ({ mail: $('#lmail').value.trim(), pass: $('#lpass').value });
function login() { const l = loginVals(); auth.signInWithEmailAndPassword(l.mail, l.pass).catch(authError); }
async function signup() {
  const name = $('#lname').value.trim(), l = loginVals();
  if (!name) return authError({ message: t('Bitte deinen Namen eintragen.') });
  try {
    const r = await auth.createUserWithEmailAndPassword(l.mail, l.pass);
    await r.user.updateProfile({ displayName: name });
    r.user.sendEmailVerification().catch(() => {});
  } catch (e) { authError(e); }
}
function resetPw() {
  const mail = $('#lmail').value.trim();
  if (!mail) return authError({ message: t('Trag oben deine E-Mail ein, dann schicken wir dir einen Link.') });
  auth.sendPasswordResetEmail(mail).then(() => { $('#lerr').textContent = ''; toast(t('Link zum Zurücksetzen ist unterwegs an {m}', { m: mail })); }).catch(authError);
}
function logout() { if (confirm(t('Abmelden?'))) auth.signOut(); }
const myName = () => firm?.me?.name || me.displayName || (me.email || '').split('@')[0] || t('Ohne Namen');

// ---------- Firma laden / beitreten / anlegen ----------
const LADER = document.getElementById('app').innerHTML;
async function loadFirms(pick) {
  if (!$('#app .lader')) $('#app').innerHTML = LADER;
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
  const inv = ls('invite');
  if (inv) ls('invite', '');
  if (!firms.length) { $('#app').innerHTML = `<div class="login">${langPicker()}${joinForm(true, inv)}</div>`; syncHallen(); return; }
  if (!loadFirms.done) await new Promise(r => setTimeout(r, Math.max(0, 1900 - performance.now())));
  const id = pick || ls('firm') || firms[0].id;
  // Chefs starten auf der Übersicht; vor useFirm festlegen, damit das Ladebild gleich auf die richtige Seite wartet
  if (!loadFirms.done) { loadFirms.done = true; if ((firms.find(f => f.id === id) || firms[0]).me.role === 'chef') { tab = 'uebersicht'; ueData.key = ''; } }
  useFirm(id);
  if (inv && !firms.some(f => f.code === inv)) openSheet(joinForm(false, inv));
}

// Erste Daten, auf die das Ladebild wartet (höchstens 8 s, dann wird trotzdem gezeichnet)
let warte = new Set(), warteBis = 0;
function useFirm(id) {
  stop(); closeSheet();
  firm = firms.find(f => f.id === id) || firms[0];
  warte = new Set(['firm', 'stamps', 'abs', ...(chef() ? ['team', 'teamStamps'] : [])]);
  warteBis = Date.now() + 8000; setTimeout(render, 8000);
  ls('firm', firm.id);
  const F = db.collection('firms').doc(firm.id);
  // gelöschte Felder (Abschluss ganz aufgehoben) vorher leeren, Object.assign allein ließe sie stehen
  subs.push(F.onSnapshot(s => { warte.delete('firm'); if (s.exists) { Object.assign(firm, { lockedUntil: null, lockStart: null, pausePauschal: 0, abrechnung: false }, s.data()); render(); syncHallen(); } }, fail));
  subs.push(F.collection('stamps').where('uid', '==', me.uid).onSnapshot(s => { warte.delete('stamps'); stamps = s.docs.map(toStamp); stampsReady = true; render(); syncHallen(); }, fail));
  subs.push(F.collection('members').doc(me.uid).onSnapshot(s => {
    if (!s.exists) return;
    const role = firm.me.role;
    firm.me = { ...firm.me, ...s.data() };
    if (firm.me.role !== role) return useFirm(firm.id);   // Chef-Ansichten an- oder abschalten
    render();
  }, fail));
  const A = F.collection('absences');
  subs.push((chef() ? A : A.where('uid', '==', me.uid)).onSnapshot(s => { warte.delete('abs'); absences = s.docs.map(toAbs); render(); }, fail));
  if (chef()) {
    subs.push(F.collection('members').onSnapshot(s => {
      // left = Konto gelöscht: nicht mehr im Team, Zeiten aber weiter in der Abrechnung
      warte.delete('team');
      const all = s.docs.map(d => ({ uid: d.id, ...d.data() }));
      team = all.filter(m => !m.left); former = all.filter(m => m.left); render();
    }, fail));
    subs.push(F.collection('stamps').where('at', '>=', fromMs(Date.now() - 8 * 864e5)).onSnapshot(s => { warte.delete('teamStamps'); teamStamps = s.docs.map(toStamp); render(); }, fail));
    subs.push(F.collection('stamps').where('editedAt', '>=', fromMs(Date.now() - 7 * 864e5)).onSnapshot(s => { changes = s.docs.map(toStamp); render(); }, fail));
  }
  if ((tab === 'team' || tab === 'uebersicht') && !chef()) tab = 'stempeln';
  checkLocPermission();
  render();
}
const chef = () => firm?.me?.role === 'chef';
// feste Pause in Minuten (Firmeneinstellung, z. B. Heldenwerker 30), 0 = Pausen werden gestempelt
const pauschal = () => firm?.pausePauschal || 0;

function toStamp(d) {
  const x = d.data({ serverTimestamps: 'estimate' });
  return { ...x, id: d.id, raw: { at: x.at, origAt: x.origAt ?? null }, at: x.at ? x.at.toMillis() : Date.now(), origAt: x.origAt ? x.origAt.toMillis() : null, editedAt: x.editedAt ? x.editedAt.toMillis() : null };
}
function toAbs(d) {
  const x = d.data({ serverTimestamps: 'estimate' });
  return { ...x, id: d.id, from: x.from.toMillis(), to: x.to.toMillis(), createdAt: x.createdAt ? x.createdAt.toMillis() : Date.now() };
}
// Monatsabschluss: alles vor lockedUntil ist gesperrt (firestore.rules erzwingt das)
const lockMs = () => firm?.lockedUntil?.toMillis?.() || 0;
const locked = t => t < lockMs();
const monthName = ms => new Date(ms).toLocaleDateString(loc(), { month: 'long', year: 'numeric' });
const LOCKED_MSG = 'Dieser Monat ist abgeschlossen. Ändern geht erst, wenn der Chef ihn unter Team wieder öffnet.';

function joinForm(first, code = '') {
  return `<h1>${t('Firma beitreten')}</h1>
    <p class="muted">${code ? t('Der Code aus deiner Einladung ist schon eingetragen.') : t('Den Code bekommst du von deinem Chef.')}</p>
    <input id="jcode" class="codein" maxlength="6" autocapitalize="characters" autocomplete="off" placeholder="CODE" aria-label="${t('Firmen-Code')}" value="${esc(code)}">
    <button class="btn primary" onclick="join()">${t('Beitreten')}</button>
    <p id="jerr" class="err" role="alert"></p>
    <details><summary>${t('Ich bin Chef und lege eine Firma an')}</summary>
      <input id="fname" placeholder="${t('Firmenname, z. B. Heldenwerker GmbH')}" aria-label="${t('Firmenname')}">
      <button class="btn" onclick="createFirm()">${t('Firma anlegen')}</button>
    </details>
    ${first ? `<button class="link" onclick="auth.signOut()">${t('Abmelden')}</button>` : ''}`;
}
const jerr = m => { $('#jerr').textContent = m; };

async function join() {
  const code = $('#jcode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) return jerr(t('Der Code hat 6 Zeichen.'));
  try {
    const c = await db.doc('codes/' + code).get();
    if (!c.exists) return jerr(t('Diesen Code gibt es nicht. Frag deinen Chef nach dem aktuellen Code.'));
    const f = c.data().firm;
    if (firms.some(x => x.id === f)) return jerr(t('Du bist schon in dieser Firma.'));
    const b = db.batch();
    b.set(db.doc(`firms/${f}/members/${me.uid}`), { name: me.displayName || myName(), email: me.email || '', role: 'team', code, joined: TS() });
    b.set(db.doc('users/' + me.uid), { firms: firebase.firestore.FieldValue.arrayUnion(f) }, { merge: true });
    await b.commit();
    loadFirms(f);
  } catch (e) { jerr(e.code === 'permission-denied' ? t('Der Code ist nicht mehr gültig.') : e.message); }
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
  if (!name) return jerr(t('Bitte einen Firmennamen eintragen.'));
  try {
    if (!me.emailVerified) {
      await me.reload(); await me.getIdToken(true);
      if (!auth.currentUser.emailVerified) { auth.currentUser.sendEmailVerification().catch(() => {}); return jerr(t('Bitte bestätige zuerst deine E-Mail. Wir haben dir einen Link geschickt.')); }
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
function setTab(tb) {
  if (other && tb !== 'team') closeMember(true);
  if (tb === 'zeiten' && tab !== 'zeiten') view = { kind: 'tag', t: Date.now() };
  if (tb === 'uebersicht') ueData.key = '';   // beim Öffnen frisch laden
  tab = tb; render(); $('#app').scrollTop = 0;
  if (tb === 'konto') syncHallen();   // Berechtigung kann sich in den Einstellungen geändert haben
}
function render() {
  if (!firm) return;
  // Solange das Ladebild steht: erst zeichnen, wenn alles da ist (Übersicht samt Statistik)
  if ($('#app .lader') && Date.now() < warteBis && firm.me.privacyAt) {
    if (tab === 'uebersicht') ueLoad(range(ueView.kind, ueView.t));
    if (warte.size || (tab === 'uebersicht' && !ueData.stamps)) return;
  }
  const tabs = $('.tabs');
  // Datenschutz-Hinweis einmal pro Firma, vorher kein Stempeln
  if (!firm.me.privacyAt) { tabs.hidden = true; $('#app').innerHTML = privacyHtml(); return; }
  tabs.hidden = false;
  tabs.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'); });
  tabs.querySelector('[data-tab=team]').hidden = !chef();
  tabs.querySelector('[data-tab=uebersicht]').hidden = !chef();
  $('#app').innerHTML = tab === 'stempeln' ? stempelnHtml() : tab === 'zeiten' ? zeitenHtml(stamps) : tab === 'team' ? teamHtml() : tab === 'uebersicht' ? uebersichtHtml() : kontoHtml();
  if (kontoTeil && !$('#sheet').hidden) kontoOpen(kontoTeil);
  if (teamOffen && !$('#sheet').hidden) teamListe();   // offenes Konto-Fenster aktuell halten
  if ($('#daymap')) drawDayMap(dayMap);
}

const privacyText = () => `<p>${t('Wenn du stempelst, speichert die App <b>die Uhrzeit</b> und <b>deinen Standort</b>, nur in genau diesem Moment. Eine Ortung im Hintergrund gibt es nicht.')}</p>
      ${isNative() ? `<p>${t('In der App kannst du eine Erinnerung an der Halle einschalten. Ob du an einem Stempelort ankommst oder wegfährst, erkennt dann dein Handy selbst. Gespeichert oder übertragen wird dabei nichts.')}</p>` : ''}
      <p>${t('Zweck: Nachweis deiner Arbeitszeit und des Arbeitsorts.')}</p>
      <p>${t('Sehen können das du und die Chefs von {f}. Gespeichert wird bei Google Firebase in Frankfurt.', { f: esc(firm.name) })}</p>
      <p class="muted small">${t('Urlaub und Krankheit, die du einträgst, sehen ebenfalls nur du und die Chefs.')}</p>`;
function privacyHtml() {
  return `<div class="login privacy">
    ${langPicker()}
    <h1>${t('Kurz zum Datenschutz')}</h1>
    <div class="box">${privacyText()}</div>
    <button class="btn primary" onclick="acceptPrivacy()">${t('Verstanden')}</button>
    <button class="link" onclick="logout()">${t('Abmelden')}</button>
  </div>`;
}
async function acceptPrivacy() {
  try { await db.doc(`firms/${firm.id}/members/${me.uid}`).update({ privacyAt: TS() }); firm.me.privacyAt = Date.now(); render(); }
  catch (e) { fail(e); }
}

// ---------- Tageskarte: nur die Stempelpunkte, keine Ortung dazwischen ----------
let dayMap = { groups: [], path: true }, leaflet = null;
const loadLeaflet = () => leaflet ||= new Promise((ok, no) => {
  const base = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
  document.head.insertAdjacentHTML('beforeend', `<link rel="stylesheet" href="${base}leaflet.min.css">`);
  const s = document.createElement('script');
  s.src = base + 'leaflet.min.js'; s.onload = ok; s.onerror = () => { leaflet = null; no(); };
  document.head.append(s);
});
// groups aus mapGroups; path = Stempel in zeitlicher Folge verbinden (nur bei einer Person sinnvoll)
// Stempel mit who (Vorname) bekommen den Namen ins Etikett, ab 4 Stempeln an einem Ort nur die Anzahl
const pinText = g => g.items.length > 3 ? t('{n} Stempel', { n: g.items.length }) : g.items.map(s => (s.who ? s.who + ' ' : '') + clock(s.at)).join(' · ');
async function drawDayMap({ groups, path: withPath }) {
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
  if (withPath && ll.length > 1) L.polyline(path, { color: '#0a84ff', weight: 3, opacity: .7, dashArray: '6 8' }).addTo(map);
  groups.forEach((g, i) => L.marker(ll[i], { icon: L.divIcon({ className: 'pin', iconSize: [0, 0], html: `<span class="${g.items[0].type}">${esc(pinText(g))}</span>` }) })
    .bindPopup(g.items.map(s => `<b>${clock(s.at)}</b> ${s.who ? esc(s.who) + ' · ' : ''}${nm(s.type)}${s.place ? ' · ' + esc(s.place) : ''}`).join('<br>') + `<br><a href="${mapUrl(g)}" target="_blank" rel="noopener">${t('In Google Maps öffnen')}</a>`).addTo(map));
  map.fitBounds(ll, { padding: [40, 40], maxZoom: 16 });
}
function tick() {
  const el = tab === 'stempeln' && $('#timer');
  if (!el) return;
  const { shift } = current(stamps, Date.now(), pauschal());
  el.textContent = timer(shift ? shift.work : 0);
}
function openSheet(html, close = 'Abbrechen') { kontoTeil = null; teamOffen = false; $('#sheet .card').innerHTML = html + `<button class="link" onclick="closeSheet()">${t(close)}</button>`; $('#sheet').hidden = false; }
function closeSheet() { kontoTeil = null; teamOffen = false; $('#sheet').hidden = true; }
// action = { label, fn }: Knopf im Hinweis, der Hinweis bleibt dann 10 s stehen
function toast(msg, bad, action) {
  const el = $('#toast');
  el.textContent = msg; el.className = 'show' + (bad ? ' bad' : '');
  if (action) {
    const b = document.createElement('button');
    b.className = 'undo'; b.textContent = action.label;
    b.onclick = () => { el.className = ''; clearTimeout(toast.h); action.fn(); };
    const bar = document.createElement('span');   // läuft in 10 s von rechts nach links ab
    bar.className = 'bar';
    el.append(b, bar);
  }
  clearTimeout(toast.h); toast.h = setTimeout(() => { el.className = ''; }, action ? 10000 : bad ? 6000 : 3500);
}
function fail(e) { console.error(e); toast(e.code === 'permission-denied' ? t('Dafür fehlt dir die Berechtigung.') : (e.message || String(e)), true); }

// ---------- Standort ----------
// Wartet bis zu 8 s auf ein Signal ≤ 50 m und nimmt sonst das beste bis dahin. Ungenaues GPS (> 100 m) meldet sich einmal mit einem Hinweis.
// In der App über das Handy selbst (Capacitor Geolocation): die Erlaubnis gilt dann dauerhaft, der Browser-Teil der App würde bei jedem Start neu fragen
const geo = () => isNative() ? nativePlugin('Geolocation') : null;
async function nativeLocAllowed(G) {
  let p = await G.checkPermissions().catch(() => ({}));
  if (p.location === 'prompt' || p.location === 'prompt-with-rationale') p = await G.requestPermissions({ permissions: ['location'] }).catch(() => ({}));
  if (p.location !== 'granted') throw { code: 1 };
}
const locate = () => new Promise((ok, no) => {
  const G = geo();
  if (!G && !navigator.geolocation) return no({ code: 2 });
  let best = null, late = false, told = false, done = false, id = null, t1 = null, t2 = null;
  const clear = () => { if (id == null) return; if (G) G.clearWatch({ id }).catch(() => {}); else navigator.geolocation.clearWatch(id); };
  const fin = (fn, v) => { if (done) return; done = true; clear(); clearTimeout(t1); clearTimeout(t2); if (fn === ok) ls('locok', '1'); fn(v); };
  const got = p => {
    const l = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) };
    if (!best || l.acc < best.acc) best = l;
    if (best.acc <= 50 || late) return fin(ok, best);
    if (best.acc > 100 && !told) { told = true; toast(t('GPS noch ungenau (± {a} m), warte kurz …', { a: best.acc })); }
  };
  const bad = e => { if (!best) fin(no, e); };
  const opts = { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 };
  if (G) nativeLocAllowed(G).then(() => G.watchPosition(opts, (p, e) => p ? got(p) : bad({ code: 2 }))).then(x => { id = x; if (done) clear(); }, bad);
  else id = navigator.geolocation.watchPosition(got, bad, opts);
  t1 = setTimeout(() => { late = true; if (best) fin(ok, best); }, 8000);
  t2 = setTimeout(() => fin(best ? ok : no, best || { code: 3 }), 16000);
});
const locErr = e => e.code === 1 && isNative()
  ? t('Standort ist nicht erlaubt. iPhone: Einstellungen → Zeiterfassung → Standort → „Beim Verwenden“ oder „Immer“. Android: Einstellungen → Apps → Zeiterfassung → Berechtigungen → Standort.')
  : e.code === 1
  ? t('Standort ist nicht erlaubt. iPhone: Einstellungen → Datenschutz → Ortungsdienste → Safari-Websites → „Beim Verwenden“. Android: Chrome → Website-Einstellungen → Standort.')
  : t('Standort nicht gefunden. Geh kurz ins Freie oder versuch es gleich nochmal.');
// iPhone-Apps (Browser-Teil) melden nach jedem Start „noch nicht gefragt“, obwohl längst erlaubt:
// wer schon einmal erfolgreich geortet wurde (locok), bekommt die Box nur noch, wenn es wirklich gesperrt ist
const locMap = st => st === 'prompt' && ls('locok') ? 'granted' : st;
async function checkLocPermission() {
  const G = geo();
  if (G) { const p = await G.checkPermissions().catch(() => ({})); locState = locMap(p.location === 'granted' ? 'granted' : p.location === 'denied' ? 'denied' : 'prompt'); return render(); }
  try { const p = await navigator.permissions.query({ name: 'geolocation' }); locState = locMap(p.state); p.onchange = () => { locState = locMap(p.state); render(); }; }
  catch { locState = ls('locok') ? 'granted' : 'prompt'; }
  render();
}
async function allowLoc() {
  try { await locate(); ls('locok', '1'); locState = 'granted'; toast(t('Standort ist erlaubt')); }
  catch (e) { locState = 'denied'; toast(locErr(e), true); }
  render();
}
async function testLoc() {
  toast(t('Suche Standort …'));
  try {
    const l = await locate(), chk = placeCheck(l, myPlaces(firm.places, me.uid));
    toast(t('Standort gefunden (± {a} m)', { a: l.acc }) + (chk ? '. ' + t(chk.ok ? '{p}: {d} entfernt, Stempeln möglich' : '{p}: {d} entfernt, zu weit weg', { p: chk.place.name, d: dist(chk.dist) }) : ''), chk && !chk.ok);
  } catch (e) { toast(locErr(e), true); }
}

// ---------- Stempeln ----------
async function stamp(type) {
  if (busy) return;
  if (!navigator.onLine) return toast(t('Keine Internetverbindung. Stempeln geht nur online, damit die Uhrzeit stimmt.'), true);
  busy = true; document.querySelectorAll('.big').forEach(b => { b.disabled = true; });
  try {
    // Start und Feierabend nur mit Standort, damit der Chef den Ort immer sieht; Stempelorte prüfen nur, wenn welche eingetragen sind
    const places = myPlaces(firm.places, me.uid), strict = type === 'start' || type === 'ende';
    let l = null;
    try { l = await locate(); } catch (e) { if (strict) throw new Error(locErr(e)); }
    const chk = l && placeCheck(l, places);
    if (strict && chk && !chk.ok && !mayStampAnywhere(firm.me)) throw new Error(t('Du bist {d} von {p} entfernt. {s} geht nur vor Ort.', { d: dist(chk.dist), p: chk.place.name, s: nm(type) }) + (l.acc > 100 ? ' ' + t('Dein GPS ist gerade ungenau, warte kurz und versuch es nochmal.') : ''));
    // at = Serverzeit, damit niemand die Handyuhr verstellen kann (firestore.rules prüft das)
    const ref = await db.collection(`firms/${firm.id}/stamps`).add({ uid: me.uid, type, at: TS(), loc: l, place: chk?.ok ? chk.place.name : null, dist: chk ? chk.dist : null, edited: false });
    if (navigator.vibrate) navigator.vibrate(30);
    toast(t({ start: 'Eingestempelt. Gute Schicht!', pause: 'Pause gestartet', weiter: 'Weiter geht’s', ende: 'Feierabend gestempelt. Schönen Feierabend!' }[type]), false, { label: t('Rückgängig'), fn: () => undoStamp(ref.id) });
  } catch (e) { toast(e.message, true); }
  finally { busy = false; render(); }
}
// Vertippt: Die Regeln erlauben echtes Löschen nur 30 s lang und nur für den eigenen, unveränderten Stempel
async function undoStamp(id) {
  try { await db.doc(`firms/${firm.id}/stamps/${id}`).delete(); toast(t('Stempel zurückgenommen')); }
  catch (e) { toast(e.code === 'permission-denied' ? t('Zu spät zum Zurücknehmen. Ändere den Stempel unter Zeiten.') : (e.message || String(e)), true); }
}

function stempelnHtml() {
  const { state, shift } = current(stamps, Date.now(), pauschal()), t0 = range('tag', Date.now());
  const todays = stamps.filter(s => s.at >= t0.from && s.at < t0.to).sort((a, b) => a.at - b.at);
  const worked = shifts(stamps, Date.now(), pauschal()).filter(s => s.start >= t0.from).reduce((n, s) => n + s.work, 0);
  const wk = range('woche', Date.now()), week = shifts(stamps, Date.now(), pauschal()).filter(s => s.start >= wk.from && s.start < wk.to).reduce((n, s) => n + s.work, 0);
  const places = myPlaces(firm.places, me.uid);
  const pause = shift && shift.pauses[shift.pauses.length - 1];
  const sub = state === 'pause' ? t('Pause seit {c}', { c: clock(pause.s) }) : state === 'arbeit' ? t('seit {c} Uhr', { c: clock(shift.start) }) : t('Heute gearbeitet: {h}', { h: hmL(worked) });
  const btns = state === 'aus'
    ? `<button class="big go" onclick="stamp('start')">${nm('start')}</button>`
    : pauschal() && state === 'arbeit' ? `<button class="big stop" onclick="stamp('ende')">${nm('ende')}</button>`
    : `<div class="row2"><button class="big stop" onclick="stamp('ende')">${nm('ende')}</button>${state === 'pause' ? `<button class="big weiter" onclick="stamp('weiter')">${nm('weiter')}</button>` : `<button class="big pause" onclick="stamp('pause')">${nm('pause')}</button>`}</div>`;
  // Uhr und Knöpfe unten im Daumenbereich, Liste darüber
  return `<div class="stempeln">
    <div class="muted small">${esc(firm.name)}</div>
    <h1>${t('Hallo {n}', { n: esc(myName().split(' ')[0]) })}</h1>
    ${shift?.stale ? `<div class="warn">${t('Deine Zeit läuft seit {d}, {c} Uhr. Feierabend vergessen? Trag ihn unter Zeiten nach.', { d: day(shift.start), c: clock(shift.start) })}</div>` : ''}
    ${locState !== 'granted' ? `<div class="warn">${t('Die App braucht beim Stempeln deinen Standort.')}${locState === 'denied' ? ' ' + t('Er ist gerade blockiert. Erlaube ihn in den Einstellungen deines Handys.') : ''}<button class="btn" onclick="allowLoc()">${t('Standort erlauben')}</button></div>` : ''}
    <h2>${t('Heute')}</h2>
    <div class="verlauf">${todays.length ? `<div class="list">${todays.map(stampRow).join('')}</div>` : `<p class="muted">${t('Noch keine Stempel heute.')}</p>`}</div>
    <div class="dock">
      <section class="clock ${state}">
        <div class="state">${t({ aus: 'Nicht eingestempelt', arbeit: 'Arbeitszeit läuft', pause: 'Pause' }[state])}</div>
        <div id="timer" class="timer" role="timer">${timer(shift ? shift.work : 0)}</div>
        <div class="muted">${sub}</div>
        <div class="muted small week">${t('Diese Woche: {h}', { h: hmL(week) })}</div>
        ${pauschal() ? `<div class="muted small">${t('{m} Minuten Pause werden beim Feierabend abgezogen.', { m: pauschal() })}</div>` : ''}
      </section>
      ${btns}
      ${places.length && !mayStampAnywhere(firm.me) ? `<p class="hint center">${t('Start und Feierabend nur vor Ort: {p}', { p: places.map(p => esc(p.name)).join(', ') })}</p>` : ''}
    </div>
  </div>`;
}

// Wo das Handy beim Nachtragen/Ändern war, bezogen auf die Stempelorte („in Halle“, „6,1 km von Halle“)
function editWhere(s) {
  if (!s.editLoc) return '';
  const chk = placeCheck(s.editLoc, firm.places);
  return chk ? t(chk.ok ? 'in {p}' : '{d} von {p}', { p: chk.place.name, d: dist(chk.dist) }) : t('Ort erfasst');
}
const fixText = ss => { const m = ss.find(x => x.manual) || ss.find(x => x.edited); if (!m) return ''; const w = editWhere(m); return t(m.manual ? 'nachgetragen' : 'geändert') + (w ? ' (' + w + ')' : ''); };
// Nachtragen/Ändern: Grund ist Pflicht (außer Chef), der Standort beim Eintragen wird mitgespeichert
const NEED_REASON = 'Bitte einen Grund angeben, z. B. „Stempeln vergessen“. Den sieht der Chef.';
const reasonOk = note => chef() || note.length >= 3;
async function editLocation(btn) {
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = t('Standort wird ermittelt …'); }
  try { return await locate(); }
  catch (e) { if (chef()) return null; throw new Error(locErr(e) + ' ' + t('Ohne Standort kann nicht nachgetragen oder geändert werden.')); }
  finally { if (btn) { btn.disabled = false; btn.textContent = label; } }
}
function stampRow(s) {
  const mark = s.deleted ? `<span class="tag red">${t('gelöscht')}</span>`
    : s.manual ? `<span class="tag orange">${t('nachgetragen')}</span>`
    : s.edited ? `<span class="tag orange">${s.origAt ? t('geändert, vorher {c}', { c: clock(s.origAt) }) : t('geändert')}</span>` : '';
  const by = s.edited && s.editedBy && s.editedBy !== s.uid ? ` <span class="tag">${t('vom Chef')}</span>` : '';
  const where = s.place ? '📍 ' + esc(s.place) : s.loc ? (s.dist != null ? '📍 ' + t('außerhalb, {d}', { d: dist(s.dist) }) : '📍 ' + t('Standort')) : s.manual ? '' : '📍 ' + t('ohne Standort');
  const ew = editWhere(s), ml = s.loc || s.editLoc;
  return `<div class="item ${s.deleted ? 'del' : ''}">
    <button class="itemmain" onclick="editStamp('${s.id}')"><span class="t">${clock(s.at)}</span><span class="grow"><b>${nm(s.type)}</b><span class="muted small">${where} ${mark}${by}${ew ? ' · 📱 ' + esc(ew) : ''}${s.note ? ' · ' + esc(s.note) : ''}</span></span></button>
    ${ml && chef() ? `<a class="small" href="${mapUrl(ml)}" target="_blank" rel="noopener">${t('Karte')}</a>` : ''}
  </div>`;
}

// ---------- Zeiten ----------
const KIND = { tag: 'Tag', woche: 'Woche', monat: 'Monat' };
function rangeLabel(kind, r) {
  if (kind === 'tag') return dayStart(Date.now()) === r.from ? t('Heute') : new Date(r.from).toLocaleDateString(loc(), { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  if (kind === 'woche') return t('KW {k} · {a} bis {b}', { k: kw(r.from), a: day(r.from), b: day(r.to - 1) });
  return monthName(r.from);
}
function setKind(k) { view.kind = k; render(); }
function move(n) { view.t = moveRange(view.kind, view.t, n); render(); }
function openDay(ms) { view = { kind: 'tag', t: ms }; render(); $('#app').scrollTop = 0; }

function zeitenHtml(list, who) {
  const r = range(view.kind, view.t), sh = shifts(list, Date.now(), pauschal()).filter(s => s.start >= r.from && s.start < r.to);
  const total = sh.reduce((n, s) => n + s.work, 0);
  const myAbs = absences.filter(a => a.uid === (who ? who.uid : me.uid));
  const ad = absenceDays(myAbs, r.from, r.to), absText = absSummaryL(ad);
  // Prüfung nur, wenn der Chef einen Mitarbeiter ansieht
  const rv = who ? review(list, myAbs, r.from, r.to, { joined: who.joined, anywhere: mayStampAnywhere(who) }) : null;
  const dayLevel = k => rv ? rv.items.filter(i => dayStart(i.t) === k).reduce((m, i) => LEVEL[i.level] > LEVEL[m] ? i.level : m, 'ok') : null;
  let body;
  if (view.kind === 'tag') {
    const raw = list.filter(s => s.at >= r.from && s.at < r.to).sort((a, b) => a.at - b.at);
    const pause = sh.reduce((n, s) => n + s.pause, 0);
    dayMap = { groups: mapGroups(raw), path: true };
    body = (feiertag(r.from) ? `<div class="list">${ftRow(r.from)}</div>` : '') + (ad.length ? `<div class="list">${ad.map(absRow).join('')}</div>` : '')
      + (raw.length ? `${dayMap.groups.length ? `<div id="daymap" class="daymap" aria-label="${t('Karte mit den Stempelorten des Tages')}"></div>` : ''}<div class="list">${raw.map(stampRow).join('')}</div>${pause ? `<p class="muted small">${t(sh.some(s => s.pauschal) ? 'Pause gesamt: {h} (pauschal)' : 'Pause gesamt: {h}', { h: hmL(pause) })}</p>` : ''}`
        : ad.length ? '' : rv?.items.some(i => i.kind === 'missing') ? `<div class="list">${missRow(r.from)}</div>` : `<p class="muted center">${t('Keine Stempel an diesem Tag.')}</p>`);
  } else {
    const rows = new Map();
    const at = k => { if (!rows.has(k)) rows.set(k, { ss: [], ad: [] }); return rows.get(k); };
    for (const s of sh) at(dayStart(s.start)).ss.push(s);
    for (const a of ad) at(a.t).ad.push(a);
    // Feiertage an Werktagen, an denen nicht gearbeitet wurde
    for (let d = r.from; d < r.to; d = dayStart(d + 36 * 3600e3)) { const wd = new Date(d).getDay(); if (wd && wd !== 6 && feiertag(d) && !rows.get(d)?.ss.length) at(d).ft = true; }
    if (rv) for (const i of rv.items) if (i.kind === 'missing') at(i.t).miss = true;
    body = rows.size ? `<div class="list">${[...rows].sort((x, y) => x[0] - y[0]).map(([k, x]) => (x.ss.length ? dayRow(k, x.ss, list, dayLevel(k)) : '') + x.ad.map(absRow).join('') + (x.ft ? ftRow(k) : '') + (x.miss ? missRow(k) : '')).join('')}</div>` : `<p class="muted center">${t('Keine Zeiten in diesem Zeitraum.')}</p>`;
  }
  const admin = who && who.uid !== me.uid ? `<h2>${t('Mitarbeiter')}</h2>
    <p class="muted small">${who.privacyAt ? t('Datenschutz-Hinweis bestätigt am {d} Uhr.', { d: dateTime(who.privacyAt) }) : t('Datenschutz-Hinweis noch nicht bestätigt.')}</p>
    ${who.role === 'chef' ? '' : `<p class="muted small">${t(who.anywhere ? 'Darf überall stempeln.' : 'Darf Start und Feierabend nur an den Stempelorten stempeln.')}${!who.anywhere && (firm.places || []).length > 1 ? ' ' + t('Stempelorte: {p}', { p: myPlaces(firm.places, who.uid).map(p => esc(p.name)).join(', ') }) : ''}</p>
    <button class="btn" onclick="toggleAnywhere()">${t(who.anywhere ? 'Nur noch an Stempelorten stempeln' : 'Überall stempeln erlauben')}</button>`}
    <button class="btn" onclick="toggleChef()">${who.role === 'chef' ? t('Chef-Rechte entfernen') : t('Zum Chef machen')}</button>
    <button class="btn danger" onclick="removeMember()">${t('Aus der Firma entfernen')}</button>` : '';
  return `${who ? `<button class="back" onclick="closeMember()">‹ ${t('Team')}</button><h1>${esc(who.name)}</h1>` : `<h1>${t('Meine Zeiten')}</h1>`}
    <div class="seg" role="tablist">${Object.keys(KIND).map(k => `<button role="tab" aria-selected="${view.kind === k}" class="${view.kind === k ? 'on' : ''}" onclick="setKind('${k}')">${t(KIND[k])}</button>`).join('')}</div>
    <div class="nav"><button onclick="move(-1)" aria-label="${t('Voriger Zeitraum')}">‹</button><span>${rangeLabel(view.kind, r)}</span><button onclick="move(1)" aria-label="${t('Nächster Zeitraum')}">›</button></div>
    <div class="sum"><span class="muted">${t('Arbeitszeit')}</span><b>${hmL(total)}</b></div>
    ${absText ? `<p class="muted small abssum">${absText}</p>` : ''}
    ${locked(r.from) ? `<p class="muted small">🔒 ${t('Abgeschlossen, Änderungen nicht mehr möglich.')}</p>` : ''}
    ${rv ? `<h2>${t('Auffälligkeiten')}</h2>${rv.items.length ? `<div class="list">${rv.items.map(reviewLine).join('')}</div>` : `<div class="list"><div class="item"><span class="dot lv-ok"></span><span class="grow"><b>${t('Alles in Ordnung')}</b><span class="muted small">${t('In diesem Zeitraum wurde normal gestempelt.')}</span></span></div></div>`}<h2>${t('Zeiten')}</h2>` : ''}
    ${body}
    <div class="row2"><button class="btn" onclick="addSheet()">${t('Zeit nachtragen')}</button><button class="btn" onclick="exportPdf()">${t('PDF teilen')}</button></div>
    <button class="btn" onclick="absSheet()">${t('Urlaub oder krank eintragen')}</button>
    ${admin}`;
}
function ftRow(k) {
  return `<div class="item"><span class="t">${day(k)}</span><span class="grow"><b>${t(feiertag(k))}</b><span class="muted small">${t('Feiertag')}</span></span><span class="tag">${t('Feiertag')}</span></div>`;
}
function absRow(d) {
  return `<button class="item" onclick="absEdit('${d.id}')"><span class="t">${day(d.t)}</span><span class="grow"><b>${ab(d.kind)}</b><span class="muted small">${t('ganztägig')}</span></span><span class="tag ${d.kind === 'krank' ? 'red' : 'blue'}">${ab(d.kind)}</span></button>`;
}

// ---------- Urlaub / Krank: trägt jeder selbst ein, der Chef sieht es ----------
const isoDay = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function absSheet() {
  const d = isoDay(view.kind === 'tag' ? view.t : Date.now());
  openSheet(`<h2>${t('Urlaub oder krank')}${other ? ' · ' + esc(other.name) : ''}</h2>
    <label>${t('Was?')}<select id="akind">${Object.keys(ABS).map(k => `<option value="${k}">${ab(k)}</option>`).join('')}</select></label>
    <div class="row2"><label>${t('Von')}<input id="afrom" type="date" value="${d}"></label><label>${t('Bis')}<input id="ato" type="date" value="${d}"></label></div>
    <label>${t('Notiz (optional)')}<input id="anote" placeholder="${t('z. B. Krankmeldung liegt vor')}"></label>
    <p class="hint">${t('Gezählt werden nur Montag bis Freitag. Der Chef sieht den Eintrag.')}</p>
    <button class="btn primary" onclick="saveAbs()">${t('Speichern')}</button>`);
}
async function saveAbs() {
  const day0 = v => v ? new Date(`${v}T00:00`).getTime() : NaN;
  const from = day0($('#afrom').value), to = day0($('#ato').value);
  if (!from || !to) return toast(t('Bitte Von und Bis angeben.'), true);
  if (to < from) return toast(t('„Bis“ liegt vor „Von“.'), true);
  if (to - from > 62 * 864e5) return toast(t('Höchstens zwei Monate auf einmal eintragen.'), true);
  if (locked(from)) return toast(t(LOCKED_MSG), true);
  const uid = other ? other.uid : me.uid;
  try {
    await db.collection(`firms/${firm.id}/absences`).add({ uid, kind: $('#akind').value, from: fromMs(from), to: fromMs(to), note: $('#anote').value.trim(), createdBy: me.uid, createdAt: TS(), deleted: false });
    closeSheet(); toast(t('Eingetragen'));
  } catch (e) { fail(e); }
}
function absEdit(id) {
  const a = absences.find(x => x.id === id);
  if (!a) return;
  const n = absenceDays([a], 0, Infinity).length;
  openSheet(`<h2>${ab(a.kind)}</h2>
    <p>${day(a.from)}${a.to > a.from ? ' – ' + day(a.to) : ''} · ${daysL(n)}</p>
    ${a.note ? `<p class="muted">${esc(a.note)}</p>` : ''}
    <p class="hint">${t(a.createdBy !== a.uid ? 'Vom Chef eingetragen am {d} Uhr.' : 'Eingetragen am {d} Uhr.', { d: dateTime(a.createdAt) })}</p>
    ${locked(a.from) ? `<p class="warn">${t(LOCKED_MSG)}</p>` : `<button class="btn danger" onclick="delAbs('${id}')">${t('Eintrag entfernen')}</button>`}`);
}
async function delAbs(id) {
  try { await db.doc(`firms/${firm.id}/absences/${id}`).update({ deleted: true, deletedBy: me.uid, deletedAt: TS() }); closeSheet(); toast(t('Entfernt')); }
  catch (e) { fail(e); }
}
function missRow(k) {
  return `<button class="item" onclick="openDay(${k})"><span class="dot lv-bad"></span><span class="t">${day(k)}</span><span class="grow"><b>${t('Nicht gestempelt')}</b></span></button>`;
}
function dayRow(k, ss, list, lvl) {
  const work = ss.reduce((n, s) => n + s.work, 0), pause = ss.reduce((n, s) => n + s.pause, 0);
  const edited = list.some(x => x.edited && dayStart(x.at) === k), missing = ss.some(s => s.unclosed);
  const times = ss.map(s => `${clock(s.start)}–${s.running ? t('läuft') : s.unclosed ? '?' : clock(s.end)}`).join(', ');
  return `<button class="item" onclick="openDay(${k})">${lvl ? `<span class="dot lv-${lvl}"></span>` : ''}<span class="t">${day(k)}</span><span class="grow">${times}<span class="muted small">${t(ss.some(s => s.pauschal) ? 'Pause {h} (pauschal)' : 'Pause {h}', { h: hmL(pause) })}${edited ? ` <span class="tag orange">${t('geändert')}</span>` : ''}${missing ? ` <span class="tag red">${t('Feierabend fehlt')}</span>` : ''}</span></span><b>${hmL(work)}</b></button>`;
}

// Bearbeiten: Jede Änderung setzt edited = true und behält die Originalzeit (firestore.rules erzwingt das)
const findStamp = id => [...stamps, ...(other ? other.stamps : []), ...teamStamps, ...changes].find(s => s.id === id);
function editStamp(id) {
  const s = findStamp(id);
  if (!s) return;
  const placeLine = s.place ? t('bei {p}', { p: esc(s.place) }) : s.dist != null ? t('außerhalb') : t('mit Standort');
  openSheet(`<h2>${t('{s} bearbeiten', { s: nm(s.type) })}</h2>
    ${s.origAt ? `<p class="hint">${t('Ursprünglich gestempelt: {d} Uhr', { d: dateTime(s.origAt) })}</p>` : ''}
    ${s.loc ? `<p class="hint">${t('Gestempelt {w}', { w: placeLine })} (±${s.loc.acc} m) · <a href="${mapUrl(s.loc)}" target="_blank" rel="noopener">${t('Auf der Karte')}</a></p>` : ''}
    ${s.edited && s.editedAt ? `<p class="hint">${t(s.manual ? 'Nachgetragen am {d} Uhr' : 'Zuletzt geändert am {d} Uhr', { d: dateTime(s.editedAt) })}${s.editLoc ? `, ${esc(editWhere(s))} (±${s.editLoc.acc} m) · <a href="${mapUrl(s.editLoc)}" target="_blank" rel="noopener">${t('Auf der Karte')}</a>` : ''}</p>` : ''}
    ${locked(s.at) ? `<p><b>${clock(s.at)}</b>, ${day(s.at)}${s.note ? ' · ' + esc(s.note) : ''}</p><p class="warn">${t(LOCKED_MSG)}</p>` : `
    <label>${t('Art')}<select id="etype">${Object.keys(NAMES).map(k => `<option value="${k}" ${k === s.type ? 'selected' : ''}>${nm(k)}</option>`).join('')}</select></label>
    <label>${t('Datum und Uhrzeit')}<input id="eat" type="datetime-local" value="${localInput(s.at)}"></label>
    <label>${t(chef() ? 'Grund, sieht der Chef' : 'Grund (Pflicht), sieht der Chef')}<input id="enote" value="${esc(s.note || '')}" placeholder="${t('z. B. Stempeln vergessen')}"></label>
    <p class="hint">${t('Jede Änderung wird markiert. Der Chef sieht sie mit Grund und dem Ort, an dem du sie machst.')}</p>
    <button class="btn primary" onclick="saveEdit('${id}', undefined, this)">${t('Speichern')}</button>
    ${s.deleted ? `<button class="btn" onclick="saveEdit('${id}', false, this)">${t('Wiederherstellen')}</button>` : `<button class="btn danger" onclick="saveEdit('${id}', true, this)">${t('Stempel löschen')}</button>`}`}`);
}
async function saveEdit(id, del, btn) {
  const s = findStamp(id), at = new Date($('#eat').value).getTime();
  if (!at) return toast(t('Bitte Datum und Uhrzeit angeben.'), true);
  if (locked(at)) return toast(t(LOCKED_MSG), true);
  const type = $('#etype').value, note = $('#enote').value.trim(), sameMinute = Math.floor(at / 60000) === Math.floor(s.at / 60000);
  if (del === undefined && sameMinute && type === s.type && note === (s.note || '')) return closeSheet();
  if (!reasonOk(note)) { $('#enote').focus(); return toast(t(NEED_REASON), true); }
  try {
    const editLoc = await editLocation(btn);
    const upd = { type, at: sameMinute ? s.raw.at : fromMs(at), note, edited: true, origAt: s.edited ? s.raw.origAt : s.raw.at, editedBy: me.uid, editedAt: TS(), editLoc };
    if (del !== undefined) upd.deleted = del;
    await db.doc(`firms/${firm.id}/stamps/${id}`).update(upd); closeSheet(); toast(t(del ? 'Stempel gelöscht' : 'Gespeichert'));
  } catch (e) { e.code ? fail(e) : toast(e.message, true); }
}

function addSheet() {
  const date = isoDay(range('tag', view.kind === 'tag' ? view.t : Date.now()).from);
  openSheet(`<h2>${t('Zeit nachtragen')}${other ? ' · ' + esc(other.name) : ''}</h2>
    <label>${t('Was?')}<select id="mtype" onchange="manualFields()"><option value="schicht">${t('Ganze Arbeitszeit')}</option>${Object.keys(NAMES).map(k => `<option value="${k}">${t('Nur {s}', { s: nm(k) })}</option>`).join('')}</select></label>
    <label>${t('Datum')}<input id="mdate" type="date" value="${date}"></label>
    <div id="mfields"></div>
    <label>${t(chef() ? 'Grund, sieht der Chef' : 'Grund (Pflicht), sieht der Chef')}<input id="mnote" placeholder="${t('z. B. Stempeln vergessen')}"></label>
    <p class="hint">${t('Nachgetragene Zeiten sind für den Chef als „nachgetragen“ markiert, mit Grund und dem Ort, an dem du sie einträgst.')}</p>
    <button class="btn primary" onclick="saveManual(this)">${t('Speichern')}</button>`);
  manualFields();
}
function manualFields() {
  $('#mfields').innerHTML = $('#mtype').value === 'schicht'
    ? `<div class="row2"><label>${t('Von')}<input id="mfrom" type="time" value="07:00"></label><label>${t('Bis')}<input id="mto" type="time" value="16:00"></label></div>
       <label>${t('Pause in Minuten')}<input id="mpause" type="number" min="0" step="5" value="30" inputmode="numeric"></label>`
    : `<label>${t('Uhrzeit')}<input id="mfrom" type="time" value="07:00"></label>`;
}
async function saveManual(btn) {
  const kind = $('#mtype').value, date = $('#mdate').value, at = hhmm => new Date(`${date}T${hhmm}`).getTime();
  const from = at($('#mfrom').value);
  if (!date || !from) return toast(t('Bitte Datum und Uhrzeit angeben.'), true);
  if (locked(from)) return toast(t(LOCKED_MSG), true);
  let list = [[kind, from]];
  if (kind === 'schicht') {
    let to = at($('#mto').value);
    if (!to) return toast(t('Bitte das Ende angeben.'), true);
    if (to <= from) to += 864e5;   // über Mitternacht
    const p = Math.max(0, +$('#mpause').value || 0) * 60000;
    if (p >= to - from) return toast(t('Die Pause ist länger als die Arbeitszeit.'), true);
    const ps = Math.round((from + (to - from) / 2 - p / 2) / 60000) * 60000;   // Pause in die Mitte legen
    list = [['start', from], ...(p ? [['pause', ps], ['weiter', ps + p]] : []), ['ende', to]];
  }
  const note = $('#mnote').value.trim(), uid = other ? other.uid : me.uid, b = db.batch();
  if (!reasonOk(note)) { $('#mnote').focus(); return toast(t(NEED_REASON), true); }
  try {
    const editLoc = await editLocation(btn);
    for (const [type, ms] of list) b.set(db.collection(`firms/${firm.id}/stamps`).doc(),
      { uid, type, at: fromMs(ms), loc: null, place: null, dist: null, edited: true, manual: true, origAt: null, editedBy: me.uid, editedAt: TS(), note, editLoc });
    await b.commit(); closeSheet(); toast(t('Nachgetragen')); view = { kind: 'tag', t: from }; render();
  } catch (e) { e.code ? fail(e) : toast(e.message, true); }
}

// ---------- PDF / CSV ----------
// Exporte bleiben deutsch: Lohnbüro und Lexware sind deutsch, und die PDF-Standardschrift kann kein Kyrillisch
function inGerman(fn) { const l = LANG; LANG = 'de'; try { return fn(); } finally { LANG = l; } }
const placeText = s => s ? (s.place || (s.loc ? (s.dist != null ? t('außerhalb {d}', { d: dist(s.dist) }) : t('Standort')) : s.manual ? t('nachgetragen') : '–')) : '';
async function makePdf(people, r, label, fileName) {
  if (!window.jspdf?.jsPDF) return toast(t('Das PDF-Modul ist nicht geladen. Öffne die App einmal mit Internet.'), true);
  const blob = inGerman(() => {
    const doc = new jspdf.jsPDF();
    people.forEach((p, i) => {
      if (i) doc.addPage();
      const sh = shifts(p.list, Date.now(), pauschal()).filter(s => s.start >= r.from && s.start < r.to), total = sh.reduce((n, s) => n + s.work, 0);
      const ad = absenceDays(p.abs, r.from, r.to);
      doc.setFontSize(16); doc.text(`Arbeitszeiten ${p.name}`, 14, 18);
      doc.setFontSize(10); doc.text(`${firm.name} · ${label}`, 14, 25);
      const rows = sh.map(s => {
        const end = s.stamps.find(x => x.type === 'ende');
        const hint = [fixText(s.stamps), s.unclosed ? 'Feierabend fehlt' : s.running ? 'läuft noch' : ''].filter(Boolean).join(', ');
        return [s.start, [day(s.start), clock(s.start), s.running ? '' : s.unclosed ? '?' : clock(s.end), hm(s.pause), hm(s.work), placeText(s.stamps[0]) + (end ? ' / ' + placeText(end) : ''), hint]];
      }).concat(ad.map(a => [a.t, [day(a.t), '', '', '', '', '', ABS[a.kind] + ', ganztägig']]));
      const body = rows.sort((x, y) => x[0] - y[0]).map(x => x[1]);
      doc.autoTable({ startY: 30, head: [['Datum', 'Beginn', 'Ende', 'Pause', 'Arbeit', 'Ort Start / Ende', 'Hinweis']], body,
        foot: [['Summe', '', '', '', hm(total), '', absSummary(ad)]], styles: { fontSize: 9 }, headStyles: { fillColor: [30, 30, 30] }, footStyles: { fillColor: [235, 235, 235], textColor: 20 } });
      doc.setFontSize(8);
      doc.text(`Erstellt am ${dateTime(Date.now())} Uhr. „geändert“ und „nachgetragen“ = von Hand korrigiert, Original in der App einsehbar.${locked(r.from) ? ' Monat abgeschlossen.' : ''}`, 14, doc.lastAutoTable.finalY + 8);
    });
    return doc.output('blob');
  });
  return shareFile(new File([blob], fileName, { type: 'application/pdf' }));
}
// Lexware lohn+gehalt / Excel: eine Zeile pro Schicht bzw. Abwesenheitstag, Dezimalstunden
function makeCsv(people, r, label, fileName) {
  const text = inGerman(() => {
    const lines = [csvLine(['Name', 'Datum', 'Beginn', 'Ende', 'Pause (Std.)', 'Arbeitszeit (Std.)', 'Abwesenheit', 'Hinweis'])];
    const date = ms => new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    for (const p of people) {
      const sh = shifts(p.list, Date.now(), pauschal()).filter(s => s.start >= r.from && s.start < r.to);
      const rows = sh.map(s => [s.start, [p.name, date(s.start), clock(s.start), s.running || s.unclosed ? '' : clock(s.end), hours(s.pause), hours(s.work), '',
        [fixText(s.stamps), s.unclosed ? 'Feierabend fehlt' : s.running ? 'läuft noch' : ''].filter(Boolean).join(', ')]])
        .concat(absenceDays(p.abs, r.from, r.to).map(a => [a.t, [p.name, date(a.t), '', '', '', '', ABS[a.kind], '']]));
      rows.sort((x, y) => x[0] - y[0]).forEach(x => lines.push(csvLine(x[1])));
    }
    return lines.join('\r\n') + '\r\n';
  });
  // BOM, damit Excel und Lexware Umlaute richtig lesen
  return shareFile(new File(['﻿' + text], fileName, { type: 'text/csv' }));
}
async function shareFile(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file], title: file.name }); }
    catch (e) { if (e.name === 'AbortError') return; }   // NotAllowedError u. a. → Download
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const safe = s => s.replace(/[^\wäöüÄÖÜß -]/g, '').trim().replace(/\s+/g, '-');
function exportPdf() {
  const r = range(view.kind, view.t), who = other || { uid: me.uid, name: myName(), stamps }, label = inGerman(() => rangeLabel(view.kind, r));
  makePdf([{ name: who.name, list: who.stamps, abs: absences.filter(a => a.uid === who.uid) }], r, label, `Arbeitszeiten-${safe(who.name)}-${safe(label)}.pdf`);
}
let exportKind = 'pdf';
function exportAllSheet(kind = 'pdf') {
  exportKind = kind;
  const d = new Date(); if (d.getDate() <= 10) d.setMonth(d.getMonth() - 1);   // Anfang des Monats meist der Vormonat
  openSheet(`<h2>${t(kind === 'csv' ? 'Lexware-Export (CSV), alle Mitarbeiter' : 'Monat als PDF, alle Mitarbeiter')}</h2>
    <label>${t('Monat')}<input id="xmonth" type="month" value="${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}"></label>
    ${kind === 'csv' ? `<p class="hint">${t('Eine Zeile pro Schicht und pro Urlaubs- oder Krankheitstag, Stunden als Dezimalzahl (8,25). In Lexware lohn+gehalt über den Import-Assistenten die Spalten einmal zuordnen.')}</p>` : ''}
    <p class="hint">${t('Die Datei ist immer auf Deutsch, für Lohnbüro und Lexware.')}</p>
    <div id="xout"><button class="btn primary" onclick="exportAllLoad()">${t(kind === 'csv' ? 'CSV erstellen' : 'PDF erstellen')}</button></div>`);
}
let exportData = null;
async function exportAllLoad() {
  const [y, m] = $('#xmonth').value.split('-').map(Number);
  if (!y) return;
  const r = range('monat', new Date(y, m - 1, 1).getTime());
  $('#xout').innerHTML = `<p class="muted">${t('Lädt …')}</p>`;
  try {
    const s = await db.collection(`firms/${firm.id}/stamps`).where('at', '>=', fromMs(r.from)).where('at', '<', fromMs(r.to)).get();
    const all = s.docs.map(toStamp), label = inGerman(() => rangeLabel('monat', r));
    const gone = former.filter(x => all.some(st => st.uid === x.uid)).map(x => ({ ...x, name: x.name + ' (ehemalig)' }));
    const people = [...team, ...gone].sort((a, b) => a.name.localeCompare(b.name)).map(x => ({ name: x.name, list: all.filter(st => st.uid === x.uid), abs: absences.filter(a => a.uid === x.uid) }));
    exportData = [people, r, label, `Arbeitszeiten-${safe(firm.name)}-${safe(label)}.${exportKind}`];
    // Teilen braucht einen frischen Tipp (Safari), darum zweiter Knopf statt direkt teilen
    $('#xout').innerHTML = `<button class="btn primary" onclick="${exportKind === 'csv' ? 'makeCsv' : 'makePdf'}(...exportData)">${t(exportKind === 'csv' ? 'CSV teilen ({n} Personen)' : 'PDF teilen ({n} Personen)', { n: people.length })}</button>`;
  } catch (e) { fail(e); $('#xout').innerHTML = ''; }
}

// ---------- Prüfung (nur Chef): grün = alles normal, orange = nachgetragen/geändert/ohne Ort, rot = gelöscht/nicht gestempelt ----------
const memberStamps = uid => { const m = new Map(); [...teamStamps, ...changes].filter(x => x.uid === uid).forEach(x => m.set(x.id, x)); return [...m.values()]; };
const joinedMs = m => m?.joined?.toMillis?.() || 0;
const week7 = () => ({ from: dayStart(Date.now() - 6 * 864e5), to: range('tag', Date.now()).to });
const REVIEW_TEXT = { deleted: '{n}× gelöscht', missing: '{n}× nicht gestempelt', manual: '{n}× nachgetragen', edited: '{n}× geändert', unclosed: '{n}× Feierabend fehlt', noloc: '{n}× ohne Standort', outside: '{n}× außerhalb' };
const reviewSummary = items => Object.keys(REVIEW_TEXT).map(k => [k, items.filter(i => i.kind === k).length]).filter(([, n]) => n).map(([k, n]) => t(REVIEW_TEXT[k], { n })).join(' · ');
function reviewLine(i) {
  const s = i.s, at = s ? `${nm(s.type)} ${clock(s.at)}` : '';
  const txt = {
    deleted: () => t('{s} gelöscht', { s: at }),
    manual: () => t('{s} nachgetragen', { s: at }),
    edited: () => s.origAt ? t('{s} geändert, vorher {c}', { s: at, c: clock(s.origAt) }) : t('{s} geändert', { s: at }),
    noloc: () => t('{s} ohne Standort', { s: at }),
    outside: () => t('{s} außerhalb, {d}', { s: at, d: dist(s.dist) }),
    unclosed: () => t('Feierabend fehlt'),
    missing: () => t('Nicht gestempelt'),
  }[i.kind]();
  const extra = [s && editWhere(s) ? '📱 ' + esc(editWhere(s)) : '', s?.editedBy && s.editedBy !== s.uid ? t('vom Chef') : '', s?.note ? esc(s.note) : ''].filter(Boolean).join(' · ');
  return `<button class="item" onclick="openDay(${dayStart(i.t)})"><span class="dot lv-${i.level}" aria-label="${t(i.level === 'bad' ? 'rot' : 'orange')}"></span><span class="t">${day(i.t)}</span><span class="grow"><b>${esc(txt)}</b>${extra ? `<span class="muted small">${extra}</span>` : ''}</span></button>`;
}

// ---------- Team (nur Chef) ----------
// Mitarbeiterliste (Punkt = letzte 7 Tage); Zähler für die Kachel
function teamRows() {
  const t0 = range('tag', Date.now()).from;
  const w7 = week7();
  let drin = 0, rot = 0, orange = 0;
  const html = team.slice().sort((a, b) => a.name.localeCompare(b.name)).map(m => {
    const mine = teamStamps.filter(s => s.uid === m.uid), { state, shift } = current(mine, Date.now(), pauschal());
    const rv = review(memberStamps(m.uid), absences.filter(a => a.uid === m.uid), w7.from, w7.to, { joined: joinedMs(m), anywhere: mayStampAnywhere(m) });
    const sum = rv.items.length ? reviewSummary(rv.items) : t('alles in Ordnung');
    const today = shifts(mine, Date.now(), pauschal()).filter(s => s.start >= t0).reduce((n, s) => n + s.work, 0);
    const last = mine.filter(s => !s.deleted).sort((a, b) => b.at - a.at)[0];
    const txt = state === 'arbeit' ? t('arbeitet seit {c}', { c: clock(shift.start) }) : state === 'pause' ? t('in Pause') : last?.type === 'ende' && last.at >= t0 ? t('Feierabend {c}', { c: clock(last.at) }) : t('nicht eingestempelt');
    const where = shift ? placeText(shift.stamps[0]) : '';
    if (state !== 'aus') drin++;
    if (rv.level === 'bad') rot++; else if (rv.level === 'warn') orange++;
    return `<button class="item" onclick="openMember('${m.uid}')"><span class="dot lv-${rv.level}" aria-label="${t({ ok: 'grün', warn: 'orange', bad: 'rot' }[rv.level])}"></span><span class="grow"><b>${esc(m.name)}${m.role === 'chef' ? ` <span class="tag">${t('Chef')}</span>` : ''}</b><span class="muted small">${txt}${where ? ' · 📍 ' + esc(where) : ''}</span><span class="small rv lv-${rv.level}">${sum}</span></span><b>${hmL(today)}</b></button>`;
  }).join('');
  return { html, drin, rot, orange };
}
// Fenster mit allen Mitarbeitern; bleibt beim Neuzeichnen aktuell
let teamOffen = false;
function teamListe() {
  const tr = teamRows();
  openSheet(`<h2>${t('Mitarbeiter')}</h2>
    <div class="list">${tr.html || `<p class="muted item">${t('Noch niemand da. Lade deine Mitarbeiter ein.')}</p>`}</div>
    <p class="muted small legend">${t('Punkt = letzte 7 Tage: grün alles normal, orange nachgetragen, geändert oder ohne Standort, rot gelöscht oder nicht gestempelt.')}</p>`, 'Schließen');
  teamOffen = true;
}
function teamHtml() {
  if (other) return zeitenHtml(other.stamps, other);
  const t0 = range('tag', Date.now()).from;
  const w7 = week7();
  const tr = teamRows();
  // Teamkarte: alle Stempel von heute, Etikett mit Vorname
  const first = uid => (team.find(x => x.uid === uid)?.name || '?').split(' ')[0];
  const todayLoc = teamStamps.filter(s => s.at >= t0 && s.loc && !s.deleted).map(s => ({ ...s, who: first(s.uid) }));
  dayMap = { groups: mapGroups(todayLoc), path: false };
  // Monatsabschluss: als Nächstes der Monat nach dem letzten Abschluss (anfangs der Vormonat), nie der laufende
  const lk = lockMs(), cur = range('monat', Date.now()).from, next = range('monat', lk || cur - 1);
  return `<h1>${t('Team')}</h1>
    <div class="kacheln"><button class="kachel" onclick="teamListe()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.7 3 2.5 3.5 5.2"/></svg><span class="grow"><b>${t('Mitarbeiter')} (${team.length})</b><span class="muted small">${[t('{n} eingestempelt', { n: tr.drin }), tr.rot ? t('{n}× rot', { n: tr.rot }) : '', tr.orange ? t('{n}× orange', { n: tr.orange }) : ''].filter(Boolean).join(' · ')}</span></span><span class="chev" aria-hidden="true">›</span></button></div>
    <button class="btn primary" onclick="inviteSheet()">＋ ${t('Mitarbeiter einladen')}</button>
    ${todayLoc.length ? `<h2>${t('Heute auf der Karte')}</h2><div id="daymap" class="daymap" aria-label="${t('Karte mit allen Stempeln des Teams von heute')}"></div>` : ''}
    <h2>${t('Abrechnung')}</h2>
    <div class="row2"><button class="btn" onclick="exportAllSheet('pdf')">${t('Monat als PDF')}</button><button class="btn" onclick="exportAllSheet('csv')">${t('Lexware (CSV)')}</button></div>
    <div class="box">
      <p class="small" style="margin-top:0">${lk ? '🔒 ' + t('Abgeschlossen bis einschließlich <b>{m}</b>. Diese Zeiten kann niemand mehr ändern.', { m: monthName(lk - 1) }) : t('Noch kein Monat abgeschlossen. Nach dem Abschluss kann niemand mehr Zeiten in dem Monat ändern oder nachtragen.')}</p>
      ${next.to <= cur ? `<button class="btn primary" onclick="lockMonth()">${t('{m} abschließen', { m: monthName(next.from) })}</button>` : ''}
      ${lk ? `<button class="link" onclick="unlockMonth()">${t('{m} wieder öffnen', { m: monthName(lk - 1) })}</button>` : ''}
    </div>
    <h2>${t('Einladen')}</h2>
    <div class="box"><div class="code">${esc(firm.code)}</div><p class="muted small center">${t('Teile den Link per WhatsApp. Wer ihn öffnet, hat den Code schon eingetragen.')}</p>
      <div class="row2"><button class="btn" onclick="inviteSheet()">${t('Link teilen')}</button><button class="btn" onclick="rotateCode()">${t('Neuer Code')}</button></div></div>`;
}
async function lockMonth() {
  const lk = lockMs(), next = range('monat', lk || range('monat', Date.now()).from - 1);
  if (next.to > Date.now()) return toast(t('Der laufende Monat kann erst nach Monatsende abgeschlossen werden.'), true);
  if (!confirm(t('{m} abschließen? Danach kann niemand mehr Zeiten in diesem Monat ändern, nachtragen oder Urlaub eintragen.', { m: monthName(next.from) }))) return;
  // lockStart = erster je abgeschlossener Monat, damit „wieder öffnen“ dort ganz aufhört statt ältere Monate zu sperren
  const upd = { lockedUntil: fromMs(next.to) };
  if (!firm.lockStart) upd.lockStart = fromMs(next.from);
  try { await db.doc('firms/' + firm.id).update(upd); toast(t('{m} ist abgeschlossen', { m: monthName(next.from) })); } catch (e) { fail(e); }
}
async function unlockMonth() {
  const lk = lockMs(), back = range('monat', lk - 1), del = firebase.firestore.FieldValue.delete;
  if (!confirm(t('{m} wieder öffnen? Dann können die Zeiten darin wieder geändert werden.', { m: monthName(back.from) }))) return;
  const all = back.from <= (firm.lockStart?.toMillis?.() || 0);
  try { await db.doc('firms/' + firm.id).update(all ? { lockedUntil: del(), lockStart: del() } : { lockedUntil: fromMs(back.from) }); toast(t('{m} ist wieder offen', { m: monthName(back.from) })); } catch (e) { fail(e); }
}
function openMember(uid) {
  closeSheet();
  const m = team.find(x => x.uid === uid);
  other = { uid, name: m.name, role: m.role, anywhere: m.anywhere === true, privacyAt: m.privacyAt?.toMillis?.() || null, joined: joinedMs(m), stamps: [], unsub: () => {} };
  other.unsub = db.collection(`firms/${firm.id}/stamps`).where('uid', '==', uid).onSnapshot(s => { if (other?.uid === uid) { other.stamps = s.docs.map(toStamp); render(); } }, fail);
  view = { kind: 'woche', t: Date.now() };
  render(); $('#app').scrollTop = 0;
}
function closeMember(quiet) { if (other) other.unsub(); other = null; if (!quiet) render(); }
async function toggleChef() {
  const role = other.role === 'chef' ? 'team' : 'chef';
  if (!confirm(t(role === 'chef' ? '{n} zum Chef machen? Chefs sehen alle Zeiten und können sie ändern.' : '{n} die Chef-Rechte entziehen?', { n: other.name }))) return;
  try { await db.doc(`firms/${firm.id}/members/${other.uid}`).update({ role }); other.role = role; render(); } catch (e) { fail(e); }
}
async function toggleAnywhere() {
  const on = !other.anywhere;
  if (!confirm(t(on ? '{n} darf dann überall stempeln, auch außerhalb der Stempelorte.' : '{n} darf dann Start und Feierabend nur noch an den Stempelorten stempeln.', { n: other.name }))) return;
  try { await db.doc(`firms/${firm.id}/members/${other.uid}`).update({ anywhere: on }); other.anywhere = on; render(); } catch (e) { fail(e); }
}
async function removeMember() {
  if (!confirm(t('{n} aus der Firma entfernen? Die gestempelten Zeiten bleiben gespeichert.', { n: other.name }))) return;
  try { await db.doc(`firms/${firm.id}/members/${other.uid}`).delete(); closeMember(); } catch (e) { fail(e); }
}
// Einladung in der Sprache des Chefs; der Link öffnet die App in der Sprache des Handys
const inviteLink = () => `${location.origin + location.pathname}?code=${firm.code}`;
const inviteText = () => t('Zeiterfassung {f}: Tipp auf den Link, melde dich an und tritt bei. {u}', { f: firm.name, u: inviteLink() });
function inviteSheet() {
  const txt = encodeURIComponent(inviteText());
  openSheet(`<h2>${t('Mitarbeiter einladen')}</h2>
    <p class="muted small">${t('Wer den Link öffnet, hat den Code {c} schon eingetragen.', { c: esc(firm.code) })}</p>
    <div class="box invite">${esc(inviteLink())}</div>
    ${navigator.share ? `<button class="btn primary" onclick="shareInvite()">${t('Teilen …')}</button>` : ''}
    <a class="btn" href="https://wa.me/?text=${txt}" target="_blank" rel="noopener">WhatsApp</a>
    <a class="btn" href="mailto:?subject=${encodeURIComponent(t('Einladung zur Zeiterfassung'))}&amp;body=${txt}">${t('E-Mail')}</a>
    <button class="btn" onclick="copyInvite()">${t('Link kopieren')}</button>`);
}
async function shareInvite() {
  try { await navigator.share({ text: inviteText() }); } catch (e) { if (e.name !== 'AbortError') copyInvite(); }
}
async function copyInvite() {
  try { await navigator.clipboard.writeText(inviteText()); toast(t('Link kopiert')); } catch { prompt(t('Einladung kopieren:'), inviteText()); }
}
async function rotateCode() {
  if (!confirm(t('Neuen Code erzeugen? Der alte Code funktioniert dann nicht mehr. Wer schon drin ist, bleibt drin.'))) return;
  try {
    const code = await freeCode(), b = db.batch();
    b.set(db.doc('codes/' + code), { firm: firm.id });
    b.update(db.doc('firms/' + firm.id), { code });
    b.delete(db.doc('codes/' + firm.code));
    await b.commit(); toast(t('Neuer Code: {c}', { c: code }));
  } catch (e) { fail(e); }
}
function placeSheet() {
  pin = null;
  openSheet(`<h2>${t('Stempelort hinzufügen')}</h2>
    <label>${t('Name')}<input id="pname" placeholder="${t('z. B. Halle')}"></label>
    <label>${t('Adresse')}</label>
    <div class="addr"><input id="paddr" placeholder="${t('z. B. Hauptstraße 1, Montabaur')}" autocomplete="street-address" enterkeyhint="search" onkeydown="if (event.key === 'Enter') findAddr()"><button class="btn small" onclick="findAddr()">${t('Suchen')}</button></div>
    <button class="btn" onclick="hereCoords()">📍 ${t('Meinen Standort übernehmen')}</button>
    <p class="hint" id="pacc">${t('Adresse eingeben oder in der Halle „Meinen Standort übernehmen“ tippen. Danach den Pin auf der Karte genau an die richtige Stelle schieben.')}</p>
    <div id="pmap" class="daymap pmap" hidden></div>
    <label>${t('Radius in Metern')}<input id="prad" type="number" value="150" min="30" max="2000" inputmode="numeric" oninput="if (pin) { pin.circle.setRadius(Math.max(30, +this.value || 0)); pinFit(); }"></label>
    <label>${t('Koordinaten')}<input id="pcoord" placeholder="50.12345, 6.12345" autocomplete="off" oninput="pinFromInput()"></label>
    <button class="btn primary" onclick="savePlace()">${t('Speichern')}</button>`);
}
// Karte im Fenster „Stempelort hinzufügen“: Pin verschieben oder auf die Karte tippen, Kreis zeigt den Radius
let pin = null;
const coordText = ll => `${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}`;
// Karte so zoomen, dass der ganze Radius-Kreis zu sehen ist
const pinFit = () => pin?.map._loaded && pin.map.fitBounds(pin.circle.getBounds(), { padding: [24, 24] });
async function setPin(lat, lng, writeInput = true) {
  if (writeInput) $('#pcoord').value = coordText({ lat, lng });
  try { await loadLeaflet(); } catch { return; }   // ohne Karte reichen die Koordinaten
  const el = $('#pmap');
  if (!el) return;
  el.hidden = false;
  if (!pin || pin.el !== el) {
    const map = L.map(el, { tap: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    const marker = L.marker([lat, lng], { draggable: true, autoPan: true }).addTo(map);
    const circle = L.circle([lat, lng], { radius: Math.max(30, +$('#prad').value || 150), color: '#0a84ff', weight: 2, fillOpacity: .12 }).addTo(map);
    const move = ll => { marker.setLatLng(ll); circle.setLatLng(ll); $('#pcoord').value = coordText(ll); };
    marker.on('drag', e => move(e.target.getLatLng()));
    map.on('click', e => move(e.latlng));
    pin = { el, map, marker, circle };
  }
  pin.marker.setLatLng([lat, lng]); pin.circle.setLatLng([lat, lng]);
  pin.map.invalidateSize();
  pin.map.setView([lat, lng], pin.map._loaded ? pin.map.getZoom() : 17);   // erst eine Ansicht, sonst kennt der Kreis seine Größe nicht
  pinFit();
}
function pinFromInput() {
  const m = $('#pcoord').value.match(/(-?\d+\.\d+)[,;\s]+(-?\d+\.\d+)/);
  if (m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180) setPin(+m[1], +m[2], false);
}
// Adresse → Koordinaten über OpenStreetMap (Nominatim); übertragen wird nur die eingegebene Adresse
async function findAddr() {
  const q = $('#paddr').value.trim();
  if (!q) return;
  $('#pacc').textContent = t('Suche Adresse …');
  try {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=de&accept-language=de&q=' + encodeURIComponent(q));
    const [hit] = r.ok ? await r.json() : [];
    if (!hit) { $('#pacc').textContent = t('Adresse nicht gefunden. Mit Ort versuchen, zum Beispiel „Hauptstraße 1, Montabaur“.'); return; }
    await setPin(+hit.lat, +hit.lon);
    $('#pacc').textContent = t('Gefunden. Schieb den Pin genau an die richtige Stelle, der Kreis zeigt den Radius.');
  } catch { $('#pacc').textContent = t('Die Adresssuche geht gerade nicht. Nimm deinen Standort oder trag Koordinaten ein.'); }
}
async function hereCoords() {
  $('#pacc').textContent = t('Suche Standort …');
  try { const l = await locate(); await setPin(l.lat, l.lng); $('#pacc').textContent = t('Gefunden, Genauigkeit ± {a} m.', { a: l.acc }) + (l.acc > 50 ? ' ' + t('Für einen genaueren Wert kurz warten und nochmal tippen.') : ''); }
  catch (e) { $('#pacc').textContent = locErr(e); }
}
async function savePlace() {
  const name = $('#pname').value.trim(), m = $('#pcoord').value.match(/(-?\d+\.\d+)[,;\s]+(-?\d+\.\d+)/), r = Math.round(+$('#prad').value);
  if (!name) return toast(t('Bitte einen Namen eintragen.'), true);
  if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) return toast(t('Koordinaten im Format 50.12345, 6.12345 eintragen.'), true);
  if (!(r >= 30 && r <= 2000)) return toast(t('Radius zwischen 30 und 2000 Metern.'), true);
  try { await db.doc('firms/' + firm.id).update({ places: [...(firm.places || []), { name, lat: +m[1], lng: +m[2], r }] }); kontoOpen('standort'); toast(t('Stempelort gespeichert')); }
  catch (e) { fail(e); }
}
async function delPlace(i) {
  const p = firm.places[i];
  if (!confirm(t('Stempelort „{p}“ entfernen?', { p: p.name }))) return;
  try { await db.doc('firms/' + firm.id).update({ places: firm.places.filter((_, j) => j !== i) }); kontoOpen('standort'); } catch (e) { fail(e); }
}
// Stempelorte (nur Chef, in Konto → Standort). Antippen öffnet den Ort mit der Zuweisung.
function placesHtml() {
  const ps = firm.places || [];
  const wer = p => !p.uids?.length ? t('alle Mitarbeiter') : t('{n} Mitarbeiter', { n: p.uids.filter(u => team.some(m => m.uid === u)).length });
  return `<h2>${t('Stempelorte')}</h2>
    ${ps.length ? `<div class="list">${ps.map((p, i) => `<button class="item" onclick="placeOpen(${i})"><span class="grow"><b>${esc(p.name)}</b><span class="muted small">${t('Radius {r} m', { r: p.r })}${ps.length > 1 ? ' · ' + wer(p) : ''}</span></span><span class="chev" aria-hidden="true">›</span></button>`).join('')}</div>`
      : `<p class="muted small">${t('Noch kein Ort. Solange keiner eingetragen ist, kann überall gestempelt werden.')}</p>`}
    <button class="btn" onclick="placeSheet()">${t('Stempelort hinzufügen')}</button>`;
}
// Ort mit Karte, Entfernen und (ab 2 Orten) „Wer stempelt hier?“; kein Haken = alle
function placeOpen(i) {
  const p = firm.places[i], ps = firm.places, staff = team.filter(m => m.role !== 'chef').sort((a, b) => a.name.localeCompare(b.name));
  openSheet(`<h2>${esc(p.name)}</h2>
    <p class="muted small">${t('Radius {r} m', { r: p.r })} · <a href="${mapUrl(p)}" target="_blank" rel="noopener">${t('Karte')}</a></p>
    ${ps.length > 1 ? `<h2>${t('Wer stempelt hier?')}</h2>
      ${staff.length ? `<div class="list">${staff.map(m => `<label class="item"><span class="grow"><b>${esc(m.name)}</b>${m.anywhere ? `<span class="muted small">${t('Darf überall stempeln.')}</span>` : ''}</span><input type="checkbox" role="switch" class="switch" aria-label="${esc(m.name)}" ${p.uids?.includes(m.uid) ? 'checked' : ''} onchange="placeAssign(${i}, '${m.uid}', this.checked)"></label>`).join('')}</div>` : `<p class="muted small">${t('Noch niemand da. Lade deine Mitarbeiter ein.')}</p>`}
      <p class="muted small">${t('Niemand ausgewählt: Alle Mitarbeiter können hier stempeln. Wer keinem Ort zugewiesen ist, kann an allen Orten stempeln.')}</p>` : ''}
    <button class="btn danger" onclick="delPlace(${i})">${t('Stempelort entfernen')}</button>`, 'Zurück');
  $('#sheet .card > .link:last-child').onclick = () => kontoOpen('standort');
}
async function placeAssign(i, uid, on) {
  const places = firm.places.map((p, j) => {
    if (j !== i) return p;
    const uids = (p.uids || []).filter(u => u !== uid).concat(on ? [uid] : []), q = { ...p, uids };
    if (!uids.length) delete q.uids;
    return q;
  });
  try { await db.doc('firms/' + firm.id).update({ places }); firm.places = places; } catch (e) { fail(e); placeOpen(i); }
}

// ---------- Konto: nach Themen gegliedert ----------
const APP_VERSION = '41';
// ---------- Übersicht (nur Chef): wer ist heute da, Statistik für Woche oder Monat ----------
let ueView = { kind: 'monat', t: Date.now() }, ueData = { key: '', stamps: null };
const ueMembers = () => team.map(m => ({ ...m, joined: joinedMs(m) }));
// Stempel des Zeitraums einmal laden (teamStamps reicht nur 8 Tage zurück)
async function ueLoad(r) {
  const key = firm.id + ':' + r.from + ':' + r.to;
  if (ueData.key === key) return;
  ueData = { key, stamps: null };
  try {
    const s = await db.collection(`firms/${firm.id}/stamps`).where('at', '>=', fromMs(r.from)).where('at', '<', fromMs(r.to)).get();
    if (ueData.key === key) { ueData.stamps = s.docs.map(toStamp); if (tab === 'uebersicht') render(); }
  } catch (e) { fail(e); }
}
function ueKind(k) { ueView.kind = k; render(); }
function ueMove(n) { ueView.t = moveRange(ueView.kind, ueView.t, n); render(); }
// Antippen: Zeiten des Mitarbeiters im selben Zeitraum
function ueMember(uid) { tab = 'team'; openMember(uid); view = { ...ueView }; render(); }
const UE = {
  da: ['tag green', 'Da'], feierabend: ['tag', 'Feierabend'], urlaub: ['tag blue', 'Urlaub'], krank: ['tag red', 'Krank'], fehlt: ['tag orange', 'Fehlt'], frei: ['tag', 'frei'], feiertag: ['tag', 'Feiertag'],
};
function uebersichtHtml() {
  const mem = ueMembers(), name = uid => team.find(m => m.uid === uid)?.name || '?';
  const heute = todayStatus(mem, teamStamps, absences, Date.now(), pauschal());
  const n = st => heute.filter(x => x.state === st).length;
  const order = ['da', 'feierabend', 'urlaub', 'krank', 'fehlt', 'feiertag', 'frei'];
  const info = x => x.state === 'da' ? t('seit {c}', { c: clock(x.since) }) + (x.pause ? ' · ' + t('in Pause') : '')
    : x.state === 'feierabend' ? t('{a} bis {b}', { a: clock(x.since), b: clock(x.until) })
    : x.state === 'fehlt' ? t('nicht eingestempelt') : '';
  const heuteRows = heute.slice().sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || name(a.uid).localeCompare(name(b.uid)))
    .map(x => `<button class="item" onclick="ueMember('${x.uid}')"><span class="grow"><b>${esc(name(x.uid))}</b>${info(x) ? `<span class="muted small">${info(x)}</span>` : ''}</span><span class="${UE[x.state][0]}">${t(UE[x.state][1])}</span></button>`).join('');
  const r = range(ueView.kind, ueView.t);
  ueLoad(r);
  let stat = `<p class="muted center">${t('Lädt …')}</p>`;
  if (ueData.stamps) {
    const s = teamStats(mem, ueData.stamps, absences, r.from, r.to, { pauschal: pauschal() }), T = s.total;
    const zeile = x => [
      daysL(x.days), x.avgStart != null ? t('Ø ab {c}', { c: `${String(Math.floor(x.avgStart / 60)).padStart(2, '0')}:${String(x.avgStart % 60).padStart(2, '0')}` }) : '',
      x.urlaub ? t('Urlaub') + ' ' + x.urlaub : '', x.krank ? t('Krank') + ' ' + x.krank : '', x.over10 ? t('{n}× über 10 h', { n: x.over10 }) : '',
    ].filter(Boolean).join(' · ');
    stat = `<div class="zahlen zahlen3">
        <div class="zahl"><b>${hmL(T.work)}</b><span>${t('Team gesamt')}</span></div>
        <div class="zahl"><b>${hmL(T.avgPerDay)}</b><span>${t('Ø pro Arbeitstag')}</span></div>
        <div class="zahl"><b>${T.issues}</b><span>${t('Auffälligkeiten')}</span></div>
        <div class="zahl"><b>${T.urlaub}</b><span>${t('Urlaubstage')}</span></div>
        <div class="zahl"><b>${T.krank}</b><span>${t('Krankentage')}</span></div>
        <div class="zahl"><b>${T.over10}</b><span>${t('Tage über 10 h')}</span></div>
      </div>
      <div class="list">${s.rows.slice().sort((a, b) => name(a.uid).localeCompare(name(b.uid))).map(x => `<button class="item" onclick="ueMember('${x.uid}')"><span class="dot lv-${x.level}"></span><span class="grow"><b>${esc(name(x.uid))}</b><span class="muted small">${zeile(x)}</span></span><b>${hmL(x.work)}</b></button>`).join('')}</div>
      <p class="muted small legend">${t('Punkt = Zeitraum: grün alles normal, orange nachgetragen, geändert oder ohne Standort, rot gelöscht oder nicht gestempelt.')}</p>`;
  }
  return `<h1>${t('Übersicht')}</h1>
    <h2>${t('Heute, {d}', { d: day(Date.now()) })}${feiertag(Date.now()) ? ' · ' + t(feiertag(Date.now())) : ''}</h2>
    <div class="zahlen">
      <div class="zahl gruen"><b>${n('da') + n('feierabend')}</b><span>${t('Da')}</span></div>
      <div class="zahl blau"><b>${n('urlaub')}</b><span>${t('Urlaub')}</span></div>
      <div class="zahl rot"><b>${n('krank')}</b><span>${t('Krank')}</span></div>
      <div class="zahl orange"><b>${n('fehlt')}</b><span>${t('Fehlt')}</span></div>
    </div>
    <div class="list">${heuteRows || `<p class="muted item">${t('Noch niemand da. Lade deine Mitarbeiter ein.')}</p>`}</div>
    <h2>${t('Statistik')}</h2>
    <div class="seg seg2" role="tablist">${['woche', 'monat'].map(k => `<button role="tab" aria-selected="${ueView.kind === k}" class="${ueView.kind === k ? 'on' : ''}" onclick="ueKind('${k}')">${t(KIND[k])}</button>`).join('')}</div>
    <div class="nav"><button onclick="ueMove(-1)" aria-label="${t('Voriger Zeitraum')}">‹</button><span>${rangeLabel(ueView.kind, r)}</span><button onclick="ueMove(1)" aria-label="${t('Nächster Zeitraum')}">›</button></div>
    ${stat}`;
}

// ---------- Hallenwecker (nur App) ----------
// Erinnert ans Stempeln, wenn man an einem Stempelort ankommt oder wegfährt. Das erkennt das Handy selbst (Geofence),
// die App bekommt dabei keinen Standort und schickt nichts an Firebase. Eingestempelt-Stand pro Firma merkt sich das Gerät.
let stampsReady = false, hallenPerm = null, hallenKey = '';
const hallenOn = () => ls('hallen') === '1';
async function syncHallen() {
  if (!isNative() || !me) return;   // auch ohne Firma: dann schaltet hallenSync den Wecker ab
  const plugin = nativePlugin('Hallenwecker'), texts = { arrive: t('{p}: Einstempeln?'), leave: t('{p}: Feierabend stempeln?'), channel: t('Erinnerungen') };
  let clockedIn = {};
  try { clockedIn = JSON.parse(ls('hallenIn') || '{}'); } catch {}
  if (firm && stampsReady) { clockedIn[firm.id] = current(stamps).state !== 'aus'; ls('hallenIn', JSON.stringify(clockedIn)); }
  let changed = false;
  if (hallenOn()) {
    const p = (await plugin?.checkPermissions?.().catch(() => null))?.location || null;
    if (p !== hallenPerm) { hallenPerm = p; changed = true; }
    if (!me) return;   // inzwischen abgemeldet: nicht nach hallenOff wieder einschalten
  }
  // Berechtigung gehört dazu: nach „Immer“ in den Einstellungen müssen die Orte neu angemeldet werden
  const key = JSON.stringify([hallenOn(), hallenPlaces(firms, me.uid), clockedIn, texts, hallenPerm]);
  if (key !== hallenKey) {
    hallenKey = key; changed = true;
    try { await hallenSync({ enabled: hallenOn(), firms, uid: me.uid, clockedIn, texts }, plugin); } catch (e) { hallenKey = ''; console.error(e); }
  }
  if (changed && tab === 'konto') render();
  // Erklärseite einmal, sobald der Datenschutz-Hinweis bestätigt ist und es Stempelorte gibt
  if (firm?.me.privacyAt && !ls('hallenAsked') && hallenPlaces(firms, me.uid).length && $('#sheet').hidden) hallenIntro();
}
function hallenIntro() {
  ls('hallenAsked', '1');
  openSheet(`<div class="hallen-intro"><h2>${t('Erinnerung an der Halle')}</h2>
    <p>${t('Die App erinnert dich, wenn du an der Halle ankommst oder wegfährst. Dein Standort wird dafür nicht gespeichert und nicht übertragen.')}</p>
    <p class="muted small">${t('Wähle beim Standort „Immer“, damit die Erinnerung auch bei geschlossener App kommt.')}</p>
    <button class="btn primary" onclick="hallenAllow()">${t('Erlauben')}</button>
    <button class="btn" onclick="closeSheet()">${t('Nicht jetzt')}</button></div>`);
}
async function hallenAllow() { closeSheet(); await hallenToggle(true); }
// Die Berechtigung fragt nur ein Fingertipp ab, nie die Synchronisierung
async function hallenToggle(on) {
  ls('hallen', on ? '1' : '0'); ls('hallenAsked', '1');
  if (on) try { hallenPerm = (await nativePlugin('Hallenwecker').requestPermissions()).location; } catch { hallenPerm = null; }
  await syncHallen(); render();
}
// Abmelden oder Konto löschen: Wecker aus und Einwilligung vergessen, die nächste Person auf dem Handy wird neu gefragt
function hallenOff() {
  hallenKey = ''; hallenPerm = null;
  try { ['hallenIn', 'hallen', 'hallenAsked'].forEach(k => localStorage.removeItem('zeit-' + k)); } catch {}
  hallenSync({ enabled: false, firms: [], clockedIn: {}, texts: {} }).catch(() => {});
}
function hallenListen() {
  if (!isNative()) return;
  nativePlugin('Hallenwecker')?.addListener?.('reminderTap', e => hallenTap(e.firmId));
  // zurück in der App: Berechtigung kann sich in den Einstellungen geändert haben
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncHallen(); });
  document.addEventListener('resume', () => syncHallen());   // Capacitor meldet so die Rückkehr in die App
}
function hallenTap(id) {
  if (!firms.length) return ls('firm', id);   // App startet noch: loadFirms nimmt dann diese Firma
  if (!firms.some(f => f.id === id)) return;
  if (firm?.id !== id) useFirm(id);
  setTab('stempeln');
}
function hallenStatus() {
  if (!hallenPlaces(firms, me.uid).length) return t('Noch kein Stempelort eingetragen');
  if (!hallenOn()) return t('Aus');
  if (hallenPerm === 'denied') return t('Standort ist blockiert. Erlaube ihn in den Einstellungen deines Handys.');
  // Geofences brauchen auf Android (ab 10) und iPhone den Standort „Immer“, mit „Beim Verwenden“ kommt gar nichts
  if (hallenPerm === 'whenInUse') return t('Standort steht nicht auf „Immer“, darum kommt keine Erinnerung. Bitte in den Einstellungen des Handys ändern.');
  return t('An');
}
const hallenHtml = () => `<p class="muted small">${t('Die App fragt deinen Standort ab, wenn du stempelst oder etwas nachträgst. Für die Erinnerung an der Halle erkennt dein Handy selbst, ob du an einem Stempelort bist. Gespeichert oder übertragen wird dabei nichts.')}</p>
    <div class="list"><label class="item"><span class="grow"><b>${t('Erinnerung an der Halle')}</b><span class="muted small hallen-status">${hallenStatus()}</span></span><input type="checkbox" role="switch" class="switch" ${hallenOn() ? 'checked' : ''} ${hallenPlaces(firms, me.uid).length ? '' : 'disabled'} onchange="hallenToggle(this.checked)"></label></div>`;

// Konto: Themen als längliche Kacheln, jede öffnet ein eigenes Fenster
let kontoTeil = null;
const ICON = {
  profil: '<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0"/>',
  sprache: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  firma: '<path d="M4 21V5l8-3v19M12 9h8v12M8 8h.01M8 12h.01M8 16h.01M16 13h.01M16 17h.01M3 21h18"/>',
  standort: '<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  abrechnung: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 11h8M8 15h5"/>',
  app: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};
const kachel = (k, titel, info) => `<button class="kachel" onclick="kontoOpen('${k}')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg><span class="grow"><b>${titel}</b><span class="muted small">${info}</span></span><span class="chev" aria-hidden="true">›</span></button>`;
function kontoHtml() {
  return `<h1>${t('Konto')}</h1>
    <div class="kacheln">
      ${kachel('profil', t('Profil'), esc(myName()))}
      ${kachel('sprache', t('Sprache'), LANGS[LANG])}
      ${kachel('firma', t('Firma'), esc(firm.name) + (chef() ? ' · ' + t('Chef') : ''))}
      ${kachel('standort', t('Standort und Datenschutz'), (chef() ? t('{n} Stempelorte', { n: (firm.places || []).length }) + ' · ' : '') + (isNative() ? t('Erinnerung an der Halle') + ': ' + hallenStatus() : t('Standort prüfen, Datenschutz')))}
      ${firm.abrechnung ? kachel('abrechnung', t('Abrechnung'), t(chef() ? 'Monatsabschluss am 26., Boni, Überstunden' : 'Stunden, Boni, Überstunden')) : ''}
      ${kachel('app', t('App'), t('Version {v}', { v: APP_VERSION }))}
    </div>`;
}
const KONTO = {
  profil: () => `<h2>${t('Profil')}</h2>
    <div class="list"><div class="item"><span class="grow"><b>${esc(myName())}</b><span class="muted small">${esc(me.email || '')}</span></span><button class="btn small" onclick="nameSheet()">${t('Ändern')}</button></div></div>`,
  sprache: () => `<h2>${t('Sprache')}</h2>${langPicker()}`,
  firma: () => `<h2>${t('Firma')}</h2>
    <div class="list">${firms.map(f => `<button class="item" onclick="useFirm('${f.id}')"><span class="grow"><b>${esc(f.name)}</b><span class="muted small">${t(f.me.role === 'chef' ? 'Chef' : 'Mitarbeiter')}</span></span>${f.id === firm.id ? `<span class="tag green">${t('aktiv')}</span>` : ''}</button>`).join('')}</div>
    <button class="btn" onclick="openSheet(joinForm())">${t('Weitere Firma beitreten oder anlegen')}</button>
    ${chef() ? `<h2>${t('Pause bei {f}', { f: esc(firm.name) })}</h2>
    <div class="seg seg5" role="group" aria-label="${t('Pause')}">${[0, 15, 30, 45, 60].map(m => `<button class="${pauschal() === m ? 'on' : ''}" aria-pressed="${pauschal() === m}" onclick="setPause(${m})">${m ? m + ' min' : t('Stempeln')}</button>`).join('')}</div>
    <p class="muted small">${pauschal() ? t('Mitarbeiter stempeln nur Start und Feierabend. Pro Tag werden {m} Minuten Pause abgezogen, eine längere gestempelte Pause zählt stattdessen.', { m: pauschal() }) : t('Mitarbeiter stempeln ihre Pausen selbst.')}</p>
    <label class="item box"><span class="grow"><b>${t('Abrechnung mit Stichtag 26.')}</b><span class="muted small">${t('Stundenlohn, Boni, 603-€-Grenze und Überstundenkonto pro Mitarbeiter. Für Gymstar.')}</span></span><input type="checkbox" role="switch" class="switch" aria-label="${t('Abrechnung mit Stichtag 26.')}" ${firm.abrechnung ? 'checked' : ''} onchange="setAbrechnung(this.checked)"></label>` : ''}`,
  standort: () => `<h2>${t('Standort und Datenschutz')}</h2>
    ${isNative() ? hallenHtml() : `<p class="muted small">${t('Die App fragt deinen Standort nur in dem Moment ab, in dem du stempelst oder etwas nachträgst. Eine Ortung im Hintergrund gibt es nicht.')}</p>`}
    <div class="row2"><button class="btn" onclick="testLoc()">${t('Standort prüfen')}</button><button class="btn" onclick="openSheet('<h2>' + t('Kurz zum Datenschutz') + '</h2>' + privacyText(), 'Schließen')">${t('Datenschutz')}</button></div>
    <a class="link center" href="datenschutz.html?lang=${LANG}" target="_blank" rel="noopener">${t('Datenschutzerklärung')}</a>
    ${chef() ? placesHtml() : ''}`,
  abrechnung: () => abrListeHtml(),
  app: () => `<h2>${t('App')}</h2>
    <div class="row2"><button class="btn" onclick="location.reload()">${t('App neu laden')}</button><button class="btn danger" onclick="logout()">${t('Abmelden')}</button></div>
    <button class="link danger" onclick="deleteAccount()">${t('Konto löschen')}</button>
    <p class="muted small center">${t('Zeiterfassung')} · ${t('Version {v}', { v: APP_VERSION })}</p>`,
};
function kontoOpen(k) { openSheet(KONTO[k](), 'Schließen'); kontoTeil = k; }
async function setPause(m) {
  try { await db.doc('firms/' + firm.id).update({ pausePauschal: m || firebase.firestore.FieldValue.delete() }); firm.pausePauschal = m || undefined; render(); }
  catch (e) { fail(e); }
}
// Anmeldung und Profil löschen, Stempel und Urlaub bleiben bei der Firma (Aufbewahrungspflicht)
async function deleteAccount() {
  if (!confirm(t('Konto löschen? Deine Anmeldung und dein Profil werden gelöscht. Deine Arbeitszeiten bewahrt die Firma nach den gesetzlichen Fristen auf.'))) return;
  const again = () => { toast(t('Bitte melde dich kurz neu an und tippe dann nochmal auf Konto löschen.'), true); auth.signOut(); };
  // Firebase löscht nur nach frischer Anmeldung; vorher prüfen, sonst wäre das Profil weg und die Anmeldung noch da
  const last = Date.parse(me.metadata?.lastSignInTime);
  if (Date.now() - last > 4 * 60e3) return again();
  try {
    // einziger Chef einer Firma mit Mitarbeitern: sonst könnte niemand mehr die Zeiten verwalten
    for (const f of firms.filter(f => f.me.role === 'chef')) {
      const others = (await db.collection(`firms/${f.id}/members`).get()).docs.filter(d => d.id !== me.uid);
      if (others.some(d => !d.data().left) && !others.some(d => d.data().role === 'chef' && !d.data().left)) return toast(t('Du bist der einzige Chef von {f}. Mach vorher jemand anderen zum Chef.', { f: f.name }), true);
    }
    hallenOff(); ls('firm', '');
    const b = db.batch();
    // Mitglied nur als ehemalig markieren: Name bleibt für die Abrechnung, E-Mail fliegt raus (firestore.rules erlaubt genau das)
    firms.forEach(f => b.update(db.doc(`firms/${f.id}/members/${me.uid}`), { left: TS(), email: firebase.firestore.FieldValue.delete() }));
    b.delete(db.doc('users/' + me.uid));
    await b.commit();
    await me.delete();
    toast(t('Konto gelöscht'));
  } catch (e) { e.code === 'auth/requires-recent-login' ? again() : fail(e); }
}
function nameSheet() {
  openSheet(`<h2>${t('Name ändern')}</h2><label>${t('Vor- und Nachname')}<input id="nname" value="${esc(myName())}" autocomplete="name"></label><button class="btn primary" onclick="saveName()">${t('Speichern')}</button>`);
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
