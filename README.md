# Modern Report Viewer for Dynamics 365 & Dataverse

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Dynamics%20365%20%7C%20Dataverse-0f6cbd.svg)](#)
[![Zero Report Rewrites](https://img.shields.io/badge/Report%20Changes-Zero-15803d.svg)](#)
[![Built with DynamicsCrm.DevKit](https://img.shields.io/badge/Built%20with-DynamicsCrm.DevKit-6d28d9.svg)](https://github.com/phuocle/Dynamics-Crm-DevKit)

> **Fix broken Dynamics 365 / Power Apps reports in Chrome & Edge in 2 minutes — without editing a single report.**
>
> One lightweight Managed Solution that restores **every standard and custom SSRS report** across your Model-Driven Apps, adds a **modern visual filter experience**, and gives users **1-Click PDF Download** straight from the command bar.

---

## The Problem

Recent updates to **Chrome (158+)**, **Edge (159+)**, **Firefox**, and **Safari** removed legacy browser technology that Dynamics 365's classic report filter screen depended on.

As a result, when business users try to run pre-filtered reports (like *Account Summary*, *Invoice*, *Quote*, or custom filtered reports), they hit:
- **Blank screens or script errors** when clicking *Run Report*
- **Broken filter screens** on the *Reports* page and inside *Forms / Views*
- **Blocked workflows** with no easy fix other than rewriting dozens of reports or rolling back browsers

## The Solution

Install **`ModernReportViewer`** once and your users are back to work immediately:

- **Zero Report Changes** — Every existing OOB report, custom report, subreport, and parameterized report works as-is.
- **Works Everywhere Users Run Reports** — Available on **Views (Grids)**, **Record Forms**, and the **Reports Area** (*Available Reports*).
- **Modern Visual Filter Dialog** — Users can build and edit filters visually (up to 5 related tables, e.g., *Account*, *Contact*, *Task*) using the familiar Dataverse filter experience — and adjust filters anytime with **Edit Filter** right inside the viewer.
- **1-Click PDF Download** — Export the current record, selected records, or all records directly to PDF from the command bar or inside the viewer — no extra tabs or pop-up blockers.
- **Optional OOB Replacement** — Keep Microsoft's default *Run Report* buttons side-by-side during rollout, or flip one setting to hide legacy buttons and route report clicks directly to Modern Report Viewer.
- **100% Inside Your Tenant** — No external servers, no browser extensions, no data ever leaves your Dataverse environment. Uninstall cleanly anytime.

---

## See It in Action

### 1. Run Reports or Download PDF from Any View or Form
| From a View (Grid) | From a Record Form |
| :---: | :---: |
| ![Modern Reports on View](assets/modern-reports-grid.png) | ![Modern Reports on Form](assets/modern-reports-form.png) |

### 2. Dedicated `Run Modern Report` Button in the Reports Area
![Run Modern Report in Reports Area](assets/modern-reports-area.png)

### 3. Visual Filter Dialog (Multi-Table Support)
![Modern Report Filter Dialog](assets/modern-report-filter-dialog.png)

### 4. Full-Screen Modern Report Viewer
![Full-Screen Modern Report Viewer](assets/modern-report-viewer-result.png)

### 5. Change Filters Anytime Without Leaving the Report (`Edit Filter`)
![Edit Filter Inside Viewer](assets/modern-report-edit-filter.png)

---

## Quick Setup (2 Minutes)

1. Download **`ModernReportViewer_<version>_managed.zip`** from the [Releases](../../releases) page.
2. Open [Power Apps Maker Portal](https://make.powerapps.com) → select your environment → **Solutions** → **Import solution**.
3. Upload the Managed ZIP and click **Import**.
4. *(Optional)* Adjust the **3 Environment Variables** during import or later in **Default Solution**:

| Setting | Default | What It Controls |
| :--- | :---: | :--- |
| **Allowed App Names**<br>`pl_modern_report_allowed_apps` | *(Empty = All apps)* | Limit Modern Report Viewer to specific Model-Driven Apps by Unique Name **or** Display Name (separate multiple values with `,`, `;`, or new lines — e.g., `saleshub,Customer Service Hub`). |
| **Enable 1-Click PDF Download**<br>`pl_modern_report_enable_pdf_download` | **Yes** | Show or hide the **Download PDF** shortcuts in the command bar and viewer toolbar. |
| **Hide OOB Report Buttons**<br>`pl_modern_report_hide_oob_buttons` | **No** | Turn **Yes** to hide legacy *Run Report* / *Edit Default Filter* buttons (and redirect clicking a report name in the *Reports* area straight to Modern Report Viewer) in allowed apps. Turn **No** anytime to restore default buttons. |

5. Ask users to refresh (`Ctrl + F5`) — **Modern Reports** is ready to use immediately.

---

## Safe & Transparent for Administrators

- **Managed & Self-Contained**: Installs cleanly with 11 components (3 WebResources, 3 Environment Variables, 1 Filter Dialog, Global Command Bar, and Ribbon-only overrides for `Report`, `Account`, and `Contact`).
- **Zero External Dependencies**: Runs 100% inside your Dynamics 365 / Dataverse tenant using standard permissions — users only see reports and records they already have access to.
- **Safe Rollout**: Start with a single pilot app using `pl_modern_report_allowed_apps` and `pl_modern_report_hide_oob_buttons = No`, then expand org-wide when ready.
- **Clean Uninstall**: Go to **Solutions** → delete **Modern Report Viewer**. Everything is removed cleanly and all default buttons return to normal.
- **Open Source & Auditable**: Full source code and unpacked solution XML are included in `src/` for security review.

---

## Built with DynamicsCrm.DevKit & Dataverse Dialog Builder

This solution was built, deployed, and packaged end-to-end using open-source Dynamics 365 / Dataverse tools by [Phuoc Le](https://github.com/phuocle):

- [**DynamicsCrm.DevKit (CLI & MCP)**](https://github.com/phuocle/Dynamics-Crm-DevKit):
  - **Effortless Ribbon & Command Bar Deployment via DevKit MCP**: Deployed the Global `ApplicationRibbon` dynamic flyouts (`Form` & `Main Grid`), the dedicated `Run Modern Report` button on `Report`, and optional OOB button overrides directly through `manage_commanding` with async `PublishAll` tracking.
  - **End-to-End Dataverse Lifecycle via DevKit MCP**: Managed publisher, solution, Environment Variables, solution component audits, and clean Managed/Unmanaged exports directly through `devkit mcp`.
  - **Fast CLI Scaffolding, Deploy & SolutionPackager**: Scaffolded `Pl.ModernReport.WebResource` and `Pl.ModernReport.SolutionPackager` via `devkit new-project`, deployed WebResources in seconds via `devkit webresource`, authored QA SSRS reports & subreports via `devkit report`, and synced unpacked solution XML via `devkit solution`.
- [**Dataverse Dialog Builder**](https://github.com/phuocle/Dataverse-Dialog-Builder):
  - Used to design and verify the native OOB Dataverse Filter Dialog (`pl_modern_report_filter_dialog`) embedding Microsoft's visual filter builder (`ConditionBuilderControl`) for multi-table pre-filtering — with zero runtime dependency on `Dataverse Dialog Builder` in target environments.

---

## License

Released under the [MIT License](LICENSE).
