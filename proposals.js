/* Office screens: Awaiting proposal, Proposals list (bulk actions), Proposal editor. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db,T=root.SignageLanguage.t,S=root.SignageLanguage.status;
  var unsubs = [];
  var AW = { chosen: {}, zone: "", q: "" };   // Awaiting screen: keeps ticks and filters when you open Details and come back

  function today() { return new Date().toISOString().slice(0, 10); }
  function distinct(list, key) { var m = {}; list.forEach(function (x) { if (x[key]) m[x[key]] = 1; }); return Object.keys(m).sort(); }
  function chunks(arr, n) { var o = []; for (var i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; }
  function officeOnly() {
    A.clear();
    if (A.isOffice()) return true;
    A.view.appendChild(h("p", { text: window.SignageLanguage.t("Office and Head Manager only."), class: "bad" })); A.view.appendChild(A.backBtn());
    return false;
  }
  function friendly(err) {
    var m = (err && err.message) || String(err);
    if (/proposals_cm_no_key|cm_no.*already exists|duplicate key.*cm_no/i.test(m)) return "This CM number is already used by another proposal.";
    return m;
  }
  async function fetchAll(table, cols, orderCol, apply) {
    var all = [], from = 0, size = 1000;
    for (;;) {
      var q = db.from(table).select(cols); if (apply) q = apply(q);
      var r = await q.order(orderCol).range(from, from + size - 1);
      if (r.error) throw r.error;
      all = all.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return all;
  }
  // the survey's "Full sign" photo is the defect photo (earliest one if several)
  async function fullSignMap(objectids) {
    var m = {}, best = {};
    for (var c of chunks(objectids, 150)) {
      var r = await db.from("photos").select("id,objectid,taken_at,created_at").eq("owner_type", "survey").eq("category", "survey_full_sign").in("objectid", c);
      if (r.error) throw r.error;
      r.data.forEach(function (x) { var k=x.taken_at || x.created_at; if (!(x.objectid in best) || k < best[x.objectid]) { best[x.objectid] = k; m[x.objectid] = x.id; } });
    }
    return m;
  }
  function select(values, current, blankText) {
    var s = h("select"); s.appendChild(h("option", { value: "", text: T(blankText || "-- choose --") }));
    values.forEach(function (v) { var o = h("option", { value: v, text: v }); if (v === current) o.selected = true; s.appendChild(o); });
    return s;
  }
  function badge(status) {
    var colours = { draft: "#e5e7eb", submitted: "#fde68a", approved: "#bbf7d0", rejected: "#fecaca" };
    return h("span", { class: "badge", text: S(status), style: "background:" + (colours[status] || "#eee") });
  }

  // ================================================================ AWAITING PROPOSAL
  function queueTitle(isAwaiting) {
    A.view.appendChild(h("h2",{text:window.SignageLanguage.t("Proposals"),class:"pq-heading"}));
    var links=[];
    if(A.pages.canSee("awaiting"))links.push(["Awaiting proposal","#awaiting",isAwaiting]);
    if(A.pages.canSee("proposals"))links.push(["Existing proposals","#proposals",!isAwaiting]);
    if(links.length===1) A.view.appendChild(h("h3",{class:"pq-heading",text:T(links[0][0])}));
    else A.view.appendChild(h("nav",{class:"pq-tabs","aria-label":window.SignageLanguage.t("Proposal queues")},...links.map(function(q){
      var attrs={class:"pq-tab",href:q[1],text:T(q[0])}; if(q[2])attrs["aria-current"]="page";
      return h("a",attrs);
    })));
  }
  function group(label,hint,open) {
    var heading=h("summary",null,document.createTextNode(T(label)),hint?h("span",{text:T(hint)}):null);
    var content=h("div",{class:"pe-body"});
    var frame=h("details",{class:"pe-group"},heading,content); frame.open=!!open;
    return {frame:frame,content:content};
  }
  async function showAwaiting() {
    if (!officeOnly()) return;
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    queueTitle(true);
    A.view.appendChild(h("p",{class:"pq-info",text:window.SignageLanguage.t("Select surveyed objects and enter a batch to start drafts. The survey signs are copied into each draft.")}));
    A.view.appendChild(status);
    var zoneSel = select([], "", "All zones"), search = h("input", { type: "search", placeholder: window.SignageLanguage.t("Search OBJECTID, type"), class: "full" });
    var list = h("div"), selAll = h("input", { type: "checkbox" });
    var batchIn = h("input", { type: "text", placeholder: window.SignageLanguage.t("Batch / Patch #"), class: "full" });
    var out = h("div");
    var assets = [], withProposal = {}, chosen = AW.chosen, shown = 100;
    try {
      var res = await Promise.all([
        fetchAll("assets", "objectid,zone,sub_category,defect_type,team,lat,lng", "objectid", function (q) { return q.eq("stage", "awaiting_proposal"); }),
        fetchAll("proposals", "objectid", "objectid")]);
      assets = res[0]; res[1].forEach(function (p) { withProposal[p.objectid] = 1; });
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); return; }
    assets = assets.filter(function (a) { return !withProposal[a.objectid]; });
    distinct(assets, "zone").forEach(function (z) { zoneSel.appendChild(h("option", { value: z, text: z })); });
    status.textContent = "";
    zoneSel.value = AW.zone; search.value = AW.q;
    Object.keys(chosen).forEach(function (k) { if (!assets.some(function (a) { return a.objectid === k; })) delete chosen[k]; });

    function visible() {
      AW.zone = zoneSel.value; AW.q = search.value;
      var q = search.value.trim().toLowerCase();
      return assets.filter(function (a) { return (!zoneSel.value || a.zone === zoneSel.value) && (!q || [a.objectid, a.sub_category, a.defect_type].join(" ").toLowerCase().indexOf(q) >= 0); });
    }
    function count() { return Object.keys(chosen).length; }
    var awaitingUi;
    var createBtn = A.btn(window.SignageLanguage.t("Create drafts"), create);
    function updateCreate(){var n=count(); createBtn.textContent=n ? window.SignageLanguage.t("Create {1}{2}",(n),(n===1?" draft":" drafts")) : window.SignageLanguage.t("Create drafts"); createBtn.disabled=!n;}
    function render() {
      var rows = visible(); awaitingUi.count(rows.length,assets.length,"object waiting","objects waiting"); awaitingUi.map(rows.map(a=>({title:window.SignageLanguage.t("Object {1}",(a.objectid)),stage:"Awaiting proposal",asset:a,href:"#surveydetail/"+encodeURIComponent(a.objectid)}))); list.replaceChildren();
      rows.slice(0, shown).forEach(function (a) {
        var cb = h("input", { type: "checkbox" }); cb.checked = !!chosen[a.objectid];
        cb.onchange = function () { if (cb.checked) chosen[a.objectid] = a; else delete chosen[a.objectid]; updateCreate(); };
        var det = h("button", { text: window.SignageLanguage.t("Details + photos"), class: "small", onclick: function () { location.hash = "#surveydetail/" + encodeURIComponent(a.objectid); } });
        list.appendChild(h("div", { class: "pick", style: "cursor:default" }, cb, h("div", { style: "flex:1" }, h("b", { text: a.objectid }),
          h("div", { text: [a.zone, a.sub_category, a.defect_type].filter(Boolean).join(" - ") })), det));
      });
      if (rows.length > shown) list.appendChild(A.btn(window.SignageLanguage.t("Show more ({1} left)",(rows.length - shown)), function () { shown += 100; render(); }, "grey"));
      if (!rows.length) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Nothing to show.") }));
      updateCreate();
    }
    selAll.onchange = function () { visible().forEach(function (a) { if (selAll.checked) chosen[a.objectid] = a; else delete chosen[a.objectid]; }); render(); };
    zoneSel.onchange = function () { shown = 100; render(); }; search.oninput = function () { shown = 100; render(); };

    async function create() {
      var batch = batchIn.value.trim(), sel = Object.keys(chosen).map(function (k) { return chosen[k]; });
      out.replaceChildren();
      if (!sel.length) { out.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("Select at least one object.") })); return; }
      if (!batch) { out.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("Enter the batch (Patch #).") })); return; }
      if (!confirm(window.SignageLanguage.t("Create {1} draft proposal(s) in batch {2}?",(sel.length),(batch)))) return;
      status.className = "msg"; var made = 0, failed = [];
      try {
        var ids = sel.map(function (a) { return a.objectid; }), surveys = [], sSigns = [];
        for (var c of chunks(ids, 150)) { var r = await db.from("surveys").select("id,objectid,inspection_date").in("objectid", c); if (r.error) throw r.error; surveys = surveys.concat(r.data); }
        var sid = surveys.map(function (s) { return s.id; });
        for (var c2 of chunks(sid, 150)) { var r2 = await db.from("survey_signs").select("survey_id,slot_no,sign_id,is_plate").in("survey_id", c2); if (r2.error) throw r2.error; sSigns = sSigns.concat(r2.data); }
        var sByObj = {}; surveys.forEach(function (s) { sByObj[s.objectid] = s; });
        var fsMap = await fullSignMap(ids);
        var step = 0;
        for (var batchSel of chunks(sel, 100)) {
          step += batchSel.length; status.textContent = window.SignageLanguage.t("Creating {1} of {2}...",(step),(sel.length));
          var rows = batchSel.map(function (a) { var sv = sByObj[a.objectid]; return { objectid: a.objectid, zone: a.zone || "-", batch: batch, shared_supports: true, inspection_date: sv ? sv.inspection_date : null, defect_photo_id: fsMap[a.objectid] || null }; });
          var ins = await db.from("proposals").insert(rows).select("id,objectid");
          var created = ins.data || [];
          if (ins.error) {   // retry row by row so one bad row does not stop the others
            created = [];
            for (var i = 0; i < rows.length; i++) {
              var one = await db.from("proposals").insert(rows[i]).select("id,objectid");
              if (one.error) failed.push(rows[i].objectid + ": " + friendly(one.error)); else created = created.concat(one.data);
            }
          }
          var signRows = [];
          created.forEach(function (p) {
            var sv = sByObj[p.objectid]; if (!sv) return;
            var picked = sSigns.filter(function (x) { return x.survey_id === sv.id; });
            var mains = picked.filter(function (x) { return !x.is_plate; });
            var plateIds = picked.filter(function (x) { return x.is_plate; }).sort(function (a, b) { return a.slot_no - b.slot_no; }).map(function (x) { return x.sign_id; });
            var firstSlot = mains.reduce(function (n, x) { return Math.min(n, x.slot_no); }, 6);
            mains.forEach(function (x) {
              signRows.push({ proposal_id: p.id, slot_no: x.slot_no, sign_id: x.sign_id, qty: 1, post_qty: x.slot_no === firstSlot ? 1 : 0, foundation_qty: x.slot_no === firstSlot ? 1 : 0, plate_sign_ids: (x.slot_no === firstSlot && plateIds.length) ? plateIds : null });
            });
          });
          if (signRows.length) { var sr = await db.from("proposal_signs").insert(signRows); if (sr.error) failed.push(window.SignageLanguage.t("Signs for a group of proposals: {1}",(sr.error.message))); }
          made += created.length;
        }
        status.className = "msg ok"; status.textContent = window.SignageLanguage.t("Created {1} draft proposal(s).{2}",(made),(failed.length ? " " + failed.length + " problem(s) below." : ""));
        failed.forEach(function (f) { out.appendChild(h("p", { class: "bad", text: f })); });
        out.appendChild(A.btn(window.SignageLanguage.t("Open Proposals"), function () { location.hash = "#proposals"; }));
        sel.forEach(function (a) { delete chosen[a.objectid]; if (!failed.some(function (f) { return f.indexOf(a.objectid + ":") === 0; })) assets = assets.filter(function (x) { return x.objectid !== a.objectid; }); });
        render();
      } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Stopped: {1} ({2} created before the error).",(friendly(e)),(made)); }
    }

    if (!status.isConnected) return;
    awaitingUi=A.workList({search:search,filters:[["Zone",zoneSel]],list:list,mapLabel:window.SignageLanguage.t("Awaiting proposal map"),
      trailing:h("label",{class:"wl-check"},selAll,h("span",{text:window.SignageLanguage.t("Select all matches")})),
      map:A.workMaps && function(parent){return A.workMaps.fixedList(parent,"Awaiting proposal locations");}});
    A.view.appendChild(h("div", { class: "card2 pq-create" }, h("b", { text: window.SignageLanguage.t("Start drafts") }), h("label",{class:"fld"},h("span",{text:window.SignageLanguage.t("Batch (Patch #)")}),batchIn), createBtn, out));
    A.view.appendChild(A.backBtn());
    render();
  }

  // ================================================================ PROPOSALS LIST + BULK
  async function showProposals() {
    if (!officeOnly()) return;
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    queueTitle(false);
    A.view.appendChild(h("p",{class:"pq-info",text:window.SignageLanguage.t("Open a proposal to edit it or record a PWA decision.")}));
    A.view.appendChild(status);
    var rows = [], chosen = {}, shown = 100;
    try { rows = await fetchAll("proposals", "id,objectid,zone,batch,cm_no,status,stage,version,on_hold", "objectid"); }
    catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); return; }
    status.textContent = "";
    var stSel = select(["draft", "submitted", "approved", "rejected"], "", "All statuses");
    var zSel = select(distinct(rows, "zone"), "", "All zones"), bSel = select(distinct(rows, "batch"), "", "All batches");
    var search = h("input", { type: "search", placeholder: window.SignageLanguage.t("Search OBJECTID or CM"), class: "full" });
    var list = h("div"), selAll = h("input", { type: "checkbox" }), bulk = h("div", { class: "card2" }), out = h("div");

    function visible() {
      var q = search.value.trim().toLowerCase();
      return rows.filter(function (p) {
        return (!stSel.value || p.status === stSel.value) && (!zSel.value || p.zone === zSel.value) && (!bSel.value || p.batch === bSel.value) &&
          (!q || (p.objectid + " " + (p.cm_no || "")).toLowerCase().indexOf(q) >= 0);
      });
    }
    function sel() { return Object.keys(chosen).map(function (k) { return chosen[k]; }); }
    var proposalUi;
    function render() {
      var vis = visible(); proposalUi.count(vis.length,rows.length,"proposal","proposals"); proposalUi.map(vis); list.replaceChildren();
      vis.slice(0, shown).forEach(function (p) {
        var cb = h("input", { type: "checkbox" }); cb.checked = !!chosen[p.id];
        cb.onchange = function () { if (cb.checked) chosen[p.id] = p; else delete chosen[p.id]; drawBulk(); };
        var info = h("div", { style: "flex:1" }, h("b", { text: p.objectid }), badge(p.status), p.on_hold ? h("span", { class: "badge", style: "background:#fecaca", text: window.SignageLanguage.t("on hold") }) : null,
          h("div", { class: "note", text: window.SignageLanguage.t("Zone {1} | Batch {2} | CM {3}{4}",(p.zone),(p.batch),(p.cm_no || "-"),(p.version > 1 ? " | v" + p.version : "")) }));
        info.onclick = function () { location.hash = "#proposal/" + p.id; };
        list.appendChild(h("div", { class: "pick" }, cb, info));
      });
      if (vis.length > shown) list.appendChild(A.btn(window.SignageLanguage.t("Show more ({1} left)",(vis.length - shown)), function () { shown += 100; render(); }, "grey"));
      if (!vis.length) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Nothing to show.") }));
      drawBulk();
    }
    selAll.onchange = function () { visible().forEach(function (p) { if (selAll.checked) chosen[p.id] = p; else delete chosen[p.id]; }); render(); };
    [stSel, zSel, bSel].forEach(function (s) { s.onchange = function () { shown = 100; render(); }; });
    search.oninput = function () { shown = 100; render(); };

    // run one update per selected proposal and report each result
    async function bulkRun(label, filterFn, patchFn) {
      var targets = sel().filter(filterFn), skipped = sel().length - targets.length, ok = 0, fail = [];
      out.replaceChildren();
      if (!targets.length) { out.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("No selected proposal can do this ({1}).",(label)) })); return; }
      if (!confirm(window.SignageLanguage.t("{1}: {2} proposal(s)?",(label),(targets.length)))) return;
      for (var i = 0; i < targets.length; i++) {
        status.className = "msg"; status.textContent = window.SignageLanguage.t("{1} {2} of {3}...",(label),(i + 1),(targets.length));
        var r = await db.from("proposals").update(patchFn(targets[i])).eq("id", targets[i].id);
        if (r.error) fail.push(targets[i].objectid + ": " + friendly(r.error)); else { ok++; Object.assign(targets[i], patchFn(targets[i])); }
      }
      status.className = fail.length ? "msg bad" : "msg ok";
      status.textContent = window.SignageLanguage.t("{1}: {2} done, {3} failed{4}.",(label),(ok),(fail.length),(skipped ? ", " + skipped + " skipped (wrong status)" : ""));
      fail.forEach(function (f) { out.appendChild(h("p", { class: "bad", text: f })); });
      render();
    }
    function drawBulk() {
      bulk.replaceChildren();
      var n = sel().length;
      bulk.hidden=!n;
      if (!n) return;
      bulk.appendChild(h("b", { text: n + (n===1 ? " proposal selected" : " proposals selected") }));
      var batchIn = h("input", { type: "text", placeholder: window.SignageLanguage.t("New batch / Patch #"), class: "full" });
      bulk.appendChild(batchIn);
      bulk.appendChild(A.btn(window.SignageLanguage.t("Set batch"), function () { var b = batchIn.value.trim(); if (!b) return; bulkRun("Set batch", function () { return true; }, function () { return { batch: b }; }); }, "small"));
      bulk.appendChild(A.btn(window.SignageLanguage.t("Mark as submitted (sent to PWA)"), function () {
        bulkRun("Mark submitted", function (p) { return (p.status === "draft" || p.status === "rejected") && !p.on_hold; }, function () { return { status: "submitted" }; });
      }, "small"));
      var who = h("input", { type: "text", placeholder: window.SignageLanguage.t("PWA engineer name"), class: "full" });
      var when = h("input", { type: "date", class: "full" }); when.value = today();
      var cmt = h("input", { type: "text", placeholder: window.SignageLanguage.t("Comments (optional)"), class: "full" });
      bulk.appendChild(h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Record PWA decision") }), who, when, cmt,
        A.btn(window.SignageLanguage.t("Record approval"), function () {
          if (!who.value.trim()) { alert(window.SignageLanguage.t("Enter the PWA engineer name.")); return; }
          bulkRun("Approve", function (p) { return p.status === "submitted"; }, function () { return { status: "approved", approved_by: who.value.trim(), approved_at: new Date(when.value + "T12:00:00").toISOString(), pwa_comments: cmt.value.trim() || null }; });
        }, "small"),
        A.btn(window.SignageLanguage.t("Record rejection"), function () {
          if (!cmt.value.trim()) { alert(window.SignageLanguage.t("Write the reason in Comments.")); return; }
          bulkRun("Reject", function (p) { return p.status === "submitted"; }, function () { return { status: "rejected", rejection_note: cmt.value.trim() }; });
        }, "small grey"),
        h("p", { class: "note", text: window.SignageLanguage.t("Approval needs a CM number on every proposal. Proposals without one are reported and stay unchanged.") })));
    }
    if (!status.isConnected) return;
    proposalUi=A.workList({search:search,filters:[["Status",stSel],["Zone",zSel],["Batch",bSel]],list:list,mapLabel:window.SignageLanguage.t("Proposal map"),
      trailing:h("label",{class:"wl-check"},selAll,h("span",{text:window.SignageLanguage.t("Select all matches")})),
      map:A.workMaps && function(parent){return A.workMaps.recordList(parent,"Proposal locations",rows,p=>({title:p.cm_no||window.SignageLanguage.t("Object {1}",(p.objectid)),stage:p.status,href:"#proposal/"+p.id}));}}); A.view.appendChild(bulk); A.view.appendChild(out);
    if (A.exportCard) {
      var exportPanel=group("Export proposals",null,false);exportPanel.content.appendChild(A.exportCard(rows));A.view.appendChild(exportPanel.frame);
    }
    A.view.appendChild(A.backBtn());
    render();
  }

  // ================================================================ PROPOSAL EDITOR
  async function showEditor(hash) {
    if (!officeOnly()) return;
    var id = hash.slice("#proposal/".length);
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(status);
    var p, signs = [], catalogue, catById, survey = null, versions = [], teams = [], postTypes = [], ssignBySlot = {};
    try {
      var r = await db.from("proposals").select("*").eq("id", id).maybeSingle();
      if (r.error) throw r.error; if (!r.data) throw new Error("Proposal not found.");
      p = r.data;
      var rest = await Promise.all([
        db.from("proposal_signs").select("id,slot_no,sign_id,qty,post_qty,foundation_qty,sign_action,sign_size_mm,sign_size_l_mm,sign_size_w_mm,plate_sign_ids,plate_sizes_mm,post_action,post_type,post_size_mm,foundation_action,fnd_l_mm,fnd_w_mm,fnd_h_mm").eq("proposal_id", id),
        Signs.load(db, true),
        db.from("surveys").select("*").eq("objectid", p.objectid).maybeSingle(),
        db.from("proposal_versions").select("version,status,changed_by,changed_at,snapshot").eq("proposal_id", id).order("changed_at", { ascending: false }),
        db.from("teams").select("code,name,type").eq("type", "survey"),
        db.from("dropdown_options").select("value,sort_order").eq("list_name", "factory.post_type").eq("active", true).order("sort_order")]);
      signs = rest[0].data || []; catalogue = rest[1]; catById = Signs.byId(catalogue);
      survey = rest[2].data; versions = rest[3].data || []; teams = rest[4].data || [];
      postTypes = (rest[5].data || []).map(function (x) { return x.value; });
      if (survey) {
        var ss = await db.from("survey_signs").select("id,slot_no,sign_id,face_condition,back_condition,sign_size,back_clip,is_plate").eq("survey_id", survey.id);
        if (ss.error) throw ss.error;
        (ss.data || []).forEach(function (r) { ssignBySlot[r.slot_no] = r; });
      }
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(h("p", null, A.btn(window.SignageLanguage.t("Back"), function () { location.hash = "#proposals"; }, "grey"))); return; }
    status.textContent = "";
    if (!p.defect_photo_id) {   // automatic: the survey's Full sign photo
      try {
        var fm = await fullSignMap([p.objectid]);
        if (fm[p.objectid]) { var au = await db.from("proposals").update({ defect_photo_id: fm[p.objectid] }).eq("id", id); if (!au.error) p.defect_photo_id = fm[p.objectid]; }
      } catch (e) { /* the editor still works without it */ }
    }
    var isHM = A.getMe().role === "head_manager";

    var loadedAt = p.updated_at;   // to warn when someone else saved in the meantime
    if (!status.isConnected) return;
    var editor=h("section",{class:"pe","aria-label":window.SignageLanguage.t("Proposal editor")});
    A.view.appendChild(editor);
    editor.appendChild(h("div",{class:"pe-top"},h("h2",{class:"pe-title",text:window.SignageLanguage.t("Proposal {1}",(p.objectid))}),h("a",{href:"#proposals",class:"pe-back",text:window.SignageLanguage.t("‹ Back to proposals")})));
    var head=h("div",{class:"pe-badges"});editor.appendChild(head);
    var cues=A.formCues({title:window.SignageLanguage.t("Save status"),state:"No unsaved changes"});editor.appendChild(A.view.lastElementChild);
    if (p.on_hold) editor.appendChild(h("p",{class:"bad",text:window.SignageLanguage.t("On hold: the survey team needs to submit the new survey before you can submit or approve this proposal.")}));
    var references=h("div",{class:"pe-references"});
    function drawHead() {
      head.replaceChildren(h("span",{class:"pe-badge pe-stage",text:S(p.status)}),h("span",{class:"pe-badge",text:window.SignageLanguage.t("Zone {1}",(p.zone))}),h("span",{class:"pe-badge",text:root.SignageLanguage.language()==="ar"?S(p.stage):String(p.stage||"").replaceAll("_"," ")}),h("span",{class:"pe-badge",text:window.SignageLanguage.t("Version {1}",(p.version))}));
      if (p.rejection_note && p.status === "rejected") head.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("Rejected: {1}",(p.rejection_note)) }));
    }
    drawHead();

    // ---- fields
    var batchIn = h("input", { type: "text" }); batchIn.value = p.batch || "";
    var cmIn = h("input", { type: "text" }); cmIn.value = p.cm_no || "";
    var dateIn = h("input", { type: "date" }); dateIn.value = p.inspection_date || "";
    function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: label }), input); }
    var info=group("Proposal details",null,true), work=group("Signs, posts and foundations",null,true);
    info.content.appendChild(h("div",{class:"pe-fields"},fld(window.SignageLanguage.t("Batch (Patch #)"),batchIn),fld(window.SignageLanguage.t("CM #"),cmIn),fld(window.SignageLanguage.t("Inspection date"),dateIn)));
    var workBox=h("div",{class:"pe-work"});work.content.appendChild(workBox);
    editor.appendChild(info.frame);editor.appendChild(work.frame);

    // ---- signs, posts and foundations: each part picked with an action, the sentence built from the picks
    var ACTIONS = [["install", "Install"], ["replace", "Replace"], ["none", "No action"]];
    var slots = {}; signs.forEach(function (s) { slots[s.slot_no] = { sign_id: s.sign_id, qty: s.qty, post_qty: s.post_qty, foundation_qty: s.foundation_qty, sign_action: s.sign_action, sign_size_mm: s.sign_size_mm, sign_size_l_mm: s.sign_size_l_mm, sign_size_w_mm: s.sign_size_w_mm, plates: (s.plate_sign_ids || []).slice(), plateSizes: Object.assign({},s.plate_sizes_mm||{}), post_action: s.post_action, post_type: s.post_type, post_size_mm: s.post_size_mm, foundation_action: s.foundation_action, fnd_l_mm: s.fnd_l_mm, fnd_w_mm: s.fnd_w_mm, fnd_h_mm: s.fnd_h_mm }; });
    var shared = p.shared_supports === true;
    var supportKeys = ["post_qty", "foundation_qty", "post_action", "post_type", "post_size_mm", "foundation_action", "fnd_l_mm", "fnd_w_mm", "fnd_h_mm"];
    function firstSlot() { return [1, 2, 3].find(function (n) { return slots[n]; }); }
    var support = { post_qty: 1, foundation_qty: 1 };
    if (shared && firstSlot()) supportKeys.forEach(function (k) { support[k] = slots[firstSlot()][k]; });
    function serializedSlot(n) {
      var out = Object.assign({}, slots[n]);
      if (shared) supportKeys.forEach(function (k) { out[k] = Number(n) === firstSlot() ? support[k] : (k.endsWith("_qty") ? 0 : null); });
      return out;
    }
    var signBox = h("div"), signsChanged = false;
    function num(v) { var n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : 0; }
    function optNum(v) { var t = String(v == null ? "" : v).trim(); if (t === "") return null; var n = Number(t); return Number.isInteger(n) && n > 0 ? n : NaN; }
    function actionSel(cur) { var el = h("select"); el.appendChild(h("option", { value: "", text: window.SignageLanguage.t("-- action --") })); ACTIONS.forEach(function (a) { var o = h("option", { value: a[0], text: T(a[1]) }); if (a[0] === cur) o.selected = true; el.appendChild(o); }); return el; }
    function touched() { signsChanged = true; modified(); drawWork(); }
    function plateCaption(s, pid) {
      var pc=catById[pid], size=(s.plateSizes||{})[pid];
      return (pc?.code||"?")+(size==null||size===""?"":" size "+size);
    }
    function plateControl(s,pid,pc) {
      var mode=Signs.sizeMode(pc), current=(s.plateSizes||{})[pid], controls=h("div");
      if(mode==="none")return controls;
      s.plateSizes=s.plateSizes||{};s.plateCustom=s.plateCustom||{};
      var opts=Signs.sizeChoices(pc).map(v=>Array.isArray(v)?v.join("x"):String(v));
      var chosen=current==null?"":String(current), select=h("select"), rectangular=mode==="custom";
      function opt(v,label){select.appendChild(h("option",{value:v,text:T(label)}));}
      opt("",rectangular?"-- select width × height --":"-- select size --");
      opts.forEach(v=>opt(v,v.replace("x"," × ")+" mm"));
      if(chosen&&!chosen.includes("?")&&!opts.includes(chosen)&&!s.plateCustom[pid])opt(chosen,chosen.replace("x"," × ")+" mm (saved size)");
      if(rectangular)opt("custom","Enter custom size");
      select.value=s.plateCustom[pid]?"custom":chosen;
      select.onchange=function(){var v=select.value;s.plateCustom[pid]=v==="custom";if(v!=="custom"){if(v)s.plateSizes[pid]=rectangular?v:Number(v);else delete s.plateSizes[pid];}touched();drawSigns();};
      if(opts.length||!rectangular)controls.appendChild(fld(rectangular?window.SignageLanguage.t("Plate standard size (width × height)"):window.SignageLanguage.t("Plate size (mm)"),select));
      if(rectangular&&(!opts.length||s.plateCustom[pid])){
        var pair=chosen.split("x");
        var w=h("input",{type:"number",min:"1",max:"999999",step:"1",inputmode:"numeric"}),l=h("input",{type:"number",min:"1",max:"999999",step:"1",inputmode:"numeric"});
        w.value=pair[0]==="?"?"":pair[0]||"";l.value=pair[1]==="?"?"":pair[1]||"";
        w.oninput=l.oninput=function(){if(!w.value&&!l.value)delete s.plateSizes[pid];else s.plateSizes[pid]=(w.value||"?")+"x"+(l.value||"?");touched();};
        controls.appendChild(fld(window.SignageLanguage.t("Plate width (mm)"),w));controls.appendChild(fld(window.SignageLanguage.t("Plate height (mm)"),l));
      }
      return controls;
    }
    function slotSentence(s) {
      var sign = catById[s.sign_id], parts = [];
      if (!sign) return "";
      var codes = [sign.code].concat((s.plates || []).map(function(id){return plateCaption(s,id);}));
      var sizeText = Signs.sizeText(sign, s);
      if (s.sign_action === "none") parts.push("no action on sign " + codes.join(" and "));
      else if (s.sign_action) parts.push(s.sign_action + " " + (s.qty || 1) + " sign " + codes.join(" and ") + sizeText);
      if (!shared) parts = parts.concat(supportSentence(s));
      return parts.join(" and ");
    }
    function supportSentence(s) {
      var parts = [];
      if (s.post_action === "none") parts.push("no action on post");
      else if (s.post_action) parts.push(s.post_action + " " + (shared ? s.post_qty : (s.post_qty || 1)) + (shared && s.post_qty !== 1 ? " posts" : " post") + (s.post_type ? " type " + s.post_type : "") + (s.post_size_mm ? " mounting height " + s.post_size_mm : ""));
      if (s.foundation_action === "none") parts.push("no action on foundation");
      else if (s.foundation_action) parts.push(s.foundation_action + " " + (shared ? s.foundation_qty : (s.foundation_qty || 1)) + (shared && s.foundation_qty !== 1 ? " foundations" : " foundation") + (s.fnd_l_mm && s.fnd_w_mm && s.fnd_h_mm ? " size " + s.fnd_l_mm + "x" + s.fnd_w_mm + "x" + s.fnd_h_mm : ""));
      return parts;
    }
    function buildSentence() {
      var sents = [1, 2, 3].map(function (n) { return slots[n] ? slotSentence(slots[n]) : ""; }).filter(Boolean);
      var sharedText = shared && firstSlot() ? supportSentence(support).join(" and ") : "";
      var t = sents.concat(sharedText || []).join("; ");
      return t.charAt(0).toUpperCase() + t.slice(1);
    }
    var savedSentence = buildSentence();
    function drawWork() {
      workBox.replaceChildren();
      var sentence = buildSentence();
      workBox.appendChild(fld(window.SignageLanguage.t("Proposed work preview"), h("div", { class: "note", text: sentence || window.SignageLanguage.t("Pick a sign, then choose the actions for the sign, post and foundation.") })));
      if (p.proposed_work && p.proposed_work !== sentence) {
        workBox.appendChild(fld(window.SignageLanguage.t("Saved proposed work (read-only)"), h("div", { class: "note", text: p.proposed_work })));
      }
    }
    function sizeInput(cur, set) {
      var inp = h("input", { type: "number", min: "1", placeholder: window.SignageLanguage.t("mm") }); if (cur != null) inp.value = cur;
      inp.oninput = function () { set(optNum(inp.value)); touched(); };
      return inp;
    }
    // Survey context next to the card it informs, so the proposal maker does not scroll to the survey summary.
    function surveyNote(parts) { return parts.length ? h("div", { class: "note", text: window.SignageLanguage.t("Survey: {1}",(parts.join(", "))) }) : null; }
    function signSurveyNote(n) {
      if (!survey) return null;
      var r = ssignBySlot[n] && !ssignBySlot[n].is_plate ? ssignBySlot[n] : {};
      var face = r.face_condition || (n === 1 ? survey.face_condition : null), size = r.sign_size || (n === 1 ? survey.sign_size : null),
        back = r.back_condition || (n === 1 ? survey.back_condition : null), clip = r.back_clip || (n === 1 ? survey.back_clip : null);
      var parts = [];
      if (face) parts.push(window.SignageLanguage.t("face {1}",(face)));
      if (size) parts.push(window.SignageLanguage.t("size {1}",(size)));
      if (back) parts.push(window.SignageLanguage.t("back {1}",(back)));
      if (clip) parts.push(window.SignageLanguage.t("clip {1}",(clip)));
      return surveyNote(parts);
    }
    function postSurveyNote() {
      if (!survey) return null;
      var parts = [];
      if (survey.post_condition) parts.push(window.SignageLanguage.t("condition {1}",(survey.post_condition)));
      if (survey.post_height) parts.push(window.SignageLanguage.t("height {1}",(survey.post_height)));
      return surveyNote(parts);
    }
    function fndSurveyNote() {
      if (!survey) return null;
      var parts = [];
      if (survey.foundation_condition) parts.push(window.SignageLanguage.t("condition {1}",(survey.foundation_condition)));
      if (survey.foundation_size) parts.push(window.SignageLanguage.t("size {1}",(survey.foundation_size)));
      return surveyNote(parts);
    }
    var photoCache = new Map(); // Memory only, discarded when this proposal closes.
    function viewSurveyPhotos(title, group) {
      var dialog = h("dialog", { class: "survey-photo-dialog", "aria-label": title });
      var close = A.btn(window.SignageLanguage.t("Close"), function () { dialog.close(); }, "small grey");
      var body = h("div", { "aria-live": "polite" }, h("p", { text: window.SignageLanguage.t("Loading survey photos...") }));
      dialog.appendChild(h("div", { class: "survey-photo-heading" }, h("b", { text: title }), close));
      dialog.appendChild(body);
      dialog.onclose = function () { dialog.remove(); };
      A.view.appendChild(dialog);
      dialog.showModal();
      async function load() {
        if (!survey) { body.textContent = window.SignageLanguage.t("No survey is linked to this proposal."); return; }
        try {
          var r = await db.from("photos").select("category,sign_no,survey_sign_row_id,drive_file_id,imported_from_phone")
            .eq("owner_type", "survey").eq("owner_id", survey.id).is("removed_at", null).in("category", group.categories).order("taken_at", { ascending: true });
          if (r.error) throw r.error;
          var rows = (r.data || []).map(function (ph) { var label=group.label(ph); return { ph: ph, label: label&&ph.imported_from_phone ? label+" · "+window.SignageLanguage.t("Imported from phone") : label }; }).filter(function (x) { return x.label; });
          if (!dialog.open) return;
          body.replaceChildren();
          if (!rows.length) { body.textContent = window.SignageLanguage.t("No survey photos were saved for this part."); return; }
          var grid = h("div", { class: "survey-photo-grid" }); body.appendChild(grid);
          var jobs = rows.map(function (x) {
            var img = h("img", { alt: x.label });
            var note = h("div", { class: "note", text: window.SignageLanguage.t("Loading photo...") });
            grid.appendChild(h("figure", null, h("figcaption", { text: x.label }), note, img));
            img.hidden = true;
            return async function () {
              try {
                var fileId = x.ph.drive_file_id;
                if (!photoCache.has(fileId)) photoCache.set(fileId, Photos.dataUrl(db, fileId).catch(function (e) { photoCache.delete(fileId); throw e; }));
                var url = await photoCache.get(fileId);
                if (!dialog.open) return;
                img.onload = function () { note.remove(); img.hidden = false; };
                img.onerror = function () { note.textContent = window.SignageLanguage.t("This photo could not be displayed."); };
                img.src = url;
              } catch (e) { note.textContent = navigator.onLine === false ? window.SignageLanguage.t("Offline. Reconnect to load this photo.") : window.SignageLanguage.t("This photo could not be loaded. Close and try again."); }
            };
          });
          var next = 0;
          async function run() { while (dialog.open && next < jobs.length) await jobs[next++](); }
          await Promise.all([run(), run(), run()]);
        } catch (e) { if (dialog.open) body.textContent = navigator.onLine === false ? window.SignageLanguage.t("Offline. Reconnect to view survey photos.") : window.SignageLanguage.t("Could not load survey photos. Close and try again."); }
      }
      load();
    }
    function photoHeading(part, group) {
      return h("div", { class: "survey-photo-heading" }, h("b", { text: T(part) }),
        A.btn(window.SignageLanguage.t("View survey photos"), function () { viewSurveyPhotos(part + " survey photos", group); }, "small grey"));
    }
    function signPhotoGroup(n, s) {
      var main = ssignBySlot[n];
      return { categories: ["survey_face", "survey_back"], label: function (ph) {
        var slot = ph.sign_no || 1, face = ph.category === "survey_face" ? "Face" : "Back";
        if (slot === n && !ph.survey_sign_row_id && !(main && main.is_plate)) {
          var sign = main && catById[main.sign_id];
          return (sign ? "Surveyed sign " + sign.code : "Surveyed sign " + n) + " • " + face;
        }
        var plate = ssignBySlot[slot];
        if (plate && plate.is_plate && ph.survey_sign_row_id && ph.survey_sign_row_id === plate.id && (s.plates || []).indexOf(plate.sign_id) >= 0) {
          var ref = catById[plate.sign_id]; return "Plate " + (ref ? ref.code : slot) + " • " + face;
        }
        return "";
      } };
    }
    function supportPhotoGroup(label, category) {
      return { categories: [category], label: function (ph) { return ph.category === category ? label : ""; } };
    }
    function renderSupport(line, s) {
      // post part
        var pa = actionSel(s.post_action);
        var pt = postTypes.length ? select(postTypes, s.post_type) : h("input", { type: "text" });
        if (!postTypes.length) pt.value = s.post_type || "";
        pt.onchange = pt.oninput = function () { s.post_type = pt.value.trim() || null; touched(); };
        var pq = h("input", { type: "number", min: "0" }); pq.value = s.post_qty;
        if (shared) pq.max = 4;
        pq.oninput = function () { s.post_qty = shared ? (pq.value === "" ? 0 : Number(pq.value)) : num(pq.value); touched(); };
        var pz = sizeInput(s.post_size_mm, function (v) { s.post_size_mm = v; });
        var postDetails = h("div", null, fld(window.SignageLanguage.t("Post qty"), pq), fld(window.SignageLanguage.t("Post type"), pt), fld(window.SignageLanguage.t("Mounting height (mm)"), pz));
        postDetails.hidden = s.post_action === "none";
        pa.onchange = function () { s.post_action = pa.value || null; postDetails.hidden = pa.value === "none"; touched(); };
        line.appendChild(h("div", { class: "card2" }, photoHeading("Post", supportPhotoGroup("Post", "survey_post")), postSurveyNote(), fld(shared ? window.SignageLanguage.t("Post action") : window.SignageLanguage.t("Action"), pa), postDetails));
        // foundation part
        var fa = actionSel(s.foundation_action);
        var fq = h("input", { type: "number", min: "0" }); fq.value = s.foundation_qty;
        if (shared) fq.max = 4;
        fq.oninput = function () { s.foundation_qty = shared ? (fq.value === "" ? 0 : Number(fq.value)) : num(fq.value); touched(); };
        var fl = sizeInput(s.fnd_l_mm, function (v) { s.fnd_l_mm = v; }), fw = sizeInput(s.fnd_w_mm, function (v) { s.fnd_w_mm = v; }), fh2 = sizeInput(s.fnd_h_mm, function (v) { s.fnd_h_mm = v; });
        var foundationDetails = h("div", null, fld(window.SignageLanguage.t("Foundation qty"), fq), fld(window.SignageLanguage.t("L (mm)"), fl), fld(window.SignageLanguage.t("W (mm)"), fw), fld(window.SignageLanguage.t("H (mm)"), fh2));
        foundationDetails.hidden = s.foundation_action === "none";
        fa.onchange = function () { s.foundation_action = fa.value || null; foundationDetails.hidden = fa.value === "none"; touched(); };
        line.appendChild(h("div", { class: "card2" }, photoHeading("Foundation", supportPhotoGroup("Foundation", "survey_foundation")), fndSurveyNote(), fld(shared ? window.SignageLanguage.t("Foundation action") : window.SignageLanguage.t("Action"), fa), foundationDetails));
    }
    function drawSigns() {
      signBox.replaceChildren();
      [1, 2, 3].forEach(function (n) {
        // Keep the saved slot identity for historical rows and their downstream quantities.
        if (!slots[n] && (n !== 1 || firstSlot())) return;
        var s = slots[n], sign = s ? catById[s.sign_id] : null;
        var line = h("div", { class: "card2" }, h("div", { class: "pick" }, sign ? Signs.thumb(sign, 56) : h("div", { class: "thumb none", text: "-", style: "width:56px" }),
          h("div", null, h("b", { text: window.SignageLanguage.t("Sign {1}",(n)) }), h("div", { text: sign ? sign.code + " - " + sign.name : window.SignageLanguage.t("not set") }))));
        line.appendChild(h("button", { text: sign ? window.SignageLanguage.t("Change") : window.SignageLanguage.t("Pick sign"), class: "small", onclick: function () {
          Signs.pick(catalogue, function (picked) {
            if (s && s.sign_id === picked.id) return;
            var next = Object.assign({ qty: 1, post_qty: 1, foundation_qty: 1, plates: [] }, s || {}, { sign_id: picked.id, useCustomSize: false });
            // Size belongs to the old sign, even when the replacement has the same shape.
            next.sign_size_mm = next.sign_size_l_mm = next.sign_size_w_mm = null;
            slots[n] = next;
            signsChanged = true; modified(); drawSigns(); drawWork();
          });
        } }));
        if (!s) { signBox.appendChild(line); return; }
        line.appendChild(h("button", { text: window.SignageLanguage.t("Remove"), class: "small grey", onclick: function () { delete slots[n]; signsChanged = true; modified(); drawSigns(); drawWork(); } }));
        // sign part: action, qty, size, plates
        var sa = actionSel(s.sign_action); sa.onchange = function () { s.sign_action = sa.value || null; touched(); };
        var q = h("input", { type: "number", min: "0" }); q.value = s.qty;
        q.oninput = function () { s.qty = num(q.value); touched(); };
        var sizeFld;
        var mode = Signs.sizeMode(sign), choices = Signs.sizeChoices(sign);
        if (mode === "custom") {
          var pairSelect = h("select"), oldPair = s.sign_size_w_mm > 0 && s.sign_size_l_mm > 0 ? s.sign_size_w_mm + "x" + s.sign_size_l_mm : "";
          var pairs = choices.map(function (v) { return v.join("x"); });
          var entered = !s.useCustomSize && oldPair && pairs.indexOf(oldPair) >= 0;
          var oldUnlisted = oldPair && pairs.indexOf(oldPair) < 0 && !s.useCustomSize;
          var showCustom = !pairs.length || !!s.useCustomSize || !entered && !oldUnlisted && (s.sign_size_w_mm != null || s.sign_size_l_mm != null);
          function option(value, text) { pairSelect.appendChild(h("option", { value: value, text: text })); }
          if (pairs.length) {
            option("", "-- select width × height --");
            pairs.forEach(function (v) { option(v, v.replace("x", " × ") + " mm"); });
            if (oldUnlisted) option(oldPair, oldPair.replace("x", " × ") + " mm (saved size)");
            option("custom", "Enter custom size");
            pairSelect.value = showCustom ? "custom" : entered || oldUnlisted ? oldPair : "";
            pairSelect.onchange = function () {
              var v = pairSelect.value;
              s.useCustomSize = v === "custom";
              if (!s.useCustomSize) {
                var p = v.split("x").map(Number);
                s.sign_size_w_mm = v ? p[0] : null; s.sign_size_l_mm = v ? p[1] : null;
                s.sign_size_mm = null;
              }
              touched(); drawSigns();
            };
          }
          var sl = sizeInput(s.sign_size_l_mm, function (v) { s.sign_size_l_mm = v; s.sign_size_mm = null; }), sw2 = sizeInput(s.sign_size_w_mm, function (v) { s.sign_size_w_mm = v; s.sign_size_mm = null; });
          sizeFld = h("div");
          if (pairs.length) sizeFld.appendChild(fld(window.SignageLanguage.t("Standard size (width × height)"), pairSelect));
          if (showCustom) sizeFld.appendChild(h("div", null, fld(window.SignageLanguage.t("Length / height (mm)"), sl), fld(window.SignageLanguage.t("Width (mm)"), sw2)));
          if (s.sign_size_mm > 0 && !oldPair) sizeFld.appendChild(h("div", { class: "note", text: window.SignageLanguage.t("Previously saved size: {1} mm",(s.sign_size_mm)) }));
        } else if (mode === "standard") {
          var ssel = h("select"); ssel.appendChild(h("option", { value: "", text: window.SignageLanguage.t("-- size (mm) --") }));
          var oldSize = Number(s.sign_size_mm);
          if (oldSize > 0 && choices.indexOf(oldSize) < 0) choices.push(oldSize);
          choices.forEach(function (v) {
            var label = String(v) + (v === oldSize && Signs.sizeChoices(sign).indexOf(v) < 0 ? " (saved size)" : "");
            var o = h("option", { value: String(v), text: label }); if (v === oldSize) o.selected = true; ssel.appendChild(o);
          });
          ssel.onchange = function () { s.sign_size_mm = ssel.value ? Number(ssel.value) : null; s.sign_size_l_mm = s.sign_size_w_mm = null; touched(); };
          sizeFld = h("div", null, fld(window.SignageLanguage.t("Size (mm)"), ssel));
          if (s.sign_size_l_mm > 0 && s.sign_size_w_mm > 0) sizeFld.appendChild(h("div", { class: "note", text: window.SignageLanguage.t("Previously saved size: {1} × {2} mm",(s.sign_size_w_mm),(s.sign_size_l_mm)) }));
        }
        var plateBox = h("div");
        (s.plates || []).forEach(function (pid, i) {
          var pc = catById[pid];
          var psv = Object.keys(ssignBySlot).map(function (k) { return ssignBySlot[k]; }).filter(function (r) { return r.is_plate && r.sign_id === pid; })[0];
          var pparts = [];
          if (psv) { if (psv.face_condition) pparts.push(window.SignageLanguage.t("face {1}",(psv.face_condition))); if (psv.sign_size) pparts.push(window.SignageLanguage.t("size {1}",(psv.sign_size))); if (psv.back_condition) pparts.push(window.SignageLanguage.t("back {1}",(psv.back_condition))); if (psv.back_clip) pparts.push(window.SignageLanguage.t("clip {1}",(psv.back_clip))); }
          plateBox.appendChild(h("div", {class:"card2","aria-label":window.SignageLanguage.t("Plate {1}",(pc?.code||i+1))},h("div", { class: "pick", style: "cursor:default" }, pc ? Signs.thumb(pc, 40) : h("div", { class: "thumb none", text: "-", style: "width:40px" }),
            h("div", { style: "flex:1" }, h("b", { text: pc ? pc.code + " - " + pc.name : "?" }), pparts.length ? h("div", { class: "note", text: window.SignageLanguage.t("Survey: {1}",(pparts.join(", "))) }) : null),
            h("button", { text: "x", class: "small grey", onclick: function () { s.plates.splice(i, 1);if(s.plateSizes)delete s.plateSizes[pid];if(s.plateCustom)delete s.plateCustom[pid];touched(); drawSigns(); } })), plateControl(s,pid,pc)));
        });
        line.appendChild(h("div", { class: "card2" }, photoHeading("Sign", signPhotoGroup(n, s)), fld(window.SignageLanguage.t("Action"), sa), fld(window.SignageLanguage.t("Sign qty"), q), sizeFld,
          h("div", { class: "note", text: window.SignageLanguage.t("Plates (extra refs on the same line, e.g. P200):") }), plateBox,
          h("button", { text: window.SignageLanguage.t("Add plate"), class: "small grey", onclick: function () { Signs.pick(catalogue.filter(function (item) { return item.code !== "UNKNOWN"; }), function (picked) { s.plates = s.plates || []; if (s.plates.indexOf(picked.id) < 0) s.plates.push(picked.id); touched(); drawSigns(); }); } }), signSurveyNote(n)));
        if (!shared) renderSupport(line, s);
        signBox.appendChild(line);
      });
      if (shared && firstSlot()) {
        var sharedBox = h("div", { class: "card2" }, h("h3", { text: window.SignageLanguage.t("Shared post and foundation") }),
          h("p", { class: "note", text: window.SignageLanguage.t("One set of details for all signs on this proposal. Enter a separate quantity (up to 4) for posts and foundations.") }));
        renderSupport(sharedBox, support);
        signBox.appendChild(sharedBox);
      }
    }
    work.content.appendChild(signBox); drawWork(); drawSigns();

    var edit=0;
    function validateEdits() {
        if (shared && firstSlot()) {
          ["post", "foundation"].forEach(function (part) {
            var action = support[part + "_action"], qty = support[part + "_qty"];
            if (!Number.isInteger(qty) || qty < 0 || qty > 4 || ((action === "install" || action === "replace") && qty < 1)) {
              throw new Error("Enter a whole " + part + " quantity from " + ((action === "install" || action === "replace") ? "1" : "0") + " to 4.");
            }
          });
          if (["post_size_mm", "fnd_l_mm", "fnd_w_mm", "fnd_h_mm"].some(function (k) { return Number.isNaN(support[k]); })) throw new Error("Post and foundation sizes must be whole numbers in mm.");
          var supportActions = [support.post_action, support.foundation_action].filter(Boolean);
          if ((supportActions.length || [1, 2, 3].some(function (i) { return slots[i] && slots[i].sign_action; })) && supportActions.length !== 2) throw new Error("Choose actions for the shared post and foundation (Install / Replace / No action).");
        }
        for (var n = 1; n <= 3; n++) {
          if (slots[n]) {
            var sv2 = slots[n];
            if(Object.values(sv2.plateSizes||{}).some(v=> !(typeof v==="number" ? Number.isInteger(v)&&v>0&&v<=999999 : /^[1-9][0-9]{0,5}x[1-9][0-9]{0,5}$/.test(v))))throw new Error("Sign " + n + ": enter the full plate size in whole millimetres.");
            if (!(sv2.qty > 0)) throw new Error("Sign " + n + ": sign qty must be 1 or more.");
            var acts = [sv2.sign_action, sv2.post_action, sv2.foundation_action].filter(Boolean);
            if (!shared && acts.length && acts.length < 3) throw new Error("Sign " + n + ": choose an action for the sign, the post and the foundation (Install / Replace / No action).");
            if (["sign_size_mm", "sign_size_l_mm", "sign_size_w_mm", "post_size_mm", "fnd_l_mm", "fnd_w_mm", "fnd_h_mm"].some(function (k) { return Number.isNaN(sv2[k]); })) throw new Error("Sign " + n + ": sizes must be whole numbers in mm.");
          }
        }
    }
    function proposalChecks() {
      var list=[];
      try {validateEdits(); if(!batchIn.value.trim()) throw new Error("Batch is required.");} catch(e){list.push(e.message);}
      if(!cmIn.value.trim()) list.push(window.SignageLanguage.t("A CM number is needed for approval, not for saving a draft."));
      if(p.on_hold) list.push(window.SignageLanguage.t("Submit and approve stay on hold until the new survey is submitted."));
      cues.checks(list,"Items to check");
    }
    function modified(){edit++;cues.status("warn","Changes not saved","Use Save to keep these edits.");proposalChecks();}
    [batchIn,cmIn,dateIn].forEach(function(el){el.addEventListener("input",modified);el.addEventListener("change",modified);});
    proposalChecks();

    // ---- save
    var msg = h("div", { class: "msg" });
    async function save(extra) {
      var started=edit; cues.status("neutral","Saving proposal…"); msg.className = "msg"; msg.textContent = window.SignageLanguage.t("Saving...");
      if (signsChanged && p.status === "approved" && !confirm(window.SignageLanguage.t("This proposal is approved. Changing the signs sets it back to Submitted and it needs new approval before factory work continues. Continue?"))) { cues.status("warn","Save cancelled","Your latest changes are not saved."); msg.textContent = ""; return false; }
      try {
        var cur = await db.from("proposals").select("updated_at").eq("id", id).maybeSingle();
        if (cur.data && cur.data.updated_at !== loadedAt) throw new Error("Someone else changed this proposal after you opened it. Reload the page to see their changes, then make your change again.");
        validateEdits();
        var patch = Object.assign({ batch: batchIn.value.trim(), cm_no: cmIn.value.trim() || null, inspection_date: dateIn.value || null }, extra || {});
        var sentence = buildSentence();
        // A metadata-only save or a sign pick without actions must not erase an older saved description.
        if (signsChanged && sentence !== savedSentence && (shared || sentence)) patch.proposed_work = sentence || null;
        if (!patch.batch) throw new Error("Batch is required.");
        if (signsChanged) {
          for (var k = 1; k <= 3; k++) {
            if (slots[k]) {
              var sk = serializedSlot(k);
              var u = await db.from("proposal_signs").upsert({ proposal_id: id, slot_no: k, sign_id: sk.sign_id, qty: sk.qty, post_qty: sk.post_qty, foundation_qty: sk.foundation_qty, sign_action: sk.sign_action || null, sign_size_mm: sk.sign_size_mm || null, sign_size_l_mm: sk.sign_size_l_mm || null, sign_size_w_mm: sk.sign_size_w_mm || null, plate_sign_ids: (sk.plates && sk.plates.length) ? sk.plates : null, plate_sizes_mm: sk.plateSizes || {}, post_action: sk.post_action || null, post_type: sk.post_type || null, post_size_mm: sk.post_size_mm || null, foundation_action: sk.foundation_action || null, fnd_l_mm: sk.fnd_l_mm || null, fnd_w_mm: sk.fnd_w_mm || null, fnd_h_mm: sk.fnd_h_mm || null }, { onConflict: "proposal_id,slot_no" });
              if (u.error) throw u.error;
            } else {
              var d = await db.from("proposal_signs").delete().eq("proposal_id", id).eq("slot_no", k);
              if (d.error) throw d.error;
            }
          }
          signsChanged = false;
        }
        var r2 = await db.from("proposals").update(patch).eq("id", id);
        if (r2.error) throw r2.error;
        var fresh = await db.from("proposals").select("*").eq("id", id).maybeSingle();
        if (fresh.data) { p = fresh.data; savedSentence = sentence; loadedAt = p.updated_at; drawHead(); drawWork(); }
        if(started===edit)cues.status("ok",extra && extra.status==="submitted" ? "Saved and marked as submitted" : "Proposal saved");
        else cues.status("warn","Newer changes not saved","The earlier version was saved.");
        proposalChecks(); msg.className = "msg ok"; msg.textContent = window.SignageLanguage.t("Saved."); return true;
      } catch (e) { cues.status("bad","Proposal save did not finish",friendly(e)); proposalChecks(); msg.className = "msg bad"; msg.textContent = friendly(e); return false; }
    }
    var actions=h("section",{"aria-label":window.SignageLanguage.t("Proposal save actions")});
    actions.className="pe-actions";
    actions.appendChild(A.btn(window.SignageLanguage.t("Save"), function () { save(); }));
    if (p.status === "draft" || p.status === "rejected") actions.appendChild(A.btn(window.SignageLanguage.t("Save and mark submitted"), function () { save({ status: "submitted" }); }, "grey"));
    actions.appendChild(msg); editor.insertBefore(actions,info.frame);
    var more=group("More actions",null,false);
    more.content.appendChild(A.btn(window.SignageLanguage.t("Add another CM for this object"), async function () {
      if (!confirm(window.SignageLanguage.t("Create a new draft proposal for {1} (another CM)? The signs are copied.",(p.objectid)))) return;
      msg.className = "msg"; msg.textContent = window.SignageLanguage.t("Creating...");
      var ins = await db.from("proposals").insert({ objectid: p.objectid, zone: p.zone, batch: p.batch, shared_supports: shared, inspection_date: p.inspection_date }).select("id");
      if (ins.error || !ins.data || !ins.data[0]) { msg.className = "msg bad"; msg.textContent = friendly(ins.error || new Error("Not created")); return; }
      var copy = Object.keys(slots).map(function (k) { var sk = serializedSlot(k); return { proposal_id: ins.data[0].id, slot_no: Number(k), sign_id: sk.sign_id, qty: sk.qty, post_qty: sk.post_qty, foundation_qty: sk.foundation_qty, sign_action: sk.sign_action || null, sign_size_mm: sk.sign_size_mm || null, sign_size_l_mm: sk.sign_size_l_mm || null, sign_size_w_mm: sk.sign_size_w_mm || null, plate_sign_ids: (sk.plates && sk.plates.length) ? sk.plates : null, plate_sizes_mm: sk.plateSizes || {}, post_action: sk.post_action || null, post_type: sk.post_type || null, post_size_mm: sk.post_size_mm || null, foundation_action: sk.foundation_action || null, fnd_l_mm: sk.fnd_l_mm || null, fnd_w_mm: sk.fnd_w_mm || null, fnd_h_mm: sk.fnd_h_mm || null }; });
      if (copy.length) { var sr = await db.from("proposal_signs").insert(copy); if (sr.error) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Created, but signs not copied: {1}",(sr.error.message)); return; } }
      location.hash = "#proposal/" + ins.data[0].id;
    }, "grey"));

    // ---- PWA decision
    if (p.status === "submitted" || p.status === "approved") {
      var who = h("input", { type: "text" }); who.value = p.approved_by || "";
      var when = h("input", { type: "date" }); when.value = p.approved_at ? p.approved_at.slice(0, 10) : today();
      var cmt = h("textarea", { rows: "2", class: "full" }); cmt.value = p.pwa_comments || "";
      var decision=group("PWA engineer decision",p.status==="submitted"?"Record approval or rejection":null,false);
      if(p.status==="submitted") editor.insertBefore(decision.frame,info.frame); else editor.appendChild(decision.frame);
      decision.content.appendChild(h("div", { class: "card2" }, fld(window.SignageLanguage.t("Engineer name"), who), fld(window.SignageLanguage.t("Date"), when), fld(window.SignageLanguage.t("Comments"), cmt),
        A.btn(window.SignageLanguage.t("Record approval"), function () {
          if (!who.value.trim()) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Enter the PWA engineer name."); return; }
          save({ status: "approved", approved_by: who.value.trim(), approved_at: new Date(when.value + "T12:00:00").toISOString(), pwa_comments: cmt.value.trim() || null });
        }, "small"),
        A.btn(window.SignageLanguage.t("Record rejection"), function () {
          if (!cmt.value.trim()) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Write the reason in Comments."); return; }
          save({ status: "rejected", rejection_note: cmt.value.trim(), pwa_comments: cmt.value.trim() });
        }, "small grey"),
        h("p", { class: "note", text: window.SignageLanguage.t("Approval needs a CM number. Rejected proposals come back here to fix.") })));
    }

    // ---- survey summary and photos
    var surveyGroup=group("Survey and photos",null,false), locationGroup=group("Location and Street View",null,false);
    var sv=surveyGroup.content;
    references.appendChild(surveyGroup.frame); references.appendChild(locationGroup.frame);
    locationGroup.frame.addEventListener("toggle",function loadLocation(){
      if(!locationGroup.frame.open)return;
      locationGroup.frame.removeEventListener("toggle",loadLocation);
      if(A.workMaps){ A.workMaps.lookupDetail(p.objectid,"Proposal location",locationGroup.content); }
    });
    if (!survey) sv.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("No survey found.") }));
    else {
      [["face_condition", "Sign face"], ["back_condition", "Back"], ["post_condition", "Post"], ["base_plate_condition", "Base plate"], ["anchor_bolt_condition", "Anchor bolts"],
       ["foundation_condition", "Foundation"], ["sign_size", "Sign size"], ["post_height", "Post height"], ["base_plate_size", "Base plate size"], ["anchor_bolt_size", "Anchor bolt size"],
       ["foundation_size", "Foundation size"], ["fixing_type", "Fixing"], ["cap", "Cap"], ["back_clip", "Back clip"], ["grouting", "Grouting"], ["remarks", "Remarks"]]
        .forEach(function (f) { if (survey[f[0]]) sv.appendChild(A.row(f[1], survey[f[0]])); });
      sv.appendChild(A.row(window.SignageLanguage.t("Inspected"), survey.inspection_date || "-"));
    }
    var photoBox = h("div", { class: "thumbs" }), photoNote = h("div", { class: "note" });
    var defectLine = h("div", { class: "note", text: p.defect_photo_id ? window.SignageLanguage.t("Defect photo is set (the survey Full sign photo, unless you chose another).") : window.SignageLanguage.t("No defect photo yet (the survey has no Full sign photo).") });
    sv.appendChild(A.btn(window.SignageLanguage.t("Full survey details + all photos"), function () { location.hash = "#surveydetail/" + encodeURIComponent(p.objectid); }, "small grey"));
    sv.appendChild(defectLine);
    sv.appendChild(A.btn(window.SignageLanguage.t("Show survey photos (choose defect photo)"), async function () {
      photoBox.replaceChildren(); photoNote.textContent = window.SignageLanguage.t("Loading photo list...");
      var pr = await db.from("photos").select("id,category,drive_file_id").eq("owner_type", "survey").eq("objectid", p.objectid);
      if (pr.error) { photoNote.textContent = window.SignageLanguage.t("Error: {1}",(pr.error.message)); return; }
      photoNote.textContent = window.SignageLanguage.t("{1} photo(s). Tap a picture to use it as the defect photo.",(pr.data.length));
      for (var i = 0; i < pr.data.length; i++) {
        (function (ph) {
          var cell = h("div", { style: "width:110px" }, h("div", { class: "note", text: ph.category.replace("survey_", "") }));
          var img = h("img", { class: "thumb", style: "width:110px;cursor:pointer" });
          img.onclick = async function () {
            var u = await db.from("proposals").update({ defect_photo_id: ph.id }).eq("id", id);
            if (u.error) { photoNote.textContent = window.SignageLanguage.t("Error: {1}",(friendly(u.error))); return; }
            p.defect_photo_id = ph.id; defectLine.textContent = window.SignageLanguage.t("Defect photo set: {1}",(ph.category.replace("survey_", ""))); defectLine.className = "note ok";
          };
          cell.appendChild(img); photoBox.appendChild(cell);
          Photos.dataUrl(db, ph.drive_file_id).then(function (url) { img.src = url; }).catch(function () { img.alt = "not loaded"; });
        })(pr.data[i]);
      }
    }, "small"));
    sv.appendChild(photoNote); sv.appendChild(photoBox);

    // ---- Head Manager tools
    if (isHM) {
      var tsel = select(teams.map(function (t) { return t.code; }), "", "Survey team");
      var note = h("input", { type: "text", placeholder: window.SignageLanguage.t("Reason / what to fix"), class: "full" });
      var early = h("input", { type: "checkbox" }); early.checked = !!p.early_start;
      var reqBy = h("input", { type: "text" }); reqBy.value = p.early_start_requested_by || "";
      var apprBy = h("input", { type: "text" }); apprBy.value = p.early_start_approved_by || "";
      var eDate = h("input", { type: "date" }); eDate.value = p.early_start_date || "";
      var manager=group("Head Manager tools",null,false);references.appendChild(manager.frame);
      manager.content.appendChild(h("div", { class: "card2" },
        h("p", { class: "note", text: window.SignageLanguage.t("Send this object back to a survey team to fix. It is logged.") }), tsel, note,
        A.btn(window.SignageLanguage.t("Send back to survey team"), async function () {
          if (!tsel.value) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Choose a team."); return; }
          if (!confirm(window.SignageLanguage.t("Send {1} back to {2}?",(p.objectid),(tsel.value)))) return;
          var rr = await db.rpc("reassign_asset", { p_objectid: p.objectid, p_team: tsel.value, p_stage: "registered", p_note: note.value.trim() || null });
          msg.className = rr.error ? "msg bad" : "msg ok"; msg.textContent = rr.error ? rr.error.message : window.SignageLanguage.t("Sent back to {1}.",(tsel.value));
        }, "small grey"),
        h("hr"), h("b", { text: window.SignageLanguage.t("Factory may start before approval (exception)") }),
        h("label", null, early, h("span", { text: window.SignageLanguage.t(" Allow") })), fld(window.SignageLanguage.t("Requested by"), reqBy), fld(window.SignageLanguage.t("Head Manager approved by"), apprBy), fld(window.SignageLanguage.t("Date"), eDate),
        A.btn(window.SignageLanguage.t("Save exception"), function () {
          save({ early_start: early.checked, early_start_requested_by: reqBy.value.trim() || null, early_start_approved_by: early.checked ? (apprBy.value.trim() || null) : null, early_start_date: eDate.value || null });
        }, "small")));
    }

    // ---- history
    var history=group("Version history",null,false),hist=history.content; references.appendChild(history.frame);
    versions.forEach(function (v) {
      var codes = ((v.snapshot && v.snapshot.signs) || []).map(function (s) { return s.code + " x" + s.qty; }).join(", ") || "no signs";
      hist.appendChild(h("div", { class: "note", text: window.SignageLanguage.t("v{1} {2} | {3} | {4} | CM {5} | {6}",(v.version),(v.status),(v.changed_by || "?"),(String(v.changed_at).slice(0, 16).replace("T", " ")),((v.snapshot && v.snapshot.cm_no) || "-"),(codes)) }));
    });
    if (!versions.length) hist.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("No history yet.") }));
    references.appendChild(more.frame); editor.appendChild(references);
    editor.appendChild(h("a",{href:"#proposals",class:"pe-back",text:window.SignageLanguage.t("‹ Back to proposals")}));
  }

  A.routes.push({ hash: "#awaiting", page: "awaiting", fn: showAwaiting });
  A.routes.push({ hash: "#proposals", page: "proposals", fn: showProposals });
  A.routes.push({ prefix: "#proposal/", page: "proposals", fn: showEditor });
})(window);
