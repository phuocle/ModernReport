---
name: report-solution-packager
description: Run SolutionPackager (Extract-Modern-Report-Viewer / Extract-TEST) for solution ModernReportViewer (and TEST) using DynamicsCrm.DevKit CLI to unpack XML (Unmanaged + Managed) from Dataverse. Use when the user asks to extract solution, sync SolutionPackager, or calls /report-solution-packager.
---

# Report SolutionPackager

Sync solution `ModernReportViewer` (Unmanaged + Managed) between Dataverse (`ModernReport`) and `src\Pl.ModernReport.SolutionPackager\ModernReportViewer\Both` using `DynamicsCrm.DevKit.Cli`.

## When to Use

- When the user asks to **extract solution**, **sync SolutionPackager**, **run `Extract-Modern-Report-Viewer`**, **backup `TEST`**, or calls `/report-solution-packager`.
- Extract only; **never** commit or push Git changes unless explicitly requested.

## Important Path Rule

- **ALWAYS run from `src\Pl.ModernReport.SolutionPackager`** (`d:\github\ModernReport\src\Pl.ModernReport.SolutionPackager`), **NOT** from the repository root or `src\`.
  - Reason: `src\DynamicsCrm.DevKit.Cli.json` sets `"folder": "ModernReportViewer"` (or `"TEST"`) with `"rootfolder": ""` and `"mapfile": ""`. `devkit` walks up to find `src\DynamicsCrm.DevKit.Cli.json` and writes output to `<CurrentDirectory>\<folder>\`. Running from the repo root creates a stray folder at the root instead of updating `src\Pl.ModernReport.SolutionPackager\<folder>\`.

## Procedure

1. **Default — Extract `ModernReportViewer` (Unmanaged + Managed) from Dataverse:**
   ```powershell
   Push-Location "src\Pl.ModernReport.SolutionPackager"; .\Extract-Modern-Report-Viewer.bat; $code = $LASTEXITCODE; Pop-Location; exit $code
   ```
   *(Equivalent to `devkit solution --json "DynamicsCrm.DevKit.Cli.json" --profile "Extract-Modern-Report-Viewer"` from `src\Pl.ModernReport.SolutionPackager\`.)*
   - Exports zip files to `src\Pl.ModernReport.SolutionPackager\ModernReportViewer\Solutions-Extract\`.
   - Unpacks both Unmanaged + Managed XML into `src\Pl.ModernReport.SolutionPackager\ModernReportViewer\Both\`.

2. **Backup / Sync `TEST` Solution (`Extract-TEST`):**
   ```powershell
   Push-Location "src\Pl.ModernReport.SolutionPackager"; .\Extract-TEST.bat; $code = $LASTEXITCODE; Pop-Location; exit $code
   ```

3. **Verify & Report:**
   - Confirm exit code `0` and `[UPDATED] pac solution unpack completed successfully`.
   - Report the updated zip paths and `src\Pl.ModernReport.SolutionPackager\ModernReportViewer\Both` summary concisely to the user.
