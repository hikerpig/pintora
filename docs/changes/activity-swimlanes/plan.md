# Activity Diagram Swimlanes — Plan

Status: Active
Date: 2026-12-20

## Phases

1. **Grammar & IR**
   - Update `packages/pintora-diagrams/src/activity/parser/activityDiagram.ne` with `PIPE` token and `swimlaneStatement`.
   - Rebuild parser via `pnpm --filter @pintora/diagrams gen-parser`.
   - Update `packages/pintora-diagrams/src/activity/db.ts` with `Swimlane`, `Step.laneId`, `swimlanes` on IR, first-color-wins registration, and control-flow lane stack save/restore.
2. **Theme Config**
   - Add `swimlaneBorderColor`, `swimlaneHeaderBackground`, `swimlaneTitleColor`, `swimlaneBackground`, `swimlaneMinWidth`, `swimlaneWidth` to `packages/pintora-diagrams/src/activity/config.ts`.
3. **Shared Track-Locked Layout**
   - Create `packages/pintora-diagrams/src/activity/swimlane-layout.ts` implementing zero-DOM lane tracking, sub-column allocation, monotonic rows, fork bars, while/repeat outer channels, and orthogonal channel-track routing.
4. **Dual Renderers**
   - Wire swimlane SVG rendering into `packages/pintora-diagrams/src/activity/artist.ts`.
   - Wire swimlane ASCII rendering into `packages/pintora-diagrams/src/activity/text-artist.ts`.
5. **Tests & Verification**
   - Parser/IR tests in `packages/pintora-diagrams/src/activity/__tests__/activity-parser.spec.js`.
   - SVG tests in `packages/pintora-diagrams/src/activity/__tests__/activity-artist.spec.ts`.
   - Zero-DOM ASCII tests in `packages/pintora-diagrams/src/activity/__tests__/activity-text-artist.spec.ts`.
   - Theme config tests in `packages/pintora-diagrams/src/__tests__/theme-config.spec.ts`.
   - Add `tools/diagram-check/cases/activity/swimlanes-01.pintora` and register in `tools/diagram-check/cases/registry.json`.
   - Run full verification suite and inspect any snapshot diffs manually.

## Verification Commands

```bash
pnpm --filter @pintora/diagrams gen-parser
pnpm compile
pnpm test
pnpm diagram:check:test
pnpm diagram:check
pnpm ai:lint
```
