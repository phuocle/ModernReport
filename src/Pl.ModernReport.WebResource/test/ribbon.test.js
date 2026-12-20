import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const RIBBON_PATH = require.resolve("../js/ribbon.js");

const SAMPLE_FILTER_XML = `<ReportFilter><ReportEntity paramname="CRM_FilteredAccount"><fetch version="1.0"><entity name="account"><filter type="and"><condition attribute="accountid" operator="eq" /></filter></entity></fetch></ReportEntity></ReportFilter>`;
const MULTI_FILTER_XML = `<ReportFilter>
  <ReportEntity paramname="CRM_FilteredAccount"><fetch version="1.0"><entity name="account"><filter type="and"><condition attribute="name" operator="like" value="%test%" /></filter></entity></fetch></ReportEntity>
  <ReportEntity paramname="CRM_FilteredContact"><fetch version="1.0"><entity name="contact" /></fetch></ReportEntity>
  <ReportEntity paramname="CRM_FilteredTask"><fetch version="1.0"><entity name="task" /></fetch></ReportEntity>
  <ReportEntity paramname="CRM_FilteredLead"><fetch version="1.0"><entity name="lead" /></fetch></ReportEntity>
  <ReportEntity paramname="CRM_FilteredCase"><fetch version="1.0"><entity name="incident" /></fetch></ReportEntity>
  <ReportEntity paramname="CRM_FilteredExtra"><fetch version="1.0"><entity name="opportunity" /></fetch></ReportEntity>
</ReportFilter>`;

function loadRibbonFresh() {
  delete require.cache[RIBBON_PATH];
  return require(RIBBON_PATH);
}

function createMockXrm(overrides = {}) {
  return {
    WebApi: {
      retrieveMultipleRecords: vi.fn(async (entity) => {
        if (entity === "environmentvariabledefinition") {
          return {
            entities: [
              { schemaname: "pl_modern_report_allowed_apps", defaultvalue: "", "val.value": "test_app;saleshub" },
              { schemaname: "pl_modern_report_enable_pdf_download", defaultvalue: "yes", "val.value": "yes" }
            ]
          };
        }
        return {
          entities: [
            {
              reportid: "{11111111-1111-1111-1111-111111111111}",
              name: `Test <Account> & "Report" '1'`,
              defaultfilter: SAMPLE_FILTER_XML,
              reporttypecode: 1,
              bodyurl: ""
            },
            {
              reportid: "{22222222-2222-2222-2222-222222222222}",
              name: "External Link Report",
              defaultfilter: "",
              reporttypecode: 3,
              bodyurl: "https://example.com/report"
            }
          ]
        };
      }),
      retrieveRecord: vi.fn(async (_entity, id) => ({
        reportid: id,
        name: "Single Report",
        defaultfilter: SAMPLE_FILTER_XML,
        reporttypecode: 1,
        bodyurl: ""
      })),
      ...(overrides.WebApi || {})
    },
    Utility: {
      getGlobalContext: vi.fn(() => ({
        getCurrentAppProperties: vi.fn(async () => ({ uniqueName: "test_app" })),
        getClientUrl: vi.fn(() => "https://org.crm5.dynamics.com/")
      })),
      getEntityMetadata: vi.fn(async (logicalName) => ({
        ObjectTypeCode: logicalName === "account" ? 1 : 2,
        PrimaryIdAttribute: `${logicalName}id`,
        DisplayName: logicalName.charAt(0).toUpperCase() + logicalName.slice(1)
      })),
      showProgressIndicator: vi.fn(),
      closeProgressIndicator: vi.fn(),
      ...(overrides.Utility || {})
    },
    Navigation: {
      navigateTo: vi.fn(),
      openDialog: vi.fn(async () => ({
        parameters: {
          pl_action: "run",
          pl_fetchxml_1: `<fetch version="1.0"><entity name="account"><filter type="and"><condition attribute="name" operator="like" value="%Coffee%" /></filter></entity></fetch>`
        }
      })),
      openAlertDialog: vi.fn(async () => {}),
      ...(overrides.Navigation || {})
    }
  };
}

