/* Working hours page (Office / Head Manager): the hours define the work day for the reports
   and drive the outside-hours warning on the install page and in Office review. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db, SL = root.SettingsLogic;
  function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: label }), input); }
  function hourSel(cur) {
    var s = h("select");
    for (var i = 0; i < 24; i++) { var o = h("option", { value: String(i), text: SL.fmtHour(i) }); if (i === cur) o.selected = true; s.appendChild(o); }
    return s;
  }
  async function show() {
    A.clear();
    var msg = h("div", { class: "msg" });
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Working hours") }));
    A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Installation work inside this window counts for the day the window starts. Example: with 6 PM - 10 AM, work finished at 2 AM on the 10th counts for the 9th. The daily / weekly reports, closing packs and the outside-hours flags all use this. Work outside the window still goes through: the installer sees a warning and Office sees a flag in review.") }));
    var cur = await SL.load(db);
    var start = hourSel(cur.start), end = hourSel(cur.end);
    A.view.appendChild(h("div", { class: "card2" },
      fld(window.SignageLanguage.t("Work starts at"), start),
      fld(window.SignageLanguage.t("Work ends at (the next day when earlier than the start)"), end),
      A.btn(window.SignageLanguage.t("Save"), async function () {
        if (start.value === end.value) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Start and end cannot be the same hour."); return; }
        try {
          var hh = await SL.save(db, { start: Number(start.value), end: Number(end.value) });
          msg.className = "msg ok"; msg.textContent = window.SignageLanguage.t("Saved. Working hours are now {1}.",(SL.windowText(hh)));
        } catch (e) {
          var m = (e && e.message) || String(e);
          msg.className = "msg bad"; msg.textContent = /row-level security|permission denied/i.test(m) ? window.SignageLanguage.t("The database refused the change.") : m;
        }
      })));
    A.view.appendChild(msg); A.view.appendChild(A.backBtn());
  }
  A.routes.push({ hash: "#hoursettings", page: "work_hours", fn: show });
})(window);
