/* Import logic for asset Excel files. Works in the browser and in Node (for tests). */
(function (root) {
  "use strict";

  // Excel header (letters and numbers only, lower case) -> database field
  var FIELD_BY_HEADER = {
    objectid: "objectid", assetsubcategory: "sub_category", defecttype: "defect_type",
    pwaengapp: "pwa_eng_app", zone: "zone", latitude: "lat", longitude: "lng",
    team: "team", status: "status"
  };
  var REQUIRED = [["objectid", "OBJECTID"], ["sub_category", "Asset Sub Category"], ["zone", "Zone"],
                  ["lat", "Latitude"], ["lng", "Longitude"]];
  var MAX_ROWS = 20000;

  function norm(s) { return String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]/g, ""); }

  function cellValue(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "object") {
      if (v instanceof Date) return v.toISOString();
      if (v.result !== undefined) return cellValue(v.result);
      if (Array.isArray(v.richText)) return v.richText.map(function (t) { return t.text; }).join("");
      if (v.text !== undefined) return cellValue(v.text);
      return "";
    }
    return v;
  }
  function text(v) { var c = cellValue(v); return c === "" ? "" : String(c).trim(); }
  function toNumber(v) {
    var c = cellValue(v);
    if (typeof c === "number") return Number.isFinite(c) ? c : NaN;
    var t = String(c).trim();
    if (t === "") return null;
    var n = Number(t);
    return Number.isFinite(n) ? n : NaN;
  }

  var ASSET_FIELDS = REQUIRED.concat([["team", "Team"], ["defect_type", "Defect Type"], ["pwa_eng_app", "PWA Eng App"]]);
  var MAP_FIELDS = {
    objectid: ["objectid", "objectnumber", "objectno", "assetid", "assetnumber", "assetno"],
    sub_category: ["assetsubcategory", "subcategory", "assetsubtype", "assetsubcategoryname"],
    zone: ["zone", "zoneno", "zonenumber", "zoneid"],
    lat: ["latitude", "lat", "gpslatitude", "gpslat"],
    lng: ["longitude", "long", "lon", "lng", "gpslongitude", "gpslon", "gpslng"],
    team: ["team", "surveyteam", "teamcode", "crew"],
    defect_type: ["defecttype"], pwa_eng_app: ["pwaengapp"]
  };

  function columnLetter(n) {
    var out = "";
    while(n>0){ n--; out=String.fromCharCode(65+n%26)+out; n=Math.floor(n/26); }
    return out;
  }

  async function assetSheet(ExcelJS, arrayBuffer) {
    var wb = new ExcelJS.Workbook();
    await wb.xlsx.load(arrayBuffer);
    var ws = wb.worksheets[0];
    if (!ws) return { error: "The file has no sheet." };
    if (ws.rowCount > MAX_ROWS + 1) return { error: "Too many rows (max " + MAX_ROWS + "). Split the file." };
    return { sheet: ws };
  }

  function mappedRows(ws, colOf) {
    var rows = [];
    for (var r = 2; r <= ws.rowCount; r++) {
      var row = ws.getRow(r), rec = { rowNo: r }, any = false;
      Object.keys(colOf).forEach(function (f) {
        var raw = row.getCell(colOf[f]).value;
        rec[f] = (f === "lat" || f === "lng") ? raw : text(raw);
        if (cellValue(raw) !== "" && String(cellValue(raw)).trim() !== "") any = true;
      });
      if (any) rows.push(rec);
    }
    return { rows: rows, sheetName: ws.name, hasStatus: "status" in colOf };
  }

  // Retained for callers that explicitly want exact-header compatibility.
  async function parseWorkbook(ExcelJS, arrayBuffer) {
    var loaded=await assetSheet(ExcelJS,arrayBuffer);
    if(loaded.error)return loaded;
    var ws=loaded.sheet,colOf={};
    ws.getRow(1).eachCell({ includeEmpty: false }, function (cell, colNumber) {
      var f = FIELD_BY_HEADER[norm(cellValue(cell.value))];
      if (f && !(f in colOf)) colOf[f] = colNumber;
    });
    var missing = REQUIRED.filter(function (r) { return !(r[0] in colOf); }).map(function (r) { return r[1]; });
    if (missing.length) return { error: "Missing column(s) in row 1: " + missing.join(", ") };
    return mappedRows(ws,colOf);
  }

  // Read data once. Identify columns by position even when headers repeat or are blank.
  async function inspectAssetWorkbook(ExcelJS,arrayBuffer) {
    var loaded=await assetSheet(ExcelJS,arrayBuffer);
    if(loaded.error)return loaded;
    var ws=loaded.sheet, active=new Map();
    ws.eachRow({includeEmpty:false},function(row,rowNo){
      row.eachCell({includeEmpty:false},function(cell,i){
        var value=text(cell.value); if (!value) return;
        if(!active.has(i))active.set(i,{index:i,letter:columnLetter(i),header:"",samples:[]});
        var c=active.get(i);
        if(rowNo===1)c.header=value;
        else if(c.samples.length<3 && c.samples.indexOf(value)<0)c.samples.push(value);
      });
    });
    if(!active.size)return {error:"No populated columns were found in the first worksheet."};
    if(active.size>300)return {error:"The first worksheet has more than 300 populated columns. Save a copy with only the columns you need."};
    var columns=Array.from(active.values()).sort(function(a,b){return a.index-b.index;}), guesses={};
    ASSET_FIELDS.forEach(function(f){
      var matches=columns.filter(function(c){return MAP_FIELDS[f[0]].indexOf(norm(c.header))>=0;});
      if(matches.length===1)guesses[f[0]]=matches[0].index;
    });
    var ignoredStatus=columns.some(function(c){return norm(c.header)==="status";});
    return {columns:columns,guesses:guesses,sheetName:ws.name,hasStatus:ignoredStatus,
      read:function(selection){
        var colOf={},seen=new Set(),problems=[];
        ASSET_FIELDS.forEach(function(field,i){
          var value=selection[field[0]];
          if(value===undefined||value===null||value===""){if(i<REQUIRED.length)problems.push("Choose "+field[1]+".");return;}
          var n=Number(value);
          if(!Number.isInteger(n)||!active.has(n)){problems.push("Choose an available column for "+field[1]+".");return;}
          if(seen.has(n)){problems.push("Column "+columnLetter(n)+" is mapped more than once.");return;}
          seen.add(n);colOf[field[0]]=n;
        });
        if(problems.length)return {error:problems.join(" ")};
        var out=mappedRows(ws,colOf);out.hasStatus=ignoredStatus;return out;
      }};
  }

  // Decide which rows can be added. NEVER overwrites. Every skipped row gets a reason.
  function classify(rows, existingIds, teams) {
    var existing = existingIds instanceof Set ? existingIds : new Set(existingIds);
    var teamBy = Object.create(null);
    teams.forEach(function (t) { teamBy[norm(t.code)] = t; teamBy[norm(t.name)] = t; });

    var count = Object.create(null), firstRow = Object.create(null);
    rows.forEach(function (r) {
      if (!r.objectid) return;
      count[r.objectid] = (count[r.objectid] || 0) + 1;
      if (!(r.objectid in firstRow)) firstRow[r.objectid] = r.rowNo;
    });

    var toAdd = [], skipped = [];
    rows.forEach(function (r) {
      var why = [];
      if (!r.objectid) why.push("Missing OBJECTID");
      else {
        if (count[r.objectid] > 1 && firstRow[r.objectid] !== r.rowNo)
          why.push("OBJECTID repeated in file (first copy is row " + firstRow[r.objectid] + ", later copies skipped)");
        if (existing.has(r.objectid)) why.push("OBJECTID already exists (not overwritten)");
      }
      var team = r.team ? teamBy[norm(r.team)] : null;
      if (r.team && !team) why.push('Unknown team "' + r.team + '"');
      else if (team && team.type !== "survey") why.push('Team "' + team.code + '" is not a survey team');
      else if (team && team.active !== true) why.push('Team "' + team.code + '" is not active');
      if (!r.sub_category) why.push("Missing Asset Sub Category");
      if (!r.zone) why.push("Missing Zone");
      var lat = toNumber(r.lat), lng = toNumber(r.lng);
      if (lat === null || Number.isNaN(lat) || lat < -90 || lat > 90) why.push("Bad Latitude");
      if (lng === null || Number.isNaN(lng) || lng < -180 || lng > 180) why.push("Bad Longitude");

      if (why.length) skipped.push({ rowNo: r.rowNo, objectid: r.objectid || "", reason: why.join("; ") });
      else toAdd.push({
        rowNo: r.rowNo, objectid: r.objectid,
        sub_category: r.sub_category || null, defect_type: r.defect_type || null,
        pwa_eng_app: r.pwa_eng_app || null, zone: r.zone, lat: lat, lng: lng, team: team ? team.code : null
      });
    });
    return { toAdd: toAdd, skipped: skipped };
  }


  // ---------- SIGN CATALOGUE import ----------
  // "Photo URL" columns are deliberately NOT read (links to private Drive are not used).
  var CAT_HEADERS = { refid: "code", code: "code", signcode: "code", signref: "code", ref: "code", signno: "code",
    name: "name", signname: "name", description: "name", signdescription: "name",
    photo: "photo_data", picture: "photo_data", image: "photo_data", signphoto: "photo_data" };
  var MAX_CELL = 32767; // Excel cell limit: longer pictures are cut off and unreadable

  // photo cell can be plain text, a hyperlink, or =IMAGE("url")
  function urlFrom(raw) {
    if (raw && typeof raw === "object") {
      if (typeof raw.hyperlink === "string") return raw.hyperlink.trim();
      if (typeof raw.formula === "string") {
        var m = /"(https?:\/\/[^"]+)"/i.exec(raw.formula);
        if (m) return m[1];
      }
    }
    return text(raw);
  }

  async function parseCatalogue(ExcelJS, arrayBuffer) {
    var wb = new ExcelJS.Workbook();
    await wb.xlsx.load(arrayBuffer);
    var ws = wb.worksheets[0];
    if (!ws) return { error: "The file has no sheet." };
    if (ws.rowCount > MAX_ROWS + 1) return { error: "Too many rows (max " + MAX_ROWS + ")." };
    var colOf = {};
    ws.getRow(1).eachCell({ includeEmpty: false }, function (cell, n) {
      var f = CAT_HEADERS[norm(cellValue(cell.value))];
      if (f && !(f in colOf)) colOf[f] = n;
    });
    var missing = [["code", "Code"], ["name", "Name"]].filter(function (r) { return !(r[0] in colOf); })
                                                      .map(function (r) { return r[1]; });
    if (missing.length) return { error: "Missing column(s) in row 1: " + missing.join(", ") };
    var rows = [];
    for (var r = 2; r <= ws.rowCount; r++) {
      var row = ws.getRow(r), rec = { rowNo: r }, any = false;
      Object.keys(colOf).forEach(function (f) {
        var raw = row.getCell(colOf[f]).value;
        rec[f] = text(raw);
        if (rec[f] !== "") any = true;
      });
      if (any) rows.push(rec);
    }
    return { rows: rows, sheetName: ws.name, hasPhoto: "photo_data" in colOf };
  }

  // Picture text must be a small data:image text. A bad picture does NOT skip the sign:
  // the sign is added without a picture and listed as a warning.
  function checkPhoto(p) {
    if (!p) return { warn: "No picture in the file. Sign added without a picture." };
    if (p.length >= MAX_CELL) return { warn: "Picture is cut off (an Excel cell holds at most 32,767 characters). Sign added without a picture. Use a smaller picture." };
    var m = /^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+\/]+={0,2})$/.exec(p);
    if (!m || m[2].length % 4 !== 0) return { warn: "Picture is not valid data:image text. Sign added without a picture." };
    return { ok: p };
  }

  // existingKeys: Set of "code||name" in lower case. Code + name together are the key.
  function classifyCatalogue(rows, existingKeys) {
    var existing = existingKeys instanceof Set ? existingKeys : new Set(existingKeys);
    var firstRow = {}, toAdd = [], skipped = [], warnings = [];
    rows.forEach(function (r) {
      var why = [], key = (r.code || "").toLowerCase() + "||" + (r.name || "").toLowerCase();
      if (!r.code) why.push("Missing Code");
      if (!r.name) why.push("Missing Name");
      if (r.code && r.name) {
        if (key in firstRow) why.push("Code + Name repeated in file (first copy is row " + firstRow[key] + ")");
        else firstRow[key] = r.rowNo;
        if (existing.has(key)) why.push("Code + Name already exists (not overwritten)");
      }
      var id = (r.code || "") + (r.name ? " / " + r.name : "");
      if (why.length) { skipped.push({ rowNo: r.rowNo, objectid: id, reason: why.join("; ") }); return; }
      var ph = checkPhoto(r.photo_data);
      var rec = { rowNo: r.rowNo, code: r.code, name: r.name, photo_data: ph.ok || null, warning: ph.warn || null };
      toAdd.push(rec);
      if (ph.warn && r.photo_data !== undefined) warnings.push({ rowNo: r.rowNo, objectid: id, reason: ph.warn });
    });
    return { toAdd: toAdd, skipped: skipped, warnings: warnings };
  }

  var api = { parseWorkbook: parseWorkbook, inspectAssetWorkbook: inspectAssetWorkbook, assetFields: ASSET_FIELDS, classify: classify, parseCatalogue: parseCatalogue,
              classifyCatalogue: classifyCatalogue, norm: norm };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ImportLogic = api;
})(typeof window !== "undefined" ? window : globalThis);
