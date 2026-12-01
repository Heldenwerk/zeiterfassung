# Store-Apps (Android + iPhone) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die bestehende Zeiterfassung als Android- und iPhone-App (`de.gymstar.zeiterfassung`) mit Hallen-Erinnerung, Google/Apple/E-Mail-Login und Konto löschen, automatisch gebaut und hochgeladen über GitHub Actions.

**Architecture:** Capacitor-Hülle in `app/` lädt die Live-Seite `https://heldenwerk.github.io/zeiterfassung/`. Ein eigenes Capacitor-Plugin `Hallenwecker` (Kotlin/Swift) überwacht die Stempelorte als System-Geofences und zeigt nur lokale Benachrichtigungen. Die Web-App spricht das Plugin über `native.js` an und bleibt im Browser unverändert.

**Tech Stack:** Vanilla JS + Firebase compat 10.14.1 (bestehend), Capacitor (aktuelle stabile Major, Android + iOS), `@capacitor-firebase/authentication`, Kotlin (GeofencingClient), Swift (CLLocationManager), GitHub Actions (`ubuntu-latest`, `macos-latest`).

**Spec:** `docs/superpowers/specs/2026-12-01-store-apps-design.md`

## Global Constraints

- App-Kennung überall `de.gymstar.zeiterfassung`, Anzeigename `Zeiterfassung`, Team/Konto GYMSTAR GmbH bzw. Play-Konto „GYMSTAR Clubs“ (ID 6139895736065176124).
- Live-URL `https://heldenwerk.github.io/zeiterfassung/`. Web-Änderungen dürfen nie einen Store-Upload brauchen.
- Geofence-Ereignisse werden **nie** an Firebase oder einen anderen Server geschickt oder gespeichert.
- Die Erinnerung stempelt nie selbst. Antippen öffnet die App auf „Stempeln“ in der passenden Firma.
- Höchstens eine Erinnerung pro Art (Ankunft/Abfahrt) und Ort in 30 Minuten. Geofence-Radius mindestens 100 m.
- Keine Schlüssel, Passwörter oder Keystores im Repo, nur in GitHub-Secrets, `~/.appstoreconnect`, `~/.googleplay` und im Key-Tresor.
- Nicht anfassen: mysports-App `com.mysports.branded.gymstar`, Apple-Schlüssel „Management API“, die Play-App „GYMSTAR“.
- Alle neuen Texte über `t('…')` und in `i18n.js` mit RU/UK. Keine Gedankenstriche in Texten. PDF/CSV bleiben deutsch.
- Firestore-Regeln bleiben gleich, außer Task 4 beweist, dass eine Änderung nötig ist.
- Nach jeder Web-Änderung `?v=` in `index.html`, `CACHE` in `sw.js` und `APP_VERSION` in `app.js` hochzählen, `node test.js`, committen, pushen.

## Review Focus

1. Nutzer erlaubt nur „beim Verwenden“ statt „immer“: Die App läuft normal weiter, der Schalter zeigt „Nur wenn die App offen ist“, es gibt keinen Absturz und keine Endlos-Abfrage. Test in Task 3.
2. Keine Firma hat Stempelorte: Es werden keine Geofences registriert, und der Schalter erklärt „Noch kein Stempelort eingetragen“. Test in Task 1 und Task 3.
3. Abmelden oder Konto löschen: Das Plugin wird abgeschaltet (`disable()`), sonst kämen weiter Erinnerungen für ein fremdes Konto. Test in Task 3 und Task 4.
4. Chef ändert oder löscht einen Stempelort, oder der Nutzer wechselt die Firma: Die Geofences werden neu gesetzt. Test in Task 3.
5. Die App startet ohne Internet: Die Ersatzseite erscheint statt eines weißen Bildschirms, und mit Netz lädt sie neu. Test in Task 6.

---

### Task 1: Reine Logik für den Hallenwecker

