---
name: change-delivery
description: Use when planning, executing, reviewing, or archiving a non-trivial engineering change in Pintora. Governs the lifecycle from docs/changes/<slug>/ execution specs to promoted living docs/design/<topic>.md and change archives.
triggers: "new spec, execution spec, change delivery, promote design, archive spec, docs workflow"
---

# Change Delivery (Execution Spec -> Living Design)

## Preconditions

- Read [`docs/README.md`](../../../docs/README.md) and [`docs/guide/documentation-discipline.md`](../../../docs/guide/documentation-discipline.md).
- Determine whether the task needs a change folder:
  - **Skip `docs/changes/`**: bug fixes, test additions, or doc typos that do not alter cross-package contracts, public config, or core invariants. Update the relevant `docs/design/<topic>.md` directly.
  - **Use `docs/changes/<slug>/`**: new diagram types, cross-package contract changes, new render targets, pipeline refactors, or multi-phase initiatives.

## Workflow

### 1. Author the Execution Spec (`docs/changes/<slug>/`)

- Choose a topic-based lowercase kebab-case `<slug>` (no dates or phase numbers).
- **Simple change**: create `spec.md` (problem, non-goals, contract, `S-1..Sn` acceptance items) and `plan.md` (ordered phases + exact verification commands).
- **Complex change**: create `spec.md`, candidate `design.md` (architecture, invariants, trade-offs, optional companion sub-specs), and `plan.md`.
- Register the change as `active` in `docs/changes/README.md`.

### 2. Execute by Phase & Run CR

- Implement phase by phase per `plan.md`, keeping `pnpm compile && pnpm test` green at the end of every phase.
- If implementation reveals a needed contract or invariant adjustment, update `spec.md` / `design.md` before or alongside code — never silently diverge.
- Run verification per phase:
  - `pnpm compile`
  - `pnpm test` (including zero-DOM `@jest-environment node` tests where applicable)
  - `pnpm diagram:check:test` and `pnpm diagram:check` (when layout/routing/rendering/parity is affected)
  - `pnpm ai:lint`
- Review snapshot diffs manually before committing; never run `--updateSnapshot` blindly.

### 3. Promote to Living Design & Archive

Once all phases pass verification and CR:

1. **Promote**: Distill the settled contracts, invariants, verification entry points, and known boundaries into `docs/design/<topic>.md` (strip temporary phase plans and progress chatter).
2. **ADR (only if needed)**: Record major architectural trade-offs with long-term consequences in `docs/adr/NNNN-<topic>.md`.
3. **Sync Navigation**: Update `AGENTS.md`, package `AGENTS.md`, `docs/README.md`, and affected skills.
4. **Close & Archive**:
   - Append a concise `## Delivery & Closure` section to the change's main doc (`plan.md` or `design.md`) keeping **only durable information**: completion date, links to the promoted `docs/design/<topic>.md` (and any ADR), key settled decisions or deviations from spec, and known non-blocking follow-ups.
   - **Do NOT record volatile metadata** such as commit hashes/ranges, branch names, or transient test/case counts and scores (git history owns commits, and point-in-time counts go stale immediately).
   - Move `docs/changes/<slug>/` to `docs/changes/archive/<slug>/`.
   - Move any fully superseded standalone docs to `docs/archive/`.
   - Update `docs/changes/README.md` and `docs/README.md`.
5. **Final Lint**: Run `pnpm ai:lint` to confirm zero broken links.
