/* First survey assignment only. Existing reassignment is unchanged. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db, route = "#assign-survey-teams";
  function allowed() { return A.isOffice() && A.pages.canSee(["survey", "import_assets"]); }
  function addLink(parent) {
    if (allowed()) parent.appendChild(A.btn("Assign survey teams", function () { location.hash = route; }, "small grey"));
  }
  function addMapPicker(parent, onAssigned) {
    var details=h("details", {class:"card2"}, h("summary",{text:"Choose multiple objects on a map"}));
    parent.appendChild(details);
    var map, layer, pins=new Map(), groups=new Map(), chosen=new Set(), busy=false, ready=false, missing=0, LIMIT=100;
    var coords=new Map(), clusters=new Map(), groupOf=new Map();
    var palette=["#1565c0","#7034a1","#087f5b","#a61e4d","#306315","#91431b","#3a4a9f","#007b8c","#814281","#59694a","#b02c23","#374151"];
    var state=h("p",{class:"note",role:"status"}), selected=h("p",{class:"note",role:"status"}), outcome=h("div",{role:"status"});
    var area=h("div",{class:"map",style:"height:clamp(280px,39vh,430px)","aria-label":"Unassigned objects map"});
    var team=h("select",{"aria-label":"Survey team for the selected objects"},h("option",{text:"Choose a survey team",value:""}));
    var idsText=h("p",{class:"note",style:"overflow-wrap:anywhere;max-height:7em;overflow:auto"});
    var size=h("input",{type:"number",min:"1",max:"100",step:"1",value:"50",inputmode:"numeric"});
    var clusterState=h("p",{class:"note",role:"status"});
    var pick=h("select",{"aria-label":"Group to select or move into"});
    var groupActions=h("div",{hidden:""}), legend=h("div",{class:"note",style:"display:flex;flex-wrap:wrap;gap:5px;margin:6px 0"});
    var autoBox=h("section",{class:"card2","aria-label":"Group nearby objects"}, h("b",{text:"Group nearby objects"}),
      h("p",{class:"note",text:"Preview groups by distance. Nothing is assigned until you choose a survey team and confirm."}),
      h("label",{class:"fld"},h("span",{text:"Objects per group (1–100)"}),size));
    function groupColor(id){return palette[(id-1)%palette.length];}
    function refreshGroups(){
      var previous=+pick.value, shown=0;pick.replaceChildren(h("option",{text:"Choose a group",value:""}));legend.replaceChildren();
      clusters.forEach(function(ids,id){if(ids.size){
        pick.appendChild(h("option",{text:"Group "+id+" ("+ids.size+")",value:String(id)}));
        if(shown++<12){var dot=h("span",{"aria-hidden":"true",style:"display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:4px;background:"+groupColor(id)});
          legend.appendChild(h("span",{class:"badge",style:"background:#f1f5f9;padding:3px 7px;margin:0"},dot,h("span",{text:"Group "+id+" ("+ids.size+")"})));}
      }});
      if(shown>12)legend.appendChild(h("span",{text:"All groups are in the picker below."}));
      if(clusters.get(previous)?.size)pick.value=String(previous);
      groupActions.hidden=!clusters.size; groupSelection();
    }
    function groupSelection(){
      var id=+pick.value, valid=!!clusters.get(id)?.size;
      selectGroup.disabled=busy||!valid;moveGroup.disabled=busy||!valid||!chosen.size;
    }
    var buildGroups=A.btn("Create groups",function(){
      if(!ready||busy||!root.AssetProximity)return;
      try{
        var n=Number(size.value), output=root.AssetProximity.group(Array.from(coords.values()),n);
        clusters.clear();groupOf.clear();
        output.forEach(function(ids,i){clusters.set(i+1,new Set(ids));ids.forEach(function(id){groupOf.set(id,i+1);});});
        groups.forEach(paint); refreshGroups();refresh();
        var full=output.filter(function(g){return g.length===n;}).length, extra=output.length-full;
        clusterState.textContent=(full?full+(full===1?" group of ":" groups of ")+n:"")+(extra?(full?" and one smaller group of ":"One group of ")+output[output.length-1].length:"")+". Nothing assigned.";
      }catch(e){clusterState.textContent=e.message||"Could not create groups.";}
    },"small");
    var resetGroups=A.btn("Clear groups",function(){
      if(busy)return;clusters.clear();groupOf.clear();groups.forEach(paint);refreshGroups();refresh();clusterState.textContent="Groups cleared. No assignments changed.";
    },"small grey");
    var selectGroup=A.btn("Select whole group",function(){
      var set=clusters.get(+pick.value);if(busy||!set)return;
      chosen=new Set(set);groups.forEach(paint);refresh();
    },"small");
    var moveGroup=A.btn("Move selected into this group",function(){
      var target=+pick.value,set=clusters.get(target);if(busy||!set||!chosen.size)return;
      var incoming=Array.from(chosen).filter(function(id){return !set.has(id);});
      if(set.size+incoming.length>LIMIT){clusterState.textContent="A group can contain at most 100 objects. Move a smaller selection.";return;}
      incoming.forEach(function(id){var old=clusters.get(groupOf.get(id));if(old)old.delete(id);set.add(id);groupOf.set(id,target);});
      groups.forEach(paint);refreshGroups();clusterState.textContent=incoming.length+" moved into Group "+target+" in the preview. Nothing assigned.";
    },"small grey");
    pick.onchange=groupSelection;buildGroups.disabled=true;
    autoBox.append(buildGroups,resetGroups,clusterState);
    groupActions.append(legend,h("label",{class:"fld"},h("span",{text:"Preview group"}),pick),selectGroup,moveGroup);
    autoBox.appendChild(groupActions);
    details.append(h("p",{class:"note",text:"Tap pins to select them. Orange means selected. For a shared pin, choose its objects from the popup. Assign up to 100 at once."}),state,area, autoBox, selected,idsText,
      h("label",{class:"fld"},h("span",{text:"Team for selected objects"}),team));
    function refresh() {
      selected.textContent=chosen.size+" selected";
      idsText.textContent=Array.from(chosen).join(", ");
      save.disabled=busy||!team.value||!chosen.size; save.classList.toggle("grey",save.disabled);
      clear.disabled=busy||!chosen.size; team.disabled=busy;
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
      else {state.textContent="Select up to 100 objects per assignment.";return;}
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
          var wrap=h("div",null,h("b",{text:"Objects at this location"}));
          g.ids.forEach(function(id){
            var suffix=groupOf.has(id)?" (Group "+groupOf.get(id)+")":"";
            var b=A.btn((chosen.has(id)?"Deselect ":"Select ")+id+suffix,function(){toggle(id);b.textContent=(chosen.has(id)?"Deselect ":"Select ")+id+suffix;},"small grey");wrap.appendChild(b);
          });
          root.L.popup({maxHeight:240}).setLatLng(pt).setContent(wrap).openOn(map);
        });
      }
      g.ids.add(a.objectid);pins.set(a.objectid,g);
    }
    function forget(ids) {
      ids.forEach(function(id){var g=pins.get(id);if(g){g.ids.delete(id);pins.delete(id);coords.delete(id);var prior=clusters.get(groupOf.get(id));if(prior)prior.delete(id);groupOf.delete(id);if(!g.ids.size){layer.removeLayer(g.pin);groups.delete(g.key);}else paint(g);}chosen.delete(id);});
      refreshGroups();refresh();countPins();
    }
    var clear=A.btn("Clear selection",function(){Array.from(chosen).forEach(toggle);},"small grey");
    var save=A.btn("Assign selected objects",async function(){
      if(busy||!chosen.size||!team.value||!allowed()||!details.isConnected)return;
      var ids=Array.from(chosen), code=team.value;
      if(!confirm("Assign these "+ids.length+" object(s) to "+code+"?\n\n"+ids.join(", ")))return;
      busy=true;refresh();outcome.replaceChildren(h("p",{text:"Assigning selected objects..."}));
      try {
        var reply=await db.rpc("assign_unassigned_assets",{p_objectids:ids,p_team:code}), rows=reply.data;
        if(reply.error||!Array.isArray(rows)||rows.length!==ids.length||new Set(rows.map(function(r){return r.objectid;})).size!==ids.length||rows.some(function(r){return ids.indexOf(r.objectid)<0||typeof r.assigned!=="boolean";}))throw Error("No verified reply");
        var ok=rows.filter(function(r){return r.assigned;}).map(function(r){return r.objectid;}), missed=rows.filter(function(r){return !r.assigned;}).map(function(r){return r.objectid;});
        if(map)map.closePopup(); forget(ok);
        outcome.replaceChildren(h("p",{text:ok.length+" assigned to "+code+". "+missed.length+" skipped."}));
        if(ok.length)outcome.appendChild(h("p",{class:"note",text:"Assigned: "+ok.join(", ")}));
        if(missed.length)outcome.appendChild(h("p",{class:"note bad",text:"Skipped: "+missed.join(", ")+". Refresh to check which are still unassigned."}));
        onAssigned();
      }catch(e){outcome.replaceChildren(h("p",{class:"bad",text:"Assignment not confirmed. Refresh and check these objects before trying again: "+ids.join(", ")}));}
      finally {busy=false;refresh();}
    },"small");
    details.append(clear,save,outcome); team.onchange=refresh;refresh();
    details.ontoggle=async function(){
      if(!details.open)return;
      if(!root.L){state.textContent="Map unavailable. You can still assign objects one at a time in the list.";area.hidden=true;return;}
      if(map){map.invalidateSize();return;}
      map=root.L.map(area,{preferCanvas:true,scrollWheelZoom:false}).setView([25.29,51.53],10);
      var tileStatus=h("p",{class:"note",role:"status"}); area.after(tileStatus);
      var tiles=root.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"&copy; OpenStreetMap contributors"});
      tiles.on("tileerror",function(){tileStatus.textContent="Some map tiles did not load. Zoom or reload, or use the object list.";}); tiles.addTo(map);
      layer=root.L.layerGroup().addTo(map);
      var observer=new MutationObserver(function(){if(!area.isConnected){observer.disconnect();map.remove();}});
      observer.observe(parent,{childList:true});
      state.textContent="Loading unassigned objects...";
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
      }catch(e){state.textContent="The map did not load all objects. Refresh or use the list.";forget(Array.from(pins.keys()));}
    };
    return {forget:function(ids){if(layer)forget(ids);}};
  }
  async function show() {
    A.clear();
    if (!allowed()) return;
    A.view.appendChild(h("h2", {text:"Assign survey teams"}));
    A.view.appendChild(h("p", {class:"note",text:"Registered objects with no survey team. A survey team sees an object only after you assign it."}));
    var search = h("input", {type:"search",class:"full",placeholder:"Find by exact OBJECTID","aria-label":"OBJECTID"});
    var status = h("p", {role:"status",class:"msg"}), list = h("div"), count = 0, cursor = null, chosenId = "", generation = 0;
    var more = A.btn("Show next 50", function () { load(false); }, "small grey"); more.hidden = true;
    var mapPicker=addMapPicker(A.view,function(){load(true);});
    A.view.appendChild(search);
    A.view.appendChild(A.btn("Find object", function () { load(true); }, "small grey"));
    A.view.appendChild(status); A.view.appendChild(list); A.view.appendChild(more); A.view.appendChild(A.backBtn());
    async function load(reset) {
      var seq = ++generation;
      if (reset) { count = 0; cursor = null; chosenId = search.value.trim(); list.replaceChildren(); }
      var id = chosenId;
      var query = db.from("assets").select("objectid,zone,sub_category").is("team",null).eq("stage","registered").order("objectid");
      if (id) query = query.eq("objectid",id);
      else if (cursor !== null) query = query.gt("objectid",cursor);
      status.className = "msg"; status.textContent = "Loading..."; more.hidden = true;
      try {
        var result = await Promise.all([query.limit(50), db.from("teams").select("code,name").eq("type","survey").eq("active",true).order("code")]);
        if (seq !== generation || !status.isConnected) return;
        if (result[0].error || result[1].error) throw result[0].error || result[1].error;
        var rows = result[0].data || [], teams = result[1].data || [];
        count += rows.length; if (rows.length) cursor = rows[rows.length-1].objectid; more.hidden = rows.length < 50 || !!id;
        status.textContent = !count ? "No unassigned objects found." : !teams.length ? "No active survey teams are available." : "";
        rows.forEach(function (a) {
          var box = h("section", {class:"card2"}, h("b",{text:a.objectid}), h("p",{class:"note",text:[a.zone,a.sub_category].filter(Boolean).join(" / ")}));
          var team = h("select", {"aria-label":"Survey team for "+a.objectid}, h("option",{value:"",text:"Choose a survey team"}));
          teams.forEach(function (t) { team.appendChild(h("option",{value:t.code,text:t.name+" ("+t.code+")"})); });
          var one = h("p",{role:"status",class:"note"});
          var save = A.btn("Assign", async function () {
            if (!team.value || !allowed() || !save.isConnected) return;
            var code = team.value;
            if (!confirm("Assign " + a.objectid + " to " + code + "? That team will be able to see it.")) return;
            save.disabled = true; team.disabled = true; one.textContent = "Assigning...";
            try {
              var r = await db.rpc("assign_unassigned_asset", {p_objectid:a.objectid,p_team:code});
              if (r.error) throw r.error;
              if (r.data !== true) throw new Error("Assignment not confirmed. Reload to check.");
              mapPicker.forget([a.objectid]);
              if (seq === generation && status.isConnected) {
                await load(true);
                status.textContent = a.objectid + " assigned to " + code + (list.children.length ? "." : ". No other matching objects.");
              }
            } catch (e) { if (one.isConnected) { one.className = "note bad"; one.textContent = e.message || "Assignment not confirmed. Reload to check."; save.disabled = false; team.disabled = false; } }
          }, "small");
          function updateButton() { save.disabled = !team.value; save.classList.toggle("grey",save.disabled); }
          team.onchange = updateButton; updateButton();
          box.append(h("label",{class:"fld"},h("span",{text:"Survey team"}),team),save,one); list.appendChild(box);
        });
      } catch (e) { if (seq === generation && status.isConnected) { status.className = "msg bad"; status.textContent = "Could not load unassigned objects. " + (e.message || e); } }
    }
    search.onkeydown = function (e) { if (e.key === "Enter") load(true); };
    load(true);
  }
  A.unassignedAssets = {addLink:addLink};
  A.routes.push({hash:route,page:["survey","import_assets"],fn:show});
})(window);
