# Zeiterfassung einrichten

Live-Adresse: https://heldenwerk.github.io/zeiterfassung/

Die Seite liegt auf GitHub Pages (Repo `Heldenwerk/zeiterfassung`). Logins und Zeiten liegen in einem eigenen Firebase-Projekt.

## 1. Firebase-Projekt anlegen (einmalig, ca. 10 Minuten)

1. https://console.firebase.google.com öffnen, mit dem Firmen-Google-Konto anmelden.
2. **Projekt hinzufügen**, Name `heldenwerker-zeiterfassung`. Google Analytics ausschalten.
3. **Authentication** → Jetzt starten → Anmeldemethode:
   * **Google** aktivieren (Support-E-Mail auswählen), speichern.
   * **E-Mail-Adresse/Passwort** aktivieren, speichern.
   * Reiter **Einstellungen** → Autorisierte Domains → `heldenwerk.github.io` hinzufügen.
4. **Firestore Database** → Datenbank erstellen → Standort **europe-west3 (Frankfurt)** → Produktionsmodus.
5. Firestore → Reiter **Regeln** → kompletten Inhalt von `firestore.rules` einfügen → Veröffentlichen.
6. Zahnrad → **Projekteinstellungen** → Allgemein → unten „Meine Apps“ → Web-Symbol `</>` → Name `Zeiterfassung`, Hosting nicht ankreuzen → registrieren.
   Den angezeigten `firebaseConfig`-Block in `firebase-config.js` eintragen (die Werte sind nicht geheim).

Der kostenlose Spark-Tarif reicht für beide Firmen locker.

## 2. Firmen anlegen

1. App öffnen, mit Google anmelden.
2. „Ich bin Chef und lege eine Firma an“ → `Heldenwerker GmbH`. Danach unter Konto → „Weitere Firma beitreten oder anlegen“ → `Gymstar`.
3. Im Reiter **Team**:
   * **Stempelort hinzufügen**: in der Halle stehen, „Meinen Standort übernehmen“, Radius z. B. 150 m.
   * **Link teilen**: per WhatsApp an die Mitarbeiter schicken. Im Link steckt der Code schon drin.
   * Weitere Chefs: Mitarbeiter antippen → „Zum Chef machen“.

## 3. Mitarbeiter

Einladungslink öffnen (Code ist dann schon eingetragen) → am iPhone in Safari „Teilen → Zum Home-Bildschirm“, am Android „App installieren“ → anmelden (Google oder E-Mail) → Code eingeben → beim ersten Stempeln Standort erlauben.

## Wie es funktioniert

* **Stempeln**: Start, Pause, Weiter, Feierabend. Die Uhrzeit kommt immer vom Server, nicht vom Handy.
* **Stempelorte**: Sind Orte eingetragen, gehen Start und Feierabend nur im Radius. Pause geht überall. Ohne Ort kann überall gestempelt werden. Für Start und Feierabend braucht die App immer den Standort, Pause und Weiter gehen auch ohne.
* **Standort** wird nur im Moment des Stempelns abgefragt und gespeichert. Keine Ortung im Hintergrund (geht mit einer Web-App auch gar nicht).
* **Ändern / Nachtragen**: Jeder kann seine Zeiten selbst ändern und nachtragen. Mitarbeiter müssen dabei einen Grund angeben, und die App speichert den Standort, an dem nachgetragen oder geändert wurde (der Chef sieht „📱 in Halle“ bzw. „📱 6,1 km von Halle“ plus Karte). Beides erzwingen auch die Firestore-Regeln. Jede Änderung wird markiert („geändert, vorher 06:03“ bzw. „nachgetragen“), die Originalzeit bleibt gespeichert. Löschen ist nur ein Markieren. Das erzwingen die Firestore-Regeln, nicht nur die App.
* **Tageskarte**: Zeiten → Tag zeigt alle Stempel des Tages mit Uhrzeit auf einer Karte (OpenStreetMap). Nur die Stempelpunkte, keine Strecke dazwischen. Der Chef sieht sie bei jedem Mitarbeiter unter Team.
* **Rückgängig**: Nach jedem Stempel 10 Sekunden lang „Rückgängig“ im Hinweis oben. Danach nur noch über Ändern (markiert).
* **Urlaub / Krank**: Zeiten → „Urlaub oder krank eintragen“. Jeder trägt selbst ein, der Chef sieht es. Gezählt werden Mo bis Fr. Entfernen ist nur ein Markieren.
* **Datenschutz-Hinweis**: Beim ersten Öffnen einer Firma bestätigt jeder kurz, dass beim Stempeln Zeit und Standort gespeichert werden. Der Chef sieht beim Mitarbeiter, wann bestätigt wurde.
* **Team (Chef)**: Jeder Mitarbeiter hat einen Punkt für die letzten 7 Tage: grün alles normal, orange nachgetragen, geändert, Feierabend fehlt, ohne Standort oder außerhalb des Stempelorts, rot gelöscht oder ein Arbeitstag (Mo bis Fr) ohne Stempel. Urlaub/Krank und Tage vor dem Beitritt zählen nicht als fehlend, Feiertage kennt die App noch nicht. Beim Mitarbeiter: Tag/Woche/Monat mit „Auffälligkeiten“ und Punkt an jedem Tag. Dazu die Teamkarte mit allen Stempeln von heute.
* **Monatsabschluss (Chef)**: Team → Abrechnung → „November abschließen“. Danach kann niemand mehr in dem Monat ändern, nachtragen oder Urlaub eintragen (erzwingen die Regeln). „Wieder öffnen“ hebt den letzten Abschluss auf.
* **Lexware-Export (Chef)**: Team → „Lexware (CSV)“. Eine Zeile pro Schicht und pro Abwesenheitstag, Stunden als Dezimalzahl. In Lexware lohn+gehalt die Spalten im Import-Assistenten einmal zuordnen.
* **GPS**: Ist das Signal ungenau, wartet die App bis zu 8 Sekunden auf einen besseren Wert.
* **Hell/Dunkel**: Die App folgt der Einstellung des Handys.
* **Sprachen**: Deutsch, Russisch, Ukrainisch. Anfangs wie das Handy eingestellt, umstellbar auf der Anmeldeseite und unter Konto → Sprache. PDF und CSV bleiben immer deutsch (Lohnbüro, Lexware). Neue Texte in `app.js` immer mit `t('…')` schreiben und in `i18n.js` übersetzen.
* **PDF**: Zeiten → Tag/Woche/Monat → „PDF teilen“ öffnet das Teilen-Menü des Handys (WhatsApp, Telegram, Mail). Chef: Team → „Monat als PDF (alle)“.