**Files:**
- Modify: `logic.js` (neue Funktion, Export erweitern)
- Test: `test.js`

**Interfaces:**
- Produces: `hallenPlaces(firms)` mit `firms: Array<{ id, name, places: Array<{name, lat, lng, r}> }>` gibt `Array<{ id: string, firmId, firmName, name, lat, lng, r }>` zurück. Die `id` ist `${firmId}:${index}`, `r = Math.max(r, 100)`, Firmen ohne `places` werden übersprungen.

- [ ] **Step 1: Failing test** in `test.js`:
  - zwei Firmen, eine mit 2 Orten (r 50 und 150), eine ohne `places`
  - erwartet: Länge 2, `[0].id === 'f1:0'`, `[0].r === 100`, `[1].r === 150`, `[0].firmName === 'Heldenwerker GmbH'`
  - `hallenPlaces([])` ergibt `[]`
- [ ] **Step 2:** `node test.js` → FAIL (`hallenPlaces is not a function`).
- [ ] **Step 3:** `hallenPlaces` in `logic.js` schreiben und in `module.exports` aufnehmen.
- [ ] **Step 4:** `node test.js` → „Alle Tests grün“.
- [ ] **Step 5:** Commit `logic: hallenPlaces für den Hallenwecker`.

### Task 2: `native.js`, Brücke zur App-Hülle

**Files:**
- Create: `native.js` (wie `logic.js`: Browser-Global und `module.exports`)
- Modify: `index.html` (Script nach `i18n.js`, vor `app.js`)
- Test: `test.js`

**Interfaces:**
- Consumes: `hallenPlaces` (Task 1)
- Produces:
  - `isNative(): boolean`, ist `!!globalThis.Capacitor?.isNativePlatform?.()`
  - `nativePlugin(name): object | null`, liefert `globalThis.Capacitor?.Plugins?.[name] ?? null`
  - `hallenSync({ enabled, firms, clockedIn, texts }, plugin = nativePlugin('Hallenwecker')): Promise<'off'|'none'|'on'>`
    - ohne Plugin: `'off'`, kein Aufruf
    - `enabled` falsch: `plugin.disable()`, Ergebnis `'off'`
    - keine Orte: `plugin.disable()`, Ergebnis `'none'`
    - sonst: `plugin.setPlaces({ places })`, dann `plugin.setState({ clockedIn, texts })`, Ergebnis `'on'`
    - `clockedIn: Record<firmId, boolean>`, `texts: { arrive: string, leave: string }` mit Platzhaltern `{p}` (Ort) und `{f}` (Firma)

- [ ] **Step 1: Failing tests** mit Fake-Plugin, das Aufrufe protokolliert:
  - (a) ohne Plugin gibt es `'off'`
  - (b) `enabled: false` ruft nur `disable` auf
  - (c) Firmen ohne Orte rufen `disable` auf und ergeben `'none'`
  - (d) mit Orten: Aufrufreihenfolge `['setPlaces', 'setState']`, und `setPlaces` bekommt `hallenPlaces(firms)`
- [ ] **Step 2:** `node test.js` → FAIL.
- [ ] **Step 3:** `native.js` schreiben und in `index.html` einbinden.
- [ ] **Step 4:** `node test.js` → grün. Im Browser (Vorschau `zeiterfassung-test`) ist `isNative() === false`, und es gibt keine Konsolenfehler.
- [ ] **Step 5:** Commit `native.js: Brücke zum Hallenwecker`.

### Task 3: Hallenwecker in der Web-App (Erklärseite, Schalter, Synchronisierung)

**Files:**
- Modify: `app.js` (neuer Abschnitt `// ---------- Hallenwecker (nur App) ----------`, Aufrufe in `loadFirms`, `useFirm`, Firmen-Snapshot, `stamp`, `undoStamp`, `logout`, `kontoHtml`), `i18n.js`, `style.css`

