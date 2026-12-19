/* Review submitted installations and send corrections to Factory scheduling. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db,T=root.SignageLanguage.t,S=root.SignageLanguage.status;
  var FAR_M = 100;   // warn when the installer submitted further than this from the asset pin

  function dist(a, b) { var R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r; var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2); return 2 * R * Math.asin(Math.sqrt(x)); }
  function when(v) { return v ? String(v).slice(0, 16).replace("T", " ") : "-"; }
  // how many units of a scrap item were removed (old jobs have no qty: treat as 1 when the item is on)
  function scrapQty(job, cat) { var q = Number(cat === "scrap_sign" ? job.scrap_sign_qty : cat === "scrap_post" ? job.scrap_post_qty : job.scrap_foundation_qty); return isFinite(q) && q >= 1 ? Math.min(99, Math.floor(q)) : 1; }
  function chunks(arr, n) { var o = []; for (var i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; }
  function allowed() { A.clear(); if (A.pages.canSee("review")) return true; A.view.appendChild(h("p", { text: window.SignageLanguage.t("This page is not available to you."), class: "bad" })); A.view.appendChild(A.backBtn()); return false; }
  // distance check used in the list and the detail page
  function locCheck(job, asset) {
    if (job.submit_lat == null || job.submit_lng == null) return { level: "warn", text: window.SignageLanguage.t("No submit location") };
    if (!asset || asset.lat == null) return { level: "ok", text: "" };
    var m = dist({ lat: asset.lat, lng: asset.lng }, { lat: job.submit_lat, lng: job.submit_lng });
    return m > FAR_M ? { level: "warn", text: window.SignageLanguage.t("Submitted {1} m from the asset pin (more than {2} m)",(Math.round(m)),(FAR_M)), m: m } : { level: "ok", text: window.SignageLanguage.t("Submitted {1} m from the asset pin",(Math.round(m))), m: m };
  }
  function flag(text, bad) { return h("span", { class: "badge", style: "background:" + (bad ? "#fecaca" : "#fde68a"), text: text }); }

  // ================================================================ LIST
  async function showList() {
    if (!allowed()) return;
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Review installations") })); A.view.appendChild(status);
    var factory=A.getMe().role==="factory";
    A.view.appendChild(A.btn(T("Factory re-installation queue"),function(){location.hash="#review-returns";},"grey"));
    var cols = "id,cm_no,objectid,team,status,return_reason,installer_completed_at,office_completed_at,submit_lat,submit_lng";
    var pending = [], returned = [], done = [], assets = {}, props = {}, hours = await root.SettingsLogic.load(db);
    try {
      var r1 = await db.from("install_jobs").select(cols).eq("status", "pending_review").order("installer_completed_at").range(0, 999); if (r1.error) throw r1.error; pending = r1.data;
      if(!factory){var r2=await db.from("install_jobs").select(cols).eq("status","in_progress").not("return_reason","is",null).order("cm_no").range(0,999);if(r2.error)throw r2.error;returned=r2.data;}
      var r3 = await db.from("install_jobs").select(cols).eq("status", "complete").order("office_completed_at", { ascending: false }).limit(30); if (r3.error) throw r3.error; done = r3.data;
      var all = pending.concat(returned, done), oids = all.map(function (j) { return j.objectid; }), cms = all.map(function (j) { return j.cm_no; });
      for (var c of chunks(oids, 150)) { var a = await db.from("assets").select("objectid,lat,lng").in("objectid", c); if (a.error) throw a.error; a.data.forEach(function (x) { assets[x.objectid] = x; }); }
      for (var c2 of chunks(cms, 150)) { var p = await db.from("proposals").select("cm_no,status,early_start,early_start_approved_by").in("cm_no", c2); if (p.error) throw p.error; p.data.forEach(function (x) { props[x.cm_no] = x; }); }
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(A.backBtn()); return; }
    status.textContent = "";
    var teams = {}; pending.concat(returned, done).forEach(function (j) { teams[j.team] = 1; });
    var tsel = h("select"); tsel.appendChild(h("option", { value: "", text: window.SignageLanguage.t("All teams") })); Object.keys(teams).sort().forEach(function (t) { tsel.appendChild(h("option", { value: t, text: t })); });
    var search = h("input", { type: "search", placeholder: window.SignageLanguage.t("Search CM or OBJECTID"), class: "full" }), box = h("div");
    function row(j) {
      var lc = (j.status === "pending_review" || j.status === "complete") ? locCheck(j, assets[j.objectid]) : { level: "ok", text: "" }, pr = props[j.cm_no], notApproved = pr && pr.status !== "approved" && !(pr.early_start && pr.early_start_approved_by);
      var outsideHours = hours && j.installer_completed_at && !root.SettingsLogic.inWindow(j.installer_completed_at, hours);
      var item = h("div", { class: "pick" }, h("div", { style: "flex:1" }, h("b", { text: window.SignageLanguage.t("CM {1}",(j.cm_no)) }), h("span", { class: "badge", text: j.team }),
        lc.level === "warn" ? flag(lc.text, true) : null, notApproved ? flag("proposal not approved", true) : null, outsideHours ? flag("outside working hours", true) : null,
        h("div", { class: "note", text: window.SignageLanguage.t("OBJECTID {1} | installer completed {2}{3}",(j.objectid),(when(j.installer_completed_at)),(j.office_completed_at ? " | " + T("Review completed") + " " + when(j.office_completed_at) : "")) }),
        j.return_reason && j.status === "in_progress" ? h("div", { class: "note", text: window.SignageLanguage.t("Returned: {1}",(j.return_reason)) }) : null));
      item.onclick = function () { location.hash = "#review/" + encodeURIComponent(j.cm_no); };
      return item;
    }
    var reviewUi;
    function render() {
      var plotted=[];
      var q = search.value.trim().toLowerCase(); box.replaceChildren();
      function sec(title, list) {
        var v = list.filter(function (j) { return (!tsel.value || j.team === tsel.value) && (!q || (j.cm_no + " " + j.objectid).toLowerCase().indexOf(q) >= 0); });
        plotted=plotted.concat(v.map(j=>({title:j.cm_no,stage:title,asset:assets[j.objectid],href:"#review/"+encodeURIComponent(j.cm_no)})));
        box.appendChild(h("h3", { text: title + " (" + v.length + ")" })); v.forEach(function (j) { box.appendChild(row(j)); });
        if (!v.length) box.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Nothing here.") }));
      }
      sec(T("Pending review"), pending); if(!factory)sec(T("Returned installations"), returned); sec(T("Recently completed"), done);
      reviewUi.count(plotted.length,pending.length+returned.length+done.length,"installation","installations"); reviewUi.map(plotted);
    }
    if (!status.isConnected) return;
    reviewUi=A.workList({search:search,filters:[["Team",tsel]],list:box,mapLabel:window.SignageLanguage.t("Review map"),map:A.workMaps && function(parent){return A.workMaps.fixedList(parent,"Installation review locations");}});
    tsel.onchange = render; search.oninput = render; render(); A.view.appendChild(A.backBtn());
  }

  // ================================================================ ONE CM
  function loader() {
    var queue = [], active = 0, cache = {};
    function next() { while (active < 3 && queue.length) { (function (job) { active++; var done = function () { active--; next(); }; if (cache[job.id]) { job.ok(cache[job.id]); done(); return; } Photos.dataUrl(db, job.id).then(function (u) { cache[job.id] = u; job.ok(u); done(); }, function (e) { job.fail(e); done(); }); })(queue.shift()); } }
    return function (id, ok, fail) { queue.push({ id: id, ok: ok, fail: fail }); next(); };
  }
  function zoom(src) { if (root.Viewer) { Viewer.open({ url: src }); return; } var box = h("div", { class: "modal" }, h("div", { class: "modal-in" }, h("img", { src: src, style: "width:100%" }), A.btn(window.SignageLanguage.t("Close"), function () { box.remove(); }, "grey"))); document.body.appendChild(box); }

  async function showDetail(hash) {
    if (!allowed()) return;
    var factory=A.getMe().role==="factory";
    var cm = decodeURIComponent(hash.slice("#review/".length));
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") }); A.view.appendChild(status);
    var job, asset = {}, prop = null, signs = [], items = [], photos = [], rules = [], catById = {}, fitems = [], tests = null, chromaTests = null;   // fitems: factory lines (post / foundation quantities)
    try {
      var jr = await db.from("install_jobs").select("*").eq("cm_no", cm).maybeSingle(); if (jr.error) throw jr.error; if (!jr.data) throw new Error("CM not found."); job = jr.data;
      var res = await Promise.all([
        factory?db.rpc("signage_factory_review_context",{p_job:job.id}):db.from("assets").select("objectid,zone,lat,lng").eq("objectid", job.objectid).maybeSingle(),
        factory?null:db.from("proposals").select("id,cm_no,status,approved_by,approved_at,early_start,early_start_approved_by,proposed_work").eq("cm_no", cm).maybeSingle(),
        db.from("install_items").select("*").eq("job_id", job.id),
        db.from("photos").select("id,category,sign_no,drive_file_id,taken_at,imported_from_phone,lat,lng,owner_type").eq("owner_id", job.id).is("removed_at", null),
        db.from("photo_rules").select("category,label,min_count,per,part,owner_type,sort_order,pdf_group").in("owner_type", ["install", "scrap"]).order("sort_order"),
        Signs.load(db, false),
        root.ReflectiveTest?db.from("install_reflective_tests").select(root.ReflectiveTest.columns).eq("job_id",job.id).order("verified_at"):null,
        root.ChromaticityTest?db.from("install_chromaticity_tests").select(root.ChromaticityTest.columns).eq("job_id",job.id).order("verified_at"):null]);
      var failure=res.slice(0,6).find(function(r){return r?.error;});if(failure)throw failure.error;
      tests=res[6]&&!res[6].error?res[6].data:null;chromaTests=res[7]&&!res[7].error?res[7].data:null;
      if(factory){asset=res[0].data.asset||{};prop=res[0].data.proposal;signs=res[0].data.signs||[];}
      else {asset=res[0].data||{};prop=res[1].data;}
      items = res[2].data || []; photos = res[3].data || []; rules = res[4].data || []; res[5].forEach(function (s) { catById[s.id] = s; });
      var fr = await db.from("factory_records").select("id").eq("cm_no", cm).maybeSingle();
      if (fr.data) { var fi = await db.from("factory_items").select("kind,slot_no,qty").eq("factory_id", fr.data.id); if (fi.error) throw fi.error; fitems = fi.data || []; }
      if (prop && !factory) { var ps = await db.from("proposal_signs").select("id,slot_no,sign_id,qty,post_qty,foundation_qty").eq("proposal_id", prop.id).order("slot_no"); if (ps.error) throw ps.error; signs = ps.data || []; }
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(h("p", null, A.btn(window.SignageLanguage.t("Back"), function () { location.hash = "#review"; }, "grey"))); return; }
    status.textContent = "";
    var byKey = {}; photos.forEach(function (p) { var k = p.category + "|" + (p.sign_no || 0); (byKey[k] = byKey[k] || []).push(p); });
    var itemBy = {}; items.forEach(function (i) { itemBy[i.sign_no] = i; });
    var issues = [];

    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("CM {1}",(cm)) }));
    var cues=A.formCues({title:window.SignageLanguage.t("Installation review"),state:"Checking recorded work…"});
    var approved = prop && (prop.status === "approved" || (prop.early_start && prop.early_start_approved_by));
    if (!approved) issues.push(window.SignageLanguage.t("The proposal is not approved."));
    var lc = locCheck(job, asset); if (lc.level === "warn") issues.push(lc.text);
    var hours = await root.SettingsLogic.load(db);
    if (hours && job.installer_completed_at && !root.SettingsLogic.inWindow(job.installer_completed_at, hours)) issues.push(window.SignageLanguage.t("Submitted outside working hours ({1}).",(root.SettingsLogic.windowText(hours))));
    var c = h("div", { class: "card2" });
    [["OBJECTID", job.objectid], ["Zone", asset.zone || "-"], ["Team", job.team], ["Status", S(job.status)], ["Installer completed", when(job.installer_completed_at)], ["Review completed", when(job.office_completed_at)],
     ["Approval", approved?(prop.approved_by?T("Approved by {1}",prop.approved_by):T("Approved")):(prop?S(prop.status):T("No proposal"))]].forEach(function (x) { c.appendChild(A.row(x[0], String(x[1]))); });
    c.appendChild(h("div", { class: lc.level === "warn" ? "bad" : "note", text: lc.text || window.SignageLanguage.t("Location: no pin to compare.") }));
    if (job.return_reason && job.status === "in_progress") c.appendChild(h("div", { class: "note", text: window.SignageLanguage.t("Returned to the team: {1}",(job.return_reason)) }));
    A.view.appendChild(c);
    A.workMaps?.detail(asset,job.objectid,"Registered installation location");

    // ---- quantities
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("Quantities: expected vs installed") }));
    A.view.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Signs are compared with the proposal. Posts and foundations are compared with the factory quantity (0 when the factory entered none).") }));
    var qt = h("div", { class: "card2" });
    function factoryQty(kind, slot) { return fitems.filter(function (f) { return f.kind === kind && f.slot_no === slot; }).reduce(function (t, f) { return t + (Number(f.qty) || 0); }, 0); }
    signs.forEach(function (s) {
      var it = itemBy[s.slot_no] || {}, code = (catById[s.sign_id] || {}).code || "?";
      [["sign", s.qty, it.sign_qty, "proposal"], ["post", factoryQty("post", s.slot_no), it.post_qty, "factory"], ["foundation", factoryQty("foundation", s.slot_no), it.foundation_qty, "factory"]].forEach(function (x) {
        var inst = x[2] == null ? 0 : x[2], okq = inst === x[1];
        if (!okq) issues.push(T("Sign {1} {2}: installed {3}, {4} quantity {5}.",s.slot_no,T(x[0]),inst,T(x[3]),x[1]));
        if (x[1] > 0 || inst > 0) qt.appendChild(h("div", { class: "row" }, h("span", { text: T("Sign {1} ({2}) {3}",s.slot_no,code,T(x[0])) }), h("b", { class: okq ? "ok" : "bad", text: T("{1} {2} | installed {3}{4}",T(x[3]),x[1],inst," "+T(okq?"OK":"MISMATCH")) })));
      });
      if(factory){
        var measures=[["Sign size (mm)",it.sign_size_mm],["Sign thickness (mm)",it.sign_thickness_mm],
          ["Post height (mm)",it.post_height_mm],["Mounting height (mm)",it.post_mounting_height_mm],
          ["Length L (mm)",it.fnd_l_mm],["Width W (mm)",it.fnd_w_mm],["Height H (mm)",it.fnd_h_mm]].filter(x=>x[1]!=null&&x[1]!=="");
        if(measures.length){var g=h("details",{class:"card2"},h("summary",{text:T("Sign {1} measurements",s.slot_no)}));
          measures.forEach(([label,value])=>g.appendChild(A.row(T(label),String(value))));qt.appendChild(g);}
      }
    });
    if (!signs.length) qt.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("No signs in the proposal.") }));
    A.view.appendChild(qt);

    // ---- photos by group (loaded 3 at a time; tap to enlarge)
    var load = loader();
    function cell(p,isReflective) {
      var img = h("img", { class: "thumb", style: "width:110px;cursor:pointer", alt: "loading..." });
      var d = h("div", { style: "width:110px" }, img, h("div", { class: "note" }, isReflective?h("small",{text:T("Phone photo time")}):null,
        h("div", {dir:"ltr", text: p.imported_from_phone ? window.SignageLanguage.t("Imported from phone") : when(p.taken_at), style:isReflective?"unicode-bidi:isolate":"" })));
      img.onclick = function () { if (img.src) zoom(img.src); };
      load(p.drive_file_id, function (u) { img.src = u; img.removeAttribute("alt"); }, function () { img.alt = "not loaded"; }); return d;
    }
    function block(label, list, min) {
      var w = h("div", null, h("div", { class: list.length >= min ? "note" : "bad", text: min?T("{1} ({2} of {3})",T(label),list.length,min):T("{1} ({2})",T(label),list.length) }));
      if (list.length < min) issues.push(T("Photos: {1} {2} of {3}.",T(label),list.length,min));
      if (list.length) { var t = h("div", { class: "thumbs" }); list.forEach(function (p) { t.appendChild(cell(p)); }); w.appendChild(t); }
      return w;
    }
    var GROUPS = [["Before", "before"], ["During", "during"], ["After", "after"], ["Size and test", "size_test"], ["Scrap", "scrap"]];
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("Photos (tap to enlarge)") }));
    GROUPS.forEach(function (g) {
      var gr = rules.filter(function (r) { return g[1] === "scrap" ? r.owner_type === "scrap" : (r.owner_type === "install" && r.pdf_group === g[1]); });
      var card = h("div", { class: "card2" }, h("b", { text:T(g[0]) })), any = false;
      gr.forEach(function (r) {
        if (r.per === "job") {
          var need = r.owner_type === "scrap" ? ((r.category === "scrap_sign" && job.scrap_sign) || (r.category === "scrap_post" && job.scrap_post) || (r.category === "scrap_foundation" && job.scrap_foundation)) : true;
          var list = byKey[r.category + "|0"] || [];
          if (need || list.length) { card.appendChild(block(r.label, list, need ? (r.owner_type === "scrap" ? r.min_count * scrapQty(job, r.category) : r.min_count) : 0)); any = true; }
        } else {
          signs.forEach(function (s) {
            var it = itemBy[s.slot_no] || {};
            var needed = (r.part === "sign" && it.sign_qty > 0) || (r.part === "post" && it.post_qty > 0) || (r.part === "foundation" && it.foundation_qty > 0) || !r.part;
            var list = byKey[r.category + "|" + s.slot_no] || [];
            if (needed || list.length) { card.appendChild(block("Sign " + s.slot_no + ": " + r.label, list, needed ? r.min_count : 0)); any = true; }
          });
        }
      });
      if(g[1]==='size_test'&&root.ReflectiveTest&&Array.isArray(tests)&&tests.length){
        any=true;var reflect=h('section',{class:'reflective-card','aria-label':T('Reflective test')},h('b',{text:T('Reflective test')}));
        tests.forEach(function(t){var p=photos.find(function(q){return q.id===t.photo_id;});
          var box=root.ReflectiveTest.format(t);box.prepend(h('small',{class:'note',text:T('Sign {1}',t.sign_no)}));
          if(p)box.append(cell(p,true));else box.append(h('small',{class:'note',text:T('Tester photo unavailable')}));reflect.append(box);});card.append(reflect);
      }
      if(g[1]==='size_test'&&root.ChromaticityTest&&Array.isArray(chromaTests)&&chromaTests.length){
        any=true;var chroma=h('section',{class:'reflective-card','aria-label':T('Chromaticity test')},h('b',{text:T('Chromaticity test')}));
        chromaTests.forEach(function(t){var p=photos.find(function(q){return q.id===t.photo_id;});
          var box=root.ChromaticityTest.format(t);box.prepend(h('small',{class:'note',text:T('Sign {1}',t.sign_no)}));
          if(p)box.append(cell(p,true));else box.append(h('small',{class:'note',text:T('Tester photo unavailable')}));chroma.append(box);});card.append(chroma);
      }
      if(g[1]==='size_test'&&root.ReflectiveTest&&tests===null)card.append(h('small',{class:'note',text:T('Reflective tests unavailable. Reload to check.') }));
      if (!any) card.appendChild(h("p", { class: "note", text: g[1] === "scrap" ? window.SignageLanguage.t("Nothing was removed.") : window.SignageLanguage.t("No photos.") }));
      A.view.appendChild(card);
    });
    if (job.scrap_sign || job.scrap_post || job.scrap_foundation) {
      var first = signs.length ? itemBy[signs[0].slot_no] || {} : {};
      A.view.appendChild(h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Removed (scrap)") }),
        job.scrap_sign ? A.row(window.SignageLanguage.t("Sign"), scrapQty(job, "scrap_sign") + " removed, size " + (first.scrap_sign_size || "-")) : null,
        job.scrap_post ? A.row(window.SignageLanguage.t("Post"), scrapQty(job, "scrap_post") + " removed, size " + (first.scrap_post_size || "-")) : null,
        job.scrap_foundation ? A.row(window.SignageLanguage.t("Foundation"), scrapQty(job, "scrap_foundation") + " removed, size " + (first.scrap_foundation_size || "-")) : null));
    }
    if (job.notes) A.view.appendChild(h("div", { class: "card2" }, h("b", { text: window.SignageLanguage.t("Installer notes") }), h("div", { text: job.notes, style: "white-space:pre-wrap" })));

    // ---- decision
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("Decision") }));
    var box = h("div", { class: "card2", "aria-label":window.SignageLanguage.t("Review decision") }), msg = h("div", { class: "msg" });
    cues.status(issues.length?"warn":"neutral",issues.length?issues.length+(issues.length===1?" item to review":" items to review"):"No issues found in these checks",issues.length?"Check the warnings before marking complete or returning to Factory scheduling.":"Review the recorded quantities, photos and location before deciding.");
    cues.checks(issues,"See review warnings"); cues.jump(box,"Go to decision");
    box.appendChild(issues.length ? h("div", { class: "bad reflective-review-warnings" }, h("b", { dir:"auto", text: T("{1} thing(s) to check:",issues.length) }), ...issues.slice(0, 15).map(function (t) { return h("div", { dir:"auto", text: t }); })) : h("div", { class: "ok", text: window.SignageLanguage.t("Approval, quantities, photos and location all look correct.") }));
    if (job.status === "pending_review") {
      var decisionBusy=false;
      async function decide(decision,reason,trigger){
        decisionBusy=true;acceptBtn.disabled=returnBtn.disabled=true;
        try{
          var r=await db.rpc("signage_install_review_decide",{p_job:job.id,p_revision:job.updated_at,p_decision:decision,p_reason:reason});
          if(r.error||r.data!==job.id)throw r.error||new Error(T("Decision was not confirmed. Reopen the review before trying again."));
          if(trigger.isConnected)location.hash=decision==="accept"?"#review":"#review-returns";
        }catch(e){msg.className="msg bad";msg.textContent=T(e.message||String(e));}
        finally{decisionBusy=false;acceptBtn.disabled=returnBtn.disabled=false;}
      }
      var acceptBtn=A.btn(T("Accept and mark Complete"),function(){
        if(decisionBusy)return;
        if(!confirm(issues.length?T("There are {1} thing(s) to check. Mark Complete anyway?",issues.length):T("Mark CM {1} Complete?",cm)))return;
        void decide("accept",null,acceptBtn);
      });box.appendChild(acceptBtn);
      var reason = h("textarea", { rows: "2", class: "full", maxlength:"500", dir:"auto", placeholder:T("Reason for sending it back (required)") });
      box.appendChild(h("label",{class:"fld"},h("span",{text:T("Reason for returning (required to send back)")}),reason));
      var returnBtn=A.btn(T("Return to Factory to reschedule"),function(){
        if(decisionBusy)return;
        if(!reason.value.trim()){msg.className="msg bad";msg.textContent=T("Write the reason first.");return;}
        if(!confirm(T("Return CM {1} to Factory scheduling? The team will not receive it until the scheduled day.",cm)))return;
        void decide("return",reason.value.trim(),returnBtn);
      },"grey");box.appendChild(returnBtn);
    }
    if(!factory)box.appendChild(A.btn(T("Edit the recorded data"),function(){location.hash="#install/"+job.id;},"grey"));
    box.appendChild(msg); A.view.appendChild(box);
    A.view.appendChild(h("p", null, A.btn(window.SignageLanguage.t("Back"), function () { location.hash = "#review"; }, "grey")));
  }

  function calendarDay(offset) {
    var parts=new Intl.DateTimeFormat("en",{timeZone:"Asia/Qatar",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    var p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
    return new Date(Date.UTC(+p.year,+p.month-1,+p.day+offset)).toISOString().slice(0,10);
  }
  async function showReturnQueue() {
    if(!allowed())return;
    var canSchedule=A.getMe().role==="factory", today=calendarDay(0);
    var status=h("p",{role:"status",text:T("Loading...")});
    A.view.appendChild(h("h2",{text:T("Factory re-installation queue")}));
    A.view.appendChild(h("p",{class:"note",text:T("Fabrication stays done. Choose the date and team for re-installation only. The team sees the job on that day in Qatar.")}));
    A.view.appendChild(A.btn(T("Review installations"),function(){location.hash="#review";},"grey"));A.view.appendChild(status);
    try{
      var responses=await Promise.all([db.from("install_review_returns").select("*").is("dispatched_at",null).order("returned_at"),
        canSchedule?db.rpc("signage_factory_review_teams"):null]);
      if(!status.isConnected || location.hash!=="#review-returns")return;
      var failure=responses.find(r=>r?.error);if(failure)throw failure.error;
      var rows=responses[0].data.filter(r=>!r.scheduled_date||r.scheduled_date>today), teams=responses[1]?.data||[];
      status.textContent=rows.length?"":T("Nothing is waiting for re-installation.");
      rows.forEach(function(row){
        var scheduled=!!row.scheduled_date;
        var card=h("section",{class:"card2"},h("h3",{text:T("CM {1}",row.cm_no)}));
        card.appendChild(A.row(T("Previous team"),row.previous_team));card.appendChild(h("p",{style:"overflow-wrap:anywhere"},h("b",{text:T("Reason")+": "}),h("span",{text:row.reason})));
        card.appendChild(h("p",{class:"note",text:scheduled?T("Scheduled for {1} on {2} (Qatar)",row.next_team,row.scheduled_date):T("Waiting for Factory to schedule")}));
        A.view.appendChild(card);if(!canSchedule)return;
        var day=h("input",{type:"date",min:calendarDay(1)}), team=h("select"), output=h("p",{role:"status"});
        day.value=row.scheduled_date||"";team.appendChild(h("option",{value:"",text:T("Choose a team")}));
        teams.forEach(function(t){team.appendChild(h("option",{value:t.code,text:t.name+" ("+t.code+")"}));});
        team.value=teams.some(t=>t.code===(row.next_team||row.previous_team))?(row.next_team||row.previous_team):"";
        card.appendChild(h("label",{class:"fld"},h("span",{text:T("Installation day (Qatar)")}),day));
        card.appendChild(h("label",{class:"fld"},h("span",{text:T("Team")}),team));
        var btn=A.btn(T(scheduled?"Change schedule":"Schedule re-installation"),async function(){
          if(btn.disabled)return;
          if(!team.value||!day.value||day.value<=calendarDay(0)){output.className="bad";output.textContent=T("Choose a team and a future Qatar date.");return;}
          var picked=team.value,date=day.value;
          if(!confirm(T("Schedule CM {1} for team {2} on {3} (Qatar)?",row.cm_no,picked,date)))return;
          btn.disabled=true;
          try{
            var r=await db.rpc("signage_factory_schedule_review_return",{p_return:row.id,p_version:row.version,p_team:picked,p_date:date});
            if(r.error||r.data!==row.id)throw r.error||new Error(T("Schedule was not confirmed. Reopen the queue before retrying."));
            if(btn.isConnected)showReturnQueue();
          }catch(e){output.className="bad";output.textContent=e.message||String(e);}
          finally{btn.disabled=false;}
        });
        if(!teams.length){btn.disabled=true;output.className="bad";output.textContent=T("No active installation account can receive this assignment.");}
        card.appendChild(btn);card.appendChild(output);
      });
    }catch(e){status.className="bad";status.textContent=T("Error: {1}",e.message||String(e));}
  }
  A.routes.push({ hash: "#review-returns", page: "review", fn: showReturnQueue });
  A.routes.push({ hash: "#review", page: "review", fn: showList });
  A.routes.push({ prefix: "#review/", page: "review", fn: showDetail });
  A.review = { locCheck: locCheck, FAR_M: FAR_M };
})(window);
