/* Closing pack per CM: four PDFs (Before, During, After, Size & Test) + all installation photos.
   Pure functions: work in the browser and in Node (tests). */
(function (root) {
  "use strict";

  var GROUPS = [
    { key: "before", title: "Before", pdf: "Before" },
    { key: "during", title: "During", pdf: "During" },
    { key: "after", title: "After", pdf: "After" },
    { key: "size_test", title: "Size & Test", pdf: "Size & Test" }
  ];

  function qatarDate(iso, startHour) {   // work day of a timestamp: Qatar day of (time minus the working-hours start hour); 0 = plain Qatar calendar day
    if (!iso) return "";
    var t = Date.parse(iso); if (isNaN(t)) return String(iso).slice(0, 10);
    return new Date(t + (3 - (Number(startHour) || 0)) * 3600 * 1000).toISOString().slice(0, 10);
  }
  function qatarTime(iso) {
    var t = Date.parse(iso); if (isNaN(t)) return "";
    return new Date(t + 3 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
  }
  function safe(s) { return String(s == null ? "" : s).replace(/[\\\/:*?"<>|\r\n]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 80) || "x"; }
  function ascii(s) { return String(s == null ? "" : s).replace(/[^\x20-\x7E]/g, "?"); }

  // photos: rows from the database; rules: photo_rules rows (label, pdf_group, sort_order, owner_type)
  // returns the photos in a fixed order, each with its group (null = folder only), a label and a file name
  function orderPhotos(rules, photos) {
    var rule = {}; rules.forEach(function (r) { rule[r.category] = r; });
    var list = photos.map(function (p) {
      var r = rule[p.category] || { label: p.category, pdf_group: null, sort_order: 999, owner_type: p.owner_type };
      return { p: p, label: r.label, group: r.owner_type === "scrap" ? null : (r.pdf_group || null), sort: r.sort_order, sign_no: p.sign_no || 0, scrap: r.owner_type === "scrap" };
    });
    list.sort(function (a, b) { return (a.sort - b.sort) || (a.sign_no - b.sign_no) || String(a.p.taken_at || a.p.created_at || "").localeCompare(String(b.p.taken_at || b.p.created_at || "")); });
    var n = 0;
    list.forEach(function (x) {
      n++;
      x.caption = (x.sign_no ? "Sign " + x.sign_no + ": " : "") + x.label;
      var gtitle = x.group ? GROUPS.filter(function (g) { return g.key === x.group; })[0].title : (x.scrap ? "Scrap" : "Other");
      var shortLabel = x.label.replace(/^(Before|During|After|Scrap):\s*/i, "");   // the group name is already in the file name
      x.fileName = (n < 10 ? "0" + n : String(n)) + " " + safe(gtitle + " - " + (x.sign_no ? "Sign " + x.sign_no + " " : "") + shortLabel) + ".jpg";
    });
    return list;
  }

  function b64ToBytes(b64) {
    if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function dataUrlToBytes(u) { return b64ToBytes(String(u).split(",")[1] || ""); }

  // one PDF: header on every page, 2 x 3 photos per page with captions, page numbers
  async function buildPdf(PDFLib, title, subtitle, entries) {
    var doc = await PDFLib.PDFDocument.create();
    var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica), bold = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    var W = 595.28, H = 841.89, M = 36, GAP = 12, HEAD = 74, FOOT = 26, COLS = 2, ROWS = 3;
    var cw = (W - 2 * M - GAP) / COLS, ch = (H - M - HEAD - FOOT - GAP * (ROWS - 1)) / ROWS, CAP = 30;
    var perPage = COLS * ROWS, pages = Math.max(1, Math.ceil(entries.length / perPage));
    for (var pg = 0; pg < pages; pg++) {
      var page = doc.addPage([W, H]);
      page.drawText(ascii(title), { x: M, y: H - M - 14, size: 17, font: bold, color: PDFLib.rgb(0.1, 0.2, 0.45) });
      page.drawText(ascii(subtitle), { x: M, y: H - M - 32, size: 9.5, font: font, color: PDFLib.rgb(0.25, 0.25, 0.25) });
      page.drawLine({ start: { x: M, y: H - M - 42 }, end: { x: W - M, y: H - M - 42 }, thickness: 0.8, color: PDFLib.rgb(0.1, 0.2, 0.45) });
      page.drawText("QBC Signage   |   Page " + (pg + 1) + " of " + pages, { x: M, y: 16, size: 8, font: font, color: PDFLib.rgb(0.45, 0.45, 0.45) });
      if (!entries.length) { page.drawText("No photos were recorded for this group.", { x: M, y: H - M - 90, size: 12, font: font, color: PDFLib.rgb(0.7, 0.1, 0.1) }); continue; }
      for (var k = 0; k < perPage; k++) {
        var e = entries[pg * perPage + k]; if (!e) break;
        var col = k % COLS, row = Math.floor(k / COLS);
        var x0 = M + col * (cw + GAP), yTop = H - M - HEAD - row * (ch + GAP);
        page.drawRectangle({ x: x0, y: yTop - ch, width: cw, height: ch, borderColor: PDFLib.rgb(0.8, 0.8, 0.8), borderWidth: 0.6 });
        try {
          var img = await doc.embedJpg(e.bytes), boxW = cw - 8, boxH = ch - CAP - 6, s = Math.min(boxW / img.width, boxH / img.height);
          var w = img.width * s, h = img.height * s;
          page.drawImage(img, { x: x0 + 4 + (boxW - w) / 2, y: yTop - 4 - h - (boxH - h) / 2, width: w, height: h });
        } catch (err) { page.drawText("photo could not be read", { x: x0 + 8, y: yTop - ch / 2, size: 9, font: font, color: PDFLib.rgb(0.7, 0.1, 0.1) }); }
        page.drawText(ascii(e.caption).slice(0, 52), { x: x0 + 6, y: yTop - ch + 17, size: 9, font: bold, color: PDFLib.rgb(0.1, 0.1, 0.1) });
        page.drawText(ascii(e.when || ""), { x: x0 + 6, y: yTop - ch + 6, size: 7.5, font: font, color: PDFLib.rgb(0.4, 0.4, 0.4) });
      }
    }
    return await doc.save();
  }

  // everything for one CM: [{ path: ["CM"...,"file"], bytes }]
  // job: { cm_no, objectid, team, installer_completed_at }, info: { zone, batch }
  async function buildCmFiles(PDFLib, job, info, ordered, layout, workStart) {
    var cm = safe(job.cm_no), base = [];
    if (layout === "by_date") base.push(safe(qatarDate(job.installer_completed_at, workStart) || "no date"));
    base.push(cm);
    var files = [], sub = "Zone " + (info.zone || "-") + "   |   OBJECTID " + job.objectid + "   |   Team " + (job.team || "-") + "   |   Installer completed " + (qatarDate(job.installer_completed_at, workStart) || "-");
    var removed = [["sign", job.scrap_sign_qty], ["post", job.scrap_post_qty], ["foundation", job.scrap_foundation_qty]].filter(function (x) { return Number(x[1]) > 0; }).map(function (x) { return Number(x[1]) + " " + x[0] + (Number(x[1]) > 1 ? "s" : ""); });
    if (removed.length) sub += "   |   Removed: " + removed.join(", ");
    for (var i = 0; i < GROUPS.length; i++) {
      var g = GROUPS[i], list = ordered.filter(function (x) { return x.group === g.key; });
      var bytes = await buildPdf(PDFLib, "CM " + job.cm_no + " - " + g.title, sub, list.map(function (x) { return { bytes: x.bytes, caption: x.caption, when: x.p.imported_from_phone ? "Imported from phone" : qatarTime(x.p.taken_at) }; }));
      files.push({ path: base.concat([g.pdf + " - CM " + cm + ".pdf"]), bytes: bytes, kind: "pdf", group: g.key, photos: list.length });
    }
    ordered.forEach(function (x) { files.push({ path: base.concat(["Photos", x.fileName]), bytes: x.bytes, kind: "photo" }); });
    return files;
  }

  var api = { GROUPS: GROUPS, qatarDate: qatarDate, qatarTime: qatarTime, safe: safe, orderPhotos: orderPhotos, buildPdf: buildPdf, buildCmFiles: buildCmFiles, b64ToBytes: b64ToBytes, dataUrlToBytes: dataUrlToBytes };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PackLogic = api;
})(typeof window !== "undefined" ? window : globalThis);
