<img src="markdowner.png" alt="Markdowner" width="96">

# Willkommen bei Markdowner

Markdowner ist ein Editor und Viewer für Markdown-Dateien. Du kannst im Quelltext schreiben, direkt im fertig gestalteten Dokument arbeiten oder beides nebeneinander sehen.

Diese Hilfe öffnet sich beim ersten Start von selbst. Du findest sie jederzeit wieder unter **Hilfe → Markdowner-Hilfe** (⌘?). Die Gliederung in der Seitenleiste (⌃⌘S) dient hier als Inhaltsverzeichnis.

## Die vier Modi

Oben rechts im Fenster wechselst du zwischen vier Ansichten. Die Kürzel ⌘1 bis ⌘4 schalten direkt um.

| Modus | Kürzel | Wofür |
| --- | --- | --- |
| **Raw** | ⌘1 | Markdown-Quelltext bearbeiten, mit farbiger Hervorhebung der Syntax |
| **Split** | ⌘2 | Links Quelltext, rechts die gestaltete Ansicht – beide Seiten sind bearbeitbar |
| **Gerendert** | ⌘3 | Direkt im gestalteten Dokument schreiben, wie in einer Textverarbeitung |
| **Lesen** | ⌘4 | Reine Ansicht ohne Bearbeitung, mit Diagrammen und Formeln |

```mermaid
flowchart LR
  R[Raw<br/>Quelltext] <--> S[Split<br/>beides]
  S <--> G[Gerendert<br/>WYSIWYG]
  G <--> L[Lesen<br/>Ansicht]
```

Markdowner merkt sich den zuletzt benutzten Modus für neue Fenster.

### Raw

Du schreibst reinen Markdown-Text. Die Formatierungsleiste über dem Text fügt die passenden Zeichen ein, zum Beispiel `**fett**` oder `- ` für eine Liste. Mit ⇧⌘T blendest du die Leiste aus und wieder ein.

### Split

Links steht der Quelltext, rechts das gestaltete Dokument. Was du auf einer Seite änderst, erscheint nach einem kurzen Moment auf der anderen. Beim Scrollen läuft die andere Seite mit.

Die Aufteilung lässt sich anpassen: Ziehe die Trennlinie zwischen den beiden Seiten nach links oder rechts. Ein Doppelklick auf die Linie teilt wieder halb und halb.

Willst du an zwei Stellen gleichzeitig sein, trenne das gemeinsame Scrollen: Klick unten in der Statusleiste auf **Scrollen gekoppelt** (wird zu *Scrollen getrennt*) oder wähle **Darstellung → Split: Scrollen koppeln ein/aus**. Beim erneuten Koppeln springt die andere Seite an die passende Stelle.

### Gerendert

Du arbeitest direkt im gestalteten Text: Überschriften, Listen, Tabellen und Links siehst du so, wie sie später aussehen. Code-Blöcke bekommen oben rechts eine Sprachauswahl.

> **Gut zu wissen:** Sobald du hier etwas änderst, erzeugt Markdowner den Markdown-Quelltext neu. Inhaltlich bleibt alles gleich, die Schreibweise kann sich aber ändern – zum Beispiel `*` statt `-` bei Aufzählungen. Wenn du in diesem Modus nur liest, bleibt dein Quelltext unverändert.

### Lesen

Die reine Ansicht. Nur hier und in Exporten werden Diagramme und Formeln grafisch dargestellt; in den Bearbeitungsmodi siehst du ihren Quelltext.

## Formatieren

Die Formatierungsleiste wirkt in Raw, Split und Gerendert. Wenn du mit der Maus über einem Symbol stehst, zeigt Markdowner, was es tut und welches Tastenkürzel dazugehört.

| Kürzel | Formatierung |
| --- | --- |
| ⌘B / ⌘I | Fett / kursiv |
| ⇧⌘X | Durchgestrichen |
| ⇧⌘C | Code im Text |
| ⇧⌘8 / ⇧⌘7 | Aufzählung / nummerierte Liste |
| ⌘L | Trennlinie |
| Tab / ⇧Tab | In Listen: Punkt ein- bzw. ausrücken · in Tabellen: nächste bzw. vorige Zelle |

**Einrücken und Ausrücken** gibt es in Markdown nur für Listen. Die beiden Einzug-Symbole sind deshalb nur aktiv, wenn der Cursor in einer Aufzählung steht; sonst sind sie ausgegraut.

**Menü-Kürzel haben immer Vorrang:** ⌘S speichert, ⌘O öffnet, ⌘F sucht – egal ob du gerade im Text schreibst oder nicht.

