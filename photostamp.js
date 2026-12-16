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
    A.view.appendChild(h("h2", { text: "Photo stamp" }));
    if (!me || me.role !== "head_manager") {
      A.view.appendChild(h("p", { class: "bad", text: "Head Manager only." }));
      A.view.appendChild(A.backBtn()); return;
    }
    A.view.appendChild(h("p", { class: "note", text: "New photos get a stamp drawn on them at capture: date and time, GPS coordinates, a small map and the logos, like a GPS camera app. The map appears when the phone is online; an offline photo still gets the time, coordinates and logos. Changes apply to photos taken from now on - existing photos do not change." }));
    var msg = h("div", { class: "msg" });
    A.view.appendChild(msg);

    var cfg = await Stamp.load(db);
    var rules = [];
    try {
      var r = await db.from("photo_rules").select("owner_type,category,label").order("owner_type").order("sort_order").range(0, 999);
      if (!r.error) rules = r.data || [];
    } catch (e) { /* the per-type list is optional; the rest of the page still works */ }

    // ---- stamp content
    var en = chk("Stamp new photos", cfg.enabled);
    var dt = chk("Date and time", cfg.showDateTime);
    var co = chk("GPS coordinates", cfg.showCoords);
    var mp = chk("Small map (needs internet on the phone)", cfg.showMap);
    var logoSel = h("select");
    [["both", "Both (Ashghal + Qatar Building Company)"], ["ashghal", "Ashghal only"],
     ["qbc", "Qatar Building Company only"], ["none", "No logo"]].forEach(function (o) {
      var op = h("option", { value: o[0], text: o[1] }); if (o[0] === cfg.logos) op.selected = true; logoSel.appendChild(op);
    });
    A.view.appendChild(h("div", { class: "card2" }, h("b", { text: "Stamp content" }), en.el, dt.el, co.el, mp.el, fld("Logos", logoSel)));

    // ---- which photo types
    var catBoxes = {};
    var catCard = h("div", { class: "card2" }, h("b", { text: "Which photo types get the stamp" }));
    if (!rules.length) catCard.appendChild(h("p", { class: "note", text: "Photo types could not be loaded (offline?). The stamp follows the last saved choices on each phone." }));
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
    A.view.appendChild(h("h3", { text: "Preview" }));
    var pv = h("canvas", { style: "width:100%;max-width:640px;border:1px solid #ccc" });
    pv.width = 1280; pv.height = 960;
    A.view.appendChild(pv);

    function collect() {
      var cats = {};
      Object.keys(catBoxes).forEach(function (k) { cats[k] = catBoxes[k].checked; });
      return Stamp.mergeConfig({
        enabled: en.input.checked, logos: logoSel.value,
        showDateTime: dt.input.checked, showCoords: co.input.checked, showMap: mp.input.checked,
        categories: cats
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
    [en, dt, co, mp].forEach(function (c) { c.input.onchange = redraw; });
    logoSel.onchange = redraw;
    Object.keys(catBoxes).forEach(function (k) { catBoxes[k].onchange = redraw; });

    A.view.appendChild(h("div", { class: "card2" }, A.btn("Save", async function () {
      try {
        await Stamp.save(db, collect());
        msg.className = "msg ok"; msg.textContent = "Saved. Photos taken from now on use this stamp.";
      } catch (e) {
        var m = (e && e.message) || String(e);
        msg.className = "msg bad";
        msg.textContent = /row-level security|permission denied/i.test(m) ? "The database refused the change." : m;
      }
    })));
    A.view.appendChild(A.backBtn());
    redraw();
  }
  A.routes.push({ hash: "#photostamp", page: "photo_stamp", fn: show });
})(window);
