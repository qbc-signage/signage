/* Sign catalogue: cached on the phone, searchable picker, Office page to fix pictures. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h;
  var TTL = 12 * 3600 * 1000;

  async function fetchAll(db) {
    var all = [], from = 0, size = 200;
    for (;;) {
      var r = await db.from("sign_catalogue").select("id,code,name,photo_data").order("code").order("name").range(from, from + size - 1);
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
      if (cached && !force && Date.now() - cached.at < TTL) return cached.rows;
      try {
        var rows = await fetchAll(db);
        try { await Store.kvSet("catalogue", { at: Date.now(), rows: rows }); } catch (e) { /* ignore */ }
        return rows;
      } catch (e) {
        if (cached) return cached.rows;
        throw e;
      }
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
})(window);
