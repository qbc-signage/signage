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
    if (meta && root.Stamp) {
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

  root.Photos = { compress: compress, upload: upload, uploadTest: uploadTest, dataUrl: dataUrl, deleteCm: deleteCm };
})(window);
