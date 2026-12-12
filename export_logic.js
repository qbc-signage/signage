/* Proposal Excel in the QBC survey-report layout. Works in the browser and in Node (tests). */
(function (root) {
  "use strict";

  var HEADERS = ["#", "Column1", "OBJECTID", "Asset Sub Category", "Defect Type", "PWA Eng. App.", "Zone", "Latitude", "Longitude",
                 "Part #", "CM #", "Inspection Date", "Sign Ref.", "Defect Type2", "Defect Photo", "QBC Proposal", "PWA Eng. Comments"];
  var WIDTHS = [6.57, 12.86, 14.86, 25.71, 21.14, 20.43, 10, 12.86, 14.86, 14.43, 18, 21.29, 13.86, 23.57, 41.57, 53, 30.71];
  var ROW_H = 174.95, HEAD_H = 50.1;
  var DATE_FMT = "[$-409]dd\\-mmm\\-yy;@";

  function numOrText(v) {
    if (v === null || v === undefined || v === "") return null;
    var s = String(v).trim();
    return /^\d{1,15}$/.test(s) ? Number(s) : s;
  }
  function dateOrNull(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || "");
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  }
  function val(v) { return v === null || v === undefined ? "" : String(v).trim(); }

  // ---- the survey text (column "Defect Type2"), in the same line style as the report
  // signs: [{ slot_no, code, face_condition, back_condition, sign_size, back_clip }]
  function surveyText(sv, signs) {
    if (!sv) return "";
    var L = [], multi = signs.length > 1;
    signs.forEach(function (s, idx) {
      var fc = s.face_condition, bc = s.back_condition, sz = s.sign_size, clip = s.back_clip;
      if (idx === 0) {   // surveys made before the per-sign form keep their values on the survey itself
        fc = fc || sv.face_condition; bc = bc || sv.back_condition; sz = sz || sv.sign_size; clip = clip || sv.back_clip;
      }
      L.push(multi ? "Sign Face " + s.slot_no + " (" + s.code + "):-" : "Sign Face:-");
      L.push("Condition : " + val(fc));
      L.push("Size:- " + val(sz));
      if (s.plates && s.plates.length) L.push("Plates: " + s.plates.join(" + "));
      if (val(bc)) L.push("Back condition: " + val(bc));
      if (val(clip)) L.push("Back clip: " + val(clip));
    });
    L.push("Post:-", "Condition:- " + val(sv.post_condition), "Post hight:- " + val(sv.post_height),
           "Fixing Type: - " + val(sv.fixing_type), "Cap: " + val(sv.cap));
    L.push("Base plate:-", "Condition :- " + val(sv.base_plate_condition), "Size:- " + val(sv.base_plate_size));
    L.push("Anchor bolt:-", "Condition:- " + val(sv.anchor_bolt_condition), "Anchor bolt size:- " + val(sv.anchor_bolt_size));
    L.push("Foundation:-", "Condition: " + val(sv.foundation_condition), "Size:- " + val(sv.foundation_size));
    if (val(sv.grouting)) L.push("Grouting: " + val(sv.grouting));
    if (val(sv.remarks)) L.push("Other Details / Remarks: " + val(sv.remarks));
    return L.join("\n");
  }

  // ---- order rows by CM number (numbers first), then OBJECTID
  function sortItems(items) {
    function key(x) { var n = /^\d+$/.test(x.cm_no || "") ? Number(x.cm_no) : null; return n; }
    return items.slice().sort(function (a, b) {
      var ka = key(a), kb = key(b);
      if (ka !== null && kb !== null && ka !== kb) return ka - kb;
      if ((ka === null) !== (kb === null)) return ka === null ? 1 : -1;
      var ca = String(a.cm_no || ""), cb = String(b.cm_no || "");
      if (ca !== cb) return ca < cb ? -1 : 1;
      return String(a.objectid) < String(b.objectid) ? -1 : String(a.objectid) > String(b.objectid) ? 1 : 0;
    });
  }

  function safeFileName(zone, batch) {
    var n = "Proposal Zone " + zone + " Batch " + batch + ".xlsx";
    return n.replace(/[\\\/:*?"<>|\r\n]+/g, "-");
  }
  function safeSheetName(batch) {
    var n = ("Batch " + batch).replace(/[\[\]:*?\/\\]/g, "-").slice(0, 31);
    return n || "Batch";
  }

  // items: [{ objectid, sub_category, defect_type, pwa_eng_app, zone, lat, lng, batch, cm_no, inspection_date,
  //           sign_refs, survey_text, proposed_work, image: {base64, width, height} | null }]
  async function buildWorkbook(ExcelJS, items, batch) {
    var wb = new ExcelJS.Workbook();
    wb.creator = "QBC Signage"; wb.created = new Date();
    var ws = wb.addWorksheet(safeSheetName(batch), { views: [{ state: "frozen", xSplit: 3, ySplit: 1, zoomScale: 70 }] });
    var sorted = sortItems(items);

    ws.addTable({
      name: "Table1", ref: "A1", headerRow: true, totalsRow: false,
      style: { theme: "TableStyleLight1", showRowStripes: true },
      columns: HEADERS.map(function (h) { return { name: h, filterButton: true }; }),
      rows: sorted.map(function (it, i) {
        return [null, i + 1, numOrText(it.objectid), it.sub_category || null, it.defect_type || null, it.pwa_eng_app || null,
                numOrText(it.zone), it.lat == null ? null : Number(it.lat), it.lng == null ? null : Number(it.lng),
                numOrText(it.batch), numOrText(it.cm_no), dateOrNull(it.inspection_date), it.sign_refs || null,
                it.survey_text || null, null, it.proposed_work || null, null];
      })
    });

    WIDTHS.forEach(function (w, i) { ws.getColumn(i + 1).width = w; });
    ws.getColumn(1).hidden = true;

    var dotted = { style: "dotted", color: { argb: "FF000000" } };
    var border = { left: dotted, right: dotted, top: dotted, bottom: dotted };
    var BLUE = "FFB4C7E7", ORANGE = "FFF8CBAD", RED = "FFFF5050", GREEN = "FFE2EFDA", PEACH = "FFFBE5D6";
    var head = ws.getRow(1); head.height = HEAD_H;
    for (var c = 1; c <= 17; c++) {
      var hc = head.getCell(c);
      hc.font = { name: "Calibri", size: 15, bold: true, color: { argb: c === 17 ? "FFFFFFFF" : "FF002060" } };
      hc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c <= 9 ? BLUE : c <= 16 ? ORANGE : RED } };
      hc.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      hc.border = border;
    }
    sorted.forEach(function (it, i) {
      var r = ws.getRow(i + 2); r.height = ROW_H;
      for (var c = 1; c <= 17; c++) {
        var cell = r.getCell(c);
        cell.font = { name: "Calibri", size: c === 14 ? 15 : 20 };
        cell.alignment = c === 14 ? { wrapText: true, vertical: "top" } : { horizontal: "center", vertical: "middle", wrapText: true };
        cell.border = border;
        if (c === 3) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GREEN } };
        if (c === 17) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PEACH } };
        if (c === 12) cell.numFmt = DATE_FMT;
      }
      if (it.image && it.image.base64) {
        var id = wb.addImage({ base64: it.image.base64, extension: "jpeg" });
        var boxW = 286, boxH = 220, w = it.image.width || 320, h = it.image.height || 213, s = Math.min(boxW / w, boxH / h);
        ws.addImage(id, { tl: { col: 14.03, row: i + 1.04 }, ext: { width: Math.round(w * s), height: Math.round(h * s) }, editAs: "oneCell" });
      }
    });
    ws.pageSetup = { orientation: "portrait" };
    return wb;
  }

  var api = { HEADERS: HEADERS, surveyText: surveyText, sortItems: sortItems, buildWorkbook: buildWorkbook, safeFileName: safeFileName, safeSheetName: safeSheetName };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ExportLogic = api;
})(typeof window !== "undefined" ? window : globalThis);
