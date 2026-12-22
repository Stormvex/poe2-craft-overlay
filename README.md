# PoE2 Craft Overlay

Overlay für **Path of Exile 2**: Maus im Spiel über ein Item halten, **Ctrl+E** drücken – das Tool liest das Item aus, bewertet es und zeigt eine **Schritt-für-Schritt-Crafting-Anleitung** mit erwarteten Kosten, geschätztem Verkaufswert und Profit (in Exalted/Divine).

Funktioniert wie PoE Overlay / Awakened PoE Trade: der Hotkey sendet `Ctrl+Alt+C` (Advanced-Beschreibung, Fallback `Ctrl+C`) ans Spiel, liest die Zwischenablage und parst den Item-Text.

## Features

- Hotkey-Overlay (transparent, always-on-top, Tray-Icon), Esc / erneuter Hotkey schließt
- Item-Parser für normale und Advanced-Beschreibungen (Prefix/Suffix, Tier, Tags, Fractured, Implicits, Runen)
- **Divine-fokussierter Crafting-Planer**: zeigt nur Routen, die bei Erfolg mindestens den eingestellten **Zielprofit in Divine** (Standard 1 div) bringen – alles andere wird als „nicht craften“ mit Begründung ausgewiesen
  - Jede Route ist ein Gamble-Modell: **Wert bei Erfolg**, **Trefferchance**, erwartete Kosten (inkl. Wiederholungen) und **Erwartungswert (EV)**
  - Normal/Magic (nur ilvl 79+ Endgame-Bases bzw. Schmuck): Base-Roll (Transmute/Aug bis beide Mods passen) → Greater/Perfect Essence → Exalt-Slams mit Stopp-Regel, optional Whittling-Loop für schlechte Slams
  - Rare: offene Affixe slammen (Sinistral/Dextral-Omen für die bessere Seite, Variante mit Perfect Exalted), **Whittling-Loop** (Omen of Whittling + Annul + Exalt, bis der Slot einen T1–T3-Mod hat), Erasure-Chaos, Fracturing + Chaos-Loop, Divine für Max-Rolls, **Rekombinator** (starke Prefixe/Suffixe + Partner-Item)
  - Unique / Corrupted / Mirrored: Verkaufen bzw. geschützt korrumpieren (Omen of Corruption)
