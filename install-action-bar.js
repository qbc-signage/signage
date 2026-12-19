/* Installation team (phone): own jobs, job page with required photos, offline drafts, submit when everything is recorded. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db, T=root.SignageLanguage.t, controls=root.FormContract;
  const contractFor=d=>d?.formControls&&controls?.read(d.formControls,{phase:"install",caseId:d.job.id});
  var lastFix = null;
  var syncing = {};
  var listeners = [];

  // ---------- small helpers ----------
  function displayDraftError(v) {
    if(!v)return v;
    var raw=String(v);
    if(raw.indexOf('Submit failed: ')===0)return T('Submit failed: {1}',raw.slice(15));
    if(raw.indexOf('Not saved: ')===0)return T('Not saved: {1}',T(raw.slice(11)));
    return T(raw);
  }
  function qatarDay(v) { return v ? String(v).slice(0, 10) : ""; }
  function isNetErr(e) { return e instanceof TypeError || (typeof navigator !== "undefined" && navigator.onLine === false) || /failed to fetch|network|load failed|timed out|timeout/i.test(String((e && e.message) || e)); }
  function dist(a, b) { var R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r; var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2); return 2 * R * Math.asin(Math.sqrt(x)); }
  function fmtDist(m) { return m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(1) + " km"; }
  // Fresh GPS when possible; indoors it falls back to the last known position (up to 24 h old).
  async function getPosition() { lastFix = await Photos.locate(lastFix); return lastFix; }
  async function kvGet(k) { try { return await Store.kvGet(k); } catch (e) { return null; } }
  async function kvSet(k, v) { try { await Store.kvSet(k, v); } catch (e) { /* ignore */ } }
  async function kvDel(k) { try { await Store.kvDel(k); } catch (e) { /* ignore */ } }
  function onSync(f) { listeners.push(f); return function () { listeners = listeners.filter(function (x) { return x !== f; }); }; }
  function emit(event) { listeners.slice().forEach(function (f) { try { f(event); } catch (e) { /* ignore */ } }); }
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
      var job = jr.data, actor=A.getMe()?.email;
      var res = await Promise.all([
        db.from("assets").select("objectid,zone,lat,lng,sub_category,defect_type").eq("objectid", job.objectid).maybeSingle(),
        db.from("proposals").select("id,cm_no,proposed_work,batch").eq("cm_no", job.cm_no).maybeSingle(),
        db.from("factory_records").select("id,cm_no").eq("cm_no", job.cm_no).maybeSingle(),
        db.from("install_items").select("*").eq("job_id", jobId),
        db.from("photos").select("id,category,sign_no,owner_type,drive_file_id,taken_at,imported_from_phone,client_id").eq("owner_id", jobId).is("removed_at", null),
        db.from("photo_rules").select("category,label,min_count,per,part,owner_type,sort_order,pdf_group").in("owner_type", ["install", "scrap"]).order("sort_order"),
        Signs.load(db, false),
        root.ReflectiveTest ? db.from("install_reflective_tests").select(root.ReflectiveTest.columns).eq("job_id",jobId).order("verified_at") : null,
        root.ReflectiveTest&&A.getMe()?.role==="install" ? db.rpc("signage_install_reflective_enabled") : null,
        root.ReflectiveTest&&A.getMe()?.role==="install" ? db.rpc("signage_reflectivity_preview_access") : null,
        controls?.load("install",jobId,actor)]);
      var chroma=null, chromaEnabled=false;
      if(root.ChromaticityTest&&res[8]?.data===true&&res[9]?.data==='install')try{
        var gate=await db.rpc("signage_install_chromaticity_enabled");chromaEnabled=gate?.data===true&&!gate.error;
        if(chromaEnabled){const r=await db.from("install_chromaticity_tests").select(root.ChromaticityTest.columns).eq("job_id",jobId).order("verified_at");if(!r.error&&Array.isArray(r.data))chroma=r.data;}
      }catch{}
      if(res[10]?.meter?.chromaticity===true&&A.isOffice()&&controls.required(res[10],'test:chromaticity')&&root.ChromaticityTest){
       const r=await db.from("install_chromaticity_tests").select(root.ChromaticityTest.columns).eq("job_id",jobId).order("verified_at");
       if(r.error)throw r.error;chroma=Array.isArray(r.data)?r.data:[];
      }
      var grade=null;if(res[8]?.data===true&&res[9]?.data==="install"&&root.ReflectivityGrade){try{var gr=await db.rpc("signage_reflectivity_grade_context",{p_job:jobId});grade=gr.error?null:gr.data;}catch{}}
      var prop = res[1].data; if (!prop) throw new Error("Proposal not available.");
      var ps = await db.from("proposal_signs").select("id,slot_no,sign_id,qty,post_qty,foundation_qty").eq("proposal_id", prop.id).order("slot_no");
      if (ps.error) throw ps.error;
      var fitems = res[2].data ? (await db.from("factory_items").select("*").eq("factory_id", res[2].data.id)).data || [] : [];
      var counts = {}; (res[4].data || []).forEach(function (p) { var k = p.category + "|" + (p.sign_no || 0); counts[k] = (counts[k] || 0) + 1; });
      var catById = {}; res[6].forEach(function (s) { catById[s.id] = { id: s.id, code: s.code, name: s.name, photo_data: s.photo_data }; });
      if(A.getMe()?.email!==actor)throw new Error("The active login changed.");
      var d = { job: job, formControls:res[10]?.toJSON()||null, formControlsLoadedFor:actor, formControlsLoadedTeam:A.getMe()?.team||null, asset: res[0].data || {}, proposal: prop, signs: ps.data || [], factory: fitems, items: res[3].data || [], installItemsConfirmed: !res[3].error && Array.isArray(res[3].data), counts: counts, photos: res[4].data || [], rules:controls?.photoRules(res[10],res[5].data||[])??res[5].data??[], catalogue: catById, reflective: res[7]&&!res[7].error ? res[7].data : null, reflectiveLoadedFor:A.getMe()?.email||null, reflectiveEnabled:res[8]?.data===true&&!res[8]?.error, reflectiveColourTrial:res[9]?.data==="install"&&!res[9]?.error, reflectiveGrade:grade, chromaticity:chroma, chromaticityEnabled:chromaEnabled, chromaticityLoadedFor:A.getMe()?.email||null, at: Date.now() };
      await kvSet("jobdetail:" + jobId, d); return d;
    } catch (e) {
      var c = await kvGet("jobdetail:" + jobId);
      if (c&&(!root.TeamFormPolicySource||((navigator.onLine===false||isNetErr(e))&&c.formControlsLoadedFor===A.getMe()?.email&&c.formControlsLoadedTeam===(A.getMe()?.team||null)))) { c.offline = true; return c; }
      throw e;
    }
  }

  // ---------- drafts (what the installer typed; kept on the phone until it is saved to the database) ----------
  function draftKey(id) { return "jobdraft:" + id; }
  async function getDraft(id) { return await kvGet(draftKey(id)); }
  function queueFor(items, jobId, saved) {
    var known = new Set((saved || []).map(function (p) { return p.client_id; }).filter(Boolean));
    return items.filter(function (it) { return it.meta.ownerId === jobId && !known.has(it.id); });
  }
  function pendingCounts(items) {
    var m = { total: 0 };
    items.forEach(function (it) { var k = it.meta.category + "|" + (it.meta.signNo || 0); m[k] = (m[k] || 0) + 1; m.total++; });
    return m;
  }
  async function pendingFor(jobId) {var who=A.getMe()?.email;return pendingCounts(queueFor(await PhotoQueue.all(),jobId).filter(function(it){const m=it.meta.reflective||it.meta.chromaticity;return !m||m.actor===who;}));}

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

  // Copy only unambiguous Factory measurements for this CM and exact proposal slot.
  // Do not turn a shared support into duplicate supports on other sign slots.
  function factoryMeasurements(fi, sign) {
    function one(kind) {
      var rows = fi.filter(function (x) { return x.kind === kind && x.slot_no === sign.slot_no; });
      return rows.length === 1 ? rows[0] : null;
    }
    var fSign = one("sign"), post = one("post"), foundation = one("foundation"), values = {};
    var size = fSign && sign.sign_id && fSign.sign_id === sign.sign_id ? txt(fSign.size_mm) : null;
    if (size && /\p{Decimal_Number}/u.test(size)) values.sign_size_mm = size;
    function dimension(key, value) { if (Number.isInteger(value) && value > 0) values[key] = value; }
    if (post) dimension("post_height_mm", post.height_mm);
    if (foundation) ["fnd_l_mm","fnd_w_mm","fnd_h_mm"].forEach(function (k) { dimension(k, foundation[k]); });
    return values;
  }
  function fillFactoryBlanks(detail, form, sign, measurements) {
    var it = form.items[sign.slot_no] = form.items[sign.slot_no] || {};
    var persisted = detail.items.find(function (row) { return sign.id && row.proposal_sign_id === sign.id; });
    Object.keys(measurements).forEach(function (k) {
      // A draft can be older than a field in the saved row. Keep any existing actual.
      if (!Object.hasOwn(it,k) && persisted && persisted[k] != null) it[k] = persisted[k];
      if (it[k] == null || (typeof it[k] === "string" && !it[k].trim())) it[k] = measurements[k];
    });
  }

  // ---------- the rules (same as the database): what is still missing? ----------
  function problems(detail, form, counts, pend, targets) {
    var miss = [], configured=contractFor(detail);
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
        if (have(r.category, 0) < need) missing(T("Photos: {1} {2} of {3}.",T(r.label),have(r.category,0),need), "photo|"+r.category+"|0");
      } else {
        detail.signs.forEach(function (s) {
          var it = effective(detail, form, s.slot_no);
          var needed = (r.part === "sign" && it.sign_qty > 0) || (r.part === "post" && it.post_qty > 0) || (r.part === "foundation" && it.foundation_qty > 0) || !r.part;
          if (needed && have(r.category, s.slot_no) < r.min_count) missing(T("Sign {1} photo: {2} {3} of {4}.",s.slot_no,T(r.label),have(r.category,s.slot_no),r.min_count), "photo|"+r.category+"|"+s.slot_no);
        });
      }
    });
    var first = detail.signs.length ? detail.signs[0].slot_no : 1, f1 = form.items[first] || {};
    if (form.job.scrap_sign && !txt(f1.scrap_sign_size)) missing("Scrap sign size is missing.", "field|"+first+"|scrap_sign_size");
    if (form.job.scrap_post && !txt(f1.scrap_post_size)) missing("Scrap post size is missing.", "field|"+first+"|scrap_post_size");
    if (form.job.scrap_foundation && !txt(f1.scrap_foundation_size)) missing("Scrap foundation size is missing.", "field|"+first+"|scrap_foundation_size");
    if(configured){
      const lines=[{key:'field:notes',label:T('Notes'),value:form.job.notes}];
      detail.signs.forEach(s=>{
        const slot=s.slot_no, ex=expected(detail,slot), vals=form.items[slot]||{};
        const labels={sign_size_mm:'Sign size (mm)',sign_thickness_mm:'Sign thickness (mm)',post_height_mm:'Post height (mm)',post_mounting_height_mm:'Mounting height (mm)',post_thickness_mm:'Post thickness (mm)',fnd_l_mm:'Length L (mm)',fnd_w_mm:'Width W (mm)',fnd_h_mm:'Height H (mm)'};
        for(const [k,label] of Object.entries(labels))lines.push({key:'field:'+k,label:T('Sign {1}: {2}',slot,T(label)),target:'field|'+slot+'|'+k,value:vals[k],applies:k.startsWith('post_')?ex.post>0:k.startsWith('fnd_')?ex.foundation>0:true});
        for(const [k,label,allowed,rows] of [['reflectivity','Reflective test',detail.reflectiveEnabled===true,detail.reflective],['chromaticity','Chromaticity test',detail.chromaticityEnabled===true,detail.chromaticity]]){
          const verified=(rows||[]).some(t=>t.proposal_sign_id===s.id&&(detail.photos||[]).some(p=>p.id===t.photo_id));
          const applies=configured.meter?configured.meter[k]===true:allowed;
          lines.push({key:'test:'+k,label:T('Sign {1}: {2}',slot,T(label)),allowed:applies,verifiedPhotoReceipt:verified});
        }
      });
      controls.missing(configured,lines).forEach(x=>missing(T('Required: {1}',x.label),x.target));
    }
    return miss;
  }

  // ---------- sync: save the draft to the database; submit when asked and every photo is uploaded ----------
  async function syncJob(jobId) {
    if (syncing[jobId] || navigator.onLine === false) return;
    syncing[jobId] = true; var again=false;
    try {
      var d=await getDraft(jobId);if(!d||(!d.dirty&&!d.submitRequested))return;
      var detail = await kvGet("jobdetail:" + jobId); if (!detail) detail = await loadDetail(jobId);
      var me = A.getMe(), configured=contractFor(detail);
      if(root.TeamFormPolicySource){
        if(detail.formControlsLoadedFor!==me?.email||detail.formControlsLoadedTeam!==(me?.team||null))throw Error("Reopen this job to verify the team rules before syncing.");
        const latest=await controls.load("install",jobId,me.email);
        if(A.getMe()?.email!==me.email||A.getMe()?.team!==me.team)throw Error("The active login changed.");
        if((latest||configured)&&(!controls.sameStamp(controls.stamp(latest,me.email,detail.job.team),controls.stamp(configured,me.email,detail.job.team))||
           !controls.sameStamp(d.formGuard,controls.stamp(configured,me.email,detail.job.team))))throw Error("This draft could not be verified against the current form. Your edits were kept. Reopen the work before syncing.");
      }
      if (d.dirty) {
        var jobPatch = { scrap_sign: !!d.job.scrap_sign, scrap_post: !!d.job.scrap_post, scrap_foundation: !!d.job.scrap_foundation,
          scrap_sign_qty: d.job.scrap_sign ? scrapQty(d.job, "scrap_sign") : 0, scrap_post_qty: d.job.scrap_post ? scrapQty(d.job, "scrap_post") : 0, scrap_foundation_qty: d.job.scrap_foundation ? scrapQty(d.job, "scrap_foundation") : 0, notes: txt(d.job.notes) };
        if(configured)jobPatch=controls.visiblePatch(configured,jobPatch);
        if (me.role === "install" && detail.job.status === "not_started") jobPatch.status = "in_progress";
        var u;
        if(d.managerEntry && me.role==="head_manager"){
          u=await db.from("install_jobs").update(jobPatch).eq("id",jobId).eq("updated_at",d.managerExpectedAt||detail.job.updated_at).in("status",["not_started","in_progress"]).select("id,updated_at").maybeSingle();
          if(!u.error&&!u.data)throw new Error("This job changed elsewhere. Your local entry was kept. Reopen the job before trying again.");
          if(u.data){detail.job.updated_at=u.data.updated_at;await kvSet("jobdetail:"+jobId,detail);}
        } else if (me.role === "install") {
          var patch=db.from("install_jobs").update(jobPatch).eq("id",jobId).eq("team",me.team).in("status",["not_started","in_progress"]);
          patch=d.returnedAtSeen?patch.eq("returned_at",d.returnedAtSeen):patch.is("returned_at",null);
          u=await patch.select("id,status,updated_at").maybeSingle();
          if(!u.error && !u.data) throw new Error("This job is no longer editable. Your draft is still on this phone. Go back to My jobs to refresh.");
          if(u.data){detail.job.status=u.data.status;detail.job.updated_at=u.data.updated_at;}
        } else u=await db.from("install_jobs").update(jobPatch).eq("id",jobId);
        if (u.error) throw u.error;
        for (var i = 0; i < detail.signs.length; i++) {
          var s = detail.signs[i], v = d.items[s.slot_no] || {}, ex = expected(detail, s.slot_no);
          var row = { job_id: jobId, proposal_sign_id: s.id, sign_no: s.slot_no, sign_qty: v.sign_qty || 0, post_qty: ex.post > 0 ? (v.post_qty || 0) : 0, foundation_qty: ex.foundation > 0 ? (v.foundation_qty || 0) : 0,
            sign_size_mm: txt(v.sign_size_mm), sign_thickness_mm: txt(v.sign_thickness_mm), post_height_mm: v.post_height_mm == null ? null : v.post_height_mm, post_mounting_height_mm: v.post_mounting_height_mm == null ? null : v.post_mounting_height_mm,
            post_thickness_mm: txt(v.post_thickness_mm), fnd_l_mm: v.fnd_l_mm == null ? null : v.fnd_l_mm, fnd_w_mm: v.fnd_w_mm == null ? null : v.fnd_w_mm, fnd_h_mm: v.fnd_h_mm == null ? null : v.fnd_h_mm,
            scrap_sign_size: txt(v.scrap_sign_size), scrap_post_size: txt(v.scrap_post_size), scrap_foundation_size: txt(v.scrap_foundation_size), remarks: txt(v.remarks) };
          if(configured)row=controls.visiblePatch(configured,row);
          var up = await db.from("install_items").upsert(row, { onConflict: "job_id,proposal_sign_id",defaultToNull:false });
          if (up.error) throw up.error;
        }
        d=await Store.kvChange(draftKey(jobId),function(latest){if(latest&&d.managerEntry&&me.role==="head_manager"&&latest.managerExpectedAt===d.managerExpectedAt)latest.managerExpectedAt=detail.job.updated_at;if(latest && latest.editId===d.editId){latest.dirty=false;latest.lastError=null;if(me.role==="install")latest.serverSavedAt=detail.job.updated_at;if(d.managerEntry&&me.role==="head_manager")latest.managerSavedAt=detail.job.updated_at;}return latest;});await kvSet("jobdetail:"+jobId,detail);emit();if(!d)return;if(d.dirty){again=true;return;}
      }
      if (d.submitRequested) {
        var pend = await pendingFor(jobId);
        if (pend.total > 0) return;   // wait: sync runs again when the photos have uploaded
        var submitting=d.editId;var before=await getDraft(jobId);if (!before || before.editId!==submitting || before.dirty) {again=!!before;return;}
        var req=db.from("install_jobs").update({ status: "pending_review", submit_lat: d.fix ? d.fix.lat : null, submit_lng: d.fix ? d.fix.lng : null }).eq("id",jobId).in("status",["not_started","in_progress"]);
        if(me.role==="install") {
          req=req.eq("team",me.team);req=d.returnedAtSeen?req.eq("returned_at",d.returnedAtSeen):req.is("returned_at",null);
        }
        if(d.serverSavedAt) req=req.eq("updated_at",d.serverSavedAt);
        var sub=await req.select("id,status,updated_at").maybeSingle();
        if(sub.error && isNetErr(sub.error))return;
        if(sub.data?.status!=="pending_review" || sub.error){
          var reason=sub.error?.message||"Submission was not confirmed. Your draft is still on this phone. Check My jobs before trying again.";
          await Store.kvChange(draftKey(jobId),function(latest){if(latest && latest.editId===submitting){latest.submitRequested=false;latest.lastError="Submit failed: "+reason;}return latest;});emit();return;
        }
        var recovery = false;
        try {
          await Store.kvChange(draftKey(jobId),function(latest){if(!latest || latest.editId===submitting)return undefined;recovery=true;latest.submitRequested=false;latest.lastError="The earlier version was submitted. Later changes remain on this phone for review.";return latest;});
          await kvDel("jobdetail:" + jobId);
          await Store.kvChange("myjobs",function(pack){if(pack?.jobs)pack.jobs=pack.jobs.map(function(j){return j.id===jobId?Object.assign(j,sub.data):j;});return pack;});
        } catch(e) { recovery=true; /* Server acceptance is already confirmed. */ }
        emit({submitted:jobId,recovery:recovery});
      }
    } catch (e) {
      if (!isNetErr(e)) { await Store.kvChange(draftKey(jobId),function(latest){if(latest){latest.lastError="Not saved: "+((e&&e.message)||e);latest.submitRequested=false;}return latest;});emit(); }
    } finally { syncing[jobId]=false;if(again)setTimeout(function(){syncJob(jobId);},0); }
  }
  async function syncAll() {
    if(!A.getMe() || navigator.onLine===false)return;
    var jobs = await kvGet("myjobs");
    if(!jobs && A.getMe().role==="install")try{jobs=await loadJobs();}catch(e){return;}
    jobs=jobs||{jobs:[]};
    for (var j of jobs.jobs) await syncJob(j.id);
  }
  window.addEventListener("online", function () { syncAll(); });

  // ================================================================ LIST
  async function showList() {
    A.clear();
    var me = A.getMe();
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("My jobs") })); A.view.appendChild(status);
    var stopList=onSync(function(event){if(event?.submitted && status.isConnected && location.hash==="#install"){stopList();root.removeEventListener("hashchange",offList);showList();}});
    function offList(){if(location.hash!=="#install"){stopList();root.removeEventListener("hashchange",offList);}}
    root.addEventListener("hashchange",offList);
    var data;
    try { data = await loadJobs(); } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(A.backBtn()); return; }
    if(!status.isConnected || location.hash!=="#install")return;
    status.className = data.offline ? "msg bad" : "msg"; status.textContent = data.offline ? window.SignageLanguage.t("Offline: showing the jobs saved on this phone.") : "";
    var drafts = {};
    for (var j of data.jobs) { var d = await getDraft(j.id); if (d) drafts[j.id] = d; }
    var waiting = Object.keys(drafts).filter(function (k) { return drafts[k].dirty || drafts[k].submitRequested; }).length;
    var search = h("input", { type: "search", placeholder: window.SignageLanguage.t("Search CM or OBJECTID"), class: "full" });
    var list = h("div"), fix = lastFix;
    if (waiting) {
      A.view.appendChild(h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("{1} job(s) waiting to sync",(waiting)) }), h("p", { class: "note", text: window.SignageLanguage.t("Your entries are saved on this phone. They are sent when there is signal.") }),
        A.btn(window.SignageLanguage.t("Sync now"), function () { syncAll().then(showList); }, "small")));
    }
    function row(j) {
      var a = data.assets[j.objectid] || {}, dr = drafts[j.id];
      var d2 = fix && a.lat != null ? dist(fix, { lat: a.lat, lng: a.lng }) : null;
      var item = h("div", { class: "pick" }, h("div", { style: "flex:1" }, h("b", { text: window.SignageLanguage.t("CM {1}",(j.cm_no)) }),
        j.status === "in_progress" && !j.return_reason ? h("span", { class: "badge", text: window.SignageLanguage.t("in progress") }) : null,
        j.return_reason && j.status === "in_progress" ? h("span", { class: "badge", style: "background:#fecaca", text: window.SignageLanguage.t("returned") }) : null,
        dr && (dr.dirty || dr.submitRequested) ? h("span", { class: "badge", style: "background:#fde68a", text: dr.submitRequested ? window.SignageLanguage.t("submit waiting") : window.SignageLanguage.t("not synced") }) : null,
        h("div", { class: "note", text: window.SignageLanguage.t("OBJECTID {1} | {2}{3}",(j.objectid),([a.zone, a.sub_category].filter(Boolean).join(" - ")),(d2 != null ? " | " + fmtDist(d2) + " away" : "")) }),
        j.return_reason && j.status === "in_progress" ? h("div", { class: "bad", text: window.SignageLanguage.t("Returned: {1}",(j.return_reason)) }) : null,
        dr && dr.lastError ? h("div", { class: "bad", text: displayDraftError(dr.lastError) }) : null));
      item.onclick = function () { location.hash = "#install/" + j.id; };
      return item;
    }
    function render() {
      var q = search.value.trim().toLowerCase();
      var vis = data.jobs.filter(function (j) { return !q || (j.cm_no + " " + j.objectid).toLowerCase().indexOf(q) >= 0; });
      installerUi.count(vis.length,data.jobs.length,"job","jobs"); installerUi.map(vis.map(j=>({title:j.cm_no,stage:j.status.replaceAll("_"," "),asset:data.assets[j.objectid],href:j.status==="pending_review"?null:"#install/"+j.id})));
      var todo = vis.filter(function (j) { return j.status === "not_started" || j.status === "in_progress"; });
      var sub = vis.filter(function (j) { return j.status === "pending_review"; });
      list.replaceChildren();
      list.appendChild(h("h3", { text: window.SignageLanguage.t("To do ({1})",(todo.length)) }));
      todo.forEach(function (j) { list.appendChild(row(j)); });
      if (!todo.length) list.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Nothing to do.") }));
      list.appendChild(h("h3", { text: window.SignageLanguage.t("Submitted, waiting for Factory review ({1})",(sub.length)) }));
      sub.forEach(function (j) { var r = row(j); r.onclick = null; r.style.cursor = "default"; list.appendChild(r); });
    }
    if (!status.isConnected) return;
    var installerUi=A.workList({search:search,list:list,desktopMap:false,mapLabel:window.SignageLanguage.t("My jobs map"),
      trailing:A.btn(window.SignageLanguage.t("Find my location"),async function(){fix=await getPosition();render();},"small grey"),
      map:function(parent){return attachWorkMap(parent,window.SignageLanguage.t("Assigned job locations"),false);}});
    search.oninput = render; render();
    A.view.appendChild(A.backBtn());
    getPosition().then(function (f) { if (f) { fix = f; render(); } });
  }

  // Head Manager entry list: existing active jobs only. It does not assign, create, submit or complete work.
  async function showManagerList() {
    A.clear(); if (A.getMe()?.role !== "head_manager") return;
    A.view.appendChild(h("h2", {text:window.SignageLanguage.t("Installation list")}));
    A.view.appendChild(h("p", {class:"note",text:window.SignageLanguage.t("Enter quantities, notes and photos for existing jobs, then submit for review when ready.")}));
    var msg=h("p",{class:"msg",role:"status",text:window.SignageLanguage.t("Loading…")});A.view.appendChild(msg);
    if(navigator.onLine===false){msg.textContent=window.SignageLanguage.t("Connect to load the installation list.");A.view.appendChild(A.backBtn());return;}
    var jobs=[],page=0,r;
    try {
      do{r=await db.from("install_jobs").select("id,cm_no,objectid,team,status,return_reason").in("status",["not_started","in_progress"]).order("cm_no").order("id").range(page*100,(page+1)*100-1);if(r.error)throw r.error;jobs=jobs.concat(r.data);page++;}while(r.data.length===100);
    }catch(e){msg.textContent=window.SignageLanguage.t("Installation list could not load. Try again when connected.");A.view.appendChild(A.backBtn());return;}
    if(location.hash!=="#installation-entry")return;
    var assets=null;try{assets=await assetsForJobs(jobs);}catch(e){}
    if(!msg.isConnected||location.hash!=="#installation-entry")return;
    msg.textContent="";
    function filter(label,values){var el=h("select",{"aria-label":label});values.forEach(function(x){el.appendChild(h("option",{value:x[0],text:label==="Job status"?window.SignageLanguage.status(x[1]):x[0]===""?window.SignageLanguage.t(x[1]):x[1]}));});return el;}
    function label(j){return j.status==="not_started"?"Not started":j.return_reason?"Returned":"In progress";}
    var managerUi;
    var search=h("input",{type:"search",placeholder:window.SignageLanguage.t("Search CM or OBJECTID"),"aria-label":window.SignageLanguage.t("Search CM or OBJECTID"),class:"full"}),team=filter("Installation team",[["","All teams"]].concat([...new Set(jobs.map(j=>j.team).filter(Boolean))].sort().map(t=>[t,t]))),state=filter("Job status",[["","All statuses"],["Not started","Not started"],["In progress","In progress"],["Returned","Returned"]]), list=h("div");
    function render(){var q=search.value.trim().toLowerCase(), visible=jobs.filter(j=>(!q||(j.cm_no+" "+j.objectid).toLowerCase().includes(q))&&(!team.value||team.value===j.team)&&(!state.value||state.value===label(j)));list.replaceChildren();managerUi.count(visible.length,jobs.length,"job","jobs");
      if(assets)managerUi.map(visible.map(j=>({title:j.cm_no,stage:label(j),asset:assets[j.objectid],href:"#installation-entry/"+j.id})));
      if(!visible.length)list.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("No jobs match these filters.")}));
      visible.forEach(function(j){var b=A.btn(j.cm_no,function(){location.hash="#installation-entry/"+j.id;},"grey");b.classList.add("wl-job");b.appendChild(h("span",{style:"display:block;font-size:14px",text:window.SignageLanguage.t("Object {1} · {2} · {3}",(j.objectid),(j.team||"No team"),(window.SignageLanguage.status(label(j))))}));list.appendChild(b);});}
    managerUi=A.workList({search:search,filters:[["Installation team",team],["Job status",state]],list:list,mapLabel:window.SignageLanguage.t("Installation map"),map:function(parent){
      if(assets) return attachWorkMap(parent,window.SignageLanguage.t("Installation job locations"),false);
      parent.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("Map locations could not load. You can still use the job list.")}));
    }});
    search.oninput=team.onchange=state.onchange=render; A.view.appendChild(A.backBtn()); render();
  }
  function streetViewLink(lat,lng,compact) {
    if(!validPoint({lat:lat,lng:lng}))return null;
    var pano=new URL("https://www.google.com/maps/@");pano.searchParams.set("api","1");pano.searchParams.set("map_action","pano");pano.searchParams.set("viewpoint",Number(lat)+","+Number(lng));
    return h("a",{href:pano.href,target:"_blank",rel:"noopener noreferrer",class:"work-street-view",style:"display:inline-flex;min-height:44px;box-sizing:border-box;align-items:center;padding:8px 14px;border-radius:8px;background:#125bbd;color:white;text-decoration:none;font-weight:600"+(compact?";margin-top:6px":""),text:window.SignageLanguage.t("Open Street View")});
  }
  function appendManagerLocation(asset, objectId, title, parent) {
    title=title||"Installation location";
    var panel=h("section",{class:"card2","aria-label":T(title)});
    panel.appendChild(h("h3",{text:T(title),style:"margin:0 0 6px"}));
    (parent||A.view).appendChild(panel);
    var lat=asset.lat,lng=asset.lng;
    if(lat==null||lng==null||lat===""||lng===""||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lng))||Math.abs(lat)>85.05||Math.abs(lng)>180){
      panel.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("No usable map coordinates are saved for this object. Street View is unavailable.")}));return;
    }
    lat=Number(lat);lng=Number(lng);
    if(title!=="Installation location")panel.appendChild(h("a",{href:"https://www.google.com/maps?q="+lat+","+lng,target:"_blank",rel:"noopener noreferrer",text:window.SignageLanguage.t("Open in Maps")}));
    panel.appendChild(h("div",{style:"margin-top:10px"},streetViewLink(lat,lng)));
    panel.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("Google opens the nearest available Street View imagery. Coverage varies by location.")}));
    var point=h("p",{class:"note",text:window.SignageLanguage.t("Registered object location. Individual signs do not have separate map pins.")});
    panel.appendChild(point);
    if(!root.L){panel.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("The embedded map is unavailable. Use the external map link to open the location.")}));return;}
    var frame=h("div",{class:"map",role:"region","aria-label":window.SignageLanguage.t("Map of object {1}",(objectId)),style:"height:clamp(220px,34vh,310px);background:#edf1f5"});
    panel.appendChild(frame);
    var notice=h("p",{class:"note",role:"status"});notice.hidden=true;panel.appendChild(notice);
    function unavailable(){notice.textContent=window.SignageLanguage.t("Some map tiles could not load. Use the external map link to open the location.");notice.hidden=false;}
    var map;
    try{
      map=root.L.map(frame,{scrollWheelZoom:false}).setView([lat,lng],16);
      root.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"&copy; OpenStreetMap contributors"}).on("tileerror",unavailable).addTo(map);
      root.L.marker([lat,lng],{title:window.SignageLanguage.t("Object {1}",(objectId)),alt:"Registered location of object "+objectId,icon:root.L.divIcon({className:"installation-map-marker",html:'<span style="display:block;width:18px;height:18px;background:#125bbd;border:3px solid white;box-sizing:border-box;border-radius:50%;box-shadow:0 0 0 2px #125bbd"></span>',iconSize:[18,18],iconAnchor:[9,9]})}).addTo(map).bindPopup(h("span",{text:window.SignageLanguage.t("Object {1} · Registered location",(objectId))}));
      var observer=new MutationObserver(function(){if(!frame.isConnected){observer.disconnect();map.remove();}});
      observer.observe(A.view,{childList:true,subtree:!!parent});
    }catch(e){if(map)map.remove();frame.remove();unavailable();}
  }
  function validPoint(asset) {
    return asset && asset.lat!=null && asset.lng!=null && asset.lat!=="" && asset.lng!=="" && Number.isFinite(Number(asset.lat)) && Number.isFinite(Number(asset.lng)) && Math.abs(asset.lat)<=85.05 && Math.abs(asset.lng)<=180;
  }
  async function pageWork(table, cols, key) {
    var rows=[], page=0,r;
    do {r=await db.from(table).select(cols).order(key).range(page*100,(page+1)*100-1);if(r.error)throw r.error;rows=rows.concat(r.data);page++;}while(r.data.length===100);
    return rows;
  }
  async function assetsForJobs(jobs) {
    var ids=[...new Set(jobs.map(j=>j.objectid))],byId=Object.create(null);
    for(var i=0;i<ids.length;i+=80){var r=await db.from("assets").select("objectid,lat,lng").in("objectid",ids.slice(i,i+80));if(r.error)throw r.error;r.data.forEach(a=>{byId[a.objectid]=a;});}
    return byId;
  }
  function attachWorkMap(parent, title, large) {
    var box=h("section",{class:"card2","aria-label":title,style:"margin-bottom:12px"}),summary=h("p",{class:"note",role:"status"});
    box.appendChild(h("h3",{text:title,style:"margin:0"}));box.appendChild(summary);parent.appendChild(box);
    var frame=h("div",{class:"map",role:"region","aria-label":window.SignageLanguage.t("{1} interactive map",(title)),style:"height:"+(large?"clamp(300px,55vh,600px)":"clamp(220px,34vh,310px)")+";background:#edf1f5"});
    var warning=h("p",{class:"note",role:"status"});warning.hidden=true;box.appendChild(frame);box.appendChild(warning);
    function warn(text){warning.textContent=text;warning.hidden=false;}
    var L=root.L,map,layer,tiles;
    if(L)try{
      map=L.map(frame,{scrollWheelZoom:false});
      tiles=L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"&copy; OpenStreetMap contributors"});
      var failed=false;tiles.on("loading",()=>{warning.hidden=true;failed=false;}).on("tileerror",()=>{failed=true;}).on("load",()=>{if(failed)warn(window.SignageLanguage.t("Some map tiles could not load. Work is still available in the list."));});
      layer=L.layerGroup().addTo(map);
      var observer=new MutationObserver(function(){if(!frame.isConnected){observer.disconnect();map.remove();}});observer.observe(A.view,{childList:true});
    }catch(e){if(map)map.remove();map=null;}
    if(!map){warn(window.SignageLanguage.t("The embedded map is unavailable. Work is still available in the list."));frame.hidden=true;}
    return function draw(rows,reset){
      var groups=new Map(),missing=0;
      rows.forEach(function(w){if(!validPoint(w.asset)){missing++;return;}var lat=Number(w.asset.lat),lng=Number(w.asset.lng),key=lat+","+lng;if(!groups.has(key))groups.set(key,{lat:lat,lng:lng,rows:[]});groups.get(key).rows.push(w);});
      summary.textContent=window.SignageLanguage.t("{1} of {2} mapped · {3} without coordinates",(rows.length-missing),(rows.length),(missing));
      if(!map)return;
      if(!frame.isConnected)return;layer.clearLayers();map.closePopup();frame.hidden=!groups.size;if(!groups.size){if(map.hasLayer(tiles))map.removeLayer(tiles);warning.hidden=true;return;}
      map.invalidateSize();var points=[];
      groups.forEach(function(p){
        var pop=h("div",{style:"max-height:170px;overflow:auto"});p.rows.forEach(function(w){var caption=w.title+" · "+w.stage;if(w.href)pop.appendChild(h("a",{href:w.href,text:caption,style:"display:block;padding:5px 0"}));else pop.appendChild(h("div",{text:caption,style:"padding:5px 0"}));});
        pop.appendChild(streetViewLink(p.lat,p.lng,true));
        var ink=p.rows.length>1?"#374663":p.rows[0].color||"#125bbd";
        var icon=L.divIcon({className:"work-map-pin",html:'<span style="display:grid;place-items:center;width:24px;height:24px;color:white;font-weight:bold;background:'+ink+';border:2px solid white;box-sizing:border-box;border-radius:50%;box-shadow:0 0 0 1px '+ink+'">'+(p.rows.length>1?p.rows.length:"")+'</span>',iconSize:[24,24],iconAnchor:[12,12]});
        L.marker([p.lat,p.lng],{icon:icon,title:p.rows.length===1?p.rows[0].title:window.SignageLanguage.t("{1} work records at this location",(p.rows.length))}).addTo(layer).bindPopup(pop);points.push([p.lat,p.lng]);
      });
      if(reset!==false)map.fitBounds(points,{padding:[24,24],maxZoom:16,animate:false});
      if(!map.hasLayer(tiles))tiles.addTo(map);
    };
  }
  async function showWorkOverview() {
    A.clear();if(A.getMe()?.role!=="head_manager")return;
    A.view.appendChild(h("h2",{text:window.SignageLanguage.t("All work map")}));A.view.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("One map for Survey, Proposals, Factory, Installation, Review and completed work. Pins use registered object locations.")}));
    var msg=h("p",{class:"msg",role:"status",text:window.SignageLanguage.t("Loading work…")});A.view.appendChild(msg);
    if(navigator.onLine===false){msg.textContent=window.SignageLanguage.t("Connect to load the work map.");A.view.appendChild(A.backBtn());return;}
    var results;
    try {results=await Promise.all([pageWork("assets","objectid,lat,lng,stage,zone,team","objectid"),pageWork("proposals","id,objectid,cm_no,stage,zone","id"),pageWork("install_jobs","id,cm_no,objectid,team,status,return_reason","id")]);}
    catch(e){if(!msg.isConnected)return;msg.textContent=window.SignageLanguage.t("Work could not load. Try again when connected.");A.view.appendChild(A.backBtn());return;}
    if(!msg.isConnected||location.hash!=="#work-map")return;
    var [assets,props,jobs]=results,assetBy=new Map(assets.map(a=>[a.objectid,a])),jobBy=new Map(jobs.map(j=>[j.cm_no,j])),propObjs=new Set(props.map(p=>p.objectid)),propCms=new Set(props.map(p=>p.cm_no).filter(Boolean));
    var laneNames={registered:["Survey","#survey","#125bbd"],awaiting_proposal:["Proposals","#awaiting","#7642a9"],awaiting_approval:["Proposals","#proposals","#7642a9"],ready_for_factory:["Factory","#factory","#a45608"],factory_cm:["Factory","#factory","#a45608"],ready_for_installation:["Installation","#installation-entry","#00786c"],pending_review:["Review","#review","#ae3526"],complete:["Complete","#review","#435365"]};
    function work(objectid,cm,stage,team,href,state){var a=assetBy.get(objectid),lane=laneNames[stage]||["Other",null,"#515c6b"];return {title:cm||window.SignageLanguage.t("Object {1}",(objectid)),objectid,asset:a,team:team||a?.team||"",lane:lane[0],stage:state?lane[0]+" · "+state:lane[0],color:lane[2],href:href||lane[1]};}
    function stageOf(j){return j.status==="pending_review"?"pending_review":j.status==="complete"?"complete":"ready_for_installation";}
    function jobWork(j){var stage=stageOf(j),active=stage==="ready_for_installation";return work(j.objectid,j.cm_no,stage,j.team,active?"#installation-entry/"+j.id:"#review/"+encodeURIComponent(j.cm_no),active?(j.status==="not_started"?"Not started":j.return_reason?"Returned":"In progress"):null);}
    var jobObjs=new Set(jobs.map(j=>j.objectid));
    var works=assets.filter(a=>!propObjs.has(a.objectid)&&!jobObjs.has(a.objectid)).map(a=>work(a.objectid,null,a.stage,a.team,a.stage==="registered"?"#survey/"+encodeURIComponent(a.objectid):null));
    props.forEach(function(p){var j=jobBy.get(p.cm_no);if(j){works.push(jobWork(j));return;}var factory=["ready_for_factory","factory_cm"].includes(p.stage);works.push(work(p.objectid,p.cm_no,p.stage,null,factory?"#factory/"+p.id:"#proposal/"+p.id));});
    jobs.filter(j=>!propCms.has(j.cm_no)).forEach(j=>works.push(jobWork(j)));
    var shell=A.view.closest(".card"),oldMax=shell&&shell.style.maxWidth;
    if(shell){shell.style.maxWidth="1200px";var watch=new MutationObserver(()=>{if(!msg.isConnected||location.hash!=="#work-map"){watch.disconnect();shell.style.maxWidth=oldMax;}});watch.observe(A.view,{childList:true});}
    var search=h("input",{type:"search",placeholder:window.SignageLanguage.t("Search CM or OBJECTID"),"aria-label":window.SignageLanguage.t("Search work by CM or OBJECTID"),class:"full"});
    var lane=h("select",{"aria-label":window.SignageLanguage.t("Workflow stage"),style:"min-height:44px;font:inherit;margin:8px 0;max-width:100%"},h("option",{value:"",text:window.SignageLanguage.t("All stages")}));
    [...new Set(works.map(w=>w.lane))].sort().forEach(w=>lane.appendChild(h("option",{value:w,text:w})));
    A.view.appendChild(search);A.view.appendChild(lane);var draw=attachWorkMap(A.view,window.SignageLanguage.t("Work locations"),true),list=h("div");A.view.appendChild(list);A.view.appendChild(A.backBtn());
    var key=h("p",{class:"note","aria-label":window.SignageLanguage.t("Map legend"),style:"display:flex;gap:8px 14px;flex-wrap:wrap"});
    Object.values(laneNames).filter((x,i,a)=>a.findIndex(y=>y[0]===x[0])===i).forEach(x=>key.appendChild(h("span",null,h("span",{"aria-hidden":"true",style:"color:"+x[2],text:"● "}),h("span",{text:x[0]}))));
    A.view.insertBefore(key,A.view.querySelector("section"));
    function render(){var q=search.value.trim().toLowerCase(),rows=works.filter(w=>(!lane.value||w.lane===lane.value)&&(!q||(w.title+" "+w.objectid).toLowerCase().includes(q)));msg.textContent=window.SignageLanguage.t("{1} work records",(rows.length));draw(rows);list.replaceChildren();var shown=0;
      function more(){var end=Math.min(rows.length,shown+50);for(;shown<end;shown++){var w=rows[shown],caption=w.title+" · "+w.stage+(!validPoint(w.asset)?" · No coordinates":"");list.appendChild(h("p",{class:"pick"},w.href?h("a",{href:w.href,text:caption}):h("span",{text:caption})));}if(shown<rows.length){var b=A.btn(window.SignageLanguage.t("Show 50 more"),function(){b.remove();more();},"grey");list.appendChild(b);}}more();}
    search.oninput=lane.onchange=render;render();
  }
  A.workMaps={
    fixedList:attachWorkMap,
    streetViewLink:streetViewLink,
    recordList:function(parent,title,all,identify){
      var draw=attachWorkMap(parent,title,false),latest=[],assets=null;
      function update(){if(assets)draw(latest.map(w=>Object.assign(identify(w),{asset:assets[w.objectid]})));}
      assetsForJobs(all).then(function(byId){assets=byId;update();},function(){var box=parent.querySelector('section:last-of-type');if(box&&box.getAttribute("aria-label")===title){box.replaceChildren(h("h3",{text:title}),h("p",{class:"note",text:window.SignageLanguage.t("Map locations could not load. Work is still available in the list.")}));}});
      return function(rows){latest=rows;update();};
    },
    detail:appendManagerLocation,
    lookupDetail:function(objectid, title, parent){
      var wrap=h("div");(parent||A.view).appendChild(wrap);
      db.from("assets").select("lat,lng").eq("objectid",objectid).maybeSingle().then(function(r){if(!wrap.isConnected)return;if(r.error){wrap.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("The registered location could not load. Try reopening this record.")}));return;}appendManagerLocation(r.data||{},objectid,title,wrap);},function(){if(wrap.isConnected)wrap.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("The registered location could not load. Try reopening this record.")}));});
    }
  };

  // ================================================================ JOB PAGE
  var ITEM_NUM = ["sign_qty", "post_qty", "foundation_qty", "post_height_mm", "post_mounting_height_mm", "fnd_l_mm", "fnd_w_mm", "fnd_h_mm"];
  var unsub = [];
  async function showJob(hash) {
    unsub.forEach(function (f) { f(); }); unsub = [];
    A.clear();
    var fromManager = hash.indexOf("#installation-entry/") === 0;
    var jobId = hash.slice((fromManager ? "#installation-entry/" : "#install/").length);
    var me = A.getMe(), isOfficeUser = A.isOffice();
    if (fromManager && me?.role !== "head_manager") return;
    var hours = await root.SettingsLogic.load(db);   // working-hours window (warn-only outside it)
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(status);
    var detail;
    try { detail = await loadDetail(jobId); } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(backBtn()); return; }
    if(fromManager && (detail.offline || navigator.onLine===false || !["not_started","in_progress"].includes(detail.job.status))){status.textContent=detail.offline||navigator.onLine===false?window.SignageLanguage.t("Connect to open this installation job."):window.SignageLanguage.t("This job has left the entry list. Open Review installations to see submitted work.");A.view.appendChild(A.btn(window.SignageLanguage.t("Back to Installation list"),function(){location.hash="#installation-entry";},"grey"));return;}
    var configured=contractFor(detail), job = detail.job, locked = !isOfficeUser && !(job.status === "not_started" || job.status === "in_progress");
    status.className = "msg"; status.textContent = detail.offline ? window.SignageLanguage.t("Offline: the job is shown from this phone. Everything you enter is saved here and sent later.") : "";

    // ---- form state (from the draft if there is one, else from the database)
    var draft = await getDraft(jobId);
    const nowGuard=controls?.stamp(configured,me?.email,job.team);
    if(root.TeamFormPolicySource&&draft&&(configured||draft.formGuard)&&!controls.sameStamp(draft.formGuard,nowGuard)){
      status.className="msg bad";status.textContent=T("A different login or form version has an unsynced draft for this job. The draft was kept and was not opened or sent.");
      A.view.appendChild(backBtn());return;
    }
    var localBeforeReturn=!isOfficeUser && draft && (draft.returnedAtSeen||null)!==(job.returned_at||null);
    if(localBeforeReturn)locked=true;
    var form = draft ? { job: draft.job, items: draft.items } : { job: { scrap_sign: job.scrap_sign, scrap_sign_qty: job.scrap_sign_qty, scrap_post: job.scrap_post, scrap_post_qty: job.scrap_post_qty, scrap_foundation: job.scrap_foundation, scrap_foundation_qty: job.scrap_foundation_qty, notes: job.notes }, items: {} };
    if (!draft) detail.items.forEach(function (it) { form.items[it.sign_no] = { sign_qty: it.sign_qty, post_qty: it.post_qty, foundation_qty: it.foundation_qty, sign_size_mm: it.sign_size_mm, sign_thickness_mm: it.sign_thickness_mm, post_height_mm: it.post_height_mm, post_mounting_height_mm: it.post_mounting_height_mm, post_thickness_mm: it.post_thickness_mm, fnd_l_mm: it.fnd_l_mm, fnd_w_mm: it.fnd_w_mm, fnd_h_mm: it.fnd_h_mm, scrap_sign_size: it.scrap_sign_size, scrap_post_size: it.scrap_post_size, scrap_foundation_size: it.scrap_foundation_size, remarks: it.remarks }; });
    var counts = detail.counts, photoRows = detail.photos || [], photoUi = {}, saveTimer = null;
    var canEditPhotos = !locked || isOfficeUser;
    var reflectiveCards=new Map(), chromaCards=new Map(), reflectiveEditors=new Set(), reflectiveSubmitting=false, reflectiveQueued=!!draft?.submitRequested;
    function ownReflective(it){return it?.meta?.reflective?.actor===me.email && it.meta.ownerId===jobId;}
    function ownChroma(it){return it?.meta?.chromaticity?.actor===me.email&&it.meta.ownerId===jobId;}
    function canChroma(){return detail.chromaticityEnabled===true&&detail.chromaticityLoadedFor===me.email&&reflectiveCurrent();}
    function reflectiveCanRecover(){return !locked && me.role==='install' && !reflectiveSubmitting && location.hash===hash && status.isConnected && A.getMe()?.email===me.email;}
    function reflectiveCurrent(){return detail.reflectiveEnabled && reflectiveCanRecover() && !reflectiveQueued;}
    function reflectivePhoto(test){
      var p=photoRows.find(function(q){return q.id===test.photo_id;});
      if(!p)return h('small',{class:'note',text:T('Tester photo unavailable')});
      var button=A.btn(T('View tester photo'),async function(){
        try{var url=await Photos.dataUrl(db,p.drive_file_id);if(location.hash===hash&&root.Viewer)Viewer.open({url:url,canRemove:false});}
        catch{if(location.hash===hash)msg.textContent=T('Tester photo unavailable');}
      },'grey small');
      return p.imported_from_phone?h('div',null,button,h('small',{class:'note',text:T('Imported from phone')})):button;
    }
    var ownReflectiveQueued=(await PhotoQueue.all()).filter(ownReflective);
    if(!status.isConnected||location.hash!==hash)return;
    function addReflective(sign){
      if(controls?.visible(configured,"test:reflectivity")===false)return null;
      if(!root.ReflectiveTest||!Array.isArray(detail.reflective)||detail.reflectiveLoadedFor!==me.email)return null;
      if(!detail.reflectiveEnabled&&!detail.reflective.some(t=>t.proposal_sign_id===sign.id)&&!ownReflectiveQueued.some(it=>it.meta.reflective.proposalSignId===sign.id))return null;
      var scopedGrade=detail.reflectiveColourTrial===true&&me.role==='install'&&detail.reflectiveLoadedFor===me.email&&root.ReflectivityGrade;
      var grade=scopedGrade?{jobId:jobId,get:function(){const g=detail.reflectiveGrade;if(!g)return null;return {single:Number(sign.qty)===1,active:g.active,session:g.sessions?.find(x=>x.signId===sign.id),grades:g.grades||[]};},start:async function(rev,roster,request,replaces){
        if(!reflectiveCurrent()||navigator.onLine===false||Number(sign.qty)!==1||(await getDraft(jobId))?.submitRequested)throw Error('Grading not available');
        if(replaces&&(await PhotoQueue.all()).some(x=>ownReflective(x)&&x.meta.reflective.gradingSession===replaces))throw Error('Wait for this measurement to sync before changing the roster');
        const answer=await db.rpc('signage_reflectivity_grade_start',{p_job:jobId,p_sign:sign.id,p_team:job.team,p_returned_at:job.returned_at||null,p_revision:rev,p_roster:roster,p_request:request,p_replace:replaces});
        if(answer.error||!answer.data)throw answer.error||Error('Not confirmed');
        if(!reflectiveCurrent())return;
        detail.reflectiveGrade.sessions=[...(detail.reflectiveGrade.sessions||[]).filter(x=>x.signId!==sign.id),answer.data];
        await kvSet('jobdetail:'+jobId,detail);refresh();
      }}:null;
      var entry=root.ReflectiveTest.mount({grade:grade,editable:!locked&&detail.reflectiveEnabled&&me.role==='install',colourTrial:!detail.offline&&detail.reflectiveColourTrial===true&&detail.reflectiveEnabled===true&&me.role==='install'&&detail.reflectiveLoadedFor===me.email,phoneImport:phoneImport,canEdit:reflectiveCurrent,canRecover:reflectiveCanRecover,syncedPhoto:reflectivePhoto,
        queuedPhoto:function(it){var thumb=localThumbs.get(it.id);return thumb?A.btn(T('View tester photo'),function(){if(root.Viewer)Viewer.open({url:thumb.u,canRemove:false});},'grey small'):null;},
        setOpen:function(open){if(open)reflectiveEditors.add(sign.id);else reflectiveEditors.delete(sign.id);refresh();},
        save:async function(original,takenAt,test,imported,gradingSession){
          if(!reflectiveCurrent())throw Error('Job not editable');
          var current=await getDraft(jobId);if(current?.submitRequested)throw Error('Review already queued');
          if(gradingSession&&(grade?.get()?.session?.id!==gradingSession||Number(sign.qty)!==1))throw Error('Sign grade changed');
          if(gradingSession&&(await PhotoQueue.all()).some(x=>ownReflective(x)&&x.meta.reflective.gradingSession===gradingSession&&x.meta.reflective.test.colour===test.colour))throw Error('This colour is already queued');
          // Use the photo evidence pipeline, but OCR reads the original before stamping and compression.
          if(imported===true){if(!phoneImport||!await phoneImport.canChoose())throw Error('Choose from phone unavailable');}
          else {try{await getPosition();}catch{}}
          var fix=imported===true?null:lastFix;
          var blob=await Photos.compress(original,{category:root.ReflectiveTest.category,lat:fix?fix.lat:null,lng:fix?fix.lng:null,takenAt:takenAt,imported:imported===true});
          if(!reflectiveCurrent()||(await getDraft(jobId))?.submitRequested)throw Error('Job not editable');
          return PhotoQueue.add({ownerType:'install_reflective_v1',ownerId:jobId,folder:job.cm_no,objectid:job.objectid,cmNo:job.cm_no,category:root.ReflectiveTest.category,signNo:sign.slot_no,
            lat:fix?fix.lat:null,lng:fix?fix.lng:null,takenAt:takenAt,importedFromPhone:imported===true,reflective:{actor:me.email,team:job.team,returnedAt:job.returned_at||null,proposalSignId:sign.id,test:test,...(gradingSession?{gradingSession}: {})}},blob);
        }, retry:async function(it){if(reflectiveCanRecover()&&ownReflective(it))await PhotoQueue.retry(it.id);},
        discard:async function(it){if(!reflectiveCanRecover()||!ownReflective(it)||!confirm(T('Discard this local test and photo?')))return;
           try{await PhotoQueue.discardReflective(it.id,me.email);refresh();}catch{msg.textContent=T('Photo sync is running. Wait and try again.');}}
      });reflectiveCards.set(sign.id,entry);return entry.node;
    }
    function addChroma(sign){
      if(controls?.visible(configured,"test:chromaticity")===false)return null;
      if(!root.ChromaticityTest||!Array.isArray(detail.chromaticity)||detail.chromaticityLoadedFor!==me.email)return null;
      var c=root.ChromaticityTest.mount({editable:detail.chromaticityEnabled&&!locked&&me.role==='install',phoneImport:phoneImport,canEdit:canChroma,canRecover:reflectiveCanRecover,
        syncedPhoto:reflectivePhoto,queuedPhoto:function(it){var thumb=localThumbs.get(it.id);return thumb?A.btn(T('View tester photo'),function(){if(root.Viewer)Viewer.open({url:thumb.u,canRemove:false});},'grey small'):null;},
        setOpen:function(open){var id='chromaticity|'+sign.id;if(open)reflectiveEditors.add(id);else reflectiveEditors.delete(id);refresh();},
        save:async function(original,takenAt,test,imported){
          if(!canChroma()||(await getDraft(jobId))?.submitRequested)throw Error('Job not editable');
          if(imported===true){if(!phoneImport||!await phoneImport.canChoose())throw Error('Choose from phone unavailable');}else{try{await getPosition();}catch{}}
          var fix=imported===true?null:lastFix;
          var blob=await Photos.compress(original,{category:root.ChromaticityTest.category,lat:fix?fix.lat:null,lng:fix?fix.lng:null,takenAt:takenAt,imported:imported===true});
          if(!canChroma()||(await getDraft(jobId))?.submitRequested)throw Error('Job not editable');
          return PhotoQueue.add({ownerType:'install_chromaticity_v1',ownerId:jobId,folder:job.cm_no,objectid:job.objectid,cmNo:job.cm_no,category:root.ChromaticityTest.category,signNo:sign.slot_no,lat:fix?fix.lat:null,lng:fix?fix.lng:null,takenAt:takenAt,importedFromPhone:imported===true,
            chromaticity:{actor:me.email,team:job.team,returnedAt:job.returned_at||null,proposalSignId:sign.id,test:test}},blob);
        },retry:async it=>{if(reflectiveCanRecover()&&ownChroma(it))await PhotoQueue.retry(it.id);},discard:async it=>{if(!reflectiveCanRecover()||!ownChroma(it)||!confirm(T('Discard this local test and photo?')))return;try{await PhotoQueue.discardReflective(it.id,me.email);refresh();}catch{msg.textContent=T('Photo sync is running. Wait and try again.');}}
      });chromaCards.set(sign.id,c);return c.node;
    }
    function photoRemoved(p) {
      photoRows = photoRows.filter(function (x) { return x.id !== p.id; }); detail.photos = photoRows;
      var k = p.category + "|" + (p.sign_no || 0); counts[k] = Math.max(0, (counts[k] || 1) - 1); detail.counts = counts;
    }
    if(!locked && !isOfficeUser && !document.getElementById("install-action-css")){var st=h("style",{id:"install-action-css",text:'.install-action-bar{box-sizing:border-box;position:fixed;bottom:0;left:0;right:0;z-index:5;background:white;border-top:1px solid #d7dce5;box-shadow:0 -3px 12px #12263b1a;padding:10px max(16px,env(safe-area-inset-right)) max(9px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));color:#243851}.install-action-detail{min-height:1.2em;margin:3px 0 8px;color:#44546a;font-size:13px;line-height:1.3}.install-action-buttons{display:grid;grid-template-columns:minmax(0,auto) minmax(0,1fr);gap:8px}.install-action-buttons button{margin:0;min-height:44px;padding:6px 8px;line-height:1.2;font-size:15px}.install-action-buttons .grey{background:white;color:#16488b;border:1px solid #b1c5e2}.install-action-buttons button:disabled{background:#f0f2f6;color:#425269;cursor:default}.install-action-keyboard{display:none}.install-action-spacer{min-height:20px}\n@media(min-width:720px){.install-action-bar{max-width:680px;margin:auto;border-radius:10px 10px 0 0}}\n'});document.head.appendChild(st);}
    var fieldTargets={}, actionBar=null, actionStatus, actionDetail, actionNext, submitButton, localSaveFailed=false, localWritePending=false, viewTick=0, editTick=0;
    var localWrite=Promise.resolve(), navigating=false;
    function notePersist(promise){var seq=++editTick;localWritePending=true;refresh();localWrite=promise.then(function(value){if(seq===editTick){localWritePending=false;localSaveFailed=false;}refresh();return value;},function(err){if(seq===editTick){localWritePending=false;localSaveFailed=true;}refresh();throw err;});return localWrite;}
    async function leaveJob(){
      if(reflectiveEditors.size&&!confirm(T('Discard this unsaved test?')))return;
      if(navigating)return;
      navigating=true;
      try {
        while(localWritePending){await localWrite.catch(function(){});}
        if(localSaveFailed)await persist();
        if(location.hash===hash)location.hash="#install";
      } catch(e){status.textContent=T("Try Save draft again before leaving this job.");}
      finally{navigating=false;}
    }
    function keyboardLayout(){if(!actionBar)return;var el=document.activeElement, v=root.visualViewport;actionBar.classList.toggle('install-action-keyboard',!!v && root.innerHeight-v.height>120 && !!el && el.matches('input:not([type=checkbox]):not([type=file]),textarea'));}

    var d0 = draft || { dirty: false, submitRequested: false, lastError: null };
    function persist(extra) {var body=structuredClone({job:form.job,items:form.items}),editId=PhotoQueue.uuid();return notePersist(Store.kvChange(draftKey(jobId),function(latest){return Object.assign(latest||{submitRequested:false,lastError:null},body,{dirty:true,editId:editId,formGuard:nowGuard,returnedAtSeen:job.returned_at||null,managerEntry:fromManager,managerExpectedAt:fromManager?(latest?.managerExpectedAt||detail.job.updated_at):null},extra||{});}));}
    function changed() {if(locked)return;clearTimeout(saveTimer);persist().then(function(){savedLine.textContent=window.SignageLanguage.t("Saved on this phone");},function(){savedLine.textContent=window.SignageLanguage.t("Not saved on this phone");});savedLine.className="note";saveTimer=setTimeout(function(){if(!localSaveFailed && navigator.onLine!==false)syncJob(jobId);},500);}


    if(!isOfficeUser)A.view.appendChild(A.btn(T("Back to my jobs"),leaveJob,"grey"));
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("CM {1}",(job.cm_no)) }));
    if (job.return_reason && job.status === "in_progress") A.view.appendChild(h("div", { class: "card2" }, h("b", { class: "bad", text: window.SignageLanguage.t("Returned for re-installation") }), h("p", { text: job.return_reason })));
    if (locked) A.view.appendChild(h("p", { class: "bad", text: T(localBeforeReturn?"This draft predates the Factory return. It is kept here and will not overwrite the new assignment.":"This job was submitted. Factory can review it now.") }));
    if(localBeforeReturn && !detail.offline && ["not_started","in_progress"].includes(job.status)) {
      var reopen=A.btn(T("Keep old draft and open new assignment"),async function(){
        if(reopen.disabled||navigator.onLine===false)return;
        reopen.disabled=true;
        try {
          var old=await Store.kvGet(draftKey(jobId));
          var raw=JSON.stringify(old),expected=JSON.stringify(draft);
          if(!old||raw!==expected)throw new Error(T("The draft changed. Reopen this job before trying again."));
          await Store.kvChange("jobrecovery:"+jobId,function(list){return (list||[]).some(d=>JSON.stringify(d)===raw)?list:[...(list||[]),old];});
          var kept=await Store.kvChange(draftKey(jobId),function(current){return JSON.stringify(current)===raw?undefined:current;});
          if(kept)throw new Error(T("The draft changed. Reopen this job before trying again."));
          if(reopen.isConnected&&location.hash===hash)showJob(hash);
        } catch(e){status.className="msg bad";status.textContent=e.message||String(e);}
        finally{reopen.disabled=false;}
      },"grey");A.view.appendChild(reopen);
    }
    if(!isOfficeUser){
      var recovery=await kvGet("jobrecovery:"+jobId);
      if(location.hash!==hash||!status.isConnected)return;
      if(recovery?.length){
        var copies=h("details",{class:"card2"},h("summary",{text:T("Earlier drafts kept on this phone")}));
        copies.appendChild(h("p",{class:"note",text:T("These are local recovery copies. They will not be uploaded.")}));
        recovery.forEach(function(copy){
          var details=h("div",{class:"card2"},h("p",{text:T("Notes")+": "+(copy.job?.notes||"–")}));
          Object.entries(copy.items||{}).forEach(function(pair){var fields=Object.entries(pair[1]).filter(([,value])=>value!=null&&value!=="").map(([key,value])=>T(key)+": "+value);details.appendChild(h("p",{text:T("Sign {1}",pair[0])+" · "+fields.join(" · ")}));});
          copies.appendChild(details);
        });A.view.appendChild(copies);
      }
    }
    if (d0.lastError) A.view.appendChild(h("p", { class: "bad", text: displayDraftError(d0.lastError) }));
    var a = detail.asset || {};
    A.view.appendChild(h("div", { class: "card2" }, A.row(window.SignageLanguage.t("OBJECTID"), job.objectid), A.row(window.SignageLanguage.t("Zone"), a.zone || "-"), A.row(window.SignageLanguage.t("Proposed work"), detail.proposal.proposed_work || "-"),
      a.lat != null ? h("div", { class: "row" }, h("span", { text: window.SignageLanguage.t("Location") }), h("a", { href: "https://www.google.com/maps?q=" + a.lat + "," + a.lng, target: "_blank", rel: "noopener", text: window.SignageLanguage.t("Open in Maps") })) : null));
    if (fromManager) appendManagerLocation(a, job.objectid);
    else {var jobMap=h("details",{class:"card2"},h("summary",{text:window.SignageLanguage.t("Installation map")}));A.view.appendChild(jobMap);jobMap.ontoggle=function(){if(jobMap.open&&jobMap.children.length===1)appendManagerLocation(a,job.objectid,window.SignageLanguage.t("Job location"),jobMap);};}
    var savedLine = h("div", { class: "note", text: d0.dirty ? window.SignageLanguage.t("Waiting to sync") : "" });

    function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: window.SignageLanguage.t(label) }), input); }
    function numInput(slot, key, label, ph) {
      if(controls?.visible(configured,"field:"+key)===false)return document.createDocumentFragment();
      var it = form.items[slot] = form.items[slot] || {}, i = h("input", { type: "number", min: "0", inputmode: "numeric" }); i.value = it[key] == null ? "" : it[key]; if (ph) i.placeholder = ph; if (locked) i.disabled = true;
      i.oninput = function () { var n = int(i.value); it[key] = Number.isNaN(n) ? null : n; changed(); refresh(); }; fieldTargets["field|"+slot+"|"+key]=i; return fld(controls?.required(configured,"field:"+key)?T("{1} (required)",T(label)):label,i);
    }
    function textInput(slot, key, label) {
      if(controls?.visible(configured,"field:"+key)===false)return document.createDocumentFragment();
      var it = form.items[slot] = form.items[slot] || {}, i = h("input", { type: "text" }); i.value = it[key] || ""; if (locked) i.disabled = true;
      i.oninput = function () { it[key] = i.value; changed(); refresh(); }; fieldTargets["field|"+slot+"|"+key]=i; return fld(controls?.required(configured,"field:"+key)?T("{1} (required)",T(label)):label,i);
    }

    // ---- photo control (saved on the phone first, uploaded in the background)
    var localThumbs = new Map(), photoFetch = 0;
    function updateQueued(items) {
      var alive=new Set(items.map(function(it){return it.id;}));
      localThumbs.forEach(function(t,id){if(!alive.has(id)){URL.revokeObjectURL(t.u);localThumbs.delete(id);}});
      items.forEach(function(it){if(it.blob && !localThumbs.has(it.id))localThumbs.set(it.id,{qid:it.id,u:URL.createObjectURL(it.blob),imported:it.meta.importedFromPhone===true,k:it.meta.category+"|"+(it.meta.signNo||0)});});
    }
    function disposeOnExit(){if(location.hash!==hash){unsub.forEach(function(f){f();});unsub=[];}}
    root.addEventListener("hashchange",disposeOnExit);
    unsub.push(function(){updateQueued([]);root.removeEventListener("hashchange",disposeOnExit);});
    function galleryCurrent(){return canEditPhotos&&!locked&&!reflectiveSubmitting&&!reflectiveQueued&&status.isConnected&&location.hash===hash&&A.getMe()?.email===me.email&&["not_started","in_progress"].includes(job.status);}
    var phoneImport=galleryCurrent()&&A.SurveyPhoneImport?.form(me,function(){return status.isConnected&&location.hash===hash&&A.getMe()?.email===me.email;},galleryCurrent);
    function photoControl(rule, n, minOv) {
      var min = minOv || rule.min_count;
      var k = rule.category + "|" + (n || 0), thumbs = h("div", { class: "thumbs" }), text = h("div", { class: "note" });
      var savedWrap = h("div", { class: "thumbs" });
      function drawQueued() {
        thumbs.replaceChildren();
        localThumbs.forEach(function (t) {
          if(t.k!==k)return;
          var im = h("img", { src: t.u, class: "thumb", style: "width:64px;cursor:pointer", alt:t.imported?T("Imported from phone"):"" });
          im.onclick = function () {
            if (!root.Viewer) return;
            Viewer.open({ url: t.u, canRemove: canEditPhotos, onRemove: async function () {
              await PhotoQueue.discard(t.qid);
              refresh();
            } });
          };
          thumbs.appendChild(im);
        });
      }
      drawQueued();
      // Photos already saved on the server: tap to view full screen; removable until the job is submitted.
      function drawSaved() {
        savedWrap.replaceChildren();
        photoRows.filter(function (p) { return p.category + "|" + (p.sign_no || 0) === k; }).forEach(function (p) {
          var im = h("img", { class: "thumb", style: "width:64px;cursor:pointer;background:#eee", alt: "loading" });
          if (root.Viewer) Viewer.loadInto(db, im, p.drive_file_id);
          if(p.imported_from_phone)im.alt=T("Imported from phone");
          im.onclick = function () {
            if (!im.src || !root.Viewer) return;
            Viewer.open({ url: im.src, canRemove: canEditPhotos && navigator.onLine !== false, onRemove: async function () {
              var err = await Photos.remove(db, p.id);
              if (err) throw new Error(err);
              photoRemoved(p); refresh();
            } });
          };
          savedWrap.appendChild(im);
        });
      }
      drawSaved();
      var file = h("input", { type: "file", accept: "image/*", capture: "environment", style: "display:none" });
      async function preparePhoto(f, imported, chooserActive) {
        if(!f)return;
        try {
          if(imported&&(!chooserActive?.()||!galleryCurrent()||(await getDraft(jobId))?.submitRequested))return;
          if(!imported){try { await getPosition(); } catch (e0) { /* stamp works without a fix too */ }}
          var lat=!imported&&lastFix?lastFix.lat:null, lng=!imported&&lastFix?lastFix.lng:null;
          var blob = await Photos.compress(f, { category:rule.category, lat:lat, lng:lng, takenAt:imported?null:Date.now(), imported:imported });
          if(imported&&(!chooserActive?.()||!galleryCurrent()||(await getDraft(jobId))?.submitRequested))return;
          await PhotoQueue.add({ ownerType:rule.owner_type, ownerId:jobId, folder:job.cm_no, objectid:job.objectid, cmNo:job.cm_no, category:rule.category,
            signNo:n||null, lat:lat, lng:lng, takenAt:imported?null:Date.now(), importedFromPhone:imported },blob);
          refresh();
        } catch (e) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Photo failed: {1}",(e.message || e)); }
      }
      file.onchange=function(){var f=file.files[0];file.value="";return preparePhoto(f,false);};
      photoUi[k] = { text: text, min: min, drawSaved: drawSaved, drawQueued: drawQueued };
      var cam = h("button", { text: window.SignageLanguage.t("Take photo: {1}{2}",(rule.label),(min > 1 ? " (min " + min + ")" : "")), class: "small", onclick: function () { file.click(); } });
      fieldTargets["photo|"+k]=cam;
      if (locked && !isOfficeUser) cam.disabled = true;
      var inputs=phoneImport?phoneImport.attach(cam,file,preparePhoto):h("div",null,cam,file);
      return h("div",null,inputs,text,thumbs,savedWrap);
    }
    var pend = { total: 0 };
    function have(k) { return (counts[k] || 0) + (pend[k] || 0); }
    async function refresh() {
      var stamp=++viewTick, view=await Promise.all([PhotoQueue.all(),getDraft(jobId)]);if(stamp!==viewTick || !status.isConnected || location.hash!==hash)return;
      var queuedRows=queueFor(view[0],jobId,photoRows).filter(function(it){return it.meta.reflective?ownReflective(it):it.meta.chromaticity?ownChroma(it):true;});updateQueued(queuedRows);
      reflectiveQueued=!!view[1]?.submitRequested;
      phoneImport?.paint();
      reflectiveCards.forEach(function(entry,id){entry.draw((detail.reflective||[]).filter(function(t){return t.proposal_sign_id===id;}),queuedRows.filter(function(it){return it.meta.reflective?.proposalSignId===id;}),reflectiveCurrent());});
      chromaCards.forEach(function(entry,id){entry.draw((detail.chromaticity||[]).filter(function(t){return t.proposal_sign_id===id;}),queuedRows.filter(function(it){return it.meta.chromaticity?.proposalSignId===id;}),canChroma());});
      pend=pendingCounts(queuedRows); var current=view[1];
      Object.keys(photoUi).forEach(function (k) { var ui = photoUi[k], n = have(k), w = pend[k] || 0; ui.text.className = n >= ui.min ? "note ok" : "note bad"; ui.text.textContent = configured&&ui.min===0?T("Optional · {1} saved{2}",counts[k]||0,w?T(", {1} waiting to upload",w):""):T("{1} saved{2} (need {3})",counts[k]||0,w?", "+w+" waiting to upload":"",ui.min); if (ui.drawSaved) ui.drawSaved(); ui.drawQueued(); });
      queueNote.textContent = pend.total ? window.SignageLanguage.t("{1} photo(s) waiting to upload. They upload by themselves when there is signal.",(pend.total)) : "";
      var targets=[], miss = problems(detail, form, counts, pend, targets);
      if(actionBar){
        var offline=navigator.onLine===false, queued=current&&current.submitRequested;
        actionStatus.textContent=localSaveFailed?window.SignageLanguage.t("Draft not saved on this phone"):localWritePending?window.SignageLanguage.t("Saving draft on this phone…"):current?.lastError?window.SignageLanguage.t("Needs attention"):current?.dirty?(offline?window.SignageLanguage.t("Saved on this phone"):window.SignageLanguage.t("Draft waiting to sync")):current?window.SignageLanguage.t("Draft saved to server"):offline?window.SignageLanguage.t("Showing the copy on this phone"):window.SignageLanguage.t("No unsaved edits");
        actionDetail.textContent=localSaveFailed?window.SignageLanguage.t("Try Save draft again before leaving this job."):displayDraftError(current?.lastError)|| (queued?(pend.total?window.SignageLanguage.t("Review request queued. Waiting for photos to upload."):window.SignageLanguage.t("Review request queued. Not submitted yet.")):miss.length?miss[0]:pend.total?window.SignageLanguage.t("Photos are waiting to upload."):window.SignageLanguage.t("All required items are recorded."));
        actionNext.textContent=miss.length?window.SignageLanguage.t("Review {1} missing item{2}",(miss.length),(miss.length===1?"":"s")):queued?window.SignageLanguage.t("Review request queued"):offline||pend.total?window.SignageLanguage.t("Queue for review"):window.SignageLanguage.t("Submit for review");
        if(reflectiveEditors.size)actionDetail.textContent=T('Save or cancel the open meter test before submitting.');
        actionNext.disabled=!!queued&&!miss.length || localSaveFailed || localWritePending || reflectiveEditors.size>0 || reflectiveSubmitting;
        actionNext.onclick=miss.length?function(){ var target=fieldTargets[targets[0]];if(!target || !target.isConnected)target=checklist;target.scrollIntoView({block:"center"});target.focus({preventScroll:true});}:function(){submitButton.click();};
      }
      checklist.replaceChildren();
      if (!locked) { checklist.appendChild(h("b", { text: miss.length ? window.SignageLanguage.t("Still missing ({1})",(miss.length)) : window.SignageLanguage.t("Everything is recorded") })); miss.slice(0, 40).forEach(function (m) { checklist.appendChild(h("div", { class: "note bad", text: m })); }); if (miss.length > 40) checklist.appendChild(h("div", { class: "note", text: window.SignageLanguage.t("... and {1} more.",(miss.length - 40)) })); if (!miss.length) checklist.className = "card2 ok"; else checklist.className = "card2"; }
    }
    var queueNote = h("div", { class: "note" }), checklist = h("div", { class: "card2", tabindex:"-1" }), msg = h("div", { class: "msg" });
    var rulesBy = {}; detail.rules.forEach(function (r) { rulesBy[r.category] = r; });

    // ---- before / during (whole job)
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("1. Before and during") }));
    var jc = h("div", { class: "card2" });
    var wholeJob=configured?detail.rules.filter(r=>r.owner_type==='install'&&r.per==='job'):['before','during'].map(c=>rulesBy[c]).filter(Boolean);
    wholeJob.forEach(r=>jc.appendChild(photoControl(r,0)));
    A.view.appendChild(jc);

    // ---- each sign slot
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("2. Signs, posts, foundations") }));
    detail.signs.forEach(function (s) {
      var sg = detail.catalogue[s.sign_id] || {}, fi = detail.factory.filter(function (x) { return x.slot_no === s.slot_no; });
      var fSign = fi.filter(function (x) { return x.kind === "sign"; })[0], fPost = fi.filter(function (x) { return x.kind === "post"; })[0], fFnd = fi.filter(function (x) { return x.kind === "foundation"; })[0];
      var ex = expected(detail, s.slot_no), plan = h("div", { class: "note" });
      plan.appendChild(h("div", { text: window.SignageLanguage.t("Proposal: sign {1}. Factory: post {2}, foundation {3}.",(s.qty),(ex.post),(ex.foundation)) }));
      if (fSign) plan.appendChild(h("div", { text: window.SignageLanguage.t("Factory sign: {1}",([fSign.face_ref, fSign.shape, fSign.material, fSign.type, fSign.size_mm ? fSign.size_mm + " mm" : null].filter(Boolean).join(", "))) }));
      if (fPost) plan.appendChild(h("div", { text: window.SignageLanguage.t("Factory post: {1}",([fPost.post_type, fPost.mounting_height_mm != null ? "mounting " + fPost.mounting_height_mm + " mm" : null, fPost.height_mm != null ? "height " + fPost.height_mm + " mm" : null].filter(Boolean).join(", "))) }));
      if (fFnd) plan.appendChild(h("div", { text: window.SignageLanguage.t("Factory foundation: {1} mm",([fFnd.fnd_l_mm, fFnd.fnd_w_mm, fFnd.fnd_h_mm].map(function (v) { return v == null ? "-" : v; }).join(" x "))) }));
      var card = h("div", { class: "card2" }, h("div", { class: "pick", style: "cursor:default" }, Signs.thumb(sg, 56), h("div", null, h("b", { text: window.SignageLanguage.t("Sign {1}: {2}",(s.slot_no),(sg.code || "?")) }), h("div", { text: sg.name || "" }))), plan);
      card.appendChild(numInput(s.slot_no, "sign_qty", window.SignageLanguage.t("Installed sign qty"), "of " + s.qty));
      if (!locked && ["not_started","in_progress"].includes(job.status) && !draft?.submitRequested && detail.installItemsConfirmed)
        fillFactoryBlanks(detail, form, s, factoryMeasurements(fi, s));
      card.appendChild(textInput(s.slot_no, "sign_size_mm", T("Sign size (mm)")));
      card.appendChild(textInput(s.slot_no, "sign_thickness_mm", T("Sign thickness (mm)")));
      detail.rules.filter(function (r) { return r.per === "sign" && (r.part === "sign" || (configured&&!r.part)); }).forEach(function (r) { card.appendChild(photoControl(r, s.slot_no)); });
      var reflectiveCard=addReflective(s);if(reflectiveCard)card.appendChild(reflectiveCard);
      var chromaCard=addChroma(s);if(chromaCard)card.appendChild(chromaCard);
      if (ex.post > 0) {
        card.appendChild(h("b", { text: window.SignageLanguage.t("Post") })); card.appendChild(numInput(s.slot_no, "post_qty", window.SignageLanguage.t("Installed post qty"), "of " + ex.post));
        card.appendChild(numInput(s.slot_no, "post_height_mm", window.SignageLanguage.t("Post height (mm)"))); card.appendChild(numInput(s.slot_no, "post_mounting_height_mm", window.SignageLanguage.t("Mounting height (mm)"))); card.appendChild(textInput(s.slot_no, "post_thickness_mm", window.SignageLanguage.t("Post thickness (mm)")));
        detail.rules.filter(function (r) { return r.per === "sign" && r.part === "post"; }).forEach(function (r) { card.appendChild(photoControl(r, s.slot_no)); });
      }
      if (ex.foundation > 0) {
        card.appendChild(h("b", { text: window.SignageLanguage.t("Foundation") })); card.appendChild(numInput(s.slot_no, "foundation_qty", window.SignageLanguage.t("Installed foundation qty"), "of " + ex.foundation));
        card.appendChild(numInput(s.slot_no, "fnd_l_mm", window.SignageLanguage.t("Length L (mm)"))); card.appendChild(numInput(s.slot_no, "fnd_w_mm", window.SignageLanguage.t("Width W (mm)"))); card.appendChild(numInput(s.slot_no, "fnd_h_mm", window.SignageLanguage.t("Height H (mm)")));
        detail.rules.filter(function (r) { return r.per === "sign" && r.part === "foundation"; }).forEach(function (r) { card.appendChild(photoControl(r, s.slot_no)); });
      }
      A.view.appendChild(card);
    });

    // ---- scrap (only what was removed)
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("3. Removed (scrap)") }));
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
          inner.appendChild(fld(window.SignageLanguage.t("How many removed?"), qi));
          inner.appendChild(textInput(first, x[1], window.SignageLanguage.t("Scrap size (mm)")));
          if (rulesBy[x[0]]) inner.appendChild(photoControl(rulesBy[x[0]], 0, rulesBy[x[0]].min_count * scrapQty(form.job, x[0])));
        }
        refresh();
      }
      cb.onchange = function () { form.job[x[0]] = cb.checked; changed(); draw(); };
      sc.appendChild(h("label", { style: "display:block;margin-top:8px" }, cb, h("span", { text: " " + T(x[2]) }))); sc.appendChild(inner); draw();
    });
    A.view.appendChild(sc);
    var notes = h("textarea", { rows: "2", class: "full" }); notes.value = form.job.notes || ""; if (locked) notes.disabled = true;
    notes.oninput = function () { form.job.notes = notes.value; changed(); };
    if(controls?.visible(configured,"field:notes")!==false)A.view.appendChild(fld(window.SignageLanguage.t("Notes"), notes));
    A.view.appendChild(checklist); A.view.appendChild(queueNote); A.view.appendChild(savedLine);

    if (!locked) {
      var saveButton=A.btn(fromManager?window.SignageLanguage.t("Save entry"):isOfficeUser?window.SignageLanguage.t("Save (in progress)"):window.SignageLanguage.t("Save draft"), async function () { clearTimeout(saveTimer); d0.dirty = true; try {await persist();}catch(e){return;} msg.className = "msg"; msg.textContent = navigator.onLine === false ? window.SignageLanguage.t("Saved on this phone. It is sent when there is signal.") : window.SignageLanguage.t("Saving..."); await syncJob(jobId); var dd = await getDraft(jobId); msg.className = dd && dd.lastError ? "msg bad" : "msg ok"; msg.textContent = dd && dd.lastError ? displayDraftError(dd.lastError) : (navigator.onLine === false ? window.SignageLanguage.t("Saved on this phone. It is sent when there is signal.") : dd && dd.dirty ? window.SignageLanguage.t("Draft waiting to sync.") : window.SignageLanguage.t("Saved.")); }, "grey");
      if(isOfficeUser)A.view.appendChild(saveButton);
      if(fromManager){
        var managerBusy=false;
        var managerSubmit=A.btn(window.SignageLanguage.t("Submit for review"),async function(){
          if(managerBusy||A.getMe()?.role!=="head_manager"||!managerSubmit.isConnected)return;
          function tell(text,bad){msg.className=bad?"msg bad":"msg ok";msg.textContent=text;}
          if(navigator.onLine===false){tell(window.SignageLanguage.t("Connect to submit. Your review request has not been queued."),true);return;}
          managerBusy=true;managerSubmit.disabled=true;saveButton.disabled=true;
          var restore=Array.from(A.view.querySelectorAll("input:not(:disabled),textarea:not(:disabled),select:not(:disabled),button:not(:disabled)")).map(el=>{el.disabled=true;return el;});
          try {
            clearTimeout(saveTimer);
            var savedPhotos=await db.from("photos").select("category,sign_no,owner_type").eq("owner_id",jobId).is("removed_at",null);
            if(savedPhotos.error)throw savedPhotos.error;
            var confirmedCounts={};savedPhotos.data.forEach(function(p){var k=p.category+"|"+(p.sign_no||0);confirmedCounts[k]=(confirmedCounts[k]||0)+1;});
            var outstanding=await pendingFor(jobId), missing=problems(detail,form,confirmedCounts,{});
            if(outstanding.total){tell(window.SignageLanguage.t("Wait for {1} photo(s) to upload before submitting. Nothing has been submitted.",(outstanding.total)),true);return;}
            if(missing.length){tell(window.SignageLanguage.t("Not ready. {1}",(missing.slice(0,6).join(" "))),true);return;}
            if(!managerSubmit.isConnected||!confirm(window.SignageLanguage.t("Submit {1} to Review installations as Head Manager? This doesn't approve or close the job.",(job.cm_no))))return;
            if(navigator.onLine===false){tell(window.SignageLanguage.t("Connection lost. Nothing has been submitted."),true);return;}
            tell(window.SignageLanguage.t("Saving and submitting for review…"),false);
            await persist({submitRequested:false,lastError:null});
            for(var retry=0;syncing[jobId]&&retry<80;retry++)await new Promise(r=>setTimeout(r,100));
            await syncJob(jobId);
            var after=await getDraft(jobId);
            if(!after?.managerSavedAt||after.dirty||after.lastError||syncing[jobId]){tell(displayDraftError(after?.lastError)||window.SignageLanguage.t("The entry is not confirmed saved. Review wasn't requested. Try saving first."),true);return;}
            if(!managerSubmit.isConnected||A.getMe()?.role!=="head_manager"||navigator.onLine===false){tell(window.SignageLanguage.t("Review wasn't requested. Open the job online to try again."),true);return;}
            if((await pendingFor(jobId)).total){tell(window.SignageLanguage.t("Wait for all photos to upload before submitting."),true);return;}
            var r=await db.from("install_jobs").update({status:"pending_review",submit_lat:null,submit_lng:null}).eq("id",jobId).eq("updated_at",after.managerSavedAt).in("status",["not_started","in_progress"]).select("id,status").maybeSingle();
            if(r.error){if(isNetErr(r.error)){tell(window.SignageLanguage.t("Submission could not be confirmed. Reopen the job or check Review installations before retrying."),true);return;}throw r.error;}
            if(!r.data){tell(window.SignageLanguage.t("This job changed before submission. Reopen it or check Review installations."),true);return;}
            try{await Store.kvChange(draftKey(jobId),function(latest){return latest?.editId===after.editId?undefined:latest;});await kvDel("jobdetail:"+jobId);await kvDel("myjobs");}catch(e){/* The server already confirmed receipt. */}
            if(!managerSubmit.isConnected)return;
            A.clear();A.view.appendChild(h("h2",{text:window.SignageLanguage.t("Submitted for review")}));A.view.appendChild(h("p",{text:window.SignageLanguage.t("{1} is in Review installations. It has not been approved or closed.",(job.cm_no))}));
            A.view.appendChild(A.btn(window.SignageLanguage.t("Back to Installation list"),function(){location.hash="#installation-entry";},"grey"));
            A.view.appendChild(A.btn(window.SignageLanguage.t("Open in Review installations"),function(){location.hash="#review/"+encodeURIComponent(job.cm_no);},"grey"));
          }catch(e){tell(window.SignageLanguage.t("Submission not confirmed. {1}",(e?.message||"Check Review installations before retrying.")),true);}
          finally{managerBusy=false;managerSubmit.disabled=false;saveButton.disabled=false;restore.forEach(el=>{el.disabled=false;});}
        });
        A.view.appendChild(managerSubmit);
      }

      if (!isOfficeUser && hours && !root.SettingsLogic.inWindow(new Date().toISOString(), hours)) {
        A.view.appendChild(h("p", { class: "note bad", text: window.SignageLanguage.t("Outside working hours ({1}). You can still submit; Office will see an outside-hours flag.",(root.SettingsLogic.windowText(hours))) }));
      }
      if (!isOfficeUser) {submitButton=A.btn(window.SignageLanguage.t("Submit for review"), async function () {
        if(reflectiveEditors.size || reflectiveSubmitting)return;
        reflectiveSubmitting=true;refresh();try {
        pend = await pendingFor(jobId);
        var miss = problems(detail, form, counts, pend);
        if (miss.length) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Not ready. {1}{2}",(miss.slice(0, 6).join(" ")),(miss.length > 6 ? " ..." : "")); return; }
        if (!confirm(window.SignageLanguage.t("Submit CM {1} for Factory review? You cannot change it after this.",(job.cm_no)))) return;
        var fix = await getPosition();
        d0.dirty = true; d0.submitRequested = true; d0.fix = fix || lastFix || null; d0.lastError = null; try {await persist({submitRequested:true,fix:d0.fix,lastError:null});}catch(e){return;}
        msg.className = "msg"; msg.textContent = navigator.onLine === false ? window.SignageLanguage.t("Saved. It will be submitted when there is signal and all photos are uploaded.") : window.SignageLanguage.t("Submitting...");
        await syncJob(jobId); var dd = await getDraft(jobId);
        if (!dd || !msg.isConnected || location.hash!==hash) return;
        msg.className = dd.lastError ? "msg bad" : "msg"; msg.textContent = displayDraftError(dd.lastError) || (pend.total ? window.SignageLanguage.t("Waiting for {1} photo(s) to upload, then it is submitted.",(pend.total)) : window.SignageLanguage.t("It will be submitted when there is signal."));
        } finally {reflectiveSubmitting=false;refresh();}
      });
      actionStatus=h("strong",{role:"status"});actionDetail=h("div",{class:"install-action-detail"});actionNext=h("button",{type:"button"});
      actionBar=h("aside",{class:"install-action-bar","aria-label":window.SignageLanguage.t("Job actions")},actionStatus,actionDetail,h("div",{class:"install-action-buttons"},saveButton,actionNext));
      var spacer=h("div",{class:"install-action-spacer","aria-hidden":"true"});A.view.appendChild(spacer);A.view.appendChild(actionBar);
      var barObserver=new ResizeObserver(function(){spacer.style.height=actionBar.offsetHeight+"px";});barObserver.observe(actionBar);
      root.visualViewport?.addEventListener("resize",keyboardLayout);root.addEventListener("online",refresh);root.addEventListener("offline",refresh);document.addEventListener("focusin",keyboardLayout);document.addEventListener("focusout",keyboardLayout);
      unsub.push(function(){barObserver.disconnect();root.visualViewport?.removeEventListener("resize",keyboardLayout);root.removeEventListener("online",refresh);root.removeEventListener("offline",refresh);document.removeEventListener("focusin",keyboardLayout);document.removeEventListener("focusout",keyboardLayout);});
      }
    } else if (isOfficeUser) {
      A.view.appendChild(A.btn(window.SignageLanguage.t("Save changes"), async function () { clearTimeout(saveTimer); d0.dirty = true; await persist(); await syncJob(jobId); var dd = await getDraft(jobId); msg.className = dd && dd.lastError ? "msg bad" : "msg ok"; msg.textContent = dd && dd.lastError ? displayDraftError(dd.lastError) : window.SignageLanguage.t("Saved."); }));
    }
    if (isOfficeUser && !locked) { /* Office editing a job in progress uses the same buttons above */ }
    A.view.appendChild(msg); A.view.appendChild(fromManager?A.btn(T("Back to Installation list"),function(){location.hash="#installation-entry";},"grey"):isOfficeUser?backBtn():A.btn(T("Back to my jobs"),leaveJob,"grey"));

    unsub.push(PhotoQueue.onChange(function () {
      if (typeof navigator !== "undefined" && navigator.onLine === false) { refresh(); return; }
      var fetched=++photoFetch;
      Promise.all([db.from("photos").select("id,category,sign_no,owner_type,drive_file_id,taken_at,imported_from_phone,client_id").eq("owner_id", jobId).is("removed_at", null),
        root.ReflectiveTest?db.from("install_reflective_tests").select(root.ReflectiveTest.columns).eq("job_id",jobId).order("verified_at"):null,
        root.ChromaticityTest&&detail.chromaticityEnabled?db.from("install_chromaticity_tests").select(root.ChromaticityTest.columns).eq("job_id",jobId).order("verified_at"):null,
        root.ReflectivityGrade&&detail.reflectiveColourTrial&&me.role==="install"?db.rpc("signage_reflectivity_grade_context",{p_job:jobId}):null]).then(function (rows) {
        if(fetched!==photoFetch || !status.isConnected || location.hash!==hash||A.getMe()?.email!==me.email)return;
        var [r,tests,chromaTests,gradeUpdate]=rows;if(gradeUpdate&&!gradeUpdate.error)detail.reflectiveGrade=gradeUpdate.data;if(chromaTests&&!chromaTests.error&&Array.isArray(chromaTests.data)){detail.chromaticity=chromaTests.data;detail.chromaticityLoadedFor=me.email;}if(tests&&!tests.error){detail.reflective=tests.data;detail.reflectiveLoadedFor=me.email;}
        if (r && r.data) { counts = {}; r.data.forEach(function (p) { var k = p.category + "|" + (p.sign_no || 0); counts[k] = (counts[k] || 0) + 1; }); detail.counts = counts; photoRows = detail.photos = r.data; kvSet("jobdetail:" + jobId, detail); }
        refresh(); syncJob(jobId);
      }, function () { refresh(); });
    }));
    unsub.push(onSync(function (event) {
      if(event?.submitted===jobId && !isOfficeUser && status.isConnected && location.hash===hash){
        clearTimeout(saveTimer);
        if(event.recovery){
          locked=true;canEditPhotos=false;
          A.clear();
          A.view.appendChild(h("h2",{text:T("Submitted for review")}));
          A.view.appendChild(h("p",{text:T("The earlier version was submitted. Later changes remain on this phone for review.")}));
          A.view.appendChild(backBtn());
        } else location.hash="#install";
      } else refresh();
    }));
    refresh();
    if (!isOfficeUser) getPosition();
  }
  function backBtn() { return A.btn(window.SignageLanguage.t("Back to my jobs"), function () { location.hash = isOffice() ? "#review" : "#install"; }, "grey"); }
  function isOffice() { return A.isOffice(); }

  A.routes.push({ hash: "#work-map", page: "work_map", fn: showWorkOverview });
  A.routes.push({ hash: "#installation-entry", page: "installation_entry", fn: showManagerList });
  A.routes.push({ prefix: "#installation-entry/", page: "installation_entry", fn: showJob });
  A.routes.push({ hash: "#install", page: "install", fn: showList });
  A.routes.push({ prefix: "#install/", page: ["install", "review"], fn: showJob });
  A.install = { syncAll: syncAll, syncJob: syncJob, problems: problems, expected: expected };
  setTimeout(function () { PhotoQueue.onChange(function () { if (A.getMe()) syncAll(); }); }, 0);
})(window);
