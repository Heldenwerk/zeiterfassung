// ---------- Gymstar-Abrechnung: Monatsabschluss am 26., 603-€-Grenze, Überstundenkonto ----------
// Einschalten: Chef in Konto → Firma (firms.abrechnung). Rechnung in logic.js (abrechnung, abrStunden, abrPeriode).
// Daten: firms/{f}/pay/{uid} = Stammdaten, firms/{f}/pay/{uid}/monate/{JJJJ-MM} = Werte des Zeitraums.
// Sehen dürfen das nur der Chef und die Person selbst (firestore.rules), ändern nur der Chef.
// shortcut: Magicline-Termine, Kurse, Verträge und Google-Bewertungen trägt der Chef von Hand ein; automatischer Abruf, sobald die Rechte da sind

const TAETIGKEIT = ['Studioleitung', 'Hybrider Trainer', 'Teilzeit', 'Dualer Student', 'Kurstrainer'];
const MON_FELDER = ['termine', 'kursH', 'vertraege', 'google', 'pt'];
let abr = { per: null, key: '', stamps: null, pay: {}, mon: {}, prev: {} };

const num = v => { const x = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(x) ? x : 0; };
const euro = n => (n || 0).toLocaleString(loc(), { style: 'currency', currency: 'EUR' });
const std = n => (n || 0).toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + t('h');
const perLabel = p => `${new Date(p.from).toLocaleDateString(loc(), { day: '2-digit', month: '2-digit' })} – ${new Date(p.to - 864e5).toLocaleDateString(loc(), { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
const abrLeute = () => chef() ? team.slice().sort((a, b) => a.name.localeCompare(b.name)) : [{ uid: me.uid, name: myName() }];

async function abrLoad() {
  abr.per ||= abrPeriode(Date.now());
  const key = firm.id + ':' + abr.per.key + ':' + abrLeute().length;
  if (abr.key === key) return;
  abr = { ...abr, key, stamps: null, pay: {}, mon: {}, prev: {} };
  const P = `firms/${firm.id}/pay`, prevKey = abrPeriode(abr.per.from, -1).key, per = abr.per;
  try {
    const leute = abrLeute();
    const [st, ...docs] = await Promise.all([
      // ein Tag Rand, damit Schichten über Mitternacht ihren Feierabend haben (gezählt wird nach Schichtbeginn)
      chef() ? db.collection(`firms/${firm.id}/stamps`).where('at', '>=', fromMs(per.from - 864e5)).where('at', '<', fromMs(per.to + 864e5)).get() : null,
      ...leute.flatMap(m => [db.doc(`${P}/${m.uid}`).get(), db.doc(`${P}/${m.uid}/monate/${per.key}`).get(), db.doc(`${P}/${m.uid}/monate/${prevKey}`).get()]),
    ]);
    if (abr.key !== key) return;
    leute.forEach((m, i) => {
      const [p, mo, pv] = docs.slice(i * 3, i * 3 + 3);
      if (p.exists) abr.pay[m.uid] = p.data();
      if (mo.exists) abr.mon[m.uid] = mo.data();
      if (pv.exists) abr.prev[m.uid] = pv.data();
    });
    abr.stamps = st ? st.docs.map(toStamp) : stamps;
    render();
  } catch (e) { fail(e); }
}
function abrMove(n) { abr.per = abrPeriode(abr.per.from, n); abr.key = ''; kontoOpen('abrechnung'); abrLoad(); }

// Ergebnis einer Person; freigegebene Monate kommen unverändert aus dem gespeicherten Stand
function abrRechne(uid, pay = abr.pay[uid] || {}, mon = abr.mon[uid] || {}) {
  if (mon.status === 'freigegeben' && mon.ergebnis) return mon.ergebnis;
  const list = (chef() ? abr.stamps || [] : stamps).filter(s => s.uid === uid);
  const z = abrStunden(list, absences.filter(a => a.uid === uid), abr.per.from, abr.per.to, num(pay.tagSoll), pauschal());
  const pv = abr.prev[uid], termine = num(mon.termine);
  const grenze = pay.grenze == null || pay.grenze === '' ? 603 : num(pay.grenze);
  const a = abrechnung({ lohn: num(pay.lohn), hReg: termine + z.app + z.urlaub + z.krank, vertraege: num(mon.vertraege), google: num(mon.google), pt: num(mon.pt), kursH: num(mon.kursH),
    uebVor: pv?.ergebnis ? pv.ergebnis.uebNeu : num(pay.uebStart), grenze });
  const hinweise = [...a.hinweise];
  if (pv && pv.status !== 'freigegeben') hinweise.push('vormonatOffen');
  if (!a.hReg) hinweise.push('keineStunden');
  if ((mon.schwach || '').trim()) hinweise.push('schwach');
  return { ...a, hinweise, termine, ...z, lohn: num(pay.lohn), grenze, tagSoll: num(pay.tagSoll), kursH: num(mon.kursH), vertraege: num(mon.vertraege), google: num(mon.google), pt: num(mon.pt),
    schwach: mon.schwach || '', notiz: mon.notiz || '', taetigkeit: pay.taetigkeit || '', studio: pay.studio || '' };
}
const HINWEIS = {
  ohneLohn: 'Stundenlohn fehlt', bonusUeberGrenze: 'Die Boni allein liegen über der Grenze', vormonatOffen: 'Vormonat ist noch nicht freigegeben',
  keineStunden: 'Keine Stunden im Zeitraum', schwach: 'Kurse unter 40 % Auslastung',
};
const statusTag = mon => mon?.status === 'freigegeben' ? `<span class="tag green">${t('Freigegeben')}</span>` : `<span class="tag orange">${t('Vorläufig')}</span>`;

// Aufstellung, wie sich die Zahlen zusammensetzen (Chef, Mitarbeiter, gleich aufgebaut)
function abrTabelle(r) {
  const z = (a, b, cls = '') => `<tr class="${cls}"><td>${a}</td><td>${b}</td></tr>`;
  const tage = (n, h) => `${daysL(n)} · ${std(h)}`;
  return `${r.hinweise.length ? `<p class="small rv lv-warn">⚠️ ${r.hinweise.map(h => t(HINWEIS[h]) + (h === 'schwach' ? ': ' + esc(r.schwach) : '')).join(' · ')}</p>` : ''}
    <table class="abr">
      <tr><th colspan="2">${t('Reguläre Stunden')}</th></tr>
      ${z(t('Termine (Magicline)'), std(r.termine))}${z(t('Gestempelt in der App'), std(r.app))}
      ${z(t('Urlaub'), tage(r.urlaubTage, r.urlaub))}${z(t('Krank'), tage(r.krankTage, r.krank))}
      ${z(t('Summe'), std(r.hReg), 'ab-sum')}
      <tr><th colspan="2">${t('Boni')}</th></tr>
      ${z(t('Verträge 12 bis 24 Monate: {n} × {b}', { n: r.vertraege, b: euro(BONUS.vertrag) }), euro(r.bonus.vertraege))}
      ${z(t('Google-Bewertungen: {n} × {b}', { n: r.google, b: euro(BONUS.google) }), euro(r.bonus.google))}
      ${z(t('Personal Training: {n} × {b}', { n: r.pt, b: euro(BONUS.pt) }), euro(r.bonus.pt))}
      ${z(t('Kurs-Aufschlag: {h} × {b}', { h: std(r.kursH), b: euro(Math.max(0, BONUS.kursZiel - r.lohn)) }), euro(r.bonus.kurs))}
      ${z(t('Summe'), euro(r.bonus.gesamt), 'ab-sum')}
      <tr><th colspan="2">${t('Überstundenkonto')}</th></tr>
      ${z(t('Aus dem Vormonat'), std(r.uebVor))}${z(t('Vergütete Stunden'), std(r.hVerg))}
      ${z(t('Veränderung'), (r.uebDelta > 0 ? '+' : '') + std(r.uebDelta))}${z(t('Neuer Stand'), std(r.uebNeu), 'ab-sum')}
      <tr><th colspan="2">${t('Auszahlung')}</th></tr>
      ${z(t('Regellohn: {h} × {l}', { h: std(r.hVerg), l: euro(r.lohn) }), euro(r.regellohn))}${z(t('Boni'), euro(r.bonus.gesamt))}
      ${z(t('Gesamt') + (r.grenze ? ' ' + t('(Grenze {g})', { g: euro(r.grenze) }) : ''), euro(r.gesamt), 'ab-sum ab-big')}
    </table>
    ${r.notiz ? `<p class="small">📝 ${esc(r.notiz)}</p>` : ''}`;
}

// Konto → Abrechnung: Chef sieht alle, Mitarbeiter nur sich selbst
function abrListeHtml() {
  abrLoad();
  const nav = `<div class="nav"><button onclick="abrMove(-1)" aria-label="${t('Voriger Zeitraum')}">‹</button><span>${perLabel(abr.per)}</span><button onclick="abrMove(1)" aria-label="${t('Nächster Zeitraum')}">›</button></div>`;
  const head = `<h2>${t('Abrechnung')}</h2>${nav}`;
  if (!abr.stamps) return head + `<p class="muted center">${t('Lädt …')}</p>`;
  if (!chef()) {
    if (!abr.pay[me.uid]) return head + `<p class="muted">${t('Für dich ist noch keine Abrechnung angelegt.')}</p>`;
    return head + `<p>${statusTag(abr.mon[me.uid])} <span class="muted small">${t(abr.mon[me.uid]?.status === 'freigegeben' ? 'So geht es an die Buchhaltung.' : 'Stand jetzt, kann sich bis zum 26. noch ändern.')}</span></p>${abrTabelle(abrRechne(me.uid))}`;
  }
  // Chefs stehen nur drin, wenn sie selbst Stammdaten haben
  const leute = abrLeute().filter(m => m.role !== 'chef' || abr.pay[m.uid]), frei =leute.filter(m => abr.mon[m.uid]?.status === 'freigegeben').length;
  return head + `<div class="list">${leute.map(m => {
    const r = abrRechne(m.uid), da = abr.pay[m.uid];
    return `<button class="item" onclick="abrPerson('${m.uid}')"><span class="grow"><b>${esc(m.name)}</b><span class="muted small">${da ? [esc(r.taetigkeit), esc(r.studio), std(r.hReg)].filter(Boolean).join(' · ') : t('Noch keine Stammdaten')}</span>
      <span class="small">${statusTag(abr.mon[m.uid])}${r.hinweise.length && da ? ` <span class="rv lv-warn">⚠️ ${r.hinweise.length}</span>` : ''}</span></span><b>${da ? euro(r.gesamt) : ''}</b></button>`;
  }).join('') || `<p class="muted item">${t('Noch niemand da. Lade deine Mitarbeiter ein.')}</p>`}</div>
    <p class="muted small">${t('{a} von {b} freigegeben. Stempelzeiten, Urlaub und Krank kommen aus der App. Termine, Kurse, Verträge, Bewertungen und Personal Training trägst du pro Person ein.', { a: frei, b: leute.length })}</p>
    <h2>${t('Für die Buchhaltung')}</h2>
    <button class="btn primary" onclick="abrLexware()">${t('Für Lexware')}</button>
    <div class="row2"><button class="btn" onclick="abrExport('pdf')">${t('PDF')}</button><button class="btn" onclick="abrExport('csv')">${t('CSV')}</button></div>
    <p class="muted small">${t('Fertige Beträge pro Person zum Abtippen in LexOffice. Die Datei ist immer auf Deutsch.')}</p>`;
}

// Chef: eine Person, Stammdaten und Werte des Zeitraums, Ergebnis rechnet beim Tippen mit
function abrPerson(uid) {
  const m = team.find(x => x.uid === uid), p = abr.pay[uid] || {}, mo = abr.mon[uid] || {}, zu = mo.status === 'freigegeben';
  const feld = (id, label, val, attrs = 'inputmode="decimal"') => `<label>${label}<input id="ab-${id}" value="${esc(val ?? '')}" ${attrs} ${zu ? 'disabled' : ''} oninput="abrLive('${uid}')"></label>`;
  openSheet(`<h2>${esc(m.name)}</h2>
    <p>${statusTag(mo)} <span class="muted small">${perLabel(abr.per)}</span></p>
    <h2>${t('Stammdaten')}</h2>
    <label>${t('Tätigkeit')}<select id="ab-taetigkeit" ${zu ? 'disabled' : ''}><option value=""></option>${TAETIGKEIT.map(x => `<option ${p.taetigkeit === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    ${feld('studio', t('Studio'), p.studio, 'autocomplete="off"')}
    <div class="row2">${feld('lohn', t('Stundenlohn in €'), p.lohn)}${feld('grenze', t('Entgeltgrenze in € (0 = keine)'), p.grenze ?? 603)}</div>
    <div class="row2">${feld('tagSoll', t('Stunden pro Urlaubs- oder Krankheitstag'), p.tagSoll)}${feld('urlaubJahr', t('Urlaubstage im Jahr'), p.urlaubJahr, 'inputmode="numeric"')}</div>
    ${feld('uebStart', t('Überstunden zum Start (aus der alten Excel)'), p.uebStart)}
    <h2>${t('Dieser Zeitraum')}</h2>
    <div class="row2">${feld('termine', t('Terminstunden (Magicline)'), mo.termine)}${feld('kursH', t('Kursstunden'), mo.kursH)}</div>
    <div class="row2">${feld('vertraege', t('Verträge 12 bis 24 Monate'), mo.vertraege, 'inputmode="numeric"')}${feld('google', t('Google-Bewertungen 5 Sterne'), mo.google, 'inputmode="numeric"')}</div>
    ${feld('pt', t('Personal Training verkauft (Meckenheim, Niederzissen)'), mo.pt, 'inputmode="numeric"')}
    ${feld('schwach', t('Kurse unter 40 % Auslastung'), mo.schwach, 'autocomplete="off"')}
    ${feld('notiz', t('Notiz'), mo.notiz, 'autocomplete="off"')}
    <h2>${t('Ergebnis')}</h2><div id="abrErg">${abrTabelle(abrRechne(uid))}</div>
    ${zu ? `<button class="btn" onclick="abrOeffnen('${uid}')">${t('Wieder öffnen')}</button>`
      : `<div class="row2"><button class="btn" onclick="abrSpeichern('${uid}')">${t('Speichern')}</button><button class="btn primary" onclick="abrSpeichern('${uid}', true)">${t('Freigeben')}</button></div>`}`, 'Zurück');
  $('#sheet .card > .link:last-child').onclick = () => kontoOpen('abrechnung');
}
const STAMM = ['taetigkeit', 'studio', 'lohn', 'grenze', 'tagSoll', 'urlaubJahr', 'uebStart'];
function abrFormular() {
  const v = id => $('#ab-' + id).value.trim(), n = id => v(id) === '' ? null : num(v(id));
  return {
    pay: { taetigkeit: v('taetigkeit'), studio: v('studio'), lohn: n('lohn'), grenze: n('grenze'), tagSoll: n('tagSoll'), urlaubJahr: n('urlaubJahr'), uebStart: n('uebStart') },
    mon: { ...Object.fromEntries(MON_FELDER.map(k => [k, n(k)])), schwach: v('schwach'), notiz: v('notiz') },
  };
}
function abrLive(uid) { const f = abrFormular(); $('#abrErg').innerHTML = abrTabelle(abrRechne(uid, f.pay, f.mon)); }
async function abrSpeichern(uid, freigeben) {
  const f = abrFormular(), P = db.doc(`firms/${firm.id}/pay/${uid}`), M = P.collection('monate').doc(abr.per.key);
  if (freigeben) {
    const r = abrRechne(uid, f.pay, f.mon);
    if (r.hinweise.includes('ohneLohn')) return toast(t('Stundenlohn fehlt'), true);
    if (!confirm(t('{n} für {p} freigeben? Danach ändern sich die Zahlen nicht mehr, auch wenn noch Zeiten nachgetragen werden.', { n: team.find(x => x.uid === uid).name, p: perLabel(abr.per) }))) return;
    f.mon = { ...f.mon, status: 'freigegeben', ergebnis: r, freigegebenAt: TS(), freigegebenBy: me.uid };
  } else f.mon.status = 'vorlaeufig';
  try {
    const b = db.batch();
    b.set(P, { ...f.pay, updatedAt: TS() }, { merge: true });
    b.set(M, { ...f.mon, updatedAt: TS(), updatedBy: me.uid }, { merge: true });
    await b.commit();
    abr.pay[uid] = { ...abr.pay[uid], ...f.pay }; abr.mon[uid] = { ...abr.mon[uid], ...f.mon };
    toast(t(freigeben ? 'Freigegeben' : 'Gespeichert'));
    kontoOpen('abrechnung');
  } catch (e) { fail(e); }
}
async function abrOeffnen(uid) {
  if (!confirm(t('Wieder öffnen? Dann rechnet die App wieder mit den aktuellen Zeiten.'))) return;
  try {
    await db.doc(`firms/${firm.id}/pay/${uid}/monate/${abr.per.key}`).update({ status: 'vorlaeufig', ergebnis: firebase.firestore.FieldValue.delete() });
    abr.mon[uid] = { ...abr.mon[uid], status: 'vorlaeufig' }; delete abr.mon[uid].ergebnis;
    abrPerson(uid);
  } catch (e) { fail(e); }
}
async function setAbrechnung(on) {
  try { await db.doc('firms/' + firm.id).update({ abrechnung: on || firebase.firestore.FieldValue.delete() }); firm.abrechnung = on; render(); }
  catch (e) { fail(e); }
}

