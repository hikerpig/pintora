# @pintora/diagrams — Agent Notes

**Role:** All diagram implementations. Each diagram type is the parser + artist + config + index four-file convention.

## Entry points

- `src/index.ts` — registers every diagram with `@pintora/core`.
- Per-diagram entry: `src/<type>/index.ts`.

## Internal layout

| Path             | Responsibility                               |
| ---------------- | -------------------------------------------- |
| `src/sequence/`  | Sequence diagram                             |
| `src/er/`        | Entity-relationship diagram                  |
| `src/component/` | Component diagram                            |
| `src/activity/`  | Activity diagram                             |
| `src/mindmap/`   | Mind map                                     |
| `src/gantt/`     | Gantt diagram                                |
| `src/dot/`       | DOT diagram                                  |
| `src/class/`     | Class diagram                                |
| `src/util/`      | Cross-diagram helpers (`graph-layout/` pure SVG layout & Manhattan router, `graph-scene/` text backend, text, shape). |
| `src/__tests__/` | Integration snapshot tests.                  |

## ASCII / Plain-Text Plans

Each diagram registers a zero-DOM `textArtist` (`src/<type>/text-artist.ts`) emitting `TextDiagramPlan` v2 ops. Follow [`../../docs/guide/ascii-text-plan-authoring.md`](../../docs/guide/ascii-text-plan-authoring.md):
- Graph-family diagrams (`class`, `er`, `component`, `dot`) compile through `src/util/graph-scene/` (`GraphScene` -> `compileGraphSceneToTextPlan`).
- Use `stringCellWidth` from `@pintora/core` instead of duplicating width helpers.

## Conventions (the diagram triple)

- `parser.ts` — nearley artifact compiled from `parser.ne`. Rebuild via `pnpm --filter @pintora/diagrams gen-parser` after grammar edits.
- `artist.ts` — translate parser AST into a Mark tree; layout happens here.
- `config.ts` — default config and `configKey`.
- `index.ts` — calls `pintora.registerDiagram(name, { parser, artist, configKey })`.

See [`docs/patterns/diagram-three-piece.md`](../../docs/patterns/diagram-three-piece.md) for the full pattern.

## Depends on

- `@pintora/core` — registry, theme, config.
- D3 (layout), jsdom (test environment).

## Tested how

- jsdom environment (D3 requires DOM).
- Snapshot tests in `src/__tests__/<type>.spec.ts`.
- Snapshot diffs always require human review.
- After editing layout, routing, or `text-artist.ts`, run `pnpm compile && pnpm diagram:check` (zero-DOM text invariants across all 8 diagrams) and `pnpm diagram:check:test` (includes SVG ortho + label parity). For visual SVG-vs-Text inspection, run `node tools/diagram-check/bin/diagram-check compare --case <id> --out-dir /tmp/cmp`. See [`../../tools/diagram-check/README.md`](../../tools/diagram-check/README.md).

## Gotchas

- Adding a diagram has many steps; follow [`.ai/skills/add-new-diagram/SKILL.md`](../../.ai/skills/add-new-diagram/SKILL.md).
- After grammar edits, rebuild before running tests or the parser is stale.
- Use relative coordinates in Marks; do not hard-code pixels.
- Read colors from `getConfig().themeConfig`; do not hard-code.
