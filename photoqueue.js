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
    // meta: { ownerType, ownerId, folder, objectid, cmNo, category, side, signNo, lat, lng, takenAt, importedFromPhone }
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
    discardReflective: async function(id, actor) {
      async function discardStuck() {
        if (running || returning) throw new Error('Photo sync busy');
        returning=true;
        try {var it=(await Store.obAll()).find(function(row){return row.id===id;});
          if (it?.status==='stuck' && (it.meta.reflective||it.meta.chromaticity)?.actor===actor && root.App.getMe()?.email===actor) {await Store.obDel(id);emit();}}
        finally {returning=false;schedule(0);}
      }
      return root.navigator?.locks ? root.navigator.locks.request('signage-photo-outbox',{ifAvailable:true},function(lock){if(!lock)throw new Error('Photo sync busy');return discardStuck();}):discardStuck();
    },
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
          var it = items[i], m = it.meta, meter=m.reflective||m.chromaticity;
          if (it.status === "stuck") continue;
          if (meter && (root.navigator?.onLine===false || root.App.getMe()?.email!==meter.actor || root.App.getMe()?.role!=="install")) continue;
          try {
            if (m.ownerType === "survey" && !it.drive_file_id) {
              var current = await db.from("surveys").select("id").eq("id",m.ownerId).eq("objectid",m.objectid).maybeSingle();
              if (current.error) throw current.error;
              if (!current.data) throw new Error("This survey no longer exists or is not accessible. Review the photo with Office.");
            }
            if (!it.drive_file_id && meter) {
              var t0=meter, gate=await db.rpc(m.chromaticity?'signage_install_chromaticity_enabled':'signage_install_reflective_enabled');
              if(gate.error)throw gate.error;
              if(gate.data!==true)throw {code:'42501',message:'The meter test is not enabled for this account.'};
              if(m.importedFromPhone===true){
                const access=await db.rpc('signage_reflectivity_preview_access');
                if(access.error)throw access.error;
                if(access.data!=='install')throw {code:'42501',message:'The reflectivity comparison pilot is unavailable.'};
                const gallery=await db.from('phone_photo_access').select('enabled').eq('email',t0.actor).maybeSingle();
                if(gallery.error)throw gallery.error;
                if(gallery.data?.enabled!==true)throw {code:'42501',message:'Choose from phone is unavailable. Photo kept on this phone.'};
              }
              var job=await db.from('install_jobs').select('id,team,status,returned_at').eq('id',m.ownerId).maybeSingle();
              if(job.error)throw job.error;
              if(!job.data || job.data.team!==t0.team || (job.data.returned_at||null)!==(t0.returnedAt||null) || !['not_started','in_progress'].includes(job.data.status)
                  || root.App.getMe()?.email!==t0.actor)throw {code:'42501',message:'This installation assignment changed. Test kept on this phone.'};
            }
            if (!it.drive_file_id) {
              var up = await Photos.upload(db, { type: meter ? 'install' : m.ownerType, id: m.ownerId, folder: m.folder }, it.blob, m.category + "_" + it.id + ".jpg");
              it.drive_file_id = up.file_id; await Store.obPut(it);
            }
            var row = {
              owner_type: m.ownerType, owner_id: m.ownerId, objectid: m.objectid || null, cm_no: m.cmNo || null,
              category: m.category, side: m.side || null, sign_no: m.signNo || null,
              drive_file_id: it.drive_file_id, taken_at: new Date(m.takenAt || it.created).toISOString(),
              lat: m.lat == null ? null : m.lat, lng: m.lng == null ? null : m.lng, client_id: it.id
            };
            if(m.importedFromPhone===true){row.imported_from_phone=true;row.taken_at=null;row.lat=null;row.lng=null;}
            if (m.surveySignRowId) row.survey_sign_row_id = m.surveySignRowId;
            if (meter) {
              const t=meter;
              if(root.App.getMe()?.email!==t.actor)continue;
              var saved=await db.rpc(m.chromaticity?'signage_install_save_chromaticity_test':t.gradingSession?'signage_reflectivity_grade_save':'signage_install_save_reflective_test',{...(!m.chromaticity&&t.gradingSession?{p_session:t.gradingSession}:{}),p_job:m.ownerId,p_sign:t.proposalSignId,p_team:t.team,p_returned_at:t.returnedAt||null,
                p_client:it.id,p_drive:it.drive_file_id,p_taken_at:row.taken_at,p_lat:row.lat,p_lng:row.lng,p_test:m.importedFromPhone===true?{...t.test,imported_from_phone:true}:t.test});
              if(saved.error||!saved.data)throw saved.error||Error('The test receipt could not be confirmed.');
            } else {
              var ins = await db.from("photos").insert(row);
              if (ins.error && ins.error.code !== "23505") throw ins.error; // 23505 = already saved before
            }
            await Store.obDel(it.id); emit();
          } catch (e) {
            var msg = String((e && e.message) || e);
            if (isNetwork(e)) {   // no signal is not a failure of the photo: keep it, do not count a try, wait for signal
              it.lastError = msg; await Store.obPut(it); emit(); retryLater = true; break;
            }
            it.tries = (it.tries || 0) + 1; it.lastError = msg;
            if (PERMANENT.test(msg) || (meter && ["42501","22023","23514","22008"].includes(e?.code)) || it.tries >= MAX_TRIES) it.status = "stuck";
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
