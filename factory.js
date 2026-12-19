/* Factory Manager (PC): CMs ready for the factory, the production form, and hand-over to ONE installation team. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db,T=root.SignageLanguage.t,S=root.SignageLanguage.status,controls=root.FormContract;
  var flash = null;   // message kept across the re-draw after saving

  function allowed() {
    A.clear();
    var me = A.getMe();
    if (me.role === "factory" || A.isOffice()) return true;
    A.view.appendChild(h("p", { text: window.SignageLanguage.t("Factory Manager, Office and Head Manager only."), class: "bad" })); A.view.appendChild(A.backBtn());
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
      input = h("select"); input.appendChild(h("option", { value: "", text: window.SignageLanguage.t("-- choose --") }));
      var vals = opts.slice(); if (value && vals.indexOf(value) < 0) vals.push(value);
      vals.forEach(function (v) { var o = h("option", { value: v, text: v }); if (v === value) o.selected = true; input.appendChild(o); });
    } else { input = h("input", { type: "text" }); input.value = value || ""; }
    return input;
  }
  function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: label }), input); }
  function txt(input) { var v = input.value.trim(); return v === "" ? null : v; }

  // ================================================================ LIST (with bulk actions)
  var SEL = {};   // selected proposals: id -> proposal (kept while you search and tick)
  var RESULT = null;   // result of the last bulk run, shown again after the list re-reads

  // a clear confirm step that shows the COUNT before anything is saved
  function confirmBox(title, lines, okText, onOk) {
    var box = h("div", { class: "modal" });
    var inner = h("div", { class: "modal-in" }, h("h3", { text: title }));
    lines.forEach(function (l) { inner.appendChild(h("p", { text: l, class: l.indexOf("skipped") >= 0 ? "bad" : "" })); });
    inner.appendChild(A.btn(okText, function () { box.remove(); onOk(); }));
    inner.appendChild(A.btn(window.SignageLanguage.t("Cancel"), function () { box.remove(); }, "grey"));
    box.appendChild(inner); document.body.appendChild(box);
  }

  async function showList() {
    if (!allowed()) return;
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Factory") })); A.view.appendChild(status);
    var props = [], recs = {}, options = {}, teams = [];
    try {
      var r = await db.from("proposals").select("id,objectid,zone,batch,cm_no,status,stage,early_start,early_start_approved_by").in("stage", ["ready_for_factory", "factory_cm"]).order("cm_no").range(0, 999);
      if (r.error) throw r.error; props = r.data;
      var f = await db.from("factory_records").select("cm_no,s_no,cm_status,updated_at").order("cm_no").range(0, 4999);
      if (f.error) throw f.error; f.data.forEach(function (x) { recs[x.cm_no] = x; });
      options = await loadOptions();
      var t = await db.from("teams").select("code,name,type,active").eq("type", "install");
      teams = (t.data || []).filter(function (x) { return x.active !== false; });
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); return; }
    status.textContent = "";
    var ids = {}; props.forEach(function (p) { ids[p.id] = p; });
    Object.keys(SEL).forEach(function (k) { if (!ids[k]) delete SEL[k]; });   // gone from the list (e.g. given to a team)
    var search = h("input", { type: "search", placeholder: window.SignageLanguage.t("Search CM, OBJECTID, zone"), class: "full" });
    var box = h("div"), bulk = h("div", { class: "card2" }), out = h("div", { class: "msg" });

    function rowsFor(stage) {
      var q = search.value.trim().toLowerCase();
      return props.filter(function (p) { return p.stage === stage && (!q || [p.cm_no, p.objectid, p.zone, p.batch].join(" ").toLowerCase().indexOf(q) >= 0); });
    }
    function section(title, stage) {
      var rows = rowsFor(stage), wrap = h("div");
      var all = h("input", { type: "checkbox" }); all.checked = rows.length > 0 && rows.every(function (p) { return SEL[p.id]; });
      all.onchange = function () { rows.forEach(function (p) { if (all.checked) SEL[p.id] = p; else delete SEL[p.id]; }); render(); };
      wrap.appendChild(h("h3", null, all, h("span", { text: T("{1} ({2})",T(title),rows.length) })));
      rows.slice(0, 200).forEach(function (p) {
        var rec = recs[p.cm_no];
        var cb = h("input", { type: "checkbox" }); cb.checked = !!SEL[p.id];
        cb.onchange = function () { if (cb.checked) SEL[p.id] = p; else delete SEL[p.id]; drawBulk(); };
        var info = h("div", { style: "flex:1" }, h("b", { text: window.SignageLanguage.t("CM {1}",(p.cm_no || "-")) }),
          p.status !== "approved" && p.early_start ? h("span", { class: "badge", text: window.SignageLanguage.t("started before approval") }) : null,
          rec && rec.cm_status ? h("span", { class: "badge", text:S(rec.cm_status) }) : null, !rec ? h("span", { class: "badge", style: "background:#e5e7eb", text: window.SignageLanguage.t("no factory record") }) : null,
          h("div", { class: "note", text: window.SignageLanguage.t("OBJECTID {1} | Zone {2} | Batch {3}",(p.objectid),(p.zone),(p.batch)) }));
        info.onclick = function () { location.hash = "#factory/" + p.id; };
        wrap.appendChild(h("div", { class: "pick" }, cb, info));
      });
      if (rows.length > 200) wrap.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Showing 200. Search to narrow.") }));
      if (!rows.length) wrap.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Nothing here.") }));
      return wrap;
    }
    var factoryUi;
    function render() { var matches=rowsFor("ready_for_factory").concat(rowsFor("factory_cm")); factoryUi.count(matches.length,props.length,"CM","CMs"); factoryUi.map(matches); box.replaceChildren(); box.appendChild(section("Ready for factory", "ready_for_factory")); box.appendChild(section("Factory CM (in production)", "factory_cm")); drawBulk(); }

    // ---- run one change per CM, then report each result
    async function runBulk(label, targets, action) {
      out.className = "msg"; out.replaceChildren();
      var ok = 0, fail = [];
      for (var i = 0; i < targets.length; i++) {
        out.textContent = window.SignageLanguage.t("{1} {2} of {3}...",(label),(i + 1),(targets.length));
        var res = await action(targets[i]);
        if (res && res.error) fail.push(window.SignageLanguage.t("CM {1}: {2}",(targets[i].cm_no),(res.error.message))); else ok++;
      }
      RESULT = { cls: fail.length ? "msg bad" : "msg ok", lines: [label + ": " + ok + " done, " + fail.length + " failed."].concat(fail) };
      showResult();
      if (ok) { setTimeout(function () { showList(); }, 50); }   // re-read the list (handed-over CMs leave it)
    }
    function showResult() {
      if (!RESULT) return;
      out.replaceChildren(); out.className = RESULT.cls;
      RESULT.lines.forEach(function (x) { out.appendChild(h("div", { text: x })); });
    }
    function drawBulk() {
      bulk.replaceChildren();
      var chosen = Object.keys(SEL).map(function (k) { return SEL[k]; });
      bulk.appendChild(h("b", { text: window.SignageLanguage.t("{1} selected",(chosen.length)) }));
      if (!chosen.length) { bulk.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Tick CMs to change many at once.") })); return; }
      var withRec = chosen.filter(function (p) { return recs[p.cm_no]; }), noRec = chosen.length - withRec.length;

      // 1. status and dates
      var st = picker(options, "factory.cm_status", ""), fab = h("input", { type: "date" }), ins = h("input", { type: "date" });
      bulk.appendChild(h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Change status / dates") }), fld(window.SignageLanguage.t("New CM status"), st), fld(window.SignageLanguage.t("Set fabrication date (optional)"), fab), fld(window.SignageLanguage.t("Set installation date (optional)"), ins),
        A.btn(window.SignageLanguage.t("Apply to {1} CM(s)",(withRec.length)), function () {
          var status = txt(st);
          if (!status && !fab.value && !ins.value) { out.className = "msg bad"; out.textContent = window.SignageLanguage.t("Choose a status or a date."); return; }
          if (!withRec.length) { out.className = "msg bad"; out.textContent = window.SignageLanguage.t("None of the selected CMs has a factory record yet. Open each one and save its factory record first."); return; }
          var what = [status ? "status '" + status + "'" : null, fab.value ? "fabrication date " + fab.value : null, ins.value ? "installation date " + ins.value : null].filter(Boolean).join(", ");
          confirmBox("Confirm", ["Set " + what + " for " + withRec.length + " CM(s)." ].concat(noRec ? [noRec + " selected CM(s) will be skipped (no factory record yet)."] : []), "Confirm: change " + withRec.length + " CM(s)", function () {
            var patch = {}; if (status) patch.cm_status = status; if (fab.value) patch.fabrication_date = fab.value; if (ins.value) patch.installation_date = ins.value;
            runBulk("Update", withRec, function (p) {
              if(root.TeamFormPolicySource)return db.rpc("signage_factory_bulk_status",{p_proposal:p.id,p_updated:recs[p.cm_no]?.updated_at||null,p_patch:patch});
              return db.from("factory_records").update(patch).eq("cm_no", p.cm_no);
            });
          });
        }), noRec ? h("p", { class: "note", text: window.SignageLanguage.t("{1} of the selected have no factory record and will be skipped.",(noRec)) }) : null));

      // 2. give to ONE team
      var team = h("select"); team.appendChild(h("option", { value: "", text: window.SignageLanguage.t("-- installation team --") }));
      teams.forEach(function (x) { team.appendChild(h("option", { value: x.code, text: x.name + " (" + x.code + ")" })); });
      bulk.appendChild(h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Give to ONE installation team") }), team,
        A.btn(window.SignageLanguage.t("Give {1} CM(s) to this team",(withRec.length)), function () {
          if (!team.value) { out.className = "msg bad"; out.textContent = window.SignageLanguage.t("Choose a team."); return; }
          if (!withRec.length) { out.className = "msg bad"; out.textContent = window.SignageLanguage.t("None of the selected CMs has a factory record yet."); return; }
          confirmBox("Confirm", ["Give " + withRec.length + " CM(s) to " + team.value + ". Only that team will see them, and you can no longer edit them."].concat(noRec ? [noRec + " selected CM(s) will be skipped (no factory record yet)."] : []), "Confirm: give " + withRec.length + " CM(s) to " + team.value, function () {
            runBulk("Hand over", withRec, function (p) { return db.from("install_jobs").insert({ cm_no: p.cm_no, objectid: p.objectid, team: team.value }); });
          });
        }, "grey")));
    }
    if (!status.isConnected) return;
    factoryUi=A.workList({search:search,list:box,mapLabel:window.SignageLanguage.t("Factory map"),map:A.workMaps && function(parent){return A.workMaps.recordList(parent,"Factory work locations",props,p=>({title:p.cm_no||window.SignageLanguage.t("Object {1}",(p.objectid)),stage:p.stage==="factory_cm"?"In production":"Ready for factory",href:"#factory/"+p.id}));}});
    search.oninput = render; render(); A.view.appendChild(bulk); A.view.appendChild(out);
    showResult(); RESULT = null;
    if (A.pages.canSee("tracker")) A.view.appendChild(A.btn(window.SignageLanguage.t("CM tracker (all CMs, read-only)"), function () { location.hash = "#tracker"; }, "grey"));
    A.view.appendChild(A.backBtn());
  }

  // ================================================================ FORM
  async function showForm(hash) {
    if (!allowed()) return;
    var id = hash.slice("#factory/".length);
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(status);
    var p, asset, psigns, catById, rec = null, items = [], job = null, teams = [], options, nextS = 1, configured=null;
    try {
      var r = await db.from("proposals").select("*").eq("id", id).maybeSingle();
      if (r.error) throw r.error; if (!r.data) throw new Error("This CM is not available to you (not approved, or already given to a team).");
      p = r.data;
      if (!p.cm_no) throw new Error("This proposal has no CM number.");
      var rest = await Promise.all([
        db.from("assets").select("objectid,zone,lat,lng,pwa_eng_app").eq("objectid", p.objectid).maybeSingle(),
        db.from("proposal_signs").select("slot_no,sign_id,qty,post_qty,foundation_qty,sign_action,sign_size_mm,sign_size_l_mm,sign_size_w_mm,plate_sign_ids,plate_sizes_mm,post_action,post_type,post_size_mm,foundation_action,fnd_l_mm,fnd_w_mm,fnd_h_mm").eq("proposal_id", id).order("slot_no"),
        Signs.load(db, false),
        db.from("factory_records").select("*").eq("cm_no", p.cm_no).maybeSingle(),
        db.from("install_jobs").select("team,status").eq("cm_no", p.cm_no).maybeSingle(),
        db.from("teams").select("code,name,type,active").eq("type", "install"),
        loadOptions(),
        db.from("factory_records").select("s_no").order("s_no", { ascending: false }).limit(1),
        controls?.load("factory",p.id,A.getMe()?.email)]);
      if (rest[1].error) throw rest[1].error;
      if (rest[3].error) throw rest[3].error;
      if (rest[4].error) throw rest[4].error;
      asset = rest[0].data || {}; psigns = (rest[1].data || []).slice().sort(function (a, b) { return a.slot_no - b.slot_no; });
      catById = Signs.byId(rest[2]); rec = rest[3].data; job = rest[4].data;
      teams = (rest[5].data || []).filter(function (t) { return t.active !== false; }); options = rest[6];
      configured=rest[8]||null;
      nextS = ((rest[7].data && rest[7].data[0] && rest[7].data[0].s_no) || 0) + 1;
      if (rec) { var it = await db.from("factory_items").select("*").eq("factory_id", rec.id); if (it.error) throw it.error; items = it.data || []; }
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(backBtn()); return; }
    status.textContent = "";

    var approved = p.status === "approved", early = p.early_start && p.early_start_approved_by;
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Factory: CM {1}",(p.cm_no)) }));
    var cues=A.formCues({title:window.SignageLanguage.t("Factory progress"),state:rec?"No unsaved changes":"No Factory record saved yet",detail:rec?"Save keeps your changes. Handing over to a team is separate.":"Proposal quantities are suggestions. Save the actual quantities Factory makes."});
    A.view.appendChild(h("div", { class: "card2" }, A.row(window.SignageLanguage.t("OBJECTID"), p.objectid), A.row(window.SignageLanguage.t("Zone"), p.zone), A.row(window.SignageLanguage.t("Batch (Patch #)"), p.batch),
      A.row(window.SignageLanguage.t("Approval"), approved ? "Approved" + (p.approved_by ? " by " + p.approved_by : "") : p.status + (early ? " - Head Manager allowed an early start" : ""))));
    A.workMaps?.detail(asset,p.objectid,"Factory work location");
    if (!approved && !early) A.view.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("This CM is not approved. Factory work is blocked until it is approved.") }));

    function control(key,label,input){return controls?.visible(configured,'field:'+key)===false?document.createDocumentFragment():fld(controls?.required(configured,'field:'+key)?T("{1} (required)",T(label)):T(label),input);}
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
    [['s_no','S.No',sIn],['cm_no','CM No',cmIn],['objectid','OBJECTID',oidIn],['cm_status','CM status',stSel],['zone','Zone',zoneIn],['lat','Latitude',latIn],['lng','Longitude',lngIn],['pwa_eng','PWA Eng.',pwaIn],['fabrication_date','Fabrication date',fabIn],['installation_date','Installation date',insIn]].forEach(([k,l,i])=>A.view.appendChild(control(k,l,i)));


    // ---- lines per proposal sign: sign face, post, foundation
    function proposedOption(name, value) {
      if (!value) return null;
      var list = options[name] || [];
      if (!list.length) return value;
      if (list.indexOf(value) >= 0) return value;
      var matches = list.filter(function (x) { return x.trim().toLowerCase() === value.trim().toLowerCase(); });
      return matches.length === 1 ? matches[0] : null;
    }
    function hasSupportPlan(action) { return action === "install" || action === "replace"; }
    function positiveOrBlank(value) { return value > 0 ? value : ""; }
    function signSize(sg, ps) {
      if (!sg.code || sg.code === "UNKNOWN") return "";
      if (ps.sign_size_w_mm > 0 && ps.sign_size_l_mm > 0) return ps.sign_size_w_mm + "x" + ps.sign_size_l_mm;
      return positiveOrBlank(ps.sign_size_mm);
    }
    if (!rec) A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Values copied from the proposal are suggestions. Edit them to match what Factory makes. Confirm quantities before the first save.") }));
    var lines = [];  // { kind, slot, get: fn -> row or throws }
    function existing(kind, slot) { return items.filter(function (x) { return x.kind === kind && x.slot_no === slot; })[0] || {}; }
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("Signs, posts and foundations") }));
    if (!psigns.length) A.view.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("This proposal has no signs.") }));
    psigns.forEach(function (ps) {
      var sg = catById[ps.sign_id] || {}, e = existing("sign", ps.slot_no);
      var shape = picker(options, "factory.shape", rec ? e.shape : proposedOption("factory.shape", sg.shape)), mat = picker(options, "factory.material", e.material), typ = picker(options, "factory.type", e.type);
      var face = h("input", { type: "text" }); face.value = rec ? (e.face_ref || "") : (sg.code || "");
      var size = h("input", { type: "text" }); size.value = rec ? (e.size_mm || "") : signSize(sg, ps);
      var q = h("input", { type: "number", min: "1" }); q.value = e.qty != null ? e.qty : ps.qty;
      var plateCodes = (ps.plate_sign_ids || []).map(function (pid) { var c = catById[pid],size=(ps.plate_sizes_mm||{})[pid]; return (c ? c.code : "?")+(size==null?"":" ("+String(size).replace("x"," × ")+" mm)"); });
      var propSize = Signs.sizeText(sg, ps);
      var propNote = "Proposal: " + (ps.sign_action || "install") + " " + ps.qty + " sign " + (sg.code || "?") + (plateCodes.length ? " and " + plateCodes.join(" and ") : "") + propSize + ". Posts and foundations are entered below by the factory.";
      A.view.appendChild(h("div", { class: "card2" }, h("div", { class: "pick", style: "cursor:default" }, Signs.thumb(sg, 56),
        h("div", null, h("b", { text: window.SignageLanguage.t("Sign {1}: {2} - {3}{4}",(ps.slot_no),(sg.code || "?"),(sg.name || ""),(plateCodes.length ? " (plates: " + plateCodes.join(", ") + ")" : "")) }), h("div", { class: "note", text: propNote }))),
        control("sign.face_ref","Sign face ref",face), control("sign.shape","Shape",shape), control("sign.material","Material",mat), control("sign.type","Type",typ), control("sign.size_mm","Size (mm)",size), control("sign.qty","Qty",q)));
      lines.push({ kind: "sign", slot: ps.slot_no, label: "Sign " + ps.slot_no, propQty: ps.qty, get: function () {
        var n = int(q.value); if (!(n > 0)) throw new Error("Sign " + ps.slot_no + ": quantity must be 1 or more.");
        return { kind: "sign", slot_no: ps.slot_no, sign_id: ps.sign_id, face_ref: txt(face), shape: txt(shape), material: txt(mat), type: txt(typ), size_mm: txt(size), qty: n };
      } });
      // A new shared proposal stores its support plan on the first sign slot only. Keep any already-saved Factory items accessible.
      var primary = !p.shared_supports || ps.slot_no === psigns[0].slot_no;
      if (!primary && !existing("post", ps.slot_no).id && !existing("foundation", ps.slot_no).id) return;
      // post and foundation: entered by the factory. Blank or 0 = the factory makes none (the installer then installs 0).
      var pe = existing("post", ps.slot_no);
      var postPlan = !rec && primary && hasSupportPlan(ps.post_action);
      var pt = picker(options, "factory.post_type", postPlan ? proposedOption("factory.post_type", ps.post_type) : pe.post_type);
      var mh = h("input", { type: "number", min: "0" }); mh.value = pe.mounting_height_mm != null ? pe.mounting_height_mm : (postPlan ? positiveOrBlank(ps.post_size_mm) : "");
      var ht = h("input", { type: "number", min: "0" }); ht.value = pe.height_mm != null ? pe.height_mm : "";
      var pq = h("input", { type: "number", min: "0" }); pq.value = pe.qty != null ? pe.qty : (postPlan ? positiveOrBlank(ps.post_qty) : ""); pq.placeholder = window.SignageLanguage.t("0 = no post");
      var postNote = (ps.post_action || ps.post_type || ps.post_size_mm) ? h("p", { class: "note", text: window.SignageLanguage.t("Proposal: {1}{2}{3}{4}{5}. The factory quantity below is what the installer gets.",(ps.post_action || "install"),(p.shared_supports && ps.post_action !== "none" ? " " + ps.post_qty : ""),(p.shared_supports && ps.post_qty !== 1 ? " posts" : " post"),(ps.post_type ? " type " + ps.post_type : ""),(ps.post_size_mm ? " mounting height " + ps.post_size_mm : "")) }) : null;
      A.view.appendChild(h("div", { class: "card2" }, h("b", { text: p.shared_supports && primary ? window.SignageLanguage.t("Shared post") : window.SignageLanguage.t("Post for sign {1}",(ps.slot_no)) }), postNote, h("p", { class: "note", text: window.SignageLanguage.t("Enter a quantity only if the factory makes a post. Leave it empty for none.") }), control("post.qty","Qty",pq), control("post.post_type","Post type",pt), control("post.mounting_height_mm","Mounting height (mm)",mh), control("post.height_mm","Height (mm)",ht)));
      lines.push({ kind: "post", slot: ps.slot_no, label: "Post " + ps.slot_no, propQty: null, get: function () {
        var n = int(pq.value), a = int(mh.value), b = int(ht.value);
        if (Number.isNaN(n)) throw new Error("Post " + ps.slot_no + ": quantity must be a whole number, or empty for none.");
        if (!(n > 0)) return null;
        if (Number.isNaN(a) || Number.isNaN(b)) throw new Error("Post " + ps.slot_no + ": heights must be whole numbers in mm.");
        return { kind: "post", slot_no: ps.slot_no, post_type: txt(pt), mounting_height_mm: a, height_mm: b, qty: n };
      } });
      var fe = existing("foundation", ps.slot_no);
      var fndPlan = !rec && primary && hasSupportPlan(ps.foundation_action);
      var fl = h("input", { type: "number", min: "0" }); fl.value = fe.fnd_l_mm != null ? fe.fnd_l_mm : (fndPlan ? positiveOrBlank(ps.fnd_l_mm) : "");
      var fw = h("input", { type: "number", min: "0" }); fw.value = fe.fnd_w_mm != null ? fe.fnd_w_mm : (fndPlan ? positiveOrBlank(ps.fnd_w_mm) : "");
      var fh = h("input", { type: "number", min: "0" }); fh.value = fe.fnd_h_mm != null ? fe.fnd_h_mm : (fndPlan ? positiveOrBlank(ps.fnd_h_mm) : "");
      var fq = h("input", { type: "number", min: "0" }); fq.value = fe.qty != null ? fe.qty : (fndPlan ? positiveOrBlank(ps.foundation_qty) : ""); fq.placeholder = window.SignageLanguage.t("0 = no foundation");
      var fndNote = (ps.foundation_action || ps.fnd_l_mm) ? h("p", { class: "note", text: window.SignageLanguage.t("Proposal: {1}{2}{3}{4}. The factory quantity below is what the installer gets.",(ps.foundation_action || "install"),(p.shared_supports && ps.foundation_action !== "none" ? " " + ps.foundation_qty : ""),(p.shared_supports && ps.foundation_qty !== 1 ? " foundations" : " foundation"),(ps.fnd_l_mm && ps.fnd_w_mm && ps.fnd_h_mm ? " size " + ps.fnd_l_mm + "x" + ps.fnd_w_mm + "x" + ps.fnd_h_mm : "")) }) : null;
      A.view.appendChild(h("div", { class: "card2" }, h("b", { text: p.shared_supports && primary ? window.SignageLanguage.t("Shared foundation") : window.SignageLanguage.t("Foundation for sign {1}",(ps.slot_no)) }), fndNote, h("p", { class: "note", text: window.SignageLanguage.t("Enter a quantity only if the factory makes a foundation. Leave it empty for none.") }), control("foundation.qty","Qty",fq), control("foundation.fnd_l_mm","Length L (mm)",fl), control("foundation.fnd_w_mm","Width W (mm)",fw), control("foundation.fnd_h_mm","Height H (mm)",fh)));
      lines.push({ kind: "foundation", slot: ps.slot_no, label: "Foundation " + ps.slot_no, propQty: null, get: function () {
        var n = int(fq.value), l = int(fl.value), w = int(fw.value), hh = int(fh.value);
        if (Number.isNaN(n)) throw new Error("Foundation " + ps.slot_no + ": quantity must be a whole number, or empty for none.");
        if (!(n > 0)) return null;
        if ([l, w, hh].some(Number.isNaN)) throw new Error("Foundation " + ps.slot_no + ": L, W, H must be whole numbers in mm.");
        return { kind: "foundation", slot_no: ps.slot_no, fnd_l_mm: l, fnd_w_mm: w, fnd_h_mm: hh, qty: n };
      } });
    });

    function checkFactoryFields(){
        var got = lines.map(function (l) { return { l: l, row: l.get() }; });
        var rows = got.filter(function (g) { return g.row; }).map(function (g) { return g.row; });
        var diffs = got.filter(function (g) { return g.row && g.l.kind === "sign" && g.row.qty !== g.l.propQty; }).map(function (g) { return g.l.label; });
        var lat = latIn.value.trim() === "" ? null : Number(latIn.value), lng = lngIn.value.trim() === "" ? null : Number(lngIn.value);
        if ((lat !== null && !Number.isFinite(lat)) || (lng !== null && !Number.isFinite(lng))) throw new Error("Latitude and longitude must be numbers.");
        var sno = int(sIn.value); if (Number.isNaN(sno)) throw new Error("S.No must be a whole number.");
        var head = { s_no: sno, cm_status: txt(stSel), zone: txt(zoneIn), lat: lat, lng: lng, pwa_eng: txt(pwaIn), fabrication_date: fabIn.value || null, installation_date: insIn.value || null };
      if(configured){
       for(const row of rows){for(const k of Object.keys(row))if(controls.visible(configured,'field:'+row.kind+'.'+k)===false)delete row[k];}
       head=controls.visiblePatch(configured,head);
      }
      return {rows:rows,diffs:diffs,head:head};
    }
    function checkPreview(){
      var messages=[];
      try { checkFactoryFields(); } catch(e) { messages.push(e.message); }
      if(!rec) messages.push(window.SignageLanguage.t("Save the factory record before giving it to an installation team."));
      cues.checks(messages,"Items to check");
    }
    var inputs=[...A.view.querySelectorAll(".fld input,.fld select")];
    inputs.forEach(function(el){el.addEventListener("input",markEdits);el.addEventListener("change",markEdits);});
    var edit=0;
    function markEdits(){edit++;cues.status("warn","Changes not saved","Save to keep these quantities and details.");checkPreview();}
    checkPreview();
    // ---- save
    var msg = h("div", { class: "msg" });
    async function save() {
      var started=edit; cues.status("neutral","Saving Factory record…"); msg.className = "msg"; msg.textContent = window.SignageLanguage.t("Saving...");
      try {
        var checked=checkFactoryFields(),rows=checked.rows,diffs=checked.diffs,head=checked.head;
        var confirmed = rows.filter(function (x) { return x.kind === "post" || x.kind === "foundation"; });
        if (!rec && confirmed.length) {
          var summary = confirmed.map(function (x) {
            return (p.shared_supports && x.slot_no === psigns[0].slot_no ? "Shared " : "Sign " + x.slot_no + " ") + x.kind + ": " + x.qty;
          }).join("\n");
          if (!confirm(window.SignageLanguage.t("Save these as actual Factory quantities for the installer?\n\n{1}\n\nCancel to change a quantity. Leave it empty or enter 0 for none.",(summary)))) {
            cues.status("warn","Save cancelled","Check the support quantities and try again."); msg.textContent = window.SignageLanguage.t("Not saved. Check the support quantities and try again."); return false;
          }
        }
        var fid;
        if(configured){
          var applied=await db.rpc("signage_factory_save_configured",{p_proposal:p.id,p_revision:configured.revision,
            p_updated:rec?.updated_at||null,p_header:head,p_lines:rows});
          if(applied.error||!applied.data)throw applied.error||Error(T("Factory save did not finish"));
          fid=applied.data;
        } else if (rec) {
          var u = await db.from("factory_records").update(head).eq("id", rec.id); if (u.error) throw u.error; fid = rec.id;
        } else {
          var ins = await db.from("factory_records").insert(Object.assign({ cm_no: p.cm_no, objectid: p.objectid }, head)).select("id");
          if (ins.error) throw ins.error; fid = ins.data[0].id;
        }
        if(!configured){
          var del = await db.from("factory_items").delete().eq("factory_id", fid); if (del.error) throw del.error;
          if (rows.length) {
            var ii = await db.from("factory_items").insert(rows.map(function (x) { return Object.assign({ factory_id: fid }, x); })); if (ii.error) throw ii.error;
          }
        }
        flash = { cls: "ok", text: window.SignageLanguage.t("Saved.{1}",(diffs.length ? " Note: quantity differs from the proposal for " + diffs.join(", ") + "." : "")) };
        if(started!==edit) flash.text += " Later edits were not included in that save.";
        showForm(hash);
        return true;
      } catch (e) { cues.status("bad","Factory save did not finish",(e && e.message) || String(e)); msg.className = "msg bad"; msg.textContent = (e && e.message) || String(e); return false; }
    }
    var actions=h("section",{"aria-label":window.SignageLanguage.t("Factory save actions")});
    actions.appendChild(A.btn(rec ? window.SignageLanguage.t("Save changes") : window.SignageLanguage.t("Save factory record"), save));
    actions.appendChild(msg); A.view.appendChild(actions); cues.jump(actions,"Go to Save");
    if (flash) { msg.className = "msg " + flash.cls; msg.textContent = flash.text; cues.status("ok","Factory record saved",flash.text.replace(/^Saved\.\s*/,"")); flash = null; }

    // ---- hand over to ONE installation team
    var give = h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Give to an installation team") })); A.view.appendChild(give);
    var teamSel = h("select"); teamSel.appendChild(h("option", { value: "", text: window.SignageLanguage.t("-- installation team --") }));
    teams.forEach(function (t) { var o = h("option", { value: t.code, text: t.name + " (" + t.code + ")" }); if (job && job.team === t.code) o.selected = true; teamSel.appendChild(o); });
    if (job) give.appendChild(h("p", { class: "ok", text: T("Given to {1} ({2}).",job.team,S(job.status)) }));
    if (!rec) give.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Save the factory record first.") }));
    else if (!job) {
      give.appendChild(teamSel);
      give.appendChild(A.btn(window.SignageLanguage.t("Give to this team"), async function () {
        if (!teamSel.value) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Choose a team."); return; }
        if(configured){
        if(edit){msg.className='msg bad';msg.textContent=T('Save Factory changes before handover.');return;}
        const bindings=Object.entries(rec).map(([key,value])=>({key:'field:'+key,label:key.replaceAll('_',' '),value}));
        items.forEach(it=>Object.entries(it).forEach(([key,value])=>bindings.push({key:'field:'+it.kind+'.'+key,label:T('Sign {1}: {2}',it.slot_no,key.replaceAll('_',' ')),value})));
        const need=controls.missing(configured,bindings);if(need.length){msg.className='msg bad';msg.textContent=need.map(e=>T('Required: {1}',e.label)).join(' ');return;}
      }
      if (!confirm(window.SignageLanguage.t("Give CM {1} to {2}? Only that team will see it.",(p.cm_no),(teamSel.value)))) return;
        var r2 = await db.from("install_jobs").insert({ cm_no: p.cm_no, objectid: p.objectid, team: teamSel.value });
        if (r2.error) { msg.className = "msg bad"; msg.textContent = r2.error.message; return; }
        location.hash = "#factory";
      }));
    } else if (A.isOffice() && job.status !== "pending_review" && job.status !== "complete") {
      give.appendChild(teamSel);
      give.appendChild(A.btn(window.SignageLanguage.t("Change team"), async function () {
        if (!teamSel.value || teamSel.value === job.team) return;
        if (!confirm(window.SignageLanguage.t("Move CM {1} to {2}?",(p.cm_no),(teamSel.value)))) return;
        var r3 = await db.from("install_jobs").update({ team: teamSel.value }).eq("cm_no", p.cm_no);
        msg.className = r3.error ? "msg bad" : "msg ok"; msg.textContent = r3.error ? r3.error.message : window.SignageLanguage.t("Moved to {1}.",(teamSel.value));
        if (!r3.error) showForm(hash);
      }, "small grey"));
    }
    A.view.appendChild(backBtn());
  }
  function backBtn() { return A.btn(window.SignageLanguage.t("Back to list"), function () { location.hash = "#factory"; }, "grey"); }

  A.routes.push({ hash: "#factory", page: "factory", fn: showList });
  A.routes.push({ prefix: "#factory/", page: "factory", fn: showForm });
})(window);
