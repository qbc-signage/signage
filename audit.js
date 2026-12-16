/* Audit log page (Office / Head Manager): who changed what and when. Read-only. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db, T=root.SignageLanguage.t;
  var TABLES = ["assets", "surveys", "proposals", "proposal_signs", "factory_records", "install_jobs", "install_items", "app_users", "signage_arabic_wording"];
  var tableLabels={assets:"Objects",surveys:"Surveys",proposals:"Proposals",proposal_signs:"Proposal signs",factory_records:"Factory records",install_jobs:"Installation jobs",install_items:"Installation lines",app_users:"Users",signage_arabic_wording:"Wording"};
  var actions={INSERT:"Add",UPDATE:"Update",DELETE:"Delete"};
  function caption(v,labels){return root.SignageLanguage.language()==="ar"?T(labels[v]||v):v;}
  function diff(o, n) {
    if (!o || !n) return null;
    var out = []; Object.keys(n).forEach(function (k) { if (k === "updated_at") return; var a = JSON.stringify(o[k]), b = JSON.stringify(n[k]); if (a !== b) out.push(k + ": " + (o[k] == null ? "-" : String(o[k]).slice(0, 40)) + " -> " + (n[k] == null ? "-" : String(n[k]).slice(0, 40))); });
    return out;
  }
  async function show() {
    A.clear();
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Audit log") }));
    A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Every change to objects, surveys, proposals, factory records, installation jobs and users is recorded here. Search by CM number, OBJECTID or the person's email.") }));
    var q = h("input", { type: "search", placeholder: window.SignageLanguage.t("CM number, OBJECTID or email"), class: "full" });
    var tsel = h("select"); tsel.appendChild(h("option", { value: "", text: window.SignageLanguage.t("All tables") })); TABLES.forEach(function (t) { tsel.appendChild(h("option", { value: t, text: caption(t,tableLabels) })); });
    var status = h("div", { class: "msg" }), list = h("div"), shown = 0, PAGE = 50;
    async function load(more) {
      if (!more) { shown = 0; list.replaceChildren(); }
      status.className = "msg"; status.textContent = window.SignageLanguage.t("Loading...");
      var s = db.from("audit_log").select("*");
      if (tsel.value) s = s.eq("table_name", tsel.value);
      var t = q.value.trim().replace(/[,()*%]/g, "");
      if (t) s = s.or("record_id.eq." + t + ",new_data->>cm_no.eq." + t + ",old_data->>cm_no.eq." + t + ",new_data->>objectid.eq." + t + ",old_data->>objectid.eq." + t + ",actor_email.ilike.*" + t.toLowerCase() + "*");
      var r = await s.order("at", { ascending: false }).range(shown, shown + PAGE - 1);
      if (r.error) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(r.error.message)); return; }
      status.textContent = "";
      r.data.forEach(function (x) {
        var d = diff(x.old_data, x.new_data), nd = x.new_data || x.old_data || {};
        var card = h("div", { class: "card2" }, h("b", { text: caption(x.action,actions)+" "+caption(x.table_name,tableLabels) }), h("span", { class: "note", text: " " + String(x.at).slice(0, 19).replace("T", " ") }),
          h("div", { class: "note", text: T("by {1} | record {2}{3}{4}",x.actor_email||"?",x.record_id||"-",nd.cm_no?" | CM "+nd.cm_no:"",nd.objectid?" | OBJECTID "+nd.objectid:"") }));
        if (x.note) card.appendChild(h("div", { text: window.SignageLanguage.t("Note: {1}",(x.note)) }));
        if (d && d.length) d.slice(0, 8).forEach(function (l) { card.appendChild(h("div", { class: "note", text: l })); });
        else if (x.action === "INSERT") card.appendChild(h("div", { class: "note", text: window.SignageLanguage.t("Created") }));
        list.appendChild(card);
      });
      shown += r.data.length;
      var more2 = list.querySelector(".more"); if (more2) more2.remove();
      if (r.data.length === PAGE) { var b = A.btn(window.SignageLanguage.t("Show more"), function () { load(true); }, "grey"); b.className += " more"; list.appendChild(b); }
      if (!shown) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Nothing found.") }));
    }
    A.view.appendChild(q); A.view.appendChild(tsel); A.view.appendChild(A.btn(window.SignageLanguage.t("Search"), function () { load(false); })); A.view.appendChild(status); A.view.appendChild(list); A.view.appendChild(A.backBtn());
    load(false);
  }
  A.routes.push({ hash: "#audit", page: "audit", fn: show });
})(window);
