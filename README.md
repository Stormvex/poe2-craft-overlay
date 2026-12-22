# PoE2 Craft Overlay

Overlay für **Path of Exile 2**: Maus im Spiel über ein Item halten, **Ctrl+E** drücken – das Tool liest das Item aus, bewertet es und zeigt eine **Schritt-für-Schritt-Crafting-Anleitung** mit erwarteten Kosten, geschätztem Verkaufswert und Profit (in Exalted/Divine).

Funktioniert wie PoE Overlay / Awakened PoE Trade: der Hotkey sendet `Ctrl+Alt+C` (Advanced-Beschreibung, Fallback `Ctrl+C`) ans Spiel, liest die Zwischenablage und parst den Item-Text.

## Features

- Hotkey-Overlay (transparent, always-on-top, Tray-Icon), Esc / erneuter Hotkey schließt
- Item-Parser für normale und Advanced-Beschreibungen (Prefix/Suffix, Tier, Tags, Fractured, Implicits, Runen)
- Regelbasierter Crafting-Planer für PoE2-Currency:
  - Normal: Essenz-Route, Alchemy → Exalt, Transmute → Aug → Regal → Exalt
  - Magic: Essenz (Magic → Rare) oder Regal → Exalt
  - Rare: offene Affixe exalten (inkl. Sinistral/Dextral-Omen), schwachen Mod ersetzen (Omen of Whittling + Annul, Erasure + Chaos, Chaos), Fracturing Orb, Divine, Vaal
  - Unique / Corrupted / Mirrored: Verkaufen bzw. Vaal-Hinweis
- Live-Preise von [poe2scout.com](https://poe2scout.com) – Liga wird automatisch auf die **aktuelle Season** gesetzt (umschaltbar), 15-min-Cache, Offline-Fallback-Tabelle
- Einstellungen: Hotkey, Liga, Mindestprofit, Deckkraft
- Item-Text kann auch manuell ins Overlay eingefügt werden

## Installation / Start

Voraussetzung: **Node.js 18 oder neuer** (empfohlen 20 LTS). Mit älterem Node bricht Vite mit `crypto.getRandomValues is not a function` ab.

```bash
npm install
npm run dev      # Entwicklung (Overlay öffnet sofort)
npm run build    # Produktionsbuild nach out/
npm start        # gebaute App starten
npm run dist     # Installer (Windows NSIS / Linux AppImage)
```

Windows wird für das Keystroke-Senden per PowerShell `SendKeys` unterstützt, Linux per `xdotool`, macOS per AppleScript.
Der Hotkey ist ein [Electron-Accelerator](https://www.electronjs.org/docs/latest/api/accelerator) (Standard `CommandOrControl+E`).

## Tests

```bash
npm test          # vitest: Parser, Planer, Preis-Client
npm run typecheck
```

## Hinweise zur Bewertung

Die Wertschätzung ist eine **Heuristik** (Mod-Gewichtung × Tier × Base-Multiplikator, konvex skaliert). Sie dient zum Vergleich der Routen untereinander, nicht als exakter Marktpreis. Je Plan wird eine Konfidenz angezeigt; die Advanced-Beschreibung (Ctrl+Alt+C) liefert deutlich bessere Ergebnisse als die einfache Kopie.

## Projektstruktur

```
src/main        Electron-Hauptprozess (Hotkey, Clipboard, Overlay, Settings)
src/preload     IPC-Bridge
src/renderer    React-UI
src/shared      Parser, Planer, Preis-Client (plattformunabhängig, getestet)
tests           vitest
```
