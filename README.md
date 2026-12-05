# Markdowner Community Edition

Markdown-Editor und -Viewer für macOS. Schreiben im Quelltext, direkt im gestalteten Dokument oder in beidem nebeneinander – mit Suchen & Ersetzen, Gliederung, internen Links, Tabellen mit Spaltenbreiten, Diagrammen (Mermaid), Formeln (KaTeX), Bildern als Dateien, Export nach HTML und PDF sowie einer Quick-Look-Vorschau im Finder (Leertaste).

![Markdowner](build/icon.png)

## Download und Installation

1. Unter [Releases](../../releases/latest) die passende Datei laden: `Markdowner-<Version>-arm64.dmg` für Macs mit Apple-Chip (M1 oder neuer), `Markdowner-<Version>-x64.dmg` für Intel-Macs. Welcher Chip eingebaut ist, steht unter **Apple-Menü → Über diesen Mac**.
2. Öffnen und **Markdowner** in den Ordner **Programme** ziehen.
3. Beim ersten Start meldet macOS, dass die App nicht verifiziert ist: Markdowner ist (noch) nicht von Apple notarisiert. Freigeben unter **Systemeinstellungen → Datenschutz & Sicherheit → „Dennoch öffnen“**.

Voraussetzung: macOS 12 (Monterey) oder neuer, auf Apple-Chip oder Intel.

**Updates:** Markdowner prüft selbst auf neue Versionen (abschaltbar in den Einstellungen) und lädt sie auf Wunsch herunter. Jede Update-Datei ist signiert; die App prüft Signatur und Prüfsumme, bevor sie das Update öffnet. Installiert wird wie oben durch Ziehen in „Programme“.

Die eingebaute Hilfe (Hilfe → Markdowner-Hilfe, ⌘?) erklärt alle Funktionen.

## Aus dem Quellcode bauen

```bash
nvm use            # Node 22 (.nvmrc)
npm ci
npm start          # zum Ausprobieren
npm run dist:dir   # App bauen (dist/mac-arm64/Markdowner.app; Intel: npm run dist:dir:x64 → dist/mac)
```

Aufbau, Architektur und Sicherheitskonzept stehen in den Abschnitten unten und in den Kommentaren der Quelldateien.

## Aufbau

- `src/main.js` – Hauptprozess: Fenster, Menüs, Dateizugriff, Dateiüberwachung, Entwürfe, Export
- `src/updater.js` – Update-Prüfung mit signierten Update-Daten
- `src/preload.js` – Schnittstelle zwischen Fenster und Hauptprozess
- `src/renderer/` – Oberfläche: Editor-Kern, Suche, Seitenleiste, Tabellen, Einstellungen
- `src/help/` – eingebaute Hilfe und Lizenzhinweise
- `quicklook/` – Quick-Look-Erweiterung (Swift + derselbe Markdown-Renderer in JavaScriptCore); braucht zum Bauen den Swift-Compiler (`xcode-select --install`)
- `scripts/` – Bündeln der Bibliotheken, Icons, Lizenzhinweise, Versionsprüfung

## Sicherheit

Markdowner zeigt fremde Dokumente an und ist entsprechend abgeschottet: isolierte, sandboxed Fenster ohne Node-Zugriff, strikte Content-Security-Policy, aktueller HTML-Filter (DOMPurify), Dateizugriff nur nach eigener Buchführung des Hauptprozesses. Die Quick-Look-Erweiterung läuft in der App-Sandbox und liest nur die angezeigte Datei. Sicherheitslücken bitte vertraulich melden – siehe [SECURITY.md](SECURITY.md).

## Lizenz

Copyright © 2026 fastho

Markdowner Community Edition ist freie Software unter der **GNU General Public License, Version 3 oder später** – siehe [LICENSE](LICENSE). Die Lizenzen der verwendeten Bibliotheken stehen in der App unter Hilfe → Lizenzen und Hinweise sowie in [`src/help/Lizenzen.md`](src/help/Lizenzen.md).

Beiträge sind willkommen – bitte vorher [CONTRIBUTING.md](CONTRIBUTING.md) lesen.
