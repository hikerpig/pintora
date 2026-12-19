# Pintora — Agent Map

Pintora is a TypeScript text-to-diagram library for browser and Node. The repo is a monorepo managed with pnpm workspaces and Turbo.

## Where to look

| Task                                               | Go to                                                                        |
| -------------------------------------------------- | ---------------------------------------------------------------------------- |
| Edit code inside a package                         | `packages/<pkg>/AGENTS.md`                                                   |
| Engineering docs, designs, architecture, glossary  | [`docs/README.md`](docs/README.md)                                           |
| Documentation & spec-to-design workflow            | [`.ai/skills/change-delivery/SKILL.md`](.ai/skills/change-delivery/SKILL.md) |
| Add a new diagram type (parser + artist + config)  | [`.ai/skills/add-new-diagram/SKILL.md`](.ai/skills/add-new-diagram/SKILL.md) |
| Author ASCII `TextDiagramPlan` output              | [`docs/guide/ascii-text-plan-authoring.md`](docs/guide/ascii-text-plan-authoring.md) |
| Check diagram text/SVG structure, parity, compare  | [`tools/diagram-check/README.md`](tools/diagram-check/README.md) · [`docs/design/diagram-check.md`](docs/design/diagram-check.md) |
| Why a past decision was made                       | [`docs/adr/README.md`](docs/adr/README.md)                                   |
| User-facing documentation                          | `website/docs/`                                                              |

## Repo quick-facts

- 8 packages: `pintora-core` (registry + theme + config), `pintora-diagrams` (diagram implementations), `pintora-renderer`, `pintora-standalone`, `pintora-cli`, `pintora-target-wintercg`, `development-kit`, `test-shared`.
- Internal tool: `tools/diagram-check` (`@pintora/diagram-check`, `private: true`) for zero-DOM text checks, SVG/ortho inspection, label parity, and side-by-side HTML comparison.
- Internal dependencies use pnpm workspace protocol.
- Diagram types: sequence, er, component, activity, mindmap, gantt, dot, class.

## Commands

```bash
pnpm install
pnpm compile        # build all packages
pnpm test               # Jest test suite
pnpm diagram:check      # zero-DOM text/Plan v2 checks across all 25 cases (after pnpm compile)
pnpm diagram:check:test # @pintora/diagram-check unit & ortho/parity tests
pnpm watch          # turbo watch mode
pnpm demo:dev       # local demo site
pnpm website:dev    # local docs site
pnpm ai:link        # symlink .ai/skills into tool dirs
pnpm ai:lint        # validate .ai/ and AGENTS.md links
```

## Hard rules

- Before editing inside a package, read its `AGENTS.md`. Do not infer conventions from one example file.
- When adding a diagram, follow the `add-new-diagram` skill end-to-end; skipping steps misses registration, snapshots, or standalone wiring.
- Snapshot diffs require human review. Never run Jest with `--updateSnapshot` blindly.
- pnpm only. Do not introduce npm or yarn lockfiles.