**Interfaces:**
- Consumes: `isNative`, `nativePlugin`, `hallenSync` (Task 2)
- Produces:
  - `syncHallen(): Promise<void>`: liest für jede Firma in `firms` die eigenen Stempel der letzten 36 h per `get()` und ermittelt `current(...).state !== 'aus'`. Dann ruft sie `hallenSync` mit `enabled = ls('hallen') === '1'` und Texten aus `t()` auf.
  - `hallenIntro()`: Erklärseite als Sheet
  - `hallenToggle(on: boolean)`
  - Listener `reminderTap` → `useFirm(firmId)`, `setTab('stempeln')`
  - Texte der Erklärseite laut Spec: „Die App erinnert dich, wenn du an der Halle ankommst oder wegfährst. Dein Standort wird dafür nicht gespeichert und nicht übertragen.“ Knöpfe „Erlauben“ und „Nicht jetzt“.
  - Benachrichtigungen: `arrive` = „{p}: Einstempeln?“ und `leave` = „{p}: Feierabend stempeln?“. Den Firmennamen setzt das Plugin als Titel `{f}`.

Verhalten:
- `hallenIntro` öffnet sich einmal nach dem Datenschutz-Hinweis, nur wenn `isNative()` gilt, irgendeine Firma Orte hat und `ls('hallenAsked')` fehlt.
- „Erlauben“ setzt `hallen=1`, dann folgen `plugin.requestPermissions()` und `syncHallen()`. „Nicht jetzt“ setzt nur `hallenAsked`.
- In Konto → Standort und Datenschutz steht der Schalter „Erinnerung an der Halle“, nur in der App. Der Status darunter ist einer dieser Texte:
  - „An“
  - „Nur wenn die App offen ist (Standort ‚Immer‘ fehlt)“
  - „Noch kein Stempelort eingetragen“
  - „Aus“
- `syncHallen()` läuft nach `loadFirms`, nach jedem erfolgreichen Stempel und Rückgängig, wenn sich `firm.places` im Firmen-Snapshot ändert, und beim Wechsel der Sprache. `logout()` und Konto löschen rufen vorher `hallenSync({ enabled: false, … })` auf.

- [ ] **Step 1: Prüfskript für die Vorschau** (in `scratchpad`, nicht im Repo). Fake `window.Capacitor = { isNativePlatform: () => true, Plugins: { Hallenwecker: fake } }` vor dem Laden setzen. Erwartet:
  - (a) nach Login und `acceptPrivacy` öffnet sich die Erklärseite, wenn Orte da sind
  - (b) „Erlauben“ führt zu `requestPermissions`, `setPlaces` und `setState`
  - (c) ohne Orte zeigt der Schalter „Noch kein Stempelort eingetragen“ (Review Focus 2)
  - (d) `requestPermissions` liefert `{ location: 'whenInUse' }`: Der Status zeigt „Nur wenn die App offen ist …“, es gibt keine zweite Abfrage (Review Focus 1)
  - (e) Stempelort hinzufügen oder Firma wechseln ruft `setPlaces` erneut auf (Review Focus 4)
  - (f) `logout()` ruft `disable` auf (Review Focus 3)
  - (g) `stamp('start')` ruft `setState` mit `clockedIn[f1] === true` auf
- [ ] **Step 2:** Skript laufen lassen → FAIL.
- [ ] **Step 3:** Abschnitt in `app.js` umsetzen, Texte DE/RU/UK in `i18n.js`, Schalter-Stil in `style.css`.
- [ ] **Step 4:** Prüfskript → alles erfüllt. Ohne Fake-Capacitor ist nichts davon sichtbar. `node test.js` und das Schlüssel-Prüfskript (`keys.js`) melden keine fehlende Übersetzung.
- [ ] **Step 5:** Versionen hochzählen, Commit `Hallenwecker: Erklärseite, Schalter, Sync`, pushen.

### Task 4: Konto löschen

