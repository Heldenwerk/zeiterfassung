# Zeiterfassung als App im App Store und Play Store

Stand: 01.12.2026. Entscheidungen mit Dominik (Entwickler, nicht Chef) im Gespräch getroffen.

## Warum

Die Zeiterfassung läuft heute als Web-App (heldenwerk.github.io/zeiterfassung, Firebase-Projekt `heldenwerker-zeiterfassung`). Eine Web-App bekommt den Standort nur im Moment des Stempelns. Dominik will die App im App Store und im Play Store, damit sie **im Hintergrund an der Halle erinnern** kann: Wer ankommt und nicht eingestempelt ist, bekommt „Einstempeln?“, wer wegfährt und noch eingestempelt ist, „Feierabend stempeln?“. Außerdem wirkt eine Store-App für Mitarbeiter offizieller und ist leichter zu installieren.

Dominik arbeitet ausschließlich über Claude und GitHub (Windows-PC, kein Mac, kein Android Studio). **Änderungen sollen wie bisher im Repo passieren und danach ohne Store-Upload in Browser, iPhone- und Android-App ankommen.**

## Ziele

1. Android-App im Play Store und iPhone-App im App Store, beide unter GYMSTAR GmbH, Kennung `de.gymstar.zeiterfassung`, Name „Zeiterfassung“.
2. Die Apps zeigen die bestehende Web-App (gleicher Code, gleiche Firestore-Regeln, Stempeln weiter mit Serverzeit).
3. Erinnerung an den Stempelorten (Geofence) im Hintergrund, auch wenn die App geschlossen ist, mit Benachrichtigung in der Sprache des Nutzers (DE/RU/UK).
4. Anmeldung in Apps und Browser mit **Google, Apple-ID und E-Mail**.
5. Builds und Store-Uploads laufen automatisch über GitHub Actions. Claude kann alles über die vorhandenen API-Schlüssel steuern.
6. Datenschutzerklärung als eigene Seite, verlinkt in beiden Stores und in der App.

## Nicht-Ziele

- Kein automatisches Stempeln durch den Geofence. Die Erinnerung öffnet nur die App, gestempelt wird von Hand wie bisher.
- Keine Wegaufzeichnung, keine Zeitachse, keine regelmäßige Ortung.
- Keine Offline-Stempel. Stempeln bleibt online, damit die Serverzeit gilt.
- Kein Neuschreiben der Oberfläche als native App.

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)

- Geofence-Ereignisse (Ankunft, Abfahrt) werden **nie an den Server geschickt oder gespeichert**. Sie bleiben auf dem Handy und lösen nur die lokale Benachrichtigung aus. So bleibt es rechtlich sauber und ohne Überwachung.
- Ein normales Web-Update darf keinen neuen Store-Upload brauchen.
- Kein Schlüssel und kein Passwort landet im öffentlichen Repo (das Repo ist öffentlich, GitHub Pages veröffentlicht alles darin).
- Die bestehende Web-App im Browser darf nicht schlechter werden.

## Rahmenbedingungen

- Repo `Heldenwerk/zeiterfassung` ist öffentlich und wird komplett über GitHub Pages ausgeliefert. Claude hat Admin-Rechte, kann also Actions-Geheimnisse setzen.
- Zugänge sind vorhanden: Apple-Teamschlüssel „Claude Zeiterfassung“ (Admin, `~/.appstoreconnect/`), Google-Dienstkonto `play-upload@…` mit App-Admin nur für Zeiterfassung (`~/.googleplay/play-upload.json`). Die Play-App `de.gymstar.zeiterfassung` ist angelegt. Bei Apple gibt es noch keinen App-Eintrag. Den kann die API nicht anlegen, er muss im Browser angelegt werden.
- Im Apple-Team gibt es die mysports-App „GYMSTAR - Connect with the gym“ (`com.mysports.branded.gymstar`). Sie und der Gymstar-Schlüssel „Management API“ werden nicht angefasst.
- Auf dem PC gibt es weder Java noch das Android SDK. Alles wird in GitHub Actions gebaut: Android auf `ubuntu-latest`, iOS auf `macos-latest`, das bei öffentlichen Repos kostenlos ist.
- Firestore-Regeln und Datenmodell bleiben gleich. Die neuen Funktionen sind reine Oberfläche oder Handy-Funktionen.
- Store-Richtlinien: Google verlangt für Hintergrund-Standort eine Erklärung in der App vor der Abfrage, ein Formular und ein Video (YouTube-Link). Apple verlangt „Mit Apple anmelden“, sobald Google-Login angeboten wird (4.8), und eine App, die mehr ist als eine Webseite (4.2). Die Geofence-Erinnerung und das native Anmelden decken das ab.

