/* Survey screens: team list + map, survey form with required photos and automatic location. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db,T=root.SignageLanguage.t,S=root.SignageLanguage.status;


  var lastFix = null; // { lat, lng, acc }
  var unsubForm = null;

  function isMissing(value) { return String(value || "").trim().toLowerCase() === "missing"; }
  function photoWaiver(cat, shared, sign, signRef) {
    if (isMissing(shared.post_condition) && ["survey_face", "survey_back", "survey_post", "survey_base_plate", "survey_anchor_bolts"].indexOf(cat) >= 0) return "post missing";
    if ((cat === "survey_face" || cat === "survey_back") && ((signRef && signRef.code === "UNKNOWN") || isMissing(sign.face_condition) || isMissing(sign.back_condition))) return "sign missing";
    return "";
  }

  // Fresh GPS when possible; indoors it falls back to the last known position (up to 24 h old).
  async function getPosition() { lastFix = await Photos.locate(lastFix); return lastFix; }
  function dist(a, b) { // metres, haversine
    var R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function fmtDist(m) { return m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(1) + " km"; }

  async function fetchFiltered(table, cols, orderCol, apply) {
    var all = [], from = 0, size = 1000;
    for (;;) {
      var q = db.from(table).select(cols);
      q = apply(q).order(orderCol).range(from, from + size - 1);
      var r = await q;
      if (r.error) throw r.error;
      all = all.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return all;
  }

  // dropdown values, kept on the phone for offline use
  async function loadOptions() {
    try {
      var r = await db.from("dropdown_options").select("list_name,value,sort_order").eq("active", true).order("sort_order");
      if (r.error) throw r.error;
      var m = {};
      r.data.forEach(function (o) { (m[o.list_name] = m[o.list_name] || []).push(o.value); });
      try { await Store.kvSet("options", m); } catch (e) { /* ignore */ }
      return m;
    } catch (e) {
      var c = null; try { c = await Store.kvGet("options"); } catch (e2) { /* ignore */ }
      return c || {};
    }
  }

  async function requestSurveyReturn(objectid,formHash,notice,ensureReady) {
    var actorRole=A.getMe()?.role;
    function stillHere(){return notice.isConnected&&location.hash===formHash;}
    if ((actorRole!=="survey" && actorRole!=="head_manager") || !stillHere() || document.getElementById("survey-return-title")) return;
    function checkQueue(items) {
      if (!Array.isArray(items)) throw new Error("Could not check this phone's photo queue.");
      if (items.some(function (item) { return item.meta?.ownerType === "survey" && item.meta.objectid === objectid; }))
        throw new Error("This phone still has photos to sync for this object. Let them upload before requesting a return. If a photo failed, ask Office for help. Nothing was deleted.");
    }
    var snapshot;
    try {
      if (navigator.onLine === false) throw new Error("Connect to the internet before requesting a return.");
      ensureReady();
      checkQueue(await PhotoQueue.all());
      var preview = await db.rpc("preview_survey_return", { p_objectid: objectid });
      if (preview.error) throw preview.error;
      snapshot = preview.data;
      if (!snapshot || !snapshot.revision) throw new Error("Could not verify this object. Nothing was deleted.");
      ensureReady();
    } catch (e) {
      if(stillHere()){notice.className="note bad";notice.textContent=T(e.message)||window.SignageLanguage.t("Could not check progress.");}
      return;
    }
    if (!stillHere() || document.getElementById("survey-return-title")) return;
    notice.textContent="";
    var dialog = h("dialog", { "aria-labelledby": "survey-return-title", class: "survey-photo-dialog" });
    var reason = h("textarea", { maxlength: "500", rows: "3", class: "full", "aria-label": window.SignageLanguage.t("Reason for return") });
    var msg = h("p", { class: "bad", role: "status" });
    var cancel = A.btn(window.SignageLanguage.t("Cancel"), function () { dialog.close(); dialog.remove(); }, "grey");
    function preventDuringSend(e) { if (send.disabled) e.preventDefault(); }
    var send = A.btn(window.SignageLanguage.t("Send request for review"), async function () {
      var why = reason.value.trim();
      if (!why || why.length > 500) { msg.textContent = window.SignageLanguage.t("Enter a reason, up to 500 characters."); reason.focus(); return; }
      send.disabled = true; cancel.disabled = true;
      try {
        if (navigator.onLine === false) throw new Error("Connect to the internet to send the request.");
        await PhotoQueue.withSurveyReturn(async function () {
          if(!stillHere())throw new Error("Reopen this survey before sending the return request.");
          ensureReady();
          checkQueue(await PhotoQueue.all());
          if(!stillHere())throw new Error("Reopen this survey before sending the return request.");
          ensureReady();
          var r = await db.rpc("request_survey_return", { p_objectid: objectid, p_reason: why, p_revision: snapshot.revision });
          if (r.error) throw r.error;
          if (!r.data) throw new Error("Request not confirmed. Refresh the survey list to check before retrying.");
        });
      } catch (e) { msg.textContent = T(e.message) || window.SignageLanguage.t("Request could not be confirmed."); send.disabled = false; cancel.disabled = false; return; }
      dialog.close(); dialog.remove();
      if (stillHere()) await showForm(formHash);
    });
    dialog.append(h("h3", { id: "survey-return-title", text: window.SignageLanguage.t("Request return for {1}?",(objectid)) }),
      h("p", { text: window.SignageLanguage.t("Office or a Head Manager reviews this request. Nothing is deleted now. The object stays assigned to its survey team, and survey edits are paused until the request is approved or declined.") }),
      actorRole==="head_manager" ? h("p", { class: "note", text: window.SignageLanguage.t("Check with the survey team that any photos on their phone have synced. After sending, open Returns awaiting review to verify the saved progress and photos before you approve.") }) : null,
      h("p", { class: "note", text: window.SignageLanguage.t("If approved, the survey progress and photos will be permanently deleted from the app and Drive before the object is unassigned.") }),
      h("label", { class: "fld" }, h("span", { text: window.SignageLanguage.t("Why are you returning this object?") }), reason), msg, send, cancel);
    dialog.addEventListener("cancel", preventDuringSend);
    function leave(){if(!stillHere())dialog.close();}
    root.addEventListener("hashchange",leave);
    dialog.addEventListener("close", function () { root.removeEventListener("hashchange",leave);dialog.remove(); });
    document.body.appendChild(dialog); dialog.showModal(); reason.focus();
  }

  // ---------------------------------------------------------------- LIST + MAP
  async function showList() {
    if (unsubForm) { unsubForm(); unsubForm = null; }
    A.clear();
    var me = A.getMe();
    if (me.role !== "survey" && !A.isOffice()) { A.view.appendChild(h("p", { text: window.SignageLanguage.t("Survey teams only."), class: "bad" })); A.view.appendChild(A.backBtn()); return; }
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    var mapDiv = h("div", { class: "map" });
    var search = h("input", { type: "search", placeholder: window.SignageLanguage.t("Search OBJECTID, zone, type"), class: "full" });
    var list = h("div");
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("To survey") }));
    A.unassignedAssets?.addLink(A.view);
    A.view.appendChild(status);
    var locateBtn = A.btn(window.SignageLanguage.t("Find my location"), function () { locate(); }, "small grey");
    var ui = A.workList({search:search,list:list,trailing:locateBtn,mapLabel:window.SignageLanguage.t("Survey map"),map:function(parent) {
      parent.appendChild(mapDiv); return drawSurveyMap;
    }});
    A.view.appendChild(A.backBtn());

    var assets = [], inProgress = Object.create(null), pending = Object.create(null), colours = {}, map = null, meMarker = null, shown = 100;
    try {
      var res = await Promise.all([
        fetchFiltered("assets", "objectid,zone,sub_category,defect_type,lat,lng,team", "objectid", function (q) { return q.eq("stage", "registered").not("team", "is", null); }),
        db.from("surveys").select("objectid").eq("status", "in_progress"),
        db.from("teams").select("code,colour"),
        db.rpc("list_survey_returns")
      ]);
      if (res[3].error) throw res[3].error;
      (res[3].data || []).forEach(function (r) { pending[r.objectid] = r; });
      assets = res[0];
      (res[1].data || []).forEach(function (s) { inProgress[s.objectid] = true; });
      (res[2].data || []).forEach(function (t) { colours[t.code] = t.colour; });
    } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); return; }
    if (!list.isConnected) return;
    status.textContent = "";

    function open(id) { if (pending[id]) return; location.hash = "#survey/" + encodeURIComponent(id); }

    var pins, lastMapped = null;
    function drawSurveyMap(rows) {
      if (!root.L) {
        mapDiv.className = "note";
        mapDiv.textContent = window.SignageLanguage.t("Map not available. You can still use the survey list.");
        return;
      }
      if (!map) {
        map = L.map(mapDiv, { preferCanvas: true, scrollWheelZoom: false });
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(map);
        pins = L.layerGroup().addTo(map);
        var watch = new MutationObserver(function(){if(!mapDiv.isConnected){watch.disconnect();map.remove();}});
        watch.observe(A.view,{childList:true});
      }
      map.invalidateSize(false);
      var key = JSON.stringify(rows.map(function(a){return a.objectid;}));
      if (lastMapped === key) return;
      lastMapped = key;
      pins.clearLayers(); map.closePopup();
      var pts = [];
      rows.forEach(function (a) {
        if (a.lat == null || a.lng == null) return;
        var colour = colours[a.team] || "#1a73e8";
        var m = L.circleMarker([a.lat, a.lng], { radius: 9, color: "#fff", weight: 2, fillColor: colour, fillOpacity: inProgress[a.objectid] ? 0.5 : 0.95 }).addTo(pins);
        var pop = h("div", null, h("b", { text: a.objectid }), h("div", { text: [a.zone, a.sub_category].filter(Boolean).join(" - ") }),
          pending[a.objectid] ? h("p", {text:window.SignageLanguage.t("Return pending")}) : h("button", { text: inProgress[a.objectid] ? window.SignageLanguage.t("Continue survey") : window.SignageLanguage.t("Start survey"), onclick: function () { open(a.objectid); } }));
        var street=A.workMaps?.streetViewLink(a.lat,a.lng,true); if(street)pop.appendChild(street);
        m.bindPopup(pop);
        pts.push([a.lat, a.lng]);
      });
      if (pts.length) map.fitBounds(pts, { padding: [20, 20], maxZoom: 17 }); else map.setView([25.29, 51.53], 11);
    }

    async function locate() {
      ui.openMap();
      status.textContent = window.SignageLanguage.t("Finding your location...");
      var fix = await getPosition();
      status.textContent = "";
      if (!fix) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Location not available. Check that location is on for Chrome."); return; }
      status.className = "msg";
      if (map) {
        if (meMarker) meMarker.remove();
        meMarker = L.circleMarker([fix.lat, fix.lng], { radius: 7, color: "#fff", weight: 2, fillColor: "#d93025", fillOpacity: 1 }).addTo(map);
        map.setView([fix.lat, fix.lng], Math.max(map.getZoom(), 16));
      }
      renderList();
    }

    function renderList() {
      var q = search.value.trim().toLowerCase();
      var rows = assets.filter(function (a) { return !q || [a.objectid, a.zone, a.sub_category, a.defect_type].join(" ").toLowerCase().indexOf(q) >= 0; });
      if (lastFix) {
        rows = rows.map(function (a) { return { a: a, d: a.lat == null ? 1e12 : dist(lastFix, { lat: a.lat, lng: a.lng }) }; })
          .sort(function (x, y) { return x.d - y.d; });
      } else rows = rows.map(function (a) { return { a: a, d: null }; });
      ui.count(rows.length,assets.length,"object to survey","objects to survey");
      ui.map(rows.map(function(x){return x.a;}));
      list.replaceChildren();
      if (!rows.length) list.appendChild(h("p",{class:"note",text:assets.length ? window.SignageLanguage.t("No objects match this search.") : window.SignageLanguage.t("No objects to survey.")}));
      rows.slice(0, shown).forEach(function (x) {
        var a = x.a;
        var item = h("div", { class: "pick" }, h("div", null,
          h("b", { text: a.objectid }), inProgress[a.objectid] && !pending[a.objectid] ? h("span", { class: "badge", text: window.SignageLanguage.t("in progress") }) : null,
          h("div", { text: [a.zone, a.sub_category, a.defect_type].filter(Boolean).join(" - ") }),
          x.d != null && x.d < 1e12 ? h("div", { class: "note", text: window.SignageLanguage.t("{1} away",(fmtDist(x.d))) }) : null));
        item.onclick = function () { open(a.objectid); };
        if (pending[a.objectid]) {
          item.classList.add("return-held");
          item.appendChild(h("p", {class:"return-pending",text: pending[a.objectid].phase === "review" ? window.SignageLanguage.t("Return pending · Waiting for review. Nothing has been deleted.") : window.SignageLanguage.t("Return pending · Approved. Photo deletion is not complete.")}));
        }
        list.appendChild(item);
      });
      if (rows.length > shown) list.appendChild(A.btn(window.SignageLanguage.t("Show more ({1} left)",(rows.length - shown)), function () { shown += 100; renderList(); }, "grey"));
    }
    search.oninput = function () { shown = 100; renderList(); };
    renderList();
    if (me.role === "survey") getPosition().then(function (fix) { if (fix) renderList(); });
  }

  // ---------------------------------------------------------------- FORM
  async function showForm(hash) {
    if (unsubForm) { unsubForm(); unsubForm = null; }
    A.clear();
    var objectid = decodeURIComponent(hash.slice("#survey/".length));
    var status = h("div", { class: "msg", text: window.SignageLanguage.t("Loading...") });
    function currentForm(){return status.isConnected&&location.hash===hash;}
    A.view.appendChild(h("h2", { text: window.SignageLanguage.t("Survey {1}",(objectid)) }));
    A.view.appendChild(status);

    var asset, survey, signsRows, counts = {}, rules = {}, options, catalogue, catById, formContract, controls=root.FormContract;
    try {
      var a = await db.from("assets").select("*").eq("objectid", objectid).maybeSingle();
      if (!currentForm())return;
      if (a.error) throw a.error;
      if (!a.data) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Not found, or not assigned to your team."); A.view.appendChild(backToList()); return; }
      asset = a.data;
      var holds=await db.rpc("list_survey_returns");
      if (!currentForm())return;
      if (holds.error) throw holds.error;
      var held=(holds.data || []).find(function(x){return x.objectid===objectid;});
      if (held) {
        status.className="return-pending";
        status.textContent=held.phase==="drive"?window.SignageLanguage.t("Return approved. Waiting for verified Drive photo deletion. This object has not been unassigned."):window.SignageLanguage.t("Return pending. Waiting for review. Survey edits are paused and nothing has been deleted.");
        A.view.appendChild(backToList()); return;
      }
      if (asset.team == null) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Assign a survey team before starting the survey."); A.unassignedAssets?.addLink(A.view); A.view.appendChild(backToList()); return; }
      var s = await db.from("surveys").select("*").eq("objectid", objectid).maybeSingle();
      if (!currentForm())return;
      if (s.error) throw s.error;
      survey = s.data;
      if (!survey && root.SurveyPhotoTrial?.forAsset(objectid)) {
        status.className='msg bad';status.textContent=window.SignageLanguage.t('This existing test survey is unavailable. No new survey was started.');A.view.appendChild(backToList());return;
      }
      if (!survey) {
        var ins = await db.from("surveys").insert({ id: PhotoQueue.uuid(), objectid: objectid, team: asset.team, inspection_date: new Date().toISOString().slice(0, 10) }).select().single();
        if (ins.error) {
          s = await db.from("surveys").select("*").eq("objectid", objectid).maybeSingle();
          if (s.error || !s.data) throw ins.error;
          survey = s.data;
        } else survey = ins.data;
      }
      var rest = await Promise.all([
        db.from("survey_signs").select("id,slot_no,sign_id,face_condition,back_condition,sign_size,back_clip,is_plate").eq("survey_id", survey.id),
        db.from("photos").select("id,category,sign_no,survey_sign_row_id,drive_file_id,taken_at,imported_from_phone").eq("owner_id", survey.id).eq("owner_type", "survey").is("removed_at", null),
        db.from("photo_rules").select("category,label,min_count,per").eq("owner_type", "survey"),
        loadOptions(), Signs.load(db, true), controls?.load("survey",survey.id,A.getMe()?.email)
      ]);
      signsRows = rest[0].data || [];
      var photoRows = rest[1].data || [];
      formContract=rest[5]||null; const effectiveRules=controls?.photoRules(formContract,rest[2].data||[])??rest[2].data??[]; effectiveRules.forEach(function (r) { rules[r.category] = r; });
      options = rest[3]; catalogue = rest[4]; catById = Signs.byId(catalogue);
    } catch (e) { if(currentForm()){status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); A.view.appendChild(backToList());} return; }
    if(!currentForm())return;

    status.textContent = "";
    var readOnly = survey.status !== "in_progress";
    var surveyPhotoTrial=false;
    if(readOnly && root.SurveyPhotoTrial){
      surveyPhotoTrial=await root.SurveyPhotoTrial.on(A.getMe(),asset,survey).catch(function(){return false;});
      if(!currentForm())return;
    }
    if (readOnly) A.view.appendChild(h("p", { class: "bad", text: window.SignageLanguage.t("This survey is already submitted. It cannot be changed.") }));
    if (readOnly && surveyPhotoTrial) {
      var trialMessage=h('p',{class:'note',role:'status'});
      var testPicker=A.btn(T('Try photo matching'),function(){
        if(!currentForm())return;
        Signs.pick(catalogue,function(r){
          if(!currentForm())return;
          trialMessage.textContent=T('Preview selected: {1}. No survey data was changed.',r.code);
        },{surveyPhoto:true,trialPreviewOnly:true});
      });
      A.view.appendChild(h('section',{class:'card2','aria-label':T('Survey phone trial')},h('b',{text:T('Survey phone trial')}),
        h('p',{class:'note',text:T('Try the camera and catalogue suggestions. This submitted survey stays read-only. No photo or reference is saved.')}),testPicker,trialMessage));
    }
    A.view.appendChild(h("div", { class: "card2" },
      A.row(window.SignageLanguage.t("Zone"), asset.zone || "-"), A.row(window.SignageLanguage.t("Sub category"), asset.sub_category || "-"),
      A.row(window.SignageLanguage.t("Defect type"), asset.defect_type || "-"), A.row(window.SignageLanguage.t("PWA Eng. App."), asset.pwa_eng_app || "-")));

    var me=A.getMe(), canReturn=!readOnly&&asset.stage==="registered"&&(me?.role==="head_manager"||(me?.role==="survey"&&me.team===asset.team));
    if(canReturn){
      var returnNotice=h("p",{class:"note",role:"status","aria-live":"polite"});
      var returnBtn=A.btn(window.SignageLanguage.t("Request return"),async function(){
        returnBtn.disabled=true;returnNotice.className="note";returnNotice.textContent=window.SignageLanguage.t("Checking saved survey progress…");
        try{await requestSurveyReturn(objectid,hash,returnNotice,assertReturnReady);}
        finally{if(returnBtn.isConnected)returnBtn.disabled=false;}
      },"small grey");
      A.view.appendChild(h("section",{class:"card2","aria-label":window.SignageLanguage.t("Survey return")},returnBtn,returnNotice));
    }

    // ---- location
    // survey teams (phone) must give a location; Office entering a survey on a PC does not
    var needLoc = A.getMe().role === "survey";
    var locLine = h("div", { class: "note", text: needLoc ? window.SignageLanguage.t("Location: finding...") : window.SignageLanguage.t("Location is not required for Office.") });
    function showFix(fix) { fixState=fix?"found":"unavailable"; showChecks(); locLine.className = fix ? "note ok" : "note bad"; locLine.textContent = fix ? window.SignageLanguage.t("Location OK (accuracy {1} m)",(Math.round(fix.acc))) : window.SignageLanguage.t("Location not found. Turn on location, then tap Try again."); }
    var cues = !readOnly && A.formCues({title:window.SignageLanguage.t("Survey progress"),state:"No unsaved field changes",detail:"Fields save automatically. Photos upload separately."});
    var photoChecks = null, fixState = needLoc ? "checking" : "not needed";
    function showChecks() {
      if (!cues || !photoChecks) return;
      var missing=missingList(photoChecks), list=missing.slice();
      if(photoChecks.stuck) list.push(window.SignageLanguage.t("{1} photo upload(s) failed. Open Home to retry.",(photoChecks.stuck)));
      if(photoChecks.total) list.push(T("Photos waiting to upload: {1}",photoChecks.total));
      if(fixState==="checking") list.push(window.SignageLanguage.t("Checking the phone location."));
      if(fixState==="unavailable") list.push(window.SignageLanguage.t("Location unavailable. Turn on location and retry."));
      var summary=missing.length?T(missing.length===1?"{1} item missing before submit":"{1} items missing before submit",missing.length)+(photoChecks.total?" · "+T("Photos waiting to upload: {1}",photoChecks.total):""):photoChecks.total?"Photos still waiting to upload":fixState==="unavailable"?"Location still needed":"Survey photo check complete";
      // Always show the relevant result, even when no details are needed.
      cues.checks(list.length?list:[needLoc?"The app checks your location again before it submits.":"No missing signs or required photos were found."],summary);
    }
    A.workMaps?.detail(asset, objectid, "Survey location");
    A.view.appendChild(locLine);
    if (needLoc) {
      A.view.appendChild(A.btn(window.SignageLanguage.t("Try location again"), function () { locLine.textContent = window.SignageLanguage.t("Location: finding..."); getPosition().then(showFix); }, "grey"));
      getPosition().then(showFix);
    }

    // ---- saving (survey-level fields + per-sign fields)
    var fields = {};            // survey-level: key -> getter
    var signVals = {};          // per sign: slot -> { key: value }
    var sizeDrafts = {}, customSizes = {}, invalidSizes = new Set();
    var saveStatus = h("div", { class: "note" }), timer = null, saving = false, fieldEdit = 0, fieldSaved = 0, preparingPhotos = 0, changingMainSign = false;
    function assertReturnReady(){
      if(invalidSizes.size)throw new Error("Finish the width and height before requesting a return.");
      if(changingMainSign)throw new Error("Wait for the sign change to save before requesting a return.");
      if(saving||fieldSaved!==fieldEdit)throw new Error("Wait for your survey fields to save before requesting a return. If saving failed, tap Save and check again.");
      if(preparingPhotos)throw new Error("This phone is still preparing a survey photo. Wait for it to upload before requesting a return.");
    }
    var SIGN_KEYS = ["face_condition", "back_condition", "sign_size", "back_clip"];
    signsRows.forEach(function (r) { signVals[r.slot_no] = { face_condition: r.face_condition, back_condition: r.back_condition, sign_size: r.sign_size, back_clip: r.back_clip }; });
    var slots = {}; signsRows.forEach(function (r) { slots[r.slot_no] = r.sign_id; });
    var rowIds = {}; signsRows.forEach(function (r) { rowIds[r.slot_no] = r.id; });
    var plateRows = signsRows.filter(function (r) { return r.is_plate; }).sort(function (a, b) { return a.slot_no - b.slot_no; });
    function nextPlateSlot() { for (var n = 2; n <= 5; n++) { if (!slots[n]) return n; } return null; }

    function inputFor(listName, value, onChange) {
      var opts = options[listName], input;
      if (opts && opts.length) {
        input = h("select"); input.appendChild(h("option", { value: "", text: window.SignageLanguage.t("-- choose --") }));
        var vals = opts.slice(); if (value && vals.indexOf(value) < 0) vals.push(value);
        vals.forEach(function (v) { var o = h("option", { value: v, text: v }); if (v === value) o.selected = true; input.appendChild(o); });
      } else { input = h("input", { type: "text" }); input.value = value || ""; }
      if (readOnly) input.disabled = true;
      input.onchange = input.oninput = function () { onChange(input.value.trim() === "" ? null : input.value.trim()); };
      return input;
    }
    function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: T(label) }), input); }
    function surveyField(key, label, listName) {
      if(controls?.visible(formContract,"field:"+key)===false)return document.createDocumentFragment();
      var cur = survey[key] || null;
      fields[key] = function () { return cur; };
      return fld(controls?.required(formContract,"field:"+key)?T("{1} (required)",T(label)):label, inputFor(listName, cur, function (v) { cur = v; queueSave(); if (key === "post_condition") refreshPhotoUi(); }));
    }
    function signField(n, key, label) {
      if(controls?.visible(formContract,"field:"+key)===false)return document.createDocumentFragment();
      var vals = signVals[n] = signVals[n] || {};
      return fld(controls?.required(formContract,"field:"+key)?T("{1} (required)",T(label)):label, inputFor("survey." + key, vals[key], function (v) { vals[key] = v; queueSave(); if (key === "face_condition" || key === "back_condition") refreshPhotoUi(); }));
    }
    function forgetSizeDraft(n){var wasInvalid=invalidSizes.delete(n);delete sizeDrafts[n];delete customSizes[n];return wasInvalid;}
    function signSizeField(n,sign) {
      if(controls?.visible(formContract,"field:sign_size")===false)return document.createDocumentFragment();
      var vals=signVals[n]=signVals[n]||{}, saved=vals.sign_size==null?"":String(vals.sign_size), mode=Signs.sizeMode(sign), choices=Signs.sizeChoices(sign);
      // Survey-only fallback for the existing W300-L/R catalogue row. QTMC W300 / W301, issue C, p. 1.
      // Values are full-panel width × height in mm; bend increments are not full-panel sizes.
      if(n===1&&mode==='custom'&&sign?.code==='W300-L/R'&&sign.id==='70113ec7-87a8-4922-b371-705779c44964'&&!choices.length){
        choices=[[1200,400],[1800,600],[2400,400],[2400,800],[3600,600],[4800,800]];
      }
      var section=h("div",{"aria-label":window.SignageLanguage.t("Sign size")}), dims=/^([1-9][0-9]{0,5})\s*[x×]\s*([1-9][0-9]{0,5})$/i;
      function remember(value){invalidSizes.delete(n);vals.sign_size=value;queueSave();}
      function prior(text){section.appendChild(h("p",{class:"note",text:text}));}
      if(mode==="none"){
        if(saved)prior("Previously saved size: "+saved);
        return section;
      }
      if(mode==="standard"){
        var select=h("select",{"aria-label":window.SignageLanguage.t("Size (mm)")},h("option",{value:"",text:window.SignageLanguage.t("-- size (mm) --")}));
        choices.forEach(function(v){select.appendChild(h("option",{value:String(v),text:String(v)}));});
        if(saved&&choices.map(String).indexOf(saved)<0)select.appendChild(h("option",{value:saved,text:window.SignageLanguage.t("{1} (saved size)",(saved))}));
        select.value=saved;select.disabled=readOnly;
        select.onchange=function(){remember(select.value||null);};
        section.appendChild(fld(window.SignageLanguage.t("Size (mm)"),select));
        if(sign.size_options_mm==null)prior("Proposal defaults. No sizes are set for this sign in the catalogue.");
        return section;
      }
      var pair=saved.match(dims), normalized=pair?pair[1]+"x"+pair[2]:"", pairs=choices.map(function(v){return v.join("x");});
      var showCustom=!pairs.length||customSizes[n]===true;
      if(pairs.length){
        var picker=h("select",{"aria-label":window.SignageLanguage.t("Standard size (width × height)")},h("option",{value:"",text:window.SignageLanguage.t("-- select width × height --")}));
        pairs.forEach(function(v){picker.appendChild(h("option",{value:v,text:window.SignageLanguage.t("{1} mm",(v.replace("x"," × ")))}));});
        if(normalized&&pairs.indexOf(normalized)<0)picker.appendChild(h("option",{value:normalized,text:window.SignageLanguage.t("{1} mm (saved size)",(normalized.replace("x"," × ")))}));
        picker.appendChild(h("option",{value:"custom",text:window.SignageLanguage.t("Enter custom size")}));
        picker.value=showCustom?"custom":normalized;picker.disabled=readOnly;
        picker.onchange=function(){
          customSizes[n]=picker.value==="custom";
          delete sizeDrafts[n];
          if(!customSizes[n])remember(picker.value||null);
          section.replaceWith(signSizeField(n,sign));
        };
        section.appendChild(fld(window.SignageLanguage.t("Standard size (width × height)"),picker));
      }
      if(showCustom){
        if(!pairs.length)prior("No standard sizes are set for this sign. Enter width and height, like in the proposal.");
        var v=sizeDrafts[n]||(pair?[pair[1],pair[2]]:["", ""]);
        var w=h("input",{type:"text",inputmode:"numeric",maxlength:"6","aria-label":window.SignageLanguage.t("Width (mm)")});w.value=v[0];w.disabled=readOnly;
        var l=h("input",{type:"text",inputmode:"numeric",maxlength:"6","aria-label":window.SignageLanguage.t("Length / height (mm)")});l.value=v[1];l.disabled=readOnly;
        var warning=h("p",{class:"note bad",role:"status",text:invalidSizes.has(n)?window.SignageLanguage.t("Enter both measurements in whole millimetres."):""});
        function customInput(){
          var a=w.value.trim(),b=l.value.trim();sizeDrafts[n]=[a,b];
          if(!a&&!b){warning.textContent="";remember(null);return;}
          if(dims.test(a+"x"+b)){warning.textContent="";remember(a+"x"+b);return;}
          invalidSizes.add(n);fieldEdit++;clearTimeout(timer);
          warning.textContent=window.SignageLanguage.t("Enter both measurements in whole millimetres.");
          cues.status("warn","Sign size not saved","Enter both measurements in whole millimetres.");
        }
        w.oninput=customInput;l.oninput=customInput;
        section.append(fld(window.SignageLanguage.t("Length / height (mm)"),l),fld(window.SignageLanguage.t("Width (mm)"),w),warning);
      }
      if(saved&&!normalized)prior("Previously saved size: "+saved);
      return section;
    }
    function collect() { var o = {}; Object.keys(fields).forEach(function (k) { o[k] = fields[k](); }); return o; }
    function queueSave() { if (readOnly) return; fieldEdit++; cues.status("warn","Changes not saved yet","Automatic save is waiting."); saveStatus.className = "note"; saveStatus.textContent = window.SignageLanguage.t("Not saved yet..."); clearTimeout(timer); timer = setTimeout(save, 1200); }
    async function save() {
      if(invalidSizes.size){saveStatus.className="note bad";saveStatus.textContent=window.SignageLanguage.t("Finish the width and height before saving.");return false;}
      if(changingMainSign){timer=setTimeout(save,800);return false;}
      if (saving) { timer = setTimeout(save, 800); return true; }
      var started=fieldEdit; saving = true; cues.status("neutral","Saving fields…","Photos upload separately."); saveStatus.className = "note"; saveStatus.textContent = window.SignageLanguage.t("Saving...");
      var r = await db.from("surveys").update(collect()).eq("id", survey.id).select("id").maybeSingle();
      if (!r.error && !r.data) r.error = { message: "This survey is no longer editable. It may have been returned to Office. Reopen the survey list." };
      if (!r.error) {
        for (var n = 1; n <= 5 && !r.error; n++) {
          if (!slots[n]) continue;
          var patch = {}; SIGN_KEYS.forEach(function (k) { if(controls?.visible(formContract,"field:"+k)!==false)patch[k] = (signVals[n] || {})[k] || null; });
          if(!Object.keys(patch).length)continue;
          r = await db.from("survey_signs").update(patch).eq("survey_id", survey.id).eq("id", rowIds[n]).select("id").maybeSingle();
          if (!r.error && !r.data) r.error = { message: "This sign is no longer editable. Reopen the survey list." };
        }
      }
      saving = false;
      if (r.error) { cues.status("bad","Could not save all fields",r.error.message); saveStatus.className = "note bad"; saveStatus.textContent = window.SignageLanguage.t("Not saved: {1}",(r.error.message)); return false; }
      fieldSaved=started;
      if(started===fieldEdit)cues.status("ok","Fields saved","Photos upload separately.");
      else cues.status("warn","Newer changes not saved yet","Automatic save is waiting.");
      saveStatus.className = "note ok"; saveStatus.textContent = window.SignageLanguage.t("Saved"); return true;
    }

    // ---- photos (saved on the phone first, uploaded in the background)
    var photoUi = {}, localThumbs = {}, savedDraw = {};
    // Optional UI pilot only. DB authorization and team scoping remain unchanged.
    var autoPhotoMatch=!!root.SurveySignLocate&&!readOnly&&await root.SurveySignLocate.allowed(A.getMe(),asset,survey).catch(function(){return false;});
    if(!currentForm())return;
    function matchFromSurveyPhoto(input) {
      if(!autoPhotoMatch||!currentForm())return;
      Signs.pick(catalogue,useMainReference,{surveyPhoto:true,autoPhoto:true,initialPhoto:input});
    }
    function matchPhotoAction(holder,thumb,onMatch) {
      holder.classList.add('sign-photo-source-actions');
      holder.appendChild(h('div',{class:'sign-photo-source-item'},thumb,A.btn(T('Find reference in this photo'),onMatch,'grey small')));
    }
    function waiverFor(cat, n) {
      var post = fields.post_condition ? fields.post_condition() : survey.post_condition;
      return photoWaiver(cat, { post_condition: post }, signVals[n] || {}, catById[slots[n]]);
    }
    function minFor(cat, n) { return waiverFor(cat, n) ? 0 : (rules[cat] ? rules[cat].min_count : 1); }
    function key(cat, n) { return cat + "|" + (n || 0); }
    function validPhoto(cat, slot, rowId) {
      var plate = plateRows.some(function (r) { return r.slot_no === Number(slot); });
      if (cat !== "survey_face" && cat !== "survey_back" && !(formContract&&rules[cat]?.per==="sign")) return true;
      return plate ? !!rowId && rowId === rowIds[slot] : !rowId;
    }
    function recount() {
      counts = {};
      photoRows.forEach(function (p) {
        if (!validPhoto(p.category, p.sign_no, p.survey_sign_row_id)) return;
        var k = key(p.category, p.sign_no); counts[k] = (counts[k] || 0) + 1;
      });
    }
    recount();
    var queueNote = h("div", { class: "note" });
    async function pendingMap() {
      var items = await PhotoQueue.all(), m = { total: 0, stuck: 0 };
      items.forEach(function (it) {
        if (it.meta.ownerId !== survey.id) return;
        if (validPhoto(it.meta.category, it.meta.signNo, it.meta.surveySignRowId)) {
          var k = key(it.meta.category, it.meta.signNo); m[k] = (m[k] || 0) + 1;
        }
        m.total++; if (it.status === "stuck") m.stuck++;
      });
      return m;
    }
    async function refreshPhotoUi() {
      var p = await pendingMap();
      Object.keys(photoUi).forEach(function (k) {
        var parts = k.split("|"), cat = parts[0], n = parts[1], done = counts[k] || 0, wait = p[k] || 0;
        var min = minFor(cat, n), ui = photoUi[k], waiver = waiverFor(cat, n);
        ui.className = (done + wait >= min) ? "note ok" : "note bad";
        ui.textContent = window.SignageLanguage.t("{1} saved{2}{3}",(done),(wait ? ", " + wait + " waiting to upload" : ""),(waiver ? " (not required: " + waiver + ")" : " (need " + min + ")"));
      });
      queueNote.textContent = p.total ? window.SignageLanguage.t("{1} photo(s) waiting to upload{2}. Keep this app open until it reaches 0.",(p.total),(p.stuck ? " - " + p.stuck + " failed, open Home to retry" : "")) : "";
      Object.keys(savedDraw).forEach(function (k2) { savedDraw[k2](); });
      photoChecks=p; showChecks();
      return p;
    }
    var phoneImport=!readOnly&&A.SurveyPhoneImport?.form(me,function(){return currentForm()&&A.getMe()?.email===me.email;});
    function photoControl(cat, n, label) {
      if(formContract&&!rules[cat])return document.createDocumentFragment();
      var fullSign=cat==='survey_full_sign' && !n, reuse=autoPhotoMatch && fullSign;
      var k = key(cat, n), plateId = plateRows.some(function (r) { return r.slot_no === n; }) ? rowIds[n] : null;
      var thumbKey = k + "|" + (plateId || ""), thumbs = h("div", { class: "thumbs" }), text = h("div", { class: "note" });
      var savedWrap = h("div", { class: "thumbs" });
      function drawQueued() {
        thumbs.replaceChildren();
        (localThumbs[thumbKey] || []).forEach(function (t) {
          var im = h("img", { src: t.u, class: "thumb", style: "width:64px;cursor:pointer" });
          im.onclick = function () {
            if (!root.Viewer) return;
            Viewer.open({ url: t.u, canRemove: !readOnly, onRemove: async function () {
              await PhotoQueue.discard(t.qid);
              localThumbs[thumbKey] = (localThumbs[thumbKey] || []).filter(function (x) { return x.qid !== t.qid; });
              drawQueued(); refreshPhotoUi();
            } });
          };
          if(t.imported)im.alt=T("Imported from phone");
          if(reuse)matchPhotoAction(thumbs,im,function(){matchFromSurveyPhoto(t.original||t.u);});else thumbs.appendChild(im);
        });
      }
      drawQueued();
      // Photos already saved on the server: tap to view full screen; removable until the survey is submitted.
      function drawSaved() {
        savedWrap.replaceChildren();
        photoRows.filter(function (p) { return validPhoto(p.category, p.sign_no, p.survey_sign_row_id) && key(p.category, p.sign_no) === k; }).forEach(function (p) {
          var im = h("img", { class: "thumb", style: "width:64px;cursor:pointer;background:#eee", alt: "loading" });
          if (root.Viewer) Viewer.loadInto(db, im, p.drive_file_id);
          im.onclick = function () {
            if (!im.src || !root.Viewer) return;
            Viewer.open({ url: im.src, canRemove: !readOnly && navigator.onLine !== false, onRemove: async function () {
              var err = await Photos.remove(db, p.id);
              if (err) throw new Error(err);
              photoRows = photoRows.filter(function (x) { return x.id !== p.id; });
              recount(); refreshPhotoUi();
            } });
          };
          if(p.imported_from_phone)im.alt=T("Imported from phone");
          if(reuse)matchPhotoAction(savedWrap,im,async function(){
            if(!currentForm())return;
            try{const uri=await Photos.dataUrl(db,p.drive_file_id);if(currentForm()&&photoRows.some(function(x){return x.id===p.id;}))matchFromSurveyPhoto(uri);}
            catch{if(currentForm())text.textContent=T('Could not open this saved photo. Try another photo or use catalogue search.');}
          });else savedWrap.appendChild(im);
        });
      }
      savedDraw[k] = drawSaved; drawSaved();
      var file = h("input", { type: "file", accept: "image/*", capture: "environment", style: "display:none" });
      async function preparePhoto(f, imported, chooserActive) {
        if(!f)return;
        if(imported&&(!phoneImport||!chooserActive?.()||!currentForm()||A.getMe()?.email!==me.email))return;
        preparingPhotos++;
        try {
          if(!imported){try { await getPosition(); } catch (e0) { /* stamp works without a fix too */ }}
          var lat=!imported&&lastFix?lastFix.lat:null, lng=!imported&&lastFix?lastFix.lng:null, takenAt=imported?null:Date.now();
          var blob = await Photos.compress(f, { category: cat, lat:lat, lng:lng, takenAt:takenAt, imported:imported });
          if(imported&&(!chooserActive?.()||!currentForm()||A.getMe()?.email!==me.email))return;
          var qid = await PhotoQueue.add({ ownerType: "survey", ownerId: survey.id, folder: objectid, objectid: objectid, category: cat, signNo: n || null, surveySignRowId: plateId,
            lat:lat, lng:lng, takenAt:imported?null:Date.now(), importedFromPhone:imported }, blob);
          var u = URL.createObjectURL(blob); (localThumbs[thumbKey] = localThumbs[thumbKey] || []).push({ u: u, qid: qid, original:reuse?f:null, imported:imported });
          drawQueued();
          refreshPhotoUi();
        } catch (e) { saveStatus.className = "note bad"; saveStatus.textContent = window.SignageLanguage.t("Photo failed: {1}",(e.message || e)); }
        finally{preparingPhotos--;}
      }
      file.onchange=function(){var f=file.files[0];file.value="";return preparePhoto(f,false);};
      photoUi[k] = text;
      var cam = h("button", { text: window.SignageLanguage.t("Take photo: {1}",(label)), class: "small", onclick: function () { file.click(); } });
      if (readOnly) cam.disabled = true;
      var inputs=phoneImport?phoneImport.attach(cam,file,preparePhoto):h("div",null,cam,file);
      return h("div",null,inputs,text,thumbs,savedWrap);
    }

    // ---- 1. FULL SIGN photo comes first (it becomes the defect photo in the proposal)
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("1. Full sign photo") }));
    A.view.appendChild(h("div", { class: "card2" }, h("p", { class: "note", text: window.SignageLanguage.t("Take one photo that shows the whole sign. It is used as the defect photo in the proposal.") }),
      photoControl("survey_full_sign", 0, window.SignageLanguage.t("Full sign"))));

    // ---- 2. one main sign; extra refs on the same post are plates (up to 4)
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("2. Sign at this location") }));
    var slotBox = h("div"), signSections = h("div"), plateBox = h("div");
    async function useMainReference(sign) {
      if(readOnly||!currentForm())return;
          if(slots[1]===sign.id)return;
          if(saving||changingMainSign){saveStatus.className="note bad";saveStatus.textContent=window.SignageLanguage.t("Wait for the current save before changing the sign.");return;}
          changingMainSign=true;
          try{
            var r = await db.from("survey_signs").upsert({ survey_id: survey.id, slot_no: 1, sign_id: sign.id, sign_size:null }, { onConflict: "survey_id,slot_no" }).select("id").single();
            if (r.error) { saveStatus.className = "note bad"; saveStatus.textContent = window.SignageLanguage.t("Sign not saved: {1}",(r.error.message)); return; }
            var needsSave=forgetSizeDraft(1);
            (signVals[1]=signVals[1]||{}).sign_size=null;
            slots[1] = sign.id; rowIds[1] = r.data.id; renderSlots(); renderSignSections(); renderPlates(); refreshPhotoUi();
            if(needsSave)queueSave();
          }finally{changingMainSign=false;}

    }
    function renderSlots() {
      slotBox.replaceChildren();
      var sg = slots[1] ? catById[slots[1]] : null;
      var line = h("div", { class: "pick" }, sg ? Signs.thumb(sg, 56) : h("div", { class: "thumb none", text: "-", style: "width:56px" }),
        h("div", null, h("b", { text: window.SignageLanguage.t("Main sign") }), h("div", { text: sg ? sg.code + " - " + sg.name : window.SignageLanguage.t("not picked") })));
      if (!readOnly) {
        line.appendChild(h("button", { text: sg ? window.SignageLanguage.t("Change") : window.SignageLanguage.t("Pick sign"), class: "small", onclick: function () { Signs.pick(catalogue,useMainReference); } }));
        if (sg) line.appendChild(h("button", { text: window.SignageLanguage.t("Remove"), class: "small grey", onclick: async function () {
          if (!confirm(window.SignageLanguage.t("Remove the sign and its plates, with their details? Photos already taken stay saved."))) return;
          var r = await db.from("survey_signs").delete().eq("survey_id", survey.id).eq("slot_no", 1);
          if (!r.error && plateRows.length) r = await db.from("survey_signs").delete().eq("survey_id", survey.id).eq("is_plate", true);
          if (r.error) { saveStatus.className = "note bad"; saveStatus.textContent = window.SignageLanguage.t("Not removed: {1}",(r.error.message)); return; }
          var needsSave=forgetSizeDraft(1);
          plateRows.forEach(function (pr) { needsSave=forgetSizeDraft(pr.slot_no)||needsSave;delete slots[pr.slot_no]; delete signVals[pr.slot_no]; delete rowIds[pr.slot_no]; });
          plateRows = []; delete slots[1]; delete signVals[1]; delete rowIds[1]; renderSlots(); renderSignSections(); renderPlates(); recount(); refreshPhotoUi();if(needsSave)queueSave(); } }));
      }
      slotBox.appendChild(line);
    }
    function renderPlates() {
      plateBox.replaceChildren();
      if (!slots[1]) return;
      plateBox.appendChild(h("div", { class: "note", text: window.SignageLanguage.t("Plates (extra refs on the same post, up to 4). Each plate gets its own details and photos below.") }));
      plateRows.forEach(function (pr) {
        var pc = catById[pr.sign_id];
        plateBox.appendChild(h("div", { class: "pick", style: "cursor:default" }, pc ? Signs.thumb(pc, 40) : h("div", { class: "thumb none", text: "-", style: "width:40px" }),
          h("div", { style: "flex:1" }, h("b", { text: pc ? pc.code + " - " + pc.name : "?" })),
          readOnly ? null : h("button", { text: "x", class: "small grey", onclick: async function () {
            var r = await db.from("survey_signs").delete().eq("survey_id", survey.id).eq("id", pr.id);
            if (r.error) { saveStatus.className = "note bad"; saveStatus.textContent = window.SignageLanguage.t("Not removed: {1}",(r.error.message)); return; }
            plateRows = plateRows.filter(function (x) { return x.slot_no !== pr.slot_no; });
            var needsSave=forgetSizeDraft(pr.slot_no);
            delete slots[pr.slot_no]; delete signVals[pr.slot_no]; delete rowIds[pr.slot_no]; renderPlates(); renderSignSections(); recount(); refreshPhotoUi();if(needsSave)queueSave(); } })));
      });
      if (!readOnly) {
        var add = h("button", { text: window.SignageLanguage.t("Add plate"), class: "small grey", onclick: function () { Signs.pick(catalogue.filter(function (item) { return item.code !== "UNKNOWN" && item.id !== slots[1] && !plateRows.some(function (x) { return x.sign_id === item.id; }); }), async function (picked) {
          var slot = nextPlateSlot(); if (slot == null) return;
          var r = await db.from("survey_signs").insert({ survey_id: survey.id, slot_no: slot, sign_id: picked.id, is_plate: true }).select("id").single();
          if (r.error) { saveStatus.className = "note bad"; saveStatus.textContent = window.SignageLanguage.t("Plate not saved: {1}",(r.error.message)); return; }
          var row = { id: r.data.id, slot_no: slot, sign_id: picked.id, is_plate: true }; rowIds[slot] = row.id; plateRows.push(row); slots[slot] = picked.id;
          renderPlates(); renderSignSections(); recount(); refreshPhotoUi();
        }); } });
        if (plateRows.length >= 4) add.disabled = true;
        plateBox.appendChild(add);
      }
    }
    function renderSignSections() {
      signSections.replaceChildren();
      Object.keys(photoUi).forEach(function (k) { if (/^survey_(face|back)\|/.test(k)||(formContract&&rules[k.split("|")[0]]?.per==="sign")){delete photoUi[k];delete savedDraw[k];} });
      [1].concat(plateRows.map(function (pr) { return pr.slot_no; })).forEach(function (n) {
        if (!slots[n]) return;
        var sg = catById[slots[n]], isPlate = n !== 1;
        var extra=formContract?Object.values(rules).filter(r=>r.per==="sign"&&!['survey_face','survey_back'].includes(r.category)).map(r=>photoControl(r.category,n,r.label)):[];
        signSections.appendChild(h("div", { class: "card2" },
          h("b", { text: window.SignageLanguage.t("{1} - sign face",((isPlate ? "Plate" : "Sign " + n) + (sg ? ": " + sg.code : ""))) }),
          signField(n, "face_condition", window.SignageLanguage.t("Sign face condition")),
          signSizeField(n,sg),
          signField(n, "back_condition", window.SignageLanguage.t("Back of sign condition")),
          signField(n, "back_clip", window.SignageLanguage.t("Back clip")),
          photoControl("survey_face", n, window.SignageLanguage.t("sign face")),
          photoControl("survey_back", n, window.SignageLanguage.t("back of sign")),...extra));
      });
      if (!slots[1]) signSections.appendChild(h("p", { class: "note", text: window.SignageLanguage.t("Pick a sign above. It then gets its own condition, size and photos.") }));
    }
    A.view.appendChild(slotBox); A.view.appendChild(plateBox); A.view.appendChild(signSections);
    renderSlots(); renderPlates(); renderSignSections();

    // ---- 3. one shared set for the whole OBJECTID
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("3. Post, base plate, anchor bolts, foundation (one set for all signs)") }));
    var SHARED = [
      { title: window.SignageLanguage.t("Post"), cond: "post_condition", cat: "survey_post", size: ["post_height", "Post height"] },
      { title: window.SignageLanguage.t("Base plate"), cond: "base_plate_condition", cat: "survey_base_plate", size: ["base_plate_size", "Base plate size"] },
      { title: window.SignageLanguage.t("Anchor bolts"), cond: "anchor_bolt_condition", cat: "survey_anchor_bolts", size: ["anchor_bolt_size", "Anchor bolt size"] },
      { title: window.SignageLanguage.t("Foundation"), cond: "foundation_condition", cat: "survey_foundation", size: ["foundation_size", "Foundation size"] }
    ];
    SHARED.forEach(function (part) {
      A.view.appendChild(h("div", { class: "card2" }, h("b", { text: part.title }),
        surveyField(part.cond, window.SignageLanguage.t("Condition"), "survey." + part.cond),
        surveyField(part.size[0], part.size[1], "survey." + part.size[0]),
        photoControl(part.cat, 0, part.title.toLowerCase())));
    });
    if(formContract){const standard=new Set(['survey_full_sign','survey_post','survey_base_plate','survey_anchor_bolts','survey_foundation']);Object.values(rules).filter(r=>r.per==='job'&&!standard.has(r.category)).forEach(r=>A.view.appendChild(photoControl(r.category,0,r.label)));}
    A.view.appendChild(queueNote);
    unsubForm = PhotoQueue.onChange(function () {
      db.from("photos").select("id,category,sign_no,survey_sign_row_id,drive_file_id,taken_at,imported_from_phone").eq("owner_id", survey.id).eq("owner_type", "survey").is("removed_at", null).then(function (r) {
        if (r.data) { photoRows = r.data; recount(); }
        refreshPhotoUi();
      });
    });
    refreshPhotoUi();

    // ---- 4. other details
    A.view.appendChild(h("h3", { text: window.SignageLanguage.t("4. Other details") }));
    [["fixing_type", "Fixing type"], ["cap", "Cap"], ["grouting", "Grouting"]].forEach(function (x) { A.view.appendChild(surveyField(x[0], x[1], "survey." + x[0])); });
    var rem = h("textarea", { rows: "3", class: "full" }); rem.value = survey.remarks || ""; if (readOnly) rem.disabled = true;
    rem.oninput = queueSave; fields.remarks = function () { return rem.value.trim() === "" ? null : rem.value.trim(); };
    if(controls?.visible(formContract,"field:remarks")!==false)A.view.appendChild(fld(controls?.required(formContract,"field:remarks")?T("{1} (required)",T("Remarks")):T("Remarks"),rem));else delete fields.remarks;
    var dateIn = h("input", { type: "date" }); dateIn.value = survey.inspection_date || ""; if (readOnly) dateIn.disabled = true;
    dateIn.onchange = queueSave; fields.inspection_date = function () { return dateIn.value || null; };
    if(controls?.visible(formContract,"field:inspection_date")!==false)A.view.appendChild(fld(window.SignageLanguage.t("Inspection date"), dateIn));else delete fields.inspection_date;

    var actions=h("section",{"aria-label":window.SignageLanguage.t("Survey save and submit")});
    actions.appendChild(saveStatus);
    var msg = h("div", { class: "msg" });
    // what is still missing (counts photos already saved + waiting on the phone)
    function missingList(p) {
      var miss = [];
      if (!Object.keys(slots).length) miss.push(window.SignageLanguage.t("Pick at least one sign."));
      if(formContract){
       const bindings=Object.keys(fields).map(k=>({key:'field:'+k,label:k.replaceAll('_',' '),value:fields[k]()}));
       Object.keys(slots).forEach(n=>SIGN_KEYS.forEach(k=>bindings.push({key:'field:'+k,label:T('Sign {1}: {2}',n,k.replaceAll('_',' ')),value:signVals[n]?.[k],applies:k!=='sign_size'||Signs.sizeMode(catById[slots[n]])!=='none'})));
       controls.missing(formContract,bindings).forEach(x=>miss.push(T('Required: {1}',x.label)));
      }
      Object.keys(rules).forEach(function (cat) {
        var r = rules[cat];
        if (r.per === "job") { if ((counts[key(cat, 0)] || 0) + (p[key(cat, 0)] || 0) < minFor(cat, 0)) miss.push(window.SignageLanguage.t("Photo: {1}.",(r.label))); }
        else Object.keys(slots).forEach(function (n) { if ((counts[key(cat, n)] || 0) + (p[key(cat, n)] || 0) < minFor(cat, n)) miss.push(window.SignageLanguage.t("Sign {1} photo: {2}.",(n),(r.label))); });
      });
      return miss;
    }
    if (!readOnly) {
      actions.appendChild(A.btn(window.SignageLanguage.t("Save"), function () { clearTimeout(timer); save(); }, "grey"));
      actions.appendChild(A.btn(window.SignageLanguage.t("Submit survey"), async function () {
        msg.className = "msg"; msg.textContent = window.SignageLanguage.t("Checking...");
        var p = await refreshPhotoUi(), miss = missingList(p);
        if (miss.length) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Not ready: {1}",(miss.join(" "))); return; }
        if (p.total) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Wait: {1} photo(s) are still uploading.",(p.total)); return; }
        var fix = null;
        if (needLoc) {
          msg.textContent = window.SignageLanguage.t("Getting your location...");
          fix = await getPosition() || lastFix;
          if (!fix) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Location not found. Turn on location and try again."); return; }
        }
        clearTimeout(timer);
        if (!(await save())) { msg.className = "msg bad"; msg.textContent = window.SignageLanguage.t("Could not save your entries. {1}",(saveStatus.textContent)); return; }
        var r = await db.from("surveys").update({ status: "submitted", submit_lat: fix ? fix.lat : null, submit_lng: fix ? fix.lng : null }).eq("id", survey.id).select("id").maybeSingle();
        if (r.error || !r.data) { msg.className = "msg bad"; msg.textContent = r.error?.message || window.SignageLanguage.t("Submission was not saved. This survey may have been returned to Office. Reopen the survey list."); return; }
        location.hash = "#survey";
      }));
      actions.appendChild(msg);
      cues.jump(actions,"Go to Save and Submit");
    }
    A.view.appendChild(actions);
    A.view.appendChild(backToList());
  }

  function backToList() { return A.btn(window.SignageLanguage.t("Back to list"), function () { location.hash = "#survey"; }, "grey"); }

  A.routes.push({ hash: "#survey", page: "survey", fn: showList });
  A.routes.push({ prefix: "#survey/", page: "survey", fn: showForm });
  root.SurveyUI = { dist: dist, fmtDist: fmtDist, photoWaiver: photoWaiver };
})(window);
