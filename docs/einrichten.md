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
   * **Code teilen**: per WhatsApp an die Mitarbeiter schicken.
   * Weitere Chefs: Mitarbeiter antippen → „Zum Chef machen“.

## 3. Mitarbeiter

App-Link öffnen → am iPhone in Safari „Teilen → Zum Home-Bildschirm“, am Android „App installieren“ → anmelden (Google oder E-Mail) → Code eingeben → beim ersten Stempeln Standort erlauben.

## Wie es funktioniert

* **Stempeln**: Start, Pause, Weiter, Feierabend. Die Uhrzeit kommt immer vom Server, nicht vom Handy.
* **Stempelorte**: Sind Orte eingetragen, gehen Start und Feierabend nur im Radius. Pause geht überall. Ohne Ort kann überall gestempelt werden. Für Start und Feierabend braucht die App immer den Standort, Pause und Weiter gehen auch ohne.
* **Standort** wird nur im Moment des Stempelns abgefragt und gespeichert. Keine Ortung im Hintergrund (geht mit einer Web-App auch gar nicht).
* **Ändern / Nachtragen**: Jeder kann seine Zeiten ändern. Jede Änderung wird markiert („geändert, vorher 06:03“ bzw. „nachgetragen“), die Originalzeit bleibt gespeichert. Löschen ist nur ein Markieren. Das erzwingen die Firestore-Regeln, nicht nur die App.
* **Tageskarte**: Zeiten → Tag zeigt alle Stempel des Tages mit Uhrzeit auf einer Karte (OpenStreetMap). Nur die Stempelpunkte, keine Strecke dazwischen. Der Chef sieht sie bei jedem Mitarbeiter unter Team.
* **PDF**: Zeiten → Tag/Woche/Monat → „PDF teilen“ öffnet das Teilen-Menü des Handys (WhatsApp, Telegram, Mail). Chef: Team → „Monat als PDF (alle)“.

## Grenzen

* GPS kann von technisch versierten Leuten gefälscht werden. Der Chef sieht zu jedem Stempel Ort und Genauigkeit.
* **Lexware**: Lexware Office und Lexware lohn+gehalt haben keine Online-Schnittstelle für Arbeitszeiten. Ein Import als Datei (CSV für „Lohndaten importieren“) wäre der nächste Schritt.
* **Apple-Login** braucht den Apple-Entwickler-Account: Apple Developer → Identifiers → Services ID + Key mit „Sign in with Apple“ → in Firebase Authentication den Anbieter Apple aktivieren → in `firebase-config.js` `APPLE_LOGIN = true`.
* **Datenschutz**: Mitarbeiter schriftlich informieren, dass beim Stempeln der Standort gespeichert wird (Zweck: Nachweis Arbeitsort). Gibt es einen Betriebsrat, muss er zustimmen.

## Entwicklung

* `node test.js` prüft die Rechenlogik.
* Nach Änderungen die `?v=` Nummern in `index.html` und `CACHE` in `sw.js` hochzählen, damit Handys die neue Version laden.
