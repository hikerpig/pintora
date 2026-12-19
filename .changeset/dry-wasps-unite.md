---
'@pintora/standalone': minor
'@pintora/diagrams': minor
'@pintora/renderer': minor
'@pintora/core': minor
'@pintora/cli': minor
---

feat: add zero-DOM ASCII / Unicode text rendering across all 8 built-in diagrams

- `@pintora/core`: add `TextDiagramPlan` v2 contract, `parseAndDrawText` / `renderToText`, `core.textRenderer` config (`charset: 'unicode' | 'ascii'`, `maxWidth`, `colorMode: 'none' | 'ansi16' | 'ansi256' | 'truecolor'`), and single-source grapheme width helpers (`stringCellWidth`, `wrapTextByCellWidth`).
- `@pintora/diagrams`: add zero-DOM `textArtist` implementations for `sequence`, `er`, `component`, `activity`, `mindmap`, `gantt`, `dot`, and `class`, including avoiding edge labels on group header/sublabel text.
- `@pintora/renderer`: add `AsciiRenderer` and `mountAsciiText` (`renderer: 'ascii'`).
- `@pintora/standalone`: export `parseAndDrawText` and `renderToText`, and route `renderTo(..., { renderer: 'ascii' })` directly through zero-DOM text rendering.
- `@pintora/cli`: support `text/plain` (`.txt`) output with `--charset unicode|ascii` and `--text-color none|ansi16|ansi256|truecolor` (honoring `NO_COLOR`).
