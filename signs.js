/* Sign catalogue: cached on the phone, searchable picker, Office page to fix pictures. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h;
  var TTL = 12 * 3600 * 1000;
  var CATALOGUE_SCHEMA = 2;

  async function fetchAll(db) {
    var all = [], from = 0, size = 200;
    for (;;) {
      var r = await db.from("sign_catalogue").select("id,code,name,shape,photo_data").order("code").order("name").range(from, from + size - 1);
      if (r.error) throw r.error;
      all = all.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return all;
  }

  var Signs = {
    // Returns the catalogue; uses the phone copy when fresh or when offline.
    load: async function (db, force) {
      var cached = null;
      try { cached = await Store.kvGet("catalogue"); } catch (e) { /* ignore */ }
      if (cached && cached.schema === CATALOGUE_SCHEMA && !force && Date.now() - cached.at < TTL) return cached.rows;
      try {
        var rows = await fetchAll(db);
        try { await Store.kvSet("catalogue", { at: Date.now(), rows: rows, schema: CATALOGUE_SCHEMA }); } catch (e) { /* ignore */ }
        return rows;
      } catch (e) {
        if (cached) return cached.rows;
        throw e;
      }
    },
    sizeMode: function (sign) {
      return !sign || sign.code === "UNKNOWN" ? "none" : sign.shape === "rectangle/square" ? "custom" : "standard";
    },
    sizeText: function (sign, row) {
      var mode = Signs.sizeMode(sign);
      if (mode === "custom" && row.sign_size_l_mm > 0 && row.sign_size_w_mm > 0) return " size " + row.sign_size_l_mm + "x" + row.sign_size_w_mm;
      return mode === "standard" && row.sign_size_mm > 0 ? " size " + row.sign_size_mm : "";
    },
    invalidate: function () { return Store.kvDel("catalogue"); },
    byId: function (rows) { var m = {}; rows.forEach(function (s) { m[s.id] = s; }); return m; },

    thumb: function (s, size) {
      if (s && s.photo_data) return h("img", { src: s.photo_data, loading: "lazy", class: "thumb", style: "width:" + (size || 64) + "px" });
      return h("div", { class: "thumb none", text: "no picture", style: "width:" + (size || 64) + "px" });
    },

    // Searchable list in a full-screen box. onPick(sign) is called when one is tapped.
    pick: function (rows, onPick) {
      var box = h("div", { class: "modal" });
      var inner = h("div", { class: "modal-in" });
      var search = h("input", { type: "search", placeholder: "Search code or name", class: "full" });
      var list = h("div");
      var LIMIT = 60;
      function render() {
        var q = search.value.trim().toLowerCase();
        var res = rows.filter(function (s) { return !q || (s.code + " " + s.name).toLowerCase().indexOf(q) >= 0; });
        list.replaceChildren();
        res.slice(0, LIMIT).forEach(function (s) {
          var item = h("div", { class: "pick" }, Signs.thumb(s, 56),
            h("div", null, h("b", { text: s.code }), h("div", { text: s.name })));
          item.onclick = function () { box.remove(); onPick(s); };
          list.appendChild(item);
        });
        if (res.length > LIMIT) list.appendChild(h("p", { class: "note", text: "Showing " + LIMIT + " of " + res.length + ". Type more to narrow." }));
        if (!res.length) list.appendChild(h("p", { class: "note", text: "No sign found." }));
      }
      search.oninput = render;
      inner.appendChild(search); inner.appendChild(list);
      inner.appendChild(A.btn("Close", function () { box.remove(); }, "grey"));
      box.appendChild(inner); document.body.appendChild(box);
      render(); search.focus();
    },

    // Shrink a picture to a small data:image text (200 px wide) that fits the database rule.
    shrinkToDataUrl: async function (file) {
      var bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      var scale = Math.min(1, 200 / bmp.width);
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      var q = 0.85, url = c.toDataURL("image/webp", q);
      if (url.indexOf("data:image/webp") !== 0) { url = c.toDataURL("image/jpeg", q); }
      while (url.length > 30000 && q > 0.3) { q -= 0.1; url = c.toDataURL(url.indexOf("data:image/webp") === 0 ? "image/webp" : "image/jpeg", q); }
      if (url.length > 30000) throw new Error("Picture is too complex to shrink enough. Use a simpler picture.");
      return url;
    }
  };
  root.Signs = Signs;

  // ---------- Office page: add or change sign pictures ----------
  A.routes.push({ hash: "#signpics", page: "sign_pics", fn: function () {
    var db = A.db; A.clear();
    if (!A.isOffice()) { A.view.appendChild(h("p", { text: "Office and Head Manager only.", class: "bad" })); A.view.appendChild(A.backBtn()); return; }
    var status = h("div", { class: "msg" });
    var onlyMissing = h("input", { type: "checkbox", checked: "checked" });
    var search = h("input", { type: "search", placeholder: "Search code or name", class: "full" });
    var list = h("div"), rows = [];
    A.view.appendChild(h("p", { text: "Add or change a sign picture. Choose a picture file; it is shrunk automatically." }));
    A.view.appendChild(h("label", null, onlyMissing, h("span", { text: " Show only signs without a picture" })));
    A.view.appendChild(search); A.view.appendChild(status); A.view.appendChild(list); A.view.appendChild(A.backBtn());

    function render() {
      var q = search.value.trim().toLowerCase();
      var res = rows.filter(function (s) { return (!onlyMissing.checked || !s.photo_data) && (!q || (s.code + " " + s.name).toLowerCase().indexOf(q) >= 0); });
      list.replaceChildren();
      res.slice(0, 40).forEach(function (s) {
        var file = h("input", { type: "file", accept: "image/*" });
        file.onchange = async function () {
          if (!file.files[0]) return;
          try {
            status.className = "msg"; status.textContent = "Saving picture for " + s.code + "...";
            var url = await Signs.shrinkToDataUrl(file.files[0]);
            var r = await db.from("sign_catalogue").update({ photo_data: url }).eq("id", s.id);
            if (r.error) throw r.error;
            s.photo_data = url; await Signs.invalidate();
            status.className = "msg ok"; status.textContent = "Saved picture for " + s.code + ".";
            render();
          } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); }
        };
        list.appendChild(h("div", { class: "pick" }, Signs.thumb(s, 56), h("div", null, h("b", { text: s.code }), h("div", { text: s.name }), file)));
      });
      if (res.length > 40) list.appendChild(h("p", { class: "note", text: "Showing 40 of " + res.length + ". Search to narrow." }));
      if (!res.length) list.appendChild(h("p", { class: "note", text: "Nothing to show." }));
    }
    search.oninput = render; onlyMissing.onchange = render;
    status.textContent = "Loading signs...";
    Signs.load(db, true).then(function (r) { rows = r; status.textContent = ""; render(); })
      .catch(function (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); });
  } });

  // ---------- Office page: add / edit / remove signs ----------
  var SHAPES = ["rectangle/square", "triangle", "circle", "octagon", "diamond", "pictogram"];
  A.routes.push({ hash: "#signs", page: "sign_admin", fn: function () {
    var db = A.db; A.clear();
    if (!A.isOffice()) { A.view.appendChild(h("p", { text: "Office and Head Manager only.", class: "bad" })); A.view.appendChild(A.backBtn()); return; }
    var status = h("div", { class: "msg" });
    var search = h("input", { type: "search", placeholder: "Search code or name", class: "full" });
    var list = h("div"), rows = [];
    function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: label }), input); }
    function shapeSel(cur) {
      var s = h("select"); s.appendChild(h("option", { value: "", text: "-- shape --" }));
      SHAPES.forEach(function (v) { var o = h("option", { value: v, text: v }); if (v === cur) o.selected = true; s.appendChild(o); });
      return s;
    }
    function signForm(sign, onSaved) {
      var codeIn = h("input", { type: "text" }); codeIn.value = sign ? sign.code : "";
      var nameIn = h("input", { type: "text" }); nameIn.value = sign ? sign.name : "";
      var sh = shapeSel(sign && sign.shape);
      var file = h("input", { type: "file", accept: "image/*" });
      var msg = h("div", { class: "msg" });
      var box = h("div", { class: "card2" }, h("b", { text: sign ? "Edit " + sign.code : "Add a sign" }),
        fld("Code", codeIn), fld("Name", nameIn), fld("Shape", sh), fld("Picture (optional)", file), msg,
        A.btn(sign ? "Save changes" : "Add sign", async function () {
          msg.className = "msg"; msg.textContent = "Saving...";
          try {
            var code = codeIn.value.trim(), name = nameIn.value.trim();
            if (!code) throw new Error("Code is required.");
            if (!name) throw new Error("Name is required.");
            if (code.toUpperCase() === "UNKNOWN") throw new Error("Unknown sign is a reserved survey option.");
            var patch = { code: code, name: name, shape: sh.value || null };
            if (file.files[0]) patch.photo_data = await Signs.shrinkToDataUrl(file.files[0]);
            var r = sign ? await db.from("sign_catalogue").update(patch).eq("id", sign.id)
                         : await db.from("sign_catalogue").insert(patch);
            if (r.error) throw r.error;
            await Signs.invalidate(); msg.className = "msg ok"; msg.textContent = "Saved.";
            onSaved();
          } catch (e) { msg.className = "msg bad"; msg.textContent = /duplicate key/.test((e && e.message) || "") ? "This code is already used." : "Error: " + (e.message || e); }
        }, "small"));
      return box;
    }
    async function useCount(s) {
      var counts = await Promise.all([
        db.from("survey_signs").select("*", { count: "exact", head: true }).eq("sign_id", s.id),
        db.from("proposal_signs").select("*", { count: "exact", head: true }).or("sign_id.eq." + s.id + ",plate_sign_ids.cs.{" + s.id + "}"),
        db.from("factory_items").select("*", { count: "exact", head: true }).eq("sign_id", s.id)]);
      counts.forEach(function (r) { if (r.error) throw r.error; if (r.count == null) throw new Error("Could not verify sign usage."); });
      return counts.reduce(function (n, r) { return n + r.count; }, 0);
    }
    async function removeSign(s) {
      status.className = "msg"; status.textContent = "Checking where " + s.code + " is used...";
      try {
        var used = await useCount(s);
        function showUsed(n) {
          status.className = "msg bad";
          status.textContent = s.code + " is used in " + n + " record(s), including uses as a plate, and cannot be removed.";
        }
        if (used > 0) { showUsed(used); return; }
        if (!confirm("Remove " + s.code + " - " + s.name + " from the catalogue?")) { status.textContent = ""; return; }
        var r = await db.from("sign_catalogue").delete().eq("id", s.id).select("id");
        if (r.error && r.error.code === "23503") {
          var currentUses = await useCount(s);
          if (currentUses > 0) { showUsed(currentUses); return; }
          throw new Error("This sign is in use and cannot be removed.");
        }
        if (r.error) throw r.error;
        if (!r.data || !r.data.length) throw new Error("Removal was not confirmed. Reload the catalogue and check.");
        await Signs.invalidate(); status.className = "msg ok"; status.textContent = "Removed " + s.code + ".";
        rows = rows.filter(function (x) { return x.id !== s.id; }); render();
      } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); }
    }
    function render() {
      var q = search.value.trim().toLowerCase();
      var res = rows.filter(function (s) { return !q || (s.code + " " + s.name).toLowerCase().indexOf(q) >= 0; });
      list.replaceChildren();
      res.slice(0, 40).forEach(function (s) {
        var card = h("div", { class: "card2" });
        card.appendChild(h("div", { class: "pick", style: "cursor:default" }, Signs.thumb(s, 56),
          h("div", { style: "flex:1" }, h("b", { text: s.code }), h("div", { text: s.name }), h("div", { class: "note", text: s.shape || "no shape recorded" }))));
        var editBtn = h("button", { text: "Edit", class: "small", onclick: function () {
          if (card.querySelector(".editform")) { card.querySelector(".editform").remove(); return; }
          var f = h("div", { class: "editform" }, signForm(s, function () { Signs.load(db, true).then(function (r) { rows = r; render(); }); }));
          card.appendChild(f);
        } });
        var delBtn = h("button", { text: "Remove", class: "small grey", onclick: function () { removeSign(s); } });
        if (s.code !== "UNKNOWN") card.appendChild(h("div", null, editBtn, delBtn));
        list.appendChild(card);
      });
      if (res.length > 40) list.appendChild(h("p", { class: "note", text: "Showing 40 of " + res.length + ". Search to narrow." }));
      if (!res.length) list.appendChild(h("p", { class: "note", text: "Nothing to show." }));
    }
    search.oninput = render;
    A.view.appendChild(h("p", { text: "Add, edit or remove catalogue signs. A sign that is used in a survey, proposal or factory item cannot be removed; edit it instead." }));
    function addBtn() { return A.btn("Add a new sign", function () { addBox.replaceChildren(signForm(null, function () { Signs.load(db, true).then(function (r) { rows = r; render(); }); addBox.replaceChildren(); addBox.appendChild(addBtn()); })); }, "grey"); }
    var addBox = h("div"); A.view.appendChild(addBox);
    addBox.appendChild(addBtn());
    A.view.appendChild(search); A.view.appendChild(status); A.view.appendChild(list); A.view.appendChild(A.backBtn());
    status.textContent = "Loading signs...";
    Signs.load(db, true).then(function (r) { rows = r; status.textContent = ""; render(); })
      .catch(function (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); });
  } });
})(window);
