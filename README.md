# Modern Report Viewer for Dynamics 365 / Dataverse

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Dynamics%20365%20%7C%20Dataverse-0f6cbd.svg)](#)
[![Zero RDL Edits](https://img.shields.io/badge/RDL%20Changes-Zero-15803d.svg)](#)
[![Built with DynamicsCrm.DevKit](https://img.shields.io/badge/Built%20with-DynamicsCrm.DevKit-6d28d9.svg)](https://github.com/phuocle/Dynamics-Crm-DevKit)

> **1-Click Managed Solution** that rescues **all OOB & Custom Pre-Filtered SSRS Reports** in Microsoft Dynamics 365 / Power Apps (Model-Driven Apps) after **Chrome 158+**, **Edge 159+**, **Firefox**, and **Safari** removed `XSLTProcessor` (eliminating `ReferenceError: ActiveXObject is not defined`) — **plus 1-Click Direct PDF Download** right from the Command Bar.

---

## Why This Exists

Starting with **Chrome 158** (Nov 2026) and **Edge 159** (Dec 2026), modern browsers removed legacy client-side `XSLTProcessor` support. In Dynamics 365 / Dataverse, opening any pre-filtered SSRS report (`enableprefiltering="1"`, i.e., `report.defaultfilter` is non-empty) invokes the legacy `Mscrm.FilterControl` (`advancedfindcontrol.js`), which falls back to `new ActiveXObject(...)` and crashes with a blank screen.

**Modern Report Viewer** solves this **without editing a single `.rdl` file**, without browser extensions, without GPO/Registry hacks, and without any external server:

- **100% Same-Origin & Client-Side**: Zero external endpoints, zero middleware servers, zero data leaves your Dataverse tenant.
- **Zero RDL Changes**: Works automatically with every OOB report (e.g., *User Summary*, *Account Summary*), custom FetchXML SSRS reports, subreports, and parameterized reports.
- **1-Click Download PDF**: Export any pre-filtered (1 record, multi-select, or all records) or custom report (using default RDL parameters) directly to `.pdf` from the Command Bar — no popup blockers, no extra tabs. Can be toggled on/off via Environment Variable.
- **Clean Managed Uninstall**: Ships as a single self-contained Managed Solution (`ModernReportViewer`) with only 3 WebResources, 3 Environment Variables, and 1 Global `ApplicationRibbon` customization. Uninstalling removes everything cleanly.

---

## Screenshots

| Main Grid (`Modern Reports` Flyout) | Record Form (`Modern Reports` Flyout) |
| :---: | :---: |
| ![Modern Reports on Main Grid](assets/modern-reports-grid.png) | ![Modern Reports on Form](assets/modern-reports-form.png) |

---

## Key Features

| Feature | Details |
| :--- | :--- |
| **Dynamic Global Command Bar (`Modern Reports`)** | Automatically appears on Form (`ExportData`) & Main Grid (`Management`) of every table that has ≥ 1 registered report (respects `reportvisibility` and `ObjectTypeCode`). Leaves Microsoft's OOB `Run Report` button untouched. |
| **Pre-Filtered, Non-Prefiltered, Subreport & Parameterized Support** | Supports single record (`eq`), multi-select N records (`in`), All Records, custom non-prefiltered reports (`p:RecordId`), nested SSRS subreports, and interactive SSRS parameter prompts. |
| **1-Click Download PDF (Configurable)** | Dedicated **Download PDF** section in the Command Bar flyout (clearly labeled by scope: *All Records*, *Selected: N*, or *Current Record*) + **Download PDF** button in the Viewer header. Uses same-origin `viewer.aspx` → `reportviewer.aspx` → `ExportUrlBase` + `Blob` with automatic retry and interactive fallback when required parameters have no default value. |
| **Fluent 2 Modern Report Viewer** | Clean header bar with **Selected / All Records** toggle, **Filter XML Drawer** (`CRM_Filter` live editor), **Download PDF**, **Reload**, and GitHub version/info button. |
| **Zero-Code Configuration** | Controlled via 3 Environment Variables: `pl_modern_report_allowed_apps`, `pl_modern_report_open_mode`, and `pl_modern_report_enable_pdf_download`. |

---

## How It Works (Architecture)

1. **Server-HTML Harvest (Zero Legacy JS Executed)**: Dataverse's `/crmreports/viewer/viewer.aspx` still succeeds on the server (`HTTP 200`) and emits `<form id="renderForm">` containing all server-generated SSRS parameters/tokens. `Modern Report Viewer` fetches that HTML via same-origin `fetch()` and parses `<form>` inputs with `DOMParser("text/html")` — zero legacy `advancedfindcontrol.js` ever runs.
2. **Standards-Based `CRM_Filter` Injection**: Uses `DOMParser("text/xml")` + `XMLSerializer` to inject single-record (`eq`), multi-select (`in`), or all-records FetchXML directly into `CRM_Filter`.
3. **Native SSRS Execution & Direct PDF Export**:
   - **View Mode**: Submits the harvested form directly into an `<iframe>` targeting `/CRMReports/rsviewer/reportviewer.aspx` (or loads non-prefiltered reports directly without POST).
   - **1-Click PDF Mode**: Same-origin `POST` to `/CRMReports/rsviewer/reportviewer.aspx` (preserving auth + `ARRAffinity` cookies and RDL default parameters) → extracts server-generated `"ExportUrlBase"` → appends `"PDF"` → fetches binary `Blob` → triggers `<a download="<ReportName>.pdf">`.

---

## Installation (1-Click Managed Solution)

1. Download **`ModernReportViewer_<version>_managed.zip`** from the [GitHub Releases](../../releases) page.
2. In Power Apps Maker Portal (`make.powerapps.com`), select your target environment → **Solutions** → **Import solution**.
3. Upload the Managed ZIP and click **Import**.
4. *(Optional)* Configure the 3 Environment Variables during import or in **Default Solution**:
   - **`pl_modern_report_allowed_apps`** *(String, default `""`)*: Leave empty to enable in all Model-Driven Apps, or provide app unique names separated by `,`, `;`, or newlines (e.g., `saleshub,customerservicehub` or `saleshub;customerservicehub`).
   - **`pl_modern_report_open_mode`** *(String, default `"tab"`)*: `tab` *(full browser tab)* or `dialog` *(92% modal dialog inside Dynamics 365)*.
   - **`pl_modern_report_enable_pdf_download`** *(Boolean, default `yes`)*: `yes` to show **Download PDF** options in the Command Bar flyout and Viewer header, or `no` to hide them.
5. Hard-refresh (`Ctrl + F5`) any Model-Driven App and click **Modern Reports** on any Form or Main Grid that has reports.

---

## Repository Structure

```text
ModernReport/
├── assets/                                        # README screenshots
├── src/
│   ├── Pl.ModernReport.slnx                       # Visual Studio / .NET solution
│   ├── DynamicsCrm.DevKit.Cli.json                # DynamicsCrm.DevKit CLI deploy & packager config
│   ├── Pl.ModernReport.WebResource/               # WebResource source project
│   │   ├── html/viewer.html                       # Fluent 2 Modern Report Viewer
│   │   ├── images/report.svg                      # Command Bar vector icon
│   │   ├── js/ribbon.js                           # Global ApplicationRibbon dynamic flyout & 1-Click PDF
│   │   └── deploy.debug.bat                       # Deploy & publish WebResources via DevKit CLI
│   └── Pl.ModernReport.SolutionPackager/          # Unpacked Dataverse solution XML for community audit
│       ├── Extract-Modern-Report-Viewer.bat       # Extract Managed + Unmanaged XML from Dataverse
│       ├── Extract-TEST.bat                       # Extract QA test solution XML (Account/Contact reports)
│       ├── ModernReportViewer/Both/               # Unpacked ModernReportViewer solution (XML + WebResources)
│       └── TEST/Both/                             # Unpacked TEST QA solution (App + 7 SSRS reports/subreports)
├── LICENSE                                        # MIT License
└── README.md
```

> Binary release packages (`ModernReportViewer_*_managed.zip` and `ModernReportViewer_*.zip`) are published exclusively on [GitHub Releases](../../releases) rather than committed to Git history.

---

## Solution Inventory (`ModernReportViewer`)

- **Publisher**: `PhuocLe` (`phuocle`, prefix `pl_`, option value prefix `88888`)
- **WebResources (`pl_/`)**:
  - `pl_/html/viewer.html` — Modern Report Viewer (HTML)
  - `pl_/images/report.svg` — Modern Reports icon (SVG)
  - `pl_/js/ribbon.js` — Global Ribbon handler & 1-Click PDF exporter (JS, namespace `PlModernReport`)
- **Environment Variables**:
  - `pl_modern_report_allowed_apps` *(String, default `""`)*
  - `pl_modern_report_open_mode` *(String, default `"tab"`)*
  - `pl_modern_report_enable_pdf_download` *(Boolean, default `yes`)*
- **Global Ribbon**: `ApplicationRibbon` (Component Type `50` — Form `ExportData` & Main Grid `Management` dynamic flyouts)

---

## Built with DynamicsCrm.DevKit (CLI & MCP)

This solution was built, deployed, and packaged end-to-end using [**DynamicsCrm.DevKit**](https://github.com/phuocle/Dynamics-Crm-DevKit) — an open-source Dynamics 365 / Dataverse developer toolkit by [Phuoc Le](https://github.com/phuocle):

- **Effortless Global `ApplicationRibbon` Deployment via DevKit MCP**: Deployed both Form (`ExportData`) and Main Grid (`Management`) dynamic flyouts (`add_flyout_dynamic`) in a single MCP tool call (`manage_commanding`) with automatic UCI fallback commands, async `PublishAll` tracking, and zero manual `RibbonDiffXml` hand-editing.
- **End-to-End Dataverse Lifecycle via DevKit MCP**: Managed publisher, solution, Environment Variables, solution component audits, and clean Managed/Unmanaged exports directly through `devkit mcp`.
- **Fast CLI Scaffolding, Deploy & SolutionPackager**: Scaffolded `Pl.ModernReport.WebResource` and `Pl.ModernReport.SolutionPackager` via `devkit new-project`, deployed WebResources in seconds via `devkit webresource`, authored QA SSRS reports & subreports via `devkit report`, and synced unpacked solution XML via `devkit solution`.

---

## Uninstalling

Go to **Solutions** → select **Modern Report Viewer** → **Delete**. Because the solution is Managed and self-contained, uninstalling removes all 3 WebResources, 3 Environment Variables, and `ApplicationRibbon` customizations cleanly.

---

## License

Released under the [MIT License](LICENSE). Built for the Dynamics 365 & Power Platform community by [Phuoc Le](https://github.com/phuocle).
