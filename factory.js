/* Factory Manager (PC): CMs ready for the factory, the production form, and hand-over to ONE installation team. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;
  var flash = null;   // message kept across the re-draw after saving

  function allowed() {
    A.clear();
    var me = A.getMe();
    if (me.role === "factory" || A.isOffice()) return true;
    A.view.appendChild(h("p", { text: "Factory Manager, Office and Head Manager only.", class: "bad" })); A.view.appendChild(A.backBtn());
    return false;
  }
  function today() { return new Date().toISOString().slice(0, 10); }
  function int(v) { var t = String(v == null ? "" : v).trim(); if (t === "") return null; var n = Number(t); return Number.isInteger(n) && n >= 0 ? n : NaN; }
  async function loadOptions() {
    var r = await db.from("dropdown_options").select("list_name,value,sort_order").eq("active", true).order("sort_order");
    var m = {}; (r.data || []).forEach(function (o) { (m[o.list_name] = m[o.list_name] || []).push(o.value); });
    return m;
  }
  function picker(options, listName, value) {
    var opts = options[listName], input;
    if (opts && opts.length) {
      input = h("select"); input.appendChild(h("option", { value: "", text: "-- choose --" }));
      var vals = opts.slice(); if (value && vals.indexOf(value) < 0) vals.push(value);
      vals.forEach(function (v) { var o = h("option", { value: v, text: v }); if (v === value) o.selected = true; input.appendChild(o); });
    } else { input = h("input", { type: "text" }); input.value = value || ""; }
    return input;
  }
  function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: label }), input); }
  function txt(input) { var v = input.value.trim(); return v === "" ? null : v; }

  // ================================================================ LIST
  async function showList() {
    if (!allowed()) return;
    var status = h("div", { class: "msg", text: "Loading..." });
    A.view.appendChild(h("h2", { text: "Factory" })); A.view.appendChild(status);
    var props = [], recs = {};
    try {
      var r = await db.from("proposals").select("id,objectid,zone,batch,cm_no,status,stage,early_start,early_start_approved_by").in("stage", ["ready_for_factory", "factory_cm"]).order("cm_no").range(0, 999);
      if (r.error) throw r.error; props = r.data;
      var f = await db.from("factory_records").select("cm_no,s_no,cm_status").order("cm_no").range(0, 4999);
      if (f.error) throw f.error; f.data.forEach(function (x) { recs[x.cm_no] = x; });
    } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); return; }
    status.textContent = "";
    var search = h("input", { type: "search", placeholder: "Search CM, OBJECTID, zone", class: "full" });
    var box = h("div");
    function section(title, stage) {
      var q = search.value.trim().toLowerCase();
      var rows = props.filter(function (p) { return p.stage === stage && (!q || [p.cm_no, p.objectid, p.zone, p.batch].join(" ").toLowerCase().indexOf(q) >= 0); });
      var wrap = h("div", null, h("h3", { text: title + " (" + rows.length + ")" }));
      rows.slice(0, 200).forEach(function (p) {
        var rec = recs[p.cm_no];
        var item = h("div", { class: "pick" }, h("div", null, h("b", { text: "CM " + (p.cm_no || "-") }),
          p.status !== "approved" && p.early_start ? h("span", { class: "badge", text: "started before approval" }) : null,
          rec && rec.cm_status ? h("span", { class: "badge", text: rec.cm_status }) : null,
          h("div", { class: "note", text: "OBJECTID " + p.objectid + " | Zone " + p.zone + " | Batch " + p.batch })));
        item.onclick = function () { location.hash = "#factory/" + p.id; };
        wrap.appendChild(item);
      });
      if (rows.length > 200) wrap.appendChild(h("p", { class: "note", text: "Showing 200. Search to narrow." }));
      if (!rows.length) wrap.appendChild(h("p", { class: "note", text: "Nothing here." }));
      return wrap;
    }
    function render() { box.replaceChildren(); box.appendChild(section("Ready for factory", "ready_for_factory")); box.appendChild(section("Factory CM (in production)", "factory_cm")); }
    search.oninput = render; render();
    A.view.appendChild(search); A.view.appendChild(box); A.view.appendChild(A.backBtn());
  }

  // ================================================================ FORM
  async function showForm(hash) {
    if (!allowed()) return;
    var id = hash.slice("#factory/".length);
    var status = h("div", { class: "msg", text: "Loading..." });
    A.view.appendChild(status);
    var p, asset, psigns, catById, rec = null, items = [], job = null, teams = [], options, nextS = 1;
    try {
      var r = await db.from("proposals").select("*").eq("id", id).maybeSingle();
      if (r.error) throw r.error; if (!r.data) throw new Error("This CM is not available to you (not approved, or already given to a team).");
      p = r.data;
      if (!p.cm_no) throw new Error("This proposal has no CM number.");
      var rest = await Promise.all([
        db.from("assets").select("objectid,zone,lat,lng,pwa_eng_app").eq("objectid", p.objectid).maybeSingle(),
        db.from("proposal_signs").select("slot_no,sign_id,qty,post_qty,foundation_qty").eq("proposal_id", id).order("slot_no"),
        Signs.load(db, false),
        db.from("factory_records").select("*").eq("cm_no", p.cm_no).maybeSingle(),
        db.from("install_jobs").select("team,status").eq("cm_no", p.cm_no).maybeSingle(),
        db.from("teams").select("code,name,type,active").eq("type", "install"),
        loadOptions(),
        db.from("factory_records").select("s_no").order("s_no", { ascending: false }).limit(1)]);
      asset = rest[0].data || {}; psigns = (rest[1].data || []).slice().sort(function (a, b) { return a.slot_no - b.slot_no; });
      catById = Signs.byId(rest[2]); rec = rest[3].data; job = rest[4].data;
      teams = (rest[5].data || []).filter(function (t) { return t.active !== false; }); options = rest[6];
      nextS = ((rest[7].data && rest[7].data[0] && rest[7].data[0].s_no) || 0) + 1;
      if (rec) { var it = await db.from("factory_items").select("*").eq("factory_id", rec.id); if (it.error) throw it.error; items = it.data || []; }
    } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); A.view.appendChild(backBtn()); return; }
    status.textContent = "";

    var approved = p.status === "approved", early = p.early_start && p.early_start_approved_by;
    A.view.appendChild(h("h2", { text: "Factory: CM " + p.cm_no }));
    A.view.appendChild(h("div", { class: "card2" }, A.row("OBJECTID", p.objectid), A.row("Zone", p.zone), A.row("Batch (Patch #)", p.batch),
      A.row("Approval", approved ? "Approved" + (p.approved_by ? " by " + p.approved_by : "") : p.status + (early ? " - Head Manager allowed an early start" : ""))));
    if (!approved && !early) A.view.appendChild(h("p", { class: "bad", text: "This CM is not approved. Factory work is blocked until it is approved." }));

    // ---- header fields
    var sIn = h("input", { type: "number", min: "0" }); sIn.value = rec && rec.s_no != null ? rec.s_no : nextS;
    var cmIn = h("input", { type: "text" }); cmIn.value = p.cm_no; cmIn.disabled = true;
    var oidIn = h("input", { type: "text" }); oidIn.value = p.objectid; oidIn.disabled = true;
    var stSel = picker(options, "factory.cm_status", rec && rec.cm_status);
    var zoneIn = h("input", { type: "text" }); zoneIn.value = (rec && rec.zone) || p.zone || asset.zone || "";
    var latIn = h("input", { type: "text" }); latIn.value = rec && rec.lat != null ? rec.lat : (asset.lat != null ? asset.lat : "");
    var lngIn = h("input", { type: "text" }); lngIn.value = rec && rec.lng != null ? rec.lng : (asset.lng != null ? asset.lng : "");
    var pwaIn = h("input", { type: "text" }); pwaIn.value = (rec && rec.pwa_eng) || asset.pwa_eng_app || "";
    var fabIn = h("input", { type: "date" }); fabIn.value = (rec && rec.fabrication_date) || "";
    var insIn = h("input", { type: "date" }); insIn.value = (rec && rec.installation_date) || "";
    [fld("S.No", sIn), fld("CM No", cmIn), fld("OBJECTID", oidIn), fld("CM status", stSel), fld("Zone", zoneIn), fld("Latitude", latIn), fld("Longitude", lngIn),
     fld("PWA Eng.", pwaIn), fld("Fabrication date", fabIn), fld("Installation date", insIn)].forEach(function (n) { A.view.appendChild(n); });

    // ---- lines per proposal sign: sign face, post, foundation
    var lines = [];  // { kind, slot, get: fn -> row or throws }
    function existing(kind, slot) { return items.filter(function (x) { return x.kind === kind && x.slot_no === slot; })[0] || {}; }
    A.view.appendChild(h("h3", { text: "Signs, posts and foundations" }));
    if (!psigns.length) A.view.appendChild(h("p", { class: "bad", text: "This proposal has no signs." }));
    psigns.forEach(function (ps) {
      var sg = catById[ps.sign_id] || {}, e = existing("sign", ps.slot_no);
      var shape = picker(options, "factory.shape", e.shape), mat = picker(options, "factory.material", e.material), typ = picker(options, "factory.type", e.type);
      var face = h("input", { type: "text" }); face.value = e.face_ref || sg.code || "";
      var size = h("input", { type: "text" }); size.value = e.size_mm || "";
      var q = h("input", { type: "number", min: "1" }); q.value = e.qty != null ? e.qty : ps.qty;
      A.view.appendChild(h("div", { class: "card2" }, h("div", { class: "pick", style: "cursor:default" }, Signs.thumb(sg, 56),
        h("div", null, h("b", { text: "Sign " + ps.slot_no + ": " + (sg.code || "?") + " - " + (sg.name || "") }), h("div", { class: "note", text: "Proposal: sign " + ps.qty + ", post " + ps.post_qty + ", foundation " + ps.foundation_qty }))),
        fld("Sign face ref", face), fld("Shape", shape), fld("Material", mat), fld("Type", typ), fld("Size (mm)", size), fld("Qty", q)));
      lines.push({ kind: "sign", slot: ps.slot_no, label: "Sign " + ps.slot_no, propQty: ps.qty, get: function () {
        var n = int(q.value); if (!(n > 0)) throw new Error("Sign " + ps.slot_no + ": quantity must be 1 or more.");
        return { kind: "sign", slot_no: ps.slot_no, sign_id: ps.sign_id, face_ref: txt(face), shape: txt(shape), material: txt(mat), type: txt(typ), size_mm: txt(size), qty: n };
      } });
      if (ps.post_qty > 0) {
        var pe = existing("post", ps.slot_no);
        var pt = picker(options, "factory.post_type", pe.post_type);
        var mh = h("input", { type: "number", min: "0" }); mh.value = pe.mounting_height_mm != null ? pe.mounting_height_mm : "";
        var ht = h("input", { type: "number", min: "0" }); ht.value = pe.height_mm != null ? pe.height_mm : "";
        var pq = h("input", { type: "number", min: "1" }); pq.value = pe.qty != null ? pe.qty : ps.post_qty;
        A.view.appendChild(h("div", { class: "card2" }, h("b", { text: "Post for sign " + ps.slot_no }), fld("Post type", pt), fld("Mounting height (mm)", mh), fld("Height (mm)", ht), fld("Qty", pq)));
        lines.push({ kind: "post", slot: ps.slot_no, label: "Post " + ps.slot_no, propQty: ps.post_qty, get: function () {
          var n = int(pq.value), a = int(mh.value), b = int(ht.value);
          if (!(n > 0)) throw new Error("Post " + ps.slot_no + ": quantity must be 1 or more.");
          if (Number.isNaN(a) || Number.isNaN(b)) throw new Error("Post " + ps.slot_no + ": heights must be whole numbers in mm.");
          return { kind: "post", slot_no: ps.slot_no, post_type: txt(pt), mounting_height_mm: a, height_mm: b, qty: n };
        } });
      }
      if (ps.foundation_qty > 0) {
        var fe = existing("foundation", ps.slot_no);
        var fl = h("input", { type: "number", min: "0" }); fl.value = fe.fnd_l_mm != null ? fe.fnd_l_mm : "";
        var fw = h("input", { type: "number", min: "0" }); fw.value = fe.fnd_w_mm != null ? fe.fnd_w_mm : "";
        var fh = h("input", { type: "number", min: "0" }); fh.value = fe.fnd_h_mm != null ? fe.fnd_h_mm : "";
        var fq = h("input", { type: "number", min: "1" }); fq.value = fe.qty != null ? fe.qty : ps.foundation_qty;
        A.view.appendChild(h("div", { class: "card2" }, h("b", { text: "Foundation for sign " + ps.slot_no }), fld("Length L (mm)", fl), fld("Width W (mm)", fw), fld("Height H (mm)", fh), fld("Qty", fq)));
        lines.push({ kind: "foundation", slot: ps.slot_no, label: "Foundation " + ps.slot_no, propQty: ps.foundation_qty, get: function () {
          var n = int(fq.value), l = int(fl.value), w = int(fw.value), hh = int(fh.value);
          if (!(n > 0)) throw new Error("Foundation " + ps.slot_no + ": quantity must be 1 or more.");
          if ([l, w, hh].some(Number.isNaN)) throw new Error("Foundation " + ps.slot_no + ": L, W, H must be whole numbers in mm.");
          return { kind: "foundation", slot_no: ps.slot_no, fnd_l_mm: l, fnd_w_mm: w, fnd_h_mm: hh, qty: n };
        } });
      }
    });

    // ---- save
    var msg = h("div", { class: "msg" });
    async function save() {
      msg.className = "msg"; msg.textContent = "Saving...";
      try {
        var rows = lines.map(function (l) { return l.get(); });
        var diffs = lines.filter(function (l, i) { return rows[i].qty !== l.propQty; }).map(function (l) { return l.label; });
        var lat = latIn.value.trim() === "" ? null : Number(latIn.value), lng = lngIn.value.trim() === "" ? null : Number(lngIn.value);
        if ((lat !== null && !Number.isFinite(lat)) || (lng !== null && !Number.isFinite(lng))) throw new Error("Latitude and longitude must be numbers.");
        var sno = int(sIn.value); if (Number.isNaN(sno)) throw new Error("S.No must be a whole number.");
        var head = { s_no: sno, cm_status: txt(stSel), zone: txt(zoneIn), lat: lat, lng: lng, pwa_eng: txt(pwaIn), fabrication_date: fabIn.value || null, installation_date: insIn.value || null };
        var fid;
        if (rec) {
          var u = await db.from("factory_records").update(head).eq("id", rec.id); if (u.error) throw u.error; fid = rec.id;
        } else {
          var ins = await db.from("factory_records").insert(Object.assign({ cm_no: p.cm_no, objectid: p.objectid }, head)).select("id");
          if (ins.error) throw ins.error; fid = ins.data[0].id;
        }
        var del = await db.from("factory_items").delete().eq("factory_id", fid); if (del.error) throw del.error;
        if (rows.length) {
          var ii = await db.from("factory_items").insert(rows.map(function (x) { return Object.assign({ factory_id: fid }, x); })); if (ii.error) throw ii.error;
        }
        flash = { cls: "ok", text: "Saved." + (diffs.length ? " Note: quantity differs from the proposal for " + diffs.join(", ") + "." : "") };
        showForm(hash);
        return true;
      } catch (e) { msg.className = "msg bad"; msg.textContent = (e && e.message) || String(e); return false; }
    }
    A.view.appendChild(A.btn(rec ? "Save changes" : "Save factory record", save));
    A.view.appendChild(msg);
    if (flash) { msg.className = "msg " + flash.cls; msg.textContent = flash.text; flash = null; }

    // ---- hand over to ONE installation team
    var give = h("div", { class: "card2" }, h("b", { text: "Give to an installation team" })); A.view.appendChild(give);
    var teamSel = h("select"); teamSel.appendChild(h("option", { value: "", text: "-- installation team --" }));
    teams.forEach(function (t) { var o = h("option", { value: t.code, text: t.name + " (" + t.code + ")" }); if (job && job.team === t.code) o.selected = true; teamSel.appendChild(o); });
    if (job) give.appendChild(h("p", { class: "ok", text: "Given to " + job.team + " (" + job.status + ")." }));
    if (!rec) give.appendChild(h("p", { class: "note", text: "Save the factory record first." }));
    else if (!job) {
      give.appendChild(teamSel);
      give.appendChild(A.btn("Give to this team", async function () {
        if (!teamSel.value) { msg.className = "msg bad"; msg.textContent = "Choose a team."; return; }
        if (!confirm("Give CM " + p.cm_no + " to " + teamSel.value + "? Only that team will see it.")) return;
        var r2 = await db.from("install_jobs").insert({ cm_no: p.cm_no, objectid: p.objectid, team: teamSel.value });
        if (r2.error) { msg.className = "msg bad"; msg.textContent = r2.error.message; return; }
        location.hash = "#factory";
      }));
    } else if (A.isOffice() && job.status !== "pending_review" && job.status !== "complete") {
      give.appendChild(teamSel);
      give.appendChild(A.btn("Change team", async function () {
        if (!teamSel.value || teamSel.value === job.team) return;
        if (!confirm("Move CM " + p.cm_no + " to " + teamSel.value + "?")) return;
        var r3 = await db.from("install_jobs").update({ team: teamSel.value }).eq("cm_no", p.cm_no);
        msg.className = r3.error ? "msg bad" : "msg ok"; msg.textContent = r3.error ? r3.error.message : "Moved to " + teamSel.value + ".";
        if (!r3.error) showForm(hash);
      }, "small grey"));
    }
    A.view.appendChild(backBtn());
  }
  function backBtn() { return A.btn("Back to list", function () { location.hash = "#factory"; }, "grey"); }

  A.routes.push({ hash: "#factory", fn: showList });
  A.routes.push({ prefix: "#factory/", fn: showForm });
})(window);
