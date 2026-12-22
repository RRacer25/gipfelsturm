# Gipfelsturm – 3D Ski Downhill im Browser

Ein 3D-Ski-Downhill-Spiel für PC und iPad, gebaut mit Three.js. Kein Build-Schritt. Das Spiel läuft auch ohne Server (als Gast). Für Online-Konten gibt es einen kleinen Server, der kostenlos bei Cloudflare läuft (wie bei Apfeljagd).

## Starten

Mit Konto-Server (Node.js 22.13 oder neuer):

```bash
npm start
```

Ohne Server, nur als Gast:

```bash
python3 -m http.server 8080
```

Dann `http://localhost:8080` öffnen. (Wegen der ES-Module muss die Seite über einen Webserver laufen, nicht per Doppelklick.)

## Konten

Wie bei Apfeljagd: Anmelden und Registrieren mit Name und Passwort, Konto wechseln, Abmelden, auf allen Geräten abmelden, Passwort ändern, Konto löschen.

- Jedes Konto hat einen eigenen Spielstand (Münzen, Sterne, Medaillen, Ausrüstung, Bestzeiten). Er wird automatisch auf dem Server gespeichert. Auf PC und iPad ist er damit gleich.
- Jeder Name kann nur einmal vergeben werden. Gesperrt ist nur der genau gleiche Name: „Max 1“ und „max 1“ sind zwei verschiedene Namen. Beim Registrieren zeigt das Spiel sofort an, ob der Name frei ist. Beim Anmelden ist die Groß-/Kleinschreibung egal, solange es nur ein passendes Konto gibt.
- Mehrere Konten bleiben auf dem Gerät gespeichert, damit man schnell wechseln kann (Menü oben rechts).
- Online-Bestenliste pro Strecke und Modus: die beste Fahrt jedes Kontos.
- Wer ohne Konto spielt, ist Gast. Der Gast-Fortschritt kann beim Registrieren mitgenommen werden.
- Wird auf zwei Geräten gleichzeitig gespielt, werden die Spielstände zusammengeführt, ohne dass etwas verloren geht.
- Passwörter werden mit scrypt gespeichert, Sitzungen nur als Hash. Falsche Anmeldungen sind begrenzt (8 pro Name, 30 pro IP in 15 Minuten).
- Geisterfahrer bleiben auf dem jeweiligen Gerät (zu groß für die Cloud).

### Owner-Panel

Nur das Konto **RRacer25** sieht im Menü den Knopf „Owner-Panel“. Der Server prüft bei jeder Owner-Aktion, ob wirklich dieses Konto angemeldet ist; für alle anderen gibt es die Owner-Adressen gar nicht. Der Name ist reserviert (in jeder Schreibweise) und das Owner-Konto kann weder gelöscht noch gesperrt werden. Ein anderer Owner-Name lässt sich über die Variable `OWNER_NICK` einstellen.

- Übersicht: Anzahl Konten, neue und aktive Spieler, Sperren, Bestenlisten-Einträge
- Spielerliste mit Suche, pro Spieler: Münzen geben/abziehen/setzen, Bestenlisten-Einträge löschen, Passwort zurücksetzen (es gibt keine E-Mail), sperren/entsperren mit Grund, Konto löschen (mit Namensbestätigung)
- Ränge: Moderator vergeben und entfernen (hat vorerst noch keine besonderen Rechte)
- Blauer Haken (verifiziert): wird hinter dem Namen angezeigt, z. B. in der Online-Bestenliste und beim Konto
- Protokoll aller Owner-Aktionen

### Admin-Panel im Spiel (Taste Y)

Für den Owner öffnet **Y** (oder die Krone oben rechts im Spiel) das Admin-Panel. Die Fahrt hält an, solange es offen ist. Alles wirkt nur im eigenen Spiel; eine Fahrt, in der ein Werkzeug an war, wird **nicht gewertet** und kommt in keine Bestenliste.

