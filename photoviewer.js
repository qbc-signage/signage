/* Full-screen photo viewer: tap a photo to see it full screen, pinch or double-tap to zoom,
   drag to pan. Optional "Remove photo" button for flows that allow deleting.
   Also owns the shared lazy thumbnail loader (3 at a time, cached) used by the capture forms. */
(function (root) {
  "use strict";

  // ---- lazy thumbnail loading (shared queue, cached by Drive file id) -------------
  var cache = {}, queue = [], active = 0;
  function pump(db) {
    while (active < 3 && queue.length) {
      (function (job) {
        active++;
        root.Photos.dataUrl(db, job.id).then(function (u) {
          cache[job.id] = u;
          if (job.img._vq === job.id) { job.img.src = u; job.img.removeAttribute("alt"); }
        }, function () { if (job.img._vq === job.id) job.img.alt = "not loaded"; });
        active--; pump(db);
      })(queue.shift());
    }
  }
  function loadInto(db, img, fileId) {
    if (!fileId) { img.alt = "no file"; return; }
    img._vq = fileId;
    if (cache[fileId]) { img.src = cache[fileId]; img.removeAttribute("alt"); return; }
    queue.push({ id: fileId, img: img }); pump(db);
  }

  // ---- full-screen viewer ---------------------------------------------------------
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function btn(text, fn, bg) {
    var b = document.createElement("button");
    b.textContent = text;
    b.style.cssText = "padding:12px 22px;font-size:16px;border:0;border-radius:8px;color:#fff;background:" + bg + ";min-width:110px";
    b.onclick = fn;
    return b;
  }
  function open(opts) {
    opts = opts || {};
    var ov = document.createElement("div");
    ov.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.96);z-index:9999;touch-action:none;overflow:hidden";
    var stage = document.createElement("div");
    stage.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;justify-content:center";
    var img = document.createElement("img");
    img.src = opts.url; img.alt = ""; img.draggable = false;
    img.style.cssText = "max-width:100%;max-height:100%;transform-origin:0 0;user-select:none;-webkit-user-select:none;pointer-events:none";
    stage.appendChild(img); ov.appendChild(stage);

    var scale = 1, tx = 0, ty = 0;
    function apply() { img.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + scale + ")"; img.style.maxWidth = "none"; img.style.maxHeight = "none"; img.style.width = Math.min(stage.clientWidth, img.naturalWidth || stage.clientWidth) + "px"; }
    function reset() { scale = 1; tx = 0; ty = 0; img.style.width = ""; img.style.maxWidth = "100%"; img.style.maxHeight = "100%"; img.style.transform = ""; }
    img.addEventListener("load", function () { if (scale === 1) reset(); });

    var pts = new Map(), baseDist = 0, baseScale = 1, baseTx = 0, baseTy = 0, mid0 = { x: 0, y: 0 }, lastTap = 0, lastTapPos = { x: 0, y: 0 };
    ov.addEventListener("pointerdown", function (e) {
      if (e.target !== ov && e.target !== stage && e.target !== img) return;
      ov.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        var a = Array.from(pts.values());
        baseDist = Math.max(10, Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y));
        baseScale = scale; baseTx = tx; baseTy = ty;
        mid0 = { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 };
      }
    });
    ov.addEventListener("pointermove", function (e) {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        var a = Array.from(pts.values());
        var d = Math.max(10, Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y));
        scale = clamp(baseScale * d / baseDist, 1, 6);
        tx = baseTx + (a[0].x + a[1].x) / 2 - mid0.x; ty = baseTy + (a[0].y + a[1].y) / 2 - mid0.y;
        apply();
      } else if (pts.size === 1 && scale > 1) {
        tx += e.movementX || 0; ty += e.movementY || 0; apply();
      }
    });
    function lift(e) {
      pts.delete(e.pointerId);
      if (pts.size < 2) { baseDist = 0; }
      if (scale === 1) { tx = 0; ty = 0; apply(); }
    }
    ov.addEventListener("pointerup", function (e) {
      var wasSingle = pts.size === 1 && scale >= 1;
      var now = Date.now();
      if (wasSingle && e.target !== ov && e.target !== stage && e.target !== img) { lift(e); return; }
      if (wasSingle && now - lastTap < 350 && Math.hypot(e.clientX - lastTapPos.x, e.clientY - lastTapPos.y) < 40) {
        // double-tap: toggle zoom
        if (scale > 1) { reset(); } else { scale = 2.5; tx = 0; ty = 0; apply(); }
        lastTap = 0;
      } else if (wasSingle) { lastTap = now; lastTapPos = { x: e.clientX, y: e.clientY }; }
      lift(e);
    });
    ov.addEventListener("pointercancel", lift);
    ov.addEventListener("wheel", function (e) {
      e.preventDefault();
      scale = clamp(scale * (e.deltaY < 0 ? 1.2 : 0.84), 1, 6);
      if (scale === 1) { tx = 0; ty = 0; }
      apply();
    }, { passive: false });

    var bar = document.createElement("div");
    bar.style.cssText = "position:absolute;left:0;right:0;bottom:0;display:flex;gap:12px;justify-content:center;padding:14px 16px calc(14px + env(safe-area-inset-bottom));background:linear-gradient(transparent,rgba(0,0,0,.7))";
    var busy = false;
    function close() { ov.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", onKey);
    if (opts.canRemove && opts.onRemove) {
      bar.appendChild(btn(window.SignageLanguage.t("Remove photo"), async function () {
        if (busy) return;
        if (!confirm(window.SignageLanguage.t("Remove this photo? You can take a new one after."))) return;
        busy = true; this.textContent = window.SignageLanguage.t("Removing...");
        try { await opts.onRemove(); close(); }
        catch (e) { busy = false; this.textContent = window.SignageLanguage.t("Remove photo"); alert(window.SignageLanguage.t("Could not remove: {1}",(e.message || e))); }
      }, "#b3261e"));
    }
    bar.appendChild(btn(window.SignageLanguage.t("Close"), close, "#5b6b7f"));
    ov.appendChild(bar);
    document.body.appendChild(ov);
    return { close: close };
  }

  root.Viewer = { open: open, loadInto: loadInto };
})(window);