**Files:**
- Modify: `app.js` (`deleteAccount()`, Knopf in `kontoHtml` unter „App“), `i18n.js`
- Modify, nur falls nötig: `firestore.rules`

**Interfaces:**
- Produces: `deleteAccount(): Promise<void>`
  1. `confirm(t('Konto wirklich löschen? …'))`
  2. Hallenwecker aus
  3. für jede Firma `members/{uid}` löschen
  4. `users/{uid}` löschen
  5. `me.delete()`. Bei `auth/requires-recent-login` erscheint der Hinweis „Bitte melde dich kurz neu an und tippe dann nochmal auf Konto löschen“, danach `auth.signOut()`.
- Bestätigungstext: „Konto löschen? Deine Anmeldung und dein Profil werden gelöscht. Deine Arbeitszeiten bewahrt die Firma nach den gesetzlichen Fristen auf.“

- [ ] **Step 1: Prüfskript Vorschau.** Erwartet nach `deleteAccount()`:
  - members-Dokument weg, users-Dokument weg
  - `me.delete` aufgerufen (Attrappe um `delete` erweitern)
  - Stempel des Nutzers noch vorhanden
  - Im Team des Chefs erscheint der Name aus den Stempeln nicht mehr als Mitglied, die Stempel bleiben abrufbar.
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Umsetzen. Gegen das echte Firebase mit dem Testkonto prüfen (Dominik bestätigt vorher), ob die Regeln das Löschen von `users/{uid}` und `members/{uid}` erlauben. Nur wenn nicht, die Regel minimal anpassen und in der Konsole veröffentlichen.
- [ ] **Step 4:** Prüfskript grün. `keys.js` ohne fehlende Texte.
- [ ] **Step 5:** Versionen hochzählen, Commit `Konto löschen`, pushen.

### Task 5: Datenschutzerklärung

**Files:**
- Create: `datenschutz.html` (eigenständige Seite, gleicher Stil, `<html lang>` umschaltbar DE/RU/UK über `?lang=`)
- Modify: `app.js` (Link in Konto → Standort und Datenschutz), `i18n.js`

Inhalt genau nach Spec Abschnitt 6:
- Verantwortliche
- gespeicherte Daten
- Hallenwecker ohne Übertragung
- Firebase Frankfurt
- wer die Daten sieht
- Konto löschen und Aufbewahrung
- Rechte und Kontakt

Platzhalter, die Dominik oder die Chefs füllen müssen (Anschrift, Kontakt-Mail, ggf. Datenschutzbeauftragter), sind deutlich als `[bitte ergänzen]` markiert. Live geht die Seite erst nach Freigabe.

- [ ] **Step 1:** Seite schreiben, in der Vorschau öffnen. Prüfen: keine Konsolenfehler, lesbar in Handybreite und hell/dunkel, `?lang=ru` zeigt Russisch.
- [ ] **Step 2:** Link im Konto prüfen.
- [ ] **Step 3:** Commit `Datenschutzerklärung (Entwurf)`, pushen. Dominik den Link und die `[bitte ergänzen]`-Stellen nennen.

### Task 6: Capacitor-Hülle in `app/`

**Files:**
- Create: `app/package.json`, `app/capacitor.config.json`, `app/www/index.html` (Ersatzseite ohne Netz, DE/RU/UK nach `navigator.language`, Knopf „Erneut versuchen“, bei `online` neu laden), `app/.gitignore` (`node_modules`, Build-Ordner, `*.keystore`, `*.p12`, `*.p8`, `*.json`-Schlüssel), `app/android/`, `app/ios/`

**Interfaces:**
- `capacitor.config.json`:
  - `appId` `de.gymstar.zeiterfassung`, `appName` `Zeiterfassung`, `webDir` `www`
  - `server.url` = Live-URL, `server.errorPath` `index.html`
  - `server.allowNavigation` mit `heldenwerk.github.io`, `*.firebaseapp.com`, `accounts.google.com`, `appleid.apple.com`
  - `plugins.FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com', 'apple.com'] }`
