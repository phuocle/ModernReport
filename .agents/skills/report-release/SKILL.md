---
name: report-release
description: Prepare, verify, and publish a GitHub Release for the ModernReportViewer Dataverse solution (Managed + Unmanaged ZIPs attached to GitHub Releases, unpacked XML committed cleanly without committing binaries). Requires explicit typed confirmation ("I agreed release") from the user before pushing or creating the GitHub Release. Use when the user asks to create a GitHub release, run "gh release", publish a new release, or calls /report-release.
---

# Report Release

End-to-end release workflow for **Modern Report Viewer** (`ModernReportViewer`):
- Keeps Git history clean (only source code + unpacked SolutionPackager XML are committed — **never** commit `.zip` binaries).
- Attaches `ModernReportViewer_<version>_managed.zip` and `ModernReportViewer_<version>.zip` (plus SHA-256 checksums) directly to **GitHub Releases** via `gh release create`.
- Enforces a strict **typed-confirmation gate** before any `git push`, `git tag`, or `gh release create`.

## Hard Safety Rules

1. **NEVER commit `.zip` files** to Git (`release/` and `.devkit/` stay gitignored).
2. **NEVER push, tag, or run `gh release create`** until the user explicitly confirms in chat by typing the exact phrase: **`I agreed release`** (also accept **`I arrged release`**).
3. **NEVER release with stray components or leaked environment variable values**:
   - Verify `ModernReportViewer` has ONLY the intended components (WebResources `61`, Env Var Definitions `380`, `ApplicationRibbon` `50` — zero `381` Environment Variable Values, zero stray tables/forms/reports).
   - Verify `src\Pl.ModernReport.SolutionPackager\ModernReportViewer\Both\environmentvariabledefinitions\` contains **zero** `environmentvariablevalues.json` files.
4. **Always verify the connected Dataverse org** via `get_context(action="whoami")` on `devkit-modern-report_modern-report` before touching Dataverse.

## Prerequisites

- `gh` CLI installed and authenticated (`gh auth status`).
- `devkit` (`DynamicsCrm.DevKit.Cli`) installed and configured for the clean build org (`ModernReport`).
- `devkit-modern-report_modern-report` MCP server connected to `ModernReport`.

## Procedure (Follow in Order)

### Step 1: Pre-Flight Checks & Version Decision
1. Run `get_context(action="whoami")` and confirm org = `ModernReport` (`System Administrator`).
2. Run `gh auth status` to verify GitHub CLI authentication.
3. Determine target release version `<version>` (e.g. `1.0.0.0`, tag `v1.0.0.0`).
   - If bumping version:
     - Update solution `ModernReportViewer` version in Dataverse via `manage_admin(resource="solution", action="update", target="ModernReportViewer", payload={"version": "<version>"})`.
     - Update the version label (`v<version>`) in `src\Pl.ModernReport.WebResource\html\viewer.html` (GitHub tooltip & `aria-label`) and deploy via `/report-deploy-webresource`.

### Step 2: Sync SolutionPackager & Verify Clean Inventory
1. Run `Extract-Modern-Report-Viewer.bat` from `src\Pl.ModernReport.SolutionPackager` (per `/report-solution-packager`):
   ```powershell
   Push-Location "src\Pl.ModernReport.SolutionPackager"; .\Extract-Modern-Report-Viewer.bat; $code = $LASTEXITCODE; Pop-Location; exit $code
   ```
2. Verify `inspect_metadata(resource="solution_components", name="ModernReportViewer")`:
   - Confirm only intended `ModernReportViewer` components exist (no stray entities/forms/views/reports, no type `381`).
3. Verify unpacked folder `src\Pl.ModernReport.SolutionPackager\ModernReportViewer\Both\`:
   - Confirm **zero** `environmentvariablevalues.json` files exist under `environmentvariabledefinitions\`.

### Step 3: Stage Release ZIPs Locally (Gitignored)
Export fresh Managed & Unmanaged ZIPs into `.devkit\release\v<version>\` (gitignored, never committed):
1. `manage_admin(resource="solution", action="export", target="ModernReportViewer", payload={"managed": true, "output_path": ".devkit/release/v<version>/ModernReportViewer_<v_underscored>_managed.zip"})`
2. `manage_admin(resource="solution", action="export", target="ModernReportViewer", payload={"managed": false, "output_path": ".devkit/release/v<version>/ModernReportViewer_<v_underscored>.zip"})`
   *(Example: for `1.0.0.0`, `<v_underscored>` is `1_0_0_0`.)*
3. Record exact file sizes and SHA-256 checksums for both ZIP files.

### Step 4: MANDATORY Typed-Confirmation Gate (STOP AND ASK USER)
Before running **any** `git commit`, `git push`, `git tag`, or `gh release create`, **STOP** and present a concise release pre-flight summary to the user containing:
- **Release Tag & Title**: `v<version>` — `Modern Report Viewer v<version>`
- **Target Git Branch & Remote**: current branch + repo (`phuocle/ModernReport`)
- **Solution Inventory**: exact component counts + confirmation of zero `environmentvariablevalues.json`
- **Assets to Attach**:
  - `ModernReportViewer_<v_underscored>_managed.zip` (size + SHA-256)
  - `ModernReportViewer_<v_underscored>.zip` (size + SHA-256)
- **Draft Release Notes**: summary of changes, 1-Click Install steps, and checksums.

Then ask the user explicitly:
> **To proceed with committing, pushing, and publishing GitHub Release `v<version>`, please reply with the exact text:** `I agreed release`

**Do NOT proceed** unless the user replies with `I agreed release` (or `I arrged release`). If the user declines or requests edits, stop and adjust first.

### Step 5: Commit, Push & Publish GitHub Release (Only After Confirmation)
1. If there are uncommitted source/unpacked-XML changes, commit them cleanly using `/report-commit` (never stage `.env`, `.devkit/`, or `.zip` files).
2. Push the branch to origin:
   ```powershell
   git push origin HEAD
   if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
   ```
3. Write release notes to a temporary file (e.g. `.devkit\release\v<version>\release-notes.md`) and publish the GitHub Release:
   ```powershell
   gh release create "v<version>" `
     ".devkit\release\v<version>\ModernReportViewer_<v_underscored>_managed.zip" `
     ".devkit\release\v<version>\ModernReportViewer_<v_underscored>.zip" `
     --title "Modern Report Viewer v<version>" `
     --notes-file ".devkit\release\v<version>\release-notes.md"
   if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
   ```
4. Verify with `gh release view "v<version>"` and report the live GitHub Release URL and attached asset names to the user.
