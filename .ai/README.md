# .ai/

Tool-neutral skill recipes for in-repo AI agents (Claude Code, Codex, Gemini CLI).

All engineering documentation (architecture, living designs, ADRs, glossary, guides, change specs) lives in [`docs/README.md`](../docs/README.md).

## Contents

- `skills/` — imperative task recipes (`<name>/SKILL.md` with frontmatter).

## Routing

- Start at the root [`AGENTS.md`](../AGENTS.md) for the repo map.
- See [`docs/README.md`](../docs/README.md) for engineering documentation.

## Tool integration

- Claude Code reads `.claude/skills/`. Run `pnpm ai:link` to symlink each skill from `.ai/skills/` into `.claude/skills/`.
- Codex and Gemini CLI read `AGENTS.md` directly; they discover skills via that map.

## Maintenance

- `pnpm ai:lint` validates SKILL.md frontmatter, `docs/` and `.ai/` relative links, ADR numbering, and `AGENTS.md` references.
