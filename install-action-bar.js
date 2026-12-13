/* Installation team (phone): own jobs, job page with required photos, offline drafts, submit when everything is recorded. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;
  var lastFix = null;
  var syncing = {};
  var listeners = [];

  // ---------- small helpers ----------
  function qatarDay(v) { return v ? String(v).slice(0, 10) : ""; }
  function isNetErr(e) { return e instanceof TypeError || (typeof navigator !== "undefined" && navigator.onLine === false) || /failed to fetch|network|load failed|timed out|timeout/i.test(String((e && e.message) || e)); }
  function dist(a, b) { var R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r; var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2); return 2 * R * Math.asin(Math.sqrt(x)); }
  function fmtDist(m) { return m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(1) + " km"; }
  function getPosition() {
    return new Promise(function (res) {
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition(function (p) { lastFix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; res(lastFix); }, function () { res(null); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    });
  }
  async function kvGet(k) { try { return await Store.kvGet(k); } catch (e) { return null; } }
  async function kvSet(k, v) { try { await Store.kvSet(k, v); } catch (e) { /* ignore */ } }
  async function kvDel(k) { try { await Store.kvDel(k); } catch (e) { /* ignore */ } }
  function onSync(f) { listeners.push(f); return function () { listeners = listeners.filter(function (x) { return x !== f; }); }; }
  function emit() { listeners.slice().forEach(function (f) { try { f(); } catch (e) { /* ignore */ } }); }
  function int(v) { var t = String(v == null ? "" : v).trim(); if (t === "") return null; var n = Number(t); return Number.isInteger(n) && n >= 0 ? n : NaN; }
  function txt(v) { var t = String(v == null ? "" : v).trim(); return t === "" ? null : t; }
  // how many units of a scrap item were removed (old jobs have no qty: treat as 1 when the item is on)
  function scrapQty(job, cat) { var q = Number(cat === "scrap_sign" ? job.scrap_sign_qty : cat === "scrap_post" ? job.scrap_post_qty : job.scrap_foundation_qty); return isFinite(q) && q >= 1 ? Math.min(99, Math.floor(q)) : 1; }

  // ---------- data: jobs list and one job (cached on the phone for offline use) ----------
  async function loadJobs() {
    try {
      var r = await db.from("install_jobs").select("id,cm_no,objectid,team,status,return_reason,returned_at,installer_completed_at").order("cm_no").range(0, 999);
      if (r.error) throw r.error;
      var ids = r.data.map(function (j) { return j.objectid; }), assets = {};
      for (var i = 0; i < ids.length; i += 150) {
        var a = await db.from("assets").select("objectid,zone,lat,lng,sub_category,defect_type").in("objectid", ids.slice(i, i + 150));
        if (a.error) throw a.error; a.data.forEach(function (x) { assets[x.objectid] = x; });
      }
      var pack = { at: Date.now(), jobs: r.data, assets: assets };
      await kvSet("myjobs", pack); return { jobs: r.data, assets: assets, offline: false };
    } catch (e) {
      var c = await kvGet("myjobs");
      if (c) return { jobs: c.jobs, assets: c.assets, offline: true };
      throw e;
    }
  }
  async function loadDetail(jobId) {
    try {
      var jr = await db.from("install_jobs").select("*").eq("id", jobId).maybeSingle();
      if (jr.error) throw jr.error; if (!jr.data) throw new Error("This job is not available to you.");
      var job = jr.data;
      var res = await Promise.all([
        db.from("assets").select("objectid,zone,lat,lng,sub_category,defect_type").eq("objectid", job.objectid).maybeSingle(),
        db.from("proposals").select("id,cm_no,proposed_work,batch").eq("cm_no", job.cm_no).maybeSingle(),
        db.from("factory_records").select("id,cm_no").eq("cm_no", job.cm_no).maybeSingle(),
        db.from("install_items").select("*").eq("job_id", jobId),
        db.from("photos").select("category,sign_no,owner_type").eq("owner_id", jobId).is("removed_at", null),
        db.from("photo_rules").select("category,label,min_count,per,part,owner_type,sort_order,pdf_group").in("owner_type", ["install", "scrap"]).order("sort_order"),
        Signs.load(db, false)]);
      var prop = res[1].data; if (!prop) throw new Error("Proposal not available.");
      var ps = await db.from("proposal_signs").select("id,slot_no,sign_id,qty,post_qty,foundation_qty").eq("proposal_id", prop.id).order("slot_no");
      if (ps.error) throw ps.error;
      var fitems = res[2].data ? (await db.from("factory_items").select("*").eq("factory_id", res[2].data.id)).data || [] : [];
      var counts = {}; (res[4].data || []).forEach(function (p) { var k = p.category + "|" + (p.sign_no || 0); counts[k] = (counts[k] || 0) + 1; });
      var catById = {}; res[6].forEach(function (s) { catById[s.id] = { id: s.id, code: s.code, name: s.name, photo_data: s.photo_data }; });
      var d = { job: job, asset: res[0].data || {}, proposal: prop, signs: ps.data || [], factory: fitems, items: res[3].data || [], counts: counts, rules: res[5].data || [], catalogue: catById, at: Date.now() };
      await kvSet("jobdetail:" + jobId, d); return d;
    } catch (e) {
      var c = await kvGet("jobdetail:" + jobId);
      if (c) { c.offline = true; return c; }
      throw e;
    }
  }

  // ---------- drafts (what the installer typed; kept on the phone until it is saved to the database) ----------
  function draftKey(id) { return "jobdraft:" + id; }
  async function getDraft(id) { return await kvGet(draftKey(id)); }
  async function pendingFor(jobId) {
    var items = await PhotoQueue.all(), m = { total: 0 };
    items.forEach(function (it) { if (it.meta.ownerId === jobId) { var k = it.meta.category + "|" + (it.meta.signNo || 0); m[k] = (m[k] || 0) + 1; m.total++; } });
    return m;
  }

  // sign quantity comes from the proposal; post and foundation quantities come from the FACTORY (0 when the factory entered none)
  function expected(detail, slot) {
    var s = detail.signs.filter(function (x) { return x.slot_no === slot; })[0] || {};
    function fq(kind) { return (detail.factory || []).filter(function (x) { return x.kind === kind && x.slot_no === slot; }).reduce(function (t, x) { return t + (Number(x.qty) || 0); }, 0); }
    return { sign: s.qty || 0, post: fq("post"), foundation: fq("foundation") };
  }
  // what is really counted for a slot: post / foundation are 0 when the factory made none, whatever was typed
  function effective(detail, form, slot) {
    var it = form.items[slot] || {}, ex = expected(detail, slot);
    return { sign_qty: it.sign_qty == null ? 0 : it.sign_qty, post_qty: ex.post > 0 ? (it.post_qty == null ? 0 : it.post_qty) : 0, foundation_qty: ex.foundation > 0 ? (it.foundation_qty == null ? 0 : it.foundation_qty) : 0 };
  }

  // ---------- the rules (same as the database): what is still missing? ----------
  function problems(detail, form, counts, pend, targets) {
    var miss = [];
    function missing(text,key){miss.push(text);if(targets)targets.push(key);}
    detail.signs.forEach(function (s) {
      var ef = effective(detail, form, s.slot_no), ex = expected(detail, s.slot_no), code = (detail.catalogue[s.sign_id] || {}).code || ("slot " + s.slot_no);
      if (ef.sign_qty !== ex.sign) missing("Sign " + s.slot_no + " (" + code + "): installed " + ef.sign_qty + " of " + ex.sign + ".", "field|"+s.slot_no+"|sign_qty");
      if (ef.post_qty !== ex.post) missing("Sign " + s.slot_no + " posts: installed " + ef.post_qty + ", factory quantity " + ex.post + ".", "field|"+s.slot_no+"|post_qty");
      if (ef.foundation_qty !== ex.foundation) missing("Sign " + s.slot_no + " foundations: installed " + ef.foundation_qty + ", factory quantity " + ex.foundation + ".", "field|"+s.slot_no+"|foundation_qty");
    });
    if (!detail.signs.length) missing("The proposal has no signs.", null);
    function have(cat, n) { var k = cat + "|" + (n || 0); return (counts[k] || 0) + (pend[k] || 0); }
    detail.rules.forEach(function (r) {
      if (r.min_count <= 0) return;
      if (r.per === "job") {
        if (r.owner_type === "scrap" && !((r.category === "scrap_sign" && form.job.scrap_sign) || (r.category === "scrap_post" && form.job.scrap_post) || (r.category === "scrap_foundation" && form.job.scrap_foundation))) return;
        var need = r.owner_type === "scrap" ? r.min_count * scrapQty(form.job, r.category) : r.min_count;   // each removed unit needs its own photo
        if (have(r.category, 0) < need) missing("Photos: " + r.label + " " + have(r.category, 0) + " of " + need + ".", "photo|"+r.category+"|0");
      } else {
        detail.signs.forEach(function (s) {
          var it = effective(detail, form, s.slot_no);
          var needed = (r.part === "sign" && it.sign_qty > 0) || (r.part === "post" && it.post_qty > 0) || (r.part === "foundation" && it.foundation_qty > 0) || !r.part;
          if (needed && have(r.category, s.slot_no) < r.min_count) missing("Sign " + s.slot_no + " photo: " + r.label + " " + have(r.category, s.slot_no) + " of " + r.min_count + ".", "photo|"+r.category+"|"+s.slot_no);
        });
      }
    });
    var first = detail.signs.length ? detail.signs[0].slot_no : 1, f1 = form.items[first] || {};
    if (form.job.scrap_sign && !txt(f1.scrap_sign_size)) missing("Scrap sign size is missing.", "field|"+first+"|scrap_sign_size");
    if (form.job.scrap_post && !txt(f1.scrap_post_size)) missing("Scrap post size is missing.", "field|"+first+"|scrap_post_size");
    if (form.job.scrap_foundation && !txt(f1.scrap_foundation_size)) missing("Scrap foundation size is missing.", "field|"+first+"|scrap_foundation_size");
    return miss;
  }

  // ---------- sync: save the draft to the database; submit when asked and every photo is uploaded ----------
  async function syncJob(jobId) {
    if (syncing[jobId] || navigator.onLine === false) return;
    syncing[jobId] = true; var again=false;
    try {
      var d=await getDraft(jobId);if(!d||(!d.dirty&&!d.submitRequested))return;
      var detail = await kvGet("jobdetail:" + jobId); if (!detail) detail = await loadDetail(jobId);
      var me = A.getMe();
      if (d.dirty) {
        var jobPatch = { scrap_sign: !!d.job.scrap_sign, scrap_post: !!d.job.scrap_post, scrap_foundation: !!d.job.scrap_foundation,
          scrap_sign_qty: d.job.scrap_sign ? scrapQty(d.job, "scrap_sign") : 0, scrap_post_qty: d.job.scrap_post ? scrapQty(d.job, "scrap_post") : 0, scrap_foundation_qty: d.job.scrap_foundation ? scrapQty(d.job, "scrap_foundation") : 0, notes: txt(d.job.notes) };
        if (me.role === "install" && detail.job.status === "not_started") jobPatch.status = "in_progress";
        var u = await db.from("install_jobs").update(jobPatch).eq("id", jobId);
        if (u.error) throw u.error;
        if (jobPatch.status) detail.job.status = jobPatch.status;
        for (var i = 0; i < detail.signs.length; i++) {
          var s = detail.signs[i], v = d.items[s.slot_no] || {}, ex = expected(detail, s.slot_no);
          var row = { job_id: jobId, proposal_sign_id: s.id, sign_no: s.slot_no, sign_qty: v.sign_qty || 0, post_qty: ex.post > 0 ? (v.post_qty || 0) : 0, foundation_qty: ex.foundation > 0 ? (v.foundation_qty || 0) : 0,
            sign_size_mm: txt(v.sign_size_mm), sign_thickness_mm: txt(v.sign_thickness_mm), post_height_mm: v.post_height_mm == null ? null : v.post_height_mm, post_mounting_height_mm: v.post_mounting_height_mm == null ? null : v.post_mounting_height_mm,
            post_thickness_mm: txt(v.post_thickness_mm), fnd_l_mm: v.fnd_l_mm == null ? null : v.fnd_l_mm, fnd_w_mm: v.fnd_w_mm == null ? null : v.fnd_w_mm, fnd_h_mm: v.fnd_h_mm == null ? null : v.fnd_h_mm,
            scrap_sign_size: txt(v.scrap_sign_size), scrap_post_size: txt(v.scrap_post_size), scrap_foundation_size: txt(v.scrap_foundation_size), remarks: txt(v.remarks) };
          var up = await db.from("install_items").upsert(row, { onConflict: "job_id,proposal_sign_id" });
          if (up.error) throw up.error;
        }
        d=await Store.kvChange(draftKey(jobId),function(latest){if(latest && latest.editId===d.editId){latest.dirty=false;latest.lastError=null;}return latest;});await kvSet("jobdetail:"+jobId,detail);emit();if(!d)return;if(d.dirty){again=true;return;}
      }
      if (d.submitRequested) {
        var pend = await pendingFor(jobId);
        if (pend.total > 0) return;   // wait: sync runs again when the photos have uploaded
        var submitting=d.editId;var before=await getDraft(jobId);if (!before || before.editId!==submitting || before.dirty) {again=!!before;return;}
        var sub = await db.from("install_jobs").update({ status: "pending_review", submit_lat: d.fix ? d.fix.lat : null, submit_lng: d.fix ? d.fix.lng : null }).eq("id", jobId);
        if(sub.error){if(isNetErr(sub.error))return;await Store.kvChange(draftKey(jobId),function(latest){if(latest && latest.editId===submitting){latest.submitRequested=false;latest.lastError="Submit failed: "+sub.error.message;}return latest;});emit();return;}
        await Store.kvChange(draftKey(jobId),function(latest){if(!latest || latest.editId===submitting)return undefined;latest.submitRequested=false;latest.lastError="The earlier version was submitted. Later changes remain on this phone for review.";return latest;});await kvDel("jobdetail:" + jobId); await kvDel("myjobs"); emit();
      }
    } catch (e) {
      if (!isNetErr(e)) { await Store.kvChange(draftKey(jobId),function(latest){if(latest){latest.lastError="Not saved: "+((e&&e.message)||e);latest.submitRequested=false;}return latest;});emit(); }
    } finally { syncing[jobId]=false;if(again)setTimeout(function(){syncJob(jobId);},0); }
  }
  async function syncAll() {
    var all = [], keys = [];
    try { all = await PhotoQueue.all(); } catch (e) { /* ignore */ }
    var jobs = (await kvGet("myjobs")) || { jobs: [] };
    for (var j of jobs.jobs) await syncJob(j.id);
  }
  window.addEventListener("online", function () { syncAll(); });

  // ================================================================ LIST
  async function showList() {
    A.clear();
    var me = A.getMe();
    var status = h("div", { class: "msg", text: "Loading..." });
    A.view.appendChild(h("h2", { text: "My jobs" })); A.view.appendChild(status);
    var data;
    try { data = await loadJobs(); } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); A.view.appendChild(A.backBtn()); return; }
    status.className = data.offline ? "msg bad" : "msg"; status.textContent = data.offline ? "Offline: showing the jobs saved on this phone." : "";
    var drafts = {};
    for (var j of data.jobs) { var d = await getDraft(j.id); if (d) drafts[j.id] = d; }
    var waiting = Object.keys(drafts).filter(function (k) { return drafts[k].dirty || drafts[k].submitRequested; }).length;
    var search = h("input", { type: "search", placeholder: "Search CM or OBJECTID", class: "full" });
    var list = h("div"), fix = lastFix;
    if (waiting) {
      A.view.appendChild(h("div", { class: "card2" }, h("b", { text: waiting + " job(s) waiting to sync" }), h("p", { class: "note", text: "Your entries are saved on this phone. They are sent when there is signal." }),
        A.btn("Sync now", function () { syncAll().then(showList); }, "small")));
    }
    function row(j) {
      var a = data.assets[j.objectid] || {}, dr = drafts[j.id];
      var d2 = fix && a.lat != null ? dist(fix, { lat: a.lat, lng: a.lng }) : null;
      var item = h("div", { class: "pick" }, h("div", { style: "flex:1" }, h("b", { text: "CM " + j.cm_no }),
        j.status === "in_progress" && !j.return_reason ? h("span", { class: "badge", text: "in progress" }) : null,
        j.return_reason && j.status === "in_progress" ? h("span", { class: "badge", style: "background:#fecaca", text: "returned" }) : null,
        dr && (dr.dirty || dr.submitRequested) ? h("span", { class: "badge", style: "background:#fde68a", text: dr.submitRequested ? "submit waiting" : "not synced" }) : null,
        h("div", { class: "note", text: "OBJECTID " + j.objectid + " | " + [a.zone, a.sub_category].filter(Boolean).join(" - ") + (d2 != null ? " | " + fmtDist(d2) + " away" : "") }),
        j.return_reason && j.status === "in_progress" ? h("div", { class: "bad", text: "Returned: " + j.return_reason }) : null,
        dr && dr.lastError ? h("div", { class: "bad", text: dr.lastError }) : null));
      item.onclick = function () { location.hash = "#install/" + j.id; };
      return item;
    }
    function render() {
      var q = search.value.trim().toLowerCase();
      var vis = data.jobs.filter(function (j) { return !q || (j.cm_no + " " + j.objectid).toLowerCase().indexOf(q) >= 0; });
      var todo = vis.filter(function (j) { return j.status === "not_started" || j.status === "in_progress"; });
      var sub = vis.filter(function (j) { return j.status === "pending_review"; });
      list.replaceChildren();
      list.appendChild(h("h3", { text: "To do (" + todo.length + ")" }));
      todo.forEach(function (j) { list.appendChild(row(j)); });
      if (!todo.length) list.appendChild(h("p", { class: "note", text: "Nothing to do." }));
      list.appendChild(h("h3", { text: "Submitted, waiting for Office (" + sub.length + ")" }));
      sub.forEach(function (j) { var r = row(j); r.onclick = null; r.style.cursor = "default"; list.appendChild(r); });
    }
    search.oninput = render; render();
    A.view.appendChild(search); A.view.appendChild(list);
    A.view.appendChild(A.btn("Find my location", async function () { fix = await getPosition(); render(); }, "grey"));
    A.view.appendChild(A.backBtn());
    getPosition().then(function (f) { if (f) { fix = f; render(); } });
  }

  // ================================================================ JOB PAGE
  var ITEM_NUM = ["sign_qty", "post_qty", "foundation_qty", "post_height_mm", "post_mounting_height_mm", "fnd_l_mm", "fnd_w_mm", "fnd_h_mm"];
  var unsub = [];
  async function showJob(hash) {
    unsub.forEach(function (f) { f(); }); unsub = [];
    A.clear();
    var jobId = hash.slice("#install/".length);
    var me = A.getMe(), isOfficeUser = A.isOffice();
    var hours = await root.SettingsLogic.load(db);   // working-hours window (warn-only outside it)
    var status = h("div", { class: "msg", text: "Loading..." });
    A.view.appendChild(status);
    var detail;
    try { detail = await loadDetail(jobId); } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); A.view.appendChild(backBtn()); return; }
    var job = detail.job, locked = !isOfficeUser && !(job.status === "not_started" || job.status === "in_progress");
    status.className = "msg"; status.textContent = detail.offline ? "Offline: the job is shown from this phone. Everything you enter is saved here and sent later." : "";

    // ---- form state (from the draft if there is one, else from the database)
    var draft = await getDraft(jobId);
    var form = draft ? { job: draft.job, items: draft.items } : { job: { scrap_sign: job.scrap_sign, scrap_sign_qty: job.scrap_sign_qty, scrap_post: job.scrap_post, scrap_post_qty: job.scrap_post_qty, scrap_foundation: job.scrap_foundation, scrap_foundation_qty: job.scrap_foundation_qty, notes: job.notes }, items: {} };
    if (!draft) detail.items.forEach(function (it) { form.items[it.sign_no] = { sign_qty: it.sign_qty, post_qty: it.post_qty, foundation_qty: it.foundation_qty, sign_size_mm: it.sign_size_mm, sign_thickness_mm: it.sign_thickness_mm, post_height_mm: it.post_height_mm, post_mounting_height_mm: it.post_mounting_height_mm, post_thickness_mm: it.post_thickness_mm, fnd_l_mm: it.fnd_l_mm, fnd_w_mm: it.fnd_w_mm, fnd_h_mm: it.fnd_h_mm, scrap_sign_size: it.scrap_sign_size, scrap_post_size: it.scrap_post_size, scrap_foundation_size: it.scrap_foundation_size, remarks: it.remarks }; });
    var counts = detail.counts, photoUi = {}, saveTimer = null;
    if(!locked && !isOfficeUser && !document.getElementById("install-action-css")){var st=h("style",{id:"install-action-css",text:'.install-action-bar{box-sizing:border-box;position:fixed;bottom:0;left:0;right:0;z-index:5;background:white;border-top:1px solid #d7dce5;box-shadow:0 -3px 12px #12263b1a;padding:10px max(16px,env(safe-area-inset-right)) max(9px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));color:#243851}.install-action-detail{min-height:1.2em;margin:3px 0 8px;color:#44546a;font-size:13px;line-height:1.3}.install-action-buttons{display:grid;grid-template-columns:minmax(0,auto) minmax(0,1fr);gap:8px}.install-action-buttons button{margin:0;min-height:44px;padding:6px 8px;line-height:1.2;font-size:15px}.install-action-buttons .grey{background:white;color:#16488b;border:1px solid #b1c5e2}.install-action-buttons button:disabled{background:#f0f2f6;color:#425269;cursor:default}.install-action-keyboard{display:none}.install-action-spacer{min-height:20px}\n@media(min-width:720px){.install-action-bar{max-width:680px;margin:auto;border-radius:10px 10px 0 0}}\n'});document.head.appendChild(st);}
    var fieldTargets={}, actionBar=null, actionStatus, actionDetail, actionNext, submitButton, localSaveFailed=false, localWritePending=false, viewTick=0, editTick=0;
    function notePersist(promise){var seq=++editTick;localWritePending=true;refresh();return promise.then(function(value){if(seq===editTick){localWritePending=false;localSaveFailed=false;}refresh();return value;},function(err){if(seq===editTick){localWritePending=false;localSaveFailed=true;}refresh();throw err;});}
    function keyboardLayout(){if(!actionBar)return;var el=document.activeElement, v=root.visualViewport;actionBar.classList.toggle('install-action-keyboard',!!v && root.innerHeight-v.height>120 && !!el && el.matches('input:not([type=checkbox]):not([type=file]),textarea'));}

    var d0 = draft || { dirty: false, submitRequested: false, lastError: null };
    function persist(extra) {var body=structuredClone({job:form.job,items:form.items}),editId=PhotoQueue.uuid();return notePersist(Store.kvChange(draftKey(jobId),function(latest){return Object.assign(latest||{submitRequested:false,lastError:null},body,{dirty:true,editId:editId},extra||{});}));}
    function changed() {if(locked)return;clearTimeout(saveTimer);persist().then(function(){savedLine.textContent="Saved on this phone";},function(){savedLine.textContent="Not saved on this phone";});savedLine.className="note";saveTimer=setTimeout(function(){if(!localSaveFailed && navigator.onLine!==false)syncJob(jobId);},500);}


    A.view.appendChild(h("h2", { text: "CM " + job.cm_no }));
    if (job.return_reason && job.status === "in_progress") A.view.appendChild(h("div", { class: "card2" }, h("b", { class: "bad", text: "Returned by Office" }), h("p", { text: job.return_reason })));
    if (locked) A.view.appendChild(h("p", { class: "bad", text: "This job was submitted. Office has it now." }));
    if (d0.lastError) A.view.appendChild(h("p", { class: "bad", text: d0.lastError }));
    var a = detail.asset || {};
    A.view.appendChild(h("div", { class: "card2" }, A.row("OBJECTID", job.objectid), A.row("Zone", a.zone || "-"), A.row("Proposed work", detail.proposal.proposed_work || "-"),
      a.lat != null ? h("div", { class: "row" }, h("span", { text: "Location" }), h("a", { href: "https://www.google.com/maps?q=" + a.lat + "," + a.lng, target: "_blank", rel: "noopener", text: "Open in Maps" })) : null));
    var savedLine = h("div", { class: "note", text: d0.dirty ? "Waiting to sync" : "" });

    function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: label }), input); }
    function numInput(slot, key, label, ph) {
      var it = form.items[slot] = form.items[slot] || {}, i = h("input", { type: "number", min: "0", inputmode: "numeric" }); i.value = it[key] == null ? "" : it[key]; if (ph) i.placeholder = ph; if (locked) i.disabled = true;
      i.oninput = function () { var n = int(i.value); it[key] = Number.isNaN(n) ? null : n; changed(); refresh(); }; fieldTargets["field|"+slot+"|"+key]=i; return fld(label, i);
    }
    function textInput(slot, key, label) {
      var it = form.items[slot] = form.items[slot] || {}, i = h("input", { type: "text" }); i.value = it[key] || ""; if (locked) i.disabled = true;
      i.oninput = function () { it[key] = i.value; changed(); refresh(); }; fieldTargets["field|"+slot+"|"+key]=i; return fld(label, i);
    }

    // ---- photo control (saved on the phone first, uploaded in the background)
    var localThumbs = {};
    function photoControl(rule, n, minOv) {
      var min = minOv || rule.min_count;
      var k = rule.category + "|" + (n || 0), thumbs = h("div", { class: "thumbs" }), text = h("div", { class: "note" });
      (localThumbs[k] || []).forEach(function (u) { thumbs.appendChild(h("img", { src: u, class: "thumb", style: "width:64px" })); });
      var file = h("input", { type: "file", accept: "image/*", capture: "environment", style: "display:none" });
      file.onchange = async function () {
        var f = file.files[0]; file.value = ""; if (!f) return;
        try {
          var blob = await Photos.compress(f);
          await PhotoQueue.add({ ownerType: rule.owner_type, ownerId: jobId, folder: job.cm_no, objectid: job.objectid, cmNo: job.cm_no, category: rule.category, signNo: n || null, lat: lastFix ? lastFix.lat : null, lng: lastFix ? lastFix.lng : null, takenAt: Date.now() }, blob);
          var u = URL.createObjectURL(blob); (localThumbs[k] = localThumbs[k] || []).push(u); thumbs.appendChild(h("img", { src: u, class: "thumb", style: "width:64px" }));
          refresh();
        } catch (e) { msg.className = "msg bad"; msg.textContent = "Photo failed: " + (e.message || e); }
      };
      photoUi[k] = { text: text, min: min };
      var cam = h("button", { text: "Take photo: " + rule.label + (min > 1 ? " (min " + min + ")" : ""), class: "small", onclick: function () { file.click(); } });
      fieldTargets["photo|"+k]=cam;
      if (locked && !isOfficeUser) cam.disabled = true;
      return h("div", null, cam, file, text, thumbs);
    }
    var pend = { total: 0 };
    function have(k) { return (counts[k] || 0) + (pend[k] || 0); }
    async function refresh() {
      var stamp=++viewTick, view=await Promise.all([pendingFor(jobId),getDraft(jobId)]);if(stamp!==viewTick)return;
      pend=view[0]; var current=view[1];
      Object.keys(photoUi).forEach(function (k) { var ui = photoUi[k], n = have(k), w = pend[k] || 0; ui.text.className = n >= ui.min ? "note ok" : "note bad"; ui.text.textContent = (counts[k] || 0) + " saved" + (w ? ", " + w + " waiting to upload" : "") + " (need " + ui.min + ")"; });
      queueNote.textContent = pend.total ? pend.total + " photo(s) waiting to upload. They upload by themselves when there is signal." : "";
      var targets=[], miss = problems(detail, form, counts, pend, targets);
      if(actionBar){
        var offline=navigator.onLine===false, queued=current&&current.submitRequested;
        actionStatus.textContent=localSaveFailed?"Draft not saved on this phone":localWritePending?"Saving draft on this phone…":current?.lastError?"Needs attention":current?.dirty?(offline?"Saved on this phone":"Draft waiting to sync"):current?"Draft saved to server":offline?"Showing the copy on this phone":"No unsaved edits";
        actionDetail.textContent=localSaveFailed?"Try Save draft again before leaving this job.":current?.lastError|| (queued?(pend.total?"Review request queued. Waiting for photos to upload.":"Review request queued. Not submitted yet."):miss.length?miss[0]:pend.total?"Photos are waiting to upload.":"All required items are recorded.");
        actionNext.textContent=miss.length?"Review "+miss.length+" missing item"+(miss.length===1?"":"s"):queued?"Review request queued":offline||pend.total?"Queue for review":"Submit for review";
        actionNext.disabled=!!queued&&!miss.length || localSaveFailed || localWritePending;
        actionNext.onclick=miss.length?function(){ var target=fieldTargets[targets[0]];if(!target || !target.isConnected)target=checklist;target.scrollIntoView({block:"center"});target.focus({preventScroll:true});}:function(){submitButton.click();};
      }
      checklist.replaceChildren();
      if (!locked) { checklist.appendChild(h("b", { text: miss.length ? "Still missing (" + miss.length + ")" : "Everything is recorded" })); miss.slice(0, 40).forEach(function (m) { checklist.appendChild(h("div", { class: "note bad", text: m })); }); if (miss.length > 40) checklist.appendChild(h("div", { class: "note", text: "... and " + (miss.length - 40) + " more." })); if (!miss.length) checklist.className = "card2 ok"; else checklist.className = "card2"; }
    }
    var queueNote = h("div", { class: "note" }), checklist = h("div", { class: "card2", tabindex:"-1" }), msg = h("div", { class: "msg" });
    var rulesBy = {}; detail.rules.forEach(function (r) { rulesBy[r.category] = r; });

    // ---- before / during (whole job)
    A.view.appendChild(h("h3", { text: "1. Before and during" }));
    var jc = h("div", { class: "card2" });
    ["before", "during"].forEach(function (c) { if (rulesBy[c]) jc.appendChild(photoControl(rulesBy[c], 0)); });
    A.view.appendChild(jc);

    // ---- each sign slot
    A.view.appendChild(h("h3", { text: "2. Signs, posts, foundations" }));
    detail.signs.forEach(function (s) {
      var sg = detail.catalogue[s.sign_id] || {}, fi = detail.factory.filter(function (x) { return x.slot_no === s.slot_no; });
      var fSign = fi.filter(function (x) { return x.kind === "sign"; })[0], fPost = fi.filter(function (x) { return x.kind === "post"; })[0], fFnd = fi.filter(function (x) { return x.kind === "foundation"; })[0];
      var ex = expected(detail, s.slot_no), plan = h("div", { class: "note" });
      plan.appendChild(h("div", { text: "Proposal: sign " + s.qty + ". Factory: post " + ex.post + ", foundation " + ex.foundation + "." }));
      if (fSign) plan.appendChild(h("div", { text: "Factory sign: " + [fSign.face_ref, fSign.shape, fSign.material, fSign.type, fSign.size_mm ? fSign.size_mm + " mm" : null].filter(Boolean).join(", ") }));
      if (fPost) plan.appendChild(h("div", { text: "Factory post: " + [fPost.post_type, fPost.mounting_height_mm != null ? "mounting " + fPost.mounting_height_mm + " mm" : null, fPost.height_mm != null ? "height " + fPost.height_mm + " mm" : null].filter(Boolean).join(", ") }));
      if (fFnd) plan.appendChild(h("div", { text: "Factory foundation: " + [fFnd.fnd_l_mm, fFnd.fnd_w_mm, fFnd.fnd_h_mm].map(function (v) { return v == null ? "-" : v; }).join(" x ") + " mm" }));
      var card = h("div", { class: "card2" }, h("div", { class: "pick", style: "cursor:default" }, Signs.thumb(sg, 56), h("div", null, h("b", { text: "Sign " + s.slot_no + ": " + (sg.code || "?") }), h("div", { text: sg.name || "" }))), plan);
      card.appendChild(numInput(s.slot_no, "sign_qty", "Installed sign qty", "of " + s.qty));
      card.appendChild(textInput(s.slot_no, "sign_size_mm", "Sign size (mm)")); card.appendChild(textInput(s.slot_no, "sign_thickness_mm", "Sign thickness (mm)"));
      detail.rules.filter(function (r) { return r.per === "sign" && r.part === "sign"; }).forEach(function (r) { card.appendChild(photoControl(r, s.slot_no)); });
      if (ex.post > 0) {
        card.appendChild(h("b", { text: "Post" })); card.appendChild(numInput(s.slot_no, "post_qty", "Installed post qty", "of " + ex.post));
        card.appendChild(numInput(s.slot_no, "post_height_mm", "Post height (mm)")); card.appendChild(numInput(s.slot_no, "post_mounting_height_mm", "Mounting height (mm)")); card.appendChild(textInput(s.slot_no, "post_thickness_mm", "Post thickness (mm)"));
        detail.rules.filter(function (r) { return r.per === "sign" && r.part === "post"; }).forEach(function (r) { card.appendChild(photoControl(r, s.slot_no)); });
      }
      if (ex.foundation > 0) {
        card.appendChild(h("b", { text: "Foundation" })); card.appendChild(numInput(s.slot_no, "foundation_qty", "Installed foundation qty", "of " + ex.foundation));
        card.appendChild(numInput(s.slot_no, "fnd_l_mm", "Length L (mm)")); card.appendChild(numInput(s.slot_no, "fnd_w_mm", "Width W (mm)")); card.appendChild(numInput(s.slot_no, "fnd_h_mm", "Height H (mm)"));
        detail.rules.filter(function (r) { return r.per === "sign" && r.part === "foundation"; }).forEach(function (r) { card.appendChild(photoControl(r, s.slot_no)); });
      }
      A.view.appendChild(card);
    });

    // ---- scrap (only what was removed)
    A.view.appendChild(h("h3", { text: "3. Removed (scrap)" }));
    var first = detail.signs.length ? detail.signs[0].slot_no : 1, sc = h("div", { class: "card2" });
    [["scrap_sign", "scrap_sign_size", "Sign removed"], ["scrap_post", "scrap_post_size", "Post removed"], ["scrap_foundation", "scrap_foundation_size", "Foundation removed"]].forEach(function (x) {
      var cb = h("input", { type: "checkbox" }); cb.checked = !!form.job[x[0]]; if (locked) cb.disabled = true;
      var inner = h("div");
      function draw() {
        inner.replaceChildren();
        if (form.job[x[0]]) {
          if (form.job[x[0] + "_qty"] == null) form.job[x[0] + "_qty"] = 1;
          var qi = h("input", { type: "number", min: "1", max: "99", inputmode: "numeric" }); qi.value = form.job[x[0] + "_qty"]; if (locked) qi.disabled = true;
          qi.oninput = function () { var n = parseInt(qi.value, 10); form.job[x[0] + "_qty"] = Number.isNaN(n) ? null : n; changed(); draw(); };
          inner.appendChild(fld("How many removed?", qi));
          inner.appendChild(textInput(first, x[1], "Scrap size (mm)"));
          if (rulesBy[x[0]]) inner.appendChild(photoControl(rulesBy[x[0]], 0, rulesBy[x[0]].min_count * scrapQty(form.job, x[0])));
        }
        refresh();
      }
      cb.onchange = function () { form.job[x[0]] = cb.checked; changed(); draw(); };
      sc.appendChild(h("label", { style: "display:block;margin-top:8px" }, cb, h("span", { text: " " + x[2] }))); sc.appendChild(inner); draw();
    });
    A.view.appendChild(sc);
    var notes = h("textarea", { rows: "2", class: "full" }); notes.value = form.job.notes || ""; if (locked) notes.disabled = true;
    notes.oninput = function () { form.job.notes = notes.value; changed(); };
    A.view.appendChild(fld("Notes", notes));
    A.view.appendChild(checklist); A.view.appendChild(queueNote); A.view.appendChild(savedLine);

    if (!locked) {
      var saveButton=A.btn(isOfficeUser?"Save (in progress)":"Save draft", async function () { clearTimeout(saveTimer); d0.dirty = true; try {await persist();}catch(e){return;} msg.className = "msg"; msg.textContent = navigator.onLine === false ? "Saved on this phone. It is sent when there is signal." : "Saving..."; await syncJob(jobId); var dd = await getDraft(jobId); msg.className = dd && dd.lastError ? "msg bad" : "msg ok"; msg.textContent = dd && dd.lastError ? dd.lastError : (navigator.onLine === false ? "Saved on this phone. It is sent when there is signal." : dd && dd.dirty ? "Draft waiting to sync." : "Saved."); }, "grey");
      if(isOfficeUser)A.view.appendChild(saveButton);
      if (!isOfficeUser && hours && !root.SettingsLogic.inWindow(new Date().toISOString(), hours)) {
        A.view.appendChild(h("p", { class: "note bad", text: "Outside working hours (" + root.SettingsLogic.windowText(hours) + "). You can still submit; Office will see an outside-hours flag." }));
      }
      if (!isOfficeUser) {submitButton=A.btn("Submit for review", async function () {
        pend = await pendingFor(jobId);
        var miss = problems(detail, form, counts, pend);
        if (miss.length) { msg.className = "msg bad"; msg.textContent = "Not ready. " + miss.slice(0, 6).join(" ") + (miss.length > 6 ? " ..." : ""); return; }
        if (!confirm("Submit CM " + job.cm_no + " for Office review? You cannot change it after this.")) return;
        var fix = await getPosition();
        d0.dirty = true; d0.submitRequested = true; d0.fix = fix || lastFix || null; d0.lastError = null; try {await persist({submitRequested:true,fix:d0.fix,lastError:null});}catch(e){return;}
        msg.className = "msg"; msg.textContent = navigator.onLine === false ? "Saved. It will be submitted when there is signal and all photos are uploaded." : "Submitting...";
        await syncJob(jobId); var dd = await getDraft(jobId);
        if (!dd) { location.hash = "#install"; return; }
        msg.className = dd.lastError ? "msg bad" : "msg"; msg.textContent = dd.lastError || (pend.total ? "Waiting for " + pend.total + " photo(s) to upload, then it is submitted." : "It will be submitted when there is signal.");
      });
      actionStatus=h("strong",{role:"status"});actionDetail=h("div",{class:"install-action-detail"});actionNext=h("button",{type:"button"});
      actionBar=h("aside",{class:"install-action-bar","aria-label":"Job actions"},actionStatus,actionDetail,h("div",{class:"install-action-buttons"},saveButton,actionNext));
      var spacer=h("div",{class:"install-action-spacer","aria-hidden":"true"});A.view.appendChild(spacer);A.view.appendChild(actionBar);
      var barObserver=new ResizeObserver(function(){spacer.style.height=actionBar.offsetHeight+"px";});barObserver.observe(actionBar);
      root.visualViewport?.addEventListener("resize",keyboardLayout);root.addEventListener("online",refresh);root.addEventListener("offline",refresh);document.addEventListener("focusin",keyboardLayout);document.addEventListener("focusout",keyboardLayout);
      unsub.push(function(){barObserver.disconnect();root.visualViewport?.removeEventListener("resize",keyboardLayout);root.removeEventListener("online",refresh);root.removeEventListener("offline",refresh);document.removeEventListener("focusin",keyboardLayout);document.removeEventListener("focusout",keyboardLayout);});
      }
    } else if (isOfficeUser) {
      A.view.appendChild(A.btn("Save changes", async function () { clearTimeout(saveTimer); d0.dirty = true; await persist(); await syncJob(jobId); var dd = await getDraft(jobId); msg.className = dd && dd.lastError ? "msg bad" : "msg ok"; msg.textContent = dd && dd.lastError ? dd.lastError : "Saved."; }));
    }
    if (isOfficeUser && !locked) { /* Office editing a job in progress uses the same buttons above */ }
    A.view.appendChild(msg); A.view.appendChild(backBtn());

    unsub.push(PhotoQueue.onChange(function () {
      if (typeof navigator !== "undefined" && navigator.onLine === false) { refresh(); return; }
      db.from("photos").select("category,sign_no").eq("owner_id", jobId).is("removed_at", null).then(function (r) {
        if (r && r.data) { counts = {}; r.data.forEach(function (p) { var k = p.category + "|" + (p.sign_no || 0); counts[k] = (counts[k] || 0) + 1; }); detail.counts = counts; kvSet("jobdetail:" + jobId, detail); }
        refresh(); syncJob(jobId);
      }, function () { refresh(); });
    }));
    unsub.push(onSync(function () { refresh(); }));
    refresh();
    if (!isOfficeUser) getPosition();
  }
  function backBtn() { return A.btn("Back to my jobs", function () { location.hash = isOffice() ? "#review" : "#install"; }, "grey"); }
  function isOffice() { return A.isOffice(); }

  A.routes.push({ hash: "#install", page: "install", fn: showList });
  A.routes.push({ prefix: "#install/", page: ["install", "review"], fn: showJob });
  A.install = { syncAll: syncAll, syncJob: syncJob, problems: problems, expected: expected };
  setTimeout(function () { PhotoQueue.onChange(function () { if (A.getMe()) syncAll(); }); }, 0);
})(window);
