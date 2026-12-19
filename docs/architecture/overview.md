# Architecture Overview

## Dual-Target Data Flow

```text
text (DSL)
   │  parser (nearley)
   ▼
DiagramIR / Shared Topology / SemanticModel
   ├────────────────────────────────────┬──────────────────────────────────┐
   ▼ (Graphic target)                   ▼ (Text target — 100% zero DOM)
GraphicArtist.draw()                 TextArtist.drawText()
   │                                    │
   ▼                                    ▼
GraphicsIR (Mark tree)               TextDiagramPlan v2
   │                                    │
   ▼                                    ▼
SvgRenderer / CanvasRenderer         renderTextDiagramPlan(plan, { charset })
   │                                    ├─► renderToText() / @pintora/cli .txt
   ▼                                    └─► AsciiRenderer (<pre>)
SVG / Canvas / PNG
```

## Package Graph

- `@pintora/core` — interfaces (`IDiagram`, `IDiagramArtist`, `IDiagramTextArtist`), theme, config, diagram registry, grapheme cell-width metrics, `TextCanvas`, `renderTextDiagramPlan`, `parseAndDraw`, `parseAndDrawText`, and `renderToText`.
- `@pintora/diagrams` — depends on core; registers all 8 diagram types (`sequence`, `er`, `component`, `activity`, `mindmap`, `gantt`, `dot`, `class`) with both graphic `artist` and zero-DOM `textArtist`, shared pure-data SVG graph layout (`GraphLayoutSolver` + `layoutSolverRegistry` + continuous `ManhattanRouter`), and zero-DOM `GraphScene` / `TextGraphBackend`.
- `@pintora/renderer` — consumes `GraphicsIR` for SVG/Canvas and mounts plain-text output via `AsciiRenderer` / `mountAsciiText`.
- `@pintora/standalone` — aggregates core, diagrams, and renderer; routes `renderTo({ renderer: 'ascii' })` directly through `renderToText`.
- `@pintora/cli` — Node command-line wrapper supporting PNG, JPEG, SVG, and zero-DOM `.txt` (`--charset unicode|ascii`).
- `@pintora/target-wintercg` — WinterCG-compatible build target.
- `@pintora/diagram-check` (`tools/diagram-check`), `development-kit`, and `test-shared` — internal diagram inspection/parity tool and tooling.

## Key Extension Points

- `diagramRegistry.registerDiagram(name, { pattern, parser, artist, textArtist, configKey, clear })` — add a new diagram.
- `layoutSolverRegistry` (`packages/pintora-diagrams/src/util/graph-layout/`) — register or select pure-data `GraphLayoutSolver` implementations (default `'dagre'` + continuous `ManhattanRouter` for `edgeType: 'ortho'`).
- `getConfig().themeConfig` — read theme tokens (do not hard-code colors).
- `getConfig().core.textRenderer` — global plain-text charset (`'unicode' | 'ascii'`) and optional `maxWidth`.
- Mark and `TextDiagramPlan` types — see `packages/pintora-core/src/types/graphics.ts`.

## See Also

- [ASCII / Plain-Text Plan Authoring](../guide/ascii-text-plan-authoring.md)
- [Three-piece diagram pattern](../patterns/diagram-three-piece.md)
- [Glossary](../glossary.md)
