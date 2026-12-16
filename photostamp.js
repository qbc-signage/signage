/* Photo stamp page (Head Manager): choose which photo types get the on-photo stamp
   (date+time, GPS coordinates, small map, logos) and what the stamp shows.
   Saves to app_settings key 'photo_stamp'; the stamp itself is drawn by stamp.js. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;
  var OWNERS = [["survey", "Survey"], ["install", "Installation"], ["scrap", "Removed (scrap)"]];
  function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: label }), input); }
  function chk(text, checked) {
    var c = h("input", { type: "checkbox" }); c.checked = !!checked;
    return { input: c, el: h("label", { class: "fld" }, c, h("span", { text: text })) };
  }

  // Synthetic "sign against sky" sample, so the preview never needs a real photo.
  function samplePhoto(canvas) {
    var ctx = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
    var sky = ctx.createLinearGradient(0, 0, 0, H * 0.8);
    sky.addColorStop(0, "#9ec7e8"); sky.addColorStop(1, "#dcebf7");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#8a8a86"; ctx.fillRect(0, H * 0.8, W, H * 0.2); // ground
    ctx.fillStyle = "#6d6d6a"; ctx.fillRect(W * 0.485, H * 0.35, W * 0.03, H * 0.45); // pole
    // yield sign: white triangle with red border, pointing down
    var cx = W * 0.5, cy = H * 0.22, r = W * 0.13;
    function tri(rr) {
      ctx.beginPath();
      for (var i = 0; i < 3; i++) {
        var a = Math.PI / 2 + i * 2 * Math.PI / 3;
        var x = cx + rr * Math.cos(a), y = cy + rr * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    tri(r); ctx.fillStyle = "#fff"; ctx.fill();
    ctx.lineWidth = W * 0.028; ctx.strokeStyle = "#c00"; ctx.stroke();
  }

  async function show() {
    A.clear();
    var me = A.getMe();
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Photo stamp") }));
    if (!me || me.role !== "head_manager") {
      A.view.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("Head Manager only.") }));
      A.view.appendChild(A.backBtn()); return;
    }
    A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("New photos get a stamp drawn on them at capture: date and time, GPS coordinates, a small map and the logos, like a GPS camera app. The map appears when the phone is online; an offline photo still gets the time, coordinates and logos. Changes apply to photos taken from now on - existing photos do not change.") }));
    var msg = h("div", { class: "msg" });
    A.view.appendChild(msg);

    var cfg = await Stamp.load(db);
    var customLogos = (cfg.customLogos || []).slice();
    var rules = [];
    try {
      var r = await db.from("photo_rules").select("owner_type,category,label").order("owner_type").order("sort_order").range(0, 999);
      if (!r.error) rules = r.data || [];
    } catch (e) { /* the per-type list is optional; the rest of the page still works */ }

    // ---- stamp content
    var en = chk("Stamp new photos", cfg.enabled);
    var dt = chk("Date and time", cfg.showDateTime);
    var co = chk("GPS coordinates", cfg.showCoords);
    A.view.appendChild(h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Stamp content") }), en.el, dt.el, co.el));

    // ---- five slots: assign what goes where
    var SLOTL = [["tl", "Top left"], ["tr", "Top right"], ["bl", "Bottom left"], ["br", "Bottom right"], ["bc", "Bottom center"]];
    var slotSels = {};
    function elementOptions(sel) {
      sel.replaceChildren();
      [["none", "(nothing)"], ["map", "Map"], ["text", "Date + coordinates"],
       ["logo:ashghal", "Ashghal logo"], ["logo:qbc", "Qatar Building Company logo"]].forEach(function (o) {
        sel.appendChild(h("option", { value: o[0], text: o[1] }));
      });
      customLogos.forEach(function (l) {
        sel.appendChild(h("option", { value: "logo:custom:" + l.id, text: window.SignageLanguage.t("Uploaded: {1}",(l.name)) }));
      });
    }
    function slotValues() { var v = {}; Stamp.SLOTS.forEach(function (s) { v[s] = slotSels[s].value; }); return v; }
    // map and text live in one slot each: assigning one moves it (the other slot gets this slot's old element)
    function onSlotChange(changed) {
      var v = slotValues(), el = v[changed];
      if (el === "map" || el === "text") {
        Stamp.SLOTS.forEach(function (s) {
          if (s !== changed && slotSels[s].value === el) slotSels[s].value = slotSels[changed]._prev || "none";
        });
      }
      Stamp.SLOTS.forEach(function (s) { slotSels[s]._prev = slotSels[s].value; });
      redraw();
    }
    var slotSizes = {};
    function sizeSel(cur) {
      var s = h("select");
      [["0.6", "60%"], ["0.8", "80%"], ["1", "100%"], ["1.3", "130%"], ["1.6", "160%"]].forEach(function (o) {
        var op = h("option", { value: o[0], text: o[1] }); if (Number(o[0]) === (cur || 1)) op.selected = true; s.appendChild(op);
      });
      s.onchange = redraw;
      return s;
    }
    var slotsCard = h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Stamp layout (five slots)") }),
      h("p", { class: "note", text: window.SignageLanguage.t("Choose what goes in each slot and how big it is. The map and the date/coordinates text each sit in one slot; logos can be in several. The preview below shows it live.") }));
    SLOTL.forEach(function (sl) {
      var sel = h("select");
      elementOptions(sel);
      sel.value = cfg.slots && cfg.slots[sl[0]] ? cfg.slots[sl[0]] : "none";
      if (!sel.value) sel.value = "none";
      sel._prev = sel.value;
      sel.onchange = function () { onSlotChange(sl[0]); };
      slotSels[sl[0]] = sel;
      slotSizes[sl[0]] = sizeSel(cfg.slotSizes ? cfg.slotSizes[sl[0]] : 1);
      slotsCard.appendChild(fld(sl[1], sel));
      slotsCard.appendChild(fld(window.SignageLanguage.t("{1} size",(sl[1])), slotSizes[sl[0]]));
    });
    var zoomSel = h("select");
    [["15", "15 - wide area"], ["16", "16 - closer"], ["17", "17 - street detail"]].forEach(function (o) {
      var op = h("option", { value: o[0], text: o[1] }); if (Number(o[0]) === (cfg.mapZoom || 17)) op.selected = true; zoomSel.appendChild(op);
    });
    zoomSel.onchange = redraw;
    slotsCard.appendChild(fld(window.SignageLanguage.t("Map zoom"), zoomSel));
    var styleSel = h("select");
    [["street", "Street map (Google style)"], ["hybrid", "Satellite + street names"], ["satellite", "Satellite"],
     ["topo", "Topographic"], ["osm", "Classic map"]].forEach(function (o) {
      var op = h("option", { value: o[0], text: o[1] }); if (o[0] === (cfg.mapStyle || "street")) op.selected = true; styleSel.appendChild(op);
    });
    styleSel.onchange = redraw;
    slotsCard.appendChild(fld(window.SignageLanguage.t("Base map"), styleSel));
    A.view.appendChild(slotsCard);

    // ---- size
    var sizeRange = h("input", { type: "range", min: "0.6", max: "1.6", step: "0.1", value: String(cfg.sizeScale || 1) });
    var sizeNote = h("span", { text: " " + Math.round((cfg.sizeScale || 1) * 100) + "%" });
    sizeRange.oninput = function () { sizeNote.textContent = " " + Math.round(Number(sizeRange.value) * 100) + "%"; };
    A.view.appendChild(h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Stamp size") }),
      h("label", { class: "fld" }, h("span", { text: window.SignageLanguage.t("Size (60% - 160%)") }), sizeRange, sizeNote)));

    // ---- uploaded logos (as many as needed; each can go in any slot)
    var logoFile = h("input", { type: "file", accept: "image/*", style: "display:none" });
    var logoMsg = h("div", { class: "msg" });
    var logoList = h("div");
    function drawLogos() {
      logoList.replaceChildren();
      if (!customLogos.length) { logoList.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("No uploaded logos yet.") })); return; }
      customLogos.forEach(function (l) {
        logoList.appendChild(h("div", { class: "row" },
          h("img", { src: l.data, style: "max-height:44px;background:#fff;padding:2px;border:1px solid #ccc" }),
          h("span", { text: window.SignageLanguage.t(" {1} ({2} KB)",(l.name),(Math.round(l.data.length / 1024))) }),
          A.btn(window.SignageLanguage.t("Remove"), function () {
            customLogos = customLogos.filter(function (x) { return x.id !== l.id; });
            Stamp.SLOTS.forEach(function (s) {
              if (slotSels[s].value === "logo:custom:" + l.id) { slotSels[s].value = "none"; slotSels[s]._prev = "none"; }
            });
            drawLogos(); redraw();
          }, "small grey")));
      });
    }
    function readLogo(file) {
      var img = new Image();
      img.onload = function () {
        var s = Math.min(1, 360 / Math.max(img.width, img.height));
        var cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(img.width * s)); cv.height = Math.max(1, Math.round(img.height * s));
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(img.src);
        var data = cv.toDataURL("image/png");
        if (data.length > 400000) { logoMsg.className = "msg bad"; logoMsg.textContent = window.SignageLanguage.t("That image is too big after shrinking ({1} KB). Use a smaller or simpler logo image.",(Math.round(data.length / 1024))); return; }
        if (customLogos.length >= 4) { logoMsg.className = "msg bad"; logoMsg.textContent = window.SignageLanguage.t("Four uploaded logos is the most for now. Remove one first."); return; }
        customLogos.push({ id: "u" + Date.now(), name: file.name || "logo", data: data });
        Stamp.SLOTS.forEach(function (sl) { elementOptions(slotSels[sl]); slotSels[sl].value = slotSels[sl]._prev; });
        drawLogos();
        logoMsg.className = "msg ok"; logoMsg.textContent = window.SignageLanguage.t("Logo added. Pick it in any slot above, then Save.");
        redraw();
      };
      img.onerror = function () { logoMsg.className = "msg bad"; logoMsg.textContent = window.SignageLanguage.t("That file is not a readable image."); };
      img.src = URL.createObjectURL(file);
    }
    logoFile.onchange = function () { var f = logoFile.files[0]; logoFile.value = ""; if (f) readLogo(f); };
    A.view.appendChild(h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Uploaded logos") }),
      h("p", { class: "note", text: window.SignageLanguage.t("Upload as many logos as you need (up to 4; PNG with a transparent background looks best). Each one is shrunk, saved with the stamp settings, and can go in any slot.") }),
      logoFile, logoList,
      A.btn(window.SignageLanguage.t("Upload logo"), function () { logoFile.click(); }, "small"), logoMsg));
    drawLogos();

    // ---- which photo types
    var catBoxes = {};
    var catCard = h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Which photo types get the stamp") }));
    if (!rules.length) catCard.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Photo types could not be loaded (offline?). The stamp follows the last saved choices on each phone.") }));
    OWNERS.forEach(function (ow) {
      var list = rules.filter(function (x) { return x.owner_type === ow[0]; });
      if (!list.length) return;
      catCard.appendChild(h("div", { class: "note", text: ow[1] }));
      list.forEach(function (rule) {
        var c = chk(rule.label + " (" + rule.category + ")", cfg.categories[rule.category] !== false);
        catBoxes[rule.category] = c.input; catCard.appendChild(c.el);
      });
    });
    A.view.appendChild(catCard);

    // ---- live preview
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("Preview") }));
    var pv = h("canvas", { style: "width:100%;max-width:640px;border:1px solid #ccc" });
    pv.width = 1280; pv.height = 960;
    A.view.appendChild(pv);

    function collect() {
      var cats = {};
      Object.keys(catBoxes).forEach(function (k) { cats[k] = catBoxes[k].checked; });
      return Stamp.mergeConfig({
        enabled: en.input.checked,
        showDateTime: dt.input.checked, showCoords: co.input.checked,
        categories: cats,
        sizeScale: Number(sizeRange.value),
        mapZoom: Number(zoomSel.value),
        mapStyle: styleSel.value,
        slots: slotValues(),
        slotSizes: (function () { var m = {}; Stamp.SLOTS.forEach(function (s) { m[s] = Number(slotSizes[s].value); }); return m; })(),
        customLogos: customLogos
      });
    }
    var drawing = false, again = false;
    async function redraw() {
      if (drawing) { again = true; return; }
      drawing = true;
      try {
        samplePhoto(pv);
        await Stamp.apply(pv, { category: "(preview)", lat: 25.1281, lng: 51.1545, takenAt: Date.now() }, collect());
      } catch (e) { /* preview problems are not blocking */ }
      drawing = false;
      if (again) { again = false; redraw(); }
    }
    [en, dt, co].forEach(function (c) { c.input.onchange = redraw; });
    sizeRange.onchange = redraw;
    Object.keys(catBoxes).forEach(function (k) { catBoxes[k].onchange = redraw; });

    A.view.appendChild(h("div", { class: "card2" }, A.btn(window.SignageLanguage.t("Save"), async function () {
      try {
        await Stamp.save(db, collect());
        msg.className = "msg ok"; msg.textContent = window.SignageLanguage.t("Saved. Photos taken from now on use this stamp.");
      } catch (e) {
        var m = (e && e.message) || String(e);
        msg.className = "msg bad";
        msg.textContent = /row-level security|permission denied/i.test(m) ? window.SignageLanguage.t("The database refused the change.") : m;
      }
    })));
    A.view.appendChild(A.backBtn());
    redraw();
  }
  A.routes.push({ hash: "#photostamp", page: "photo_stamp", fn: show });
})(window);
