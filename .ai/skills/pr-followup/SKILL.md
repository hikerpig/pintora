---
name: pr-followup
description: Monitor an open GitHub pull request's CI checks and code review comments on a reasonable cadence, triage findings critically, apply valid minimal fixes with tests, reply to review threads, and re-push.
triggers: "pr followup, watch pr, follow up pr, check ci and cr, fix cr comments, 跟踪 PR, 观测 PR"
---

# PR Follow-up (CI & CR Loop)

## Preconditions

- Identify the PR number, branch, and base branch (`gh pr view [number] --json number,headRefName,baseRefName,state,headRefOid`).
- Ensure the local working tree matches `headRefName` and has no unexpected unrelated edits before applying fixes.
- Do **not** merge the PR, force-push, or run `jest --updateSnapshot` blindly unless explicitly requested.

## 1. Snapshot Current State

Run a single command to inspect state, checks, reviews, and inline review threads:

```bash
gh pr view <num> --json state,headRefOid,statusCheckRollup,reviews,comments
gh api --paginate repos/<owner>/<repo>/pulls/<num>/comments \
  --jq '.[] | {id, path, line, in_reply_to_id, user: .user.login, body}'
```

For Codex / bot reviews, also check whether the latest review receipt (`commit_sha`) matches `headRefOid` — an older receipt means a new review pass may still be running or not yet triggered.

## 2. Wait on a Reasonable Cadence

Prefer reactive wakeup over tight polling loops:

- **Primary (event-driven)**: use `gh event listen --resource <pr-url> --event com.github.pull_request.review.submitted.v1,com.github.pull_request.state.changed.v1 --timeout 30m` when available.
- **Timer fallback**: check pending CI/CR in ~2–3 minute intervals for active builds (typically `build (26.x)` takes ~2–3 min and Percy ~4–5 min in this repo), backing off to ~5–10 minutes once only external reviews remain.
- **Stop immediately** when:
  - PR is `MERGED` or `CLOSED`,
  - all required checks are `SUCCESS`, no unresolved actionable CR comments remain, **and** any expected review pass covers the current `headRefOid` (if a bot reviewer is still running or tied to an older `commit_sha`, wait or explicitly report that review remains pending — e.g., when a bot requires `@codex review` after a push), or
  - a failure is blocked on external credentials/infrastructure/human decision (report the exact blocker).

## 3. Triage CI Failures

- Inspect the failing job log (`gh run view <run-id> --log-failed`) instead of guessing.
- Reproduce locally with the repo's exact command:
  - formatting: `pnpm run format:check`
  - build: `pnpm compile`
  - unit tests: `pnpm test`
  - internal diagram checks (if present): `pnpm diagram:check:test` and `pnpm diagram:check`
  - docs/skills links: `pnpm ai:lint`
- For Percy visual diffs, inspect the changed screenshots before deciding whether it is an intentional improvement or a layout regression. Never ignore or rubber-stamp regressions silently.

## 4. Triage Code Review Comments

Read the actual code around each comment before deciding:

1. **Valid bug, edge case, or missing test** → apply the smallest clean fix + focused regression test.
2. **Valid design/clarity issue within PR scope** → refactor minimally without unrelated churn.
3. **False positive, already handled, or out of scope** → do **not** change code just to appease the reviewer; reply concisely with the concrete reason and code evidence.
4. **Ambiguous product/design decision** → stop and ask the user before changing behavior.

Keep unrelated existing threads untouched; only act on unresolved findings (threads with no follow-up reply resolving them or newer findings on `headRefOid`).

## 5. Verify, Push, and Reply

1. Run targeted verification proportional to the change:
   - `pnpm compile` (or affected package filter when change is isolated)
   - affected Jest suite(s) (`pnpm test`, plus `pnpm diagram:check:test` / `pnpm diagram:check` if present)
   - `pnpm run format:check` (when editing `packages/*/src/` or `demo/src/`)
   - `pnpm ai:lint` (when editing `docs/`, `.ai/`, or `AGENTS.md`)
2. Commit with a conventional message describing the fix (let `lint-staged` pass; never `--no-verify`).
3. Push normally (`git push origin <headRefName>`).
4. Reply to each addressed inline thread with the short commit SHA and summary:
   ```bash
   gh api repos/<owner>/<repo>/pulls/<num>/comments/<comment-id>/replies \
     -f body='Fixed in <sha>: <concise explanation and test added>.'
   ```
   (For declined findings, reply with the rationale instead of a commit SHA.)
5. Optional: if a bot reviewer supports re-review on demand (e.g., Codex), note whether a new push auto-triggers it or whether `@codex review` is needed.
6. Resume step 2 to observe the new commit's CI and any follow-up CR comments.

## 6. Report Back

Summarize concisely:
- PR state & latest commit SHA
- Check statuses (passed / pending / failed)
- Each CR comment handled (fixed + SHA / declined + reason / needs human decision)
- Whether follow-up monitoring is still active or complete
