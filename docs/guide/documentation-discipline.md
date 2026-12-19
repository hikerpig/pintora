# Documentation Discipline

Status: Active maintenance rules.

Date: 2026-12-06

## Entry Point & Single Source of Truth

[docs/README.md](../README.md) is the single index for engineering documentation.

- **One authoritative body per topic**: Current engineering contracts, invariants, and verification entry points live in `docs/design/<topic>.md`. All engineering docs (architecture, patterns, glossary, guides, ADRs, living designs, and change specs) live under `docs/`; `.ai/skills/` holds only imperative agent skill recipes.
- **Separate execution artifacts from living designs**: In-flight specs and plans live in `docs/changes/<slug>/`; never put phase checklists or temporary progress logs in `docs/design/`. Once a change closes, promote settled contracts into `docs/design/<topic>.md` and archive the change folder under `docs/changes/archive/<slug>/`.
- **State status and date in headers**: Updating a document's revision date does not imply verification was re-run. Keep original dates, commands, and scope on historical evidence.
- **No silent divergence**: If implementation requires deviating from an approved `spec.md` or `design.md`, update the spec first or record the deviation and non-goals explicitly at closure.

---

## Pintora Evidence & Verification Boundaries

When writing designs, closure records, or review reports, keep verification categories separate and explicitly mark anything not run as "not executed":

| Category | Must state | Do not conflate |
| :--- | :--- | :--- |
| Build / Compilation | `pnpm compile` package count and result | Single-package `tsc` pass ≠ full workspace build |
| Zero-DOM Text Tests | `@jest-environment node` test counts and covered diagram types | Passing under jsdom ≠ true zero-DOM execution |
| SVG Regression Snapshots | Whether snapshots changed and diff nature (e.g., removed deprecated field vs. Mark tree changes) | Blind `--updateSnapshot` without human diff review |
| `@pintora/diagram-check` Parity | Covered diagram set, `unicode` / `ascii` dual-charset results, and known detection limits | Sample suite passing ≠ formal proof over arbitrary inputs |
| Docs & Link Integrity | `pnpm ai:lint` result | Editing markdown ≠ verified links |

---

## When to Use `docs/changes/<slug>/`

- **Skip `docs/changes/` (update in place)**: Bug fixes, test additions, or doc corrections that do not change cross-package contracts, public config, or core invariants. Update the relevant `docs/design/<topic>.md` directly.
- **Use `docs/changes/<slug>/`**: New diagram types, cross-package contract changes, new render targets, core pipeline refactors, or multi-phase initiatives. Scale artifacts to complexity:
  - **Simple change**: `spec.md` (background, goals, non-goals, contract, `S-1..Sn` acceptance items) + `plan.md` (ordered implementation steps and verification commands).
  - **Complex change**: `spec.md` + candidate `design.md` (technical design, invariants, trade-offs, optional companion sub-specs) + `plan.md`.
- Name folders by lowercase kebab-case `<slug>` (no dates or phase numbers) and register status, branch, open items, and long-term doc targets in [docs/changes/README.md](../changes/README.md).
- `plan.md` is an executable method and verification guide, not a chat log; keep execution details in commits, PRs, and the final `## Delivery & Closure` section.

---

## Architecture Decision Records (ADRs)

Continue the sequential numbering in [`docs/adr/NNNN-<topic>.md`](../adr/README.md). Create an ADR only for major architectural trade-offs whose rationale and costs need long-term chronological traceability. Keep superseded ADRs intact and link to the superseding record at the top.

---

## Closure, Promotion & Archival

When closing a `docs/changes/<slug>/` change:

1. **Verify evidence**: Run `pnpm compile`, `pnpm test`, `pnpm diagram:check:test` / `pnpm diagram:check` (when applicable), and `pnpm ai:lint`, and review all snapshot diffs manually.
2. **Promote living design**: Distill settled architecture, type contracts, invariants, config precedence, and known boundaries into `docs/design/<topic>.md` (do not copy phase logs verbatim).
3. **Sync navigation**: Update `docs/README.md`, root `AGENTS.md`, package `AGENTS.md`, and affected skills under `.ai/skills/` as needed.
4. **Record closure & archive**: Append a concise `## Delivery & Closure` to the change's main document (`plan.md` or `design.md`) keeping only durable information: completion date, links to promoted living docs, settled deviations (if any), and known non-blocking follow-ups. Omit volatile commit hashes/ranges, branch names, and point-in-time test/case counts or scores. Move the folder to `docs/changes/archive/<slug>/`.
5. **Update indexes**: Update `docs/changes/README.md` and `docs/README.md`, and move any fully superseded standalone docs to `docs/archive/`.

---

## Review Gate Checklist

Check before merging or archiving:

- [ ] `docs/README.md` and `docs/changes/README.md` are up to date, relative links resolve, and there is no duplicated authoritative prose.
- [ ] Status, date, verified scope, and known non-blocking follow-ups are stated honestly; unverified items are not claimed as proven.
- [ ] Snapshot diffs were reviewed manually; zero-DOM claims are backed by `@jest-environment node` tests.
- [ ] Superseded designs are moved to `docs/archive/` or `docs/changes/archive/` with explicit superseding links.
- [ ] `pnpm compile`, `pnpm test`, and `pnpm ai:lint` pass.