- Fliegen (W/S Tempo, A/D drehen, Leertaste hoch, Shift runter, Pfeile für Flips), Unverwundbar, Zeitlupe, Endlos-Boost, Lawine stoppen
- Tempo ×1,5 bis ×3, Schwerkraft (Mond, Schwebe, Schwer), Sprungkraft bis „Rakete“, Größe von Mini bis Titan
- Teleport zum Start, zum nächsten Checkpoint, zur nächsten Schanze oder vors Ziel
- +1.000 Münzen, alles freischalten, alles aus; „Spieler verwalten“ öffnet das Owner-Panel

Später soll das Panel auch für Moderatoren gehen (Stelle: `canAdmin()` in `js/main.js`).

### Kostenlos bei Cloudflare betreiben

1. Bei https://dash.cloudflare.com anmelden (dasselbe Konto wie für Apfeljagd geht).
2. „Workers & Pages“ → „Create“ → „Import a repository“ → dieses Repository (`gipfelsturm`), Branch `main`. Build-Befehl leer lassen, Deploy-Befehl `npx wrangler deploy`.
3. Die Adresse lautet `https://gipfelsturm.<dein-name>.workers.dev`. Dort läuft das Spiel mit Konten.
4. Damit auch die GitHub-Pages-Version Konten hat, die Worker-Adresse in `js/core/config.js` bei `API_URL` eintragen.

Lokal testen: `npm run cf:dev`. Weitere Seiten, die die API nutzen dürfen, stehen in der Variablen `ALLOWED_ORIGINS` (kommagetrennt).

## Steuerung

| PC | iPad | Aktion |
|---|---|---|
| W | Joystick nach oben / „Hocke“ | Beschleunigen, Abfahrtshocke |
| S | Joystick nach unten / „Bremse“ | Bremsen |
| A / D | Joystick links/rechts | Lenken |
| Leertaste (halten, loslassen) | „Sprung“ (halten, loslassen) | Absprung, länger halten = höher |
| ↑ / ↓ | Front / Back | Frontflip / Backflip |
| ← / → | Links / Rechts | Drehung (in der Luft), am Boden: Ski quer stellen / rückwärts fahren |
| E (halten) | „Grab“ | Grab in der Luft (vor der Landung loslassen) |
| Shift (halten) | „Boost“ | Boost (füllt sich durch Tricks, knappe Ausweicher, Münzen) |
| R | ↶ | Zum letzten Checkpoint |
| Esc / P | ❚❚ | Pause |
| C | Kamera-Knopf | Kamera: hinter dem Fahrer, Ego-Sicht, schräg von oben |
| Y | Krone | Admin-Panel (nur Owner) |

Punkte gibt es nur für gelandete Sprünge (Bewertung Perfect / Good / Bad / Crash). Ohne Taste dreht man langsam aus; nur kurz vor einer sauberen Lage hilft der Körper nach. Wer zu weit dreht oder quer aufkommt, stürzt.

**Kombo**: Tricks innerhalb von 6 s steigern den Multiplikator. Die Punkte der laufenden Kombo sind erst gesichert, wenn sie ohne Sturz ausläuft – ein Sturz kostet sie. Derselbe Trick kurz hintereinander bringt immer weniger, Mini-Hüpfer bringen nichts.

**Fahrgefühl**: Carving über die Kante (je schneller, desto weiter der Radius), zu enge Kurven rutschen. Untergründe: präparierte Piste, Eis (rutschig, schlecht zu bremsen), unebener Schnee und Tiefschnee (langsamer). Auf Rails hält man mit A/D die Balance.

## Spielmodi und Fortschritt