## Ansätze (betrachtet)

| Ansatz | Vorteil | Nachteil | Entscheidung |
|---|---|---|---|
| **A. Capacitor-Hülle, die die Live-Seite lädt** (`server.url`) | Web-Änderungen landen sofort in beiden Apps, ein Code für alles | Apple könnte eine reine Webhülle ablehnen, die nativen Funktionen sprechen dagegen. Offline zeigt die App nur einen Hinweis. | **gewählt** |
| B. Capacitor mit eingebauten Web-Dateien | Läuft offline, Apple-sicherer | Jede kleine Änderung braucht neuen Build und Store-Prüfung. Das widerspricht Dominiks Arbeitsweise. | verworfen |
| C. Native App neu schreiben (React Native/Flutter) | Beste Optik und Prüfung | Doppelter Code, Wochen Arbeit, Web-App müsste parallel gepflegt werden | verworfen |
| Geofence: fertiges Plugin (Transistorsoft) | Ausgereift | Android-Lizenz ca. 400 $ | verworfen |
| Geofence: kostenlose Cordova-Plugins | kostenlos | veraltet, unzuverlässig auf aktuellem Android/iOS | verworfen |
| **Geofence: eigenes kleines Capacitor-Plugin** | kostenlos, genau unser Bedarf, nutzt die Betriebssystem-Geofences (akkuschonend) | Eigener nativer Code (Kotlin + Swift) | **gewählt** |

## Entwurf

### 1. Aufbau im Repo

- Neuer Ordner `app/` mit dem Capacitor-Projekt: `package.json`, `capacitor.config.json`, `android/`, `ios/`, `www/` und `plugins/hallenwecker/`.
  - `www/` ist nur eine kleine Ersatzseite „Keine Verbindung, bitte Internet einschalten“.
  - `plugins/hallenwecker/` ist das eigene Plugin.
- `capacitor.config.json`:
  - `appId`: `de.gymstar.zeiterfassung`, `appName`: `Zeiterfassung`
  - `server.url`: `https://heldenwerk.github.io/zeiterfassung/`
  - `server.errorPath` zeigt auf die Ersatzseite
  - `allowNavigation` erlaubt nur heldenwerk.github.io und die Firebase-/Google-/Apple-Anmeldehosts
- Die Web-App erkennt die App-Hülle mit `window.Capacitor?.isNativePlatform?.()` und blendet nur dort die nativen Teile ein. Im Browser ändert sich nichts.

### 2. Hallenwecker (Geofence-Plugin)

Schnittstelle von der Web-App zum Plugin:

- `requestPermissions()`: erst Standort „beim Verwenden“, dann „immer“ (Android: `ACCESS_BACKGROUND_LOCATION`, iOS: „Always“), plus Benachrichtigungen (Android 13+ `POST_NOTIFICATIONS`).
- `setPlaces([{ id, name, lat, lng, r }])`: Die Web-App gibt die Stempelorte der aktiven Firma durch, sobald die Firma geladen ist oder sich ändert. Das Plugin ersetzt die registrierten Geofences. Radius mindestens 100 m.
- `setState({ clockedIn, texts })`: Die Web-App meldet nach jedem Stempeln und beim Start, ob eingestempelt ist. Dazu kommen die fertigen Benachrichtigungstexte in der Sprache des Nutzers.
- `disable()`: alles abmelden, z. B. beim Abmelden oder wenn der Nutzer die Erinnerung abschaltet.

