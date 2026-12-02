---
title: Funktionsübersicht
tags: [markdown, demo]
---

# Funktionen von Markdowner

Diese Datei zeigt, was Markdowner darstellen kann. Wechsle mit **⌘4** in den Lesemodus.

## Code mit Syntax-Hervorhebung

```js
function begruessung(name) {
  // Kommentar
  return `Hallo ${name}!`;
}
```

```python
def fakultaet(n: int) -> int:
    return 1 if n <= 1 else n * fakultaet(n - 1)
```

## Diagramme (Mermaid)

```mermaid
flowchart LR
  A[Markdown schreiben] --> B{Modus?}
  B -->|Raw| C[Quelltext]
  B -->|Gerendert| D[WYSIWYG]
  B -->|Lesen| E[Ansicht]
```

## Mathematik (KaTeX)

Die Formel $E = mc^2$ steht im Text, eine Preisangabe wie 5$ bis 10$ bleibt unverändert.

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$

```math
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}
```

## Tabellen und Aufgaben

| Funktion | Kürzel |
| --- | --- |
| Suchen | ⌘F |
| Ersetzen | ⌥⌘F |
| Seitenleiste | ⌃⌘S |

- [x] Suchen & Ersetzen
- [ ] Bilder einfügen (⌘V)

### Unterabschnitt

Text im Unterabschnitt.