## Grenzen

* GPS kann von technisch versierten Leuten gefälscht werden. Der Chef sieht zu jedem Stempel Ort und Genauigkeit.
* **Lexware**: Lexware Office und Lexware lohn+gehalt haben keine Online-Schnittstelle für Arbeitszeiten. Ein Import als Datei (CSV für „Lohndaten importieren“) wäre der nächste Schritt.
* **Apple-Login** braucht den Apple-Entwickler-Account: Apple Developer → Identifiers → Services ID + Key mit „Sign in with Apple“ → in Firebase Authentication den Anbieter Apple aktivieren → in `firebase-config.js` `APPLE_LOGIN = true`.
* **Datenschutz**: Mitarbeiter schriftlich informieren, dass beim Stempeln der Standort gespeichert wird (Zweck: Nachweis Arbeitsort). Gibt es einen Betriebsrat, muss er zustimmen.

## Entwicklung

* `node test.js` prüft die Rechenlogik.
* Nach Änderungen die `?v=` Nummern in `index.html` und `CACHE` in `sw.js` hochzählen, damit Handys die neue Version laden.

## Apps (App Store und Google Play)

Die Apps sind nur eine Hülle (Ordner `app/`, Capacitor). Sie laden die Live-Seite, darum gilt:

* **Änderungen an der Web-App** (alles außerhalb von `app/`) kommen wie bisher über GitHub Pages sofort auf alle Handys, auch in die Apps. Kein Store-Update nötig.
* **Neuer Store-Build** nur bei Änderungen in `app/` (Hallenwecker, Anmeldung, Symbole, Berechtigungen): Tag setzen und hochladen, zum Beispiel `git tag -a app-v1.0.5 -m "…"` und `git push origin app-v1.0.5`. GitHub Actions (`.github/workflows/apps.yml`) baut dann Android und iPhone, lädt Android in den **internen Test** der Play Console und das iPhone nach **TestFlight**. Ohne Tag prüft jeder Push nur Tests und Build.
* Gerätetest: Android über den internen Test (Link in der Play Console), iPhone über die TestFlight-App.
* Freigabe für alle: in der Play Console die Version von „Interner Test“ in „Produktion“ übernehmen, in App Store Connect den Build zur Prüfung einreichen. Verteilt wird nur an die eigenen Leute (Apple: nicht gelistete App, Google: Link).

**Schlüssel** (nie im Repo, alle auch im Key-Tresor):

* GitHub-Secrets: `ANDROID_UPLOAD_P12`, `ANDROID_UPLOAD_PASSWORD`, `PLAY_SERVICE_ACCOUNT_JSON`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`.
* Android-Upload-Schlüssel `~/.googleplay/upload.p12` (Passwort in `upload.env`). Geht er verloren, kann nur der Google-Support ihn zurücksetzen.
* Apple: Team GYMSTAR GmbH (4H4GK7R6KQ), App-ID `de.gymstar.zeiterfassung`, Services-ID `de.gymstar.zeiterfassung.web`, Sign-in-with-Apple-Schlüssel `DAK62782F6`.

**Hallenwecker:** Die Stempelorte werden als Geofences aufs Handy gegeben (`native.js` → Plugin `app/plugins/hallenwecker`). Das Handy erinnert beim Ankommen ohne Einstempeln und beim Wegfahren mit Einstempeln, höchstens einmal pro Ort und Art in 30 Minuten. Der Standort geht dabei nirgendwohin.
