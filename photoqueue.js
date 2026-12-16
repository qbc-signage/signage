/* Photo outbox: photos are saved on the phone first, then uploaded in the background.
   Works with weak or no signal: items stay in IndexedDB until they are uploaded. */
(function (root) {
  "use strict";
  var listeners = [], running = false, returning = false, timer = null, db = null;
  var PERMANENT = /Not your job|Bad owner|Only JPEG|Photo too large|survey no longer exists/i;
  var MAX_TRIES = 8;

  function uuid() {
    if (root.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16);
    });
  }
  function emit() { listeners.slice().forEach(function (f) { try { f(); } catch (e) { /* ignore */ } }); }
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(function () { PQ.process(); }, ms); }
  function isNetwork(e) { return e instanceof TypeError || (typeof navigator !== "undefined" && navigator.onLine === false) || /failed to fetch|network|load failed|timed out|timeout/i.test(String((e && e.message) || e)); }

  var PQ = {
    uuid: uuid,
    init: function (database) {
      db = database;
      if (root.addEventListener) root.addEventListener("online", function () { PQ.process(); });
      PQ.process();
    },
    onChange: function (f) { listeners.push(f); return function () { listeners = listeners.filter(function (x) { return x !== f; }); }; },
    // meta: { ownerType, ownerId, folder, objectid, cmNo, category, side, signNo, lat, lng, takenAt }
    add: async function (meta, blob) {
      var id = uuid();
      await Store.obPut({ id: id, status: "pending", tries: 0, created: Date.now(), meta: meta, blob: blob });
      emit(); PQ.process();
      return id;
    },
    all: function () { return Store.obAll(); },
    retry: async function (id) {
      var items = await Store.obAll();
      for (var i = 0; i < items.length; i++) if (items[i].id === id) { items[i].status = "pending"; items[i].tries = 0; await Store.obPut(items[i]); }
      emit(); PQ.process();
    },
    discard: async function (id) { await Store.obDel(id); emit(); },
    withSurveyReturn: async function (work) {
      async function guard() {
        if (running || returning) throw new Error("Photo sync is running. Wait for it to finish, then review the return again.");
        returning = true;
        try { return await work(); }
        finally { returning = false; schedule(0); }
      }
      if (root.navigator?.locks) return root.navigator.locks.request("signage-photo-outbox", {ifAvailable:true}, function (lock) {
        if (!lock) throw new Error("Photo sync is running on this device. Wait for it to finish, then review the return again.");
        return guard();
      });
      return guard();
    },
    process: async function () {
      if (running || returning || !db) return;
      if (root.navigator?.locks) return root.navigator.locks.request("signage-photo-outbox", {ifAvailable:true}, function (lock) {
        if (!lock) { schedule(1500); return; }
        return processQueue();
      });
      return processQueue();
    }
  };
  async function processQueue() {
      if (running || returning || !db) return;
      running = true;
      var retryLater = false;
      try {
        var items = (await Store.obAll()).sort(function (a, b) { return a.created - b.created; });
        for (var i = 0; i < items.length; i++) {
          var it = items[i], m = it.meta;
          if (it.status === "stuck") continue;
          try {
            if (m.ownerType === "survey" && !it.drive_file_id) {
              var current = await db.from("surveys").select("id").eq("id",m.ownerId).eq("objectid",m.objectid).maybeSingle();
              if (current.error) throw current.error;
              if (!current.data) throw new Error("This survey no longer exists or is not accessible. Review the photo with Office.");
            }
            if (!it.drive_file_id) {
              var up = await Photos.upload(db, { type: m.ownerType, id: m.ownerId, folder: m.folder }, it.blob, m.category + "_" + it.id + ".jpg");
              it.drive_file_id = up.file_id; await Store.obPut(it);
            }
            var row = {
              owner_type: m.ownerType, owner_id: m.ownerId, objectid: m.objectid || null, cm_no: m.cmNo || null,
              category: m.category, side: m.side || null, sign_no: m.signNo || null,
              drive_file_id: it.drive_file_id, taken_at: new Date(m.takenAt || it.created).toISOString(),
              lat: m.lat == null ? null : m.lat, lng: m.lng == null ? null : m.lng, client_id: it.id
            };
            if (m.surveySignRowId) row.survey_sign_row_id = m.surveySignRowId;
            var ins = await db.from("photos").insert(row);
            if (ins.error && ins.error.code !== "23505") throw ins.error; // 23505 = already saved before
            await Store.obDel(it.id); emit();
          } catch (e) {
            var msg = String((e && e.message) || e);
            if (isNetwork(e)) {   // no signal is not a failure of the photo: keep it, do not count a try, wait for signal
              it.lastError = msg; await Store.obPut(it); emit(); retryLater = true; break;
            }
            it.tries = (it.tries || 0) + 1; it.lastError = msg;
            if (PERMANENT.test(msg) || it.tries >= MAX_TRIES) it.status = "stuck";
            await Store.obPut(it); emit();
            if (isNetwork(e)) { retryLater = true; break; }
            if (it.status !== "stuck") retryLater = true;
          }
        }
      } finally { running = false; }
      if (retryLater) schedule(30000);
  }
  root.PhotoQueue = PQ;
})(typeof window !== "undefined" ? window : globalThis);
