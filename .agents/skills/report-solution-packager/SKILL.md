---
name: report-solution-packager
description: Run SolutionPackager (Extract-Modern-Report-Viewer + Extract-TEST) for both ModernReportViewer and TEST solutions using DynamicsCrm.DevKit CLI to unpack XML (Unmanaged + Managed) from Dataverse. Use when the user asks to extract solution, sync SolutionPackager, or calls /report-solution-packager.
---

# Report SolutionPackager

Sync both solutions — `ModernReportViewer` and `TEST` (Unmanaged + Managed) — between Dataverse (`ModernReport`) and `src\Pl.ModernReport.SolutionPackager\<solution>\Both` using `DynamicsCrm.DevKit.Cli`.

## When to Use

- When the user asks to **extract solution**, **sync SolutionPackager**, **run `Extract-Modern-Report-Viewer`**, **backup `TEST`**, or calls `/report-solution-packager`.
- Extract only; **never** commit or push Git changes unless explicitly requested.

## Important Path Rule

- **ALWAYS run from `src\Pl.ModernReport.SolutionPackager`** (`d:\github\ModernReport\src\Pl.ModernReport.SolutionPackager`), **NOT** from the repository root or `src\`.
  - Reason: `src\DynamicsCrm.DevKit.Cli.json` sets `"folder": "ModernReportViewer"` / `"TEST"` with `"rootfolder": ""` and `"mapfile": ""`. `devkit` walks up to find `src\DynamicsCrm.DevKit.Cli.json` and writes output to `<CurrentDirectory>\<folder>\`. Running from the repo root creates stray folders at the root instead of updating `src\Pl.ModernReport.SolutionPackager\<folder>\`.

## Procedure

1. **Default — Extract BOTH `ModernReportViewer` and `TEST` (Unmanaged + Managed) from Dataverse:**
   ```powershell
   Push-Location "src\Pl.ModernReport.SolutionPackager"
   try {
       .\Extract-Modern-Report-Viewer.bat
       if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
       .\Extract-TEST.bat
       if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
   } finally {
       Pop-Location
   }
   ```
   - Exports zip files to `ModernReportViewer\Solutions-Extract\` and `TEST\Solutions-Extract\` (gitignored).
   - Unpacks Unmanaged + Managed XML into `ModernReportViewer\Both\` and `TEST\Both\`.

2. **Single-solution override (only when the user explicitly names one):**
   - `ModernReportViewer` only: `.\Extract-Modern-Report-Viewer.bat`
   - `TEST` only: `.\Extract-TEST.bat`

3. **Verify & Report:**
   - Confirm exit code `0` and `[UPDATED] pac solution unpack completed successfully` for each extracted solution.
   - Report whether any XML/RDL/WebResource files changed under `src\Pl.ModernReport.SolutionPackager\ModernReportViewer\Both` and `TEST\Both`.
