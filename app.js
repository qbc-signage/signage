"use strict";
(function () {
  var CFG = window.APP_CONFIG;
  var db = supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);
  var view = document.getElementById("view");
  var ME = null; // { email, name, role, team }

  // ---------- small helpers (text only, never innerHTML) ----------
  function h(tag, attrs) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "class") e.className = attrs[k];
      else if (k.slice(0, 2) === "on") e[k] = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) e.appendChild(arguments[i]);
    return e;
  }
  function clear() { view.replaceChildren(); }
  function row(label, value) { return h("div", { class: "row" }, h("span", { text: label }), h("b", { text: value })); }
  function btn(text, onclick, cls) { return h("button", { text: text, onclick: onclick, class: cls || "" }); }
  function isOffice() { return ME && (ME.role === "office" || ME.role === "head_manager"); }
  function csvCell(v) { var s = String(v == null ? "" : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }

  window.App = { db: db, h: h, clear: clear, row: row, btn: btn, view: view, routes: [],
    getMe: function () { return ME; }, isOffice: isOffice, backBtn: function () { return backBtn(); } };

  async function signOut() { await db.auth.signOut(); location.hash = ""; location.reload(); }

  // ---------- login ----------
  function showLogin() {
    clear();
    view.appendChild(h("p", { text: "Sign in with your Google account." }));
    view.appendChild(btn("Sign in with Google", function () {
      db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
    }));
  }

  // ---------- photo outbox status (home screen) ----------
  var unsubOutbox = null;
  function watchOutbox(box) {
    if (unsubOutbox) unsubOutbox();
    async function draw() {
      var items = await PhotoQueue.all();
      box.replaceChildren();
      if (!items.length) { box.style.display = "none"; return; }
      box.style.display = "";
      box.appendChild(h("b", { text: "Photos waiting to upload: " + items.length }));
      items.filter(function (it) { return it.status === "stuck"; }).forEach(function (it) {
        box.appendChild(h("div", { class: "note bad", text: it.meta.category + " (" + (it.meta.objectid || "") + "): " + it.lastError }));
        box.appendChild(btn("Retry", function () { PhotoQueue.retry(it.id); }, "small"));
        box.appendChild(btn("Delete this photo", function () { if (confirm("Delete this photo from the phone?")) PhotoQueue.discard(it.id); }, "small grey"));
      });
    }
    unsubOutbox = PhotoQueue.onChange(draw);
    draw();
  }

  // ---------- home ----------
  function showHome() {
    clear();
    view.appendChild(h("p", { text: "Signed in", class: "ok" }));
    view.appendChild(row("Name", ME.name));
    view.appendChild(row("Role", ME.role));
    view.appendChild(row("Team", ME.team || "-"));
    var outbox = h("div", { class: "card2" });
    view.appendChild(outbox);
    watchOutbox(outbox);
    if (ME.role === "survey") view.appendChild(btn("To survey", function () { location.hash = "#survey"; }));
    if (ME.role === "factory" || isOffice()) view.appendChild(btn("Factory", function () { location.hash = "#factory"; }));
    if (isOffice()) {
      view.appendChild(btn("Survey list (enter a survey on PC)", function () { location.hash = "#survey"; }, "grey"));
      view.appendChild(btn("Awaiting proposal", function () { location.hash = "#awaiting"; }));
      view.appendChild(btn("Proposals", function () { location.hash = "#proposals"; }));
      view.appendChild(btn("Import assets (Excel)", function () { location.hash = "#import"; }));
      view.appendChild(btn("Import sign catalogue (Excel)", function () { location.hash = "#importsigns"; }));
      view.appendChild(btn("Sign pictures (add / change)", function () { location.hash = "#signpics"; }, "grey"));
      view.appendChild(btn("Photo test", function () { location.hash = "#phototest"; }, "grey"));
    } else if (ME.role !== "survey" && ME.role !== "factory") {
      view.appendChild(h("p", { text: "Your work screens are coming in the next steps." }));
    }
    view.appendChild(btn("Sign out", signOut, "grey"));
  }

  // ---------- import (generic: assets and sign catalogue) ----------
  async function fetchAllRows(table, cols, orderCol) {
    var all = [], from = 0, size = 1000;
    for (;;) {
      var r = await db.from(table).select(cols).order(orderCol).range(from, from + size - 1);
      if (r.error) throw r.error;
      all = all.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return all;
  }

  var IMPORTS = {
    assets: {
      help: "Choose the Excel file (.xlsx). Existing OBJECTIDs, unknown teams and later copies of a repeated OBJECTID are skipped. Nothing is overwritten.",
      noun: "objects", idLabel: "OBJECTID", table: "assets",
      parse: function (buf) { return ImportLogic.parseWorkbook(ExcelJS, buf); },
      load: async function () {
        var res = await Promise.all([fetchAllRows("assets", "objectid", "objectid"), db.from("teams").select("code,name,type,active")]);
        if (res[1].error) throw res[1].error;
        return { ids: new Set(res[0].map(function (x) { return x.objectid; })), teams: res[1].data };
      },
      classify: function (rows, ctx) { return ImportLogic.classify(rows, ctx.ids, ctx.teams); },
      note: function (parsed) { return parsed.hasStatus ? "The Status column is ignored. New objects start as Registered." : null; },
      toRecord: function (r) { return { objectid: r.objectid, sub_category: r.sub_category, defect_type: r.defect_type, pwa_eng_app: r.pwa_eng_app, zone: r.zone, lat: r.lat, lng: r.lng, team: r.team }; },
      logId: function (r) { return r.objectid; }
    },
    catalogue: {
      help: "Choose the sign catalogue Excel file (.xlsx) with columns Ref ID, Name and Photo. Ref ID + Name together must be unique. Existing signs are skipped, never overwritten. A bad picture does not stop a sign: it is added without a picture and listed.",
      noun: "signs", idLabel: "Ref ID / Name", table: "sign_catalogue",
      parse: function (buf) { return ImportLogic.parseCatalogue(ExcelJS, buf); },
      load: async function () {
        var rows = await fetchAllRows("sign_catalogue", "code,name", "code");
        return new Set(rows.map(function (x) { return (x.code || "").toLowerCase() + "||" + (x.name || "").toLowerCase(); }));
      },
      classify: function (rows, ctx) { return ImportLogic.classifyCatalogue(rows, ctx); },
      note: function (parsed) { return parsed.hasPhoto ? "The Photo URL column is ignored. Pictures come from the Photo column." : "No Photo column found. Signs will be added without pictures."; },
      toRecord: function (r) { return { code: r.code, name: r.name, photo_data: r.photo_data }; },
      logId: function (r) { return "SIGN " + r.code; }
    }
  };

  function showImport(kind) {
    var cfg = IMPORTS[kind];
    clear();
    if (!isOffice()) { view.appendChild(h("p", { text: "Office and Head Manager only.", class: "bad" })); view.appendChild(backBtn()); return; }
    var status = h("div", { class: "msg" });
    var out = h("div");
    var file = h("input", { type: "file", accept: ".xlsx" });
    view.appendChild(h("p", { text: cfg.help }));
    view.appendChild(file);
    view.appendChild(btn("Check file", function () { check(); }));
    view.appendChild(status);
    view.appendChild(out);
    view.appendChild(backBtn());

    async function check() {
      out.replaceChildren(); status.textContent = "";
      if (!file.files[0]) { status.textContent = "Choose a file first."; status.className = "msg bad"; return; }
      try {
        status.className = "msg"; status.textContent = "Reading file...";
        var parsed = await cfg.parse(await file.files[0].arrayBuffer());
        if (parsed.error) { status.className = "msg bad"; status.textContent = parsed.error; return; }
        status.textContent = "Checking against the database...";
        var c = cfg.classify(parsed.rows, await cfg.load());
        showPreview(file.files[0].name, parsed, c);
      } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); }
    }

    function showPreview(fileName, parsed, c) {
      out.replaceChildren(); status.textContent = "";
      out.appendChild(row("Rows read", String(parsed.rows.length)));
      out.appendChild(row("Will be added", String(c.toAdd.length)));
      out.appendChild(row("Will be skipped", String(c.skipped.length)));
      var n = cfg.note(parsed);
      if (n) out.appendChild(h("p", { text: n, class: "note" }));
      if (c.warnings && c.warnings.length) {
        out.appendChild(row("Added without picture", String(c.warnings.length)));
        out.appendChild(skippedTable(c.warnings, cfg.idLabel));
      }
      if (c.skipped.length) {
        out.appendChild(skippedTable(c.skipped, cfg.idLabel));
        out.appendChild(btn("Download skipped rows (CSV)", function () { downloadSkipped(fileName, c.skipped, cfg.idLabel); }, "grey"));
      }
      if (c.toAdd.length) out.appendChild(btn("Import " + c.toAdd.length + " " + cfg.noun, function () { runImport(fileName, c); }));
      else out.appendChild(h("p", { text: "Nothing to import.", class: "bad" }));
    }

    async function runImport(fileName, c) {
      out.replaceChildren(); status.className = "msg";
      var added = [], failed = [];
      try {
        for (var i = 0; i < c.toAdd.length; i += 200) {
          var batch = c.toAdd.slice(i, i + 200);
          status.textContent = "Importing " + Math.min(i + 200, c.toAdd.length) + " of " + c.toAdd.length + "...";
          var recs = batch.map(cfg.toRecord);
          var ins = await db.from(cfg.table).insert(recs);
          if (!ins.error) { added = added.concat(batch); continue; }
          // batch failed (e.g. same item added a moment ago): retry row by row
          for (var j = 0; j < recs.length; j++) {
            var one = await db.from(cfg.table).insert(recs[j]);
            if (one.error) failed.push({ rowNo: batch[j].rowNo, objectid: cfg.logId(batch[j]), reason: "Not added: " + one.error.message });
            else added.push(batch[j]);
          }
        }
        var skipped = c.skipped.concat(failed);
        status.textContent = "Saving the import log...";
        var log = added.map(function (r) { return { file_name: fileName, row_no: r.rowNo, objectid: cfg.logId(r), result: "added", reason: r.warning || null }; })
          .concat(skipped.map(function (s) { return { file_name: fileName, row_no: s.rowNo, objectid: s.objectid || null, result: "skipped", reason: s.reason }; }));
        for (var k = 0; k < log.length; k += 500) {
          var lr = await db.from("import_log").insert(log.slice(k, k + 500));
          if (lr.error) throw new Error("Items were added but the log failed: " + lr.error.message);
        }
        status.className = "msg ok"; status.textContent = "Done.";
        out.appendChild(row("Added", String(added.length)));
        out.appendChild(row("Skipped", String(skipped.length)));
        var warned = added.filter(function (r) { return r.warning; });
        if (warned.length) {
          out.appendChild(row("Added without picture", String(warned.length)));
          out.appendChild(skippedTable(warned.map(function (r) { return { rowNo: r.rowNo, objectid: cfg.logId(r).replace(/^SIGN /, ""), reason: r.warning }; }), cfg.idLabel));
        }
        if (skipped.length) {
          out.appendChild(skippedTable(skipped, cfg.idLabel));
          out.appendChild(btn("Download skipped rows (CSV)", function () { downloadSkipped(fileName, skipped, cfg.idLabel); }, "grey"));
        }
      } catch (e) {
        status.className = "msg bad";
        status.textContent = "Stopped: " + (e.message || e) + " (" + added.length + " items were added before this error. Run Check file again to see what is left.)";
      }
    }
  }

  function skippedTable(list, idLabel) {
    var t = h("table"), head = h("tr", null, h("th", { text: "Row" }), h("th", { text: idLabel || "OBJECTID" }), h("th", { text: "Reason" }));
    t.appendChild(head);
    list.slice(0, 200).forEach(function (s) { t.appendChild(h("tr", null, h("td", { text: String(s.rowNo) }), h("td", { text: s.objectid }), h("td", { text: s.reason }))); });
    var wrap = h("div", { class: "scroll" }, t);
    if (list.length > 200) wrap.appendChild(h("p", { text: "Showing the first 200. Download the CSV for all.", class: "note" }));
    return wrap;
  }
  function downloadSkipped(fileName, list, idLabel) {
    var lines = ["Row," + csvCell(idLabel || "OBJECTID") + ",Reason"].concat(list.map(function (s) { return [s.rowNo, s.objectid, s.reason].map(csvCell).join(","); }));
    var blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv" });
    var a = h("a", { href: URL.createObjectURL(blob), download: "skipped_" + fileName.replace(/\.xlsx$/i, "") + ".csv" });
    document.body.appendChild(a); a.click(); a.remove();
  }
  // ---------- photo test (Office / Head Manager) ----------
  function showPhotoTest() {
    clear();
    if (!isOffice()) { view.appendChild(h("p", { text: "Office and Head Manager only.", class: "bad" })); view.appendChild(backBtn()); return; }
    var status = h("div", { class: "msg" }), img = h("img", { style: "max-width:100%;margin-top:12px" });
    var file = h("input", { type: "file", accept: "image/*", capture: "environment" });
    view.appendChild(h("p", { text: "Take or choose a photo. It is shrunk, saved to Google Drive, then read back." }));
    view.appendChild(file);
    view.appendChild(btn("Run photo test", async function () {
      if (!file.files[0]) { status.className = "msg bad"; status.textContent = "Choose a photo first."; return; }
      try {
        status.className = "msg"; img.removeAttribute("src");
        var t0 = Date.now();
        status.textContent = "Shrinking...";
        var blob = await Photos.compress(file.files[0]);
        status.textContent = "Shrunk to " + Math.round(blob.size / 1024) + " KB. Uploading...";
        var up = await Photos.uploadTest(db, blob, "test_" + Date.now() + ".jpg");
        status.textContent = "Saved. Reading it back...";
        img.src = await Photos.dataUrl(db, up.file_id);
        status.className = "msg ok";
        status.textContent = "Works. " + Math.round(blob.size / 1024) + " KB, " + ((Date.now() - t0) / 1000).toFixed(1) + " s in total.";
      } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); }
    }));
    view.appendChild(status); view.appendChild(img); view.appendChild(backBtn());
  }

  function backBtn() { return btn("Back", function () { location.hash = ""; }, "grey"); }

  // ---------- start ----------
  function route() {
    if (!ME) return;
    var hash = location.hash;
    for (var i = 0; i < window.App.routes.length; i++) {
      var rt = window.App.routes[i];
      if ((rt.hash && hash === rt.hash) || (rt.prefix && hash.indexOf(rt.prefix) === 0)) { rt.fn(hash); return; }
    }
    if (location.hash === "#import") showImport("assets");
    else if (location.hash === "#importsigns") showImport("catalogue");
    else if (location.hash === "#phototest") showPhotoTest();
    else showHome();
  }
  window.addEventListener("hashchange", route);

  (async function () {
    var s = await db.auth.getSession();
    if (!s.data.session) { showLogin(); return; }
    var email = (s.data.session.user.email || "").toLowerCase();
    var r = await db.from("app_users").select("name, role, team, active").eq("email", email).maybeSingle();
    clear();
    if (r.error) { view.appendChild(h("p", { text: "Error: " + r.error.message, class: "bad" })); view.appendChild(btn("Sign out", signOut, "grey")); return; }
    if (!r.data || !r.data.active) {
      view.appendChild(h("p", { text: "No access for " + email + ". Ask the system owner to add or activate your email.", class: "bad" }));
      view.appendChild(btn("Sign out", signOut, "grey")); return;
    }
    ME = { email: email, name: r.data.name, role: r.data.role, team: r.data.team };
    PhotoQueue.init(db);
    route();
  })();
})();