- Abhängigkeiten: `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/ios`, `@capacitor-firebase/authentication`, `firebase` (vom Plugin verlangt) und das lokale Plugin `hallenwecker` als `file:plugins/hallenwecker` (Task 7/8).

- [ ] **Step 1:** `npm init`/Install in `app/`, dann `npx cap add android`. Ebenso `npx cap add ios`. Geht das unter Windows nicht, wird `app/ios` im ersten Lauf des iOS-Jobs aus Task 10 erzeugt und per Bot-Commit ins Repo übernommen.
- [ ] **Step 2:** App-Symbole aus `icon-512.png` erzeugen (`@capacitor/assets` oder per Skript), Startbildschirm in der Hintergrundfarbe `#0b0b0c`.
- [ ] **Step 3:** Prüfen, dass GitHub Pages durch `app/` nichts kaputt macht: Die Live-Seite lädt, `node test.js` ist grün.
- [ ] **Step 4:** Commit `app: Capacitor-Hülle`, pushen. Der Build-Nachweis folgt in Task 10 (Review Focus 5: Ersatzseite bei Flugmodus wird dort auf dem Gerät geprüft).

### Task 7: Hallenwecker-Plugin Android

**Files:**
- Create: `app/plugins/hallenwecker/package.json`, `src/definitions.ts`/`index.js` (JS-Schnittstelle), `android/src/main/java/de/gymstar/hallenwecker/HallenweckerPlugin.kt`, `GeofenceReceiver.kt`, `BootReceiver.kt`, `Store.kt`, `android/src/main/AndroidManifest.xml`
- Test: `android/src/test/java/de/gymstar/hallenwecker/ThrottleTest.kt`

**Interfaces (für Task 3 und Task 8 gleich):**
- `requestPermissions(): Promise<{ location: 'always' | 'whenInUse' | 'denied', notifications: 'granted' | 'denied' }>`
- `checkPermissions()`: gleiche Rückgabe
- `setPlaces({ places: Array<{ id, firmId, firmName, name, lat, lng, r }> }): Promise<void>`: ersetzt alle Geofences
- `setState({ clockedIn: Record<string, boolean>, texts: { arrive: string, leave: string } }): Promise<void>`
- `disable(): Promise<void>`: Geofences weg, Speicher leer
- Event `reminderTap`: `{ firmId: string }`
- Kanal-ID `hallenwecker`, Kanalname aus `texts` bzw. „Erinnerungen“

Verhalten:
- Ankunft ohne Einstempeln bzw. Abfahrt mit Einstempeln löst eine Benachrichtigung aus. Titel ist `{f}`, Text ist `texts.arrive`/`leave` mit eingesetztem `{p}`. Antippen öffnet MainActivity mit Extra `firmId`, das Plugin feuert `reminderTap`.
- Throttle: Schlüssel `${placeId}:${art}`, 30 Minuten. Reine Funktion `shouldNotify(last: Long?, now: Long): Boolean`.
- Neustart und Update registrieren die Geofences aus `Store` neu.
- Berechtigungen im Manifest: `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`.

- [ ] **Step 1: Failing unit test** `ThrottleTest`:
  - `shouldNotify(null, t)` ist true
  - `shouldNotify(t, t + 29*60_000)` ist false
  - `shouldNotify(t, t + 30*60_000)` ist true
- [ ] **Step 2:** Im CI-Job (Task 10, `./gradlew :hallenwecker:testDebugUnitTest`) → FAIL.
- [ ] **Step 3:** Plugin umsetzen.
- [ ] **Step 4:** CI: Unit-Test grün, `bundleRelease` baut.
- [ ] **Step 5:** Commit `Hallenwecker Android`.

### Task 8: Hallenwecker-Plugin iOS

