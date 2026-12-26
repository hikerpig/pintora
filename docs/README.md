# Pintora Engineering Documentation

Status: Single index for all Pintora engineering documentation (shared by humans and AI agents).

Date: 2026-12-06

## Entry Points & Directory Contract

- [Documentation Discipline](guide/documentation-discipline.md): Fact layering, execution-spec to living-design promotion rules, verification standards, and review gates.
- [Architecture Overview](architecture/overview.md) · [Glossary](glossary.md) · [Three-Piece Diagram Pattern](patterns/diagram-three-piece.md)
- [Agent Map](../AGENTS.md): Repo quick-facts and routing for coding agents.
- [change-delivery skill](../.ai/skills/change-delivery/SKILL.md): Workflow for Execution Spec -> Phased Implementation & CR -> Design Promotion & Archival.
- [add-new-diagram skill](../.ai/skills/add-new-diagram/SKILL.md): End-to-end steps for adding a new diagram type (parser + artist + textArtist + config).

| Location | What belongs here | What does NOT belong here |
| :--- | :--- | :--- |
| `docs/README.md` | Single engineering index and directory contract | Detailed topic rules |
| `docs/architecture/`, `docs/patterns/`, `docs/glossary.md` | Cross-package architecture, reusable patterns, and domain terminology | Ephemeral change plans |
| `docs/design/<topic>.md` | **Living Designs (Engineering Contracts)**: current architecture, invariants, and verification entry points (topic-named, no dates or sequence numbers) | Progress logs, phase checklists, superseded proposals |
| `docs/adr/NNNN-<topic>.md` | Major architectural decisions (ADRs) requiring chronological trade-off history | Routine implementation choices |
| `docs/guide/` | Maintenance discipline, authoring guides, troubleshooting, and workflows | Feature-specific engineering contracts |
| `docs/research/` | Architectural comparisons, ecosystem surveys, and forward-looking roadmaps | Normative current-behavior contracts |
| `docs/changes/<slug>/` & `docs/changes/README.md` | Active execution specs, candidate designs, implementation plans, and change ledger | Routine bug-fix notes, scattered parallel plans |
| `docs/changes/archive/<slug>/` | Completed change artifacts and Delivery & Closure records | Authoritative current-behavior prose |
| `docs/archive/` | Superseded historical designs and retrospectives (with superseding link at top) | Authoritative rules alongside current designs |
| `.ai/skills/` | Imperative agent skill recipes (`SKILL.md`), symlinked to tool dirs via `pnpm ai:link` | Engineering documentation |
| `website/docs/` | External user-facing DSL syntax and usage documentation | Internal architecture and change history |

Create optional subdirectories only when they have real content, and register them in this index.

---

## Living Designs

- [Pure-Data Graph Layout Contract & SVG Manhattan Orthogonal Routing](design/graph-layout-and-manhattan-routing.md): `Mark`-free `GraphLayoutSolver` + `layoutSolverRegistry`, continuous Hanan-grid A* + 1D interval track-nudging `ManhattanRouter`, rounded `getPointsOrthoPath` (`orthoCornerRadius`), 4/4 graph SVG migration (`er`, `class` + SVG `namespace` frames, `component`, `dot`), and `@pintora/diagram-check` SVG orthogonal rules.
- [Dual-Target Text Rendering Architecture & Pipeline](design/text-rendering.md) · [ADR-0001](adr/0001-dual-target-text-compilation.md) · [Authoring Guide](guide/ascii-text-plan-authoring.md): Decoupled zero-DOM Graphic and Text compilation pipelines, `TextDiagramPlan` v2, `GraphScene -> TextGraphBackend` 6-stage pipeline, `SequenceSemanticModel` pure grid solver, 8/8 diagram coverage, CLI `.txt`, and `@pintora/diagram-check` label parity.
- [Diagram Check Tool Design](design/diagram-check.md): Internal `tools/diagram-check` (`@pintora/diagram-check`) tool with 3 commands (`check`, `compare`, `capture`), zero-DOM Plan v2 invariants, SVG Manhattan orthogonal rules, pinpoint `(x, y)` display-column crops, boundary-aware label parity, and side-by-side HTML comparison packs.
- [Activity Diagram Swimlanes & 2D Lane × Phase Grid](design/activity-swimlanes.md): Imperative `|Lane|` and orthogonal `== Phase ==` syntax, independent DB scoping stacks, shared zero-DOM track-locked layout (sub-columns, channel-track routing, group framing, deterministic label nudging, `TB`/`LR` transposition), dual SVG/Canvas/ASCII pipelines, and theme tokens.

`design/` files are named and maintained by topic without dates or sequence numbers; related topics cross-reference each other via links.

---

## Changes & Archives

- [Change Ledger & Archive Index](changes/README.md)
- Active: *(none)*
- Historical change artifacts (`docs/changes/archive/`) are preserved on branch `feat-renderer-ascii-v3` rather than kept on `master`.

---

## Research & Surveys

- [Diagram Graph Abstraction, ASCII Rendering & Manhattan Layout Survey](research/diagram-layout-and-ascii-landscape.md)

---

## Architecture Decision Records (ADRs)

- [ADR Index](adr/README.md)
- [ADR-0001: Dual-Target Text Compilation Architecture](adr/0001-dual-target-text-compilation.md)

---

## Guides

- [Documentation Discipline & Review Gates](guide/documentation-discipline.md)
- [ASCII / Plain-Text Plan Authoring (`TextDiagramPlan` v2)](guide/ascii-text-plan-authoring.md)

---

## Historical Archive (Superseded)

The following documents are preserved for historical context only and do not describe current behavior:

- [2026-02-13 Early ASCII Renderer Exploration](archive/2026-02-13-ascii-renderer.md) (superseded by [Dual-Target Text Rendering Architecture & Pipeline](design/text-rendering.md))
- [2026-04-19 Sequence ASCII Renderer Design (Pixel Snapshot)](archive/2026-04-19-sequence-ascii-renderer-design.md) (superseded by [Dual-Target Text Rendering Architecture & Pipeline](design/text-rendering.md))
- [2026-05-10 TextDiagramPlan v1 Boundary Design](archive/2026-05-10-ascii-text-plan-boundary-design.md) (superseded by [Dual-Target Text Rendering Architecture & Pipeline](design/text-rendering.md))
- [2026-05-10 ASCII Harness Metrics Design](archive/2026-05-10-ascii-harness-metrics.md) (superseded by [Diagram Check Tool Design](design/diagram-check.md))
- [2026-05-23 Class ASCII Render & Shared Layout Design](archive/2026-05-23-class-diagram-ascii-render-design.md) · [Shared Layout](archive/2026-05-23-class-diagram-shared-layout-design.md) (superseded by `GraphScene -> TextGraphBackend`)
- [2026-05-23 DOT ASCII Renderer Design](archive/2026-05-23-dot-diagram-ascii-renderer-design.md) (superseded by [Dual-Target Text Rendering Architecture & Pipeline](design/text-rendering.md))
