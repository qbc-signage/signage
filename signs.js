/* Sign catalogue: cached on the phone, searchable picker, Office page to fix pictures. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h;
  var TTL = 12 * 3600 * 1000;
  var CATALOGUE_SCHEMA = 4;
  var SIGN_FIELDS = "id,code,name,shape,photo_data,is_hidden,size_options_mm,category_name,sign_categories(is_hidden)";
  function categoryHidden(sign) { return sign.code !== "UNKNOWN" && !!(sign.sign_categories && sign.sign_categories.is_hidden); }
  function hidden(sign) { return sign.code !== "UNKNOWN" && (!!sign.is_hidden || categoryHidden(sign)); }
  async function loadCategories(db) {
    var r = await db.from("sign_categories").select("name,is_hidden").order("name");
    if (r.error) throw r.error;
    return r.data;
  }
  var DEFAULT_SIZES = [1200, 900, 750, 600, 450];
  var MAX_OPTIONS = 40;
  var SIZE_PART = /^[1-9][0-9]{0,5}$/;

  async function fetchAll(db) {
    var all = [], from = 0, size = 200;
    for (;;) {
      var r = await db.from("sign_catalogue").select(SIGN_FIELDS).order("code").order("name").range(from, from + size - 1);
      if (r.error) throw r.error;
      all = all.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return all;
  }

  var Signs = {
    // Returns the catalogue; uses the phone copy when fresh or when offline.
    load: async function (db, force, mustBeCurrent) {
      var cached = null;
      try { cached = await Store.kvGet("catalogue"); } catch (e) { /* ignore */ }
      if (cached && cached.schema === CATALOGUE_SCHEMA && !force && Date.now() - cached.at < TTL) return cached.rows;
      try {
        var rows = await fetchAll(db);
        try { await Store.kvSet("catalogue", { at: Date.now(), rows: rows, schema: CATALOGUE_SCHEMA }); } catch (e) { /* ignore */ }
        return rows;
      } catch (e) {
        if (!mustBeCurrent && cached && cached.schema === CATALOGUE_SCHEMA) return cached.rows;
        throw e;
      }
    },
    sizeMode: function (sign) {
      return !sign || sign.code === "UNKNOWN" ? "none" : sign.shape === "rectangle/square" ? "custom" : "standard";
    },
    sizeText: function (sign, row) {
      // Display dimensions that were actually recorded, independent of current settings.
      if (!sign || sign.code === "UNKNOWN") return "";
      if (row.sign_size_l_mm > 0 && row.sign_size_w_mm > 0) return " size " + row.sign_size_l_mm + "x" + row.sign_size_w_mm;
      return row.sign_size_mm > 0 ? " size " + row.sign_size_mm : "";
    },
    sizeChoices: function (sign) {
      var mode = Signs.sizeMode(sign);
      if (mode === "none") return [];
      if (mode === "custom") return (sign.size_options_mm || []).map(function (v) { return v.split("x").map(Number); });
      return (sign.size_options_mm || DEFAULT_SIZES).map(Number);
    },
    parseSizeOptions: function (text, shape) {
      var values = String(text).trim().split(/[,;\n]+/).map(function (v) { return v.trim(); }).filter(Boolean);
      if (!values.length) return null;
      if (values.length > MAX_OPTIONS) throw new Error("Enter at most " + MAX_OPTIONS + " size options.");
      var rectangle = shape === "rectangle/square";
      return Array.from(new Set(values.map(function (value) {
        var parts = value.split(/\s*[x×]\s*/i);
        if (parts.length !== (rectangle ? 2 : 1) || !parts.every(function (v) { return SIZE_PART.test(v); })) {
          throw new Error(rectangle ? "Enter paired width × height in whole mm, e.g. 375 × 815, 565 × 1225." : "Enter whole sizes in mm, e.g. 600, 750, 900, 1200.");
        }
        // For rectangles the existing saved fields are Length (height) and Width.
        return parts.join("x");
      })));
    },
    invalidate: function () { return Store.kvDel("catalogue"); },
    byId: function (rows) { var m = {}; rows.forEach(function (s) { m[s.id] = s; }); return m; },

    thumb: function (s, size) {
      if (s && s.photo_data) return h("img", { src: s.photo_data, loading: "lazy", class: "thumb", style: "width:" + (size || 64) + "px" });
      return h("div", { class: "thumb none", text: window.SignageLanguage.t("no picture"), style: "width:" + (size || 64) + "px" });
    },

    // Searchable list in a full-screen box. onPick(sign) is called when one is tapped.
    pick: function (rows, onPick, options) {
      var box = h("div", { class: "modal" });
      var inner = h("div", { class: "modal-in" });
      var search = h("input", { type: "search", placeholder: window.SignageLanguage.t("Search code or name"), "aria-label":window.SignageLanguage.t("Search code or name"), class: "full" });
      var offered=rows.filter(function(s){return !hidden(s);});
      var openingHash=location.hash, pickerAccount=A.getMe()?.email, didPick=false, reviewPick=null;
      function close(){window.removeEventListener('hashchange',close); box.remove();}
      function choose(sign){if(didPick||!box.isConnected||location.hash!==openingHash||pickerAccount!==A.getMe()?.email)return;didPick=true;close();onPick(sign);}
      if(options?.surveyPhoto)window.addEventListener('hashchange',close,{once:true});
      var groups=Array.from(new Set(offered.map(s=>s.category_name).filter(Boolean))).sort((a,b)=>a.localeCompare(b));
      var group=h("select",{class:"full"},h("option",{value:"",text:window.SignageLanguage.t("All groups")}));
      groups.forEach((g,i)=>group.appendChild(h("option",{value:"g"+i,text:g})));
      if(offered.some(s=>!s.category_name)) group.appendChild(h("option",{value:"none",text:window.SignageLanguage.t("Uncategorized")}));
      var groupField=h("label",{style:"display:block;margin:10px 0 2px"},h("span",{class:"note",text:window.SignageLanguage.t("Group")}),group);
      var list = h("div");
      var LIMIT = 60;
      function render() {
        var q = search.value.trim().toLowerCase();
        var selected=group.value;
        var res = offered.filter(function (s) { return (!selected||(selected==="none"?!s.category_name:s.category_name===groups[Number(selected.slice(1))])) && (!q || (s.code + " " + s.name).toLowerCase().indexOf(q) >= 0); });
        list.replaceChildren();
        res.slice(0, LIMIT).forEach(function (s) {
          var item = h("div", { class: "pick" }, Signs.thumb(s, 56),
            h("div", null, h("b", { text: s.code }), h("div", { text: s.name })));
          item.onclick = function () {
            if(!reviewPick){choose(s);return;}
            if(!box.isConnected||location.hash!==openingHash||pickerAccount!==A.getMe()?.email)return;
            var review=reviewPick;reviewPick=null;review(s);
          };
          list.appendChild(item);
        });
        if (res.length > LIMIT) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Showing {1} of {2}. Type more to narrow.",(LIMIT),(res.length)) }));
        if (!res.length) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("No signs match this group and search.") }));
      }
      search.oninput = group.onchange = render;
      if(options?.surveyPhoto&&root.SurveySignPhoto){
        var editHint=h('p',{class:'note',text:window.SignageLanguage.t('Choose a replacement, then confirm it against the photo.'),hidden:''});
        var back=A.btn(window.SignageLanguage.t('Back to the photo'),function(){if(!reviewPick)return;var review=reviewPick;reviewPick=null;review(null);},'grey small');back.hidden=true;
        var manualFields=h('div',{class:'sign-photo-manual'},editHint,back,search,groupField,list);
        var heading=h('div',{class:'sign-photo-picker-title'},h('b',{text:window.SignageLanguage.t('Choose the Survey sign')}),A.btn(window.SignageLanguage.t('Close'),close,'grey small'));
        inner.append(heading,root.SurveySignPhoto.mount(offered,{onPick:choose,previewOnly:options.trialPreviewOnly,autoPhoto:options.autoPhoto,initialPhoto:options.initialPhoto,
          photoMode:function(v){manualFields.hidden=v;if(v){reviewPick=null;editHint.hidden=back.hidden=true;}},
          manual:function(code,review){reviewPick=typeof review==='function'?review:null;editHint.hidden=back.hidden=!reviewPick;search.value=code||'';if(code||reviewPick)group.value='';render();search.focus();if(reviewPick)search.select();}}),manualFields);
      }else{
        inner.appendChild(search); inner.appendChild(groupField); inner.appendChild(list);
        inner.appendChild(A.btn(window.SignageLanguage.t("Close"), close, "grey"));
      }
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
    if (!A.isOffice()) { A.view.appendChild(h("p", { text: window.SignageLanguage.t("Office and Head Manager only."), class: "bad" })); A.view.appendChild(A.backBtn()); return; }
    var status = h("div", { class: "msg" });
    var onlyMissing = h("input", { type: "checkbox", checked: "checked" });
    var search = h("input", { type: "search", placeholder: window.SignageLanguage.t("Search code or name"), class: "full" });
    var list = h("div"), rows = [];
    A.view.appendChild(h("p", { text: window.SignageLanguage.t("Add or change a sign picture. Choose a picture file; it is shrunk automatically.") }));
    A.view.appendChild(h("label", null, onlyMissing, h("span", { text: window.SignageLanguage.t(" Show only signs without a picture") })));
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
            status.className = "msg"; status.textContent = window.SignageLanguage.t("Saving picture for {1}...",(s.code));
            var url = await Signs.shrinkToDataUrl(file.files[0]);
            var r = await db.from("sign_catalogue").update({ photo_data: url }).eq("id", s.id);
            if (r.error) throw r.error;
            s.photo_data = url; await Signs.invalidate();
            status.className = "msg ok"; status.textContent = window.SignageLanguage.t("Saved picture for {1}.",(s.code));
            render();
          } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); }
        };
        list.appendChild(h("div", { class: "pick" }, Signs.thumb(s, 56), h("div", null, h("b", { text: s.code }), h("div", { text: s.name }), file)));
      });
      if (res.length > 40) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Showing 40 of {1}. Search to narrow.",(res.length)) }));
      if (!res.length) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Nothing to show.") }));
    }
    search.oninput = render; onlyMissing.onchange = render;
    status.textContent = window.SignageLanguage.t("Loading signs...");
    Signs.load(db, true).then(function (r) { rows = r; status.textContent = ""; render(); })
      .catch(function (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); });
  } });

  // ---------- Office page: add / edit / remove signs ----------
  var SHAPES = ["rectangle/square", "triangle", "circle", "octagon", "diamond", "pictogram"];
  A.routes.push({ hash: "#signs", page: "sign_admin", fn: function () {
    var db = A.db; A.clear();
    if (!A.isOffice()) { A.view.appendChild(h("p", { text: window.SignageLanguage.t("Office and Head Manager only."), class: "bad" })); A.view.appendChild(A.backBtn()); return; }
    var status = h("div", { class: "msg" });
    var search = h("input", { type: "search", placeholder: window.SignageLanguage.t("Search code or name"), class: "full" });
    var list = h("div"), rows = [];
    function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: label }), input); }
    function shapeSel(cur) {
      var s = h("select"); s.appendChild(h("option", { value: "", text: window.SignageLanguage.t("-- shape --") }));
      SHAPES.forEach(function (v) { var o = h("option", { value: v, text: v }); if (v === cur) o.selected = true; s.appendChild(o); });
      return s;
    }
    var visibility = h("select", { "aria-label": window.SignageLanguage.t("Show signs") },
      h("option", { value: "all", text: window.SignageLanguage.t("All signs") }),
      h("option", { value: "visible", text: window.SignageLanguage.t("Visible only") }),
      h("option", { value: "hidden", text: window.SignageLanguage.t("Hidden only") }));
    var categories = [];
    var categoryFilter = h("select", { "aria-label": window.SignageLanguage.t("Filter by category"), class: "full" });
    var categoryPanel = h("div", { class: "card2" });
    function categoryOptions(select, all, value) {
      select.replaceChildren();
      if (all) select.appendChild(h("option", { value: "", text: window.SignageLanguage.t("All categories") }));
      select.appendChild(h("option", { value: all ? "__none__" : "", text: window.SignageLanguage.t("Uncategorized") }));
      categories.forEach(function(c) { select.appendChild(h("option", { value: c.name, text: c.name })); });
      select.value = value || "";
    }
    function renderCategory() {
      var c = categories.find(function(x) { return x.name === categoryFilter.value; });
      categoryPanel.replaceChildren(h("b", { text: window.SignageLanguage.t("Category visibility") }), fld(window.SignageLanguage.t("Category"), categoryFilter));
      if (!c) return categoryPanel.appendChild(h("div", { class: "note", text: window.SignageLanguage.t("Select a category to hide or unhide all its signs from new selections.") }));
      var members = rows.filter(function(x) { return x.category_name === c.name && x.code !== "UNKNOWN"; });
      var individual = members.filter(function(x) { return x.is_hidden; }).length;
      categoryPanel.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("{1} • {2} signs, {3} individually hidden",(c.is_hidden ? "Hidden from new selections" : "Visible for new selections"),(members.length),(individual)) }));
      var next = !c.is_hidden;
      var action = next ? "Hide category" : "Unhide category";
      var confirmation = h("div", { class: "note" });
      var start = A.btn(action, function () {
        confirmation.replaceChildren(h("p", { text: next
          ? window.SignageLanguage.t("Hide this category from new sign and plate selections? Existing records stay unchanged.")
          : window.SignageLanguage.t("Unhide this category? Individually hidden signs stay hidden.") }), toggle,
          A.btn(window.SignageLanguage.t("Cancel"), function () { confirmation.replaceChildren(); start.hidden = false; start.focus(); }, "small grey"));
        start.hidden = true;
        toggle.focus();
      }, "small grey");
      var toggle = A.btn(next ? window.SignageLanguage.t("Confirm hide") : window.SignageLanguage.t("Confirm unhide"), async function () {
        toggle.disabled = true; status.className = "msg"; status.textContent = window.SignageLanguage.t("Saving category visibility…");
        try {
          var res = await db.from("sign_categories").update({ is_hidden: next }).eq("name", c.name).eq("is_hidden", !!c.is_hidden).select("name,is_hidden").single();
          if (res.error || !res.data || res.data.is_hidden !== next) throw new Error("Category visibility was not confirmed. Reopen Signs and check.");
          c.is_hidden = next;
          rows.forEach(function(s) { if (s.category_name === c.name) s.sign_categories = { is_hidden: next }; });
          await Signs.invalidate().catch(function () {});
          status.className = "msg ok"; status.textContent = (next ? "Category hidden: " : "Category unhidden: ") + c.name + ".";
          render();
        } catch (e) { status.className = "msg bad"; status.textContent = e.message || String(e); toggle.disabled = false; }
      }, "small grey");
      categoryPanel.appendChild(start);
      categoryPanel.appendChild(confirmation);
    }
    categoryFilter.onchange = render;
    function signForm(sign, onSaved) {
      var codeIn = h("input", { type: "text" }); codeIn.value = sign ? sign.code : "";
      var nameIn = h("input", { type: "text" }); nameIn.value = sign ? sign.name : "";
      var sh = shapeSel(sign && sign.shape);
      var category = h("select", { class: "full" });
      categoryOptions(category, false, sign && sign.category_name);
      var file = h("input", { type: "file", accept: "image/*" });
      var options = h("textarea", { rows: "3", class: "full", placeholder: window.SignageLanguage.t("Size options in mm") });
      var hint = h("div", { class: "note" });
      function describeSizes() {
        var rectangular = sh.value === "rectangle/square";
        hint.textContent = rectangular
          ? window.SignageLanguage.t("Enter Width × Height pairs in whole mm (e.g. 375 × 815, 565 × 1225). Leave blank for custom sizes only.")
          : window.SignageLanguage.t("Enter whole mm values separated by commas (e.g. 600, 750, 900). Leave blank for the current defaults: 1200, 900, 750, 600, 450.");
      }
      options.value = sign && sign.size_options_mm ? sign.size_options_mm.join(", ").replace(/x/g, " × ") : "";
      sh.onchange = describeSizes; describeSizes();
      var msg = h("div", { class: "msg" });
      var box = h("div", { class: "card2" }, h("b", { text: sign ? window.SignageLanguage.t("Edit {1}",(sign.code)) : window.SignageLanguage.t("Add a sign") }),
        fld(window.SignageLanguage.t("Code"), codeIn), fld(window.SignageLanguage.t("Name"), nameIn), fld(window.SignageLanguage.t("Shape"), sh), fld(window.SignageLanguage.t("Category"), category), fld(window.SignageLanguage.t("Size options (mm)"), options), hint, fld(window.SignageLanguage.t("Picture (optional)"), file), msg,
        A.btn(sign ? window.SignageLanguage.t("Save changes") : window.SignageLanguage.t("Add sign"), async function (event) {
          var button = event && event.currentTarget; if (button) button.disabled = true;
          msg.className = "msg"; msg.textContent = window.SignageLanguage.t("Saving...");
          try {
            var code = codeIn.value.trim(), name = nameIn.value.trim();
            if (!code) throw new Error("Code is required.");
            if (!name) throw new Error("Name is required.");
            if (code.toUpperCase() === "UNKNOWN") throw new Error("Unknown sign is a reserved survey option.");
            var patch = { code: code, name: name, shape: sh.value || null, category_name: category.value || null, size_options_mm: Signs.parseSizeOptions(options.value, sh.value) };
            if (file.files[0]) patch.photo_data = await Signs.shrinkToDataUrl(file.files[0]);
            var query = sign ? db.from("sign_catalogue").update(patch).eq("id", sign.id) : db.from("sign_catalogue").insert(patch);
            var r = await query.select(SIGN_FIELDS).single();
            if (r.error || !r.data) throw r.error || new Error("Save was not confirmed.");
            await Signs.invalidate().catch(function () {});
            msg.className = "msg ok"; msg.textContent = window.SignageLanguage.t("Saved.");
            onSaved(r.data);
          } catch (e) { msg.className = "msg bad"; msg.textContent = /duplicate key/.test((e && e.message) || "") ? window.SignageLanguage.t("This code is already used.") : window.SignageLanguage.t("Error: {1}",(e.message || e)); } finally { if (button) button.disabled = false; }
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
      status.className = "msg"; status.textContent = window.SignageLanguage.t("Checking where {1} is used...",(s.code));
      try {
        var used = await useCount(s);
        function showUsed(n) {
          status.className = "msg bad";
          status.textContent = window.SignageLanguage.t("{1} is used in {2} record(s), including uses as a plate, and cannot be removed.",(s.code),(n));
        }
        if (used > 0) { showUsed(used); return; }
        if (!confirm(window.SignageLanguage.t("Remove {1} - {2} from the catalogue?",(s.code),(s.name)))) { status.textContent = ""; return; }
        var r = await db.from("sign_catalogue").delete().eq("id", s.id).select("id");
        if (r.error && r.error.code === "23503") {
          var currentUses = await useCount(s);
          if (currentUses > 0) { showUsed(currentUses); return; }
          throw new Error("This sign is in use and cannot be removed.");
        }
        if (r.error) throw r.error;
        if (!r.data || !r.data.length) throw new Error("Removal was not confirmed. Reload the catalogue and check.");
        await Signs.invalidate(); status.className = "msg ok"; status.textContent = window.SignageLanguage.t("Removed {1}.",(s.code));
        rows = rows.filter(function (x) { return x.id !== s.id; }); render();
      } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); }
    }
    async function toggleHidden(s, button) {
      var next = !s.is_hidden;
      button.disabled = true;
      status.className = "msg"; status.textContent = window.SignageLanguage.t("Saving visibility…");
      try {
        var res = await db.from("sign_catalogue").update({ is_hidden: next }).eq("id", s.id).eq("is_hidden", !!s.is_hidden).select("id,is_hidden").single();
        if (res.error || !res.data || res.data.is_hidden !== next) throw new Error("Visibility was not confirmed. Reopen Signs and try again.");
        s.is_hidden = next;
        await Signs.invalidate().catch(function () {});
        status.className = "msg ok"; status.textContent = (next ? "Hidden: " : "Visible: ") + s.code + ".";
        render();
      } catch (e) { status.className = "msg bad"; status.textContent = e.message || String(e); button.disabled = false; }
    }
    function storeSign(row) {
      var at = rows.findIndex(function (r) { return r.id === row.id; });
      if (at < 0) rows.push(row); else rows[at] = row;
      rows.sort(function (a, b) { return a.code.localeCompare(b.code) || a.name.localeCompare(b.name); });
      status.className = "msg ok"; status.textContent = window.SignageLanguage.t("Saved {1}.",(row.code));
      render();
    }
    function render() {
      var q = search.value.trim().toLowerCase();
      renderCategory();
      var group = categoryFilter.value;
      var res = rows.filter(function (s) {
        return (!group || (group === "__none__" ? !s.category_name : s.category_name === group)) &&
          (visibility.value === "all" || (visibility.value === "hidden") === hidden(s)) &&
          (!q || (s.code + " " + s.name).toLowerCase().indexOf(q) >= 0);
      });
      list.replaceChildren();
      res.slice(0, 40).forEach(function (s) {
        var card = h("div", { class: "card2" });
        card.appendChild(h("div", { class: "pick", style: "cursor:default" }, Signs.thumb(s, 56),
          h("div", { style: "flex:1" }, h("b", { text: s.code }), h("div", { text: s.name }), h("div", { class: "note", text: (s.shape || "no shape recorded") + " • " + (s.category_name || "Uncategorized") +
            (s.is_hidden ? " • Individually hidden" : "") + (categoryHidden(s) ? " • Category hidden" : "") }),
          h("div", { class: "note", text: s.code === "UNKNOWN" ? "" : (s.size_options_mm ? window.SignageLanguage.t("{1} mm",(s.size_options_mm.join(", ").replace(/x/g, " × "))) : (s.shape === "rectangle/square" ? window.SignageLanguage.t("Custom size") : window.SignageLanguage.t("Default sizes"))) }))));
        var editBtn = h("button", { text: window.SignageLanguage.t("Edit"), class: "small", onclick: function () {
          if (card.querySelector(".editform")) { card.querySelector(".editform").remove(); return; }
          var f = h("div", { class: "editform" }, signForm(s, storeSign));
          card.appendChild(f);
        } });
        var delBtn = h("button", { text: window.SignageLanguage.t("Remove"), class: "small grey", onclick: function () { removeSign(s); } });
        var hideBtn = h("button", { text: s.is_hidden ? window.SignageLanguage.t("Unhide") : window.SignageLanguage.t("Hide"), class: "small grey", onclick: function () { toggleHidden(s, hideBtn); } });
        if (s.code !== "UNKNOWN") card.appendChild(h("div", null, editBtn, hideBtn, delBtn));
        list.appendChild(card);
      });
      if (res.length > 40) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Showing 40 of {1}. Search to narrow.",(res.length)) }));
      if (!res.length) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Nothing to show.") }));
    }
    search.oninput = render;
    A.view.appendChild(h("p", { text: window.SignageLanguage.t("Hide signs from new picks without removing them from existing records. Use Edit to set size options. Only unused signs can be removed.") }));
    function addBtn() { return A.btn(window.SignageLanguage.t("Add a new sign"), function () { addBox.replaceChildren(signForm(null, function (row) { storeSign(row); addBox.replaceChildren(); addBox.appendChild(addBtn()); })); }, "grey"); }
    var addBox = h("div"); A.view.appendChild(addBox);
    visibility.onchange = render;
    A.view.appendChild(categoryPanel);
    A.view.appendChild(search); A.view.appendChild(visibility); A.view.appendChild(status); A.view.appendChild(list); A.view.appendChild(A.backBtn());
    status.textContent = window.SignageLanguage.t("Loading signs...");
    Promise.all([Signs.load(db, true, true), loadCategories(db)]).then(function (r) {
      rows = r[0]; categories = r[1]; categoryOptions(categoryFilter, true, "");
      addBox.appendChild(addBtn()); status.textContent = ""; render();
    })
      .catch(function (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); });
  } });
})(window);
