// Lädt ein Android-App-Bundle in eine Play-Spur (Standard: internal).
// Aufruf: node app/scripts/play-upload.mjs <datei.aab> [spur]
// Dienstkonto als JSON in PLAY_SERVICE_ACCOUNT_JSON (GitHub-Secret) oder als Datei in PLAY_SERVICE_ACCOUNT_FILE.
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

const PKG = 'de.gymstar.zeiterfassung';
const [aab, track = 'internal'] = process.argv.slice(2);
if (!aab) { console.error('Aufruf: node play-upload.mjs <datei.aab> [spur]'); process.exit(1); }
const sa = JSON.parse(process.env.PLAY_SERVICE_ACCOUNT_JSON || readFileSync(process.env.PLAY_SERVICE_ACCOUNT_FILE, 'utf8'));

async function token() {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const data = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: sa.token_uri, iat: now, exp: now + 3600 });
  const jwt = data + '.' + createSign('RSA-SHA256').update(data).sign(sa.private_key).toString('base64url');
  const r = await fetch(sa.token_uri, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) });
  const j = await r.json();
  if (!j.access_token) throw new Error('Kein Token: ' + JSON.stringify(j));
  return j.access_token;
}

const auth = { Authorization: 'Bearer ' + await token() };
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}/edits`;
async function call(url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { ...auth, ...opt.headers } });
  const t = await r.text();
  if (!r.ok) throw Object.assign(new Error(`${r.status} ${url}\n${t}`), { body: t });
  return t ? JSON.parse(t) : {};
}

const edit = await call(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
const up = await call(`https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PKG}/edits/${edit.id}/bundles?uploadType=media`,
  { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: readFileSync(aab) });
console.log('Hochgeladen: Version', up.versionCode);

// Eine App, die noch nie veröffentlicht war, nimmt nur Entwürfe an
const setTrack = status => call(`${API}/${edit.id}/tracks/${track}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ track, releases: [{ name: `1.0.${up.versionCode}`, versionCodes: [String(up.versionCode)], status }] }) });
let status = 'completed';
try { await setTrack(status); }
catch (e) { if (!/draft/i.test(e.body || '')) throw e; status = 'draft'; await setTrack(status); }
await call(`${API}/${edit.id}:commit`, { method: 'POST' });
console.log(`Spur ${track}: Version 1.0.${up.versionCode} (${status === 'draft' ? 'Entwurf, in der Play Console freigeben' : 'freigegeben'})`);