**Files:**
- Create: `app/plugins/hallenwecker/ios/Sources/HallenweckerPlugin/HallenweckerPlugin.swift`, `RegionMonitor.swift`, `Throttle.swift`, Package/Podspec nach Capacitor-Vorlage
- Modify: `app/ios/App/App/Info.plist`
  - `NSLocationWhenInUseUsageDescription` und `NSLocationAlwaysAndWhenInUseUsageDescription`, deutsch: „Die App erinnert dich ans Ein- und Ausstempeln, wenn du an einem Stempelort ankommst oder wegfährst. Dein Standort wird dafür nicht gespeichert.“
  - Dazu `InfoPlist.strings` für ru und uk
- Test: `ios/Tests/HallenweckerTests/ThrottleTests.swift`

**Interfaces:** identisch zu Task 7.
- iOS-Grenze: höchstens 20 Regionen. Bei mehr als 20 Orten werden die ersten 20 genommen.
- `requestPermissions` fragt zuerst „When In Use“, dann „Always“.
- Antippen über den `UNUserNotificationCenter`-Delegate löst `reminderTap` mit `firmId` aus `userInfo` aus.

- [ ] **Step 1: Failing test** `ThrottleTests`, gleiche drei Fälle wie in Task 7.
- [ ] **Step 2:** Im CI-Job (Task 11, `swift test` bzw. `xcodebuild test`) → FAIL.
- [ ] **Step 3:** Plugin umsetzen.
- [ ] **Step 4:** CI: Tests grün, Archive baut.
- [ ] **Step 5:** Commit `Hallenwecker iOS`.

### Task 9: Native Anmeldung (Google, Apple, E-Mail) und Firebase/Apple-Einrichtung

**Files:**
- Modify: `app.js` (`oauth(kind)`), `firebase-config.js` (`APPLE_LOGIN = true`)
- Create: `app/android/app/google-services.json`, `app/ios/App/App/GoogleService-Info.plist`
- Modify: `app/ios/App/App/App.entitlements` (Sign in with Apple), URL-Schema für Google (`REVERSED_CLIENT_ID`) in `Info.plist`

**Interfaces:**
- `oauth(kind: 'google' | 'apple')`: Bei `isNative()` gilt:
  - `FirebaseAuthentication.signInWithGoogle()` → `auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(r.credential.idToken))`
  - `signInWithApple()` → `auth.signInWithCredential(new firebase.auth.OAuthProvider('apple.com').credential({ idToken: r.credential.idToken, rawNonce: r.credential.nonce }))`
  - Im Browser bleibt es bei Popup bzw. Redirect.
  - Abbruch durch den Nutzer zeigt keine Fehlermeldung.

Einrichtung (im Browser über Claude in Chrome, Konto `/u/3` bzw. Apple-Admin; was die Sicherheitsprüfung blockiert, klickt Dominik):
1. **Apple App-ID:** `de.gymstar.zeiterfassung` mit „Sign in with Apple“ anlegen, per API (`asc.mjs POST /v1/bundleIds`, dann Capability). Die Ausführung bestätigt Dominik vorher.
2. **Apple Services ID** `de.gymstar.zeiterfassung.web` mit Domain `heldenwerker-zeiterfassung.firebaseapp.com` und Return-URL `https://heldenwerker-zeiterfassung.firebaseapp.com/__/auth/handler`.
3. **Apple-Schlüssel** „Sign in with Apple Zeiterfassung“ (.p8, Download nach OK) für Firebase. Ablage in `~/.appstoreconnect/` und im Tresor.
4. **Firebase:** Anbieter Apple einschalten (Services ID, Team-ID, Key-ID, Schlüssel). Android-App `de.gymstar.zeiterfassung` mit SHA-1/SHA-256 des Upload-Schlüssels (Task 10) und der Play-App-Signatur (nach dem ersten Upload aus der Play Console) registrieren. iOS-App registrieren und Config-Dateien herunterladen.
5. **Autorisierte Domains** prüfen.