describe("PlModernReport (js/ribbon.js)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    globalThis.Xrm = createMockXrm();
    globalThis.XrmCore = undefined;
    globalThis.fetch = vi.fn();
    window.open = vi.fn();
    URL.createObjectURL = vi.fn(() => "blob:mock-pdf-url");
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    delete globalThis.Xrm;
    delete globalThis.XrmCore;
  });

  describe("Config loading, localStorage caching, and app allowlist", () => {
    it("loads config from Dataverse, writes to localStorage, and deduplicates concurrent calls", async () => {
      const { PlModernReport } = loadRibbonFresh();
      const [a, b] = await Promise.all([
        PlModernReport.CanShowReportButton(),
        PlModernReport.CanShowReportButton()
      ]);
      expect(a).toBe(true);
      expect(b).toBe(true);
      expect(Xrm.WebApi.retrieveMultipleRecords).toHaveBeenCalledTimes(1);

      const stored = JSON.parse(localStorage.getItem("pl_mr_env_cfg_v1"));
      expect(stored.allowedApps).toEqual(["test_app", "saleshub"]);
      expect(stored.enablePdfDownload).toBe(true);
    });

    it("returns immediately from localStorage and refreshes in background once per session", async () => {
      localStorage.setItem("pl_mr_env_cfg_v1", JSON.stringify({
        allowedApps: ["test_app"],
        enablePdfDownload: "not-bool"
      }));
      const { PlModernReport } = loadRibbonFresh();
      expect(await PlModernReport.CanShowReportButton()).toBe(true);
      expect(await PlModernReport.CanShowReportButton()).toBe(true);
      // Background refresh triggered only once
      await new Promise(r => setTimeout(r, 10));
      expect(Xrm.WebApi.retrieveMultipleRecords).toHaveBeenCalledTimes(1);
    });

    it("handles corrupted localStorage JSON, non-array allowedApps, and storage write errors", async () => {
      localStorage.setItem("pl_mr_env_cfg_v1", "{bad-json");
      let { PlModernReport } = loadRibbonFresh();
      expect(await PlModernReport.CanShowReportButton()).toBe(true);

      localStorage.setItem("pl_mr_env_cfg_v1", JSON.stringify({ allowedApps: "not-an-array" }));
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("QuotaExceeded"); });
      ({ PlModernReport } = loadRibbonFresh());
      expect(await PlModernReport.CanShowReportButton()).toBe(true);
    });

    it("parses boolean flags (false/0/no, true/1/yes, invalid, empty) and handles Dataverse config error", async () => {
      Xrm.WebApi.retrieveMultipleRecords = vi.fn(async () => ({
        entities: [
          { schemaname: "pl_modern_report_allowed_apps", defaultvalue: "" },
          { schemaname: "pl_modern_report_enable_pdf_download", "val.value": "0" }
        ]
      }));
      let { PlModernReport } = loadRibbonFresh();
      expect(await PlModernReport.CanShowReportButton()).toBe(true);
      expect(JSON.parse(localStorage.getItem("pl_mr_env_cfg_v1")).enablePdfDownload).toBe(false);

      // Invalid boolean falls back to default (true)
      localStorage.clear();
      Xrm.WebApi.retrieveMultipleRecords = vi.fn(async () => ({
        entities: [
          { schemaname: "pl_modern_report_enable_pdf_download", "val.value": "invalid_val" }
        ]
      }));
      ({ PlModernReport } = loadRibbonFresh());
      expect(await PlModernReport.CanShowReportButton()).toBe(true);
      expect(JSON.parse(localStorage.getItem("pl_mr_env_cfg_v1")).enablePdfDownload).toBe(true);

      // Unknown / empty response and fetch failure
      localStorage.clear();
      Xrm.WebApi.retrieveMultipleRecords = vi.fn(async () => { throw new Error("Network down"); });
      ({ PlModernReport } = loadRibbonFresh());
      expect(await PlModernReport.CanShowReportButton()).toBe(true);
    });

    it("blocks disallowed app, matches by displayName as well as uniqueName, and fails open when getCurrentAppProperties throws", async () => {
      Xrm.Utility.getGlobalContext = vi.fn(() => ({
        getCurrentAppProperties: vi.fn(async () => ({ uniqueName: "other_app", displayName: "Other App" }))
      }));
      let { PlModernReport } = loadRibbonFresh();
      expect(await PlModernReport.CanShowReportButton()).toBe(false);
      expect(await PlModernReport.CanShow({}, "account", "form")).toBe(false);

      // Matches by displayName (e.g. "Union Hub") even when uniqueName differs ("abiz_union_hub")
      localStorage.setItem("pl_mr_env_cfg_v1", JSON.stringify({
        allowedApps: ["union hub"],
        enablePdfDownload: true
      }));
      Xrm.Utility.getGlobalContext = vi.fn(() => ({
        getCurrentAppProperties: vi.fn(async () => ({ uniqueName: "abiz_union_hub", displayName: "Union Hub" }))
      }));
      ({ PlModernReport } = loadRibbonFresh());
      expect(await PlModernReport.CanShowReportButton()).toBe(true);

      Xrm.Utility.getGlobalContext = vi.fn(() => ({
        getCurrentAppProperties: vi.fn(async () => { throw new Error("No app"); })
      }));
      localStorage.clear();
      ({ PlModernReport } = loadRibbonFresh());
      expect(await PlModernReport.CanShowReportButton()).toBe(true);
    });

    it("falls back to parent.Xrm when global Xrm is undefined", async () => {
      const mockXrm = createMockXrm();
      const origParent = window.parent;
      delete globalThis.Xrm;
      Object.defineProperty(window, "parent", { configurable: true, value: { Xrm: mockXrm } });
      try {
        const { PlModernReport } = loadRibbonFresh();
        expect(await PlModernReport.CanShowReportButton()).toBe(true);
      } finally {
        Object.defineProperty(window, "parent", { configurable: true, value: origParent });
      }
    });
  });

  describe("CanShow, Populate, and SWR caching", () => {
    it("hides global flyout on report table, empty entity, or missing ObjectTypeCode", async () => {
      const { PlModernReport } = loadRibbonFresh();
      expect(await PlModernReport.CanShow({}, "report", "main_grid")).toBe(false);
      expect(await PlModernReport.CanShow({}, "", "form")).toBe(false);

      Xrm.Utility.getEntityMetadata = vi.fn(async () => ({ ObjectTypeCode: null }));
      expect(await PlModernReport.CanShow({}, "account", "form")).toBe(false);
    });

    it("resolves entity from control, deduplicates in-flight report queries, and handles query errors", async () => {
      const { PlModernReport } = loadRibbonFresh();
      const formCtrl = { data: { entity: { getEntityName: () => "account" } } };
      const gridCtrl = { getEntityName: () => "contact" };

      const [r1, r2] = await Promise.all([
        PlModernReport.CanShow(formCtrl, "", "form"),
        PlModernReport.CanShow(formCtrl, "", "form")
      ]);
      expect(r1).toBe(true);
      expect(r2).toBe(true);
      // Sequential call hits warm _reportCache directly
      expect(await PlModernReport.CanShow(formCtrl, "", "form")).toBe(true);
      expect(await PlModernReport.CanShow(gridCtrl, "", "main_grid")).toBe(true);

      // Query error returns empty / fallback
      Xrm.WebApi.retrieveMultipleRecords = vi.fn(async () => { throw new Error("Fail"); });
      expect(await PlModernReport.CanShow({}, "lead", "form")).toBe(false);
    });

    it("resolves specific activity entity (e.g. task) from URL etn when main_grid passes activitypointer", async () => {
      const { PlModernReport } = loadRibbonFresh();
      const origUrl = window.location.href;
      window.history.pushState({}, "", "/main.aspx?pagetype=entitylist&etn=task");
      try {
        expect(await PlModernReport.CanShow({}, "activitypointer", "main_grid")).toBe(true);
        expect(Xrm.Utility.getEntityMetadata).toHaveBeenCalledWith("task", []);

        // Cross-origin error reading window.top falls back to window.location.search (and handles inner error)
        const origUSP = globalThis.URLSearchParams;
        let calls = 0;
        globalThis.URLSearchParams = class extends origUSP {
          constructor(init) {
            calls++;
            if (calls === 1) throw new Error("Simulated top error");
            super(init);
          }
        };
        try {
          expect(await PlModernReport.CanShow({}, "activitypointer", "main_grid")).toBe(true);
        } finally {
          globalThis.URLSearchParams = origUSP;
        }
      } finally {
        window.history.pushState({}, "", origUrl);
      }
    });

    it("populates menu synchronously from warm cache and triggers SWR refresh when expired", async () => {
      const { PlModernReport } = loadRibbonFresh();
      await PlModernReport.CanShow({}, "account", "form");

      // Fresh synchronous populate on form with 4-part SourceControlId
      const props1 = { SourceControlId: "account|NoRelationship|Form|devkit.Flyout" };
      const syncRet = PlModernReport.Populate(props1, {}, "account", ["{aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa}"], "form");
      expect(syncRet).toBeUndefined();
      expect(props1.PopulationXML).toContain("Run on Current Record");
      expect(props1.PopulationXML).toContain("Run on All Records");
      expect(props1.PopulationXML).toContain("Download PDF (Current Record)");
      expect(props1.PopulationXML).toContain("account|NoRelationship|Form|pl.App.ModernReports.Form.Run.Command");

      // Expired cache -> still returns synchronously AND triggers background refresh
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 10 * 60 * 1000);
      const props2 = {};
      const swrRet = PlModernReport.Populate(props2, {}, "account", [], "form");
      expect(swrRet).toBeUndefined();
      expect(props2.PopulationXML).toContain("Run on Current Record");
      nowSpy.mockRestore();
      await new Promise(r => setTimeout(r, 10));
    });

    it("populates asynchronously on cold cache for main_grid (selected vs unselected, PDF disabled)", async () => {
      localStorage.setItem("pl_mr_env_cfg_v1", JSON.stringify({
        allowedApps: [],
        enablePdfDownload: true
      }));
      const { PlModernReport } = loadRibbonFresh();

      const propsAll = {};
      await PlModernReport.Populate(propsAll, {}, "account", [], "main_grid");
      expect(propsAll.PopulationXML).not.toContain("Run on Selected Records");
      expect(propsAll.PopulationXML).toContain("Download PDF (All Records)");

      const propsSel = {};
      PlModernReport.Populate(propsSel, {}, "account", ["id1", "id2"], "main_grid");
      expect(propsSel.PopulationXML).toContain("Run on Selected Records (2)");
      expect(propsSel.PopulationXML).toContain("Download PDF (Selected: 2)");

      // PDF disabled + no entityName fallback in resolveScopedCommand
      localStorage.setItem("pl_mr_env_cfg_v1", JSON.stringify({
        allowedApps: [],
        enablePdfDownload: false
      }));
      const { PlModernReport: Pl2 } = loadRibbonFresh();
      const propsNoPdf = {};
      await Pl2.Populate(propsNoPdf, {}, "", [], "main_grid");
      expect(propsNoPdf.PopulationXML).not.toContain("Download PDF");
    });
  });

  describe("Click, Filter Dialog, and Open Viewer", () => {
    it("ignores empty CommandValueId and opens viewer for selected form/grid records", async () => {
      const { PlModernReport } = loadRibbonFresh();
      await PlModernReport.Click({}, {}, "account", [], "form");
      expect(Xrm.Navigation.navigateTo).not.toHaveBeenCalled();

      await PlModernReport.CanShow({}, "account", "form");
      const props = {};
      PlModernReport.Populate(props, {}, "account", [], "form");

      // Click via SourceControlId map lookup (form)
      const formCtrl = { data: { entity: { getId: () => "{AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA}", getEntityName: () => "account" } } };
      await PlModernReport.Click(
        { SourceControlId: "account|NoRelationship|Form|pl.App.ModernReports.Form.Sel.0.11111111111111111111111111111111" },
        formCtrl,
        "",
        [],
        "form"
      );
      expect(Xrm.Navigation.navigateTo).toHaveBeenCalledTimes(1);
      const navArg = Xrm.Navigation.navigateTo.mock.calls[0][0];
      expect(navArg.webresourceName).toBe("pl_/html/viewer.html");
      expect(navArg.data).toContain("reportId=11111111-1111-1111-1111-111111111111");
      expect(navArg.data).toContain("recordIds=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");

      // Click with control.getEntityName() === "report" clears resolvedEntity
      await PlModernReport.Click(
        { CommandValueId: "11111111-1111-1111-1111-111111111111|selected|view" },
        { getEntityName: () => "report" },
        "",
        [],
        "main_grid"
      );
      expect(Xrm.Navigation.navigateTo.mock.calls[1][0].data).toContain("entity=&");
    });

    it("opens Web Link report (reporttypecode = 3) in a new browser tab", async () => {
      const { PlModernReport } = loadRibbonFresh();
      await PlModernReport.CanShow({}, "account", "form");
      await PlModernReport.Click(
        { CommandValueId: "22222222-2222-2222-2222-222222222222|all|view" },
        {},
        "account",
        [],
        "form"
      );
      expect(window.open).toHaveBeenCalledWith("https://example.com/report", "_blank", "noopener,noreferrer");

      // Web Link without bodyUrl falls back to viewer.aspx
      Xrm.WebApi.retrieveRecord = vi.fn(async () => ({
        reportid: "33333333-3333-3333-3333-333333333333",
        name: "Link No URL",
        defaultfilter: "",
        reporttypecode: 3,
        bodyurl: ""
      }));
      await PlModernReport.Click(
        { CommandValueId: "33333333-3333-3333-3333-333333333333|all|view" },
        {},
        "account",
        [],
        "form"
      );
      expect(window.open).toHaveBeenLastCalledWith(
        expect.stringContaining("/crmreports/viewer/viewer.aspx?action=run&id=%7b33333333-3333-3333-3333-333333333333%7d"),
        "_blank",
        "noopener,noreferrer"
      );
    });

    it("opens native Filter Dialog on All Records pre-filtered report (confirm, cancel, >5 slots, invalid fetch, error fallback)", async () => {
      Xrm.WebApi.retrieveRecord = vi.fn(async () => ({
        reportid: "44444444-4444-4444-4444-444444444444",
        name: "6-Entity Report",
        defaultfilter: MULTI_FILTER_XML,
        reporttypecode: 1
      }));
      Xrm.Utility.getEntityMetadata = vi.fn(async (name) => {
        if (name === "contact") throw new Error("Metadata error");
        return { DisplayName: name.toUpperCase() };
      });
      Xrm.Navigation.openDialog = vi.fn(async () => ({
        parameters: {
          pl_action: "run",
          pl_fetchxml_1: `<fetch version="1.0"><entity name="account"><filter type="and"><condition attribute="name" operator="like" value="%Updated%" /></filter></entity></fetch>`,
          pl_fetchxml_2: "",
          pl_fetchxml_3: "<invalid-xml"
        }
      }));

      const { PlModernReport } = loadRibbonFresh();
      await PlModernReport.Click(
        { CommandValueId: "44444444-4444-4444-4444-444444444444|all|view" },
        {},
        "account",
        [],
        "main_grid"
      );
      expect(Xrm.Navigation.openDialog).toHaveBeenCalledTimes(1);
      const dlgOptions = Xrm.Navigation.openDialog.mock.calls[0][1];
      expect(dlgOptions).toEqual({
        position: 2,
        width: { value: 75, unit: "%" },
        height: { value: 100, unit: "%" }
      });
      const dlgParams = Xrm.Navigation.openDialog.mock.calls[0][2];
      expect(dlgParams.pl_filter_count).toBe(5); // capped at MAX_FILTER_SLOTS
      expect(dlgParams.pl_label_1).toBe("ACCOUNT");
      expect(dlgParams.pl_label_2).toBe("contact"); // fallback on metadata error
      expect(Xrm.Navigation.navigateTo).toHaveBeenCalledTimes(1);
      expect(Xrm.Navigation.navigateTo.mock.calls[0][0].data).toContain("filterKey=pl_mrf_");

      // Cancel in dialog aborts opening viewer
      Xrm.Navigation.navigateTo.mockClear();
      Xrm.Navigation.openDialog = vi.fn(async () => ({ parameters: { pl_action: "cancel" } }));
      await PlModernReport.Click(
        { CommandValueId: "44444444-4444-4444-4444-444444444444|all|view" },
        {},
        "account",
        [],
        "main_grid"
      );
      expect(Xrm.Navigation.navigateTo).not.toHaveBeenCalled();

      // Dialog throws -> falls back gracefully and still opens viewer
      Xrm.Navigation.openDialog = vi.fn(async () => { throw new Error("Unsupported"); });
      await PlModernReport.Click(
        { CommandValueId: "44444444-4444-4444-4444-444444444444|all|view" },
        {},
        "account",
        [],
        "main_grid"
      );
      expect(Xrm.Navigation.navigateTo).toHaveBeenCalledTimes(1);
    });

    it("handles filter dialog edge cases (no openDialog, invalid XML, empty ReportEntity) and >20 IDs storage fallbacks", async () => {
      const { PlModernReport } = loadRibbonFresh();
      // > 20 IDs with localStorage -> sessionStorage -> direct recordIds fallback
      const manyIds = Array.from({ length: 22 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`);
      await PlModernReport.CanShow({}, "account", "main_grid");
      await PlModernReport.Click(
        { CommandValueId: "11111111-1111-1111-1111-111111111111|selected|view" },
        {},
        "account",
        manyIds,
        "main_grid"
      );
      expect(Xrm.Navigation.navigateTo.mock.calls[0][0].data).toContain("ctxKey=pl_mr_");

      // localStorage throws -> sessionStorage fallback for both filterKey and ctxKey
      const origSetItem = Storage.prototype.setItem;
      const lsOnlySpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (k, v) {
        if (this === localStorage) throw new Error("Blocked");
        return origSetItem.call(this, k, v);
      });
      await PlModernReport.Click(
        { CommandValueId: "11111111-1111-1111-1111-111111111111|all|view" },
        {},
        "account",
        manyIds,
        "main_grid"
      );
      expect(Xrm.Navigation.navigateTo.mock.calls[1][0].data).toContain("filterKey=pl_mrf_");
      expect(Xrm.Navigation.navigateTo.mock.calls[1][0].data).toContain("ctxKey=pl_mr_");
      lsOnlySpy.mockRestore();

      // Both localStorage and sessionStorage throw -> falls back to direct recordIds
      const bothSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Blocked"); });
      await PlModernReport.Click(
        { CommandValueId: "11111111-1111-1111-1111-111111111111|all|view" },
        {},
        "account",
        manyIds,
        "main_grid"
      );
      expect(Xrm.Navigation.navigateTo.mock.calls[2][0].data).toContain("recordIds=");
      bothSpy.mockRestore();

      // openFilterDialog early returns: invalid XML, missing fetch/name, no openDialog
      Xrm.WebApi.retrieveRecord = vi.fn(async () => ({
        reportid: "55555555-5555-5555-5555-555555555555",
        name: "Bad XML",
        defaultfilter: "<ReportFilter><broken",
        reporttypecode: 1
      }));
      await PlModernReport.RunSelectedReport(["55555555-5555-5555-5555-555555555555"]);
      expect(Xrm.Navigation.navigateTo).toHaveBeenCalledTimes(4);

      Xrm.WebApi.retrieveRecord = vi.fn(async () => ({
        reportid: "66666666-6666-6666-6666-666666666666",
        name: "Empty Entity",
        defaultfilter: "<ReportFilter><ReportEntity><fetch><entity /></fetch></ReportEntity></ReportFilter>",
        reporttypecode: 1
      }));
      await PlModernReport.RunSelectedReport(["66666666-6666-6666-6666-666666666666"]);

      delete Xrm.Navigation.openDialog;
      await PlModernReport.RunSelectedReport(["11111111-1111-1111-1111-111111111111"]);
    });
  });

  describe("1-Click PDF Download (buildCrmFilter + extractReportPdfExportUrl + retries)", () => {
    it("downloads PDF for single record, multi-select (in), and all records via ExportUrlBase and ReportSession fallback", async () => {
      vi.useFakeTimers();
      const { PlModernReport } = loadRibbonFresh();
      await PlModernReport.CanShow({}, "account", "main_grid");

      const mockPdfBlob = new Blob(["%PDF-1.4"], { type: "application/pdf" });
      globalThis.fetch = vi.fn()
        // 1. viewer.aspx
        .mockResolvedValueOnce({
          ok: true,
          text: async () => `<form id="renderForm" action="/CRMReports/rsviewer/reportviewer.aspx"><input name="id" value="1" /></form>`
        })
        // 2. reportviewer.aspx (ExportUrlBase with Format=)
        .mockResolvedValueOnce({
          ok: true,
          text: async () => `{"ExportUrlBase":"/Reserved.ReportViewerWebControl.axd?ReportSession=abc\\u0026Format="}`
        })
        // 3. PDF download
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers({ "content-type": "application/pdf" }),
          blob: async () => mockPdfBlob
        });

      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
      await PlModernReport.Click(
        { CommandValueId: "11111111-1111-1111-1111-111111111111|selected|pdf" },
        {},
        "account",
        ["{aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa}"],
        "main_grid"
      );
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(Xrm.Utility.closeProgressIndicator).toHaveBeenCalled();
      vi.advanceTimersByTime(10000);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-pdf-url");

      // Multi-select + relative action + ReportSession/ControlID fallback
      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          text: async () => `<form action="rsviewer/reportviewer.aspx"><input name="token" value="t" /></form>`
        })
        .mockResolvedValueOnce({
          ok: true,
          text: async () => `ReportSession=sess123&amp;ControlID=ctrl456`
        })
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers({ "content-type": "application/octet-stream" }),
          blob: async () => mockPdfBlob
        });

      await PlModernReport.Click(
        { CommandValueId: "11111111-1111-1111-1111-111111111111|selected|pdf" },
        {},
        "account",
        ["aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"],
        "main_grid"
      );
      expect(clickSpy).toHaveBeenCalledTimes(2);

      // All records + ExportUrlBase without trailing Format= + http action + invalid JSON escape fallback
      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          text: async () => `<form action="https://org.crm5.dynamics.com/CRMReports/rsviewer/reportviewer.aspx"></form>`
        })
        .mockResolvedValueOnce({
          ok: true,
          text: async () => `{"ExportUrlBase":"https://org.crm5.dynamics.com/export\\x?a=1"}`
        })
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers({ "content-type": "application/pdf" }),
          blob: async () => mockPdfBlob
        });

      await PlModernReport.Click(
        { CommandValueId: "11111111-1111-1111-1111-111111111111|all|pdf" },
        {},
        "account",
        [],
        "main_grid"
      );
      expect(clickSpy).toHaveBeenCalledTimes(3);
      vi.useRealTimers();
    });

    it("falls back to interactive viewer when report requires parameters (missing ExportUrlBase/ReportSession)", async () => {
      const { PlModernReport } = loadRibbonFresh();
      await PlModernReport.CanShow({}, "account", "main_grid");

      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          text: async () => `<form id="renderForm"></form>`
        })
        .mockResolvedValueOnce({
          ok: true,
          text: async () => `<html><body>Enter parameter value</body></html>`
        });

      await PlModernReport.Click(
        { CommandValueId: "11111111-1111-1111-1111-111111111111|all|pdf" },
        {},
        "account",
        [],
        "main_grid"
      );
      expect(Xrm.Navigation.navigateTo).toHaveBeenCalledTimes(1);
    });

    it("retries and shows alert dialog on viewer HTTP error, missing form, rsviewer HTTP error, invalid XML, or bad PDF content-type", async () => {
      const { PlModernReport } = loadRibbonFresh();
      await PlModernReport.CanShow({}, "account", "main_grid");

      // 1. viewer.aspx 500
      globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });
      await PlModernReport.Click({ CommandValueId: "11111111-1111-1111-1111-111111111111|all|pdf" }, {}, "account", [], "main_grid");
      expect(Xrm.Navigation.openAlertDialog).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Download PDF Failed" }));

      // 2. missing <form>
      globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => `<html>no form</html>` });
      await PlModernReport.Click({ CommandValueId: "11111111-1111-1111-1111-111111111111|all|pdf" }, {}, "account", [], "main_grid");
      expect(Xrm.Navigation.openAlertDialog.mock.calls.at(-1)[0].text).toContain("renderForm");

      // 3. reportviewer.aspx 502
      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: async () => `<form id="renderForm"></form>` })
        .mockResolvedValueOnce({ ok: false, status: 502 })
        .mockResolvedValueOnce({ ok: true, text: async () => `<form id="renderForm"></form>` })
        .mockResolvedValueOnce({ ok: false, status: 502 });
      await PlModernReport.Click({ CommandValueId: "11111111-1111-1111-1111-111111111111|all|pdf" }, {}, "account", [], "main_grid");
      expect(Xrm.Navigation.openAlertDialog.mock.calls.at(-1)[0].text).toContain("HTTP 502");

      // 4. PDF export returns text/html error
      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: async () => `<form id="renderForm"></form>` })
        .mockResolvedValueOnce({ ok: true, text: async () => `{"ExportUrlBase":"relative/export?Format="}` })
        .mockResolvedValueOnce({ ok: true, headers: new Headers({ "content-type": "text/html" }) })
        .mockResolvedValueOnce({ ok: true, text: async () => `<form id="renderForm"></form>` })
        .mockResolvedValueOnce({ ok: true, text: async () => `{"ExportUrlBase":"relative/export?Format="}` })
        .mockResolvedValueOnce({ ok: false, status: 403, headers: new Headers() });
      await PlModernReport.Click({ CommandValueId: "11111111-1111-1111-1111-111111111111|all|pdf" }, {}, "account", [], "main_grid");
      expect(Xrm.Navigation.openAlertDialog.mock.calls.at(-1)[0].text).toContain("PDF export failed");

      // 5. Invalid defaultfilter XML throws in buildCrmFilter + sanitizePdfFileName all-forbidden fallback
      Xrm.WebApi.retrieveMultipleRecords = vi.fn(async (ent) => {
        if (ent === "report") {
          return { entities: [{ reportid: "77777777-7777-7777-7777-777777777777", name: "***///???", defaultfilter: "<bad", reporttypecode: 1 }] };
        }
        return { entities: [] };
      });
      const { PlModernReport: Pl2 } = loadRibbonFresh();
      await Pl2.CanShow({}, "account", "main_grid");
      globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => `<form id="renderForm"></form>` });
      await Pl2.Click({ CommandValueId: "77777777-7777-7777-7777-777777777777|all|pdf" }, {}, "account", [], "main_grid");
      expect(Xrm.Navigation.openAlertDialog.mock.calls.at(-1)[0].text).toContain(`"Report"`);
      expect(Xrm.Navigation.openAlertDialog.mock.calls.at(-1)[0].text).toContain("Invalid report defaultfilter XML");
    });
  });

  describe("Reports Area: RunSelectedReport and OpenReportRecordItem", () => {
    it("RunSelectedReport handles empty id, retrieve error, non-prefiltered, and pre-filtered cancel/confirm", async () => {
      const { PlModernReport } = loadRibbonFresh();
      await PlModernReport.RunSelectedReport([]);
      expect(Xrm.Navigation.navigateTo).not.toHaveBeenCalled();

      Xrm.WebApi.retrieveRecord = vi.fn(async () => { throw new Error("404"); });
      await PlModernReport.RunSelectedReport(["88888888-8888-8888-8888-888888888888"]);
      expect(Xrm.Navigation.navigateTo).not.toHaveBeenCalled();

      Xrm.WebApi.retrieveRecord = vi.fn(async () => ({
        reportid: "88888888-8888-8888-8888-888888888888",
        name: "No Pre-Filter",
        defaultfilter: "",
        reporttypecode: 1
      }));
      await PlModernReport.RunSelectedReport("88888888-8888-8888-8888-888888888888");
      expect(Xrm.Navigation.navigateTo).toHaveBeenCalledTimes(1);
      // Second call hits _reportMetaMap TTL cache
      await PlModernReport.RunSelectedReport(["88888888-8888-8888-8888-888888888888"]);
      expect(Xrm.WebApi.retrieveRecord).toHaveBeenCalledTimes(1);

      // Pre-filtered cancelled
      Xrm.Navigation.navigateTo.mockClear();
      Xrm.WebApi.retrieveRecord = vi.fn(async () => ({
        reportid: "99999999-9999-9999-9999-999999999999",
        name: "Pre-Filtered",
        defaultfilter: SAMPLE_FILTER_XML,
        reporttypecode: 1
      }));
      Xrm.Navigation.openDialog = vi.fn(async () => ({ parameters: { pl_action: "cancel" } }));
      await PlModernReport.RunSelectedReport(["99999999-9999-9999-9999-999999999999"]);
      expect(Xrm.Navigation.navigateTo).not.toHaveBeenCalled();
    });

    it("OpenReportRecordItem redirects to Modern Report Viewer in allowed apps, otherwise delegates to XrmCore", async () => {
      localStorage.setItem("pl_mr_env_cfg_v1", JSON.stringify({
        allowedApps: ["test_app"],
        enablePdfDownload: true
      }));
      const oobSpy = vi.fn();
      globalThis.XrmCore = { Commands: { RunReport: { openRecordItem: oobSpy } } };

      let { PlModernReport } = loadRibbonFresh();
      await PlModernReport.OpenReportRecordItem({}, [{ Id: "{11111111-1111-1111-1111-111111111111}" }]);
      expect(Xrm.Navigation.navigateTo).toHaveBeenCalledTimes(1);
      expect(oobSpy).not.toHaveBeenCalled();

      // Disallowed app -> delegates to XrmCore.Commands.RunReport.openRecordItem
      Xrm.Utility.getGlobalContext = vi.fn(() => ({
        getCurrentAppProperties: vi.fn(async () => ({ uniqueName: "other_app" }))
      }));
      ({ PlModernReport } = loadRibbonFresh());
      await PlModernReport.OpenReportRecordItem({ grid: 1 }, [{ id: "11111111-1111-1111-1111-111111111111" }]);
      expect(oobSpy).toHaveBeenCalledTimes(1);

      // XrmCore throws -> silently caught
      oobSpy.mockImplementation(() => { throw new Error("OOB error"); });
      await expect(PlModernReport.OpenReportRecordItem({}, null)).resolves.toBeUndefined();
    });
  });

  describe("PlModernReportFilterDialog", () => {
    function createFormContext(attrs = {}, controls = {}) {
      return {
        getAttribute: vi.fn((name) => (name in attrs ? { getValue: () => attrs[name], setValue: vi.fn((v) => { attrs[name] = v; }) } : null)),
        getControl: vi.fn((name) => controls[name] || null),
        ui: { close: vi.fn() }
      };
    }

    it("OnLoad hides pl_header_subtitle and configures visible/hidden filter slots", () => {
      const { PlModernReportFilterDialog } = loadRibbonFresh();
      const subCtrl = { setVisible: vi.fn() };
      const controls = { pl_header_subtitle: subCtrl };
      for (let i = 1; i <= 5; i++) {
        controls[`pl_filter_lbl_${i}`] = { setLabel: vi.fn(), setVisible: vi.fn() };
        controls[`pl_advfind_${i}`] = { setVisible: vi.fn() };
      }
      const fc = createFormContext({
        pl_filter_count: 3,
        pl_label_1: "Account",
        pl_entity_2: "contact"
        // slot 3 falls back to "Filter 3"
      }, controls);

      PlModernReportFilterDialog.OnLoad({ getFormContext: () => fc });
      expect(subCtrl.setVisible).toHaveBeenCalledWith(false);
      expect(controls.pl_filter_lbl_1.setLabel).toHaveBeenCalledWith("Account");
      expect(controls.pl_filter_lbl_2.setLabel).toHaveBeenCalledWith("contact");
      expect(controls.pl_filter_lbl_3.setLabel).toHaveBeenCalledWith("Filter 3");
      expect(controls.pl_filter_lbl_3.setVisible).toHaveBeenCalledWith(true);
      expect(controls.pl_advfind_3.setVisible).toHaveBeenCalledWith(true);
      expect(controls.pl_filter_lbl_4.setVisible).toHaveBeenCalledWith(false);
      expect(controls.pl_advfind_5.setVisible).toHaveBeenCalledWith(false);
    });

    it("OnRun validates filter slots (shows alert on invalid) and sets pl_action='run' + closes when valid", () => {
      const { PlModernReportFilterDialog } = loadRibbonFresh();

      // Invalid with custom error message
      const attrsBad = { pl_filter_count: 2, pl_isvalid_1: true, pl_isvalid_2: false, pl_errmsg_2: "Missing value" };
      const fcBad = createFormContext(attrsBad);
      PlModernReportFilterDialog.OnRun({ getFormContext: () => fcBad });
      expect(Xrm.Navigation.openAlertDialog).toHaveBeenCalledWith({ title: "Invalid Filter", text: "Missing value" });
      expect(fcBad.ui.close).not.toHaveBeenCalled();

      // Invalid with default error message + parent.Xrm fallback
      const mockParentXrm = createMockXrm();
      const origParent = window.parent;
      delete globalThis.Xrm;
      Object.defineProperty(window, "parent", { configurable: true, value: { Xrm: mockParentXrm } });
      try {
        const fcBad2 = createFormContext({ pl_filter_count: 1, pl_isvalid_1: false, pl_errmsg_1: "" });
        PlModernReportFilterDialog.OnRun({ getFormContext: () => fcBad2 });
        expect(mockParentXrm.Navigation.openAlertDialog).toHaveBeenCalledWith({
          title: "Invalid Filter",
          text: "Filter 1 contains invalid conditions."
        });
      } finally {
        Object.defineProperty(window, "parent", { configurable: true, value: origParent });
      }
      globalThis.Xrm = createMockXrm();

      // Valid -> sets pl_action = "run" and closes
      const attrsOk = { pl_filter_count: 1, pl_isvalid_1: true, pl_action: "" };
      const fcOk = createFormContext(attrsOk);
      PlModernReportFilterDialog.OnRun({ getFormContext: () => fcOk });
      expect(attrsOk.pl_action).toBe("run");
      expect(fcOk.ui.close).toHaveBeenCalledTimes(1);
    });

    it("OnCancel sets pl_action='cancel' and closes dialog", () => {
      const { PlModernReportFilterDialog } = loadRibbonFresh();
      const attrs = { pl_action: "" };
      const fc = createFormContext(attrs);
      PlModernReportFilterDialog.OnCancel({ getFormContext: () => fc });
      expect(attrs.pl_action).toBe("cancel");
      expect(fc.ui.close).toHaveBeenCalledTimes(1);
    });
  });
});