Verhalten:
- Bei **Ankunft** und nicht eingestempelt: Benachrichtigung „{Ort}: Einstempeln?“. Bei **Abfahrt** und eingestempelt: „Feierabend stempeln?“.
- Höchstens eine Erinnerung pro Art und Ort innerhalb von 30 Minuten, gegen Flattern am Rand.
- Antippen öffnet die App auf „Stempeln“. Es wird nichts automatisch gestempelt.
- Zustand, Orte und Texte liegen nur auf dem Handy (Android SharedPreferences, iOS UserDefaults), damit die Erinnerung auch bei geschlossener App stimmt.
- **Android:** `GeofencingClient` plus `BroadcastReceiver` (Benachrichtigung über NotificationCompat). Nach Neustart und App-Update registriert ein `BOOT_COMPLETED`/`MY_PACKAGE_REPLACED`-Receiver die Geofences neu.
- **iOS:** `CLLocationManager.startMonitoring(for: CLCircularRegion)`, Benachrichtigung über `UNUserNotificationCenter`. Dafür ist kein Hintergrundmodus „location“ nötig.

In der Web-App:
- **Erklärseite vor der Abfrage** (nur in der App, einmal): „Die App erinnert dich, wenn du an der Halle ankommst oder wegfährst. Dein Standort wird dafür nicht gespeichert und nicht übertragen.“ Darunter die Knöpfe „Erlauben“ und „Nicht jetzt“. Die Seite ist in DE/RU/UK.
- **Konto → Standort und Datenschutz:** Schalter „Erinnerung an der Halle“, an oder aus.
- Ohne eingetragenen Stempelort gibt es keine Erinnerung, und das steht dort auch.

### 3. Anmeldung: Google, Apple-ID, E-Mail

- **Browser:** E-Mail und Google wie bisher. Neu kommt „Mit Apple anmelden“ dazu (Firebase `OAuthProvider('apple.com')`, `APPLE_LOGIN = true`).
- **Apps:** Plugin `@capacitor-firebase/authentication` mit `skipNativeAuth: true`. Die native Google- bzw. Apple-Anmeldung liefert ein Credential, die Web-App meldet sich damit per `signInWithCredential` im bestehenden Firebase-JS-SDK an. E-Mail läuft wie bisher.
  - Android: Google nativ, Apple über das Plugin (Browser-Ablauf).
  - iOS: Apple nativ, Google nativ.
- **Einrichtung Apple:**
  - App-ID `de.gymstar.zeiterfassung` mit „Sign in with Apple“
  - eine Services ID für den Browser, Rücksprung auf `heldenwerker-zeiterfassung.firebaseapp.com/__/auth/handler`
  - ein Sign-in-with-Apple-Schlüssel (.p8) für Firebase
  - Schlüssel anlegen geht nur im Browser, nicht per API
- **Einrichtung Firebase:**
  - Apple-Anbieter einschalten
  - Android-App (mit SHA-1/SHA-256 von Upload-Schlüssel und Play-App-Signatur) und iOS-App im Projekt registrieren
  - `google-services.json` und `GoogleService-Info.plist` ins Repo (die Werte darin sind wie die Web-Config öffentlich)
- Gleiche E-Mail mit verschiedenen Anmeldewegen: Die vorhandene Meldung „Diese E-Mail ist schon anders angemeldet“ bleibt. Konten verknüpfen kommt erst, wenn es gebraucht wird.

### 4. Automatische Builds (GitHub Actions)

- Workflow `apps.yml`, manuell startbar und bei Tags `app-v*`. Er baut nur die Hülle. Web-Änderungen brauchen ihn nicht.
- **Android:**
  1. JDK 17 und Android SDK
  2. `npm ci` und `npx cap sync android`
  3. `bundleRelease`, signiert mit dem Upload-Schlüssel
  4. Upload in den **internen Test** von Google Play mit dem Dienstkonto
