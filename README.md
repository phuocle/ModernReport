# Modern Report Viewer for Dynamics 365 / Dataverse

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Dynamics%20365%20%7C%20Dataverse-0f6cbd.svg)](#)
[![Zero RDL Edits](https://img.shields.io/badge/RDL%20Changes-Zero-15803d.svg)](#)

> **1-Click Managed Solution** that rescues **all OOB & Custom Pre-Filtered SSRS Reports** in Microsoft Dynamics 365 / Power Apps (Model-Driven Apps) after **Chrome 158+**, **Edge 159+**, **Firefox**, and **Safari** removed `XSLTProcessor` (eliminating `ReferenceError: ActiveXObject is not defined`) — **plus 1-Click Direct PDF Download** right from the Command Bar.

---

## Why This Exists

Starting with **Chrome 158** (Nov 2026) and **Edge 159** (Dec 2026), modern browsers removed legacy client-side `XSLTProcessor` support. In Dynamics 365 / Dataverse, opening any pre-filtered SSRS report (`enableprefiltering="1"`, i.e., `report.defaultfilter` is non-empty) invokes the legacy `Mscrm.FilterControl` (`advancedfindcontrol.js`), which falls back to `new ActiveXObject(...)` and crashes with a blank screen.

**Modern Report Viewer** solves this **without editing a single `.rdl` file**, without browser extensions, without GPO/Registry hacks, and without any external server:

- **100% Same-Origin & Client-Side**: Zero external endpoints, zero middleware servers, zero data leaves your Dataverse tenant.
- **Zero RDL Changes**: Works automatically with every OOB report (e.g., *User Summary*, *Account Summary*) and every custom FetchXML SSRS report.
- **1-Click Download PDF**: Export any pre-filtered (1 record, multi-select, or all records) or custom report (using default RDL parameters) directly to `.pdf` from the Ribbon — no popup blockers, no extra tabs.
- **Clean Managed Uninstall**: Ships as a single self-contained Managed Solution (`ModernReportViewer`) with only 3 WebResources, 2 Environment Variables, and 1 Global `ApplicationRibbon` customization. Uninstall removes everything cleanly.

---

## Key Features

| Feature | Details |
| :--- | :--- |
| **Dynamic Global Command Bar (`Reports (Modern)`)** | Automatically appears on Form & Main Grid of every table that has ≥ 1 registered report (respects `reportvisibility` and `ObjectTypeCode`). Leaves Microsoft's OOB `Run Report` button untouched. |
| **Pre-Filtered & Non-Prefiltered Support** | Supports single record (`eq`), multi-select N records (`in`), All Records, and custom non-prefiltered reports (`p:RecordId`). |
| **1-Click Download PDF** | Dedicated **Download PDF** section in the Ribbon flyout + **Download PDF** button in the Viewer header. Uses same-origin `viewer.aspx` → `reportviewer.aspx` → `ExportUrlBase` + `Blob` with automatic retry and interactive fallback when required parameters have no default value. |
| **Fluent 2 Modern Report Viewer** | Clean header bar with **Selected / All Records** toggle, **Filter XML Drawer** (`CRM_Filter` live editor), **Download PDF**, and **Reload**. |
| **Zero-Code Configuration** | Controlled via 2 Environment Variables: `pl_modern_report_allowed_apps` (scope to specific apps or all apps) and `pl_modern_report_open_mode` (`tab` or `dialog`). |

---

## How It Works (Architecture)

1. **Server-HTML Harvest (Zero Legacy JS Executed)**: Dataverse's `/crmreports/viewer/viewer.aspx` still succeeds on the server (`HTTP 200`) and emits `<form id="renderForm">` containing all server-generated SSRS parameters/tokens. `Modern Report Viewer` fetches that HTML via same-origin `fetch()` and parses `<form>` inputs with `DOMParser("text/html")` — zero legacy `advancedfindcontrol.js` ever runs.
2. **Standards-Based `CRM_Filter` Injection**: Uses `DOMParser("text/xml")` + `XMLSerializer` to inject single-record (`eq`), multi-select (`in`), or all-records FetchXML directly into `CRM_Filter`.
3. **Native SSRS Execution & Direct PDF Export**:
   - **View Mode**: Submits the harvested form directly into an `<iframe>` targeting `/CRMReports/rsviewer/reportviewer.aspx`.
   - **1-Click PDF Mode**: Same-origin `POST` to `/CRMReports/rsviewer/reportviewer.aspx` (preserving auth + `ARRAffinity` cookies and RDL default parameters) → extracts server-generated `"ExportUrlBase"` → appends `"PDF"` → fetches binary `Blob` → triggers `<a download="<ReportName>.pdf">`.

For the full technical specification and interactive Fluent 2 UI preview, open [`docs/modern-ssrs-report-viewer-spec.html`](docs/modern-ssrs-report-viewer-spec.html).

---

## Installation (1-Click Managed Solution)

1. Download **`ModernReportViewer_1_0_0_0_managed.zip`** from the [Releases](../../releases) page (or `release/`).
2. In Power Apps Maker Portal (`make.powerapps.com`), select your target environment → **Solutions** → **Import solution**.
3. Upload the Managed ZIP and click **Import**.
4. *(Optional)* Configure the 2 Environment Variables during import or in **Default Solution**:
   - **`pl_modern_report_allowed_apps`**: Leave empty to enable in all Model-Driven Apps, or provide comma-separated app unique names (e.g., `saleshub,customerservicehub`).
   - **`pl_modern_report_open_mode`**: `tab` *(default — full browser tab)* or `dialog` *(92% modal dialog inside Dynamics 365)*.
5. Hard-refresh (`Ctrl + F5`) any Model-Driven App and click **Reports (Modern)** on any Form or Main Grid that has reports.

---

## Repository Structure

```text
ModernReport/
├── docs/
│   ├── modern-ssrs-report-viewer-spec.html        # Full architecture, Fluent 2 interactive mockup & production code
│   └── modern-ssrs-report-viewer-ai-playbook.md   # Step-by-step build, deploy, verify & export playbook
├── src/
│   └── modernreport/                              # WebResource sources (report.svg, viewer.html, ribbon.js)
├── solution/                                      # Unpacked Dataverse solution XML for transparent community audit
├── release/                                       # Exported Managed & Unmanaged solution ZIP packages
├── LICENSE                                        # MIT License
└── README.md
```

---

## Solution Inventory (`ModernReportViewer`)

- **Publisher**: `PhuocLe` (`phuocle`, prefix `pl_`, option value prefix `88888`)
- **WebResources (`pl_/modernreport/`)**: `report.svg`, `viewer.html`, `ribbon.js`
- **Environment Variables**: `pl_modern_report_allowed_apps`, `pl_modern_report_open_mode`
- **Global Ribbon**: `ApplicationRibbon` (Component Type `50` — Form `ExportData` & Main Grid `Management` dynamic flyouts)

---

## Uninstalling

Go to **Solutions** → select **Modern Report Viewer** → **Delete**. Because the solution is Managed and self-contained, uninstalling removes all 3 WebResources, 2 Environment Variables, and `ApplicationRibbon` customizations cleanly.

---

## License

Released under the [MIT License](LICENSE). Built for the Dynamics 365 & Power Platform community by [Phuoc Le](https://github.com/phuocle).
