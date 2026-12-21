# Gipfelsturm – 3D Ski Downhill im Browser

Ein 3D-Ski-Downhill-Spiel für PC und iPad, gebaut mit Three.js. Kein Build-Schritt, keine Server-Logik: einfach die Seite ausliefern und spielen.

## Starten

```bash
python3 -m http.server 8080
```

Dann `http://localhost:8080` öffnen. (Wegen der ES-Module muss die Seite über einen Webserver laufen, nicht per Doppelklick.)

## Steuerung

| PC | iPad | Aktion |
|---|---|---|
| W | Joystick nach oben / „Hocke“ | Beschleunigen, Abfahrtshocke |
| S | Joystick nach unten / „Bremse“ | Bremsen |
| A / D | Joystick links/rechts | Lenken |
| Leertaste (halten, loslassen) | „Sprung“ (halten, loslassen) | Absprung, länger halten = höher |
| ↑ / ↓ | Front / Back | Frontflip / Backflip |
| ← / → | Links / Rechts | Drehung |
| Shift (halten) | „Boost“ | Boost (füllt sich durch Tricks, knappe Ausweicher, Münzen) |
| R | ↶ | Zum letzten Checkpoint |
| Esc / P | ❚❚ | Pause |

Punkte gibt es nur für gelandete Sprünge. Lässt du die Dreh-Taste los, rastet der Fahrer in die nächste saubere Lage ein. Wer zu weit dreht oder quer aufkommt, stürzt.

## Spielmodi und Fortschritt

- **Zeitrennen**: gegen die Uhr und den Geist deiner Bestzeit, mit Gold-, Silber- und Bronzemedaillen. Goldene Tore ziehen 2 s ab.
- **Trick-Attacke**: 90 Sekunden lang so viele Punkte wie möglich. Goldene Tore geben 5 s extra.
- **Lawinen-Flucht**: Eine Lawine rollt hinter dir her. Goldene Tore werfen sie zurück.
- Pro Strecke gibt es 3 Herausforderungen (Sterne). Münzen und Sterne schalten Farben und Spezial-Ausrüstung frei (Menü „Charakter“).
- Strecken: **Adlerkamm** (schwer) und **Snowpark Sonnhang** (Kicker, Rails zum Grinden, Abendlicht).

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
tests/run-tests.mjs   Automatische Tests für Welt, Physik und Tricks
```

## Erweitern

- **Neue Strecke:** `js/tracks/adlerkamm.js` kopieren, Punkte, Rampen und Checkpoints anpassen, in `js/tracks/index.js` eintragen.
- **Skins:** Farben und Vorlagen in `js/ui/ui.js` (`LOOK_OPTIONS`, `LOOK_PRESETS`); das Modell liest sie über `SkierModel.setLook()`.
- **Multiplayer:** `Skier` bekommt nur ein neutrales Steuer-Objekt (`steer`, `throttle`, `brake`, `flip`, `spin`, Sprung). Ein Netzwerk-Spieler kann dieselbe Klasse mit empfangenen Eingaben oder Zuständen nutzen.
- **Online-Bestenliste:** `LocalLeaderboard` in `js/core/storage.js` hat eine kleine Schnittstelle (`list`, `best`, `add`), die sich durch eine Server-Variante ersetzen lässt.
- **Spielmodi:** Die Rennlogik steckt in `Game.updateRace()` in `js/main.js`.

## Tests

```bash
npm install   # nur für die Tests (three als devDependency)
npm test
```

Die Tests bauen die Welt ohne Browser und prüfen unter anderem: alle Pisten führen bergab, komplette Abfahrten über alle drei Routen ohne Sturz (Autopilot), Backflip/360/Kombination werden gelandet und gewertet, Überdrehen, Baum und Abgrund führen zum Sturz, Bremsweg, kein Tempogewinn durch Kurven.

## Grafikstufen

Niedrig, Mittel, Hoch, Ultra steuern Pixeldichte, Schatten, Sichtweite, Detailstufen des Geländes, Baumdichte und Schneefall. Touch-Geräte starten auf „Mittel“. Während der Fahrt senkt das Spiel bei zu niedriger Bildrate die Auflösung automatisch.
