/* Survey screens: team list + map, survey form with required photos and automatic location. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;

  var PARTS = [
    { title: "Sign face", cond: "face_condition", cat: "survey_face" },
    { title: "Back of sign", cond: "back_condition", cat: "survey_back" },
    { title: "Post", cond: "post_condition", cat: "survey_post" },
    { title: "Base plate", cond: "base_plate_condition", cat: "survey_base_plate" },
    { title: "Anchor bolts", cond: "anchor_bolt_condition", cat: "survey_anchor_bolts" },
    { title: "Foundation", cond: "foundation_condition", cat: "survey_foundation" }
  ];
  var SIZES = [["sign_size", "Sign size"], ["post_height", "Post height"], ["base_plate_size", "Base plate size"],
               ["anchor_bolt_size", "Anchor bolt size"], ["foundation_size", "Foundation size"]];
  var OTHERS = [["fixing_type", "Fixing type"], ["cap", "Cap"], ["back_clip", "Back clip"], ["grouting", "Grouting"]];

  var lastFix = null; // { lat, lng, acc }
  var unsubForm = null;

  function getPosition() {
    return new Promise(function (res) {
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition(
        function (p) { lastFix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; res(lastFix); },
        function () { res(null); },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    });
  }
  function dist(a, b) { // metres, haversine
    var R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function fmtDist(m) { return m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(1) + " km"; }

  async function fetchFiltered(table, cols, orderCol, apply) {
    var all = [], from = 0, size = 1000;
    for (;;) {
      var q = db.from(table).select(cols);
      q = apply(q).order(orderCol).range(from, from + size - 1);
      var r = await q;
      if (r.error) throw r.error;
      all = all.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return all;
  }

  // dropdown values, kept on the phone for offline use
  async function loadOptions() {
    try {
      var r = await db.from("dropdown_options").select("list_name,value,sort_order").eq("active", true).order("sort_order");
      if (r.error) throw r.error;
      var m = {};
      r.data.forEach(function (o) { (m[o.list_name] = m[o.list_name] || []).push(o.value); });
      try { await Store.kvSet("options", m); } catch (e) { /* ignore */ }
      return m;
    } catch (e) {
      var c = null; try { c = await Store.kvGet("options"); } catch (e2) { /* ignore */ }
      return c || {};
    }
  }

  // ---------------------------------------------------------------- LIST + MAP
  async function showList() {
    if (unsubForm) { unsubForm(); unsubForm = null; }
    A.clear();
    var me = A.getMe();
    if (me.role !== "survey" && !A.isOffice()) { A.view.appendChild(h("p", { text: "Survey teams only.", class: "bad" })); A.view.appendChild(A.backBtn()); return; }
    var status = h("div", { class: "msg", text: "Loading..." });
    var mapDiv = h("div", { class: "map" });
    var search = h("input", { type: "search", placeholder: "Search OBJECTID, zone, type", class: "full" });
    var list = h("div");
    A.view.appendChild(h("h2", { text: "To survey" }));
    A.view.appendChild(status);
    A.view.appendChild(mapDiv);
    A.view.appendChild(A.btn("Find my location", function () { locate(); }, "grey"));
    A.view.appendChild(search); A.view.appendChild(list); A.view.appendChild(A.backBtn());

    var assets = [], inProgress = {}, colours = {}, map = null, meMarker = null, shown = 100;
    try {
      var res = await Promise.all([
        fetchFiltered("assets", "objectid,zone,sub_category,defect_type,lat,lng,team", "objectid", function (q) { return q.eq("stage", "registered"); }),
        db.from("surveys").select("objectid").eq("status", "in_progress"),
        db.from("teams").select("code,colour")
      ]);
      assets = res[0];
      (res[1].data || []).forEach(function (s) { inProgress[s.objectid] = true; });
      (res[2].data || []).forEach(function (t) { colours[t.code] = t.colour; });
    } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); return; }
    status.textContent = assets.length + " to survey";
    if (!assets.length) return;

    function open(id) { location.hash = "#survey/" + encodeURIComponent(id); }

    if (root.L) {
      map = L.map(mapDiv, { preferCanvas: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(map);
      var pts = [];
      assets.forEach(function (a) {
        if (a.lat == null || a.lng == null) return;
        var colour = colours[a.team] || "#1a73e8";
        var m = L.circleMarker([a.lat, a.lng], { radius: 9, color: "#fff", weight: 2, fillColor: colour, fillOpacity: inProgress[a.objectid] ? 0.5 : 0.95 }).addTo(map);
        var pop = h("div", null, h("b", { text: a.objectid }), h("div", { text: [a.zone, a.sub_category].filter(Boolean).join(" - ") }),
          h("button", { text: inProgress[a.objectid] ? "Continue survey" : "Start survey", onclick: function () { open(a.objectid); } }));
        m.bindPopup(pop);
        pts.push([a.lat, a.lng]);
      });
      if (pts.length) map.fitBounds(pts, { padding: [20, 20], maxZoom: 17 }); else map.setView([25.29, 51.53], 11);
    } else {
      mapDiv.textContent = "Map not available (no signal and no saved map). The list below still works.";
      mapDiv.className = "note";
    }

    async function locate() {
      status.textContent = "Finding your location...";
      var fix = await getPosition();
      status.textContent = assets.length + " to survey";
      if (!fix) { status.className = "msg bad"; status.textContent = "Location not available. Check that location is on for Chrome."; return; }
      status.className = "msg";
      if (map) {
        if (meMarker) meMarker.remove();
        meMarker = L.circleMarker([fix.lat, fix.lng], { radius: 7, color: "#fff", weight: 2, fillColor: "#d93025", fillOpacity: 1 }).addTo(map);
        map.setView([fix.lat, fix.lng], Math.max(map.getZoom(), 16));
      }
      renderList();
    }

    function renderList() {
      var q = search.value.trim().toLowerCase();
      var rows = assets.filter(function (a) { return !q || [a.objectid, a.zone, a.sub_category, a.defect_type].join(" ").toLowerCase().indexOf(q) >= 0; });
      if (lastFix) {
        rows = rows.map(function (a) { return { a: a, d: a.lat == null ? 1e12 : dist(lastFix, { lat: a.lat, lng: a.lng }) }; })
          .sort(function (x, y) { return x.d - y.d; });
      } else rows = rows.map(function (a) { return { a: a, d: null }; });
      list.replaceChildren();
      rows.slice(0, shown).forEach(function (x) {
        var a = x.a;
        var item = h("div", { class: "pick" }, h("div", null,
          h("b", { text: a.objectid }), inProgress[a.objectid] ? h("span", { class: "badge", text: "in progress" }) : null,
          h("div", { text: [a.zone, a.sub_category, a.defect_type].filter(Boolean).join(" - ") }),
          x.d != null && x.d < 1e12 ? h("div", { class: "note", text: fmtDist(x.d) + " away" }) : null));
        item.onclick = function () { open(a.objectid); };
        list.appendChild(item);
      });
      if (rows.length > shown) list.appendChild(A.btn("Show more (" + (rows.length - shown) + " left)", function () { shown += 100; renderList(); }, "grey"));
    }
    search.oninput = function () { shown = 100; renderList(); };
    renderList();
    getPosition().then(function (fix) { if (fix) renderList(); });
  }

  // ---------------------------------------------------------------- FORM
  async function showForm(hash) {
    if (unsubForm) { unsubForm(); unsubForm = null; }
    A.clear();
    var objectid = decodeURIComponent(hash.slice("#survey/".length));
    var status = h("div", { class: "msg", text: "Loading..." });
    A.view.appendChild(h("h2", { text: "Survey " + objectid }));
    A.view.appendChild(status);

    var asset, survey, signsRows, counts = {}, rules = {}, options, catalogue, catById;
    try {
      var a = await db.from("assets").select("*").eq("objectid", objectid).maybeSingle();
      if (a.error) throw a.error;
      if (!a.data) { status.className = "msg bad"; status.textContent = "Not found, or not assigned to your team."; A.view.appendChild(backToList()); return; }
      asset = a.data;
      var s = await db.from("surveys").select("*").eq("objectid", objectid).maybeSingle();
      if (s.error) throw s.error;
      survey = s.data;
      if (!survey) {
        var me = A.getMe();
        var ins = await db.from("surveys").insert({ id: PhotoQueue.uuid(), objectid: objectid, team: asset.team, inspection_date: new Date().toISOString().slice(0, 10) }).select().single();
        if (ins.error) {
          s = await db.from("surveys").select("*").eq("objectid", objectid).maybeSingle();
          if (s.error || !s.data) throw ins.error;
          survey = s.data;
        } else survey = ins.data;
      }
      var rest = await Promise.all([
        db.from("survey_signs").select("slot_no,sign_id").eq("survey_id", survey.id),
        db.from("photos").select("category").eq("owner_id", survey.id),
        db.from("photo_rules").select("category,label,min_count").eq("owner_type", "survey"),
        loadOptions(), Signs.load(db, false)
      ]);
      signsRows = rest[0].data || [];
      (rest[1].data || []).forEach(function (p) { counts[p.category] = (counts[p.category] || 0) + 1; });
      (rest[2].data || []).forEach(function (r) { rules[r.category] = r; });
      options = rest[3]; catalogue = rest[4]; catById = Signs.byId(catalogue);
    } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); A.view.appendChild(backToList()); return; }

    status.textContent = "";
    var readOnly = survey.status !== "in_progress";
    if (readOnly) A.view.appendChild(h("p", { class: "bad", text: "This survey is already submitted. It cannot be changed." }));
    A.view.appendChild(h("div", { class: "card2" },
      A.row("Zone", asset.zone || "-"), A.row("Sub category", asset.sub_category || "-"),
      A.row("Defect type", asset.defect_type || "-"), A.row("PWA Eng. App.", asset.pwa_eng_app || "-")));

    // ---- location
    var locLine = h("div", { class: "note", text: "Location: finding..." });
    function showFix(fix) { locLine.className = fix ? "note ok" : "note bad"; locLine.textContent = fix ? "Location OK (accuracy " + Math.round(fix.acc) + " m)" : "Location not found. Turn on location, then tap Try again."; }
    var fixBtn = A.btn("Try location again", function () { locLine.textContent = "Location: finding..."; getPosition().then(showFix); }, "grey");
    A.view.appendChild(locLine); A.view.appendChild(fixBtn);
    getPosition().then(showFix);

    var fields = {}; // key -> function returning value
    var saveStatus = h("div", { class: "note" });
    var timer = null, saving = false;

    function makeField(key, label, value, listName) {
      var opts = options[listName];
      var input;
      if (opts && opts.length) {
        input = h("select");
        input.appendChild(h("option", { value: "", text: "-- choose --" }));
        var vals = opts.slice(); if (value && vals.indexOf(value) < 0) vals.push(value);
        vals.forEach(function (v) { var o = h("option", { value: v, text: v }); if (v === value) o.selected = true; input.appendChild(o); });
      } else { input = h("input", { type: "text" }); input.value = value || ""; }
      if (readOnly) input.disabled = true;
      input.onchange = input.oninput = queueSave;
      fields[key] = function () { return input.value.trim() === "" ? null : input.value.trim(); };
      return h("label", { class: "fld" }, h("span", { text: label }), input);
    }
    function collect() { var o = {}; Object.keys(fields).forEach(function (k) { o[k] = fields[k](); }); return o; }
    function queueSave() { if (readOnly) return; saveStatus.textContent = "Not saved yet..."; clearTimeout(timer); timer = setTimeout(save, 1200); }
    async function save() {
      if (saving) { timer = setTimeout(save, 800); return; }
      saving = true; saveStatus.textContent = "Saving...";
      var r = await db.from("surveys").update(collect()).eq("id", survey.id);
      saving = false;
      if (r.error) { saveStatus.className = "note bad"; saveStatus.textContent = "Not saved: " + r.error.message; return false; }
      saveStatus.className = "note ok"; saveStatus.textContent = "Saved"; return true;
    }

    // ---- signs
    var slotBox = h("div"), slots = {};
    signsRows.forEach(function (r) { slots[r.slot_no] = r.sign_id; });
    function renderSlots() {
      slotBox.replaceChildren();
      [1, 2, 3].forEach(function (n) {
        var s = slots[n] ? catById[slots[n]] : null;
        var line = h("div", { class: "pick" }, s ? Signs.thumb(s, 56) : h("div", { class: "thumb none", text: "-", style: "width:56px" }),
          h("div", null, h("b", { text: "Sign " + n }), h("div", { text: s ? s.code + " - " + s.name : "not picked" })));
        if (!readOnly) {
          var b = h("button", { text: s ? "Change" : "Pick sign", class: "small", onclick: function () { Signs.pick(catalogue, async function (sign) {
            var r = await db.from("survey_signs").upsert({ survey_id: survey.id, slot_no: n, sign_id: sign.id }, { onConflict: "survey_id,slot_no" });
            if (r.error) { saveStatus.className = "note bad"; saveStatus.textContent = "Sign not saved: " + r.error.message; return; }
            slots[n] = sign.id; renderSlots();
          }); } });
          line.appendChild(b);
          if (s) line.appendChild(h("button", { text: "Remove", class: "small grey", onclick: async function () {
            var r = await db.from("survey_signs").delete().eq("survey_id", survey.id).eq("slot_no", n);
            if (r.error) { saveStatus.className = "note bad"; saveStatus.textContent = "Not removed: " + r.error.message; return; }
            delete slots[n]; renderSlots(); } }));
        }
        slotBox.appendChild(line);
      });
    }
    A.view.appendChild(h("h3", { text: "Signs at this location (up to 3)" }));
    A.view.appendChild(slotBox); renderSlots();

    // ---- parts with photos
    var photoUi = {}, localThumbs = {};
    function minFor(cat) { return rules[cat] ? rules[cat].min_count : 1; }
    async function pendingByCat() {
      var items = await PhotoQueue.all(), m = { total: 0, stuck: 0 };
      items.forEach(function (it) { if (it.meta.ownerId === survey.id) { m[it.meta.category] = (m[it.meta.category] || 0) + 1; m.total++; if (it.status === "stuck") m.stuck++; } });
      return m;
    }
    async function refreshPhotoUi() {
      var p = await pendingByCat();
      PARTS.forEach(function (part) {
        var done = counts[part.cat] || 0, wait = p[part.cat] || 0, min = minFor(part.cat), ui = photoUi[part.cat];
        if (!ui) return;
        ui.text.className = (done + wait >= min) ? "note ok" : "note bad";
        ui.text.textContent = done + " saved" + (wait ? ", " + wait + " waiting to upload" : "") + " (need " + min + ")";
      });
      queueNote.textContent = p.total ? p.total + " photo(s) waiting to upload" + (p.stuck ? " - " + p.stuck + " failed, open Home to retry" : "") + ". Keep this app open until it reaches 0." : "";
      return p;
    }
    var queueNote = h("div", { class: "note" });
    A.view.appendChild(h("h3", { text: "Condition and photos" }));
    PARTS.forEach(function (part) {
      var thumbs = h("div", { class: "thumbs" });
      var text = h("div", { class: "note" });
      var file = h("input", { type: "file", accept: "image/*", capture: "environment", style: "display:none" });
      file.onchange = async function () {
        var f = file.files[0]; file.value = ""; if (!f) return;
        try {
          var blob = await Photos.compress(f);
          await PhotoQueue.add({ ownerType: "survey", ownerId: survey.id, folder: objectid, objectid: objectid, category: part.cat,
            lat: lastFix ? lastFix.lat : null, lng: lastFix ? lastFix.lng : null, takenAt: Date.now() }, blob);
          thumbs.appendChild(h("img", { src: URL.createObjectURL(blob), class: "thumb", style: "width:64px" }));
          refreshPhotoUi();
        } catch (e) { saveStatus.className = "note bad"; saveStatus.textContent = "Photo failed: " + (e.message || e); }
      };
      photoUi[part.cat] = { text: text };
      var cam = h("button", { text: "Take photo", class: "small", onclick: function () { file.click(); } });
      if (readOnly) cam.disabled = true;
      A.view.appendChild(h("div", { class: "card2" }, h("b", { text: part.title }),
        makeField(part.cond, "Condition", survey[part.cond], "survey." + part.cond), cam, file, text, thumbs));
    });
    A.view.appendChild(queueNote);
    unsubForm = PhotoQueue.onChange(function () {
      // photos that finished uploading move from "waiting" to "saved"
      db.from("photos").select("category").eq("owner_id", survey.id).then(function (r) {
        if (r.data) { counts = {}; r.data.forEach(function (p) { counts[p.category] = (counts[p.category] || 0) + 1; }); }
        refreshPhotoUi();
      });
    });
    refreshPhotoUi();

    // ---- sizes, other, remarks, date
    A.view.appendChild(h("h3", { text: "Sizes" }));
    SIZES.forEach(function (x) { A.view.appendChild(makeField(x[0], x[1], survey[x[0]], "survey." + x[0])); });
    A.view.appendChild(h("h3", { text: "Other details" }));
    OTHERS.forEach(function (x) { A.view.appendChild(makeField(x[0], x[1], survey[x[0]], "survey." + x[0])); });
    var rem = h("textarea", { rows: "3", class: "full" }); rem.value = survey.remarks || ""; if (readOnly) rem.disabled = true;
    rem.oninput = queueSave; fields.remarks = function () { return rem.value.trim() === "" ? null : rem.value.trim(); };
    A.view.appendChild(h("label", { class: "fld" }, h("span", { text: "Remarks" }), rem));
    var dateIn = h("input", { type: "date" }); dateIn.value = survey.inspection_date || ""; if (readOnly) dateIn.disabled = true;
    dateIn.onchange = queueSave; fields.inspection_date = function () { return dateIn.value || null; };
    A.view.appendChild(h("label", { class: "fld" }, h("span", { text: "Inspection date" }), dateIn));

    A.view.appendChild(saveStatus);
    var msg = h("div", { class: "msg" });
    if (!readOnly) {
      A.view.appendChild(A.btn("Save", function () { clearTimeout(timer); save(); }, "grey"));
      A.view.appendChild(A.btn("Submit survey", async function () {
        msg.className = "msg"; msg.textContent = "Checking...";
        var p = await refreshPhotoUi();
        if (p.total) { msg.className = "msg bad"; msg.textContent = "Wait: " + p.total + " photo(s) are still uploading."; return; }
        msg.textContent = "Getting your location...";
        var fix = await getPosition() || lastFix;
        if (!fix) { msg.className = "msg bad"; msg.textContent = "Location not found. Turn on location and try again."; return; }
        clearTimeout(timer);
        var upd = collect(); upd.status = "submitted"; upd.submit_lat = fix.lat; upd.submit_lng = fix.lng;
        var r = await db.from("surveys").update(upd).eq("id", survey.id);
        if (r.error) { msg.className = "msg bad"; msg.textContent = r.error.message; return; }
        location.hash = "#survey";
      }));
      A.view.appendChild(msg);
    }
    A.view.appendChild(backToList());
  }

  function backToList() { return A.btn("Back to list", function () { location.hash = "#survey"; }, "grey"); }

  A.routes.push({ hash: "#survey", fn: showList });
  A.routes.push({ prefix: "#survey/", fn: showForm });
  root.SurveyUI = { dist: dist, fmtDist: fmtDist };
})(window);