// Für Lexware Office (dort gibt es keinen Lohn-Import): pro Person die Werte zum Kopieren
// shortcut: Werte von Hand einfügen; Ausfüll-Lesezeichen, sobald die Lohnmaske von Lexware Office bekannt ist
function abrLexware() {
  const d = n => (n || 0).toFixed(2).replace('.', ',');
  const zeile = (label, wert) => `<tr><td>${label}</td><td><b>${wert}</b> <button class="btn small" onclick="abrKopie(this, '${wert}')">${t('Kopieren')}</button></td></tr>`;
  const leute = abrLeute().filter(m => abr.pay[m.uid]);
  openSheet(`<h2>${t('Für Lexware')}</h2>
    <p class="muted small">${perLabel(abr.per)}. ${t('Auf Kopieren tippen und in Lexware einfügen. Freigegebene Monate ändern sich nicht mehr.')}</p>
    ${leute.map(m => {
      const r = abrRechne(m.uid);
      return `<h2>${esc(m.name)} ${statusTag(abr.mon[m.uid])}</h2><table class="abr">
        ${zeile(t('Stunden'), d(r.hVerg))}${zeile(t('Stundenlohn in €'), d(r.lohn))}${zeile(t('Prämie (Boni) in €'), d(r.bonus.gesamt))}
        <tr class="ab-sum"><td>${t('Zur Kontrolle: Gesamt')}</td><td>${euro(r.gesamt)}</td></tr></table>`;
    }).join('') || `<p class="muted">${t('Noch keine Stammdaten')}</p>`}`, 'Zurück');
  $('#sheet .card > .link:last-child').onclick = () => kontoOpen('abrechnung');
}
async function abrKopie(btn, wert) {
  const alt = () => { const ta = Object.assign(document.createElement('textarea'), { value: wert }); document.body.append(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; };
  try { await navigator.clipboard.writeText(wert); } catch { if (!alt()) return prompt(t('Kopieren:'), wert); }
  btn.textContent = '✓ ' + t('Kopiert'); btn.classList.add('primary');
}

// Buchhaltung: eine Zeile pro Person mit allen Einzelwerten und fertigen Beträgen
function abrZeilen() {
  const d = n => (n || 0).toFixed(2).replace('.', ',');
  return abrLeute().filter(m => abr.pay[m.uid]).map(m => {
    const r = abrRechne(m.uid);
    return [m.name, r.taetigkeit, r.studio, d(r.lohn), d(r.termine), d(r.app), String(r.urlaubTage), d(r.urlaub), String(r.krankTage), d(r.krank), d(r.hReg),
      String(r.vertraege), d(r.bonus.vertraege), String(r.google), d(r.bonus.google), String(r.pt), d(r.bonus.pt), d(r.kursH), d(r.bonus.kurs), d(r.bonus.gesamt),
      d(r.uebVor), d(r.hVerg), d(r.uebDelta), d(r.uebNeu), d(r.regellohn), d(r.gesamt), abr.mon[m.uid]?.status === 'freigegeben' ? 'freigegeben' : 'vorläufig', r.schwach];
  });
}
const ABR_KOPF = ['Name', 'Tätigkeit', 'Studio', 'Stundenlohn', 'Terminstunden', 'App-Stunden', 'Urlaub Tage', 'Urlaub Std.', 'Krank Tage', 'Krank Std.', 'Reguläre Std.',
  'Verträge', 'Bonus Verträge €', 'Google', 'Bonus Google €', 'PT', 'Bonus PT €', 'Kursstunden', 'Kurs-Aufschlag €', 'Boni gesamt €',
  'Überstunden Vormonat', 'Vergütete Std.', 'Überstunden Veränderung', 'Überstunden neu', 'Regellohn €', 'Gesamtauszahlung €', 'Status', 'Kurse unter 40 %'];
function abrExport(kind) {
  const rows = inGerman(abrZeilen), label = inGerman(() => perLabel(abr.per)), name = `Abrechnung-${safe(firm.name)}-${abr.per.key}`;
  if (!rows.length) return toast(t('Noch keine Stammdaten'), true);
  if (kind === 'csv') return shareFile(new File(['﻿' + [ABR_KOPF, ...rows].map(csvLine).join('\r\n') + '\r\n'], name + '.csv', { type: 'text/csv' }));
  if (!window.jspdf?.jsPDF) return toast(t('Das PDF-Modul ist nicht geladen. Öffne die App einmal mit Internet.'), true);
  const doc = new jspdf.jsPDF({ orientation: 'landscape' }), pick = [0, 1, 3, 10, 19, 20, 21, 23, 24, 25, 26];
  doc.setFontSize(16); doc.text(`Abrechnung ${firm.name}`, 14, 16);
  doc.setFontSize(10); doc.text(`Zeitraum ${label} · Stichtag 26.`, 14, 23);
  doc.autoTable({ startY: 28, head: [pick.map(i => ABR_KOPF[i])], body: rows.map(r => pick.map(i => r[i])), styles: { fontSize: 8 }, headStyles: { fillColor: [30, 30, 30] } });
  // Einzelwerte je Person, damit niemand nachrechnen muss
  rows.forEach(r => {
    doc.addPage(); doc.setFontSize(14); doc.text(`${r[0]} · ${label}`, 14, 16);
    doc.autoTable({ startY: 22, body: ABR_KOPF.slice(1).map((k, i) => [k, r[i + 1]]), styles: { fontSize: 9 }, columnStyles: { 0: { fontStyle: 'bold' } } });
  });
  doc.setFontSize(8); doc.text(`Erstellt am ${dateTime(Date.now())} Uhr.`, 14, doc.lastAutoTable.finalY + 8);
  return shareFile(new File([doc.output('blob')], name + '.pdf', { type: 'application/pdf' }));
}
