# Diagram Check Tool Design (`tools/diagram-check`)

## Overview

`tools/diagram-check` (`@pintora/diagram-check`, `private: true`) is an internal verification tool for Pintora with colocated fixture cases under `tools/diagram-check/cases/` (25 registered cases across all 8 diagram types).

It complements Jest unit tests, snapshots, and Cypress/Percy visual regression testing.

## Architecture

| Layer | Responsibility |
| --- | --- |
| Cases (`src/cases/`) | Load `tools/diagram-check/cases/registry.json` and resolve suites (`smoke`, `all`). |
| Rendering (`src/rendering/`) | Zero-DOM `renderDiagramAscii` (`@pintora/core` + `@pintora/diagrams`), lazy `renderDiagramSvg` (`canvas`, `jsdom`, `@pintora/standalone` loaded only for SVG), and `renderAsciiPreviewSvg`. |
| Inspection (`src/inspection/`) | SVG metrics & rules (`er`, `sequence`, `svg-ortho`), Plan v2 invariants & ASCII rules (`display-grid`, `ascii-metrics`, `rules/ascii-rules`), and boundary-aware `checkSvgTextLabelParity`. |
| Compare (`src/compare/`) | Self-contained `comparison.html` with side-by-side SVG, ASCII preview SVG, raw text, and findings table with cell coordinates and crops. |
| Capture (`src/capture/`) | Optional Playwright browser capture (`playwright` is an `optionalDependency`, loaded lazily). |
| Commands (`src/commands/`) | 3 CLI commands: `check`, `compare`, `capture`. |

### Build

`rolldown` (`tools/diagram-check/rolldown.config.mjs`) bundles `src/cli.ts` and `src/index.ts` into CJS `lib/cli.js` and `lib/index.js`. Heavy/native packages (`canvas`, `jsdom`, `playwright`, `@pintora/standalone`, `consola`, `yargs`) remain external and are loaded lazily only by commands that need them.

## CLI

Binary: `tools/diagram-check/bin/diagram-check`. Each command prints one JSON line to stdout.

| Status | Exit code |
| --- | --- |
| `ok` | `0` |
| `suspicious` | `10` |
| `fail` | `20` |

1. `check --target text|svg|both (--case <id> | --input <file> | --suite smoke|all) [--out-dir <dir>] [--ortho]`
   - Defaults to `--target text` (zero-DOM).
   - Auto-enables `svg-ortho` rules for cases tagged `ortho`, declaring `svg-ortho` in `checks`, or containing `@param edgeType ortho`.
   - Runs `checkSvgTextLabelParity` when `--target both`.
2. `compare (--case <id> | --input <file> | --artifacts-dir <dir>) --out-dir <dir>`
   - Renders `--target both` (or reuses `--artifacts-dir`) and writes `comparison.html` and `ascii-preview.svg`.
3. `capture (--case <id> | --input <file>) --out-dir <dir> [--base-url <url>] [--viewport WIDTHxHEIGHT]`
   - Launches Playwright lazily to save `browser.png` and `dom.html`.

## Root Scripts

- `pnpm diagram:check` — runs `diagram-check check --target text --suite all`.
- `pnpm diagram:check:test` — runs `@pintora/diagram-check` Jest tests.

## Rules

- **SVG (`src/inspection/rules.ts`)**: `er` and `sequence` structure rules, plus orthogonal routing rules when `ortho` is enabled: `svg-ortho-non-orthogonal-segment` (`error`), `svg-ortho-edge-pierces-node` (`error`), `svg-ortho-collinear-overlap` (`warning`).
- **Text / Plan v2 (`src/inspection/rules/ascii-rules.ts`)**: checks both `unicode` and 7-bit `ascii` outputs, Plan v2 invariants (`plan-unintended-collinear-merge`, `plan-excessive-empty-slice`), and ER ASCII rules, with pinpoint `(x, y)` display-column crops.
- **Label parity (`src/inspection/label-parity.ts`)**: extracts domain labels from `diagramIR` and checks presence across SVG, Unicode, and ASCII outputs, plus malformed Unicode corners and non-ASCII diagram glyphs in ASCII output.