## Links

Ein Link verweist auf eine Webseite, eine Stelle im selben Dokument oder eine andere Datei:

| Schreibweise | Ziel |
| --- | --- |
| `[Webseite](https://example.com)` | Webseite, öffnet im Browser |
| `[Abschnitt](#formatieren)` | Überschrift in diesem Dokument |
| `[Kapitel 2](kapitel-2.md)` | Andere Markdown-Datei im selben Ordner |
| `[Details](kapitel-2.md#details)` | Bestimmte Überschrift in einer anderen Datei |

Den Anker einer Überschrift bildet Markdowner wie GitHub: alles klein, Satzzeichen weg, Leerzeichen werden zu Bindestrichen – aus „Code, Diagramme und Formeln“ wird `#code-diagramme-und-formeln`.

**Interne Links einfügen:** Das Symbol **#** neben dem Link-Symbol der Formatierungsleiste listet alle Überschriften des Dokuments. Ein Klick fügt den passenden Link ein; markierter Text wird zum Linktext. Mit **Andere Markdown-Datei verlinken …** wählst du eine Datei, Markdowner setzt den Pfad relativ zum Dokument.

**Links folgen:** Im Lesemodus genügt ein Klick. In den Bearbeitungsmodi klickst du mit gedrückter ⌘-Taste – ohne ⌘ bearbeitest du den Link ganz normal. Verlinkte Markdown-Dateien öffnet Markdowner selbst, andere Dateien zeigt es im Finder.

