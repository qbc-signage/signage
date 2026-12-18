/* Office view: ALL survey details and ALL survey photos for one OBJECTID (read-only),
   with a button to create that object's own proposal. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;

  var SHARED = [
    { title: window.SignageLanguage.t("Post"), cond: "post_condition", cat: "survey_post", size: ["post_height", "Post height"] },
    { title: window.SignageLanguage.t("Base plate"), cond: "base_plate_condition", cat: "survey_base_plate", size: ["base_plate_size", "Base plate size"] },
    { title: window.SignageLanguage.t("Anchor bolts"), cond: "anchor_bolt_condition", cat: "survey_anchor_bolts", size: ["anchor_bolt_size", "Anchor bolt size"] },
    { title: window.SignageLanguage.t("Foundation"), cond: "foundation_condition", cat: "survey_foundation", size: ["foundation_size", "Foundation size"] }
  ];
  var OTHER = [["fixing_type", "Fixing type"], ["cap", "Cap"], ["grouting", "Grouting"]];
  var urlCache = {};

  function dist(a, b) {
    var R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function when(v) { return v ? String(v).slice(0, 16).replace("T", " ") : "-"; }
  function mapLink(lat, lng) {
    if (lat == null || lng == null) return h("span", { text: "-" });
    return h("a", { href: "https://www.google.com/maps?q=" + lat + "," + lng, target: "_blank", rel: "noopener", text: Number(lat).toFixed(6) + ", " + Number(lng).toFixed(6) });
  }
  function rowNode(label, value) {
    var r = h("div", { class: "row" }, h("span", { text: window.SignageLanguage.t(label) }));
    r.appendChild(value && value.nodeType ? value : h("b", { text: value == null || value === "" ? "-" : String(value) }));
    return r;
  }
  function backBtn() { return A.btn(window.SignageLanguage.t("Back"), function () { if (history.length > 1) history.back(); else location.hash = "#awaiting"; }, "grey"); }

  // load photos with at most 3 downloads at a time
  function loader() {
    var queue = [], active = 0;
    function next() {
      while (active < 3 && queue.length) {
        (function (job) {
          active++;
          var done = function () { active--; next(); };
          if (urlCache[job.fileId]) { job.ok(urlCache[job.fileId]); done(); return; }
          Photos.dataUrl(db, job.fileId).then(function (u) { urlCache[job.fileId] = u; job.ok(u); done(); }, function (e) { job.fail(e); done(); });
        })(queue.shift());
      }
    }
    return function (fileId, ok, fail) { queue.push({ fileId: fileId, ok: ok, fail: fail }); next(); };
  }

  function zoom(src) {
    if (root.Viewer) { Viewer.open({ url: src }); return; }
    var box = h("div", { class: "modal" }, h("div", { class: "modal-in" },
      h("img", { src: src, style: "width:100%" }), A.btn(window.SignageLanguage.t("Close"), function () { box.remove(); }, "grey")));
    document.body.appendChild(box);
  }

  async function show(hash) {
    A.clear();
    if (!A.isOffice()) { A.view.appendChild(h("p", { text: window.SignageLanguage.t("Office and Head Manager only."), class: "bad" })); A.view.appendChild(backBtn()); return; }
    var objectid = decodeURIComponent(hash.slice("#surveydetail/".length));
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Survey details {1}",(objectid)) })); A.view.appendChild(status);

    var asset, survey, sRows, photos, proposals, catById, team = null;
    try {
      var a = await db.from("assets").select("*").eq("objectid", objectid).maybeSingle();
      if (a.error) throw a.error; if (!a.data) throw new Error("Object not found.");
      asset = a.data;
      var s = await db.from("surveys").select("*").eq("objectid", objectid).maybeSingle();
      if (s.error) throw s.error; survey = s.data;
      var rest = await Promise.all([
        survey ? db.from("survey_signs").select("id,slot_no,sign_id,face_condition,back_condition,sign_size,back_clip,is_plate").eq("survey_id", survey.id) : Promise.resolve({ data: [] }),
        db.from("photos").select("id,category,drive_file_id,taken_at,imported_from_phone,lat,lng,uploaded_by,sign_no,survey_sign_row_id").eq("owner_type", "survey").eq("objectid", objectid).is("removed_at", null),
        db.from("proposals").select("id,cm_no,batch,status").eq("objectid", objectid),
        Signs.load(db, false)]);
      sRows = rest[0].data || []; photos = rest[1].data || []; proposals = rest[2].data || [];
      catById = Signs.byId(rest[3]);
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(backBtn()); return; }
    status.textContent = "";
    var slots = {}, signVals = {};
    sRows.forEach(function (r) { slots[r.slot_no] = catById[r.sign_id]; signVals[r.slot_no] = r; });

    A.workMaps?.detail(asset,objectid,"Survey location");
    // ---- object + survey facts
    var card = h("div", { class: "card2" });
    card.appendChild(rowNode(window.SignageLanguage.t("Zone"), asset.zone || "-")); card.appendChild(rowNode(window.SignageLanguage.t("Sub category"), asset.sub_category || "-"));
    card.appendChild(rowNode(window.SignageLanguage.t("Defect type"), asset.defect_type || "-")); card.appendChild(rowNode(window.SignageLanguage.t("PWA Eng. App."), asset.pwa_eng_app || "-"));
    card.appendChild(rowNode(window.SignageLanguage.t("Survey team"), asset.team));
    card.appendChild(rowNode(window.SignageLanguage.t("Planned location"), mapLink(asset.lat, asset.lng)));
    if (survey) {
      card.appendChild(rowNode(window.SignageLanguage.t("Survey status"), survey.status)); card.appendChild(rowNode(window.SignageLanguage.t("Inspector"), survey.inspector_email || "-"));
      card.appendChild(rowNode(window.SignageLanguage.t("Inspection date"), survey.inspection_date || "-")); card.appendChild(rowNode(window.SignageLanguage.t("Submitted at"), when(survey.completed_at)));
      card.appendChild(rowNode(window.SignageLanguage.t("Submit location"), mapLink(survey.submit_lat, survey.submit_lng)));
      if (survey.submit_lat != null && asset.lat != null) card.appendChild(rowNode(window.SignageLanguage.t("Distance from planned pin"), Math.round(dist({ lat: asset.lat, lng: asset.lng }, { lat: survey.submit_lat, lng: survey.submit_lng })) + " m"));
    } else card.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("No survey was found for this object.") }));
    A.view.appendChild(card);
    if (!survey) { A.view.appendChild(backBtn()); return; }

    // ---- photos by category (and by sign)
    var load = loader(), byKey = {}, unassigned = [];
    function k(cat, n) { return cat + "|" + (n || 0); }
    photos.forEach(function (p) {
      // surveys made before the per-sign form have face/back photos without a sign number: show them under sign 1
      var n = p.sign_no || ((p.category === "survey_face" || p.category === "survey_back") ? 1 : 0);
      if (p.category === "survey_face" || p.category === "survey_back") {
        var r = signVals[n];
        if (!r || (r.is_plate ? p.survey_sign_row_id !== r.id : !!p.survey_sign_row_id)) { unassigned.push(p); return; }
      }
      (byKey[k(p.category, n)] = byKey[k(p.category, n)] || []).push(p);
    });
    function photoCell(p) {
      var img = h("img", { class: "thumb", style: "width:130px;cursor:pointer", alt: "loading..." });
      var cell = h("div", { style: "width:130px" }, img, h("div", { class: "note", text: p.imported_from_phone ? window.SignageLanguage.t("Imported from phone") : when(p.taken_at) }),
        p.lat != null ? h("div", { class: "note" }, mapLink(p.lat, p.lng)) : null);
      img.onclick = function () { if (img.src) zoom(img.src); };
      load(p.drive_file_id, function (u) { img.src = u; img.removeAttribute("alt"); }, function () { img.alt = "photo not loaded"; });
      return cell;
    }
    function photoBlock(label, list) {
      var wrap = h("div", null, h("div", { class: "note", text: window.SignageLanguage.t(label) + " (" + list.length + ")" }));
      if (!list.length) { wrap.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("No photo") })); return wrap; }
      var th = h("div", { class: "thumbs" }); list.forEach(function (p) { th.appendChild(photoCell(p)); }); wrap.appendChild(th); return wrap;
    }

    // ---- 1. full sign photo (= defect photo in the proposal)
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("Full sign photo (defect photo)") }));
    A.view.appendChild(h("div", { class: "card2" }, photoBlock("Full sign", byKey[k("survey_full_sign", 0)] || [])));

    // ---- 2. every sign has its own sign-face section
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("Signs") }));
    var slotNos = Object.keys(slots).map(Number).sort();
    if (!slotNos.length) A.view.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("No sign was picked.") }));
    slotNos.forEach(function (n) {
      var sg = slots[n], v = signVals[n] || {};
      var legacy = n === slotNos[0];   // older surveys kept these on the survey itself
      var card = h("div", { class: "card2" }, h("div", { class: "pick", style: "cursor:default" }, sg ? Signs.thumb(sg, 56) : h("div", { class: "thumb none", text: "-", style: "width:56px" }),
        h("div", null, h("b", { text: v.is_plate ? window.SignageLanguage.t("Plate (on the main sign)") : window.SignageLanguage.t("Sign {1}",(n)) }), h("div", { text: sg ? sg.code + " - " + sg.name : window.SignageLanguage.t("unknown sign") }))));
      card.appendChild(rowNode(window.SignageLanguage.t("Sign face condition"), v.face_condition || (legacy && survey.face_condition) || "-"));
      card.appendChild(rowNode(window.SignageLanguage.t("Sign size"), v.sign_size || (legacy && survey.sign_size) || "-"));
      card.appendChild(rowNode(window.SignageLanguage.t("Back of sign condition"), v.back_condition || (legacy && survey.back_condition) || "-"));
      card.appendChild(rowNode(window.SignageLanguage.t("Back clip"), v.back_clip || (legacy && survey.back_clip) || "-"));

      card.appendChild(photoBlock("Sign face photos", byKey[k("survey_face", n)] || []));
      card.appendChild(photoBlock("Back of sign photos", byKey[k("survey_back", n)] || []));
      A.view.appendChild(card);
    });

    // ---- 3. the shared set for the whole OBJECTID
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("Post, base plate, anchor bolts, foundation (shared by all signs)") }));
    SHARED.forEach(function (part) {
      var c = h("div", { class: "card2" }, h("b", { text: part.title }), rowNode(window.SignageLanguage.t("Condition"), survey[part.cond] || "-"), rowNode(part.size[1], survey[part.size[0]] || "-"));
      c.appendChild(photoBlock(part.title + " photos", byKey[k(part.cat, 0)] || []));
      A.view.appendChild(c);
    });
    var known = { survey_full_sign: 1, survey_face: 1, survey_back: 1, survey_post: 1, survey_base_plate: 1, survey_anchor_bolts: 1, survey_foundation: 1 };
    if (unassigned.length) A.view.appendChild(h("div", { class: "card2" }, photoBlock("Unassigned sign or plate photos (not counted)", unassigned)));
    var others = photos.filter(function (p) { return !known[p.category]; });
    if (others.length) A.view.appendChild(h("div", { class: "card2" }, photoBlock("Other photos", others)));
    A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("{1} photo(s) in total. Tap a picture to enlarge.",(photos.length)) }));

    // ---- 4. other details
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("Other details") }));
    var dc = h("div", { class: "card2" });
    OTHER.forEach(function (f) { dc.appendChild(rowNode(f[1], survey[f[0]] || "-")); });
    dc.appendChild(rowNode(window.SignageLanguage.t("Remarks"), h("div", { text: survey.remarks || "-", style: "white-space:pre-wrap;text-align:end" })));
    A.view.appendChild(dc);

    // ---- this object's own proposal(s)
    var box = h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Proposal for {1}",(objectid)) }));
    A.view.appendChild(box);
    var msg = h("div", { class: "msg" });
    if (proposals.length) {
      proposals.forEach(function (p) {
        box.appendChild(h("div", { class: "pick" }, h("div", null, h("b", { text: window.SignageLanguage.t("CM {1}",(p.cm_no || "-")) }), h("div", { class: "note", text: window.SignageLanguage.t("Batch {1} | {2}",(p.batch),(p.status)) }))));
        box.lastChild.onclick = function () { location.hash = "#proposal/" + p.id; };
      });
      box.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("To add another CM for this object, open one of these proposals and use Add another CM.") }));
    } else {
      var batch = h("input", { type: "text", placeholder: window.SignageLanguage.t("Batch / Patch #"), class: "full" });
      box.appendChild(batch);
      box.appendChild(A.btn(window.SignageLanguage.t("Create this object's proposal"), async function () {
        if (!batch.value.trim()) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Enter the batch (Patch #)."); return; }
        msg.className = "msg"; msg.textContent = window.SignageLanguage.t("Creating...");
        var fsp = (byKey[k("survey_full_sign", 0)] || [])[0];
        var ins = await db.from("proposals").insert({ objectid: objectid, zone: asset.zone || "-", batch: batch.value.trim(), shared_supports: true, inspection_date: survey.inspection_date || null, defect_photo_id: fsp ? fsp.id : null }).select("id");
        if (ins.error || !ins.data || !ins.data[0]) { msg.className = "msg bad"; msg.textContent = (ins.error && ins.error.message) || window.SignageLanguage.t("Not created."); return; }
        var mains = sRows.filter(function (r) { return !r.is_plate; });
        var plateIds = sRows.filter(function (r) { return r.is_plate; }).sort(function (a, b) { return a.slot_no - b.slot_no; }).map(function (r) { return r.sign_id; });
        var firstSlot = mains.reduce(function (n, r) { return Math.min(n, r.slot_no); }, 6);
        var rows = mains.map(function (r) { return { proposal_id: ins.data[0].id, slot_no: r.slot_no, sign_id: r.sign_id, qty: 1, post_qty: r.slot_no === firstSlot ? 1 : 0, foundation_qty: r.slot_no === firstSlot ? 1 : 0, plate_sign_ids: (r.slot_no === firstSlot && plateIds.length) ? plateIds : null }; });
        if (rows.length) { var sr = await db.from("proposal_signs").insert(rows); if (sr.error) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Created, but signs were not copied: {1}",(sr.error.message)); return; } }
        location.hash = "#proposal/" + ins.data[0].id;
      }));
    }
    A.view.appendChild(msg); A.view.appendChild(backBtn());
  }

  A.routes.push({ prefix: "#surveydetail/", page: ["awaiting", "proposals"], fn: show });
})(window);