- **iOS:**
  1. `macos-latest` mit aktuellem Xcode
  2. `npx cap sync ios`
  3. `xcodebuild archive` mit automatischer Signierung über den App-Store-Connect-Schlüssel (`-allowProvisioningUpdates -authenticationKey…`)
  4. Export und Upload zu TestFlight
- Versionsnummer = GitHub-Laufnummer. Freigabe für alle (Produktion) macht Claude per API nach Dominiks OK.
- **Geheimnisse in GitHub:** `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`, `PLAY_SERVICE_ACCOUNT_JSON`, `ANDROID_UPLOAD_P12` (base64) und `ANDROID_UPLOAD_PASSWORD`.
- **Upload-Schlüssel Android:** wird lokal mit openssl als PKCS12 erzeugt (Git Bash hat openssl). Er liegt in `~/.googleplay/` und im Key-Tresor. Die eigentliche App-Signatur verwaltet Google (Play App Signing). Ginge der Upload-Schlüssel verloren, kann man ihn bei Google zurücksetzen lassen.

### 5. Store-Einträge

- **Play:**
  - Texte DE/RU/UK, Symbol 512 px aus dem bestehenden `icon-512.png`, Feature-Grafik 1024 × 500, Handy-Screenshots
  - Datenschutz-Link
  - Datensicherheit: Standort, Name, E-Mail, nicht weitergegeben, Zweck Arbeitszeitnachweis
  - Altersfreigabe, Zielgruppe ab 18, keine Werbung
  - Prüfkonto: Testkonto „Test Mitarbeiter“, das Passwort trägt Dominik ein
  - Formular „Standort im Hintergrund“ mit YouTube-Video
- **Apple:**
  - App-Eintrag im Browser anlegen
  - Datenschutz-Angaben, Screenshots 6,7″ und 6,5″
  - Prüfhinweis mit Testkonto
  - Standort-Begründungen in `Info.plist` (`NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription`) auf Deutsch, mit Übersetzungen
- Texte für Store und Benachrichtigungen schreibt Claude, Dominik liest sie gegen.

### 6. Datenschutzerklärung

- Neue Seite `datenschutz.html` im Repo (DE, kurz RU/UK). Inhalt:
  - Verantwortliche: Heldenwerker GmbH bzw. GYMSTAR GmbH
  - Gespeicherte Daten: Konto, Stempel mit Zeit und Standort im Moment des Stempelns bzw. Nachtragens, Urlaub/Krank
  - Hallenwecker: Standort bleibt auf dem Handy und wird nicht übertragen
  - Speicherort: Google Firebase in Frankfurt
  - Wer die Daten sieht: Chefs der Firma
  - Rechte der Nutzer und Kontakt
- Inhalt zusätzlich: „Konto löschen“ entfernt Login und Profil, die Arbeitszeiten bewahrt die Firma nach den gesetzlichen Fristen auf.
- Verlinkt im Konto-Reiter und in beiden Stores. Den Inhalt sollten die Chefs bzw. ein Datenschutzberater freigeben, bevor die Apps live gehen.

### 7. Konto löschen (von Apple 5.1.1(v) und Google Play verlangt)

Entscheidung Dominik: **Login weg, Zeiten bleiben.**

- Ort: Konto → App → „Konto löschen“, mit Bestätigung. Das gilt in Browser und App, und der Browser-Weg dient zugleich als Web-Link für Google Play.
- Ablauf:
  1. Die eigenen `members`-Einträge in allen Firmen werden gelöscht. Das ist heute schon erlaubt (`uid() == m`).
  2. Das eigene `users`-Dokument wird gelöscht.
  3. Das Firebase-Login wird gelöscht (`user.delete()`, bei Bedarf vorher neu anmelden).
