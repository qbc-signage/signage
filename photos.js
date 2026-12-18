/* Photo helpers: shrink on the phone, upload to the Drive photo service, read back. */
(function (root) {
  "use strict";
  var TARGET_BYTES = 150 * 1024, MAX_DIM = 1280;

  function toBlob(canvas, q) { return new Promise(function (res) { canvas.toBlob(res, "image/jpeg", q); }); }

  // Shrink any phone photo to a JPEG of about 150 KB (keeps orientation).
  // meta { category, lat, lng, takenAt }: when the Photo stamp settings cover this
  // category, the stamp is drawn onto the photo before the size check below.
  async function compress(file, meta) {
    var bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    var scale = Math.min(1, MAX_DIM / Math.max(bmp.width, bmp.height));
    var canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    if (bmp.close) bmp.close();
    if(meta?.imported){
      // Label the final file, so downloads and proposal copies retain provenance.
      // This is a new footer, not an overlay on any part of the sign.
      var base=canvas, footer=Math.min(56,Math.max(29,Math.round(base.width*.07)));
      canvas=document.createElement('canvas');canvas.width=base.width;canvas.height=base.height+footer;
      var c=canvas.getContext('2d');c.drawImage(base,0,0);c.fillStyle='#172333';c.fillRect(0,base.height,base.width,footer);
      c.fillStyle='#fff';c.textAlign='center';c.textBaseline='middle';c.font='bold '+Math.max(10,Math.min(26,Math.round(footer*.43)))+'px sans-serif';
      c.fillText('IMPORTED FROM PHONE / مستوردة من الهاتف',base.width/2,base.height+footer/2,Math.max(1,base.width-12));
    }else if (meta && root.Stamp) {
      try { var sc = root.Stamp.forCategory(meta.category); if (sc) await root.Stamp.apply(canvas, meta, sc); }
      catch (e) { /* a stamp problem never blocks the photo */ }
    }
    var q = 0.8, blob = await toBlob(canvas, q);
    while (blob.size > TARGET_BYTES && q > 0.35) { q -= 0.1; blob = await toBlob(canvas, q); }
    return blob;
  }

  function toBase64(blob) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result).split(",")[1]); };
      r.onerror = function () { rej(new Error("Could not read photo")); };
      r.readAsDataURL(blob);
    });
  }

  function authError(msg) { var e = new Error(msg); e.auth = true; return e; }   // e.auth marks sign-in failures, so pages can say so instead of blaming Drive
  async function call(db, body) {
    var s = await db.auth.getSession();
    if (!s.data.session) throw authError("Not signed in");
    body.token = s.data.session.access_token;
    // text/plain keeps this a "simple" request (no browser pre-check needed)
    var r = await fetch(window.APP_CONFIG.PHOTO_URL, { method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
    if (r.status === 401 || r.status === 403) throw authError("Sign-in expired (" + r.status + ")");
    var j = await r.json();
    if (!j.ok) {
      if (j.error && /token|auth|sign.?in|jwt|expired|unauthorized/i.test(String(j.error))) throw authError(j.error);
      throw new Error(j.error || "Photo service error");
    }
    return j;
  }

  // owner: { type: 'survey'|'install'|'scrap', id: uuid, folder: 'OBJECTID or CM no' }
  async function upload(db, owner, blob, filename) {
    return call(db, { action: "upload", owner_type: owner.type, owner_id: owner.id, folder: owner.folder,
      filename: filename, mime: "image/jpeg", data: await toBase64(blob) });
  }
  async function uploadTest(db, blob, filename) {
    return call(db, { action: "test_upload", filename: filename, mime: "image/jpeg", data: await toBase64(blob) });
  }
  async function dataUrl(db, fileId) {
    var j = await call(db, { action: "get", file_id: fileId });
    return "data:" + j.mime + ";base64," + j.data;
  }

  // 60-day clean-up for one CM (Office only; the script re-checks the rules itself)
  async function deleteCm(db, cmNo) { return call(db, { action: "delete_cm_photos", cm_no: cmNo }); }

  // Soft-delete one photo. The server (remove_photo RPC) checks role/team and that the work
  // is not submitted yet, and writes the audit row. Returns null on success, else the error text.
  async function remove(db, photoId) {
    var r = await db.rpc("remove_photo", { p_photo_id: photoId });
    if (r.error) return r.error.message || "Remove failed.";
    return r.data || null;
  }

  // ---- capture-time location ------------------------------------------------------
  var FIX_KEY = "photos_last_fix", lastChainAt = 0, lastChainFix = null;
  function readStoredFix() {
    try {
      var c = JSON.parse(root.localStorage.getItem(FIX_KEY) || "null");
      return (c && isFinite(c.lat) && isFinite(c.lng) && c.at) ? c : null;
    } catch (e) { return null; }
  }
  function storeFix(f) { try { root.localStorage.setItem(FIX_KEY, JSON.stringify(f)); } catch (e) { /* ignore */ } }
  function onceGeo(opts) {
    return new Promise(function (res) {
      if (typeof navigator === "undefined" || !navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition(function (p) {
        res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() });
      }, function () { res(null); }, opts);
    });
  }
  // Best available fix for a photo: a fresh GPS reading; when that fails (indoors, no signal),
  // the browser's cached position, then the last stored fix. Cached positions are accepted up to
  // 24 h old, like GPS camera apps do. A fix less than 5 minutes old is reused as-is, and a fully
  // failed chain is not retried for 2 minutes, so indoor captures stay quick.
  async function locate(prev) {
    var now = Date.now();
    if (prev && prev.at && now - prev.at < 5 * 60000) return prev;
    if (now - lastChainAt < 2 * 60000) return lastChainFix || prev || readStoredFix();
    var fix = await onceGeo({ enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    if (!fix) fix = await onceGeo({ enableHighAccuracy: false, timeout: 5000, maximumAge: 24 * 3600000 });
    if (!fix && prev && prev.at && now - prev.at < 24 * 3600000) fix = prev;
    if (!fix) { var c = readStoredFix(); if (c && now - c.at < 24 * 3600000) fix = c; }
    lastChainAt = Date.now(); lastChainFix = fix;
    if (fix) { if (!fix.at) fix.at = now; storeFix(fix); }
    return fix;
  }

  root.Photos = { compress: compress, upload: upload, uploadTest: uploadTest, dataUrl: dataUrl, deleteCm: deleteCm, remove: remove, locate: locate };
})(window);
