# Change Ledger & Archive Index

Status: Single index for active and archived engineering changes.

Date: 2026-12-06

## Active Changes

| Change | Status | Branch | Open Scope | Long-Term Doc Targets | Artifacts |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `activity-swimlanes` | Active (Phases 1–5) | `feat/activity-swimlane` | Activity swimlane grammar, IR, track-locked layout, SVG & ASCII renderers, theme config, tests | `docs/design/activity-swimlanes.md` | [spec](activity-swimlanes/spec.md) · [design](activity-swimlanes/design.md) · [plan](activity-swimlanes/plan.md) |

## Archived Changes

Detailed execution specs, candidate designs, and plans are preserved on branch `feat-renderer-ascii-v3` (`docs/changes/archive/<slug>/`).

| Change | Status | Completed | Promoted Living Docs |
| :--- | :--- | :--- | :--- |
| `svg-manhattan-layout` | Completed (`S-1`..`S-8` + full gate) | 2026-12-14 | [Graph Layout & SVG Manhattan Routing](../design/graph-layout-and-manhattan-routing.md) · [Dual-Target Text Rendering](../design/text-rendering.md) · [Diagram Check Tool](../design/diagram-check.md) |
| `text-renderer-expressiveness` | Completed (Phases 1–4 + full gate) | 2026-12-07 | [Dual-Target Text Rendering](../design/text-rendering.md) · [Plan Authoring Guide](../guide/ascii-text-plan-authoring.md) |
| `text-simplification-and-harness-loop` | Completed (Phases 1–3 + CR approved) | 2026-12-06 | [Dual-Target Text Rendering](../design/text-rendering.md) · [Diagram Check Tool](../design/diagram-check.md) |
| `dual-target-text-architecture` | Completed (4 Phases + CR approved) | 2026-12-06 | [Dual-Target Text Rendering Architecture & Pipeline](../design/text-rendering.md) · [ADR-0001](../adr/0001-dual-target-text-compilation.md) |