- Die **Stempel und Urlaubseinträge bleiben** bei der Firma, für Lohnabrechnung und Aufbewahrungspflicht (mindestens 2 Jahre). Im Team erscheinen sie unter dem gespeicherten Namen „ehemalig“. Die Datenschutzerklärung sagt das so.
- Firestore-Regeln: Voraussichtlich ist keine Änderung nötig. Falls doch, gilt: nur die eigenen Dokumente löschen.

### 8. Verteilung: nur eigene Leute

Entscheidung Dominik: **nicht öffentlich**, nur für Mitarbeiter von Heldenwerker und Gymstar.

- **Apple:** Antrag auf „Unlisted App Distribution“ (nicht gelistete App, nur über Link auffindbar). Bis der Antrag genehmigt ist, läuft alles über TestFlight.
- **Google:** normal im Play Store gelistet. Die App ist ohne Firmen-Code nutzlos.
- Store-Texte und Prüfhinweise richten sich an Mitarbeiter von Heldenwerker und Gymstar. GYMSTAR bzw. Heldenwerker sind Verantwortliche, keine Auftragsverarbeiter.

### 9. Entscheidungen von Claude (zum Gegenlesen)

- **Mehrere Firmen:** Der Hallenwecker überwacht die Stempelorte **aller** Firmen des Nutzers. Der Zustand „eingestempelt“ wird pro Firma gemeldet. Die Erinnerung nennt die Firma, und Antippen öffnet die App in genau dieser Firma.
- **Falls Apple die Live-Hülle ablehnt (4.2):** Als Rückfall baut die iOS-App die Web-Dateien ein, und GitHub lädt bei jeder Web-Änderung automatisch einen neuen iPhone-Build hoch. Auf dem iPhone kommen Änderungen dann erst nach der Apple-Prüfung an, etwa einen Tag später. Android bleibt live.
- **Play-Konto:** „GYMSTAR Clubs“ ist sehr wahrscheinlich ein Firmenkonto, da dort schon die mysports-App liegt. Damit entfällt der Pflichttest mit 12 Testern über 14 Tage. Das wird beim ersten Upload geprüft. Verlangt Google den Test doch, plane ich ihn ein.
- **Technisches Risiko:** Ob `@capacitor-firebase/authentication` die Apple-Anmeldung auf Android mit `skipNativeAuth` sauber kann, wird gleich am Anfang ausprobiert. Wenn nicht, gibt es auf Android für Apple einen Browser-Ablauf über ein Custom Tab.

### 10. Testen

- Web-Teil: `node test.js` und die Vorschau mit Firebase-Attrappe wie bisher. Native Erkennung und Erklärseite werden per vorgetäuschtem `window.Capacitor` geprüft.
- Native Teile: Dominik installiert die interne Testversion (Android) bzw. TestFlight (iPhone). Prüfliste:
  - Anmelden mit Google, Apple und E-Mail
  - Erinnerung beim Ankommen und Wegfahren an einem Test-Stempelort
  - Benachrichtigung in der richtigen Sprache
  - Antippen öffnet „Stempeln“
  - nach Handy-Neustart weiter aktiv
- Erst nach bestandener Prüfliste geht es an die Store-Prüfung.

## Was Dominik oder die Chefs beisteuern

- Testen auf dem eigenen iPhone und einem Android-Handy (Testkonto vorhanden)
- Kurzes Bildschirmvideo der Hallen-Erinnerung für Google (Claude sagt genau, was zu zeigen ist) und Hochladen als „nicht gelistet“ auf YouTube
- Passwort des Prüfkontos in die Store-Formulare eintragen
- Freigabe der Datenschutzerklärung durch die Chefs
- Klicks, die die Sicherheitsprüfung blockiert (z. B. Rechtevergabe), macht Dominik selbst

## Dem Bauenden überlassen

- Genaue Plugin- und Bibliotheksversionen, Gradle-/Xcode-Einstellungen
- Wahl der GitHub-Actions-Bausteine (z. B. eigenes Node-Upload-Skript oder fertige Action)
- Aussehen der Erklärseite und des Schalters, im Stil der bestehenden App
- Formulierung der Store-Texte (Dominik liest gegen)
