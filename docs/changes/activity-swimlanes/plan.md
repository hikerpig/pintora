# Activity Diagram Swimlanes — Plan

Status: Active
Date: 2026-12-20

## Phases (Completed)

1. **Grammar & IR** — `PIPE` token, `swimlaneStatement`, `Swimlane`, `Step.laneId`, lane stack save/restore.
2. **Theme Config** — swimlane theme tokens in `activity/config.ts`.
3. **Shared Track-Locked Layout** — `swimlane-layout.ts`.
4. **Dual Renderers** — SVG (`artist.ts`) & zero-DOM ASCII (`text-artist.ts`).
5. **Initial Tests & Verification** — parser, SVG, ASCII, theme config, `activity.swimlanes-01`.

## Follow-Up Phases (Active)

6. **Visual `group` / `partition` Framing Across Lanes** — compute `SwimlaneGroupFrame` bounds across member nodes and render in SVG + ASCII.
7. **Dense Edge-Label Nudging** — deterministic obstacle-aware label placement in `swimlane-layout.ts` (SVG + ASCII).
8. **`LR` Horizontal Swimlanes** — `layoutDirection: 'TB' | 'LR'` config + axis transposition in `swimlane-layout.ts` + SVG/ASCII rendering.
9. **`lane × phase` 2D Grid** — `== Phase Name ==` grammar, independent `currentPhaseId` stack, phase theme tokens, 2D band layout in `TB` and `LR`, SVG/ASCII rendering, tests, and `diagram-check` cases.

## Verification Commands

```bash
pnpm --filter @pintora/diagrams gen-parser
pnpm compile
pnpm test
pnpm diagram:check:test
pnpm diagram:check
pnpm ai:lint
```