So sieht das aus: [zu den Tabellen](#tabellen) · [zu den Tastenkürzeln](#alle-tastenkürzel).

## Tabellen

- **Neue Zeile:** Steht der Cursor in der letzten Zelle der letzten Zeile, legt **Tab** eine neue Zeile an. Sonst springt Tab zur nächsten Zelle, ⇧Tab zur vorigen.
- **Spaltenbreite:** In Gerendert, Split und Lesen ziehst du an der Grenze zwischen zwei Spalten. Ein Doppelklick auf die Grenze stellt die automatische Breite wieder her.

Markdown selbst kennt keine Spaltenbreiten. Markdowner speichert sie deshalb in der Trennzeile unter der Kopfzeile: Mehr Striche bedeuten eine breitere Spalte.

```
| Name | Beschreibung              |
| ---- | ------------------------- |
```

Das bleibt gültiges Standard-Markdown. GitHub und die meisten anderen Programme ignorieren die Striche einfach, Pandoc nutzt sie wie Markdowner. Sind alle Spalten gleich lang gestrichelt, passt sich die Tabelle ihrem Inhalt an.

## Dateien öffnen und speichern

- **Neu** (⌘N) legt ein neues, unbenanntes Dokument im selben Fenster an, **Öffnen** (⌘O) holt eine vorhandene Datei dazu. **Neues Fenster** (⇧⌘N) gibt es auch.
- **Ziehen:** Markdown-Dateien kannst du ins Fenster oder auf das Dock-Symbol ziehen.
- **Finder:** Liegt Markdowner im Programme-Ordner, öffnet ein Doppelklick auf eine `.md`-Datei sie direkt in Markdowner.
- **Zuletzt benutzt** findest du im Menü **Ablage**.
- **Mehrere Dokumente in einem Fenster:** Alle geöffneten Dokumente stehen links in der Seitenleiste unter **Geöffnet** – ein Klick wechselt, ⌃Tab / ⌃⇧Tab gehen zum nächsten / vorherigen. Jedes Dokument behält beim Wechseln seinen Text, seine Scrollposition und sein eigenes Widerrufen (⌘Z). Ist eine Datei schon offen, holt Markdowner sie nach vorn statt sie doppelt zu öffnen.
- **Schließen:** ⌘W (oder das × in der Liste, oder ein Klick mit dem Mausrad) schließt das Dokument, das letzte schließt das Fenster. ⇧⌘W schließt das ganze Fenster. Ungespeicherte Dokumente tragen in der Liste einen Punkt; beim Schließen fragt Markdowner nach.
- **Speichern** (⌘S) und **Speichern unter** (⇧⌘S). Ungespeicherte Änderungen erkennst du am orangen Punkt neben dem Dateinamen.
- **Nichts geht verloren:** Ein neues Dokument (⌘N) braucht keinen Ordner und muss nicht gespeichert werden. Es heißt nach seiner ersten Zeile. Beendest du Markdowner (⌘Q), fragt es nicht nach: Beim nächsten Start sind alle Fenster mit allen Dokumenten wieder da, an derselben Stelle auf dem Bildschirm – ungespeicherte, ob unbenannt oder Datei, mit ihrem ungespeicherten Text. Gespeichert wird erst, wenn du es willst; dann fragt Markdowner nach Ort und Namen. Auch nach einem Absturz sind die Texte wieder da (zwischengespeichert alle paar Sekunden).

Markdowner liest und schreibt die Endungen `.md`, `.markdown`, `.mdown`, `.mkd` und `.txt`.

## Suchen und Ersetzen

**Suchen** (⌘F) blendet oben rechts eine Suchleiste ein, **Suchen und Ersetzen** (⌥⌘F) zusätzlich das Ersetzen-Feld. Alle Treffer werden markiert, der aktuelle besonders hervorgehoben.

| Taste | Wirkung |
| --- | --- |
| ↩ / ⇧↩ | Nächster / vorheriger Treffer (auch ⌘G / ⇧⌘G) |
| ↩ im Ersetzen-Feld | Aktuellen Treffer ersetzen |
| ⌘↩ im Ersetzen-Feld | Alle Treffer ersetzen |
| Esc | Suchleiste schließen |

Drei Schalter verfeinern die Suche: **Aa** beachtet Groß- und Kleinschreibung, **ab** findet nur ganze Wörter, **.\*** erlaubt reguläre Ausdrücke. Bei regulären Ausdrücken kannst du im Ersatztext mit `$1`, `$2` … auf Gruppen verweisen.

Die Suche arbeitet in dem Bereich, in dem du zuletzt geschrieben hast – im Split-Modus also links oder rechts. Im Lesemodus kannst du suchen, aber nicht ersetzen.

## Rechtschreibung

Markdowner nutzt die Rechtschreibprüfung von macOS – mit den Sprachen und gelernten Wörtern aus **Systemeinstellungen → Tastatur → Textkorrektur**. Die Sprache erkennt macOS selbst.

- Unbekannte Wörter werden rot unterstrichen – im ganzen Dokument, auch in Text, der beim Öffnen schon da war. Das Wort, an dem du gerade tippst, bleibt frei, bis du weiterschreibst.
- Abkürzungen wie „bzw.“, „usw.“ oder „evtl.“ gelten mit Punkt als richtig. Code, Formeln und Webadressen werden übersprungen.
- **⌘;** (auf deutscher Tastatur ⇧⌘,) oder **Bearbeiten → Rechtschreibung → Nächster Fehler** wählt den nächsten Fehler hinter der Schreibmarke aus. Die Statusleiste zeigt, wie viele Fehler es gibt; ein Klick darauf springt ebenfalls weiter.
- **Rechtsklick** auf ein Wort zeigt Vorschläge – ein Klick ersetzt es. **Wort lernen** nimmt es ins Wörterbuch von macOS auf, es gilt dann auch in anderen Programmen. **Ignorieren** übergeht es, solange das Dokument offen ist.
- **Bearbeiten → Rechtschreibung → Beim Schreiben prüfen** (auch im Rechtsklick-Menü) schaltet die laufende Prüfung aus. Dann prüft ⌘; das Dokument auf Wunsch; das × in der Statusleiste blendet die Markierungen wieder aus.


Bilder fügst du per Einsetzen (⌘V), durch Hineinziehen oder über das Bild-Symbol der Formatierungsleiste ein. Markdowner speichert sie als eigene Datei im Ordner `images` neben deinem Dokument und verlinkt sie dort, zum Beispiel `![Bild](images/bild-20261201-101500.png)`.

Damit das klappt, muss das Dokument bereits gespeichert sein – Markdowner fragt sonst zuerst nach einem Speicherort.

## Seitenleiste

Die Seitenleiste (⌃⌘S oder das Symbol ganz links oben) zeigt oben unter **Geöffnet** die Dokumente des Fensters (siehe *Dateien öffnen und speichern*; das **+** dort legt ein neues an). Sobald ein zweites Dokument dazukommt, blendet Markdowner sie ein. Darunter liegen zwei Bereiche:

- **Gliederung** (⇧⌘O) listet alle Überschriften. Ein Klick springt zur Stelle. Farbig hervorgehoben ist der Abschnitt, in dem die Schreibmarke steht – im Split-Modus die des Quelltexts links, im Lesemodus der Abschnitt oben im Fenster. Nach einem Klick bleibt die angeklickte Überschrift markiert, bis du scrollst oder die Schreibmarke bewegst.
- **Dateien** (⇧⌘D) zeigt die Markdown-Dateien im Ordner des Dokuments, mit aufklappbaren Unterordnern. Über das Ordner-Symbol wählst du einen anderen Ordner. Ein Klick auf eine Datei öffnet sie im selben Fenster, wenn dort nichts ungespeichert ist – sonst in einem neuen.
- **Neue Datei:** Das **+** im Dateien-Tab (oder *Ablage → Neue Datei im Ordner …*, ⌥⌘N) fragt nach einem Namen und legt die Datei im angezeigten Ordner an; „.md“ wird ergänzt. Mit Schrägstrich landet sie in einem Unterordner („notizen/idee“), der bei Bedarf entsteht. Vorhandene Dateien werden nie überschrieben. Die neue Datei öffnet sich sofort; esc bricht ab. Hat das Dokument noch keinen Ordner, legt **+** einfach ein neues, unbenanntes Dokument an.

Die Breite der Seitenleiste änderst du, indem du ihren rechten Rand ziehst. Ein Doppelklick auf den Rand stellt die ursprüngliche Breite wieder her.

## Code, Diagramme und Formeln

**Code-Blöcke** werden farbig hervorgehoben, wenn du die Sprache angibst:

```js
function begruessung(name) {
  return `Hallo ${name}!`;
}
```

**Diagramme** schreibst du mit [Mermaid](https://mermaid.js.org) in einen Block mit der Sprache `mermaid`. Das Diagramm oben bei den Modi ist ein Beispiel.

**Formeln** setzt Markdowner mit KaTeX:

- im Text zwischen einfachen Dollarzeichen, etwa `$E = mc^2$` → $E = mc^2$
- als eigener Absatz zwischen doppelten Dollarzeichen oder in einem Block mit der Sprache `math`:

$$
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}
$$

Damit Preisangaben wie 5$ bis 10$ nicht als Formel gelten, darf direkt nach dem öffnenden und vor dem schließenden Dollarzeichen kein Leerzeichen stehen.

**Frontmatter** – ein YAML-Kopf zwischen zwei `---`-Zeilen am Dateianfang, wie ihn Hugo, Jekyll oder Obsidian nutzen – bleibt beim Bearbeiten erhalten und erscheint nicht in der Ansicht oder in Exporten.

## Exportieren und Drucken

- **Als HTML exportieren** (⌘E) erzeugt eine einzelne HTML-Datei mit Diagrammen und Formeln. Für die Formel-Schrift lädt die Datei beim Öffnen ein Stylesheet aus dem Internet.
- **Als PDF exportieren** (⇧⌘E) erzeugt ein PDF im A4-Format.
- **Drucken** (⌘P) öffnet den Druckdialog.

Alle drei verwenden ein helles, schlichtes Layout unabhängig vom Erscheinungsbild der App.

## Vorschau im Finder

Markdowner bringt eine Quick-Look-Vorschau mit: Markdown-Datei im Finder auswählen und die **Leertaste** drücken – das Dokument erscheint gestaltet wie im Modus *Lesen*, mit Tabellen, Code-Hervorhebung und Formeln. **Öffnen mit Markdowner** oben rechts öffnet es zum Bearbeiten.

Die Vorschau steht bereit, sobald Markdowner einmal gestartet wurde. Sie liest nur das Dokument selbst, nichts daneben und nichts aus dem Internet. Deshalb zeigt sie statt Bildern einen Platzhalter mit dem Bildnamen, und Mermaid-Diagramme erscheinen als Quelltext.

## Textbreite

Der Regler mit dem Doppelpfeil unten in der Statusleiste legt fest, wie breit die Textspalte in Raw, Gerendert und Lesen höchstens wird – du siehst die Änderung sofort, während du schreibst. Ganz rechts („Voll“) nutzt der Text die ganze Fensterbreite. Auch das Scrollrad über dem Regler und *Darstellung → Text breiter / Text schmaler* (⌥⌘+ / ⌥⌘−) ändern die Breite; ein Doppelklick auf die Zahl stellt den Standard (720) wieder her. Im Split-Modus füllen beide Hälften ihren Platz, dort ist der Regler ausgeblendet. Die Breite gilt für alle Fenster und bleibt gespeichert.

## Einstellungen

Unter **Markdowner → Einstellungen** (⌘,) oder über das Regler-Symbol oben links stellst du Schriftart und Schriftgröße ein – getrennt für die gestaltete Ansicht, den Raw-Editor und Code. Zur Auswahl stehen Voreinstellungen und alle auf deinem Mac installierten Schriften. Änderungen wirken sofort in allen Fenstern; **Zurücksetzen** stellt die Standardwerte wieder her.

Hell und Dunkel folgen der Einstellung deines Macs.

## Sicherheit für deine Texte

- **Änderungen von außen:** Wird eine geöffnete Datei in einem anderen Programm geändert, lädt Markdowner sie neu. Hast du selbst ungespeicherte Änderungen, fragt Markdowner, welche Version du behalten möchtest.
- **Gelöschte oder verschobene Datei:** Markdowner weist dich darauf hin und bietet **Speichern unter** an.
- **Wiederherstellung:** Ungespeicherte Texte sichert Markdowner alle paar Sekunden im Hintergrund. Stürzt die App ab oder wird der Mac unerwartet ausgeschaltet, stellt Markdowner die Texte beim nächsten Start wieder her. Mit **Verwerfen** kehrst du zur gespeicherten Fassung zurück.

## Updates

Markdowner sieht beim Start und danach alle sechs Stunden nach, ob es eine neue Version gibt. Ist eine da, erscheint oben im Fenster ein Hinweis:

- **Neuerungen & Download** zeigt, was neu ist, und lädt das Update auf Wunsch in deinen Ordner **Downloads**.
- **Später** blendet den Hinweis aus; er kommt bei der nächsten Prüfung wieder.
- **Überspringen** ignoriert genau diese Version.

Bevor Markdowner das geladene Update öffnet, prüft es dessen **Signatur und Prüfsumme**. Passt etwas nicht, wird die Datei verworfen. Danach Markdowner beenden, im geöffneten Fenster **Markdowner** auf **Programme** ziehen, „Ersetzen“ wählen und neu starten.

Von Hand prüfen: **Markdowner → Nach Updates suchen …** Die automatische Prüfung lässt sich in den Einstellungen (⌘,) abschalten.

## Lizenz

Markdowner Community Edition ist freie Software unter der GNU General Public License, Version 3 oder später. Den Quellcode gibt es unter **Hilfe → Community Edition auf GitHub**. Unter **Hilfe → Lizenzen und Hinweise** stehen die Lizenz und die Lizenzen aller Bausteine, die Markdowner mitbringt.

## Alle Tastenkürzel

| Kürzel | Funktion |
| --- | --- |
| ⌘N / ⇧⌘N | Neues Dokument / neues Fenster |
| ⌘W / ⇧⌘W | Dokument / Fenster schließen |
| ⌃Tab / ⌃⇧Tab | Nächstes / vorheriges Dokument |
| ⌥⌘N | Neue Datei im Ordner (Dateien-Tab) |
| ⌘O | Öffnen |
| ⌘S / ⇧⌘S | Speichern / Speichern unter |
| ⌘E / ⇧⌘E | Als HTML / als PDF exportieren |
| ⌘P | Drucken |
| ⌘1 – ⌘4 | Raw, Split, Gerendert, Lesen |
| ⌘F / ⌥⌘F | Suchen / Suchen und Ersetzen |
| ⌘G / ⇧⌘G | Nächster / vorheriger Treffer |
| ⌘; | Nächster Rechtschreibfehler (ohne laufende Prüfung: Dokument prüfen) |
| ⌃⌘S | Seitenleiste ein/aus |
| ⇧⌘O / ⇧⌘D | Gliederung / Dateien |
| ⇧⌘T | Formatierungsleiste ein/aus |
| ⌘B / ⌘I / ⇧⌘X | Fett / kursiv / durchgestrichen |
| ⇧⌘C / ⌘L | Code im Text / Trennlinie |
| ⇧⌘8 / ⇧⌘7 | Aufzählung / nummerierte Liste |
| Tab / ⇧Tab | Liste ein-/ausrücken · Tabelle: nächste/vorige Zelle, neue Zeile |
| ⌘-Klick | Link folgen (in den Bearbeitungsmodi) |
| ⌘+ / ⌘– / ⌘0 | Vergrößern / verkleinern / Originalgröße |
| ⌥⌘+ / ⌥⌘– | Text breiter / schmaler |
| ⌘, | Einstellungen |
| ⌘? | Diese Hilfe |

## Über diese Hilfe

Diese Hilfe ist selbst ein Markdown-Dokument. Schalte mit ⌘1 auf **Raw**, um zu sehen, wie sie geschrieben ist – Änderungen werden nicht gespeichert. Mit **Speichern unter** (⇧⌘S) kannst du eine eigene Kopie anlegen.
