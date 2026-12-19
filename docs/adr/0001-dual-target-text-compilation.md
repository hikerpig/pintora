# ADR-0001: Dual-Target Graphic and Text Compilation with Shared GraphScene

**Status:** Accepted
**Date:** 2026-12-05

## Context

Pintora supports both continuous vector rendering (`svg`, `canvas`) and discrete character-grid rendering (`ascii` / Unicode box-drawing).

Two earlier iterations exposed opposing failure modes:
1. **Geometry recovery from `GraphicsIR`** (`Mark` sampling + renderer-side `normalize-ops`): quantizing floating-point pixel coordinates into integer character cells destroyed alignment, turning the renderer into an $O(n^2)$ collision-repair pass.
2. **Sidecar plan generation inside `IDiagramArtist.draw()`** (`GraphicsIR.rendererData.ascii.plan`, see `packages/pintora-core/src/types/graphics.ts:65`):
   - Every SVG/Canvas render unconditionally executed ASCII layout (often running Dagre a second time) and discarded the plan.
   - Every text render had to initialize DOM/Canvas font measurement (`packages/pintora-core/src/util/text-metric.ts:60`) and build the full SVG `Mark` tree before `AsciiRenderer` discarded `GraphicsIR.mark`.
   - Because `TextDiagramPlan` v1 lacked box-interior clearing, dividers, and directional endpoint markers, each diagram duplicated ~500 lines of post-Dagre grid routing, gap compaction, and raw Unicode glyph placement.

## Decision

Split graphic compilation (`GraphicArtist` -> `GraphicsIR`) and character-grid compilation (`TextArtist` -> `TextDiagramPlan` v2) into separate, on-demand target pipelines registered on `IDiagram`, sharing `DiagramIR -> Topology` / `SemanticModel` normalization upstream while unifying graph-family text compilation through a shared `GraphScene -> TextGraphBackend`.

Specifically:
1. **On-demand target dispatch & zero-DOM text runtime**: `@pintora/core` owns grapheme-aware `stringCellWidth`, `TextDiagramPlan` v2, `renderTextDiagramPlan` (supporting `charset: 'unicode' | 'ascii'`), `parseAndDrawText`, and `renderToText`. `GraphicsIR.rendererData` is removed.
2. **Asymmetric `GraphScene` boundary**: Node-edge diagrams (`class`, `er`, `component`, `dot`) share pure-data `Topology` extraction across Graphic and Text targets, while their `TextArtist`s lower into a cross-diagram text scene (`GraphScene -> TextGraphBackend`) that owns cell measurement (including multi-edge port sizing), pre-layout Note envelopes, Dagre solving, orthogonal routing, and pure empty-slice strip removal. Existing SVG `artist.ts` implementations retain their current `Mark` builders to preserve historical SVG visual behavior and snapshots.
3. **Pure `SemanticModel` for non-Dagre text diagrams**: `sequence`, `gantt`, `activity` (structured block-tree), and `mindmap` use DOM-free semantic/AST models (eliminating pixel-projected `sequence` snapshots) and project to `TextDiagramPlan` v2 without forcing structured control flow into Dagre.
4. **Closed renderer-owned glyph vocabulary**: Structural frames, dividers, and endpoint markers are represented as typed `TextDiagramPlan` v2 fields; `TextEndpointMarker` is frozen at geometric/UML and crow's-foot primitives so future diagrams compose existing markers rather than adding diagram-specific enums to `@pintora/core`. Diagrams do not emit raw box-drawing or marker characters inside `text` ops.

## Consequences

- **Positive**: SVG/Canvas renders pay zero text-layout overhead; CLI, Node, Edge/WinterCG, and AI agent callers get synchronous, zero-DOM `renderToText()` without JSDOM or `@antv/g-*`.
- **Positive**: Graph-family diagrams shrink from ~500–650 lines of per-diagram ASCII layout code to ~100–150 lines of declarative `GraphScene` mapping, with unified bug fixes for endpoint approach, 2-cell markers, Note collisions, and CJK cell widths.
- **Positive**: Native support for both Unicode box-drawing (`unicode`) and pure 7-bit ASCII (`ascii`) output.
- **Trade-off accepted**: Existing SVG `artist.ts` files for legacy graph diagrams are not rewritten onto `GraphScene` immediately; parity between Graphic and Text targets is enforced via TypeScript exhaustive mappings and `@pintora/diagram-check` label-parity assertions.

## Alternatives considered

- **Recovering text from `GraphicsIR.mark`** — rejected because continuous pixel proportions and Bezier paths cannot be losslessly quantized into discrete character cells.
- **Keeping `GraphicsIR.rendererData.ascii.plan` inside `artist.draw()`** — rejected due to unconditional dual-layout CPU cost, forced DOM/Canvas dependency for plain-text output, and snapshot pollution.
- **Separating `@pintora/diagrams/text` into an opt-in subpackage** — deferred because shared `TextGraphBackend` keeps minified text-artist code small (~20 KB) while cohesive registration avoids empty-output footguns when switching `renderer: 'ascii'`.
- **Rewriting all legacy SVG artists onto `GraphScene` immediately** — rejected for phase 1 due to high snapshot churn risk on mature SVG diagrams (`er` zebra tables, `class` custom member typography).
