---
name: add-new-diagram
description: Use when adding a new diagram type to Pintora. Covers parser, artist, config, registration, snapshot tests, and user docs.
triggers: "add diagram, new diagram type, register diagram, parser artist config"
---

# Add a New Diagram Type

## Preconditions

- `pnpm install` succeeds locally and the workspace builds.
- You have read:
  - `packages/pintora-diagrams/AGENTS.md`
  - `.ai/docs/patterns/diagram-three-piece.md`

## Steps

### 1. Create the directory

```bash
mkdir -p packages/pintora-diagrams/src/<type>
```

### 2. Write the grammar

Create `packages/pintora-diagrams/src/<type>/parser.ne`. Use `packages/pintora-diagrams/src/sequence/parser.ne` as a reference.

### 3. Compile the grammar

```bash
pnpm --filter @pintora/diagrams gen-parser
```

This produces `parser.ts` alongside `parser.ne`. Commit both.

### 4. Write the graphic artist and text artist

Create `packages/pintora-diagrams/src/<type>/artist.ts`. Use `packages/pintora-diagrams/src/mindmap/artist.ts` as a minimal reference or `packages/pintora-diagrams/src/sequence/artist.ts` as a full-featured one.

Rules:

- Read colors from `getConfig().themeConfig`. Never hard-code hex values.
- Emit relative coordinates. Avoid baked-in pixel offsets.

Create `packages/pintora-diagrams/src/<type>/text-artist.ts` implementing `IDiagramTextArtist<IR, Conf>` (100% zero-DOM, emitting `TextDiagramPlan` v2 ops):

- For node-edge graph diagrams, map `DiagramIR` to `GraphScene` and compile with `compileGraphSceneToTextPlan` from `packages/pintora-diagrams/src/util/graph-scene/`.
- Use `stringCellWidth` from `@pintora/core` and map diagram enums exhaustively via `Record<EnumType, TargetType>`.
- See `.ai/docs/ascii-text-plan-authoring.md` for full v2 plan rules.

### 5. Write the config

Create `packages/pintora-diagrams/src/<type>/config.ts` exporting `DEFAULT_CONFIG`, `configKey`, and the config type. If new theme tokens are introduced, also update `packages/pintora-core/src/themes/default.ts` and any other theme variants.

### 6. Register the diagram

Create `packages/pintora-diagrams/src/<type>/index.ts`:

```typescript
import { IDiagram } from '@pintora/core'
import parser from './parser'
import artist from './artist'
import textArtist from './text-artist'
import { configKey } from './config'

export const myDiagram: IDiagram = {
  pattern: /^\s*myDiagram/,
  parser,
  artist,
  textArtist,
  configKey,
  clear() {
    // reset db state
  },
}
```

Re-export from `packages/pintora-diagrams/src/index.ts` (and from `packages/pintora-standalone/src/index.ts` if standalone needs to ship it).

### 7. Add snapshot and zero-DOM text-artist tests

Create `packages/pintora-diagrams/src/<type>/__tests__/<type>-artist.spec.ts` for graphic snapshots and `packages/pintora-diagrams/src/<type>/__tests__/<type>-text-artist.spec.ts` (with `/** @jest-environment node */`) verifying `renderToText` in both `'unicode'` and `'ascii'` charsets without DOM.

Run the suite:

```bash
pnpm --filter @pintora/diagrams test -- <type>
```

Review the generated snapshot manually before committing it.

### 8. Add user documentation

Create `website/docs/diagrams/<type>.mdx` following the structure of `website/docs/diagrams/sequence-diagram.mdx`. Add a note at the top linking back to this skill for contributors.

### 9. Verify in the live editor

```bash
pnpm demo:dev
```

Open the demo, pick the new diagram type, and confirm it renders.

## Done criteria

- `pnpm --filter @pintora/diagrams test` passes and snapshots are committed after manual review.
- `pnpm compile` succeeds for all packages.
- `pnpm ai:lint` reports no new warnings.
- Live editor renders the new diagram.

## Common pitfalls

- Forgetting to rebuild grammar after editing `parser.ne` — symptoms are stale parser errors.
- Hard-coding theme colors — breaks dark mode.
- Skipping the standalone re-export — the diagram works in tests but not in the standalone bundle.
- Adding a config field without updating other themes — the field is `undefined` outside the default theme.
