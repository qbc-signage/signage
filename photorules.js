/* Photo rules page (Office / Head Manager): add or remove photo types and set the minimum quantity.
   Edits the photo_rules table. Survey, install and scrap checklists all read from this table. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;
  var OWNERS = [["survey", "Survey"], ["install", "Installation"], ["scrap", "Removed (scrap)"]];
  var PERS = [["job", "Whole job (one set of photos)"], ["sign", "Each sign slot"]];
  var PARTS = [["", "(whole sign slot)"], ["sign", "Sign"], ["post", "Post"], ["foundation", "Foundation"]];
  var PDFGROUPS = [["", "(not in PDF)"], ["before", "Before"], ["during", "During"], ["after", "After"], ["size_test", "Sizes / tests"]];

  function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: label }), input); }
  function sel(options, current) {
    var s = h("select");
    options.forEach(function (o) { var op = h("option", { value: o[0], text: o[1] }); if (o[0] === current) op.selected = true; s.appendChild(op); });
    return s;
  }
  function ownerLabel(o) { var x = OWNERS.filter(function (q) { return q[0] === o; })[0]; return x ? x[1] : o; }
  function friendly(e) {
    var m = (e && e.message) || String(e);
    if (/duplicate key/.test(m)) return "This category is already used. Pick another one.";
    if (/row-level security|permission denied/i.test(m)) return "The database refused the change. The photo_rules table may need a write policy for Office users.";
    return m;
  }

  async function show() {
    A.clear();
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t(['head_manager','office'].includes(A.getMe()?.role)&&root.TeamFormControlsPreview?'Form and photo rules':'Photo rules') })); A.view.appendChild(status);
    var rows = [];
    try {
      var r = await db.from("photo_rules").select("owner_type,per,part,category,label,min_count,pdf_group,sort_order").order("owner_type").order("sort_order").range(0, 999);
      if (r.error) throw r.error; rows = r.data || [];
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(A.backBtn()); return; }
    status.textContent = "";
    if(['head_manager','office'].includes(A.getMe()?.role)&&root.TeamFormControlsPreview){
      const controls=h('div'); A.view.appendChild(controls); void root.TeamFormControlsPreview.mount(controls,rows);
      A.view.appendChild(h('h3',{text:root.SignageLanguage.t('Shared photo types and minimums')}));
    }
    A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("These rules decide which photos the survey and installation checklists ask for, and the minimum number of each. Removing a rule does not delete photos already taken.") }));
    var msg = h("div", { class: "msg" }), body = h("div");
    A.view.appendChild(msg); A.view.appendChild(body);

    function draw() {
      body.replaceChildren();
      OWNERS.forEach(function (ow) {
        var list = rows.filter(function (x) { return x.owner_type === ow[0]; }).sort(function (a, b) { return a.sort_order - b.sort_order; });
        body.appendChild(h("h3", { text: ow[1] + " (" + list.length + ")" }));
        if (!list.length) body.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("No rules.") }));
        list.forEach(function (rule) {
          var min = h("input", { type: "number", min: "0", max: "20", value: String(rule.min_count), style: "width:70px" });
          var line = h("div", { class: "card2" },
            h("b", { text: rule.label }),
            h("div", { class: "note", text: window.SignageLanguage.t("{1} | {2}{3} | order {4}",(rule.category),(rule.per === "sign" ? "each sign" + (rule.part ? ", " + rule.part : "") : "whole job"),(rule.pdf_group ? " | PDF: " + rule.pdf_group : ""),(rule.sort_order)) }),
            fld(window.SignageLanguage.t("Minimum photos"), min),
            A.btn(window.SignageLanguage.t("Save minimum"), async function () {
              var v = parseInt(min.value, 10);
              if (isNaN(v) || v < 0 || v > 20) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Minimum must be a number from 0 to 20."); return; }
              var r = await db.from("photo_rules").update({ min_count: v }).eq("category", rule.category);
              if (r.error) { msg.className = "msg bad"; msg.textContent = friendly(r.error); return; }
              rule.min_count = v; msg.className = "msg ok"; msg.textContent = window.SignageLanguage.t("Saved."); draw();
            }, "small"),
            A.btn(window.SignageLanguage.t("Remove"), async function () {
              if (!confirm(window.SignageLanguage.t("Remove the photo type '{1}' ({2})? Photos already taken stay, but the checklist will no longer ask for this photo.",(rule.label),(rule.category)))) return;
              var r = await db.from("photo_rules").delete().eq("category", rule.category);
              if (r.error) { msg.className = "msg bad"; msg.textContent = friendly(r.error); return; }
              rows = rows.filter(function (x) { return x !== rule; }); msg.className = "msg ok"; msg.textContent = window.SignageLanguage.t("Removed."); draw();
            }, "small grey"));
          body.appendChild(line);
        });
      });

      // ---- add a new rule
      var nOwner = sel(OWNERS, "install"), nPer = sel(PERS, "job"), nPart = sel(PARTS, ""), nPdf = sel(PDFGROUPS, "");
      var nLabel = h("input", { type: "text", placeholder: window.SignageLanguage.t("e.g. After: side of sign"), class: "full" });
      var nCat = h("input", { type: "text", placeholder: window.SignageLanguage.t("e.g. after_side (small letters, no spaces)"), class: "full" });
      var nMin = h("input", { type: "number", min: "0", max: "20", value: "1", style: "width:70px" });
      var nSort = h("input", { type: "number", min: "0", max: "999", value: "50", style: "width:70px" });
      function syncPart() { nPart.disabled = nPer.value !== "sign"; }
      nPer.onchange = syncPart; syncPart();
      body.appendChild(h("h3", { text: window.SignageLanguage.t("Add a photo type") }));
      body.appendChild(h("div", { class: "card2" },
        fld(window.SignageLanguage.t("Where"), nOwner), fld(window.SignageLanguage.t("Label (what people see)"), nLabel), fld(window.SignageLanguage.t("Category (short code)"), nCat),
        fld(window.SignageLanguage.t("Photos needed per"), nPer), fld(window.SignageLanguage.t("Part"), nPart), fld(window.SignageLanguage.t("PDF section"), nPdf),
        fld(window.SignageLanguage.t("Minimum photos"), nMin), fld(window.SignageLanguage.t("Order"), nSort),
        A.btn(window.SignageLanguage.t("Add"), async function () {
          var label = nLabel.value.trim(), cat = nCat.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
          var v = parseInt(nMin.value, 10), so = parseInt(nSort.value, 10);
          if (!label || !cat) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Type the label and the category first."); return; }
          if (isNaN(v) || v < 0 || v > 20) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Minimum must be a number from 0 to 20."); return; }
          if (isNaN(so) || so < 0 || so > 999) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Order must be a number from 0 to 999."); return; }
          if (rows.some(function (x) { return x.category === cat; })) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("This category is already used. Pick another one."); return; }
          var rec = { owner_type: nOwner.value, per: nPer.value, part: nPer.value === "sign" ? (nPart.value || null) : null, category: cat, label: label, min_count: v, pdf_group: nPdf.value || null, sort_order: so };
          var r = await db.from("photo_rules").insert(rec).select("owner_type,per,part,category,label,min_count,pdf_group,sort_order");
          if (r.error) { msg.className = "msg bad"; msg.textContent = friendly(r.error); return; }
          rows.push(r.data[0]); msg.className = "msg ok"; msg.textContent = window.SignageLanguage.t("Added. It shows in the checklists now."); draw();
        })));
    }
    draw();
    A.view.appendChild(A.backBtn());
  }
  A.routes.push({ hash: "#photorules", page: "photo_rules", fn: show });
})(window);
