---
name: report-commit
description: Prepare and create local Git commits for the ModernReport repository, including deciding whether exported solution artifacts under release/ belong in the commit. Use when the user asks to commit, prepare a commit, finalize finished work, or says "commit đi", "tạo commit", "commit hết tất cả", "commit all changes" — even when they don't mention the word commit but the intent is clearly to record changes.
---

# Report Commit

Create local commit(s) that accurately represent the changes the user requested.

## When to run

- Run only when the user explicitly asks to prepare or create a commit. A request to inspect, build, test, or fix code is not permission to commit.
- The user trusts you to decide scope, file selection, and message wording. Do not pause to ask for confirmation before staging or committing — execute end-to-end and report the result.

## Review before staging

1. Read the repository's `AGENTS.md` (if present) plus the session context, then run `git status --short --untracked-files=all` and inspect EVERY changed/untracked file; also note the current branch, staged diff, and unstaged diff. Include changes that were already present before this agent started; do not limit the review or commit to files edited by the agent.
2. Select the files belonging to the requested change. **Never use `git add .` or `git add -A`** — this repository forbids it; always stage explicit paths.
   - **Default scope:** If the user asks to commit without naming a narrower path set—including "commit", "commit các file", "commit các files", "commit các thay đổi", or "commit code"—treat it as a request to commit all current user/project changes: staged, unstaged, and eligible untracked files, including changes that predate this agent's turn. Do not silently omit a file because the agent did not create it or believes it is unrelated. Inspect it, then include it unless it falls under an explicit exclusion below. If the user names specific paths or clearly limits the scope, commit only that scope and leave other files untouched.
   - When the user explicitly says "hết tất cả", "tất cả", "all changes", or equivalent, this is full authorization for all eligible current changes. Do not re-ask or narrow the scope. Review every changed and untracked file, then stage each eligible path explicitly.
   - A commit request is **not** authorization to clean the working tree. Never delete, move, overwrite, restore, revert, reset, or check out a changed or untracked file as part of commit preparation. Never run `git clean`, `git restore`, `git checkout` to discard work, or equivalent file-removal commands. Build-generated or apparently unrelated files must be inspected and classified; leave excluded files exactly as they are and report them. If the user requested all changes, include eligible generated project/configuration files too; do not assume an untracked `.editorconfig` or similar file is disposable.
   - When a release/export was part of the requested change and produced updated solution artifacts under `release/` (or unpacked XML under `solution/`), include the artifacts produced by that release in the commit unless the user explicitly asks to keep build outputs local. Do not include unrelated or pre-existing release files.
3. Review newly added files for secrets, generated output, and unrelated content. Never stage a local `.env` / `.env.*` file, `.devkit/` cache, or force-add an ignored credential; leave every excluded file untouched and report the exclusion. Do not treat ordinary project configuration or user-authored files as disposable just because they are untracked or appeared during a build.
4. Do not modify Git author configuration. If the repository has no usable author identity, stop before committing and ask the user to configure one.

## Commit splitting

- For work-unit sized changes, split into logical commits (for example `feat` / `docs` / `chore(solution)` / `build(release)` for the artifacts) rather than one mega-commit.

## Commit message

- Conventional-commit type prefix in the title; imperative subject of at most 72 characters without a trailing period.
- Body: a concise summary of the WHY — not a restatement of the diff — plus the validation status (state when tests were not run; do not run tests unless the user asks).
- Use the configured Git author. Do not add a co-author trailer unless the user or repository convention requests it.
- Write the full message to a temporary file and commit with `git commit -F <file>` so multi-line bodies survive shell quoting.

## Commit and verify

- Create the local commit only. Never push or open a pull request unless the user separately asks for it.
- After committing, inspect the new commit (`git show --stat HEAD`) and `git status --short` to confirm the intended files were committed and no unexpected changes remain.
- Report the resulting commit hash(es), the files changed in each commit, and the final working-tree status.
