/* Daily / weekly PowerPoint report (Office / Head Manager, on a PC): the ZF-091 deck as a .pptx file.
   Cover, Summary, Works Summary list, then one before/after slide per job. Photos are read from Google Drive. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;

  function chunks(arr, n) { var o = []; for (var i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; }
  function pool(tasks, limit, onDone) {
    return new Promise(function (resolve) {
      var i = 0, active = 0, done = 0; if (!tasks.length) return resolve();
      function next() { while (active < limit && i < tasks.length) { active++; tasks[i++]().then(function () { return null; }, function () { return null; }).then(function () { active--; done++; onDone(done, tasks.length); if (done === tasks.length) resolve(); else next(); }); } }
      next();
    });
  }

  async function show() {
    A.clear();
    var status = h("div", { class: "msg" });
    var hours = await root.SettingsLogic.load(db);   // the working-hours window defines the work day
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Daily / weekly report (PowerPoint)") }));
    A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Builds the signage progress report as a PowerPoint file, in the same layout as the ZF-091 deck: cover, summary totals, works list, then one slide per job with the before and after photos. Use this on a PC (Chrome or Edge); the file downloads at the end. Photos are read from Google Drive, so each job takes a little while.") }));

    // ---- controls
    var today = ReportLogic.qatarToday(hours.start), wk = ReportLogic.weekSunSat(today);
    var rDaily = h("input", { type: "radio", name: "rkind", checked: "checked" }), rWeekly = h("input", { type: "radio", name: "rkind" });
    var day = h("input", { type: "date", class: "full", value: today });
    var wFrom = h("input", { type: "date", class: "full", value: wk.from }), wTo = h("input", { type: "date", class: "full", value: wk.to });
    var weeklyBox = h("div", { style: "display:none" },
      h("label", { class: "fld" }, h("span", { text: window.SignageLanguage.t("From (Sunday)") }), wFrom),
      h("label", { class: "fld" }, h("span", { text: window.SignageLanguage.t("To (Saturday)") }), wTo));
    var dailyBox = h("label", { class: "fld" }, h("span", { text: window.SignageLanguage.t("Report day") }), day);
    function kind() { return rWeekly.checked ? "weekly" : "daily"; }
    function drawBoxes() { dailyBox.style.display = kind() === "daily" ? "" : "none"; weeklyBox.style.display = kind() === "weekly" ? "" : "none"; }
    rDaily.onchange = drawBoxes; rWeekly.onchange = drawBoxes;
    A.view.appendChild(h("div", { class: "card2" },
      h("label", { style: "display:block;margin-top:6px" }, rDaily, h("span", { text: window.SignageLanguage.t(" Daily report (one day, defaults to today)") })),
      h("label", { style: "display:block;margin-top:6px" }, rWeekly, h("span", { text: window.SignageLanguage.t(" Weekly report (Sunday to Saturday, or pick any dates)") }))));
    A.view.appendChild(dailyBox); A.view.appendChild(weeklyBox);
    drawBoxes();

    var out = h("div", { class: "msg" }), progress = h("div", { class: "note" }), cancelBtn = null, cancelled = false, running = false;
    var go = A.btn(window.SignageLanguage.t("Build the PowerPoint report"), async function () {
      if (running) return;
      var k = kind(), from = k === "daily" ? day.value : wFrom.value, to = k === "daily" ? day.value : wTo.value;
      if (!from || !to) { out.className = "msg bad"; out.textContent = window.SignageLanguage.t("Pick the date(s) first."); return; }
      if (to < from) { out.className = "msg bad"; out.textContent = window.SignageLanguage.t("The end date is before the start date."); return; }
      running = true; cancelled = false; out.className = "msg"; out.replaceChildren(); progress.textContent = window.SignageLanguage.t("Loading the jobs...");
      if (cancelBtn) cancelBtn.remove(); cancelBtn = A.btn(window.SignageLanguage.t("Cancel"), function () { cancelled = true; progress.textContent = window.SignageLanguage.t("Cancelling..."); }, "grey"); A.view.insertBefore(cancelBtn, progress);
      try {
        // all jobs the installer ever finished (the report and the to-date totals both come from these)
        var jobs = [], off = 0;
        for (;;) {
          var r = await db.from("install_jobs").select("id,cm_no,objectid,team,status,installer_completed_at").not("installer_completed_at", "is", null).order("cm_no").range(off, off + 999);
          if (r.error) throw r.error; jobs = jobs.concat(r.data); if (r.data.length < 1000) break; off += 1000;
        }
        var assetsById = {};
        for (var c of chunks(jobs.map(function (j) { return j.objectid; }), 150)) {
          if (cancelled) throw new Error("Cancelled.");
          var a = await db.from("assets").select("objectid,sub_category,zone,pwa_eng_app,lat,lng").in("objectid", c);
          if (a.error) throw a.error; a.data.forEach(function (x) { assetsById[x.objectid] = x; });
        }
        var rr = await db.from("photo_rules").select("category,label,owner_type,pdf_group,sort_order").in("owner_type", ["install"]); if (rr.error) throw rr.error;

        // PWA ENG column: the engineer who approved each work's proposal (latest approval wins)
        var approvedBy = {};
        for (var c of chunks(jobs.map(function (j) { return j.objectid; }), 150)) {
          if (cancelled) throw new Error("Cancelled.");
          var ap = await db.from("proposals").select("objectid,approved_by,approved_at").in("objectid", c).eq("status", "approved");
          if (ap.error) throw ap.error;
          ap.data.forEach(function (p) {
            if (!p.approved_by) return;
            if (!approvedBy[p.objectid] || String(p.approved_at) > approvedBy[p.objectid].at) approvedBy[p.objectid] = { name: p.approved_by, at: String(p.approved_at) };
          });
        }
        var approvedNames = {}; Object.keys(approvedBy).forEach(function (k) { approvedNames[k] = approvedBy[k].name; });

        var sel = ReportLogic.selectJobs(jobs, from, to);
        if (!sel.length) {
          progress.textContent = "";
          out.className = "msg bad"; out.textContent = window.SignageLanguage.t("No work has an installer completion date in this period, so there is nothing to report."); running = false; cancelBtn.remove(); cancelBtn = null; return;
        }
        // photos only for the jobs in the report
        var photosByJob = {};
        for (var ids of chunks(sel.map(function (j) { return j.id; }), 100)) {
          if (cancelled) throw new Error("Cancelled.");
          var p = await db.from("photos").select("id,category,sign_no,owner_id,drive_file_id,taken_at,created_at").in("owner_id", ids).is("removed_at", null);
          if (p.error) throw p.error;
          p.data.forEach(function (x) { (photosByJob[x.owner_id] = photosByJob[x.owner_id] || []).push(x); });
        }

        var model = ReportLogic.buildModel({ kind: k, from: from, to: to, jobs: jobs, assetsById: assetsById, rules: rr.data, photosByJob: photosByJob, approvedBy: approvedNames, workStart: hours.start });

        // read the two photos per job from Drive (3 at a time, like the closing packs)
        var imageData = {}, wanted = [];
        if (root.COVER_BG) imageData.__cover = root.COVER_BG;
        model.jobs.forEach(function (x) { if (x.beforeId) wanted.push(x.beforeId); if (x.afterId) wanted.push(x.afterId); });
        wanted = wanted.filter(function (v, i) { return wanted.indexOf(v) === i; });
        var fails = 0;
        await pool(wanted.map(function (id) { return function () {
          if (cancelled) return Promise.resolve();
          return Photos.dataUrl(db, id).then(function (u) { imageData[id] = u; }, function () { fails++; });
        }; }), 3, function (d, n) { progress.textContent = window.SignageLanguage.t("Reading the photos from Drive: {1} of {2}...",(d),(n)); });
        if (cancelled) throw new Error("Cancelled.");

        progress.textContent = window.SignageLanguage.t("Building the PowerPoint file...");
        var pptx = ReportLogic.buildPptx(root.PptxGenJS, model, imageData);
        var name = ReportLogic.fileName(model, from, to);
        var data = await pptx.write({ outputType: "arraybuffer" });
        var blob = new Blob([data], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
        var a2 = h("a", { href: URL.createObjectURL(blob), download: name }); document.body.appendChild(a2); a2.click();
        setTimeout(function () { URL.revokeObjectURL(a2.href); a2.remove(); }, 10000);
        progress.textContent = "";
        out.className = "msg ok";
        out.textContent = window.SignageLanguage.t("Done: {1} ({2} job(s), {3} slides). Check your downloads.{4}",(name),(model.jobs.length),(3 + Math.max(1, Math.ceil(model.jobs.length / 14)) + model.jobs.length),(fails ? " " + fails + " photo(s) could not be read from Drive; their boxes are marked in the file." : ""));
      } catch (e) {
        progress.textContent = ""; out.className = "msg bad"; out.textContent = (e && e.message === "Cancelled.") ? window.SignageLanguage.t("Cancelled. Nothing was downloaded.") : window.SignageLanguage.t("Error: {1}",(e.message || e));
      }
      running = false; if (cancelBtn) { cancelBtn.remove(); cancelBtn = null; }
    });
    A.view.appendChild(go); A.view.appendChild(progress); A.view.appendChild(out); A.view.appendChild(A.backBtn());
  }
  A.routes.push({ hash: "#reports", page: "reports", fn: show });
})(window);
