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
  // Base map styles for the inset. All free, no key, CORS-clean (verified Dec 16).
  // 'overlay' tiles (labels) are drawn on top of the base tiles for hybrid styles.
  // Rejected for this area / terms: Carto (API key now required), Esri Topo + NatGeo + gray canvas
  // (no tiles at z17 around Al Wakrah), OSM HOT (too close to osm), CyclOSM (bike-focused).
  var ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
  var MAP_STYLES = {
    street: { url: ESRI + "World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      credit: "Esri, HERE, Garmin, © OpenStreetMap contributors" },
    satellite: { url: ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}",
      credit: "Esri, Maxar, Earthstar Geographics" },
    hybrid: { url: ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}",
      overlay: ESRI + "Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
      credit: "Esri, Maxar, Earthstar Geographics" },
    topo: { url: "https://a.tile.opentopomap.org/{z}/{x}/{y}.png",
      credit: "© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)" },
    osm: { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      credit: "© OpenStreetMap contributors" }
  };
  var TILE_URL = MAP_STYLES.street.url;
  var MAP_CREDIT = MAP_STYLES.street.credit;
  var TILE_SIZE = 256, MAP_ZOOM = 17, MAP_TIMEOUT = 2500;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  var DEFAULTS = { enabled: true, logos: "both", showDateTime: true, showCoords: true, showMap: true, categories: {} };

  // ---- config ---------------------------------------------------------------------
  // Slots: tl tr bl br bc (bottom-center). Each holds one element:
  // 'map' | 'text' | 'none' | 'logo:ashghal' | 'logo:qbc' | 'logo:custom:<id>'.
  // 'map' and 'text' can each appear in one slot only; logos may repeat.
  var SLOTS = ["tl", "tr", "bl", "br", "bc"];
  function validLogo(x) {
    return (x && typeof x.data === "string" && x.data.indexOf("data:image/") === 0)
      ? { id: String(x.id || "l" + x.data.length), name: String(x.name || "logo"), data: x.data } : null;
  }
  function validElement(v, logos) {
    if (v === "map" || v === "text") return v;
    if (v === "logo:ashghal" || v === "logo:qbc") return v;
    if (typeof v === "string" && v.indexOf("logo:custom:") === 0 &&
        logos.some(function (l) { return "logo:custom:" + l.id === v; })) return v;
    return "none";
  }
  function mergeConfig(raw) {
    var c = (raw && typeof raw === "object") ? raw : {};
    var logos = Array.isArray(c.customLogos) ? c.customLogos.map(validLogo).filter(Boolean) : [];
    var legacy = validLogo(c.customLogo);
    if (legacy && !logos.some(function (l) { return l.data === legacy.data; })) logos.push(legacy);
    var scale = Number(c.sizeScale);
    var slotSizes = {};
    SLOTS.forEach(function (s) {
      var v = c.slotSizes && c.slotSizes[s] != null ? Number(c.slotSizes[s]) : 1;
      slotSizes[s] = isFinite(v) ? Math.min(2, Math.max(0.5, v)) : 1;
    });
    var slots = {};
    if (c.slots && typeof c.slots === "object") {
      SLOTS.forEach(function (s) { slots[s] = validElement(c.slots[s], logos); });
    } else {
      // migrate a v1 config (mapPos/textPos/logosEdge/logos/customLogo), default = the classic layout
      SLOTS.forEach(function (s) { slots[s] = "none"; });
      function free(preferred) {
        for (var i = 0; i < preferred.length; i++) if (slots[preferred[i]] === "none") return preferred[i];
        return null;
      }
      var mp = SLOTS.indexOf(c.mapPos) >= 0 && c.mapPos !== "bc" ? c.mapPos : "tl";
      var tp = SLOTS.indexOf(c.textPos) >= 0 && c.textPos !== "bc" ? c.textPos : "tr";
      if (c.showMap !== false) { slots[mp] = "map"; }
      var ts = slots[tp] === "none" ? tp : free([tp, "tr", "tl", "br", "bl"]);
      if (ts) slots[ts] = "text";
      var edge = c.logosEdge === "top" ? ["tl", "tr"] : ["bl", "br"];
      var want = c.logos === "both" || c.logos == null ? ["logo:ashghal", "logo:qbc"]
        : c.logos === "none" ? []
        : c.logos === "custom" ? ["logo:custom:" + (legacy ? legacy.id : "")]
        : ["logo:" + c.logos];
      want.forEach(function (w) {
        if (w.indexOf("logo:custom:") === 0 && !legacy) return;
        var s = free(w.indexOf("logo:custom:") === 0 ? ["bc", "bl", "br", "tl", "tr"] : [edge[0], edge[1], "bl", "br", "tl", "tr", "bc"]);
        if (s) slots[s] = w;
      });
    }
    // map and text at most once each
    var seen = {};
    SLOTS.forEach(function (s) {
      var v = slots[s];
      if (v === "map" || v === "text") { if (seen[v]) slots[s] = "none"; else seen[v] = true; }
    });
    return {
      enabled: c.enabled !== false,
      showDateTime: c.showDateTime !== false,
      showCoords: c.showCoords !== false,
      categories: (c.categories && typeof c.categories === "object") ? c.categories : {},
      sizeScale: isFinite(scale) ? Math.min(1.6, Math.max(0.6, scale)) : 1,
      mapZoom: (function () { var z = Math.round(Number(c.mapZoom)); return isFinite(z) ? Math.min(17, Math.max(15, z)) : 17; })(),
      mapStyle: MAP_STYLES[c.mapStyle] ? c.mapStyle : "street",
      slotSizes: slotSizes,
      slots: slots,
      customLogos: logos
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
  function tilePlan(lat, lng, zoom, w, h, tmpl) {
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
        tiles.push({ url: (tmpl || TILE_URL).replace("{z}", zoom).replace("{x}", wx).replace("{y}", ty),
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
    var any = SLOTS.some(function (s) { return c.slots[s] !== "none"; });
    if (!any) return null;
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
  function logo(kind, cfg) { // kind: 'logo:ashghal' | 'logo:qbc' | 'logo:custom:<id>'
    var src = null;
    if (kind === "logo:ashghal") src = root.LOGO_ASHGHAL;
    else if (kind === "logo:qbc") src = root.LOGO_QBC;
    else if (kind.indexOf("logo:custom:") === 0) {
      var id = kind.slice(12), found = (cfg.customLogos || []).filter(function (l) { return l.id === id; })[0];
      src = found ? found.data : null;
    }
    if (!src) return Promise.resolve(null);
    if (!logoImgs[kind]) logoImgs[kind] = loadImage(src, 5000);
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
  async function drawMap(ctx, x, y, w, h, lat, lng, zoom, styleKey) {
    var style = MAP_STYLES[styleKey] || MAP_STYLES.street;
    var plan = tilePlan(lat, lng, zoom || MAP_ZOOM, w, h, style.url);
    var imgs = await Promise.all(plan.tiles.map(function (t) { return loadImage(t.url, MAP_TIMEOUT); }));
    if (!imgs.some(function (im) { return !!im; })) return false;
    var oplan = null, oimgs = [];
    if (style.overlay) {
      oplan = tilePlan(lat, lng, zoom || MAP_ZOOM, w, h, style.overlay);
      oimgs = await Promise.all(oplan.tiles.map(function (t) { return loadImage(t.url, MAP_TIMEOUT); }));
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = "#e8e8e8"; ctx.fillRect(x, y, w, h);
    for (var i = 0; i < plan.tiles.length; i++) {
      if (imgs[i]) ctx.drawImage(imgs[i], x + plan.tiles[i].dx, y + plan.tiles[i].dy);
    }
    if (oplan) for (var j = 0; j < oplan.tiles.length; j++) {
      if (oimgs[j]) ctx.drawImage(oimgs[j], x + oplan.tiles[j].dx, y + oplan.tiles[j].dy);
    }
    // marker on the photo's position (the inset is centred on it)
    ctx.beginPath(); ctx.arc(x + plan.markerX, y + plan.markerY, Math.max(4, Math.round(w * 0.03)), 0, Math.PI * 2);
    ctx.fillStyle = "#d93025"; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
    // tile credit, bottom-right of the inset (shrinks to fit the inset width)
    var label = style.credit, fs = Math.max(7, Math.round(w * 0.05));
    ctx.font = fs + "px Arial, sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    var tw = ctx.measureText(label).width;
    while (tw > w - 10 && fs > 7) { fs -= 1; ctx.font = fs + "px Arial, sans-serif"; tw = ctx.measureText(label).width; }
    ctx.fillStyle = "rgba(255,255,255,0.8)"; ctx.fillRect(x + w - tw - 8, y + h - fs - 6, tw + 8, fs + 6);
    ctx.fillStyle = "#333"; ctx.fillText(label, x + w - tw - 4, y + h - 6);
    ctx.restore();
    ctx.save();
    ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    ctx.restore();
    return true;
  }

  // Draw the stamp onto an already-sized photo canvas. meta: { lat, lng, takenAt, category }.
  // Layout: five slots (tl tr bl br bc), each assigned by the Head Manager on the settings page.
  async function apply(canvas, meta, cfgIn) {
    var cfg = cfgIn || get();
    if (!cfg || !cfg.enabled) return;
    var ctx = canvas.getContext("2d");
    var W = canvas.width, H = canvas.height;
    var sc = cfg.sizeScale || 1;
    var pad = Math.round(W * 0.012 * sc);
    var fs = Math.max(13, Math.round(W * 0.021 * sc));
    var lat = meta && meta.lat != null ? Number(meta.lat) : null;
    var lng = meta && meta.lng != null ? Number(meta.lng) : null;
    var hasFix = lat != null && lng != null && isFinite(lat) && isFinite(lng);
    var takenAt = meta && meta.takenAt ? meta.takenAt : Date.now();
    var lineH = Math.round(fs * 1.3);

    var lines = [];
    if (cfg.showDateTime) lines.push(fmtStampDate(takenAt));
    if (cfg.showCoords && hasFix) lines.push(fmtCoords(lat, lng));

    function rect(s, w, h) {
      switch (s) {
        case "tl": return { x: pad, y: pad };
        case "tr": return { x: W - pad - w, y: pad };
        case "bl": return { x: pad, y: H - pad - h };
        case "br": return { x: W - pad - w, y: H - pad - h };
        default:  return { x: Math.round((W - w) / 2), y: H - pad - h }; // bc
      }
    }

    for (var i = 0; i < SLOTS.length; i++) {
      var s = SLOTS[i], el = cfg.slots[s];
      if (el === "none") continue;
      var ss = (cfg.slotSizes && cfg.slotSizes[s]) || 1;   // per-slot size, on top of the global scale
      if (el === "map") {
        if (!hasFix) continue; // no fix: the slot stays empty (time + logos still stamp)
        var mw = Math.round(W * 0.2 * sc * ss), mh = Math.round(mw * 0.75);
        var mr = rect(s, mw, mh);
        await drawMap(ctx, mr.x, mr.y, mw, mh, lat, lng, cfg.mapZoom, cfg.mapStyle);
      } else if (el === "text") {
        if (!lines.length) continue;
        var sfs = Math.max(12, Math.round(fs * ss)), slh = Math.round(sfs * 1.3);
        var tr = rect(s, 0, lines.length * slh);
        var align = s === "bc" ? "center" : (s[1] === "r" ? "right" : "left");
        var tx = s === "bc" ? Math.round(W / 2) : (s[1] === "r" ? W - pad : pad);
        ctx.save();
        ctx.font = "bold " + sfs + "px Arial, sans-serif";
        ctx.textAlign = align; ctx.textBaseline = "top";
        lines.forEach(function (line, li) {
          var ly = tr.y + li * slh;
          ctx.lineWidth = Math.max(2, Math.round(sfs / 7)); ctx.strokeStyle = "rgba(0,0,0,0.8)";
          ctx.strokeText(line, tx, ly);
          ctx.fillStyle = "#fff"; ctx.fillText(line, tx, ly);
        });
        ctx.restore();
      } else { // a logo
        var img = await logo(el, cfg);
        if (!img || !img.width) continue;
        var slh2 = Math.max(22, Math.round(H * 0.085 * sc * ss));
        var lw = Math.round(img.width * (slh2 / img.height));
        var lr = rect(s, lw, slh2);
        ctx.save();
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        roundRect(ctx, lr.x - 5, lr.y - 5, lw + 10, slh2 + 10, 6); ctx.fill();
        ctx.drawImage(img, lr.x, lr.y, lw, slh2);
        ctx.restore();
      }
    }
  }

  var api = {
    KEY: KEY, TILE_URL: TILE_URL, MAP_STYLES: MAP_STYLES, MAP_ZOOM: MAP_ZOOM, DEFAULTS: DEFAULTS, SLOTS: SLOTS,
    mergeConfig: mergeConfig, fmtStampDate: fmtStampDate, fmtCoords: fmtCoords, tilePlan: tilePlan,
    get: get, load: load, save: save, forCategory: forCategory, apply: apply,
    _reset: function () { cfg = null; logoImgs = {}; }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Stamp = api;
})(typeof window !== "undefined" ? window : globalThis);
