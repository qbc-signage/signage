/* Dropdown lists page (Office / Head Manager): add values, switch values on or off, change the order. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;
  var KNOWN = [
    ["survey.face_condition", "Survey: sign face condition"], ["survey.back_condition", "Survey: back of sign condition"], ["survey.sign_size", "Survey: sign size"], ["survey.back_clip", "Survey: back clip"],
    ["survey.post_condition", "Survey: post condition"], ["survey.post_height", "Survey: post height"], ["survey.base_plate_condition", "Survey: base plate condition"], ["survey.base_plate_size", "Survey: base plate size"],
    ["survey.anchor_bolt_condition", "Survey: anchor bolt condition"], ["survey.anchor_bolt_size", "Survey: anchor bolt size"], ["survey.foundation_condition", "Survey: foundation condition"], ["survey.foundation_size", "Survey: foundation size"],
    ["survey.fixing_type", "Survey: fixing type"], ["survey.cap", "Survey: cap"], ["survey.grouting", "Survey: grouting"],
    ["proposal.proposed_work", "Proposal: proposed work (suggestions; free text is also allowed)"],
    ["factory.cm_status", "Factory: CM status"], ["factory.shape", "Factory: shape"], ["factory.material", "Factory: material"], ["factory.type", "Factory: type"], ["factory.post_type", "Factory: post type"]];

  async function show() {
    A.clear();
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Dropdown lists") })); A.view.appendChild(status);
    var rows = [], from = 0;
    try { for (;;) { var r = await db.from("dropdown_options").select("id,list_name,value,sort_order,active").order("sort_order").range(from, from + 999); if (r.error) throw r.error; rows = rows.concat(r.data); if (r.data.length < 1000) break; from += 1000; } }
    catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(A.backBtn()); return; }
    status.textContent = "";
    var current = A.lists_current || KNOWN[0][0], msg = h("div", { class: "msg" }), body = h("div");
    var T=window.SignageLanguage.t;
    var sel = h("select", {class:"full",style:"width:100%;max-width:100%"}); KNOWN.forEach(function (k) { var o = h("option", { value: k[0], text: T("{1} ({2})",T(k[1]),rows.filter(function (x) { return x.list_name === k[0] && x.active; }).length) }); if (k[0] === current) o.selected = true; sel.appendChild(o); });
    function friendly(e) { var m = (e && e.message) || String(e); return /dropdown_options_list_name_value_key|duplicate key/.test(m) ? "This value is already in the list." : m; }
    function draw() {
      A.lists_current = sel.value; body.replaceChildren();
      var list = rows.filter(function (x) { return x.list_name === sel.value; }).sort(function (a, b) { return a.sort_order - b.sort_order; });
      body.appendChild(h("p", { class: "note", text: list.filter(function (x) { return x.active; }).length ? window.SignageLanguage.t("People pick from the ON values. Old records keep their old value.") : window.SignageLanguage.t("This list is empty, so people can type free text.") }));
      list.forEach(function (o, i) {
        var line = h("div", { class: "card2" }, h("b", { text: o.value, style: o.active ? "" : "color:#999;text-decoration:line-through" }), h("span", { class: "badge", style: "background:" + (o.active ? "#bbf7d0" : "#e5e7eb"), text: o.active ? window.SignageLanguage.t("on") : window.SignageLanguage.t("off") }));
        line.appendChild(A.btn(o.active ? window.SignageLanguage.t("Switch off") : window.SignageLanguage.t("Switch on"), async function () { var r = await db.from("dropdown_options").update({ active: !o.active }).eq("id", o.id); if (r.error) { msg.className = "msg bad"; msg.textContent = T(friendly(r.error)); return; } o.active = !o.active; draw(); }, "small grey"));
        function move(dir) { return async function () {
          var other = list[i + dir]; if (!other) return;
          var a = o.sort_order, b = other.sort_order; if (a === b) { b = a + dir; }
          var r1 = await db.from("dropdown_options").update({ sort_order: b }).eq("id", o.id); var r2 = await db.from("dropdown_options").update({ sort_order: a }).eq("id", other.id);
          if (r1.error || r2.error) { msg.className = "msg bad"; msg.textContent = T(friendly(r1.error || r2.error)); return; } o.sort_order = b; other.sort_order = a; draw(); }; }
        if (i > 0) line.appendChild(A.btn(window.SignageLanguage.t("Up"), move(-1), "small")); if (i < list.length - 1) line.appendChild(A.btn(window.SignageLanguage.t("Down"), move(1), "small"));
        body.appendChild(line);
      });
      var nv = h("input", { type: "text", placeholder: window.SignageLanguage.t("New value"), class: "full" });
      body.appendChild(h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Add a value") }), nv, A.btn(window.SignageLanguage.t("Add"), async function () {
        var v = nv.value.trim(); if (!v) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Type the value first."); return; }
        var max = list.reduce(function (m, x) { return Math.max(m, x.sort_order); }, 0);
        var r = await db.from("dropdown_options").insert({ list_name: sel.value, value: v, sort_order: max + 1, active: true }).select("id,list_name,value,sort_order,active");
        if (r.error) { msg.className = "msg bad"; msg.textContent = T(friendly(r.error)); return; }
        rows.push(r.data[0]); msg.className = "msg ok"; msg.textContent = window.SignageLanguage.t("Added."); draw();
      })));
    }
    sel.onchange = draw; A.view.appendChild(sel); A.view.appendChild(msg); A.view.appendChild(body); A.view.appendChild(A.backBtn()); draw();
  }
  A.routes.push({ hash: "#lists", page: "lists", fn: show });
})(window);
