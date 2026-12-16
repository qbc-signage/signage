/* CM tracker: every CM keeps its stage. Office, Head Manager and Factory can read it (read-only). */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;
  var STAGES = ["Proposed", "Approved", "In factory", "Given to team", "Installed", "Closed"];
  var COLOURS = { "Proposed": "#e5e7eb", "Approved": "#bfdbfe", "In factory": "#fde68a", "Given to team": "#fed7aa", "Installed": "#ddd6fe", "Closed": "#bbf7d0" };
  var UI = { stage: "", zone: "", batch: "", team: "", q: "", reapp: false };   // kept when you open a CM and come back

  function d(v) { return v ? String(v).slice(0, 10) : ""; }
  function distinct(list, key) { var m = {}; list.forEach(function (x) { if (x[key]) m[x[key]] = 1; }); return Object.keys(m).sort(); }
  function sel(values, value, blank) { var s = h("select"); s.appendChild(h("option", { value: "", text: blank })); values.forEach(function (v) { var o = h("option", { value: v, text: v }); if (v === value) o.selected = true; s.appendChild(o); }); return s; }
  function badge(stage) { return h("span", { class: "badge", text: stage, style: "background:" + (COLOURS[stage] || "#eee") }); }
  function dates(r) {
    var parts = [["Proposed", r.proposed_at], ["Approved", r.approved_at], ["Factory", r.factory_at], ["Given", r.given_at], ["Installed", r.installer_completed_at], ["Closed", r.office_completed_at]];
    return parts.filter(function (p) { return d(p[1]); }).map(function (p) { return p[0] + " " + d(p[1]); }).join(" | ");
  }
  function allowed() {
    A.clear(); if (A.pages.canSee("tracker")) return true;
    A.view.appendChild(h("p", { text: window.SignageLanguage.t("This page is not available to you."), class: "bad" })); A.view.appendChild(A.backBtn()); return false;
  }

  // ================================================================ LIST
  async function showList() {
    if (!allowed()) return;
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("CM tracker") })); A.view.appendChild(status);
    var rows = [], from = 0;
    try {
      for (;;) {
        var r = await db.from("cm_tracker").select("*").order("cm_no").range(from, from + 999);
        if (r.error) throw r.error; rows = rows.concat(r.data); if (r.data.length < 1000) break; from += 1000;
      }
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(A.backBtn()); return; }
    status.textContent = "";
    var chips = h("div", { class: "thumbs" }), list = h("div"), shown = 100;
    var zSel = sel(distinct(rows, "zone"), UI.zone, "All zones"), bSel = sel(distinct(rows, "batch"), UI.batch, "All batches"), tSel = sel(distinct(rows, "install_team"), UI.team, "All teams");
    var search = h("input", { type: "search", placeholder: window.SignageLanguage.t("Search CM or OBJECTID"), class: "full" }); search.value = UI.q;
    var reapp = h("input", { type: "checkbox" }); reapp.checked = UI.reapp;
    function base() {
      var q = search.value.trim().toLowerCase();
      return rows.filter(function (x) { return (!zSel.value || x.zone === zSel.value) && (!bSel.value || x.batch === bSel.value) && (!tSel.value || x.install_team === tSel.value) && (!reapp.checked || x.needs_reapproval) && (!q || (x.cm_no + " " + x.objectid).toLowerCase().indexOf(q) >= 0); });
    }
    var trackerUi;
    function render() {
      UI.zone = zSel.value; UI.batch = bSel.value; UI.team = tSel.value; UI.q = search.value; UI.reapp = reapp.checked;
      var b = base(), count = {}; b.forEach(function (x) { count[x.stage] = (count[x.stage] || 0) + 1; });
      chips.replaceChildren();
      [""].concat(STAGES).forEach(function (s) {
        var n = s ? (count[s] || 0) : b.length;
        var c = h("button", { text: window.SignageLanguage.t(s || "All") + " " + n, class: "small" + (UI.stage === s ? "" : " grey"), onclick: function () { UI.stage = s; shown = 100; render(); } });
        chips.appendChild(c);
      });
      var vis = b.filter(function (x) { return !UI.stage || x.stage === UI.stage; });
      trackerUi.count(vis.length,rows.length,"CM","CMs"); trackerUi.map(vis);
      list.replaceChildren();
      vis.slice(0, shown).forEach(function (x) {
        var item = h("div", { class: "pick" }, h("div", null, h("b", { text: window.SignageLanguage.t("CM {1}",(x.cm_no)) }), badge(x.stage),
          x.needs_reapproval ? h("span", { class: "badge", style: "background:#fecaca", text: window.SignageLanguage.t("needs re-approval") }) : null,
          x.early_start && x.proposal_status !== "approved" ? h("span", { class: "badge", text: window.SignageLanguage.t("early start") }) : null,
          h("div", { class: "note", text: window.SignageLanguage.t("OBJECTID {1} | Zone {2} | Batch {3}{4}",(x.objectid),(x.zone),(x.batch),(x.install_team ? " | Team " + x.install_team : "")) }),
          h("div", { class: "note", text: dates(x) })));
        item.onclick = function () { location.hash = "#cm/" + encodeURIComponent(x.cm_no); };
        list.appendChild(item);
      });
      if (vis.length > shown) list.appendChild(A.btn(window.SignageLanguage.t("Show more ({1} left)",(vis.length - shown)), function () { shown += 100; render(); }, "grey"));
      if (!vis.length) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Nothing to show.") }));
    }
    [zSel, bSel, tSel].forEach(function (s) { s.onchange = function () { shown = 100; render(); }; });
    search.oninput = function () { shown = 100; render(); }; reapp.onchange = render;
    if (!status.isConnected) return;
    trackerUi=A.workList({search:search,filters:[["Zone",zSel],["Batch",bSel],["Installation team",tSel]],list:list,mapLabel:window.SignageLanguage.t("CM map"),controls:[chips],
      trailing:h("label",{class:"wl-check"},reapp,h("span",{text:window.SignageLanguage.t("Only CMs that need re-approval")})),
      map:A.workMaps && function(parent){return A.workMaps.recordList(parent,"CM locations",rows,x=>({title:x.cm_no,stage:x.stage.replaceAll("_"," "),href:"#cm/"+encodeURIComponent(x.cm_no)}));}}); A.view.appendChild(A.backBtn());
    render();
  }

  // ================================================================ ONE CM (read-only)
  async function showCm(hash) {
    if (!allowed()) return;
    var cm = decodeURIComponent(hash.slice("#cm/".length));
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(status);
    var t, fr = null, items = [], catById = {};
    try {
      var r = await db.from("cm_tracker").select("*").eq("cm_no", cm).maybeSingle();
      if (r.error) throw r.error; if (!r.data) throw new Error("CM not found.");
      t = r.data;
      var f = await db.from("factory_records").select("*").eq("cm_no", cm).maybeSingle();
      if (f.error) throw f.error; fr = f.data;
      if (fr) { var it = await db.from("factory_items").select("*").eq("factory_id", fr.id); if (it.error) throw it.error; items = (it.data || []).slice().sort(function (a, b) { return (a.slot_no || 0) - (b.slot_no || 0); }); catById = Signs.byId(await Signs.load(db, false)); }
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(h("p", null, A.btn(window.SignageLanguage.t("Back"), function () { location.hash = "#tracker"; }, "grey"))); return; }
    status.textContent = "";
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("CM {1}",(t.cm_no)) })); A.view.appendChild(badge(t.stage));
    if (t.needs_reapproval) A.view.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("The proposal changed after approval. It needs new approval from the engineer.") }));
    A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Read-only.") }));
    var c = h("div", { class: "card2" });
    [["OBJECTID", t.objectid], ["Zone", t.zone], ["Batch (Patch #)", t.batch], ["Proposal status", t.proposal_status], ["Approved by", t.approved_by || "-"],
     ["Proposed", d(t.proposed_at) || "-"], ["Approved", d(t.approved_at) || "-"], ["Installation team", t.install_team || "-"], ["Given to team", d(t.given_at) || "-"],
     ["Installer completed", d(t.installer_completed_at) || "-"], ["Office completed", d(t.office_completed_at) || "-"]].forEach(function (x) { c.appendChild(A.row(x[0], String(x[1]))); });
    A.view.appendChild(c);
    A.workMaps?.lookupDetail(t.objectid,"CM location");
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("Factory") }));
    if (!fr) A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("No factory record yet.") }));
    else {
      var fc = h("div", { class: "card2" });
      [["S.No", fr.s_no], ["CM status", fr.cm_status], ["Fabrication date", fr.fabrication_date], ["Installation date", fr.installation_date], ["Zone", fr.zone], ["PWA Eng.", fr.pwa_eng],
       ["Coordinates", fr.lat != null ? fr.lat + ", " + fr.lng : null]].forEach(function (x) { fc.appendChild(A.row(x[0], x[1] == null || x[1] === "" ? "-" : String(x[1]))); });
      A.view.appendChild(fc);
      items.forEach(function (i) {
        var sg = i.sign_id ? catById[i.sign_id] : null, lines = [];
        if (i.kind === "sign") lines = [["Face ref", i.face_ref], ["Shape", i.shape], ["Material", i.material], ["Type", i.type], ["Size (mm)", i.size_mm], ["Qty", i.qty]];
        if (i.kind === "post") lines = [["Post type", i.post_type], ["Mounting height (mm)", i.mounting_height_mm], ["Height (mm)", i.height_mm], ["Qty", i.qty]];
        if (i.kind === "foundation") lines = [["L x W x H (mm)", [i.fnd_l_mm, i.fnd_w_mm, i.fnd_h_mm].map(function (v) { return v == null ? "-" : v; }).join(" x ")], ["Qty", i.qty]];
        var card = h("div", { class: "card2" }, h("b", { text: (i.kind === "sign" ? "Sign " : i.kind === "post" ? "Post " : "Foundation ") + (i.slot_no || "") + (sg ? ": " + sg.code : "") }));
        lines.forEach(function (x) { card.appendChild(A.row(x[0], x[1] == null || x[1] === "" ? "-" : String(x[1]))); });
        A.view.appendChild(card);
      });
    }
    var me = A.getMe();
    if (A.isOffice()) {
      if (A.pages.canSee("proposals")) A.view.appendChild(A.btn(window.SignageLanguage.t("Open the proposal"), function () { location.hash = "#proposal/" + t.proposal_id; }, "small"));
      if (A.pages.canSee("factory") && ["Approved", "In factory"].indexOf(t.stage) >= 0) A.view.appendChild(A.btn(window.SignageLanguage.t("Open the factory form"), function () { location.hash = "#factory/" + t.proposal_id; }, "small grey"));
      if (A.pages.canSee(["awaiting", "proposals"])) A.view.appendChild(A.btn(window.SignageLanguage.t("Survey details + photos"), function () { location.hash = "#surveydetail/" + encodeURIComponent(t.objectid); }, "small grey"));
    }
    A.view.appendChild(h("p", null, A.btn(window.SignageLanguage.t("Back to tracker"), function () { history.length > 1 ? history.back() : (location.hash = "#tracker"); }, "grey")));
  }

  A.routes.push({ hash: "#tracker", page: "tracker", fn: showList });
  A.routes.push({ prefix: "#cm/", page: "tracker", fn: showCm });
})(window);
