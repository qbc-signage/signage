/* Office view: ALL survey details and ALL survey photos for one OBJECTID (read-only),
   with a button to create that object's own proposal. */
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
  var DETAILS = [["sign_size", "Sign size"], ["post_height", "Post height"], ["base_plate_size", "Base plate size"],
                 ["anchor_bolt_size", "Anchor bolt size"], ["foundation_size", "Foundation size"],
                 ["fixing_type", "Fixing type"], ["cap", "Cap"], ["back_clip", "Back clip"], ["grouting", "Grouting"]];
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
    var r = h("div", { class: "row" }, h("span", { text: label }));
    r.appendChild(value && value.nodeType ? value : h("b", { text: value == null || value === "" ? "-" : String(value) }));
    return r;
  }
  function backBtn() { return A.btn("Back", function () { if (history.length > 1) history.back(); else location.hash = "#awaiting"; }, "grey"); }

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
    var box = h("div", { class: "modal" }, h("div", { class: "modal-in" },
      h("img", { src: src, style: "width:100%" }), A.btn("Close", function () { box.remove(); }, "grey")));
    document.body.appendChild(box);
  }

  async function show(hash) {
    A.clear();
    if (!A.isOffice()) { A.view.appendChild(h("p", { text: "Office and Head Manager only.", class: "bad" })); A.view.appendChild(backBtn()); return; }
    var objectid = decodeURIComponent(hash.slice("#surveydetail/".length));
    var status = h("div", { class: "msg", text: "Loading..." });
    A.view.appendChild(h("h2", { text: "Survey details " + objectid })); A.view.appendChild(status);

    var asset, survey, sRows, photos, proposals, catById, work, team = null;
    try {
      var a = await db.from("assets").select("*").eq("objectid", objectid).maybeSingle();
      if (a.error) throw a.error; if (!a.data) throw new Error("Object not found.");
      asset = a.data;
      var s = await db.from("surveys").select("*").eq("objectid", objectid).maybeSingle();
      if (s.error) throw s.error; survey = s.data;
      var rest = await Promise.all([
        survey ? db.from("survey_signs").select("slot_no,sign_id").eq("survey_id", survey.id) : Promise.resolve({ data: [] }),
        db.from("photos").select("id,category,drive_file_id,taken_at,lat,lng,uploaded_by").eq("owner_type", "survey").eq("objectid", objectid),
        db.from("proposals").select("id,cm_no,batch,status").eq("objectid", objectid),
        Signs.load(db, false),
        db.from("dropdown_options").select("value,sort_order").eq("list_name", "proposal.proposed_work").eq("active", true).order("sort_order")]);
      sRows = rest[0].data || []; photos = rest[1].data || []; proposals = rest[2].data || [];
      catById = Signs.byId(rest[3]); work = (rest[4].data || []).map(function (x) { return x.value; });
    } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); A.view.appendChild(backBtn()); return; }
    status.textContent = "";

    // ---- object + survey facts
    var card = h("div", { class: "card2" });
    card.appendChild(rowNode("Zone", asset.zone || "-")); card.appendChild(rowNode("Sub category", asset.sub_category || "-"));
    card.appendChild(rowNode("Defect type", asset.defect_type || "-")); card.appendChild(rowNode("PWA Eng. App.", asset.pwa_eng_app || "-"));
    card.appendChild(rowNode("Survey team", asset.team));
    card.appendChild(rowNode("Planned location", mapLink(asset.lat, asset.lng)));
    if (survey) {
      card.appendChild(rowNode("Survey status", survey.status)); card.appendChild(rowNode("Inspector", survey.inspector_email || "-"));
      card.appendChild(rowNode("Inspection date", survey.inspection_date || "-")); card.appendChild(rowNode("Submitted at", when(survey.completed_at)));
      card.appendChild(rowNode("Submit location", mapLink(survey.submit_lat, survey.submit_lng)));
      if (survey.submit_lat != null && asset.lat != null) card.appendChild(rowNode("Distance from planned pin", Math.round(dist({ lat: asset.lat, lng: asset.lng }, { lat: survey.submit_lat, lng: survey.submit_lng })) + " m"));
    } else card.appendChild(h("p", { class: "bad", text: "No survey was found for this object." }));
    A.view.appendChild(card);
    if (!survey) { A.view.appendChild(backBtn()); return; }

    // ---- signs
    A.view.appendChild(h("h3", { text: "Signs" }));
    var slots = {}; sRows.forEach(function (r) { slots[r.slot_no] = catById[r.sign_id]; });
    [1, 2, 3].forEach(function (n) {
      var sg = slots[n];
      if (!sg && n > 1) return;
      A.view.appendChild(h("div", { class: "pick" }, sg ? Signs.thumb(sg, 56) : h("div", { class: "thumb none", text: "-", style: "width:56px" }),
        h("div", null, h("b", { text: "Sign " + n }), h("div", { text: sg ? sg.code + " - " + sg.name : "not picked" }))));
    });

    // ---- parts: condition + that part's photos
    var load = loader(), byCat = {};
    photos.forEach(function (p) { (byCat[p.category] = byCat[p.category] || []).push(p); });
    function photoCell(p) {
      var img = h("img", { class: "thumb", style: "width:130px;cursor:pointer", alt: "loading..." });
      var cell = h("div", { style: "width:130px" }, img, h("div", { class: "note", text: when(p.taken_at) }),
        p.lat != null ? h("div", { class: "note" }, mapLink(p.lat, p.lng)) : null);
      img.onclick = function () { if (img.src) zoom(img.src); };
      load(p.drive_file_id, function (u) { img.src = u; img.removeAttribute("alt"); }, function () { img.alt = "photo not loaded"; });
      return cell;
    }
    A.view.appendChild(h("h3", { text: "Condition and photos" }));
    PARTS.forEach(function (part) {
      var list = byCat[part.cat] || [], c = h("div", { class: "card2" }, h("b", { text: part.title }), rowNode("Condition", survey[part.cond] || "-"));
      var th = h("div", { class: "thumbs" }); list.forEach(function (p) { th.appendChild(photoCell(p)); });
      c.appendChild(list.length ? th : h("p", { class: "bad", text: "No photo" }));
      A.view.appendChild(c);
    });
    var known = {}; PARTS.forEach(function (p) { known[p.cat] = 1; });
    var others = photos.filter(function (p) { return !known[p.category]; });
    if (others.length) { var oc = h("div", { class: "card2" }, h("b", { text: "Other photos" })), ot = h("div", { class: "thumbs" }); others.forEach(function (p) { ot.appendChild(photoCell(p)); }); oc.appendChild(ot); A.view.appendChild(oc); }
    A.view.appendChild(h("p", { class: "note", text: photos.length + " photo(s) in total. Tap a picture to enlarge." }));

    // ---- sizes and details
    A.view.appendChild(h("h3", { text: "Sizes and details" }));
    var dc = h("div", { class: "card2" });
    DETAILS.forEach(function (f) { dc.appendChild(rowNode(f[1], survey[f[0]] || "-")); });
    A.view.appendChild(dc);
    A.view.appendChild(h("h3", { text: "Remarks" }));
    A.view.appendChild(h("div", { class: "card2" }, h("div", { text: survey.remarks || "-", style: "white-space:pre-wrap" })));

    // ---- this object's own proposal(s)
    var box = h("div", { class: "card2" }, h("b", { text: "Proposal for " + objectid }));
    A.view.appendChild(box);
    var msg = h("div", { class: "msg" });
    if (proposals.length) {
      proposals.forEach(function (p) {
        box.appendChild(h("div", { class: "pick" }, h("div", null, h("b", { text: "CM " + (p.cm_no || "-") }), h("div", { class: "note", text: "Batch " + p.batch + " | " + p.status }))));
        box.lastChild.onclick = function () { location.hash = "#proposal/" + p.id; };
      });
      box.appendChild(h("p", { class: "note", text: "To add another CM for this object, open one of these proposals and use Add another CM." }));
    } else {
      var batch = h("input", { type: "text", placeholder: "Batch / Patch #", class: "full" });
      var wsel = h("select"); wsel.appendChild(h("option", { value: "", text: "Proposed work (optional)" }));
      work.forEach(function (v) { wsel.appendChild(h("option", { value: v, text: v })); });
      box.appendChild(batch); if (work.length) box.appendChild(wsel);
      box.appendChild(A.btn("Create this object's proposal", async function () {
        if (!batch.value.trim()) { msg.className = "msg bad"; msg.textContent = "Enter the batch (Patch #)."; return; }
        msg.className = "msg"; msg.textContent = "Creating...";
        var ins = await db.from("proposals").insert({ objectid: objectid, zone: asset.zone || "-", batch: batch.value.trim(), proposed_work: wsel.value || null, inspection_date: survey.inspection_date || null }).select("id");
        if (ins.error || !ins.data || !ins.data[0]) { msg.className = "msg bad"; msg.textContent = (ins.error && ins.error.message) || "Not created."; return; }
        var rows = sRows.map(function (r) { return { proposal_id: ins.data[0].id, slot_no: r.slot_no, sign_id: r.sign_id, qty: 1, post_qty: 1, foundation_qty: 1 }; });
        if (rows.length) { var sr = await db.from("proposal_signs").insert(rows); if (sr.error) { msg.className = "msg bad"; msg.textContent = "Created, but signs were not copied: " + sr.error.message; return; } }
        location.hash = "#proposal/" + ins.data[0].id;
      }));
    }
    A.view.appendChild(msg); A.view.appendChild(backBtn());
  }

  A.routes.push({ prefix: "#surveydetail/", fn: show });
})(window);
