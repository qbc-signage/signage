/* Object backup export + verification. Pure logic; runs in the browser (window.ObjectExport)
   and in Node (module.exports) with ExcelJS and JSZip injected. */
(function (root) {
  "use strict";
  var FORMAT = 1, APP = "signage-object-backup";
  var SECTIONS = [
    ["Object.xlsx", [["Object", "assets"]]],
    ["Survey.xlsx", [["Surveys", "surveys"], ["Survey signs", "survey_signs"]]],
    ["Proposal.xlsx", [["Proposals", "proposals"], ["Proposal signs", "proposal_signs"], ["Plate references", "proposal_plate_refs"], ["Proposal versions", "proposal_versions"]]],
    ["Factory.xlsx", [["Factory records", "factory_records"], ["Factory items", "factory_items"]]],
    ["Installation.xlsx", [["Install jobs", "install_jobs"], ["Install items", "install_items"]]],
    ["Photos.xlsx", [["Photo register", "photos"]]]
  ];
  async function sha256Hex(data) {
    var buf = data instanceof ArrayBuffer ? data : (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    var d = await globalThis.crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(d)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  }
  function cellVal(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === "object") return JSON.stringify(v);
    return v;
  }
  async function writeXlsx(ExcelJS, sheets) {
    var wb = new ExcelJS.Workbook();
    sheets.forEach(function (s) {
      var ws = wb.addWorksheet(s.name.slice(0, 31));
      var keys = [];
      s.rows.forEach(function (r) { Object.keys(r).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); }); });
      if (!keys.length) keys = ["(empty)"];
      ws.addRow(keys);
      s.rows.forEach(function (r) { ws.addRow(keys.map(function (k) { return cellVal(r[k]); })); });
    });
    return wb.xlsx.writeBuffer();
  }
  function counts(tables) { var c = {}; Object.keys(tables).forEach(function (t) { c[t] = tables[t].length; }); return c; }

  // photos: [{id, name, data(ArrayBuffer|Uint8Array)}] - actual bytes for every live photo row.
  async function build(deps, snapshot, photos, now) {
    var tables = snapshot.tables, zip = new deps.JSZip(), manifest = {
      format: FORMAT, app: APP, objectid: snapshot.objectid,
      created_at: (now || new Date()).toISOString(), counts: counts(tables), files: {}, photos: [],
      unavailable_removed_photos: (tables.photos || []).filter(function (row) { return row.removed_at && !(photos || []).some(function (p) { return p.id === row.id; }); }).map(function (p) { return p.id; })
    };
    var live = (tables.photos || []).filter(function (p) { return !p.removed_at; });
    (photos || []).forEach(function (p) { if (!p.id || !p.data) throw new Error("Photo file without id or bytes."); });
    live.forEach(function (row) {
      if (!(photos || []).some(function (p) { return p.id === row.id; }))
        throw new Error("Photo bytes are missing for photo " + row.id + ". Fetch the Drive file first; clear-all is blocked without it.");
    });
    for (var i = 0; i < SECTIONS.length; i++) {
      var name = SECTIONS[i][0];
      var sheets = SECTIONS[i][1].map(function (s) { return { name: s[0], rows: tables[s[1]] || [] }; });
      var bytes = await writeXlsx(deps.ExcelJS, sheets);
      zip.file(name, bytes);
      manifest.files[name] = { sha256: await sha256Hex(bytes), sheets: sheets.map(function (s) { return { name: s.name, rows: s.rows.length }; }) };
    }
    var raw = JSON.stringify(snapshot);
    zip.file("raw.json", raw);
    manifest.raw_sha256 = await sha256Hex(new TextEncoder().encode(raw));
    for (var j = 0; j < (photos || []).length; j++) {
      var p = photos[j], entry = "photos/" + (p.name || (p.id + ".jpg"));
      zip.file(entry, p.data);
      manifest.photos.push({ id: p.id, file: entry, sha256: await sha256Hex(p.data) });
    }
    zip.file("manifest.json", JSON.stringify(manifest, null, 1));
    var out = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    return { zip: out, manifest: manifest, zipHash: await sha256Hex(out) };
  }

  // Reopen a saved ZIP and prove it is the exact, complete backup for this object before any clear or restore.
  async function verify(deps, bytes, objectid) {
    var zip = await deps.JSZip.loadAsync(bytes);
    var mf = zip.file("manifest.json");
    if (!mf) throw new Error("manifest.json is missing; this is not an object backup ZIP.");
    var manifest = JSON.parse(await mf.async("string"));
    if (manifest.app !== APP || manifest.format !== FORMAT) throw new Error("Unsupported backup format.");
    if (manifest.objectid !== objectid) throw new Error("This backup belongs to " + manifest.objectid + ", not " + objectid + ".");
    var rf = zip.file("raw.json"); if (!rf) throw new Error("raw.json is missing.");
    var rawText = await rf.async("string");
    if (manifest.raw_sha256 !== await sha256Hex(new TextEncoder().encode(rawText))) throw new Error("raw.json does not match the manifest.");
    var snapshot = JSON.parse(rawText);
    if (snapshot.objectid !== objectid) throw new Error("The backup rows belong to a different object.");
    var c = counts(snapshot.tables);
    Object.keys(manifest.counts).forEach(function (t) {
      if (manifest.counts[t] !== c[t]) throw new Error("Row count for " + t + " does not match the manifest.");
    });
    var names = SECTIONS.map(function (section) { return section[0]; });
    if (Object.keys(manifest.files).length !== names.length || names.some(function (name) { return !Object.hasOwn(manifest.files, name); })) throw new Error("The required Excel files are not listed in the manifest.");
    for (var i = 0; i < names.length; i++) {
      var f = zip.file(names[i]); if (!f) throw new Error(names[i] + " is missing from the ZIP.");
      if (manifest.files[names[i]].sha256 !== await sha256Hex(await f.async("uint8array"))) throw new Error(names[i] + " was changed after the backup was made.");
    }
    for (var j = 0; j < manifest.photos.length; j++) {
      var ph = manifest.photos[j], pf = zip.file(ph.file);
      if (!pf) throw new Error("Photo file " + ph.file + " is missing from the ZIP.");
      if (ph.sha256 !== await sha256Hex(await pf.async("uint8array"))) throw new Error("Photo file " + ph.file + " was changed after the backup was made.");
    }
    (snapshot.tables.photos || []).filter(function (p) { return !p.removed_at; }).forEach(function (row) {
      if (!manifest.photos.some(function (p) { return p.id === row.id; })) throw new Error("The ZIP has no photo file for live photo " + row.id + ".");
    });
    return { snapshot: snapshot, manifest: manifest };
  }

  var Export = { FORMAT: FORMAT, APP: APP, build: build, verify: verify, sha256Hex: sha256Hex };
  if (typeof module !== "undefined" && module.exports) module.exports = Export; else root.ObjectExport = Export;
})(typeof window !== "undefined" ? window : globalThis);