- **Zeitrennen**: gegen die Uhr und den Geist deiner Bestzeit, mit Gold-, Silber- und Bronzemedaillen. Goldene Tore ziehen 2 s ab.
- **Trick-Attacke**: 90 Sekunden lang so viele Punkte wie möglich. Goldene Tore geben 5 s extra.
- **Lawinen-Flucht**: Eine Lawine rollt hinter dir her. Goldene Tore werfen sie zurück.
- Pro Strecke gibt es 3 Herausforderungen (Sterne). Münzen und Sterne schalten Farben und Spezial-Ausrüstung frei (Menü „Charakter“).
- **Inventar**: Ski oder Snowboard wählen. Das Snowboard springt höher, dreht schneller und lenkt weicher. Dazu 16 Skins mit Mustern, Leuchten (Neon, Lava, Polarlicht), Hologramm-Schimmer und Gold-Chrom; einmal gekauft, gelten sie für Ski und Board. Dazu Twin-Tip-Ski und Designs mit großem Schriftzug (Logo-Druck, Graffiti, Sonnengipfel).
- **Charakter-Stil**: Schnitt Freeride (weite Kapuzenjacke, Baggy-Hose mit Aufnäher) oder Rennanzug (eng, gesteppt), Mütze mit Bommel oder Helm, Jacken-Muster (Diagonal, Brustband, Seitenstreifen, Einfarbig) mit frei wählbarer Zweitfarbe. Stoff, Kordeln, Bommel und Saum bewegen sich im Fahrtwind.
- **Freie Fahrt (Endless Freeride)**: unendlicher, zufällig erzeugter Berg ohne Grenzen – Pisten mit Abzweigungen, Tiefschnee, kleine Wälder mit versteckten Schneisen, Felsen, natürliche Kicker, Schluchten und Park-Abschnitte. Esc beendet die Fahrt mit Statistik (Strecke, Höhenmeter, Höchsttempo, Trickpunkte, gelungene Sprünge).
- Strecken: **Adlerkamm** (schwer, mit Tiefschnee-Hang und versteckter Rinne), **Snowpark Sonnhang** (Kicker, Rails, Abendlicht), **Freestyle-Park Kristallhang** (langsam, Halfpipe, Steilkurve mit Wallride, Quarterpipe, Holz-Tisch, Schneetunnel, gerade/gebogene/abfallende/Regenbogen-Rails, Jib-Linie) und **Endless Freeride**.

### Stand „Realism & Endless Freeride Update“

Fertig: Fahrphysik (Carving, Untergründe, Switch), Körperanimation, Sprung/Landung/Rails, Lawinen-Fix, Freestyle-Park, Strecken-Verbesserungen (Pistenausstattung am Rand, keine Bäume auf Pisten), Endless Freeride, Kombo-System mit Verlust bei Sturz, Anti-Farming, Grabs, sichtbare Ski-Spuren.

Offen: Geister von Freunden, eigene Herausforderungen für Endless-Streckenabschnitte, Feinschliff der Geräusche, Leistungsmessung auf echtem iPad.

## Projektaufbau

```
index.html            Oberfläche (Menüs, HUD, Touch-Steuerung)
css/style.css         Design
vendor/               Three.js r170 (lokal, keine CDN-Abhängigkeit)
js/main.js            Spielablauf: Laden, Menü, Countdown, Fahrt, Checkpoints, Ziel
js/tracks/            Streckendaten (eine Datei pro Strecke) + Verzeichnis
js/world/world.js     Höhenraster, Pisten ins Gelände schneiden, Rampen, Kollisionen
js/world/path.js      Spline-Pisten mit schneller Nächster-Punkt-Suche
js/world/terrain.js   Gelände-Kacheln mit Detailstufen, Schnee-Shader
js/world/scenery.js   Himmel, Licht, Wald, Felsen, Schanzen, Tore, Lift, Panorama
js/player/skier.js    Fahrphysik, Sprünge, Landungen, Stürze
js/player/tricks.js   Trick-Erkennung und Punkte
js/player/skier-model.js  Fahrer-Modell mit prozeduralen Animationen
js/game/camera.js     Verfolger-, Menü- und Showroom-Kamera
js/game/particles.js  Schneespray und Schneefall
js/core/              Eingabe, Sound (Web Audio, prozedural), Einstellungen, Speicher
js/core/account.js    Konten im Spiel: Anmelden, Wechseln, Spielstand synchronisieren
js/core/config.js     Adresse des Konto-Servers für die GitHub-Pages-Version
server/               Konto-API (Konten, Sitzungen, Spielstand, Online-Bestenliste), SQLite
worker/               Cloudflare-Anbindung (Worker + Durable Object mit Datenbank)
tests/run-tests.mjs   Automatische Tests für Welt, Physik und Tricks
tests/server.test.mjs Tests für Konten, Spielstand und Online-Bestenliste
```

## Erweitern

