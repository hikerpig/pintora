# Text Pipeline Simplification & 3-Tier Harness Feedback Loop — Spec

Status: Active execution spec.
Date: 2026-12-06
Branch: `feat-renderer-ascii-v3`

## 1. Problem Statement

Following the landing of `dual-target-text-architecture`, an architectural audit identified two remaining gaps:

1. **Cross-rank routing & residual duplication in core/diagrams**:
   - `routeSceneEdges` (`packages/pintora-diagrams/src/util/graph-scene/routing.ts:530`) currently passes `[]` for `interiorWaypoints`, causing multi-rank edges (`A -> C` across intermediate node `B`) to pierce through `B` instead of routing around obstacles.
   - `standalone.renderTo` (`packages/pintora-standalone/src/index.ts:125`) checks `options.renderer === 'ascii'` directly without falling back to `core.defaultRenderer`, missing global `'ascii'` configuration.
   - `TextCanvas.putLine` (`packages/pintora-core/src/util/text-canvas.ts:166`) allows a later dashed collinear segment to overwrite a solid segment.
   - ~270 lines of dead or duplicated helpers remain across `@pintora/core` (`parseAndDraw` vs `parseAndDrawText`), `util/text-diagram.ts` (`snapRouteEndpoints`, `drawRoute`), `util/graph-scene/` (duplicated bottom-up group expansion, `mapLayoutDirection`, repeated `maxWidth` warnings), `activity`/`gantt`/`mindmap` (`ascii.ts` pass-through shims), and `@pintora/renderer`.

2. **Disconnected & low-precision Agent Feedback Loop in `@pintora/harness`**:
   - `ascii-metrics.ts` (`packages/pintora-harness/src/inspection/ascii-metrics.ts:40`) duplicates a legacy regex `widthOf` instead of `@pintora/core`'s grapheme-aware `stringCellWidth`, and `ascii-rules.ts` falsely flags `round` / `sloped` boxes under `ascii-box-corner-mismatch`.
   - `label-parity.ts` (`packages/pintora-harness/src/inspection/label-parity.ts:20`) indexes `hasMalformedCorner` by UTF-16 code points rather than display columns (drifting on CJK rows), uses naive substring matching on 1–2 char labels, and omits `class` endpoint labels (`labelLeft`/`labelRight`), `component` `groupType`, and `activity` branch/arrow labels.
   - `run-case` / `summarize-case` only run the SVG pipeline; there is no fast zero-DOM CLI command for inner-loop text geometric checks, findings lack pinpoint `(x, y)` + local character crops, `review-case` lacks a serverless side-by-side SVG/Text preview, and `harness/cases/registry.json` only covers 3 of 8 diagram types (`er`, `sequence`, `class`).

---

## 2. Goals & Non-Goals

### Goals
- Fix multi-rank obstacle avoidance in `TextGraphBackend`, `defaultRenderer: 'ascii'` handling in `@pintora/standalone`, and solid-over-dashed line merging in `TextCanvas`.
- Deduplicate and remove ~250+ lines of dead shims and repeated helpers without altering public contracts.
- Establish a **3-Tier Agent Acceptance Feedback Loop** in `@pintora/harness` with pinpoint diagnostics (`cell`, `crop`, `ownerHint`), Plan v2 geometric invariant rules, full 8/8 diagram coverage in `harness/cases/registry.json`, and serverless side-by-side visual review packs.

### Non-Goals
- Rewriting legacy SVG `artist.ts` implementations (`sequence/artist.ts`, `class/artist.ts`, `er/artist.ts`, `dot/artist.ts`).
- Changing `sequence/text-artist.ts` single-column `|` activation rendering (intentionally kept per `docs/design/text-rendering.md`).
- Breaking existing `@pintora/harness` CLI contracts or unit-test mocks when `--target` is omitted.

---

## 3. Acceptance Criteria (`S-1` .. `S-8`)

- **S-1 (Obstacle-free multi-rank routing)**: In a 3-rank graph `A -> B -> C` plus `A -> C`, the `A -> C` route in `TextGraphBackend` detours around `B` with zero line cells piercing `B`'s interior or opposite borders.
- **S-2 (Core & Standalone edge fixes)**: `standalone.renderTo(code, { container })` uses the zero-DOM `renderToText` path when `configApi.getConfig().core.defaultRenderer === 'ascii'`; `TextCanvas.putLine` preserves `'solid'` stroke when merged with a collinear `'dashed'` stroke; `parseAndDrawText` owns the single centralized `maxWidth` exceeded warning.
- **S-3 (Dead code & structural deduplication)**: Unused `snapSourceEndpoint`, `snapTargetEndpoint`, `snapRouteEndpoints`, and `drawRoute` are removed from `util/text-diagram.ts`; `activity`, `gantt`, and `mindmap` consolidate `ascii.ts` + `ascii/text-plan.ts` into `text-artist.ts`; `util/graph-scene/` uses one shared `expandGroupsBottomUp` (including `childNotes`) and one `normalizeGraphDirection`.
- **S-4 (Grapheme-accurate Plan v2 harness metrics & rules)**: `ascii-metrics.ts` and `label-parity.ts` use `@pintora/core`'s `stringCellWidth` / `splitGraphemes` and display-column indexing; `round` and `sloped` boxes pass corner checks without false positives; new Plan v2 rules (`plan-box-overlap`, `plan-edge-pierces-box`, `plan-marker-clobbered`, `ascii-charset-leak`) emit `HarnessFinding`s enriched with `cell`, 7×5 `crop`, and `ownerHint`.
- **S-5 (Upgraded `checkSvgTextLabelParity`)**: Extracts `class` `labelLeft`/`labelRight`, `component` `groupType`, and `activity` branch/loop/arrow labels, and uses token-boundary matching for short ($\le 2$ char) ASCII alphanumeric labels.
- **S-6 (3-Tier Harness CLI & Serverless Side-by-Side Pack)**:
  - Tier 1: `pintora-harness check-text` (`--case` | `--input` | `--suite smoke|all`) runs pure zero-DOM dual-charset + Plan v2 geometric checks with pinpoint findings.
  - Tier 2: `run-case` / `run-suite` support `--target svg | text | both` (default `'svg'` for backward compatibility; `'both'` runs SVG + Text + Label Parity and folds `ascii_findings` & `parity` into `summary.json`).
  - Tier 3: `review-case --adapter side-by-side-pack` (and `manual-review-pack` when both `render.svg` and `render.txt` exist) generates `ascii-preview.svg` and a self-contained `comparison.html` without requiring a running preview server.
- **S-7 (8/8 Diagram Registry Coverage)**: `harness/cases/registry.json` includes cases for all 8 diagram types (`er`, `sequence`, `class`, `component`, `dot`, `activity`, `mindmap`, `gantt`), and `pintora-harness check-text --suite all` exits `0`.
- **S-8 (Green Workspace Gate)**: `pnpm compile`, `pnpm test`, `pnpm --filter @pintora/harness test`, and `pnpm ai:lint` all pass with zero unreviewed snapshot changes.
