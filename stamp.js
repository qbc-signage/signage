/* Photo stamp: draws date+time, GPS coordinates, a small map inset and the Ashghal/QBC
   logos onto the photo canvas at capture time (GPS-map-camera style, like Saleem's sample).
   Config lives in app_settings under key 'photo_stamp' (JSON) and is edited on the
   Photo stamp settings page (Head Manager). The last loaded config is cached on the
   device, so stamping also works offline; the map inset only appears when the phone
   can reach the tile server. Stamping problems never block a photo: callers wrap
   Stamp.apply in try/catch and the map silently drops out when tiles cannot load.
   Pure helpers (dates, coordinates, tile math, config merge) also run in Node for tests. */
(function (root) {
  "use strict";
  var KEY = "photo_stamp";
  var CACHE = "photo_stamp_cfg";
  var TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"; // same tiles the survey map already uses
  var TILE_SIZE = 256, MAP_ZOOM = 17, MAP_TIMEOUT = 2500;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  var DEFAULTS = { enabled: true, logos: "both", showDateTime: true, showCoords: true, showMap: true, categories: {} };

  function mergeConfig(raw) {
    var c = (raw && typeof raw === "object") ? raw : {};
    return {
      enabled: c.enabled !== false,
      logos: ["both", "ashghal", "qbc", "none"].indexOf(c.logos) >= 0 ? c.logos : "both",
      showDateTime: c.showDateTime !== false,
      showCoords: c.showCoords !== false,
      showMap: c.showMap !== false,
      categories: (c.categories && typeof c.categories === "object") ? c.categories : {}
    };
  }

  // "16 Dec 2026 8:55:46 am" - Qatar time (fixed UTC+3, no daylight saving)
  function fmtStampDate(takenAt) {
    var t = new Date((Number(takenAt) || Date.now()) + 3 * 3600 * 1000);
    var hr = t.getUTCHours(), ap = hr < 12 ? "am" : "pm", h12 = hr % 12 || 12;
    function p2(n) { return (n < 10 ? "0" : "") + n; }
    return t.getUTCDate() + " " + MONTHS[t.getUTCMonth()] + " " + t.getUTCFullYear() +
      " " + h12 + ":" + p2(t.getUTCMinutes()) + ":" + p2(t.getUTCSeconds()) + " " + ap;
  }

  // "25.1281N 51.1545E"
  function fmtCoords(lat, lng) {
    if (lat == null || lng == null || lat === "" || lng === "") return "";
    lat = Number(lat); lng = Number(lng);
    if (!isFinite(lat) || !isFinite(lng)) return "";
    return Math.abs(lat).toFixed(4) + (lat >= 0 ? "N" : "S") + " " + Math.abs(lng).toFixed(4) + (lng >= 0 ? "E" : "W");
  }

  // Slippy-map tile plan for an inset of w x h canvas pixels centred on lat/lng.
  function tilePlan(lat, lng, zoom, w, h) {
    var n = Math.pow(2, zoom), scale = TILE_SIZE * n;
    var px = (lng + 180) / 360 * scale;
    var siny = Math.max(-0.9999, Math.min(0.9999, Math.sin(lat * Math.PI / 180)));
    var py = (0.5 - Math.log((1 + siny) / (1 - siny)) / (4 * Math.PI)) * scale;
    var left = px - w / 2, top = py - h / 2;
    var tiles = [];
    for (var tx = Math.floor(left / TILE_SIZE); tx <= Math.floor((left + w) / TILE_SIZE); tx++) {
      for (var ty = Math.floor(top / TILE_SIZE); ty <= Math.floor((top + h) / TILE_SIZE); ty++) {
        if (ty < 0 || ty >= n) continue;
        var wx = ((tx % n) + n) % n;
        tiles.push({ url: TILE_URL.replace("{z}", zoom).replace("{x}", wx).replace("{y}", ty),
          dx: Math.round(tx * TILE_SIZE - left), dy: Math.round(ty * TILE_SIZE - top) });
      }
    }
    return { tiles: tiles, markerX: Math.round(w / 2), markerY: Math.round(h / 2) };
  }

  // ---- config state -------------------------------------------------------------
  var cfg = null;
  function readCache() {
    try { var s = root.localStorage && root.localStorage.getItem(CACHE); return s ? mergeConfig(JSON.parse(s)) : null; }
    catch (e) { return null; }
  }
  function get() { if (!cfg) cfg = readCache() || mergeConfig(null); return cfg; }
  async function load(db) {
    try {
      var r = await db.from("app_settings").select("value").eq("key", KEY).maybeSingle();
      if (!r.error && r.data && r.data.value) {
        cfg = mergeConfig(JSON.parse(r.data.value));
        try { root.localStorage && root.localStorage.setItem(CACHE, JSON.stringify(cfg)); } catch (e) { /* ignore */ }
      }
    } catch (e) { /* keep the cached / default config */ }
    return get();
  }
  async function save(db, next) {
    var merged = mergeConfig(next);
    var r = await db.from("app_settings").upsert({ key: KEY, value: JSON.stringify(merged) });
    if (r.error) throw r.error;
    cfg = merged;
    try { root.localStorage && root.localStorage.setItem(CACHE, JSON.stringify(cfg)); } catch (e) { /* ignore */ }
    return merged;
  }
  // Effective config for one photo category, or null when this photo is not stamped.
  function forCategory(cat) {
    var c = get();
    if (!c.enabled) return null;
    if (cat && c.categories[cat] === false) return null;
    if (!c.showDateTime && !c.showCoords && !c.showMap && c.logos === "none") return null;
    return c;
  }

  // ---- drawing ------------------------------------------------------------------
  function loadImage(src, timeout) {
    return new Promise(function (res) {
      var done = false, img = new Image();
      img.crossOrigin = "anonymous";
      var to = setTimeout(function () { if (!done) { done = true; res(null); } }, timeout || MAP_TIMEOUT);
      img.onload = function () { if (!done) { done = true; clearTimeout(to); res(img); } };
      img.onerror = function () { if (!done) { done = true; clearTimeout(to); res(null); } };
      img.src = src;
    });
  }
  var logoImgs = {};
  function logo(kind) { // kind: 'ashghal' | 'qbc'
    if (!logoImgs[kind]) {
      var src = kind === "ashghal" ? root.LOGO_ASHGHAL : root.LOGO_QBC;
      logoImgs[kind] = src ? loadImage(src, 5000) : Promise.resolve(null);
    }
    return logoImgs[kind];
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Map inset at (x, y) sized w x h. Returns false (and draws nothing) when tiles cannot load.
  async function drawMap(ctx, x, y, w, h, lat, lng) {
    var plan = tilePlan(lat, lng, MAP_ZOOM, w, h);
    var imgs = await Promise.all(plan.tiles.map(function (t) { return loadImage(t.url, MAP_TIMEOUT); }));
    if (!imgs.some(function (im) { return !!im; })) return false;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = "#e8e8e8"; ctx.fillRect(x, y, w, h);
    for (var i = 0; i < plan.tiles.length; i++) {
      if (imgs[i]) ctx.drawImage(imgs[i], x + plan.tiles[i].dx, y + plan.tiles[i].dy);
    }
    // marker on the photo's position (the inset is centred on it)
    ctx.beginPath(); ctx.arc(x + plan.markerX, y + plan.markerY, Math.max(4, Math.round(w * 0.03)), 0, Math.PI * 2);
    ctx.fillStyle = "#d93025"; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
    // tile credit, bottom-right of the inset
    var fs = Math.max(9, Math.round(w * 0.05)), label = "© OpenStreetMap contributors";
    ctx.font = fs + "px Arial, sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    var tw = ctx.measureText(label).width;
    ctx.fillStyle = "rgba(255,255,255,0.8)"; ctx.fillRect(x + w - tw - 8, y + h - fs - 6, tw + 8, fs + 6);
    ctx.fillStyle = "#333"; ctx.fillText(label, x + w - tw - 4, y + h - 6);
    ctx.restore();
    ctx.save();
    ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    ctx.restore();
    return true;
  }

  // Draw the stamp onto an already-sized photo canvas. meta: { lat, lng, takenAt, category }.
  async function apply(canvas, meta, cfgIn) {
    var cfg = cfgIn || get();
    if (!cfg || !cfg.enabled) return;
    var ctx = canvas.getContext("2d");
    var W = canvas.width, H = canvas.height;
    var pad = Math.round(W * 0.012);
    var fs = Math.max(14, Math.round(W * 0.021));
    var lat = meta && meta.lat != null ? Number(meta.lat) : null;
    var lng = meta && meta.lng != null ? Number(meta.lng) : null;
    var hasFix = lat != null && lng != null && isFinite(lat) && isFinite(lng);
    var takenAt = meta && meta.takenAt ? meta.takenAt : Date.now();

    // top-right: date+time line, then the coordinates line (right-aligned white text with a dark outline)
    var lines = [];
    if (cfg.showDateTime) lines.push(fmtStampDate(takenAt));
    if (cfg.showCoords && hasFix) lines.push(fmtCoords(lat, lng));
    if (lines.length) {
      ctx.save();
      ctx.font = "bold " + fs + "px Arial, sans-serif";
      ctx.textAlign = "right"; ctx.textBaseline = "top";
      lines.forEach(function (line, i) {
        var ly = pad + i * Math.round(fs * 1.3);
        ctx.lineWidth = Math.max(2, Math.round(fs / 7)); ctx.strokeStyle = "rgba(0,0,0,0.8)";
        ctx.strokeText(line, W - pad, ly);
        ctx.fillStyle = "#fff"; ctx.fillText(line, W - pad, ly);
      });
      ctx.restore();
    }

    // top-left: small map inset (silently skipped when offline or without a fix)
    if (cfg.showMap && hasFix) {
      var mw = Math.round(W * 0.2), mh = Math.round(mw * 0.75);
      await drawMap(ctx, pad, pad, mw, mh, lat, lng);
    }

    // bottom: Ashghal logo left, Qatar Building Company logo right (matches the approved report branding)
    var want = cfg.logos === "both" ? ["ashghal", "qbc"] : (cfg.logos === "none" ? [] : [cfg.logos]);
    if (want.length) {
      var lh = Math.max(28, Math.round(H * 0.085));
      for (var i = 0; i < want.length; i++) {
        var img = await logo(want[i]);
        if (!img || !img.width) continue;
        var lw = Math.round(img.width * (lh / img.height));
        var bx = want[i] === "qbc" ? W - pad - lw : pad;
        var by = H - pad - lh;
        ctx.save();
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        roundRect(ctx, bx - 5, by - 5, lw + 10, lh + 10, 6); ctx.fill();
        ctx.drawImage(img, bx, by, lw, lh);
        ctx.restore();
      }
    }
  }

  var api = {
    KEY: KEY, TILE_URL: TILE_URL, MAP_ZOOM: MAP_ZOOM, DEFAULTS: DEFAULTS,
    mergeConfig: mergeConfig, fmtStampDate: fmtStampDate, fmtCoords: fmtCoords, tilePlan: tilePlan,
    get: get, load: load, save: save, forCategory: forCategory, apply: apply,
    _reset: function () { cfg = null; logoImgs = {}; }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Stamp = api;
})(typeof window !== "undefined" ? window : globalThis);