- **Neue Strecke:** `js/tracks/adlerkamm.js` kopieren, Punkte, Rampen und Checkpoints anpassen, in `js/tracks/index.js` eintragen.
- **Skins:** Farben und Vorlagen in `js/ui/ui.js` (`LOOK_OPTIONS`, `LOOK_PRESETS`); das Modell liest sie über `SkierModel.setLook()`.
- **Multiplayer:** `Skier` bekommt nur ein neutrales Steuer-Objekt (`steer`, `throttle`, `brake`, `flip`, `spin`, Sprung). Ein Netzwerk-Spieler kann dieselbe Klasse mit empfangenen Eingaben oder Zuständen nutzen.
- **Online-Bestenliste:** `LocalLeaderboard` in `js/core/storage.js` hat eine kleine Schnittstelle (`list`, `best`, `add`), die sich durch eine Server-Variante ersetzen lässt.
- **Spielmodi:** Die Rennlogik steckt in `Game.updateRace()` in `js/main.js`.

## Tests

```bash
npm install
npm test
```

Die Tests bauen die Welt ohne Browser und prüfen unter anderem: alle Pisten führen bergab, komplette Abfahrten über alle drei Routen ohne Sturz (Autopilot), Backflip/360/Kombination werden gelandet und gewertet, Überdrehen, Baum und Abgrund führen zum Sturz, Bremsweg, kein Tempogewinn durch Kurven.

## Grafikstufen

Niedrig, Mittel, Hoch, Ultra steuern Pixeldichte, Schatten, Sichtweite, Detailstufen des Geländes, Baumdichte und Schneefall. Touch-Geräte starten auf „Mittel“. Während der Fahrt senkt das Spiel bei zu niedriger Bildrate die Auflösung automatisch.

## Test-Update „World, Speed & Gameplay Overhaul“ (in Arbeit, Testseite /test/)
Erledigt: Tempo +20–25 % (kein künstlicher Boost, Shift-Boost nur noch per Einstellung), Lenkhilfe 0–100 % (Standard 35 %), tolerantere Landungen, glattere Pistenoberfläche (keine Treppen), Rails als Stange (seitlich abgelenkt statt Sturz), Bodenhaftung (Ski/Brett folgen dem Gelände, Körper legt sich über die Füße in die Kurve).
Offen: Strecken-/Landschafts-Umbau, Kamera (dynamischer Abstand, Tempo-FOV), neue Figuren/Ausrüstung/Skins mit 3D-Vorschau, Grab-/Sturz-Animationen, seitliches Aufspringen auf Rails, Lawinentempo, Wind-/Rutsch-Sounds, Touch-Anpassung, iPad-Leistung.

## Sponsoren

Im Hauptmenü unter **Sponsoren** unterschreibst du einen Vertrag bei einer von sieben erfundenen Firmen (Snacks, Skigebiet, Energy-Drink, Snowboards, Outdoor-Bekleidung, Brillen, Ski-Schmiede). Bessere Sponsoren (Stufe 2 und 3) schalten sich mit Sternen und Medaillen frei.

- Immer nur **ein Vertrag** gleichzeitig. Wechselst du, verfällt der offene Fortschritt beim alten Sponsor.
- Beim Unterschreiben bekommst du das **Sponsor-Modell** (Ski und Snowboard mit Name und Logo auf Oberseite und Belag), im Inventar mit „Sponsor“ markiert.
- Jeder Vertrag hat 2–3 Ziele (z. B. Medaillen, sturzfreie Fahrten, Höchsttempo, Trickpunkte, Strecke in der Freien Fahrt). Pro beendeter Fahrt (ab 15 s, in der Freien Fahrt zusätzlich ab 150 m) gibt es Handgeld, für alle Ziele eine Prämie und das exklusive **Pro-Modell**.
- Du fährst „für die Firma“: Logo oben links im HUD, Werbebanner am Start, Sponsor-Block in der Zielanzeige.
- Fahrten mit Admin-Werkzeugen zählen nicht. Der Sponsor-Stand (`sponsor`) gehört zum Spielstand und wird mit dem Konto synchronisiert.
- Daten und Logos: `js/game/sponsors.js`, Bildschirm: `js/ui/sponsors-ui.js`, Banner: `js/game/sponsor-banner.js`.