- [ ] **Step 1: Prüfskript Vorschau** mit Fake `FirebaseAuthentication`, das `{ credential: { idToken: 'x', nonce: 'n' } }` liefert. Erwartet:
  - `oauth('apple')` ruft `auth.signInWithCredential` mit Anbieter `apple.com` und `rawNonce: 'n'` auf
  - `oauth('google')` mit `google.com`
  - ohne Fake bleibt der Popup-Weg
  - Abbruch (Fehlercode des Plugins für „canceled“) zeigt keinen Fehler
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** `oauth` umbauen. Einrichtung 1 bis 5 durchführen, `APPLE_LOGIN = true`.
- [ ] **Step 4:** Prüfskript grün. Im echten Browser zeigt die Anmeldeseite „Mit Apple anmelden“, und Dominik testet es einmal.
- [ ] **Step 5:** Commit `Anmeldung mit Apple und nativ in den Apps`, pushen.

### Task 10: Android-Build und Upload (GitHub Actions)

**Files:**
- Create: `.github/workflows/apps.yml` (Jobs `android` und `ios`, Auslöser `workflow_dispatch` und Tags `app-v*`), `app/scripts/play-upload.mjs` (Node: Service-Account-JWT wie im Test vom 01.12., Edit anlegen, AAB hochladen, Track `internal`, Commit)
- Modify: `app/android/app/build.gradle` (Signatur aus Umgebungsvariablen, `versionCode = GITHUB_RUN_NUMBER`, `versionName = 1.0.<run>`)

**Interfaces:**
- Secrets: `ANDROID_UPLOAD_P12` (base64), `ANDROID_UPLOAD_PASSWORD`, `PLAY_SERVICE_ACCOUNT_JSON`
- `node app/scripts/play-upload.mjs <aab> internal` → Exit 0 und Ausgabe der Versionsnummer

- [ ] **Step 1: Upload-Schlüssel lokal erzeugen.**
  - `openssl req -x509 -newkey rsa:2048 -days 10000 -nodes …` und `openssl pkcs12 -export -name upload …` erzeugen `~/.googleplay/upload.p12`
  - Passwort zufällig in `~/.googleplay/upload.env`
  - Kopie in den Tresor (Dominik entsperrt), Eintrag in `Wiederherstellen.md`
  - SHA-1/SHA-256 notieren, für Task 9
- [ ] **Step 2:** Secrets setzen mit `GH_TOKEN=$(gh auth token -u Heldenwerk) gh secret set … -R Heldenwerk/zeiterfassung`.
- [ ] **Step 3:** Job `android`:
  1. checkout, JDK 17, Node 22, `npm ci` in `app/`, `npx cap sync android`
  2. `./gradlew :hallenwecker:testDebugUnitTest bundleRelease`
  3. `play-upload.mjs`
- [ ] **Step 4:** Workflow starten (`gh workflow run apps.yml`). Erwartet:
  - Job grün
  - in der Play Console unter „Interner Test“ eine Version 1.0.N
  - Prüfen, ob Google den Pflichttest mit 12 Testern verlangt, und Dominik Bescheid geben
- [ ] **Step 5:** Commit `CI: Android-Build und Upload`.

### Task 11: iOS-Build und TestFlight

**Files:**
- Modify: `.github/workflows/apps.yml` (Job `ios`), `app/ios/App/App.xcodeproj` (Team-ID, Bundle-ID, automatische Signierung)
- Create: `app/ios/ExportOptions.plist` (`method: app-store-connect`, `signingStyle: automatic`)

**Interfaces:**
- Secrets: `ASC_KEY_ID` (LCC3WQ82K3), `ASC_ISSUER_ID`, `ASC_KEY_P8`
- Build-Nummer = `GITHUB_RUN_NUMBER`

