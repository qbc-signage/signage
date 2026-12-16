/* First survey assignment only. Existing reassignment is unchanged. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db, route = "#assign-survey-teams";
  function allowed() { return A.isOffice() && A.pages.canSee(["survey", "import_assets"]); }
  function addLink(parent) {
    if (allowed()) parent.appendChild(A.btn(window.SignageLanguage.t("Assign survey teams"), function () { location.hash = route; }, "small grey"));
  }
  function addMapPicker(parent, onAssigned, routeBack) {
    var details=h("details", {class:"card2"}, h("summary",{text:window.SignageLanguage.t("Choose multiple objects on a map")}));
    parent.appendChild(details);
    var map, layer, pins=new Map(), groups=new Map(), chosen=new Set(), busy=false, ready=false, missing=0, LIMIT=1000, BATCH=100, unknownAssignment=false;
    var coords=new Map(), clusters=new Map(), groupOf=new Map();
    var palette=["#1565c0","#7034a1","#087f5b","#a61e4d","#306315","#91431b","#3a4a9f","#007b8c","#814281","#59694a","#b02c23","#374151"];
    var state=h("p",{class:"note",role:"status"}), selected=h("p",{class:"note",role:"status"}), outcome=h("div",{role:"status"});
    var area=h("div",{class:"map",style:"height:clamp(280px,39vh,430px)","aria-label":window.SignageLanguage.t("Unassigned objects map")});
    var team=h("select",{"aria-label":window.SignageLanguage.t("Survey team for the selected objects")},h("option",{text:window.SignageLanguage.t("Choose a survey team"),value:""}));
    var idsText=h("p",{class:"note",style:"overflow-wrap:anywhere;max-height:7em;overflow:auto"});
    var size=h("input",{type:"number",min:"1",max:"1000",step:"1",value:"50",inputmode:"numeric"});
    var clusterState=h("p",{class:"note",role:"status"});
    var pick=h("select",{"aria-label":window.SignageLanguage.t("Group to select or move into")});
    var groupActions=h("div",{hidden:""}), legend=h("div",{class:"note",style:"display:flex;flex-wrap:wrap;gap:5px;margin:6px 0"});
    var autoBox=h("section",{class:"card2","aria-label":window.SignageLanguage.t("Group nearby objects")}, h("b",{text:window.SignageLanguage.t("Group nearby objects")}),
      h("p",{class:"note",text:window.SignageLanguage.t("Preview groups by distance. Nothing is assigned until you choose a survey team and confirm.")}),
      h("label",{class:"fld"},h("span",{text:window.SignageLanguage.t("Objects per group (1–1,000)")}),size));
    function nfmt(n){return n.toLocaleString("en-US");}
    function groupColor(id){return palette[(id-1)%palette.length];}
    function refreshGroups(){
      var previous=+pick.value, shown=0;pick.replaceChildren(h("option",{text:window.SignageLanguage.t("Choose a group"),value:""}));legend.replaceChildren();
      clusters.forEach(function(ids,id){if(ids.size){
        pick.appendChild(h("option",{text:window.SignageLanguage.t("Group {1} ({2})",(id),(nfmt(ids.size))),value:String(id)}));
        if(shown++<12){var dot=h("span",{"aria-hidden":"true",style:"display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:4px;background:"+groupColor(id)});
          legend.appendChild(h("span",{class:"badge",style:"background:#f1f5f9;padding:3px 7px;margin:0"},dot,h("span",{text:window.SignageLanguage.t("Group {1} ({2})",(id),(nfmt(ids.size)))})));}
      }});
      if(shown>12)legend.appendChild(h("span",{text:window.SignageLanguage.t("All groups are in the picker below.")}));
      if(clusters.get(previous)?.size)pick.value=String(previous);
      groupActions.hidden=!clusters.size; groupSelection();
    }
    function groupSelection(){
      var id=+pick.value, valid=!!clusters.get(id)?.size;
      selectGroup.disabled=busy||!valid;moveGroup.disabled=busy||!valid||!chosen.size;
    }
    function backgroundGroups(points,n){
      return new Promise(function(resolve,reject){
        var worker=new Worker("asset-proximity.js?v=group-scale-1");
        var timer=setTimeout(function(){finish(new Error("Grouping took too long. Reload the map and try again."));},30000);
        function finish(error,groups){clearTimeout(timer);worker.terminate();if(error)reject(error);else resolve(groups);}
        worker.onmessage=function(e){if(e.data.error)finish(new Error(e.data.error));else if(Array.isArray(e.data.groups))finish(null,e.data.groups);else finish(new Error("No verified grouping result."));};
        worker.onerror=function(){finish(new Error("Could not start grouping. Reload the map and try again."));};
        worker.postMessage({points:points,size:n});
      });
    }
    var buildGroups=A.btn(window.SignageLanguage.t("Create groups"),async function(){
      if(!ready||busy||!details.isConnected)return;
      var n=Number(size.value);
      if(!Number.isInteger(n)||n<1||n>LIMIT){clusterState.textContent=window.SignageLanguage.t("Enter a whole number from 1 to 1,000.");return;}
      busy=true;refresh();clusterState.textContent=window.SignageLanguage.t("Grouping {1} objects…",(coords.size.toLocaleString("en-US")));
      try{
        var output=await backgroundGroups(Array.from(coords.values()),n);
        if(!details.isConnected)return;
        clusters.clear();groupOf.clear();
        output.forEach(function(ids,i){clusters.set(i+1,new Set(ids));ids.forEach(function(id){groupOf.set(id,i+1);});});
        groups.forEach(paint); refreshGroups();refresh();
        var full=output.filter(function(g){return g.length===n;}).length, extra=output.length-full;
        clusterState.textContent=window.SignageLanguage.t("{1}. Nothing assigned.",((full?nfmt(full)+(full===1?" group of ":" groups of ")+nfmt(n):"")+(extra?(full?" and one smaller group of ":"One group of ")+nfmt(output[output.length-1].length):"")));
      }catch(e){if(details.isConnected)clusterState.textContent=e.message||window.SignageLanguage.t("Could not create groups.");}
      finally{busy=false;if(details.isConnected)refresh();}
    },"small");
    var resetGroups=A.btn(window.SignageLanguage.t("Clear groups"),function(){
      if(busy)return;clusters.clear();groupOf.clear();groups.forEach(paint);refreshGroups();refresh();clusterState.textContent=window.SignageLanguage.t("Groups cleared. No assignments changed.");
    },"small grey");
    var selectGroup=A.btn(window.SignageLanguage.t("Select whole group"),function(){
      var set=clusters.get(+pick.value);if(busy||!set)return;
      chosen=new Set(set);groups.forEach(paint);refresh();
    },"small");
    var moveGroup=A.btn(window.SignageLanguage.t("Move selected into this group"),function(){
      var target=+pick.value,set=clusters.get(target);if(busy||!set||!chosen.size)return;
      var incoming=Array.from(chosen).filter(function(id){return !set.has(id);});
      if(set.size+incoming.length>LIMIT){clusterState.textContent=window.SignageLanguage.t("A group can contain at most 1,000 objects. Move a smaller selection.");return;}
      incoming.forEach(function(id){var old=clusters.get(groupOf.get(id));if(old)old.delete(id);set.add(id);groupOf.set(id,target);});
      groups.forEach(paint);refreshGroups();clusterState.textContent=window.SignageLanguage.t("{1} moved into Group {2} in the preview. Nothing assigned.",(incoming.length),(target));
    },"small grey");
    pick.onchange=groupSelection;buildGroups.disabled=true;
    autoBox.append(buildGroups,resetGroups,clusterState);
    groupActions.append(legend,h("label",{class:"fld"},h("span",{text:window.SignageLanguage.t("Preview group")}),pick),selectGroup,moveGroup);
    autoBox.appendChild(groupActions);
    details.append(h("p",{class:"note",text:window.SignageLanguage.t("Tap pins to select them. Orange means selected. For a shared pin, choose its objects from the popup. Assign up to 1,000 to one team per confirmation.")}),state,area, autoBox, selected,idsText,
      h("label",{class:"fld"},h("span",{text:window.SignageLanguage.t("Team for selected objects")}),team));
    function refresh() {
      selected.textContent=window.SignageLanguage.t("{1} selected",(nfmt(chosen.size)));
      idsText.textContent=Array.from(chosen).join(", ");
      save.disabled=busy||unknownAssignment||!team.value||!chosen.size; save.classList.toggle("grey",save.disabled);
      clear.disabled=busy||!chosen.size; team.disabled=busy;size.disabled=busy;pick.disabled=busy;if(routeBack)routeBack.disabled=busy;
      buildGroups.disabled=busy||!ready||!coords.size; resetGroups.disabled=busy||!clusters.size; groupSelection();
    }
    function countPins() {
      if(ready) state.textContent=pins.size+(pins.size===1?" unassigned object on the map.":" unassigned objects on the map.")+(missing?" "+missing+" without usable coordinates can be found in the list.":"");
    }
    function paint(g) {
      var selectedCount=Array.from(g.ids).filter(function(id){return chosen.has(id);}).length;
      var memberships=Array.from(new Set(Array.from(g.ids).map(function(id){return groupOf.get(id);}).filter(Boolean)));
      g.pin.setStyle({fillColor:selectedCount?"#c7490b":memberships.length===1?groupColor(memberships[0]):memberships.length>1?"#475569":"#1765bc"});
      g.pin.setRadius(selectedCount||g.ids.size>1?10:8);
      var label=h("span",{text:(g.ids.size===1?Array.from(g.ids)[0]:g.ids.size+" objects here"+(selectedCount?", "+selectedCount+" selected":""))+(memberships.length?" · Group "+memberships.join(", "):"")});
      if(g.pin.getTooltip())g.pin.setTooltipContent(label); else g.pin.bindTooltip(label);
    }
    function toggle(id) {
      if(busy)return;
      var g=pins.get(id); if(!g)return;
      if(chosen.has(id))chosen.delete(id);
      else if(chosen.size<LIMIT)chosen.add(id);
      else {state.textContent=window.SignageLanguage.t("Select up to 1,000 objects per assignment.");return;}
      paint(g);refresh();countPins();
    }
    function addPin(a) {
      var pt=[a.lat,a.lng], key=pt.join(","), g=groups.get(key);
      if(!g){
        var pin=root.L.circleMarker(pt,{radius:8,color:"#fff",weight:2,fillColor:"#1765bc",fillOpacity:.97}).addTo(layer);
        g={ids:new Set(),pin:pin,key:key};groups.set(key,g);
        pin.on("click",function(){
          if(busy)return;
          if(g.ids.size===1){toggle(Array.from(g.ids)[0]);pin.closeTooltip();return;}
          var wrap=h("div",null,h("b",{text:window.SignageLanguage.t("Objects at this location")})), entries=Array.from(g.ids), list=h("div"), pageIndex=0;
          function renderPopup(){
            list.replaceChildren();
            list.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("{1}–{2} of {3}",(pageIndex+1),(Math.min(pageIndex+50,entries.length)),(entries.length))}));
            entries.slice(pageIndex,pageIndex+50).forEach(function(id){
              var suffix=groupOf.has(id)?" (Group "+groupOf.get(id)+")":"";
              var b=A.btn((chosen.has(id)?"Deselect ":"Select ")+id+suffix,function(){toggle(id);b.textContent=(chosen.has(id)?"Deselect ":"Select ")+id+suffix;},"small grey");list.appendChild(b);
            });
            if(pageIndex>0)list.appendChild(A.btn(window.SignageLanguage.t("Previous 50"),function(){pageIndex-=50;renderPopup();},"small grey"));
            if(pageIndex+50<entries.length)list.appendChild(A.btn(window.SignageLanguage.t("Next 50"),function(){pageIndex+=50;renderPopup();},"small grey"));
          }
          wrap.appendChild(list);renderPopup();
          root.L.popup({maxHeight:240}).setLatLng(pt).setContent(wrap).openOn(map);
        });
      }
      g.ids.add(a.objectid);pins.set(a.objectid,g);
    }
    function forget(ids) {
      var touched=new Set();
      ids.forEach(function(id){var g=pins.get(id);if(g){touched.add(g);g.ids.delete(id);pins.delete(id);coords.delete(id);var prior=clusters.get(groupOf.get(id));if(prior)prior.delete(id);groupOf.delete(id);}chosen.delete(id);});
      touched.forEach(function(g){if(g.ids.size)paint(g);else{layer.removeLayer(g.pin);groups.delete(g.key);}});
      refreshGroups();refresh();countPins();
    }
    var clear=A.btn(window.SignageLanguage.t("Clear selection"),function(){
      if(busy)return;
      var touched=new Set(Array.from(chosen,function(id){return pins.get(id);}).filter(Boolean));
      chosen.clear();touched.forEach(paint);refresh();countPins();
    },"small grey");
    var save=A.btn(window.SignageLanguage.t("Assign selected objects"),async function(){
      if(busy||unknownAssignment||!chosen.size||chosen.size>LIMIT||!team.value||!allowed()||!details.isConnected)return;
      var ids=Array.from(chosen).sort(), code=team.value;
      if(!confirm(window.SignageLanguage.t("Assign {1} selected object(s) to {2}? Stay on this screen until the totals appear.",(nfmt(ids.length)),(code))))return;
      busy=true;refresh();
      var total=Math.ceil(ids.length/BATCH), assigned=0, skipped=[], history=[], uncertain=[], notSent=[], internalNavigation=false;
      var progress=h("p",{role:"status"}), meter=h("progress",{max:String(total),value:"0","aria-label":window.SignageLanguage.t("Confirmed assignment batches"),style:"width:100%"});
      outcome.replaceChildren(progress,meter);
      var preventLeave=function(e){if(!internalNavigation){e.preventDefault();e.returnValue="";}};
      root.addEventListener("beforeunload",preventLeave);
      try{
        for(var i=0;i<total;i++){
          if(!details.isConnected)break;
          var batch=ids.slice(i*BATCH,(i+1)*BATCH), pending=new Set(batch);
          progress.textContent=window.SignageLanguage.t("Assigning batch {1} of {2} to {3}. {4} assigned, {5} skipped so far.",(i+1),(total),(code),(nfmt(assigned)),(nfmt(skipped.length)));
          try{
            var reply=await db.rpc("assign_unassigned_assets",{p_objectids:batch,p_team:code}), rows=reply.data;
            if(reply.error||!Array.isArray(rows)||rows.length!==batch.length||rows.some(function(r){return !r||!pending.delete(r.objectid)||typeof r.assigned!=="boolean";}))throw Error("No verified reply");
            var ok=rows.filter(function(r){return r.assigned;}).map(function(r){return r.objectid;}), missed=rows.filter(function(r){return !r.assigned;}).map(function(r){return r.objectid;});
            assigned+=ok.length;skipped.push.apply(skipped,missed);history.push(window.SignageLanguage.t("Batch {1}: {2} assigned, {3} skipped.",(i+1),(ok.length),(missed.length)));
            if(details.isConnected){if(map)map.closePopup();forget(ok);meter.value=i+1;}
          }catch(e){uncertain=batch;notSent=ids.slice((i+1)*BATCH);unknownAssignment=true;history.push(window.SignageLanguage.t("Batch {1}: not confirmed. No later batch was sent.",(i+1)));break;}
        }
        if(!details.isConnected)return;
        if(assigned){var left=Array.from(clusters.values()).filter(function(set){return set.size;}).length;clusterState.textContent=left?window.SignageLanguage.t("Groups updated. {1}{2}",(nfmt(left)),(left===1?" preview group remains.":" preview groups remain.")):window.SignageLanguage.t("No objects remain in the preview groups.");}
        outcome.replaceChildren(h("p",{text:window.SignageLanguage.t("{1} assigned to {2}. {3} skipped.",(nfmt(assigned)),(code),(nfmt(skipped.length)))}));
        if(uncertain.length){
          outcome.appendChild(h("p",{class:"bad",text:window.SignageLanguage.t("{1} not confirmed. {2} not sent. Reload before retrying; the unconfirmed batch may already have assigned some objects.",(uncertain.length),(notSent.length))}));
          outcome.appendChild(A.btn(window.SignageLanguage.t("Reload map and check"),function(){internalNavigation=true;location.reload();},"small"));
        }
        var log=h("details",{class:"card2"},h("summary",{text:window.SignageLanguage.t("Batch results")}));
        history.forEach(function(s){log.appendChild(h("p",{class:"note",text:s}));});
        if(skipped.length)log.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("Skipped: {1}",(skipped.join(", ")))}));
        if(uncertain.length)log.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("Not confirmed: {1}",(uncertain.join(", ")))}));
        if(notSent.length)log.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("Not sent: {1}",(notSent.join(", ")))}));
        outcome.appendChild(log);if(assigned)onAssigned();
      }finally{root.removeEventListener("beforeunload",preventLeave);busy=false;if(details.isConnected)refresh();}
    },"small");
    details.append(clear,save,outcome); team.onchange=refresh;refresh();
    details.ontoggle=async function(){
      if(!details.open)return;
      if(!root.L){state.textContent=window.SignageLanguage.t("Map unavailable. You can still assign objects one at a time in the list.");area.hidden=true;return;}
      if(map){map.invalidateSize();return;}
      map=root.L.map(area,{preferCanvas:true,scrollWheelZoom:false}).setView([25.29,51.53],10);
      var tileStatus=h("p",{class:"note",role:"status"}); area.after(tileStatus);
      var tiles=root.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"&copy; OpenStreetMap contributors"});
      tiles.on("tileerror",function(){tileStatus.textContent=window.SignageLanguage.t("Some map tiles did not load. Zoom or reload, or use the object list.");}); tiles.addTo(map);
      layer=root.L.layerGroup().addTo(map);
      var observer=new MutationObserver(function(){if(!area.isConnected){observer.disconnect();map.remove();}});
      observer.observe(parent,{childList:true});
      state.textContent=window.SignageLanguage.t("Loading unassigned objects...");
      try{
        var ts=await db.from("teams").select("code,name").eq("type","survey").eq("active",true).order("code");
        if(ts.error)throw ts.error;
        (ts.data||[]).forEach(function(t){team.appendChild(h("option",{text:t.name+" ("+t.code+")",value:t.code}));});
        var cursor=null, batch, bounds=[];
        do{
          var query=db.from("assets").select("objectid,lat,lng").is("team",null).eq("stage","registered").order("objectid");
          if(cursor!==null)query=query.gt("objectid",cursor);
          batch=await query.limit(500);
          if(!area.isConnected)return;
          if(batch.error)throw batch.error;
          (batch.data||[]).forEach(function(a){
            cursor=a.objectid;
            if(a.lat==null||a.lng==null||!Number.isFinite(a.lat)||!Number.isFinite(a.lng)||Math.abs(a.lat)>85.05||Math.abs(a.lng)>180){missing++;return;}
            coords.set(a.objectid,{id:a.objectid,lat:a.lat,lng:a.lng});addPin(a);bounds.push([a.lat,a.lng]);
          });
        }while(batch.data && batch.data.length===500);
        if(bounds.length)map.fitBounds(bounds,{maxZoom:16,padding:[20,20],animate:false});
        groups.forEach(paint); ready=true;countPins();refresh();
      }catch(e){state.textContent=window.SignageLanguage.t("The map did not load all objects. Refresh or use the list.");forget(Array.from(pins.keys()));}
    };
    return {forget:function(ids){if(layer)forget(ids);}};
  }
  function pendingReturnReview(parent,onDecision) {
    var panel = h("section", {class:"return-review"}, h("h3", {text:window.SignageLanguage.t("Returns awaiting review")}));
    var rows = h("div"), msg = h("p", {class:"note",role:"status"});
    panel.append(rows,msg); parent.appendChild(panel);
    load();
    async function load() {
      var r = await db.rpc("list_survey_returns");
      if (!panel.isConnected) return;
      rows.replaceChildren(); msg.textContent = "";
      if (r.error) { msg.textContent = window.SignageLanguage.t("Could not load pending returns. Refresh to check."); return; }
      if (!r.data?.length) { msg.textContent = window.SignageLanguage.t("No pending return requests."); return; }
      r.data.forEach(function (item) {
        var c = h("div", {class:"return-review-card"}, h("strong",{text:item.objectid}), h("p",{class:"note",text:(item.requester_role==="head_manager"?"Requested by Head Manager · assigned to ":"Requested by ")+item.team+": "+item.reason}));
        if (item.phase === "review") {
          var details = h("div");
          var open = A.btn(window.SignageLanguage.t("Review return"), function(){open.disabled=true; review(item,details,open);},"small");
          c.append(open,details);
        } else {
          c.append(h("p",{class:"return-pending",text:window.SignageLanguage.t("Drive deletion pending: {1} of {2} photos outstanding. This object has not been returned to unassigned.",(item.remaining),(item.photo_count))}));
          if (item.remaining_labels?.length) c.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("Still outstanding: {1}.",(item.remaining_labels.join(", ")))}));
          if (item.issue) c.appendChild(h("p",{class:"note bad",text:window.SignageLanguage.t("Drive needs attention before this return can finish.")}));
        }
        rows.append(c);
      });
    }
    async function review(item,details,open) {
      var r = await db.rpc("review_survey_return", {p_request_id:item.request_id});
      if (!details.isConnected) return;
      details.replaceChildren();
      if (r.error || !r.data?.revision) { details.append(h("p",{class:"bad",text:r.error?.message || window.SignageLanguage.t("Could not verify this request. Refresh to check.")})); open.disabled=false; return; }
      var d = r.data, photos = d.photos || [], answers = d.answers || [];
      var card = h("div",{class:"return-review-details"},h("h4",{text:window.SignageLanguage.t("Survey progress · read-only")}),
        h("p",{class:"note",text:window.SignageLanguage.t("{1} saved answers · {2} Drive photo{3}",(answers.length),(photos.length),(photos.length===1?"":"s"))}));
      var answerList = h("dl");
      answers.forEach(function (a) { answerList.append(h("dt",{text:a.label}),h("dd",{text:a.value})); });
      card.append(answerList);
      var checks = [], verified = [];
      var state = h("p",{class:"note",role:"status"});
      var approve = A.btn(window.SignageLanguage.t("Approve return…"), function(){decision(true);},"small destructive");
      var decline = A.btn(window.SignageLanguage.t("Decline return…"), function(){decision(false);},"small grey");
      approve.disabled = photos.length > 0 || !d.worker_ready;
      if (!d.worker_ready) state.textContent = window.SignageLanguage.t("Drive deletion is not available. Approval is paused; you can still decline.");
      else if (photos.length) state.textContent = window.SignageLanguage.t("Verify every photo to enable approval.");
      photos.forEach(function (photo) {
        var fig=h("figure",{class:"return-review-card"});
        var check=h("input",{type:"checkbox","aria-label":window.SignageLanguage.t("Verified {1}",(photo.label))});
        var note=h("p",{class:"note",text:photo.hidden?window.SignageLanguage.t("Previously removed from view. Verify the Drive original."):window.SignageLanguage.t("Open the photo to verify it belongs to this survey.")});
        check.disabled=true; checks.push(check);
        check.onchange=function(){approve.disabled=!d.worker_ready||checks.some(function(x){return !x.checked;});if(d.worker_ready) state.textContent=approve.disabled?window.SignageLanguage.t("Verify every photo to enable approval."):window.SignageLanguage.t("All photos verified.");};
        var view = A.btn(window.SignageLanguage.t("Open photo"),async function(){
          view.disabled=true;
          try {
            var url=await Photos.dataUrl(db,photo.file_id);
            if(!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(url))throw new Error("Photo not verified");
            await new Promise(function(resolve,reject){
              var img=h("img",{alt:photo.label}); img.onload=function(){resolve();}; img.onerror=reject;
              img.src=url; fig.insertBefore(img,note);
            });
            check.disabled=false; view.textContent=window.SignageLanguage.t("Photo loaded"); note.textContent=window.SignageLanguage.t("Verify the image is for {1} before approving.",(item.objectid));
          } catch(e) {view.disabled=false;note.textContent=window.SignageLanguage.t("This photo could not be opened. Approval stays blocked.");}
        },"small grey");
        fig.append(h("figcaption",{text:photo.label}),view,note,h("label",null,check,h("span",{text:window.SignageLanguage.t(" Verified this photo")}))); card.append(fig);
        verified.push(photo.id);
      });
      card.append(state,approve,decline); details.appendChild(card);
      function decision(isApprove) {
        if (!details.isConnected || (isApprove && approve.disabled)) return;
        var dialog=h("dialog",{class:"survey-photo-dialog","aria-labelledby":"survey-return-decision-title"});
        var confirm=A.btn(isApprove?window.SignageLanguage.t("Permanently delete and approve"):window.SignageLanguage.t("Decline return"),async function(){
          confirm.disabled=true; cancel.disabled=true;
          try {
            var args={p_request_id:item.request_id};
            if(isApprove){ args.p_revision=d.revision; args.p_verified_photo_ids=verified; }
            var out=await db.rpc(isApprove?"approve_survey_return":"decline_survey_return",args);
            if(out.error)throw out.error;
            if(!out.data)throw new Error("The decision was not confirmed. Reopen the pending list to check.");
          } catch(e) { notice.textContent=e.message||window.SignageLanguage.t("Could not confirm the decision."); confirm.disabled=false; cancel.disabled=false; return; }
          dialog.close(); dialog.remove(); await load(); if(onDecision) await onDecision();
        },isApprove?"destructive":"");
        var cancel=A.btn(window.SignageLanguage.t("Cancel"),function(){dialog.close();dialog.remove();},"grey");
        var notice=h("p",{class:"bad",role:"status"});
        dialog.append(h("h3",{id:"survey-return-decision-title",text:(isApprove?"Approve return for ":"Decline return for ")+item.objectid+"?"}),
          h("p",{class:isApprove?"bad":"note",text:isApprove?window.SignageLanguage.t("This permanently deletes the survey progress and {1} saved photo file(s) from the app and Google Drive. It cannot be undone. The object only returns to unassigned after all Drive deletions are verified.",(photos.length)):window.SignageLanguage.t("The object stays with its survey team. No answers, photos or progress will be deleted.")}),notice,confirm,cancel);
        dialog.addEventListener("cancel",function(e){if(confirm.disabled)e.preventDefault();});
        dialog.addEventListener("close",function(){dialog.remove();}); document.body.append(dialog); dialog.showModal();
      }
    }
  }

  async function show() {
    A.clear();
    if (!allowed()) return;
    A.view.appendChild(h("h2", {text:window.SignageLanguage.t("Assign survey teams")}));
    pendingReturnReview(A.view,function(){return load(true);});
    A.view.appendChild(h("p", {class:"note",text:window.SignageLanguage.t("Registered objects with no survey team. A survey team sees an object only after you assign it.")}));
    var search = h("input", {type:"search",class:"full",placeholder:window.SignageLanguage.t("Find by exact OBJECTID"),"aria-label":window.SignageLanguage.t("OBJECTID")});
    var status = h("p", {role:"status",class:"msg"}), list = h("div"), count = 0, cursor = null, chosenId = "", generation = 0;
    var more = A.btn(window.SignageLanguage.t("Show next 50"), function () { load(false); }, "small grey"); more.hidden = true;
    var back=A.backBtn();
    var mapPicker=addMapPicker(A.view,function(){load(true);},back);
    A.view.appendChild(search);
    A.view.appendChild(A.btn(window.SignageLanguage.t("Find object"), function () { load(true); }, "small grey"));
    A.view.appendChild(status); A.view.appendChild(list); A.view.appendChild(more); A.view.appendChild(back);
    async function load(reset) {
      var seq = ++generation;
      if (reset) { count = 0; cursor = null; chosenId = search.value.trim(); list.replaceChildren(); }
      var id = chosenId;
      var query = db.from("assets").select("objectid,zone,sub_category,created_at,updated_at").is("team",null).eq("stage","registered").order("objectid");
      if (id) query = query.eq("objectid",id);
      else if (cursor !== null) query = query.gt("objectid",cursor);
      status.className = "msg"; status.textContent = window.SignageLanguage.t("Loading..."); more.hidden = true;
      try {
        var result = await Promise.all([query.limit(50), db.from("teams").select("code,name").eq("type","survey").eq("active",true).order("code")]);
        if (seq !== generation || !status.isConnected) return;
        if (result[0].error || result[1].error) throw result[0].error || result[1].error;
        var rows = result[0].data || [], teams = result[1].data || [];
        count += rows.length; if (rows.length) cursor = rows[rows.length-1].objectid; more.hidden = rows.length < 50 || !!id;
        var notes={};
        if(rows.length){
          var nr=await db.from("survey_unassigned_notes").select("objectid,old_team,reason").in("objectid",rows.map(function(a){return a.objectid;}));
          if(seq!==generation||!status.isConnected)return;
          if(nr.error)throw nr.error;
          notes=Object.fromEntries((nr.data||[]).map(function(n){return [n.objectid,n];}));
        }
        status.textContent = !count ? window.SignageLanguage.t("No unassigned objects found.") : !teams.length ? window.SignageLanguage.t("No active survey teams are available.") : "";
        rows.forEach(function (a) {
          var box = h("section", {class:"card2"}, h("b",{text:a.objectid}), h("p",{class:"note",text:[a.zone,a.sub_category].filter(Boolean).join(" / ")}));
          if (Object.hasOwn(notes,a.objectid)) {
            var n=notes[a.objectid];box.appendChild(h("p",{class:"note",text:window.SignageLanguage.t("Returned by {1}: {2}",(n.old_team),(n.reason))}));
          }
          var team = h("select", {"aria-label":window.SignageLanguage.t("Survey team for {1}",(a.objectid))}, h("option",{value:"",text:window.SignageLanguage.t("Choose a survey team")}));
          teams.forEach(function (t) { team.appendChild(h("option",{value:t.code,text:t.name+" ("+t.code+")"})); });
          var one = h("p",{role:"status",class:"note"});
          var save = A.btn(window.SignageLanguage.t("Assign"), async function () {
            if (!team.value || !allowed() || !save.isConnected) return;
            var code = team.value;
            if (!confirm(window.SignageLanguage.t("Assign {1} to {2}? That team will be able to see it.",(a.objectid),(code)))) return;
            save.disabled = true; team.disabled = true; one.textContent = window.SignageLanguage.t("Assigning...");
            try {
              var r = await db.rpc("assign_unassigned_asset", {p_objectid:a.objectid,p_team:code});
              if (r.error) throw r.error;
              if (r.data !== true) throw new Error("Assignment not confirmed. Reload to check.");
              mapPicker.forget([a.objectid]);
              if (seq === generation && status.isConnected) {
                await load(true);
                status.textContent = window.SignageLanguage.t("{1} assigned to {2}{3}",(a.objectid),(code),(list.children.length ? "." : ". No other matching objects."));
              }
            } catch (e) { if (one.isConnected) { one.className = "note bad"; one.textContent = e.message || window.SignageLanguage.t("Assignment not confirmed. Reload to check."); save.disabled = false; team.disabled = false; } }
          }, "small");
          function updateButton() { save.disabled = !team.value; save.classList.toggle("grey",save.disabled); }
          team.onchange = updateButton; updateButton();
          box.append(h("label",{class:"fld"},h("span",{text:window.SignageLanguage.t("Survey team")}),team),save);
          if (A.isOffice()) {
            var remove=A.btn(window.SignageLanguage.t("Remove empty object"),async function(){
              if(!remove.isConnected||!A.isOffice())return;
              if(navigator.onLine===false){one.className="note bad";one.textContent=window.SignageLanguage.t("Connect to the internet before removing this object.");return;}
              if(!confirm(window.SignageLanguage.t("Permanently remove {1}? Only an unassigned object with no linked work can be removed. This cannot be undone.",(a.objectid))))return;
              remove.disabled=true; save.disabled=true; team.disabled=true;
              try{
                var r=await db.rpc("remove_empty_unassigned_asset",{p_objectid:a.objectid,p_created_at:a.created_at,p_updated_at:a.updated_at});
                if(r.error)throw r.error;if(r.data!==true)throw new Error("Removal not confirmed. Refresh and check before retrying.");
                mapPicker.forget([a.objectid]);await load(true);
                if(status.isConnected)status.textContent=window.SignageLanguage.t("{1} was removed.",(a.objectid));
              }catch(e){if(one.isConnected){one.className="note bad";one.textContent=e.message||window.SignageLanguage.t("Removal not confirmed. Refresh before retrying.");remove.disabled=false;team.disabled=false;updateButton();}}
            },"small grey");
            box.appendChild(remove);
          }
          box.appendChild(one);list.appendChild(box);
        });
      } catch (e) { if (seq === generation && status.isConnected) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Could not load unassigned objects. {1}",(e.message || e)); } }
    }
    search.onkeydown = function (e) { if (e.key === "Enter") load(true); };
    load(true);
  }
  A.unassignedAssets = {addLink:addLink};
  A.routes.push({hash:route,page:["survey","import_assets"],fn:show});
})(window);
