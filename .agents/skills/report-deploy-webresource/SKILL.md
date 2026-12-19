---
name: report-deploy-webresource
description: Regenerate *.form.js / *.webapi.js (and *.d.ts), minify + merge them into Entities.form.min.js and Entities.webapi.min.js, and deploy all WebResources (src/Pl.ModernReport.WebResource) to Dataverse solution ModernReportViewer using DynamicsCrm.DevKit CLI. Use when the user asks to generate form.js/webapi.js, merge entity webresources, deploy webresources, push JS/HTML/CSS/images, after editing any entity form, or calls /report-deploy-webresource.
---

# Report Deploy WebResource

All-in-one workflow to keep **WebResources (`src\Pl.ModernReport.WebResource`)** up to date and deployed to Dataverse (solution `ModernReportViewer`):
1. Regenerates `*.form.js` / `*.webapi.js` (and `*.d.ts`) via `DynamicsCrm.DevKit.Cli` and minifies + merges them into `Entities.form.min.js` and `Entities.webapi.min.js` under `src\Pl.ModernReport.WebResource\entities\` (when entity JS files exist).
2. Deploys and publishes all WebResources via `src\Pl.ModernReport.WebResource\deploy.debug.bat`.

## When to Use

- When the user asks to **deploy WebResources**, **push JS/WebResource**, **generate `form.js` / `webapi.js`**, **merge entity WebResources**, or calls `/report-deploy-webresource`.
- After editing **any form of an entity** (Main, Quick Create, Quick View, Card, etc.) or table schema changes.
- Only generate, merge, and deploy WebResources to Dataverse; **never** commit or push Git changes unless explicitly requested.

## Prerequisites

- `devkit` (`DynamicsCrm.DevKit.Cli`) and `devkit-tool` (`DynamicsCrm.DevKit.Tool`) installed and configured for the target Dataverse environment.
- `src\DynamicsCrm.DevKit.Cli.json` defines `JS-FORM`, `JS-WEBAPI`, and `webresources` (`DEBUG` profile targeting `ModernReportViewer`).

## Procedure (Follow in Order)

### Step 1: Generate & Merge `*.form.js` / `*.webapi.js`

Run `.agents\skills\report-deploy-webresource\scripts\gen-and-merge.ps1` from the repository root so generated bundles are always up to date before deployment:

- **Generate & Merge both `form.js` and `webapi.js` (default):**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File ".agents\skills\report-deploy-webresource\scripts\gen-and-merge.ps1"
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  ```

- **Target only `Form` (e.g., right after editing entity forms) or only `WebApi`:**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File ".agents\skills\report-deploy-webresource\scripts\gen-and-merge.ps1" -Target Form
  powershell -NoProfile -ExecutionPolicy Bypass -File ".agents\skills\report-deploy-webresource\scripts\gen-and-merge.ps1" -Target WebApi
  ```

- **Merge only (skip `devkit generator`, only when explicitly requested):**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File ".agents\skills\report-deploy-webresource\scripts\gen-and-merge.ps1" -SkipGenerate
  ```

### Step 2: Deploy & Publish All WebResources

Run `src\Pl.ModernReport.WebResource\deploy.debug.bat` from inside `src\Pl.ModernReport.WebResource\`:
- Uploads & updates all included WebResources (`css`, `entities/*.js`, `Entities.form.min.js`, `Entities.webapi.min.js`, `html`, `images`, `js`, `lib`, `resources`), syncs dependencies, and automatically **Publishes WebResources**:
```powershell
Push-Location "src\Pl.ModernReport.WebResource"
try {
    cmd /c "deploy.debug.bat"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}
```
*(Equivalent to running `devkit webresource --json "DynamicsCrm.DevKit.Cli.json" --profile "DEBUG"` inside `src\Pl.ModernReport.WebResource\`.)*

### Step 3: Verify & Report

- Confirm both Step 1 and Step 2 exit with code `0`.
- Summarize the generated/merged bundles (`Entities.form.min.js`, `Entities.webapi.min.js`), deployed WebResources (`CREATED` / `UPDATED` / `SKIPPED`), dependency sync status, and `PUBLISHED WEBRESOURCES` confirmation.

## Deploy Configuration Notes (`DynamicsCrm.DevKit.Cli.json`)

This project deploys merged `Entities.form.min.js` and `Entities.webapi.min.js` bundles to Dataverse. Ensure `webresources` in `DynamicsCrm.DevKit.Cli.json` configures:
- `excludefiles`: `"entities\\*.form.js"` and `"entities\\*.webapi.js"` so individual generated files are never uploaded.
- `dependencies`:
  - `pl_/entities/<entity>.js` → `pl_/entities/Entities.form.min.js`, `pl_/entities/Entities.webapi.min.js`
  - `pl_/entities/Entities.form.min.js`, `pl_/entities/Entities.webapi.min.js` → `pl_/lib/devkit.js`
  - `pl_/lib/devkit.js` → `pl_/lib/shared.js`