- [ ] **Step 1:** App-Eintrag in App Store Connect anlegen (im Browser: Apps → „+“, Name „Zeiterfassung“, Bundle-ID aus Task 9, SKU `zeiterfassung`, Sprache Deutsch). Danach den Antrag auf **Unlisted App Distribution** stellen.
- [ ] **Step 2:** Job `ios`:
  1. `macos-latest`, `npm ci`, `npx cap sync ios`
  2. Plugin-Tests
  3. `xcodebuild archive -allowProvisioningUpdates -authenticationKeyPath … -authenticationKeyID … -authenticationKeyIssuerID …`
  4. `-exportArchive`
  5. `xcrun altool --upload-app --apiKey … --apiIssuer …`
- [ ] **Step 3:** Workflow starten. Erwartet: Job grün, der Build erscheint in TestFlight (Verarbeitung bis ca. 30 Minuten).
- [ ] **Step 4:** Interne TestFlight-Gruppe „Team“ mit Dominik anlegen (per API), Build zuweisen.
- [ ] **Step 5:** Commit `CI: iOS-Build und TestFlight`.

### Task 12: Gerätetest mit Dominik

Keine Dateien. Prüfliste laut Spec Abschnitt 10, auf iPhone (TestFlight) und Android (interner Test), mit dem Testkonto und einem Test-Stempelort in der Nähe:

- [ ] Anmelden mit Google, Apple und E-Mail, jeweils einmal.
- [ ] Erklärseite und Berechtigungen „Immer“ bzw. „Nur beim Verwenden“ (Review Focus 1).
- [ ] Ankommen ohne Einstempeln bringt „Einstempeln?“, Wegfahren mit Einstempeln bringt „Feierabend stempeln?“, in DE und RU.
- [ ] Antippen öffnet „Stempeln“ in der richtigen Firma.
- [ ] Nach einem Handy-Neustart kommt die Erinnerung weiterhin.
- [ ] Flugmodus beim Start zeigt die Ersatzseite, mit Netz lädt die App (Review Focus 5).
- [ ] Abmelden und danach Ankommen bringt keine Erinnerung (Review Focus 3).
- [ ] Konto löschen mit dem Testkonto, danach ist die Anmeldung nicht mehr möglich (nur nach Dominiks OK).
- [ ] Gefundene Fehler gehen als eigene Folgeaufgaben zurück in Task 3, 7, 8 oder 9.

### Task 13: Store-Einträge und Freigabe

**Files:**
- Create: `app/store/texte.md` (Kurz- und Langbeschreibung DE/RU/UK, Prüfhinweise, Texte für Datensicherheit), `app/store/feature-graphic.png` (1024 × 500), Screenshots unter `app/store/screens/`

- [ ] **Step 1:** Texte schreiben (Zielgruppe Mitarbeiter von Heldenwerker und Gymstar). Dominik liest gegen.
- [ ] **Step 2:** Play per API: Texte, Symbol, Grafik, Screenshots. Per Browser:
  - Datenschutz-URL
  - App-Zugriff mit Prüfkonto, Passwort trägt Dominik ein
  - Werbung nein, Zielgruppe 18+, Altersfreigabe, Datensicherheit
  - Formular Hintergrund-Standort: Claude schreibt den Ablauf fürs Video, Dominik nimmt es auf, lädt es nicht gelistet auf YouTube hoch und trägt den Link ein
- [ ] **Step 3:** Apple per API bzw. Browser:
  - Beschreibung, Screenshots 6,7″/6,5″, Datenschutz-Angaben
  - Prüfhinweise mit Testkonto
  - Kategorie Business
- [ ] **Step 4:** Nach Freigabe der Datenschutzerklärung durch die Chefs und bestandener Prüfliste (Task 12):
  - Play: Produktion zur Prüfung schicken
  - Apple: zur Prüfung einreichen
  - Status melden
- [ ] **Step 5:** `docs/einrichten.md` um „Apps“ ergänzen: wie man baut, testet und freigibt. Gedächtnis-Notiz aktualisieren.
