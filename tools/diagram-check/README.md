# `@pintora/diagram-check`

Internal diagram verification tool for Pintora. Validates rendered text (`unicode`/`ascii` + `TextDiagramPlan` v2 invariants), SVG structure and Manhattan orthogonal routing rules, label parity between SVG and text outputs, and generates side-by-side HTML comparisons.

Not published to npm (`private: true`). Fixture cases live alongside the tool under [`cases/`](./cases/).

## When to Run

- **After editing `text-artist.ts`, `graph-scene/`, or `TextPlanRenderer`**: run `pnpm compile && pnpm diagram:check` (fast zero-DOM invariant gate across all 25 cases).
- **After editing SVG layout, `manhattan-router.ts`, or `ortho` routing**: run `pnpm diagram:check:test` (validates `svg-ortho` rules and SVG-vs-Text label parity).
- **When debugging a layout or label issue visually**: run `compare` to inspect `comparison.html` with pinpoint `(x, y)` cell crops, or `capture` against a running demo preview server.

## Commands

All commands print one JSON line to stdout.

| Status       | Exit code |
| ------------ | --------- |
| `ok`         | `0`       |
| `suspicious` | `10`      |
| `fail`       | `20`      |

### `check`

Inspect text (default, zero-DOM), SVG, or both targets (including SVG ↔ text label parity):

```bash
pnpm diagram:check                                                            # zero-DOM text check on all 25 cases
node tools/diagram-check/bin/diagram-check check --suite smoke
node tools/diagram-check/bin/diagram-check check --target both --case er.ortho-crowfoot-stubs-01 --out-dir /tmp/dc
node tools/diagram-check/bin/diagram-check check --target svg --input path/to/diagram.pintora
```

Options: `--target text|svg|both` (default `text`), `--case <id>`, `--input <file>`, `--suite smoke|all`, `--out-dir <dir>`, `--ortho`.

### `compare`

Generate a self-contained `comparison.html` (side-by-side SVG, ASCII preview SVG, raw text, and findings table with cell coordinates and crops):

```bash
node tools/diagram-check/bin/diagram-check compare --case er.ortho-crowfoot-stubs-01 --out-dir /tmp/cmp
node tools/diagram-check/bin/diagram-check compare --artifacts-dir /tmp/dc --out-dir /tmp/cmp
```

### `capture`

Optional Playwright browser capture against a running demo preview server (`playwright` is an `optionalDependency` loaded lazily only by this command):

```bash
node tools/diagram-check/bin/diagram-check capture --case er.relationship-spacing-01 --out-dir /tmp/cap --viewport 1280x720
```

## Root Scripts

- `pnpm diagram:check` — run zero-DOM text check across all registered cases (`--suite all`, requires prior `pnpm compile`)
- `pnpm diagram:check:test` — run `@pintora/diagram-check` Jest unit & integration tests
