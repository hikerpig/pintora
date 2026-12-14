# Change Ledger & Archive Index

Status: Single index for active and archived engineering changes.

Date: 2026-12-06

## Active Changes

| Change | Status | Branch | Open Scope | Long-Term Doc Targets | Artifacts |
| :--- | :--- | :--- | :--- | :--- | :--- |
| *(none)* | — | — | — | — | — |

## Archived Changes

| Change | Status | Completed | Commit Range | Promoted Living Docs | Archived Artifacts |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `svg-manhattan-layout` | Completed (`S-1`..`S-8` + full gate) | 2026-12-14 | Working tree | [Graph Layout & SVG Manhattan Routing](../design/graph-layout-and-manhattan-routing.md) · [Dual-Target Text Rendering](../design/text-rendering.md) · [Pintora Harness Design](../design/pintora-harness.md) | [spec.md](archive/svg-manhattan-layout/spec.md) · [design.md](archive/svg-manhattan-layout/design.md) · [plan.md](archive/svg-manhattan-layout/plan.md) |
| `text-renderer-expressiveness` | Completed (Phases 1–4 + full gate) | 2026-12-07 | Working tree above `5cb9ce80` (`feat-renderer-ascii-v3`) | [Dual-Target Text Rendering](../design/text-rendering.md) · [Plan Authoring Guide](../guide/ascii-text-plan-authoring.md) | [spec.md](archive/text-renderer-expressiveness/spec.md) · [design.md](archive/text-renderer-expressiveness/design.md) · [plan.md](archive/text-renderer-expressiveness/plan.md) |
| `text-simplification-and-harness-loop` | Completed (Phases 1–3 + CR approved) | 2026-12-06 | Working tree above `a792acf1` (`feat-renderer-ascii-v3`) | [Dual-Target Text Rendering](../design/text-rendering.md) · [Pintora Harness Design](../design/pintora-harness.md) | [spec.md](archive/text-simplification-and-harness-loop/spec.md) · [design.md](archive/text-simplification-and-harness-loop/design.md) · [plan.md](archive/text-simplification-and-harness-loop/plan.md) |
| `dual-target-text-architecture` | Completed (4 Phases + CR approved) | 2026-12-06 | `466b2aa9..9ea6334c` (branch `feat-renderer-ascii-v3`) | [Dual-Target Text Rendering Architecture & Pipeline](../design/text-rendering.md) · [ADR-0001](../adr/0001-dual-target-text-compilation.md) | [design.md](archive/dual-target-text-architecture/design.md) · [text-graph-backend](archive/dual-target-text-architecture/text-graph-backend-pipeline-design.md) · [sequence-semantic](archive/dual-target-text-architecture/sequence-semantic-and-grid-layout-design.md) |
