/* Closing packs (Office / Head Manager, on a PC): for each Complete CM, a folder with four PDFs
   (Before, During, After, Size & Test) and all installation photos. Saved to a folder or as ZIP files. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;
  var ZIP_CMS = 10;   // CMs per ZIP file (keeps the browser memory small)

  function chunks(arr, n) { var o = []; for (var i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; }
  function pool(tasks, limit, onDone) {
    return new Promise(function (resolve) {
      var i = 0, active = 0, done = 0; if (!tasks.length) return resolve();
      function next() { while (active < limit && i < tasks.length) { active++; tasks[i++]().then(function () { return null; }, function () { return null; }).then(function () { active--; done++; onDone(done, tasks.length); if (done === tasks.length) resolve(); else next(); }); } }
      next();
    });
  }
  async function writeFile(dirHandle, parts, bytes) {
    var d = dirHandle;
    for (var i = 0; i < parts.length - 1; i++) d = await d.getDirectoryHandle(parts[i], { create: true });
    var fh = await d.getFileHandle(parts[parts.length - 1], { create: true }), w = await fh.createWritable();
    await w.write(bytes); await w.close();
  }

  async function show() {
    A.clear();
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Closing packs") })); A.view.appendChild(status);
    var jobs = [], zones = {}, rules = [], hours = await root.SettingsLogic.load(db);
    try {
      var r = await db.from("install_jobs").select("id,cm_no,objectid,team,installer_completed_at,office_completed_at,pack_downloaded_at,scrap_sign_qty,scrap_post_qty,scrap_foundation_qty").eq("status", "complete").order("office_completed_at", { ascending: false }).range(0, 999);
      if (r.error) throw r.error; jobs = r.data;
      for (var c of chunks(jobs.map(function (j) { return j.objectid; }), 150)) { var a = await db.from("assets").select("objectid,zone").in("objectid", c); if (a.error) throw a.error; a.data.forEach(function (x) { zones[x.objectid] = x.zone; }); }
      var rr = await db.from("photo_rules").select("category,label,owner_type,pdf_group,sort_order").in("owner_type", ["install", "scrap"]); if (rr.error) throw rr.error; rules = rr.data;
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(A.backBtn()); return; }
    status.textContent = window.SignageLanguage.t("{1} Complete CM(s)",(jobs.length));
    A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Each CM gets a folder named by its CM number with four PDFs (Before, During, After, Size & Test) and a Photos folder with every installation photo. Photos are read from Google Drive, so each CM takes a little while.") }));

    var chosen = {}, shown = 100, search = h("input", { type: "search", placeholder: window.SignageLanguage.t("Search CM or OBJECTID"), class: "full" });
    var teamSel = h("select"), from = h("input", { type: "date" }), to = h("input", { type: "date" }), onlyNew = h("input", { type: "checkbox" });
    teamSel.appendChild(h("option", { value: "", text: window.SignageLanguage.t("All teams") })); Object.keys(jobs.reduce(function (m, j) { m[j.team] = 1; return m; }, {})).sort().forEach(function (t) { teamSel.appendChild(h("option", { value: t, text: t })); });
    var list = h("div"), selAll = h("input", { type: "checkbox" });
    function visible() {
      var q = search.value.trim().toLowerCase();
      return jobs.filter(function (j) {
        var d = PackLogic.qatarDate(j.installer_completed_at, hours.start);
        return (!teamSel.value || j.team === teamSel.value) && (!from.value || d >= from.value) && (!to.value || d <= to.value) && (!onlyNew.checked || !j.pack_downloaded_at) && (!q || (j.cm_no + " " + j.objectid).toLowerCase().indexOf(q) >= 0);
      });
    }
    function count() { return Object.keys(chosen).length; }
    var packMap;
    var goBtns = h("div");
    function render() {
      var vis = visible(); if(packMap)packMap(vis); list.replaceChildren();
      vis.slice(0, shown).forEach(function (j) {
        var cb = h("input", { type: "checkbox" }); cb.checked = !!chosen[j.id]; cb.onchange = function () { if (cb.checked) chosen[j.id] = j; else delete chosen[j.id]; drawBtns(); };
        list.appendChild(h("div", { class: "pick", style: "cursor:default" }, cb, h("div", null, h("b", { text: window.SignageLanguage.t("CM {1}",(j.cm_no)) }), j.pack_downloaded_at ? h("span", { class: "badge", style: "background:#bbf7d0", text: window.SignageLanguage.t("pack downloaded {1}",(String(j.pack_downloaded_at).slice(0, 10))) }) : null,
          h("div", { class: "note", text: window.SignageLanguage.t("OBJECTID {1} | Zone {2} | {3} | installer completed {4}",(j.objectid),(zones[j.objectid] || "-"),(j.team),(PackLogic.qatarDate(j.installer_completed_at, hours.start) || "-")) }))));
      });
      if (vis.length > shown) list.appendChild(A.btn(window.SignageLanguage.t("Show more ({1} left)",(vis.length - shown)), function () { shown += 100; render(); }, "grey"));
      if (!vis.length) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Nothing to show.") }));
      selAll.checked = vis.length > 0 && vis.every(function (j) { return chosen[j.id]; });
      drawBtns();
    }
    selAll.onchange = function () { visible().forEach(function (j) { if (selAll.checked) chosen[j.id] = j; else delete chosen[j.id]; }); render(); };
    [teamSel, from, to, onlyNew].forEach(function (x) { x.onchange = function () { shown = 100; render(); }; }); search.oninput = function () { shown = 100; render(); };

    // ---- layout + output
    var layout = "by_cm";
    var l1 = h("input", { type: "radio", name: "layout", checked: "checked" }), l2 = h("input", { type: "radio", name: "layout" });
    l1.onchange = function () { layout = "by_cm"; }; l2.onchange = function () { layout = "by_date"; };
    var out = h("div", { class: "msg" }), progress = h("div", { class: "note" }), cancelBtn = null, cancelled = false, running = false;

    async function markDownloaded(list2) {
      var cms = list2.map(function (j) { return j.cm_no; }), when = new Date().toISOString();
      for (var c of chunks(cms, 50)) { var u = await db.from("install_jobs").update({ pack_downloaded_at: when }).in("cm_no", c); if (u.error) throw u.error; }
      list2.forEach(function (j) { j.pack_downloaded_at = when; });
    }
    async function run(mode) {
      if (running) return;
      var sel = Object.keys(chosen).map(function (k) { return chosen[k]; }).sort(function (a, b) { return String(a.cm_no) < String(b.cm_no) ? -1 : 1; });
      if (!sel.length) { out.className = "msg bad"; out.textContent = window.SignageLanguage.t("Tick at least one CM."); return; }
      var dir = null;
      if (mode === "folder") { try { dir = await root.showDirectoryPicker({ mode: "readwrite" }); } catch (e) { return; } }   // must be the first step (browser rule)
      running = true; cancelled = false; out.className = "msg"; out.replaceChildren(); var fails = [], okList = [], zipJobs = [], zip = null, part = 0;
      if (cancelBtn) cancelBtn.remove(); cancelBtn = A.btn(window.SignageLanguage.t("Cancel"), function () { cancelled = true; progress.textContent = window.SignageLanguage.t("Cancelling after the current CM..."); }, "grey"); goBtns.appendChild(cancelBtn);
      async function flushZip() {
        if (!zip || !zipJobs.length) return; part++;
        progress.textContent = window.SignageLanguage.t("Building ZIP file {1}...",(part));
        var blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
        var name = "Closing packs " + (PackLogic.qatarDate(new Date().toISOString(), hours.start)) + " part " + part + ".zip";
        var a = h("a", { href: URL.createObjectURL(blob), download: name }); document.body.appendChild(a); a.click(); a.remove();
        var batch = zipJobs.slice(), line = h("div", { class: "card2" }, h("b", { text: name }), h("p", { class: "note", text: window.SignageLanguage.t("{1} CM(s): {2}",(batch.length),(batch.map(function (j) { return j.cm_no; }).join(", "))) }));
        line.appendChild(A.btn(window.SignageLanguage.t("Yes, I saved this file: mark these CMs as downloaded"), async function (ev) { try { await markDownloaded(batch); ev.target.disabled = true; ev.target.textContent = window.SignageLanguage.t("Marked as downloaded"); render(); } catch (e) { out.className = "msg bad"; out.textContent = window.SignageLanguage.t("Not marked: {1}",(e.message || e)); } }, "small"));
        out.appendChild(line); zip = null; zipJobs = [];
      }
      try {
        for (var i = 0; i < sel.length && !cancelled; i++) {
          var j = sel[i]; progress.textContent = window.SignageLanguage.t("CM {1} ({2} of {3}): reading the photo list...",(j.cm_no),(i + 1),(sel.length));
          try {
            var pr = await db.from("photos").select("id,category,sign_no,owner_type,drive_file_id,taken_at,imported_from_phone,created_at").eq("owner_id", j.id).is("removed_at", null);
            if (pr.error) { if (/permission denied/i.test(pr.error.message || "")) throw new Error("Your sign-in expired. Sign in again and retry."); throw pr.error; }
            if (!pr.data.length) throw new Error("no photos (they may have been removed in a clean-up)");
            var ordered = PackLogic.orderPhotos(rules, pr.data), bad = 0, authBad = 0;
            await pool(ordered.map(function (x) { return function () { return Photos.dataUrl(db, x.p.drive_file_id).then(function (u) { x.bytes = PackLogic.dataUrlToBytes(u); }, function (e) { if (e && e.auth) authBad++; else bad++; }); }; }), 3,
              function (d, n) { progress.textContent = window.SignageLanguage.t("CM {1} ({2} of {3}): photos {4} of {5}...",(j.cm_no),(i + 1),(sel.length),(d),(n)); });
            if (authBad) throw new Error("Your sign-in expired. Sign in again and retry.");
            if (bad) throw new Error(bad + " photo(s) could not be loaded from Drive. Try again.");
            progress.textContent = window.SignageLanguage.t("CM {1}: building the PDFs...",(j.cm_no));
            var files = await PackLogic.buildCmFiles(root.PDFLib, j, { zone: zones[j.objectid] }, ordered, layout, hours.start);
            if (mode === "folder") { for (var f of files) await writeFile(dir, f.path, f.bytes); await markDownloaded([j]); okList.push(j); }
            else { if (!zip) zip = new root.JSZip(); files.forEach(function (f) { zip.file(f.path.join("/"), f.bytes, { binary: true, compression: "STORE" }); }); zipJobs.push(j); okList.push(j); if (zipJobs.length >= ZIP_CMS) await flushZip(); }
          } catch (e) { fails.push(window.SignageLanguage.t("CM {1}: {2}",(j.cm_no),(e.message || e))); }
        }
        if (mode === "zip") await flushZip();
      } catch (e) { fails.push(window.SignageLanguage.t("Stopped: {1}",(e.message || e))); }
      running = false; if (cancelBtn) { cancelBtn.remove(); cancelBtn = null; }
      progress.textContent = "";
      var head = h("div", { class: fails.length ? "bad" : "ok", text: window.SignageLanguage.t("{1} CM(s) built{2}, {3} problem(s).{4}",(okList.length),(cancelled ? " (cancelled)" : ""),(fails.length),(mode === "zip" && okList.length ? " Check each ZIP is saved, then press its button to mark it as downloaded." : "")) });
      out.insertBefore(head, out.firstChild); fails.forEach(function (x) { out.appendChild(h("div", { class: "bad", text: x })); });
      render();
    }
    function drawBtns() {
      goBtns.replaceChildren();
      var n = count();
      if (root.showDirectoryPicker) goBtns.appendChild(A.btn(window.SignageLanguage.t("Save {1} CM(s) to a folder",(n)), function () { run("folder"); }));
      goBtns.appendChild(A.btn(window.SignageLanguage.t("Download {1} CM(s) as ZIP file(s)",(n)), function () { run("zip"); }, root.showDirectoryPicker ? "grey" : ""));
      if (cancelBtn) goBtns.appendChild(cancelBtn);
    }

    A.view.appendChild(search); A.view.appendChild(teamSel);
    A.view.appendChild(h("label", { class: "fld" }, h("span", { text: window.SignageLanguage.t("Installer completed from") }), from)); A.view.appendChild(h("label", { class: "fld" }, h("span", { text: window.SignageLanguage.t("to") }), to));
    A.view.appendChild(h("label", { style: "display:block;margin-top:8px" }, onlyNew, h("span", { text: window.SignageLanguage.t(" Only CMs whose pack was not downloaded yet") })));
    A.view.appendChild(h("label", { style: "display:block;margin-top:8px" }, selAll, h("span", { text: window.SignageLanguage.t(" Select all shown") })));
    packMap=A.workMaps?.recordList(A.view,"Completed installation locations",jobs,j=>({title:j.cm_no,stage:"Complete",href:A.pages.canSee("review")?"#review/"+encodeURIComponent(j.cm_no):null}));
    A.view.appendChild(list);
    A.view.appendChild(h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("How to arrange the folders") }),
      h("label", { style: "display:block;margin-top:6px" }, l1, h("span", { text: window.SignageLanguage.t(" One folder per CM number") })),
      h("label", { style: "display:block;margin-top:6px" }, l2, h("span", { text: window.SignageLanguage.t(" By date (installer completed), then a folder per CM number") })),
      h("p", { class: "note", text: window.SignageLanguage.t("Large batches: use \"Save to a folder\" (Chrome or Edge on a PC); it writes the files one CM at a time. ZIP files hold 10 CMs each.") })));
    A.view.appendChild(goBtns); A.view.appendChild(progress); A.view.appendChild(out); A.view.appendChild(A.backBtn());
    render();
  }
  A.routes.push({ hash: "#packs", page: "packs", fn: show });
})(window);
