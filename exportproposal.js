/* "Download proposal Excel" card on the Proposals screen: one file per zone and batch. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;

  function chunks(arr, n) { var o = []; for (var i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; }
  function distinct(list, key) { var m = {}; list.forEach(function (x) { if (x[key]) m[x[key]] = 1; }); return Object.keys(m).sort(); }

  // shrink a photo for Excel (about 480 px wide) so a whole batch stays a small file
  function shrink(dataUrl) {
    return new Promise(function (res) {
      var img = new Image();
      img.onload = function () {
        var s = Math.min(1, 480 / img.width, 320 / img.height), w = Math.max(1, Math.round(img.width * s)), hh = Math.max(1, Math.round(img.height * s));
        var c = document.createElement("canvas"); c.width = w; c.height = hh; c.getContext("2d").drawImage(img, 0, 0, w, hh);
        res({ base64: c.toDataURL("image/jpeg", 0.72).split(",")[1], width: w, height: hh });
      };
      img.onerror = function () { res(null); };
      img.src = dataUrl;
    });
  }
  function pool(tasks, limit, onDone) {   // run async tasks, at most `limit` at a time
    return new Promise(function (resolve) {
      var i = 0, active = 0, done = 0;
      if (!tasks.length) return resolve();
      function next() {
        while (active < limit && i < tasks.length) {
          active++; tasks[i++]().then(function () { return null; }, function () { return null; }).then(function () {
            active--; done++; onDone(done, tasks.length); if (done === tasks.length) resolve(); else next();
          });
        }
      }
      next();
    });
  }
  async function fetchIn(table, cols, key, values, extra) {
    var out = [];
    for (var c of chunks(values, 150)) {
      var q = db.from(table).select(cols).in(key, c); if (extra) q = extra(q);
      var r = await q; if (r.error) throw r.error; out = out.concat(r.data);
    }
    return out;
  }

  // gather everything for one zone + batch and build the rows
  async function collect(zone, batch, progress) {
    var props = [], from = 0;
    for (;;) {
      var r = await db.from("proposals").select("id,objectid,zone,batch,cm_no,status,inspection_date,proposed_work,defect_photo_id").eq("zone", zone).eq("batch", batch).order("objectid").range(from, from + 999);
      if (r.error) throw r.error; props = props.concat(r.data); if (r.data.length < 1000) break; from += 1000;
    }
    if (!props.length) return { items: [], notes: ["No proposals in this zone and batch."] };
    progress("Reading data...");
    var oids = props.map(function (p) { return p.objectid; }), pids = props.map(function (p) { return p.id; });
    var res = await Promise.all([
      fetchIn("assets", "objectid,sub_category,defect_type,pwa_eng_app,lat,lng", "objectid", oids),
      fetchIn("proposal_signs", "proposal_id,slot_no,sign_id,plate_sign_ids", "proposal_id", pids),
      fetchIn("surveys", "*", "objectid", oids),
      Signs.load(db, false)]);
    var assetBy = {}; res[0].forEach(function (a) { assetBy[a.objectid] = a; });
    var catById = Signs.byId(res[3]);
    var surveyBy = {}; res[2].forEach(function (s) { surveyBy[s.objectid] = s; });
    var sSigns = await fetchIn("survey_signs", "survey_id,slot_no,sign_id,face_condition,back_condition,sign_size,back_clip,is_plate", "survey_id", res[2].map(function (s) { return s.id; }));
    // photos: the chosen defect photo, else the survey's Full sign photo
    var photoIds = props.map(function (p) { return p.defect_photo_id; }).filter(Boolean);
    var photoRows = photoIds.length ? await fetchIn("photos", "id,objectid,drive_file_id", "id", photoIds) : [];
    var photoBy = {}; photoRows.forEach(function (p) { photoBy[p.id] = p; });
    var needFallback = props.filter(function (p) { return !p.defect_photo_id || !photoBy[p.defect_photo_id]; }).map(function (p) { return p.objectid; });
    var fallback = {};
    if (needFallback.length) {
      var fb = await fetchIn("photos", "id,objectid,drive_file_id,taken_at,created_at", "objectid", needFallback, function (q) { return q.eq("owner_type", "survey").eq("category", "survey_full_sign"); });
      fb.sort(function (a, b) { var ak=a.taken_at || a.created_at || "", bk=b.taken_at || b.created_at || ""; return ak.localeCompare(bk)||a.id.localeCompare(b.id); }).forEach(function (x) { if (!fallback[x.objectid]) fallback[x.objectid] = x; });
    }

    var items = props.map(function (p) {
      var a = assetBy[p.objectid] || {}, sv = surveyBy[p.objectid];
      var psigns = res[1].filter(function (x) { return x.proposal_id === p.id; }).sort(function (x, y) { return x.slot_no - y.slot_no; });
      var ssigns = sv ? sSigns.filter(function (x) { return x.survey_id === sv.id; }).sort(function (x, y) { return x.slot_no - y.slot_no; })
        .map(function (x) { var c = catById[x.sign_id] || {}; return { slot_no: x.slot_no, code: c.code || "?", is_plate: !!x.is_plate, face_condition: x.face_condition, back_condition: x.back_condition, sign_size: x.sign_size, back_clip: x.back_clip }; }) : [];
      var ph = photoBy[p.defect_photo_id] || fallback[p.objectid] || null;
      return { objectid: p.objectid, sub_category: a.sub_category, defect_type: a.defect_type, pwa_eng_app: a.pwa_eng_app, zone: p.zone,
        lat: a.lat, lng: a.lng, batch: p.batch, cm_no: p.cm_no, inspection_date: p.inspection_date || (sv && sv.inspection_date) || null,
        sign_refs: psigns.map(function (x) { return [((catById[x.sign_id] || {}).code || "?")].concat((x.plate_sign_ids || []).map(function (pid) { return (catById[pid] || {}).code || "?"; })).join(" + "); }).join("\n"),
        survey_text: ExportLogic.surveyText(sv, ssigns), proposed_work: p.proposed_work, status: p.status, _photo: ph };
    });

    // download and shrink the photos, 3 at a time
    var withPhoto = items.filter(function (it) { return it._photo; });
    await pool(withPhoto.map(function (it) {
      return function () { return Photos.dataUrl(db, it._photo.drive_file_id).then(shrink).then(function (img) { it.image = img; }); };
    }), 3, function (d, n) { progress("Loading photos " + d + " of " + n + "..."); });

    var notes = [], counts = {};
    items.forEach(function (it) { counts[it.status] = (counts[it.status] || 0) + 1; });
    notes.push(window.SignageLanguage.t("{1} row(s): {2}.",(items.length),(Object.keys(counts).map(function (k) { return counts[k] + " " + k; }).join(", "))));
    var noCm = items.filter(function (it) { return !it.cm_no; }).length, noImg = items.filter(function (it) { return !it.image; }).length;
    var noWork = items.filter(function (it) { return !it.proposed_work; }).length;
    if (noCm) notes.push(window.SignageLanguage.t("{1} row(s) have no CM #.",(noCm)));
    if (noWork) notes.push(window.SignageLanguage.t("{1} row(s) have no proposed work.",(noWork)));
    if (noImg) notes.push(window.SignageLanguage.t("{1} row(s) have no defect photo.",(noImg)));
    return { items: items, notes: notes };
  }

  A.exportCard = function (allRows) {
    var zones = distinct(allRows, "zone");
    var zSel = h("select"), bSel = h("select"), msg = h("div", { class: "msg" }), out = h("div");
    zSel.appendChild(h("option", { value: "", text: window.SignageLanguage.t("Zone") })); zones.forEach(function (z) { zSel.appendChild(h("option", { value: z, text: z })); });
    function fillBatches() {
      bSel.replaceChildren(); bSel.appendChild(h("option", { value: "", text: window.SignageLanguage.t("Batch") }));
      distinct(allRows.filter(function (r) { return r.zone === zSel.value; }), "batch").forEach(function (b) { bSel.appendChild(h("option", { value: b, text: b })); });
    }
    zSel.onchange = fillBatches; fillBatches();
    var btn = A.btn(window.SignageLanguage.t("Download Excel (one file for this zone and batch)"), async function () {
      out.replaceChildren();
      if (!zSel.value || !bSel.value) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Choose a zone and a batch."); return; }
      btn.disabled = true; msg.className = "msg";
      try {
        var data = await collect(zSel.value, bSel.value, function (t) { msg.textContent = t; });
        if (!data.items.length) { msg.className = "msg bad"; msg.textContent = data.notes[0]; btn.disabled = false; return; }
        msg.textContent = window.SignageLanguage.t("Building the Excel file...");
        var wb = await ExportLogic.buildWorkbook(ExcelJS, data.items, bSel.value);
        var buf = await wb.xlsx.writeBuffer();
        var blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        var fname = ExportLogic.safeFileName(zSel.value, bSel.value);
        var a = h("a", { href: URL.createObjectURL(blob), download: fname }); document.body.appendChild(a); a.click(); a.remove();
        msg.className = "msg ok"; msg.textContent = window.SignageLanguage.t("Downloaded {1} ({2} KB).",(fname),(Math.round(buf.byteLength / 1024)));
        data.notes.forEach(function (n) { out.appendChild(h("p", { class: /no /.test(n) ? "bad" : "note", text: n })); });
      } catch (e) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); }
      btn.disabled = false;
    });
    return h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Download proposal Excel") }),
      h("p", { class: "note", text: window.SignageLanguage.t("One file per zone and batch, one row per OBJECTID, named \"Proposal Zone [zone] Batch [batch].xlsx\". The last column (PWA Eng. Comments) stays empty for the engineer. Sending it to the engineer is done by you.") }),
      zSel, bSel, btn, msg, out);
  };
})(window);