- **Echte Mod-Datenbank aus den Spieldaten** (RePoE-Export für PoE2): pro Base/ilvl der exakte Prefix-/Suffix-Pool, Tiers und Mod-Gruppen – Trefferchancen sind damit exakt, und Tiers werden auch aus einem einfachen Ctrl+C-Kopiertext erkannt. Ein aufklappbares „Mod-Pool“-Panel zeigt, was pro Seite noch rollen kann und mit welcher Chance
- Live-Preise von [poe2scout.com](https://poe2scout.com) über `api.poe2scout.com/poe2` (Legacy-Proxy `poe2scout.com/api` als Fallback) – Liga wird automatisch auf die **aktuelle Season** gesetzt (`isCurrent`, umschaltbar), 15-min-Cache, Offline-Fallback-Tabelle. Schlägt der Abruf fehl, zeigt der Footer die Ursache und bietet „neu laden“ an; ein Login ist nicht nötig
- **Echte Item-Preise von pathofexile.com/trade2**: pro Item werden zwei Suchen gestellt – „vergleichbar jetzt“ (gleiche Base, die eigenen Keeper-Mods) und „fertig gecraftet“ (Ziel-Archetyp des Slots, z. B. Leben + Ele-Res gesamt + Movement Speed, bei Waffen pDPS). Darauf werden Wert jetzt, Wert bei Erfolg und Profit kalibriert; Links öffnen die Suche im Browser
- Einstellungen: Hotkey, Liga, **Zielprofit (Divine)**, Trade-Preise an/aus, optional POESESSID, Deckkraft
- Item-Text kann auch manuell ins Overlay eingefügt werden
- **Startseite** mit Tab-Navigation (Start · Bases · Item): Preis-Status, aktive Session, letztes Item, Top-Bases, Paste-Box
- **Base-Finder**: schlägt weiße Endgame-Bases vor, die sich aktuell zum Craften lohnen (siehe unten)

## Startseite

Beim Öffnen (Tray → „Startseite anzeigen“ oder Tab „Start“) zeigt das Overlay:

- **Item bewerten** – Hotkey-Hinweis und aufklappbare Paste-Box für Item-Text
- **Aktive Craft-Session** – Plan, Base, Schritt, investierte Currency, Bilanz, letzte Entscheidung
- **Letztes Item** – Wert, beste Route, EV-Profit; „Öffnen“ springt zurück in die Analyse
- **Profitable Bases** – die drei besten Treffer des letzten Base-Finder-Laufs (Klick öffnet den Plan)
- **Status** – Preisquelle, Liga, Divine-Kurs, Trade-Preise, Zielprofit

Der Hotkey wechselt automatisch in den Tab „Item“; Esc schließt wie gehabt.

## Base-Finder

Tab „Bases“ (oder Tray → „Base-Finder öffnen“). Beantwortet die Frage „welche weiße Base soll ich kaufen/craften?“:

1. **Heuristik sofort**: Jede Endgame-Base aus der Mod-Datenbank (Drop-Level 65+, Schmuck 50+) wird als weißes Item mit
   wählbarem ilvl (79/81/82) durch den normalen Planer geschickt (Essenz-Route: Transmute/Aug → Essenz → Exalt-Slams bzw.
   Whittling). Ergebnis: Kosten, Trefferchance, Wert bei Erfolg, EV-Profit – sortiert nach EV.
2. **Markt-Kalibrierung**: Die besten 5 Bases pro Slot (Waffe/Rüstung/Schmuck) werden nacheinander gegen die Trade-API
   geprüft – **Kaufpreis der weißen Base** (rarity normal, ilvl ≥ gewählt, zweitgünstigstes Listing) und **Preis des
   fertigen Items** (Ziel-Archetyp des Slots). Der Planer wird auf den Fertig-Preis kalibriert, der Base-Kaufpreis vom
   Profit abgezogen. Zeilen mit Badge „Markt“ sind kalibriert, „Heuristik“ nicht (noch nicht dran oder keine Listings).
3. Ergebnisse werden live nachgereicht und **1 h gecacht** (pro Liga/ilvl/Zielprofit, `base-finder.json` im
   userData-Ordner); „↻“ erzwingt eine neue Abfrage. Anonym dauert die Kalibrierung ca. 2 Minuten (Rate-Limit), mit
   POESESSID schneller. Mit ausgeschalteten Trade-Preisen bleibt es bei der Heuristik.
4. Filter: Slot, „≥ Ziel“ (nur Bases, deren Profit bei Erfolg den Zielprofit erreicht). „Plan“ öffnet die komplette
   Schritt-für-Schritt-Analyse der Base in der Item-Ansicht.    **„Kaufen ↗“** legt für jede Base per Trade-API die passende Suche an (weiße Base, ilvl ≥ gewählt, online,
      nach Preis sortiert) und öffnet sie im Browser.

Bases derselben Mod-Pool-Gruppe sind heuristisch gleichwertig (Tie-Break Drop-Level) – erst die Marktdaten trennen z. B.
Utzaal Cuirass von Warlord Cuirass. Die Trade-Links in den Spalten „Base“ und „Erfolg“ öffnen die jeweilige Suche.

## Interaktive Craft-Session

Crafting ist nach jedem Schritt eine neue Entscheidung. Deshalb begleitet das Tool den Craft live:

1. Item scannen, Route wählen → **„Session starten“**.
2. Empfohlene Currency im Spiel anwenden, erneut den Hotkey drücken.
3. Das Tool vergleicht den neuen Zustand mit dem alten, erkennt die benutzte Currency (Transmute/Aug/Regal/Essenz/Exalt/Chaos/Annul/Divine/Vaal/Fracture inkl. empfohlener Omens), verbucht die Kosten und plant **vom neuen Zustand aus** neu:
   - **WEITER** – nächster konkreter Schritt mit Kosten
   - **ACHTUNG** – Slam daneben, aber Korrektur (z. B. Whittling) hat noch positiven EV
   - **STOPP** – ab hier negativer Erwartungswert → verkaufen (Sunk Cost zählt nicht)
   - **FERTIG / GEBRICKT**
4. KPIs: investierte Currency, aktueller Wert, Bilanz, EV fürs Weitermachen, Verlauf aller Schritte. Nicht erkennbare Kosten (Omens ohne Empfehlung) lassen sich manuell nachbuchen.

Die Session wird lokal gespeichert und überlebt Neustarts. Wird ein anderes Item gescannt, bleibt die Session erhalten und das Overlay weist darauf hin.

## Installation / Start

Voraussetzung: **Node.js 18 oder neuer** (empfohlen 20 LTS). Mit älterem Node bricht Vite mit `crypto.getRandomValues is not a function` ab.

```bash
npm install
npm run dev      # Entwicklung (Overlay öffnet sofort)
npm run build    # Produktionsbuild nach out/
npm start        # gebaute App starten
npm run dist     # Installer + portable EXE (Windows) / AppImage (Linux) nach dist/
```

Windows wird für das Keystroke-Senden per PowerShell `SendKeys` unterstützt, Linux per `xdotool`, macOS per AppleScript.
Der Hotkey ist ein [Electron-Accelerator](https://www.electronjs.org/docs/latest/api/accelerator) (Standard `CommandOrControl+E`).

## Weitergabe als EXE / Release

`npm run dist` erzeugt unter Windows zwei Dateien in `dist/`:

- `PoE2 Craft Overlay-Setup-<version>.exe` – Installer (Installationsordner wählbar)
- `PoE2 Craft Overlay-<version>-portable.exe` – läuft ohne Installation

Bricht der lokale Build mit `Cannot create symbolic link` ab, fehlen electron-builder Symlink-Rechte zum Entpacken
des Signing-Toolkits. Entweder den Windows-**Entwicklermodus** aktivieren (bzw. als Admin bauen) oder
`npm run dist:local` verwenden – dann wird das Bearbeiten/Signieren der EXE übersprungen (nur Icon/Versionsinfo fehlen).

**Automatischer Release über GitHub Actions** (`.github/workflows/release.yml`): Ein Tag `v*` pusht den Build und
hängt Installer + portable EXE an das GitHub-Release des Tags:

```bash
npm version 0.2.0        # setzt package.json-Version und legt Tag v0.2.0 an
git push --follow-tags
```

Über „Run workflow“ lässt sich der Build auch manuell starten; die EXEs liegen dann als Artefakt `windows-build` am Lauf.
Die EXE ist nicht code-signiert – Windows SmartScreen zeigt beim ersten Start „Weitere Informationen → Trotzdem ausführen“.

## Tests

```bash
npm test          # vitest: Parser, Planer, Base-Finder, Preis-Client, Trade-API, Session
npm run typecheck
```

## Hinweise zur Bewertung

### Marktpreise (Trade-Site)

Wenn „Trade-Preise nutzen“ aktiv ist (Standard), fragt das Overlay nach dem schnellen heuristischen Ergebnis die offizielle Trade-API ab und aktualisiert die Anzeige:

- **Vergleichbar jetzt**: Listings derselben Base mit den Keeper-Mods des Items (≥ 90 % der gerollten Werte) → realer Ist-Wert.
- **Fertig gecraftet**: Listings derselben Base, die den Ziel-Archetyp des Slots erreichen (Rüstung: Leben + Ele-Res gesamt [+ Movement Speed], Schmuck: Leben + Res + Rarity, Waffen: pDPS-Schwelle, Caster: Skill-Level + Zauberschaden) → realer Wert bei Erfolg. Die gesamte Wertkurve wird darauf skaliert (gedeckelt bei 3× dieses Preises).
- Der Preis ist bewusst **konservativ**: Es zählt das drittgünstigste Listing (die zwei günstigsten sind meist Price-Fixing), bei wenigen Listings der Median. Die Anzahl der Online-Listings zeigt die Liquidität.
- Die Abfrage läuft gedrosselt (anonymes Limit: 5 Suchen / 10 s) und ist pro Item 10 min gecacht; die Stat-Liste der Trade-API wird 24 h lokal gehalten. Eine optionale **POESESSID** (Browser-Cookie) hebt das Limit – sie wird nur lokal in `settings.json` gespeichert.
- Schlägt die Abfrage fehl (offline, 403, Rate-Limit), bleibt das Overlay bei der Heuristik und zeigt den Grund an.

### Heuristik (Fallback)

Ohne Marktdaten ist die Wertschätzung eine **Heuristik**, bewusst auf den High-End-Markt zugeschnitten:

- Jeder Mod bekommt einen Score (Gewichtung × Tier, Bonus für slot-typische Verkaufs-Mods). Der Item-Score wird ins Verhältnis zum **Slot-Optimum** (3 beste Prefixe + 3 beste Suffixe, alle T1) gesetzt.
- Die Wertkurve ist sehr steil und an den **Divine-Preis** gekoppelt: ein perfektes Item liegt beim Slot-Anker (Waffe ≈ 40 div, Schmuck ≈ 25 div, Rüstung ≈ 15 div, skaliert mit ilvl/Expert-Base), ein 4-Mod-Rare mit mittleren Tiers nur bei wenigen Exalted – so wie der Markt Rares tatsächlich bepreist.
- Trefferchancen kommen aus der Mod-Datenbank (siehe unten); nur für unbekannte Bases wird ein geschätzter Pool pro Slot/Seite benutzt.
- Routen werden nach **EV** sortiert, aber nur angezeigt, wenn der **Profit bei Erfolg ≥ Zielprofit** ist. Fehlt eine solche Route, erklärt das Overlay warum (Base zu schwach, zu wenige T1/T2-Mods, fehlende Tier-Infos, …).

Für Rares auf unbekannten Bases ist die Advanced-Beschreibung (Ctrl+Alt+C) Pflicht – ohne Tier-Infos lassen sich starke und schwache Mods nicht unterscheiden. Bei bekannten Bases leitet das Overlay Prefix/Suffix und Tier aus der Mod-Datenbank ab (Kennzeichen „Tiers aus Datenbank“).

### Mod-Datenbank (Spieldaten)

`src/shared/data/modpool.json` wird aus dem Community-Export [repoe-fork/poe2](https://github.com/repoe-fork/poe2) (`mods.json`, `base_items.json`, `mods_by_base.json`) generiert und enthält für jede Ausrüstungsklasse die Base-Gruppen mit Drop-Level sowie die Prefix-/Suffix-Familien mit allen Tiers (Name, Required Level, Text, Gruppen, Stat-Kategorie).

- **Gleichverteilung**: In PoE2 haben alle Item-Mods Spawn-Gewicht 1. Die Chance auf einen bestimmten Mod ist also `1 / (Anzahl rollbarer Mods der Seite)`; rollbar = Required Level ≤ ilvl und keine Mod-Gruppe, die bereits auf dem Item liegt (auch Hybride wie Leben+Rüstung blockieren die Einzelmods).
- **Tier-Nummern** werden pro Klasse aus dem Rang innerhalb der Familie gebildet (T1 = höchste Stufe). Die Tier-Anzahl unterscheidet sich je Klasse (Ring-Leben endet bei T8, Körperrüstung bei T13 „Prime“).
- **Bases in 1.0**: Es gibt keine „Expert …“-Namen mehr; Endgame-Bases haben eigene Namen (z. B. Utzaal Cuirass Drop-Lvl 75, Vaal Greaves 75). Als high-end gilt eine Base ab Drop-Level 65.
- Aktualisieren nach einem Patch: `npm run data:modpool` (lädt die Rohdaten von GitHub; alternativ `node scripts/build-modpool.mjs <ordner>` mit lokal gespeicherten JSONs). Die Spielversion steht in der JSON und im Panel-Tooltip.

## Projektstruktur

```
src/main        Electron-Hauptprozess (Hotkey, Clipboard, Overlay, Settings, Trade-API-Client mit Rate-Limit, Base-Finder-Lauf + Cache)
src/preload     IPC-Bridge
src/renderer    React-UI (Startseite, Base-Finder, Item-Analyse, Session)
src/shared      Parser, Planer, Base-Finder-Ranking, Mod-Datenbank (modpool), Craft-Session, Preis-Clients (poe2scout, trade2-Queries) – plattformunabhängig, getestet
scripts         build-modpool.mjs – generiert src/shared/data/modpool.json aus RePoE-Daten
tests           vitest
```
