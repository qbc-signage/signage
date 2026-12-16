/* Photo clean-up (Office / Head Manager): remove the photos of closed CMs from Drive after 60 days,
   but only when the closing pack was downloaded. Photos go to the Drive trash (Google empties it after 30 days). */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;
  var DAYS = 60;
  async function show() {
    A.clear();
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Photo clean-up") })); A.view.appendChild(status);
    A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("A CM can be cleaned {1} days after Office marked it Complete, and only after its closing pack was downloaded. Photos move to the Drive trash; Google empties the trash after 30 days, and that frees the space.",(DAYS)) }));
    var cutoff = new Date(Date.now() - DAYS * 86400000).toISOString(), jobs = [], photos = {};
    try {
      var r = await db.from("install_jobs").select("cm_no,office_completed_at,pack_downloaded_at").eq("status", "complete").lte("office_completed_at", cutoff).not("pack_downloaded_at", "is", null).order("office_completed_at").range(0, 999);
      if (r.error) throw r.error; jobs = r.data;
      for (var i = 0; i < jobs.length; i += 100) {
        var cms = jobs.slice(i, i + 100).map(function (j) { return j.cm_no; });
        // soft-deleted photos (removed_at set) still hold Drive bytes, so they are counted and cleaned too
        var p = await db.from("photos").select("cm_no").in("cm_no", cms).in("owner_type", ["install", "scrap"]);
        if (p.error) throw p.error; p.data.forEach(function (x) { photos[x.cm_no] = (photos[x.cm_no] || 0) + 1; });
      }
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(A.backBtn()); return; }
    status.textContent = "";
    var todo = jobs.filter(function (j) { return photos[j.cm_no]; }), total = todo.reduce(function (s, j) { return s + photos[j.cm_no]; }, 0);
    var out = h("div", { class: "msg" });
    A.view.appendChild(h("div", { class: "card2" }, A.row(window.SignageLanguage.t("CMs ready for clean-up"), String(todo.length)), A.row(window.SignageLanguage.t("Photos to remove"), String(total))));
    todo.slice(0, 50).forEach(function (j) { A.view.appendChild(h("div", { class: "note", text: window.SignageLanguage.t("CM {1}: {2} photo(s), completed {3}",(j.cm_no),(photos[j.cm_no]),(String(j.office_completed_at).slice(0, 10))) })); });
    if (todo.length > 50) A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("... and {1} more.",(todo.length - 50)) }));
    if (todo.length) A.view.appendChild(A.btn(window.SignageLanguage.t("Remove {1} photo(s) of {2} CM(s) from Drive",(total),(todo.length)), function () {
      var box = h("div", { class: "modal" }), inner = h("div", { class: "modal-in" }, h("h3", { text: window.SignageLanguage.t("Confirm") }), h("p", { text: window.SignageLanguage.t("Move {1} photo(s) of {2} CM(s) to the Drive trash? The closing packs were downloaded. This frees Drive space after Google empties the trash.",(total),(todo.length)) }));
      inner.appendChild(A.btn(window.SignageLanguage.t("Confirm: remove {1} photo(s)",(total)), async function () {
        box.remove(); var ok = 0, fail = [];
        for (var i = 0; i < todo.length; i++) {
          out.className = "msg"; out.textContent = window.SignageLanguage.t("Cleaning {1} of {2}...",(i + 1),(todo.length));
          try { var res = await Photos.deleteCm(db, todo[i].cm_no); ok += res.trashed || 0; if (res.failed) fail.push(window.SignageLanguage.t("CM {1}: {2} photo(s) not removed",(todo[i].cm_no),(res.failed))); }
          catch (e) { fail.push(window.SignageLanguage.t("CM {1}: {2}",(todo[i].cm_no),(e.message || e))); }
        }
        out.className = fail.length ? "msg bad" : "msg ok"; out.replaceChildren(); out.appendChild(h("div", { text: window.SignageLanguage.t("{1} photo(s) moved to the Drive trash. {2} problem(s).",(ok),(fail.length)) })); fail.forEach(function (f) { out.appendChild(h("div", { text: f })); });
      })); inner.appendChild(A.btn(window.SignageLanguage.t("Cancel"), function () { box.remove(); }, "grey")); box.appendChild(inner); document.body.appendChild(box);
    }));
    A.view.appendChild(out); A.view.appendChild(A.backBtn());
  }
  A.routes.push({ hash: "#cleanup", page: "cleanup", fn: show });
})(window);
