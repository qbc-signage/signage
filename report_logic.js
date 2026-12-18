/* Daily and weekly PowerPoint progress reports (Office / Head Manager, on a PC).
   Follows Saleem's ZF-091 deck: magenta cover, Summary slide, Works Summary list,
   then one slide per job with the first Before work photo and the After: front of sign photo of sign 1.
   Pure functions: work in the browser and in Node (tests). */
(function (root) {
  "use strict";

  var MAGENTA = "8B2D58", TAN = "D6C28A", BLUE = "4472C4", ORANGE = "ED7D31", HEAD_FILL = "D0D8E7", GREY = "666666";
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var LIST_HEAD = ["Slide", "OBJECT ID", "Work Order", "Asset Name", "Zone", "Coordinates", "PWA ENG."];
  var JOB_HEAD = ["OBJECT ID", "Work Order", "Asset Name", "Zone", "Coordinates", "PWA ENG."];
  var LIST_ROWS = 14;   // job rows per Works Summary slide

  // ---------- dates (all report days are Qatar days, UTC+3) ----------
  function qatarDate(iso, startHour) {   // work day of a timestamp: Qatar day of (time minus the working-hours start hour); 0 = plain Qatar calendar day
    if (!iso) return "";
    var t = Date.parse(iso); if (isNaN(t)) return String(iso).slice(0, 10);
    return new Date(t + (3 - (Number(startHour) || 0)) * 3600 * 1000).toISOString().slice(0, 10);
  }
  function qatarToday(startHour) { return qatarDate(new Date().toISOString(), startHour); }
  function addDays(d, n) { var t = Date.parse(d + "T00:00:00Z"); return new Date(t + n * 86400000).toISOString().slice(0, 10); }
  function dayName(d) { return DAYS[new Date(Date.parse(d + "T00:00:00Z")).getUTCDay()]; }
  function fmtShort(d) { if (!d) return "-"; var p = d.split("-"); return String(Number(p[2])) + "-" + MONTHS[Number(p[1]) - 1] + "-" + p[0].slice(2); }   // 25-Nov-26
  function fmtLong(d) { if (!d) return "-"; var p = d.split("-"); return dayName(d) + ", " + Number(p[2]) + "-" + MONTHS[Number(p[1]) - 1] + "-" + p[0]; }   // Wednesday, 25-Nov-2026
  function weekSunSat(d) { var back = new Date(Date.parse(d + "T00:00:00Z")).getUTCDay(); return { from: addDays(d, -back), to: addDays(d, 6 - back) }; }
  function inRange(d, from, to) { return d && d >= from && d <= to; }

  // ---------- rows ----------
  function coords(a) {
    if (!a || a.lng == null || a.lat == null) return "-";
    return String(a.lng) + "," + String(a.lat);   // same order as the ZF-091 deck (longitude, latitude)
  }
  function jobRow(j, a, approvedBy) {
    a = a || {};
    // PWA ENG = the engineer who approved the proposal for this work; fall back to the asset's PWA engineer when no approval is recorded
    var eng = (approvedBy && approvedBy[j.objectid]) || a.pwa_eng_app || "-";
    return [String(j.objectid || "-"), String(j.cm_no || "-"), a.sub_category || "-", a.zone || "-", coords(a), eng];
  }
  function selectJobs(jobs, from, to, startHour) {
    return jobs.filter(function (j) { return inRange(qatarDate(j.installer_completed_at, startHour), from, to); })
      .sort(function (x, y) { var dx = qatarDate(x.installer_completed_at, startHour), dy = qatarDate(y.installer_completed_at, startHour); return dx < dy ? -1 : dx > dy ? 1 : (String(x.cm_no) < String(y.cm_no) ? -1 : 1); });
  }
  function groupCount(rows, keyFn) {
    var m = {}, order = [];
    rows.forEach(function (r) { var k = keyFn(r); if (m[k] == null) { m[k] = 0; order.push(k); } m[k]++; });
    return order.map(function (k) { return { key: k, count: m[k] }; });
  }

  // summary table 1: everything done up to the end of the report period, one row per asset type
  function summaryToDate(cumJobs, assetsById, endDate) {
    var groups = groupCount(cumJobs, function (j) { return (assetsById[j.objectid] || {}).sub_category || "-"; });
    var rows = groups.map(function (g) { return [fmtShort(endDate), g.key, String(g.count)]; });
    return { head: ["To Date", "Asset Type", "No. of Works Done"], rows: rows, total: ["Total Location Work Done", String(cumJobs.length)] };
  }
  // summary table 2: the report period itself, one row per asset type (daily) or per day + asset type (weekly);
  // one line per zone per asset type; works of the same type in the same zone merge with summed qty
  function summaryPeriod(sel, assetsById, kind, startHour) {
    var m = {}, order = [];
    sel.forEach(function (j) {
      var a = assetsById[j.objectid] || {};
      var d = qatarDate(j.installer_completed_at, startHour), type = a.sub_category || "-", zone = a.zone || "-";
      var k = (kind === "weekly" ? d + "|" : "") + zone + "|" + type;
      if (!m[k]) { m[k] = { date: d, zone: zone, type: type, count: 0 }; order.push(k); }
      m[k].count++;
    });
    var rows = order.sort().map(function (k) { var g = m[k]; return [fmtShort(g.date), "Zone " + g.zone, g.type, String(g.count)]; });
    return { head: ["Date", "Zone", "Asset Type", "No. of Works Done"], rows: rows, total: ["Total", String(sel.length)] };
  }

  // ---------- photos: first "Before work" photo and "After: front of sign" of sign 1 ----------
  function pickPhotos(rules, photos) {
    var inst = rules.filter(function (r) { return r.owner_type === "install"; }).sort(function (a, b) { return (a.sort_order || 999) - (b.sort_order || 999); });
    var beforeRule = inst.filter(function (r) { return r.pdf_group === "before"; })[0] || inst.filter(function (r) { return /^before/i.test(r.label || ""); })[0];
    var afterRule = inst.filter(function (r) { return r.pdf_group === "after" && /front/i.test(r.label || ""); })[0] || inst.filter(function (r) { return r.pdf_group === "after"; })[0];
    function first(cat, sign1) {
      var list = photos.filter(function (p) { return p.category === cat && (!sign1 || p.sign_no === 1); });
      if (!list.length && sign1) list = photos.filter(function (p) { return p.category === cat; });
      list.sort(function (a, b) { return String(a.taken_at || a.created_at || "").localeCompare(String(b.taken_at || b.created_at || "")); });
      return list[0] || null;
    }
    return {
      before: beforeRule ? first(beforeRule.category, false) : null,
      after: afterRule ? first(afterRule.category, true) : null
    };
  }

  // ---------- the whole deck as data ----------
  // o: { kind: "daily"|"weekly", from, to, jobs (all with installer_completed_at), assetsById, rules, photosByJob }
  function buildModel(o) {
    var ws = o.workStart || 0;   // working-hours start hour: the work day runs from this hour to the same hour the next day
    var sel = selectJobs(o.jobs, o.from, o.to, ws);
    var cum = o.jobs.filter(function (j) { var d = qatarDate(j.installer_completed_at, ws); return d && d <= o.to; });
    var kindLabel = o.kind === "weekly" ? "Weekly" : "Daily";
    var period = o.kind === "weekly" ? fmtLong(o.from) + "  to  " + fmtLong(o.to) : fmtLong(o.from);
    var jobs = sel.map(function (j) {
      var pick = pickPhotos(o.rules || [], (o.photosByJob || {})[j.id] || []);
      return { job: j, date: qatarDate(j.installer_completed_at, ws), row: jobRow(j, o.assetsById[j.objectid], o.approvedBy), beforeId: pick.before ? pick.before.drive_file_id : null, afterId: pick.after ? pick.after.drive_file_id : null };
    });
    return {
      kindLabel: kindLabel,
      title: kindLabel + " Signage Progress Report",
      coverLine1: "ZF_091 Maintenance Qatar South & Outer Doha",
      coverLine2: "Road Maintenance Department",
      period: period,
      toDate: summaryToDate(cum, o.assetsById, o.to),
      periodTable: summaryPeriod(sel, o.assetsById, o.kind, ws),
      listHead: LIST_HEAD,
      listRows: jobs.map(function (x, i) { return [String(i + 1)].concat(x.row); }),   // "Slide" column is a serial number (1, 2, 3...) like the ZF-091 deck
      jobs: jobs
    };
  }

  // ---------- model -> .pptx (PptxGenJS is passed in; works in the browser and in Node) ----------
  function buildPptx(PptxGenJS, model, imageData) {
    imageData = imageData || {};   // drive_file_id -> data URL ("data:image/jpeg;base64,...")
    var pptx = new PptxGenJS();
    pptx.defineLayout({ name: "A4L", width: 11.69, height: 8.27 });
    pptx.layout = "A4L";
    var W = 11.69, M = 0.55, CW = W - 2 * M;

    // ---- slide 1: cover (layout matches the ZF-091 deck: photo + diagonal + logo are baked into one background image)
    var s = pptx.addSlide();
    s.background = { color: MAGENTA };
    var cover = imageData.__cover || (typeof root !== "undefined" && root.COVER_BG) || (typeof COVER_BG !== "undefined" ? COVER_BG : null);
    if (cover) s.addImage({ data: cover, x: 0, y: 0, w: W, h: 8.27 });
    s.addText(model.coverLine1, { x: 0.1, y: 0.24, w: 9.8, h: 0.55, fontSize: 30, bold: true, color: "FFFFFF", fontFace: "Calibri" });
    s.addText(model.coverLine2, { x: 0.1, y: 1.1, w: 8, h: 0.5, fontSize: 28, bold: true, color: "D2B199", fontFace: "Calibri" });
    s.addText([{ text: model.kindLabel + " Signage", options: { breakLine: true } }, { text: "Progress Report" }],
      { x: 0.14, y: 4.1, w: 7.5, h: 1.5, fontSize: 44, bold: true, color: "FFFFFF", fontFace: "Calibri", lineSpacing: 54 });

    // ---- slide 2: summary (geometry matches the ZF-091 deck: title low and big, tables x 0.93 w 9.8;
    //      the second table's position is computed from the first table's row count so they can never overlap)
    s = pptx.addSlide();
    s.addText("Summary", { x: 0.95, y: 1.25, w: 9.8, h: 0.85, fontSize: 40, bold: true, color: MAGENTA, fontFace: "Calibri" });
    var SX = 0.93, SW = 9.8, BAND_H = 0.85, HEAD_H = 0.5, TOT_H = 0.35, GAP = 0.9, GROW = 1.35;   // GROW: safety factor for viewers (phones) that render rows taller than asked, used only when computing where table 2 starts
    function summaryTable(t, title, y, dataH) {
      var rows = [[{ text: title, options: { colspan: t.head.length, fill: MAGENTA, color: "000000", bold: true, align: "center", fontSize: 14 } }]];
      rows.push(t.head.map(function (h) { return { text: h, options: { fill: MAGENTA, color: "000000", bold: true, align: "center", fontSize: 12 } }; }));
      t.rows.forEach(function (r) { rows.push(r.map(function (c, i) { return { text: c, options: { align: "center", fontSize: 12, bold: i === r.length - 1 } }; })); });
      var tot = t.total.map(function (c, i) { return { text: c, options: { align: "center", fontSize: 12, bold: true, colspan: i === 0 ? t.head.length - 1 : 1 } }; });
      rows.push(tot);
      var n = t.rows.length;
      var avail = 7.95 - y - BAND_H - HEAD_H - TOT_H;
      var dh = Math.min(dataH, avail / Math.max(1, n));
      var rh = [BAND_H, HEAD_H].concat(t.rows.map(function () { return dh; })).concat([TOT_H]);
      s.addTable(rows, { x: SX, y: y, w: SW, border: { pt: 0.75, color: "999999" }, fontFace: "Calibri", rowH: rh, autoPage: false });
      return BAND_H + HEAD_H + n * dh + TOT_H;
    }
    var h1 = summaryTable(model.toDate, "Progress Report", 2.13, 0.32);
    var n2 = model.periodTable.rows.length;
    var h1safe = (BAND_H + HEAD_H + model.toDate.rows.length * 0.32 + TOT_H) * GROW;
    var y2 = 2.13 + h1safe + GAP;
    y2 = Math.min(y2, 7.95 - (BAND_H + HEAD_H + n2 * 0.22 + TOT_H));   // keep table 2 on the slide even with many rows
    summaryTable(model.periodTable, model.kindLabel + " Progress Report", y2, 0.35);

    // ---- works summary list (one or more slides)
    var chunks = [];
    for (var i = 0; i < model.listRows.length; i += LIST_ROWS) chunks.push(model.listRows.slice(i, i + LIST_ROWS));
    if (!chunks.length) chunks = [[]];
    chunks.forEach(function (chunk) {
      var sl = pptx.addSlide();
      sl.addText("Works Summary", { x: M, y: 0.35, w: CW, h: 0.6, fontSize: 28, bold: true, color: MAGENTA, align: "center", fontFace: "Calibri" });
      var rows = [model.listHead.map(function (h) { return { text: h, options: { fill: HEAD_FILL, bold: true, align: "center", fontSize: 11 } }; })];
      chunk.forEach(function (r) { rows.push(r.map(function (c) { return { text: c, options: { align: "center", fontSize: 10.5 } }; })); });
      if (!chunk.length) rows.push([{ text: "No work was completed in this period.", options: { colspan: model.listHead.length, align: "center", fontSize: 12, color: GREY } }]);
      sl.addTable(rows, { x: 0.35, y: 1.1, w: W - 0.7, border: { pt: 0.75, color: "999999" }, fontFace: "Calibri", rowH: 0.3, autoPage: false });
    });

    // ---- one slide per job: header with both logos, date, the job row, before / after photos (matches the ZF-091 deck)
    var logoAshghal = imageData.__ashghal || (typeof root !== "undefined" && root.LOGO_ASHGHAL) || null;
    var logoQbc = imageData.__qbc || (typeof root !== "undefined" && root.LOGO_QBC) || null;
    model.jobs.forEach(function (x) {
      var sl = pptx.addSlide();
      sl.addText("Maintenance Qatar South & Outer Doha_ ZF091", { x: 0.07, y: 0.05, w: W - 0.14, h: 0.5, fontSize: 28, bold: true, color: "95B3D7", fontFace: "Calibri" });
      if (logoAshghal) sl.addImage({ data: logoAshghal, x: 0.23, y: 0.75, w: 1.3, h: 1.17 });
      if (logoQbc) sl.addImage({ data: logoQbc, x: 8.75, y: 1.08, w: 2.6, h: 0.72 });
      sl.addShape("rect", { x: 0.27, y: 2.02, w: 11.15, h: 0.05, fill: ORANGE, line: { type: "none" } });
      var rows = [
        [{ text: fmtLong(x.date), options: { colspan: JOB_HEAD.length, bold: true, align: "center", fontSize: 13 } }],
        JOB_HEAD.map(function (h) { return { text: h, options: { fill: HEAD_FILL, bold: true, align: "center", fontSize: 11 } }; }),
        x.row.map(function (c) { return { text: c, options: { align: "center", fontSize: 10.5, bold: true } }; }),
        [{ text: "Before Photo", options: { colspan: 3, fill: HEAD_FILL, bold: true, align: "center", fontSize: 11 } },
         { text: "After Photo", options: { colspan: 3, fill: HEAD_FILL, bold: true, align: "center", fontSize: 11 } }]
      ];
      sl.addTable(rows, { x: 0.25, y: 2.33, w: 10.92, colW: [1.83, 1.92, 1.72, 0.95, 2.08, 2.42], border: { pt: 0.75, color: "999999" }, fontFace: "Calibri", rowH: [0.65, 0.43, 0.43, 0.55], autoPage: false });
      // photo row: two bordered cells filled light blue-grey, each photo centered inside its cell (matches the ZF-091 deck)
      var picY = 4.42, picH = 3.55, cellW = 5.46, imgW = 4.6, imgH = 3.45, imgY = 4.45;
      function pic(dataUrl, cx, label) {
        sl.addShape("rect", { x: cx, y: picY, w: cellW, h: picH, fill: "E9ECF3", line: { color: "000000", pt: 0.75 } });
        if (dataUrl) { sl.addImage({ data: dataUrl, x: cx + (cellW - imgW) / 2, y: imgY, w: imgW, h: imgH, sizing: { type: "contain", w: imgW, h: imgH } }); }
        else { sl.addText("No " + label + " photo was recorded", { x: cx, y: picY + picH / 2 - 0.2, w: cellW, h: 0.4, align: "center", fontSize: 12, color: "B00020", fontFace: "Calibri" }); }
      }
      pic(x.beforeId && imageData[x.beforeId], 0.25, "before");
      pic(x.afterId && imageData[x.afterId], 0.25 + cellW, "after");
    });

    return pptx;
  }

  function fileName(model, from, to) {
    if (model.kindLabel === "Weekly") return "Weekly Signage Progress Report " + from + " to " + to + ".pptx";
    return "Daily Signage Progress Report " + from + ".pptx";
  }

  var api = { qatarDate: qatarDate, qatarToday: qatarToday, addDays: addDays, fmtShort: fmtShort, fmtLong: fmtLong, weekSunSat: weekSunSat,
    selectJobs: selectJobs, jobRow: jobRow, coords: coords, pickPhotos: pickPhotos, summaryToDate: summaryToDate, summaryPeriod: summaryPeriod,
    buildModel: buildModel, buildPptx: buildPptx, fileName: fileName, LIST_HEAD: LIST_HEAD, JOB_HEAD: JOB_HEAD };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ReportLogic = api;
})(typeof window !== "undefined" ? window : globalThis);
