//@ts-check
"use strict";

var PlModernReport = (function () {
  "use strict";

  const VIEWER_WEBRESOURCE = "pl_/html/viewer.html";
  const ICON_WEBRESOURCE = "pl_/images/report.svg";
  const FILTER_DIALOG_NAME = "pl_modern_report_filter_dialog";
  const MAX_FILTER_SLOTS = 5;
  const ENV_ALLOWED_APPS = "pl_modern_report_allowed_apps";
  const ENV_ENABLE_PDF = "pl_modern_report_enable_pdf_download";
  const ENV_HIDE_OOB = "pl_modern_report_hide_oob_buttons";
  const CONFIG_STORAGE_KEY = "pl_mr_env_cfg_v1";
  const FORM_RUN_CMD = "pl.App.ModernReports.Form.Run.Command";
  const GRID_RUN_CMD = "pl.App.ModernReports.Grid.Run.Command";
  const CACHE_TTL_MS = 5 * 60 * 1000;

  const _reportCache = new Map();
  const _inFlightReports = new Map();
  const _itemActionMap = new Map();
  const _reportMetaMap = new Map();
  let _configPromise = null;
  let _configRefreshStarted = false;
  let _cachedConfig = readConfigFromStorage() || { allowedApps: [], enablePdfDownload: true, hideOobButtons: false };

  function getXrm() {
    // @ts-ignore
    return typeof Xrm !== "undefined" ? Xrm : parent.Xrm;
  }

  function escapeXml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function cleanGuid(v) {
    return String(v || "").replace(/[{}]/g, "").trim().toLowerCase();
  }

  function sanitizePdfFileName(name) {
    const cleaned = String(name || "Report")
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return cleaned || "Report";
  }

  function parseBooleanFlag(rawVal, defaultVal) {
    const s = String(rawVal ?? "").trim().toLowerCase();
    if (!s) return defaultVal;
    if (s === "no" || s === "false" || s === "0") return false;
    if (s === "yes" || s === "true" || s === "1") return true;
    return defaultVal;
  }

  function readConfigFromStorage() {
    try {
      const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.allowedApps)) return null;
      return {
        allowedApps: parsed.allowedApps,
        enablePdfDownload: typeof parsed.enablePdfDownload === "boolean" ? parsed.enablePdfDownload : true,
        hideOobButtons: typeof parsed.hideOobButtons === "boolean" ? parsed.hideOobButtons : false
      };
    } catch {
      return null;
    }
  }

  function writeConfigToStorage(cfg) {
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify({
        allowedApps: Array.isArray(cfg.allowedApps) ? cfg.allowedApps : [],
        enablePdfDownload: Boolean(cfg.enablePdfDownload),
        hideOobButtons: Boolean(cfg.hideOobButtons),
        ts: Date.now()
      }));
    } catch {}
  }

  async function fetchConfigFromDataverse() {
    const cfg = { allowedApps: [], enablePdfDownload: true, hideOobButtons: false };
    try {
      const xrm = getXrm();
      const fetchXml = [
        '<fetch no-lock="true">',
        '  <entity name="environmentvariabledefinition">',
        '    <attribute name="schemaname" />',
        '    <attribute name="defaultvalue" />',
        '    <filter type="or">',
        `      <condition attribute="schemaname" operator="eq" value="${ENV_ALLOWED_APPS}" />`,
        `      <condition attribute="schemaname" operator="eq" value="${ENV_ENABLE_PDF}" />`,
        `      <condition attribute="schemaname" operator="eq" value="${ENV_HIDE_OOB}" />`,
        '    </filter>',
        '    <link-entity name="environmentvariablevalue" from="environmentvariabledefinitionid" to="environmentvariabledefinitionid" link-type="outer" alias="val">',
        '      <attribute name="value" />',
        '    </link-entity>',
        '  </entity>',
        '</fetch>'
      ].join("");
      const res = await xrm.WebApi.retrieveMultipleRecords("environmentvariabledefinition", `?fetchXml=${encodeURIComponent(fetchXml)}`);
      for (const row of (res?.entities || [])) {
        const schema = String(row.schemaname || "").toLowerCase();
        const rawVal = String(row["val.value"] ?? row.defaultvalue ?? "").trim();
        if (schema === ENV_ALLOWED_APPS && rawVal) {
          cfg.allowedApps = rawVal.split(/[,;\r\n]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
        } else if (schema === ENV_ENABLE_PDF && rawVal) {
          cfg.enablePdfDownload = parseBooleanFlag(rawVal, true);
        } else if (schema === ENV_HIDE_OOB && rawVal) {
          cfg.hideOobButtons = parseBooleanFlag(rawVal, false);
        }
      }
      _cachedConfig = cfg;
      writeConfigToStorage(cfg);
    } catch {
      // Keep existing cached/default config on transient failure
    }
    return _cachedConfig;
  }

  async function loadConfig() {
    const stored = readConfigFromStorage();
    if (stored) {
      _cachedConfig = stored;
      // Instant 0ms return from localStorage; quietly refresh once per page session in background
      if (!_configRefreshStarted) {
        _configRefreshStarted = true;
        fetchConfigFromDataverse().catch(() => {});
      }
      return stored;
    }
    if (_configPromise) return _configPromise;
    _configRefreshStarted = true;
    _configPromise = fetchConfigFromDataverse().finally(() => { _configPromise = null; });
    return _configPromise;
  }

  async function isAllowedInCurrentApp() {
    const cfg = await loadConfig();
    if (!cfg.allowedApps || cfg.allowedApps.length === 0) return true;
    try {
      const app = await getXrm().Utility.getGlobalContext().getCurrentAppProperties();
      const current = String(app?.uniqueName || "").trim().toLowerCase();
      return cfg.allowedApps.includes(current);
    } catch {
      return true;
    }
  }

  async function getReportsForEntity(entityName, surface, forceRefresh) {
    const logicalName = String(entityName || "").trim().toLowerCase();
    if (!logicalName) return [];
    const visibilityCode = surface === "main_grid" ? 3 : 2; // 2 = Forms, 3 = Lists
    const cacheKey = `${logicalName}|${visibilityCode}`;
    const cached = _reportCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) return cached.reports;
    if (_inFlightReports.has(cacheKey)) return _inFlightReports.get(cacheKey);

    const requestPromise = (async () => {
      try {
        const xrm = getXrm();
        const meta = await xrm.Utility.getEntityMetadata(logicalName, []);
        const etc = meta?.ObjectTypeCode;
        const pk = meta?.PrimaryIdAttribute || `${logicalName}id`;
        if (!etc) return [];

        const fetchXml = [
          '<fetch distinct="true" no-lock="true">',
          '  <entity name="report">',
          '    <attribute name="reportid" />',
          '    <attribute name="name" />',
          '    <attribute name="defaultfilter" />',
          '    <attribute name="reporttypecode" />',
          '    <attribute name="bodyurl" />',
          '    <filter type="and">',
          '      <condition attribute="parentreportid" operator="null" />',
          '    </filter>',
          '    <order attribute="name" descending="false" />',
          '    <link-entity name="reportentity" from="reportid" to="reportid" link-type="inner">',
          '      <filter type="and">',
          `        <condition attribute="objecttypecode" operator="eq" value="${etc}" />`,
          '      </filter>',
          '    </link-entity>',
          '    <link-entity name="reportvisibility" from="reportid" to="reportid" link-type="inner">',
          '      <filter type="and">',
          `        <condition attribute="visibilitycode" operator="eq" value="${visibilityCode}" />`,
          '      </filter>',
          '    </link-entity>',
          '  </entity>',
          '</fetch>'
        ].join("");

        const res = await xrm.WebApi.retrieveMultipleRecords("report", `?fetchXml=${encodeURIComponent(fetchXml)}`);
        const reports = (res?.entities || [])
          .map(r => {
            const typeCode = Number(r.reporttypecode ?? 1);
            const item = {
              id: cleanGuid(r.reportid),
              name: String(r.name || "Report"),
              defaultfilter: String(r.defaultfilter || ""),
              hasPreFilter: Boolean(r.defaultfilter && String(r.defaultfilter).trim().length > 0),
              reportTypeCode: Number.isFinite(typeCode) ? typeCode : 1, // 1=SSRS, 2=Other File, 3=Web Link
              bodyUrl: String(r.bodyurl || "").trim(),
              etc,
              pk
            };
            if (item.id) _reportMetaMap.set(item.id, item);
            return item;
          })
          .filter(r => r.id.length > 0);

        _reportCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, reports });
        return reports;
      } catch {
        return cached?.reports || [];
      } finally {
        _inFlightReports.delete(cacheKey);
      }
    })();

    _inFlightReports.set(cacheKey, requestPromise);
    return requestPromise;
  }

  function resolveScopedCommand(commandProperties, entityName, surface, baseCmd) {
    const parts = String(commandProperties?.SourceControlId || "").split("|");
    if (parts.length > 3) {
      return `${parts[0]}|${parts[1]}|${parts[2]}|${baseCmd}`;
    }
    const area = surface === "main_grid" ? "HomePageGrid" : "Form";
    return entityName ? `${entityName}|NoRelationship|${area}|${baseCmd}` : baseCmd;
  }

  function buildCrmFilter(defaultFilterXml, targetEntity, primaryIdAttr, ids, mode) {
    if (!defaultFilterXml || !defaultFilterXml.trim()) return "";
    const xmlDoc = new DOMParser().parseFromString(defaultFilterXml, "text/xml");
    if (xmlDoc.querySelector("parsererror")) {
      throw new Error("Invalid report defaultfilter XML.");
    }
    const reportEntities = Array.from(xmlDoc.getElementsByTagName("ReportEntity"));
    const matched = reportEntities.find(re => {
      const ent = re.getElementsByTagName("entity")[0];
      return ent && String(ent.getAttribute("name") || "").toLowerCase() === targetEntity;
    }) || reportEntities[0];

    if (mode === "selected" && ids.length > 0 && matched) {
      const ent = matched.getElementsByTagName("entity")[0];
      if (ent) {
        Array.from(ent.childNodes)
          .filter(n => n.nodeType === 1 && n.nodeName === "filter")
          .forEach(f => ent.removeChild(f));

        const filterEl = xmlDoc.createElement("filter");
        filterEl.setAttribute("type", "and");
        const condEl = xmlDoc.createElement("condition");
        condEl.setAttribute("attribute", primaryIdAttr);
        if (ids.length === 1) {
          condEl.setAttribute("operator", "eq");
          condEl.setAttribute("value", "{" + ids[0].toUpperCase() + "}");
        } else {
          condEl.setAttribute("operator", "in");
          for (const id of ids) {
            const valEl = xmlDoc.createElement("value");
            valEl.textContent = "{" + id.toUpperCase() + "}";
            condEl.appendChild(valEl);
          }
        }
        filterEl.appendChild(condEl);
        ent.appendChild(filterEl);
      }
    } else if (mode === "all") {
      Array.from(xmlDoc.getElementsByTagName("condition")).forEach(c => {
        const op = String(c.getAttribute("operator") || "").toLowerCase();
        const hasVal = (c.hasAttribute("value") && c.getAttribute("value") !== "") ||
          c.getElementsByTagName("value").length > 0;
        if ((op === "eq" || op === "in") && !hasVal && c.parentNode) {
          c.parentNode.removeChild(c);
        }
      });
    }
    return new XMLSerializer().serializeToString(xmlDoc);
  }

  function extractReportPdfExportUrl(rsHtml, clientUrl, safeBaseName) {
    const exportBaseMatch = rsHtml.match(/"ExportUrlBase"\s*:\s*"([^"]+)"/i);
    if (exportBaseMatch && exportBaseMatch[1]) {
      let baseUrl = exportBaseMatch[1];
      try {
        baseUrl = JSON.parse(`"${baseUrl}"`);
      } catch {
        baseUrl = baseUrl.replace(/\\u0026/gi, "&").replace(/\\\//g, "/");
      }
      const absoluteBase = baseUrl.startsWith("http")
        ? baseUrl
        : (baseUrl.startsWith("/") ? `${clientUrl}${baseUrl}` : `${clientUrl}/${baseUrl}`);
      return /Format=$/i.test(absoluteBase) ? `${absoluteBase}PDF` : `${absoluteBase}&Format=PDF`;
    }
    const normalized = rsHtml.replace(/\\u0026/gi, "&").replace(/&amp;/gi, "&");
    const sessionMatch = normalized.match(/ReportSession=([^&"'\s<>\\]+)/i);
    const controlMatch = normalized.match(/ControlID=([^&"'\s<>\\]+)/i);
    if (sessionMatch && controlMatch) {
      return `${clientUrl}/Reserved.ReportViewerWebControl.axd?ReportSession=${encodeURIComponent(sessionMatch[1])}&ControlID=${encodeURIComponent(controlMatch[1])}&Culture=1033&UICulture=1033&ReportStack=1&OpType=Export&FileName=${encodeURIComponent(safeBaseName)}&ContentDisposition=AlwaysAttachment&Format=PDF`;
    }
    return null;
  }

  function buildMenuXml(commandProperties, entityName, reports, surface, selectedCount) {
    const isGrid = surface === "main_grid";
    const prefix = isGrid ? "pl.App.ModernReports.Grid" : "pl.App.ModernReports.Form";
    const baseCmd = isGrid ? GRID_RUN_CMD : FORM_RUN_CMD;
    const scopedCmd = resolveScopedCommand(commandProperties, entityName, surface, baseCmd);

    const sections = [];
    const hasSelection = !isGrid || selectedCount > 0;

    if (hasSelection) {
      const selectedBtns = reports.map((r, idx) => {
        const val = `${r.id}|selected|view`;
        const ctrlId = `${prefix}.Sel.${idx}.${r.id.replace(/-/g, "")}`;
        _itemActionMap.set(ctrlId, val);
        const label = escapeXml(r.name);
        return `<Button Id="${ctrlId}" Command="${escapeXml(scopedCmd)}" CommandValueId="${escapeXml(val)}" LabelText="${label}" ToolTipTitle="${label}" ToolTipDescription="Run on current/selected record(s)" Image16by16="$webresource:${ICON_WEBRESOURCE}" Image32by32="$webresource:${ICON_WEBRESOURCE}" ModernImage="$webresource:${ICON_WEBRESOURCE}" Sequence="${(idx + 1) * 10}" />`;
      }).join("");
      const secTitle = isGrid ? `Run on Selected Records (${selectedCount})` : "Run on Current Record";
      sections.push(`<MenuSection Id="${prefix}.SecSelected" Title="${escapeXml(secTitle)}" Sequence="10" DisplayMode="Menu16"><Controls Id="${prefix}.CtrlSelected">${selectedBtns}</Controls></MenuSection>`);
    }

    if (reports.length > 0) {
      const allBtns = reports.map((r, idx) => {
        const val = `${r.id}|all|view`;
        const ctrlId = `${prefix}.All.${idx}.${r.id.replace(/-/g, "")}`;
        _itemActionMap.set(ctrlId, val);
        const label = escapeXml(r.name);
        return `<Button Id="${ctrlId}" Command="${escapeXml(scopedCmd)}" CommandValueId="${escapeXml(val)}" LabelText="${label}" ToolTipTitle="${label}" ToolTipDescription="Run on all records" Image16by16="$webresource:${ICON_WEBRESOURCE}" Image32by32="$webresource:${ICON_WEBRESOURCE}" ModernImage="$webresource:${ICON_WEBRESOURCE}" Sequence="${(idx + 1) * 10}" />`;
      }).join("");
      sections.push(`<MenuSection Id="${prefix}.SecAll" Title="Run on All Records" Sequence="20" DisplayMode="Menu16"><Controls Id="${prefix}.CtrlAll">${allBtns}</Controls></MenuSection>`);
    }

    if (_cachedConfig.enablePdfDownload) {
      const ssrsReports = reports.filter(r => r.reportTypeCode === 1);
      if (ssrsReports.length > 0) {
        const pdfMode = hasSelection ? "selected" : "all";
        const pdfSecTitle = !hasSelection
          ? "Download PDF (All Records)"
          : (isGrid ? `Download PDF (Selected: ${selectedCount})` : "Download PDF (Current Record)");
        const pdfBtns = ssrsReports.map((r, idx) => {
          const val = `${r.id}|${pdfMode}|pdf`;
          const ctrlId = `${prefix}.Pdf.${idx}.${r.id.replace(/-/g, "")}`;
          _itemActionMap.set(ctrlId, val);
          const label = escapeXml(`${r.name} (PDF)`);
          const tip = escapeXml(`Click to download PDF: ${r.name}`);
          return `<Button Id="${ctrlId}" Command="${escapeXml(scopedCmd)}" CommandValueId="${escapeXml(val)}" LabelText="${label}" ToolTipTitle="${label}" ToolTipDescription="${tip}" Image16by16="$webresource:${ICON_WEBRESOURCE}" Image32by32="$webresource:${ICON_WEBRESOURCE}" ModernImage="$webresource:${ICON_WEBRESOURCE}" Sequence="${(idx + 1) * 10}" />`;
        }).join("");
        sections.push(`<MenuSection Id="${prefix}.SecPdf" Title="${escapeXml(pdfSecTitle)}" Sequence="30" DisplayMode="Menu16"><Controls Id="${prefix}.CtrlPdf">${pdfBtns}</Controls></MenuSection>`);
      }
    }

    return `<Menu Id="${prefix}.Menu">${sections.join("")}</Menu>`;
  }

  function parseReportFilter(defaultFilterXml) {
    if (!defaultFilterXml || !defaultFilterXml.trim()) return null;
    const xmlDoc = new DOMParser().parseFromString(defaultFilterXml, "text/xml");
    if (xmlDoc.querySelector("parsererror")) return null;
    const reportEntities = Array.from(xmlDoc.getElementsByTagName("ReportEntity"));
    const items = [];
    for (const re of reportEntities) {
      const fetchEl = re.getElementsByTagName("fetch")[0];
      const entEl = fetchEl ? fetchEl.getElementsByTagName("entity")[0] : null;
      const entName = String(entEl?.getAttribute("name") || "").trim().toLowerCase();
      if (!fetchEl || !entName) continue;
      items.push({
        reportEntityNode: re,
        fetchNode: fetchEl,
        paramName: String(re.getAttribute("paramname") || ""),
        entityName: entName,
        fetchXml: new XMLSerializer().serializeToString(fetchEl)
      });
    }
    return { xmlDoc, items };
  }

  async function resolveEntityDisplayName(entityLogicalName) {
    try {
      const meta = await getXrm().Utility.getEntityMetadata(entityLogicalName, []);
      return meta?.DisplayName || entityLogicalName;
    } catch {
      return entityLogicalName;
    }
  }

  async function openFilterDialog(reportMeta) {
    const xrm = getXrm();
    if (!xrm?.Navigation?.openDialog || !reportMeta?.defaultfilter) {
      return { confirmed: true, customFilterXml: "" };
    }
    const parsed = parseReportFilter(reportMeta.defaultfilter);
    if (!parsed || parsed.items.length === 0) {
      return { confirmed: true, customFilterXml: "" };
    }

    const activeItems = parsed.items.slice(0, MAX_FILTER_SLOTS);
    const displayNames = await Promise.all(activeItems.map(it => resolveEntityDisplayName(it.entityName)));

    const dialogParameters = {
      pl_report_name: String(reportMeta.name || "Report"),
      pl_filter_count: activeItems.length,
      pl_action: ""
    };

    for (let i = 1; i <= MAX_FILTER_SLOTS; i++) {
      const item = activeItems[i - 1];
      dialogParameters[`pl_entity_${i}`] = item ? item.entityName : "";
      dialogParameters[`pl_label_${i}`] = item ? displayNames[i - 1] : `Filter ${i}`;
      dialogParameters[`pl_fetchxml_${i}`] = item ? item.fetchXml : "";
      dialogParameters[`pl_isvalid_${i}`] = true;
      dialogParameters[`pl_errmsg_${i}`] = "";
    }

    const viewW = (window.top && window.top.innerWidth) || window.innerWidth || 1280;
    const viewH = (window.top && window.top.innerHeight) || window.innerHeight || 800;
    const dialogOptions = {
      position: 1,
      width: Math.max(760, Math.round(viewW * 0.8)),
      height: Math.min(Math.round(viewH * 0.85), Math.max(520, 260 + activeItems.length * 185))
    };

    try {
      const result = await xrm.Navigation.openDialog(FILTER_DIALOG_NAME, dialogOptions, dialogParameters);
      const outParams = result?.parameters || {};
      if (String(outParams.pl_action || "").toLowerCase() !== "run") {
        return { confirmed: false, customFilterXml: "" };
      }

      for (let i = 0; i < activeItems.length; i++) {
        const updatedFetch = String(outParams[`pl_fetchxml_${i + 1}`] || "").trim();
        if (!updatedFetch) continue;
        const fDoc = new DOMParser().parseFromString(updatedFetch, "text/xml");
        const newFetchEl = !fDoc.querySelector("parsererror") ? fDoc.getElementsByTagName("fetch")[0] : null;
        if (newFetchEl && activeItems[i].fetchNode.parentNode) {
          const imported = parsed.xmlDoc.importNode(newFetchEl, true);
          activeItems[i].fetchNode.parentNode.replaceChild(imported, activeItems[i].fetchNode);
        }
      }

      return {
        confirmed: true,
        customFilterXml: new XMLSerializer().serializeToString(parsed.xmlDoc)
      };
    } catch {
      // Fallback if dialog is unavailable or unsupported in current client
      return { confirmed: true, customFilterXml: "" };
    }
  }

  async function openViewer(reportId, entityName, ids, runMode, customFilterXml) {
    const meta = _reportMetaMap.get(reportId);
    // Web Link reports (reporttypecode = 3) often block iframe embedding via X-Frame-Options -> open directly in new tab
    if (meta && meta.reportTypeCode === 3) {
      const xrm = getXrm();
      const clientUrl = xrm.Utility.getGlobalContext().getClientUrl().replace(/\/+$/, "");
      const targetUrl = meta.bodyUrl || `${clientUrl}/crmreports/viewer/viewer.aspx?action=run&id=%7b${encodeURIComponent(reportId)}%7d`;
      window.open(targetUrl, "_blank", "noopener,noreferrer");
      return;
    }

    const cfg = _cachedConfig || await loadConfig();
    const queryObj = {
      reportId,
      entity: entityName,
      mode: runMode,
      enablePdf: cfg.enablePdfDownload ? "1" : "0"
    };
    if (customFilterXml && String(customFilterXml).trim()) {
      const filterKey = `pl_mrf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const filterPayload = JSON.stringify({ xml: String(customFilterXml).trim(), exp: Date.now() + 10 * 60 * 1000 });
      try {
        localStorage.setItem(filterKey, filterPayload);
        queryObj.filterKey = filterKey;
      } catch {
        try {
          sessionStorage.setItem(filterKey, String(customFilterXml).trim());
          queryObj.filterKey = filterKey;
        } catch {}
      }
    }
    if (ids.length > 20) {
      const ctxKey = `pl_mr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const payload = JSON.stringify({ ids: ids.join(","), exp: Date.now() + 10 * 60 * 1000 });
      try {
        localStorage.setItem(ctxKey, payload);
        queryObj.ctxKey = ctxKey;
      } catch {
        try {
          sessionStorage.setItem(ctxKey, ids.join(","));
          queryObj.ctxKey = ctxKey;
        } catch {
          queryObj.recordIds = ids.join(",");
        }
      }
    } else {
      queryObj.recordIds = ids.join(",");
    }

    const dataQuery = new URLSearchParams(queryObj).toString();
    const xrm = getXrm();
    xrm.Navigation.navigateTo(
      { pageType: "webresource", webresourceName: VIEWER_WEBRESOURCE, data: dataQuery },
      { target: 2, width: { value: 100, unit: "%" }, height: { value: 100, unit: "%" }, position: 1, title: "Modern Report Viewer" }
    );
  }

  async function downloadReportAsPdf(reportId, entityName, ids, runMode) {
    const xrm = getXrm();
    const meta = _reportMetaMap.get(reportId);
    const safeBaseName = sanitizePdfFileName(meta?.name || "Report");
    const clientUrl = String(xrm.Utility.getGlobalContext().getClientUrl() || "").replace(/\/+$/, "");

    xrm.Utility.showProgressIndicator(`Downloading PDF: ${safeBaseName}...`);
    try {
      let viewerUrl = `${clientUrl}/crmreports/viewer/viewer.aspx?action=run&id=%7b${encodeURIComponent(reportId)}%7d`;
      if (meta?.hasPreFilter && runMode === "selected" && ids.length > 0 && meta.etc) {
        viewerUrl += `&context=records&recordstype=${meta.etc}&records=${encodeURIComponent(ids.map(id => "{" + id.toUpperCase() + "}").join(";"))}`;
      }

      const maxAttempts = 2;
      let lastError = null;
      let missingSession = false;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const viewerRes = await fetch(viewerUrl, { credentials: "same-origin" });
          if (!viewerRes.ok) throw new Error(`viewer.aspx returned HTTP ${viewerRes.status}`);
          const viewerHtml = await viewerRes.text();
          const doc = new DOMParser().parseFromString(viewerHtml, "text/html");
          const forms = Array.from(doc.querySelectorAll("form"));
          const targetForm = forms.find(f => /rsviewer/i.test(f.getAttribute("action") || ""))
            || doc.getElementById("renderForm")
            || forms[0];
          if (!targetForm) throw new Error("Could not locate SSRS renderForm in viewer.aspx response.");

          const actionAttr = targetForm.getAttribute("action") || "/CRMReports/rsviewer/reportviewer.aspx";
          const actionUrl = actionAttr.startsWith("http")
            ? actionAttr
            : (actionAttr.startsWith("/") ? `${clientUrl}${actionAttr}` : `${clientUrl}/crmreports/viewer/${actionAttr}`);

          const postFields = {};
          Array.from(targetForm.querySelectorAll("input, textarea, select")).forEach(el => {
            const name = el.getAttribute("name");
            if (name) postFields[name] = el.value ?? el.getAttribute("value") ?? "";
          });

          if (meta?.hasPreFilter) {
            postFields["CRM_Filter"] = buildCrmFilter(meta.defaultfilter, entityName, meta.pk, ids, runMode);
            postFields["CRM_FilterText"] = runMode === "selected" && ids.length > 0
              ? `${entityName}: ${ids.length} selected record(s)`
              : `${entityName}: All records`;
          }

          const body = new URLSearchParams();
          for (const [k, v] of Object.entries(postFields)) body.append(k, String(v));

          const rsRes = await fetch(actionUrl, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: body.toString()
          });
          if (!rsRes.ok) throw new Error(`reportviewer.aspx returned HTTP ${rsRes.status}`);
          const rsHtml = await rsRes.text();

          const exportUrl = extractReportPdfExportUrl(rsHtml, clientUrl, safeBaseName);
          if (!exportUrl) {
            missingSession = true;
            throw new Error("Report requires interactive parameter input before PDF export.");
          }

          const pdfRes = await fetch(exportUrl, { credentials: "same-origin" });
          const contentType = String(pdfRes.headers.get("content-type") || "").toLowerCase();
          if (!pdfRes.ok || (!contentType.includes("pdf") && !contentType.includes("octet-stream"))) {
            throw new Error(`PDF export failed (HTTP ${pdfRes.status}, content-type: ${contentType || "unknown"}).`);
          }

          const blob = await pdfRes.blob();
          const blobUrl = URL.createObjectURL(blob);
          try {
            const a = document.createElement("a");
            a.href = blobUrl;
            a.download = `${safeBaseName}.pdf`;
            a.style.display = "none";
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
          } finally {
            setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
          }
          return;
        } catch (err) {
          lastError = err instanceof Error ? err : new Error(String(err));
          if (missingSession) break;
        }
      }

      if (missingSession) {
        await openViewer(reportId, entityName, ids, runMode);
        return;
      }
      throw lastError || new Error("Unable to download report PDF.");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await xrm.Navigation.openAlertDialog({
        title: "Download PDF Failed",
        text: `Could not export "${safeBaseName}" to PDF.\n\n${message}`
      });
    } finally {
      xrm.Utility.closeProgressIndicator();
    }
  }

  async function getReportById(reportId) {
    const id = cleanGuid(reportId);
    if (!id) return null;
    const cached = _reportMetaMap.get(id);
    if (cached && cached._fetchedAt && (Date.now() - cached._fetchedAt) < CACHE_TTL_MS) {
      return cached;
    }
    try {
      const xrm = getXrm();
      const r = await xrm.WebApi.retrieveRecord("report", id, "?$select=reportid,name,defaultfilter,reporttypecode,bodyurl");
      const typeCode = Number(r?.reporttypecode ?? 1);
      const item = {
        id: cleanGuid(r?.reportid || id),
        name: String(r?.name || "Report"),
        defaultfilter: String(r?.defaultfilter || ""),
        hasPreFilter: Boolean(r?.defaultfilter && String(r.defaultfilter).trim().length > 0),
        reportTypeCode: Number.isFinite(typeCode) ? typeCode : 1,
        bodyUrl: String(r?.bodyurl || "").trim(),
        etc: null,
        pk: "",
        _fetchedAt: Date.now()
      };
      if (item.id) _reportMetaMap.set(item.id, item);
      return item;
    } catch {
      return cached || null;
    }
  }

  async function canShowReportButton() {
    return await isAllowedInCurrentApp();
  }

  async function showOobReportButton() {
    const cfg = await loadConfig();
    if (!cfg.hideOobButtons) return true;
    const allowed = await isAllowedInCurrentApp();
    return !allowed;
  }

  async function openReportRecordItem(selectedControl, selectedItemReferences) {
    const cfg = await loadConfig();
    const allowed = await isAllowedInCurrentApp();
    if (cfg.hideOobButtons && allowed) {
      const firstRef = Array.isArray(selectedItemReferences) ? selectedItemReferences[0] : selectedItemReferences;
      const targetId = cleanGuid(firstRef?.Id || firstRef?.id || firstRef);
      if (targetId) {
        await runSelectedReport([targetId]);
        return;
      }
    }
    try {
      // @ts-ignore
      const xrmCore = typeof XrmCore !== "undefined" ? XrmCore : window.parent?.XrmCore;
      if (xrmCore?.Commands?.RunReport?.openRecordItem) {
        return xrmCore.Commands.RunReport.openRecordItem(selectedControl, selectedItemReferences);
      }
    } catch {}
  }

  async function runSelectedReport(selectedIds) {
    const targetId = cleanGuid(Array.isArray(selectedIds) ? selectedIds[0] : selectedIds);
    if (!targetId) return;
    const meta = await getReportById(targetId);
    if (!meta) return;

    let customFilterXml = "";
    if (meta.hasPreFilter && meta.reportTypeCode === 1) {
      const dlgRes = await openFilterDialog(meta);
      if (!dlgRes.confirmed) return;
      customFilterXml = dlgRes.customFilterXml || "";
    }

    await openViewer(targetId, "", [], "all", customFilterXml);
  }

  async function canShow(control, entityName, surface) {
    if (!(await isAllowedInCurrentApp())) return false;
    const resolvedEntity = String(entityName || control?.data?.entity?.getEntityName?.() || control?.getEntityName?.() || "").trim().toLowerCase();
    // On the report table itself, use the dedicated "Run Modern Report" button instead of the global flyout
    if (resolvedEntity === "report") return false;
    const mode = surface === "main_grid" ? "main_grid" : "form";
    const reports = await getReportsForEntity(resolvedEntity, mode);
    return reports.length > 0;
  }

  function populate(commandProperties, control, entityName, selectedIds, surface) {
    const mode = surface === "main_grid" ? "main_grid" : "form";
    const resolvedEntity = String(entityName || control?.data?.entity?.getEntityName?.() || control?.getEntityName?.() || "").trim().toLowerCase();
    const selCount = Array.isArray(selectedIds) ? selectedIds.length : 0;
    const visibilityCode = mode === "main_grid" ? 3 : 2;
    const cacheKey = `${resolvedEntity}|${visibilityCode}`;
    const cached = _reportCache.get(cacheKey);
    if (cached && cached.reports.length > 0) {
      // Stale-While-Revalidate: always populate synchronously to avoid UCI overflow menu getting stuck on "Loading..."
      commandProperties.PopulationXML = buildMenuXml(commandProperties, resolvedEntity, cached.reports, mode, selCount);
      if (cached.expiresAt <= Date.now()) {
        getReportsForEntity(resolvedEntity, mode, true).catch(() => {});
      }
      return;
    }
    return getReportsForEntity(resolvedEntity, mode).then(reports => {
      commandProperties.PopulationXML = buildMenuXml(commandProperties, resolvedEntity, reports, mode, selCount);
    });
  }

  async function click(commandProperties, control, entityName, selectedIds, surface) {
    const sourceId = String(commandProperties?.SourceControlId || "");
    const shortSourceId = sourceId.includes("|") ? (sourceId.split("|").pop() || "") : sourceId;
    const rawVal = commandProperties?.CommandValueId
      || _itemActionMap.get(sourceId)
      || _itemActionMap.get(shortSourceId)
      || "";
    const [reportId, runMode = "selected", actionType = "view"] = String(rawVal).split("|");
    const cleanReportId = cleanGuid(reportId);
    if (!cleanReportId) return;

    const rawEntity = String(entityName || control?.data?.entity?.getEntityName?.() || control?.getEntityName?.() || "").trim().toLowerCase();
    const resolvedEntity = rawEntity === "report" ? "" : rawEntity;
    let ids = [];
    if (resolvedEntity) {
      if (surface === "main_grid") {
        ids = (Array.isArray(selectedIds) ? selectedIds : []).map(cleanGuid).filter(Boolean);
      } else {
        const formId = cleanGuid(control?.data?.entity?.getId?.() || (Array.isArray(selectedIds) ? selectedIds[0] : ""));
        if (formId) ids = [formId];
      }
    }

    if (actionType === "pdf") {
      await downloadReportAsPdf(cleanReportId, resolvedEntity, ids, runMode);
      return;
    }

    let customFilterXml = "";
    const meta = _reportMetaMap.get(cleanReportId) || await getReportById(cleanReportId);
    if (runMode === "all" && meta?.hasPreFilter && meta?.reportTypeCode === 1) {
      const dlgRes = await openFilterDialog(meta);
      if (!dlgRes.confirmed) return;
      customFilterXml = dlgRes.customFilterXml || "";
    }

    await openViewer(cleanReportId, resolvedEntity, ids, runMode, customFilterXml);
  }

  return {
    CanShow: canShow,
    Populate: populate,
    Click: click,
    CanShowReportButton: canShowReportButton,
    RunSelectedReport: runSelectedReport,
    ShowOobReportButton: showOobReportButton,
    OpenReportRecordItem: openReportRecordItem
  };
})();

var PlModernReportFilterDialog = (function () {
  "use strict";

  const MAX_SLOTS = 5;

  function onLoad(executionContext) {
    const formContext = executionContext.getFormContext();
    const reportName = String(formContext.getAttribute("pl_report_name")?.getValue() || "Modern Report Viewer");
    const count = Math.max(0, Math.min(MAX_SLOTS, Number(formContext.getAttribute("pl_filter_count")?.getValue() || 0)));

    const subCtrl = formContext.getControl("pl_header_subtitle");
    if (subCtrl && typeof subCtrl.setVisible === "function") {
      subCtrl.setVisible(false);
    }

    for (let i = 1; i <= MAX_SLOTS; i++) {
      const isVisible = i <= count;
      const lblCtrl = formContext.getControl(`pl_filter_lbl_${i}`);
      const afCtrl = formContext.getControl(`pl_advfind_${i}`);
      if (isVisible) {
        const labelText = String(
          formContext.getAttribute(`pl_label_${i}`)?.getValue()
          || formContext.getAttribute(`pl_entity_${i}`)?.getValue()
          || `Filter ${i}`
        );
        if (lblCtrl && typeof lblCtrl.setLabel === "function") lblCtrl.setLabel(labelText);
        if (lblCtrl && typeof lblCtrl.setVisible === "function") lblCtrl.setVisible(true);
        if (afCtrl && typeof afCtrl.setVisible === "function") afCtrl.setVisible(true);
      } else {
        if (lblCtrl && typeof lblCtrl.setVisible === "function") lblCtrl.setVisible(false);
        if (afCtrl && typeof afCtrl.setVisible === "function") afCtrl.setVisible(false);
      }
    }
  }

  function onRun(executionContext) {
    const formContext = executionContext.getFormContext();
    const count = Math.max(0, Math.min(MAX_SLOTS, Number(formContext.getAttribute("pl_filter_count")?.getValue() || 0)));

    for (let i = 1; i <= count; i++) {
      const isValid = formContext.getAttribute(`pl_isvalid_${i}`)?.getValue();
      if (isValid === false) {
        const errMsg = String(formContext.getAttribute(`pl_errmsg_${i}`)?.getValue() || `Filter ${i} contains invalid conditions.`);
        const xrm = typeof Xrm !== "undefined" ? Xrm : parent.Xrm;
        if (xrm?.Navigation?.openAlertDialog) {
          xrm.Navigation.openAlertDialog({ title: "Invalid Filter", text: errMsg });
        }
        return;
      }
    }

    formContext.getAttribute("pl_action")?.setValue("run");
    formContext.ui.close();
  }

  function onCancel(executionContext) {
    const formContext = executionContext.getFormContext();
    formContext.getAttribute("pl_action")?.setValue("cancel");
    formContext.ui.close();
  }

  return {
    OnLoad: onLoad,
    OnRun: onRun,
    OnCancel: onCancel
  };
})();
