/* First-party shift controls. No off-shift fixes; no position persistence in browser storage. */
(function(root){
  'use strict';
  var A=root.App,h=A.h,db=A.db;
  var me, key, memo={}, state={}, wanted=false, mode='off', lastFix=null, waitID=null, generation=0, epoch=null;
  var control=Promise.resolve(), notice='', busy=false, banner=null, viewChanged=function(){};
  var visible=function(){return document.visibilityState==='visible';};
  var online=function(){return navigator.onLine!==false;};
  var field=function(){return me&&(me.role==='survey'||me.role==='install')&&A.pages.canSee(me.role);};
  function serial(fn){var p=control.then(fn,fn);control=p.catch(function(){});return p;}
  function rpc(name,args){return db.rpc(name,args).then(function(r){if(r.error)throw r.error;return r.data;});}
  function action(name,extra){return rpc('signage_shift',Object.assign({p_action:name,p_token:memo.token||null},extra||{}));}
  function persist(){try{if(memo.token)localStorage.setItem(key,JSON.stringify(memo));else localStorage.removeItem(key);}catch(_e){/* session memory only */}}
  function textTime(v){return v?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Qatar',hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(v))+' Qatar':'';}
  function update(){
    if(field()&&banner){banner.hidden=!state.active&&!memo.ending;
      banner.replaceChildren(h('span',{text:memo.ending?'Shift end not yet synced':mode==='live'?'On shift · location sharing':state.active?'On shift · location paused':''}),h('a',{href:'#team-shift',text:'Shift status'}));}
    viewChanged();
  }
  function cancelLocal(){generation++;clearTimeout(waitID);waitID=null;lastFix=null;mode='paused';}
  function syncStatus(){return serial(readStatus);}
  async function readStatus(){
    if(!online())throw Error('Connect to check shift status.');
    var x=await action('status');if(!x||typeof x.active!=='boolean')throw Error('Shift status is not confirmed.');
    state=x;epoch=state.on_this_phone?x.epoch:null;
    if(!state.active||!state.on_this_phone){wanted=false;cancelLocal();}
    update();return x;
  }
  function stopForHidden(clearMarker){
    cancelLocal();update();
    if(!memo.token||memo.ending||!state.on_this_phone||!online())return;
    serial(async function(){
      if(memo.ending||epoch==null)return;
      try{var r=await action(clearMarker===true?'pause':'freeze',{p_epoch:epoch});epoch=r.epoch;}catch(_e){/* server marker expires independently */}
    });
  }
  function freshFix(){return new Promise(function(resolve,reject){
    if(!navigator.geolocation){reject(Error('Location is not available in this browser.'));return;}
    navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:false,maximumAge:15000,timeout:12000});
  });}
  function tick(g){
    if(g!==generation||!wanted||!visible()||!online()||memo.ending||!state.on_this_phone)return;
    void (async function(){
      try{
        var p=await freshFix();if(g!==generation||!wanted||!visible()||!online()||memo.ending)return;
        var fix={lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy,at:p.timestamp};
        if(!TeamRouteOrder.usable(fix)||!Number.isFinite(fix.accuracy)||fix.accuracy>5000||Date.now()-fix.at>60000)throw Error('No recent usable location.');
        var r=await action('fix',{p_lat:fix.lat,p_lng:fix.lng,p_accuracy_m:fix.accuracy,p_fix_at:new Date(fix.at).toISOString(),p_epoch:epoch});
        if(g!==generation||memo.ending||!wanted)return;
        if(!r||r.shared!==true)throw Error('Location sharing could not be confirmed.');
        lastFix=fix;mode='live';notice='Location shared at '+textTime(r.observed_at)+'.';update();
      }catch(e){
        if(g!==generation||memo.ending)return;
        mode='paused';lastFix=null;notice=e?.code===1?'Location is blocked in Chrome. Allow it, then tap Resume sharing. Your shift is still on.':'No current location could be shared. The map will hide an old fix when it expires.';
        if(e?.code===1){wanted=false;stopForHidden(true);}else update();
      }finally{if(g===generation&&wanted&&!memo.ending&&visible()&&online())waitID=setTimeout(function(){tick(g);},60000);}
    })();
  }
  function resume(){
    if(!wanted||!visible()||!online()||memo.ending||!state.active||!state.on_this_phone)return;
    cancelLocal();var g=generation;mode='checking';notice='Checking this phone’s location…';update();
    serial(async function(){
      if(g!==generation||!wanted||!visible()||!online()||memo.ending)return;
      try{var r=await action('resume',{p_epoch:epoch});epoch=r.epoch;if(g===generation)tick(g);}
      catch(_e){if(g===generation){try{await readStatus();}catch(_err){}notice='Could not resume sharing. Check shift status, then try Resume sharing.';mode='paused';update();}}
    });
  }
  async function startShift(){
    if(busy||!field()||!online()||state.active||memo.ending)return;
    if(!root.confirm('Start this team’s shift and share its latest location with Head Manager, Office and Factory Manager while Signage is open? End shift stops sharing.'))return;
    busy=true;notice='Starting shift…';update();
    try{
      if(!memo.token){memo={token:crypto.randomUUID()};persist();}
      var r=await serial(function(){return action('start');});
      if(!r?.active||!r.on_this_phone)throw Error('Shift start was not confirmed.');
      state=r;epoch=r.epoch;wanted=true;notice='Shift started.';resume();
    }catch(e){notice=(e.message||'Could not start shift.')+' Refresh shift status before retrying.';}
    finally{busy=false;update();}
  }
  async function endShift(quiet){
    if(busy||!memo.token||(!state.on_this_phone&&!memo.ending))return;
    if(!quiet&&!root.confirm('End this team’s shift and stop sharing its location?'))return;
    wanted=false;cancelLocal();memo.ending=true;persist();
    notice='Location has stopped on this phone. Confirming End shift…';update();
    if(!online()){notice='Location stopped on this phone. End shift will sync when you reconnect here; the last map pin expires within 3 minutes.';update();return;}
    busy=true;update();
    try{
      var r=await serial(function(){return action('end');});
      if(r?.active!==false)throw Error('End shift was not confirmed.');
      state={active:false};epoch=null;memo={};persist();mode='off';notice='Shift ended. Location sharing is off.';
    }catch(e){notice='Location stopped on this phone. End shift is not confirmed; check the connection and retry End shift.';}
    finally{busy=false;update();}
  }
  function boot(){
    me=A.getMe();if(!field()||banner)return;
    key='signage.shift.'+me.email+':'+me.team;
    try{var raw=JSON.parse(localStorage.getItem(key)||'{}');memo=typeof raw?.token==='string'?{token:raw.token,ending:!!raw.ending}:{};}catch(_e){memo={};}
    banner=h('aside',{class:'shift-strip',hidden:'',role:'status'});A.view.before(banner);
    if(memo.ending)void endShift(true);else if(online())void syncStatus().catch(function(){});
    document.addEventListener('visibilitychange',function(){if(!visible())stopForHidden();else if(memo.ending)void endShift(true);else if(wanted)resume();});
    root.addEventListener('pagehide',stopForHidden);
    root.addEventListener('offline',function(){cancelLocal();notice=memo.ending?'End shift will sync on reconnect.':'Offline. No location is being shared from this phone.';update();});
    root.addEventListener('online',function(){if(memo.ending)void endShift(true);else void syncStatus().then(function(){if(wanted)resume();}).catch(function(){});});
  }

  function mapOrder(stops,origin){return new Promise(function(resolve,reject){
    var w;try{w=new Worker('route-order.js?v=shift-route-2');}catch(e){reject(e);return;}
    var timeout=setTimeout(function(){w.terminate();reject(Error('Route sorting took too long.'));},15000);
    w.onmessage=function(e){clearTimeout(timeout);w.terminate();if(e.data.error)reject(Error('Could not sort the route.'));else resolve(e.data);};
    w.onerror=function(){clearTimeout(timeout);w.terminate();reject(Error('Could not sort the route.'));};
    w.postMessage({stops:stops,origin:origin});
  });}
  function showTeam(){
    if(!field())return;
    A.clear();var panel=h('section',{class:'card2 shift-card'}), status=h('p',{role:'status'}), detail=h('p',{class:'note'}), controls=h('div');
    var route=h('section',{class:'card2 shift-card'},h('h3',{text:'Assigned route'})), routeMsg=h('p',{class:'note',role:'status'}),list=h('div');
    panel.append(h('h3',{text:'Shift and location'}),h('p',{class:'note',text:'Head Manager, Office and Factory Manager can see this team’s most recent location while you share it. No trail is kept. Switching to Maps or locking the phone can pause updates.'}),status,detail,controls);
    A.view.append(h('h2',{text:'My shift and route'}),panel,route,A.backBtn());
    var routeRefresh=A.btn('Refresh assigned route',loadRoute,'small grey');route.append(routeRefresh,routeMsg,list);
    function draw(){
      if(!panel.isConnected)return;
      status.textContent=memo.ending?'End shift not yet synced':state.active?(state.on_this_phone?'On shift':'On shift on another phone'):'Off shift';
      if(state.active&&state.started_at)status.textContent+=' · started '+textTime(state.started_at);
      detail.textContent=notice||(state.active?'Location sharing is paused unless you resume on this phone.':'No location is being collected by this screen.');
      controls.replaceChildren();
      function button(label,fn,cls){var b=A.btn(label,fn,cls);b.disabled=busy;controls.appendChild(b);}
      if(memo.ending)button('Retry End shift',function(){void endShift(true);},'small');
      else if(!state.active)button('Start shift',startShift,'small');
      else if(state.on_this_phone){
        if(mode==='live'||mode==='checking')button('Pause sharing',function(){wanted=false;stopForHidden(true);notice='Location sharing paused. The shift is still on.';update();},'small grey');
        else button('Resume sharing',function(){wanted=true;resume();},'small');
        button('End shift',function(){void endShift(false);},'small grey');
      }
      else if(state.can_end_inactive)button('End inactive shift',async function(){
        if(!online()||!root.confirm('End the shift that has been inactive on the other phone for at least 15 minutes?'))return;
        busy=true;update();
        try{var r=await serial(function(){return action('end_expired');});if(r?.active!==false)throw Error('End not confirmed.');memo={};persist();state={active:false};epoch=null;mode='off';notice='Inactive shift ended.';}
        catch(e){notice=e.message||'Could not close the other shift. Check the original phone.';}
        finally{busy=false;update();}
      },'small grey');
      button('Refresh shift status',function(){void syncStatus().catch(function(e){notice=e.message;update();});},'small grey');
    }
    var orderedWithFix=false, seq=0;
    viewChanged=function(){draw();if(lastFix&&!orderedWithFix&&!routeRefresh.disabled&&panel.isConnected){orderedWithFix=true;void loadRoute();}};
    draw();
    async function loadRoute(){
      if(!online()){routeMsg.textContent='Offline. Reconnect to check current assignments. Any stops shown are from the last route preview.';return;}
      var i=++seq;routeRefresh.disabled=true;routeMsg.textContent='Reading current assignments…';
      try{
        var data=await rpc('signage_route_stops',{});
        if(!data||data.team!==me.team||!Array.isArray(data.stops)||data.truncated)throw Error(data?.truncated?'Too many assigned stops to show safely. Ask Office to split the work.':'This route could not be verified.');
        var fresh=lastFix&&Date.now()-lastFix.at<180000?lastFix:null, sorted=await mapOrder(data.stops,fresh);
        if(i!==seq||!route.isConnected)return;
        list.replaceChildren();
        routeMsg.textContent=(sorted.ordered.length+sorted.missing.length).toLocaleString('en-US')+' assigned stops. '+(sorted.hasOrigin?'Priority first, then nearest next from your last shared fix by straight-line distance.':'Priority first. Start or resume sharing for nearest-first ordering.')+' '+(sorted.missing.length?sorted.missing.length+' without map coordinates.':'');
        if(sorted.hasOrigin)orderedWithFix=true;
        var rows=sorted.stops, count=0;
        function appendPage(){more.remove();rows.slice(count,count+30).forEach(function(stop){
          count++;var title=stop.kind==='install'?(stop.cm_no+' · '+stop.objectid):stop.objectid;
          var toWork=stop.kind==='install'?'#install/'+encodeURIComponent(stop.work_id):'#survey/'+encodeURIComponent(stop.work_id);
          var url=TeamRouteOrder.navigation(stop), card=h('div',{class:'card2 shift-stop'},h('b',{text:String(count)+'. '+title}),stop.priority?h('span',{class:'badge',text:'Priority'}):null,
            h('p',{class:'note',text:stop.zone?'Zone '+stop.zone:''}),h('a',{href:toWork,text:'Open work'}));
          if(url)card.appendChild(h('a',{href:url,target:'_blank',rel:'noopener noreferrer',class:'shift-nav',text:'Navigate'}));
          else card.appendChild(h('p',{class:'note',text:'No usable coordinates. Navigation unavailable.'}));
          list.appendChild(card);
        });if(count<rows.length)list.appendChild(more);}
        var more=A.btn('Show next 30 stops',appendPage,'small grey');appendPage();
      }catch(e){if(i===seq&&route.isConnected)routeMsg.textContent=(e.message||'Could not load the route.')+(list.children.length?' Any stops shown are from the last route preview.':'');}
      finally{if(i===seq&&route.isConnected){routeRefresh.disabled=false;viewChanged();}}
    }
    loadRoute();
  }

  function showManager(){
    if(!A.pages.canSee('team_locations'))return;
    A.clear();var panel=h('section',{class:'card2 shift-card'}),msg=h('p',{class:'note',role:'status'}),mapArea=h('div',{class:'map shift-map','aria-label':'Team locations and numbered route stops'}),summary=h('div'), mapLegend=h('p',{class:'note',role:'status'}), routePins=null, mapPageKey='';
    var ops=h('section',{class:'card2 shift-card'},h('h3',{text:'Assigned team route'})),picker=h('select',{'aria-label':'Team route'},h('option',{value:'',text:'Choose a team'})),filter=h('input',{type:'search',placeholder:'Find OBJECTID or CM number','aria-label':'Find route stop'}),priorityMsg=h('p',{class:'note',role:'status'}),results=h('div');
    var auto=h('input',{type:'checkbox',checked:''}),liveTimer=null,expiryTimer=null,map=null,pins=null,rows=[],round=0,pending=false,loadedOnce=false,routeSeq=0;
    var refresh=A.btn('Refresh team locations',loadMap,'small grey');
    var routeRefresh=A.btn('Refresh team route',readTeam,'small grey'), routeOrigin=h('p',{class:'note'}), routeTitle=h('p',{class:'note'});
    routeRefresh.disabled=true;
    panel.append(h('h3',{text:'Team locations'}),h('p',{class:'note',text:'Latest shared fixes, not a movement history. A hidden tab, locked phone or loss of signal can leave a team without a pin.'}),refresh,h('label',{class:'shift-auto'},auto,h('span',{text:'Refresh each minute while this map is open'})),msg,mapArea,mapLegend,h('details',{},h('summary',{text:'All team location statuses'}),summary));
    var tools=h('section',{class:'card2 shift-card'},h('h3',{text:'Choose team route'}),picker,routeRefresh,filter);
    ops.append(routeTitle,routeOrigin,priorityMsg,results);A.view.append(h('h2',{text:'Teams and routes'}),tools,panel,ops,A.backBtn());
    if(root.L){map=L.map(mapArea,{preferCanvas:true,scrollWheelZoom:false}).setView([25.28,51.50],10);L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map);pins=L.layerGroup().addTo(map);routePins=L.layerGroup().addTo(map);}else mapArea.hidden=true;
    var observer=new MutationObserver(function(){if(!panel.isConnected){observer.disconnect();clearTimeout(liveTimer);clearTimeout(expiryTimer);if(map)map.remove();document.removeEventListener('visibilitychange',onVisibility);}});observer.observe(A.view,{childList:true});
    function onVisibility(){if(visible()&&auto.checked)loadMap();else clearTimeout(liveTimer);}document.addEventListener('visibilitychange',onVisibility);
    auto.onchange=function(){clearTimeout(liveTimer);if(auto.checked&&visible())loadMap();};
    function paint(){
      if(!panel.isConnected)return;
      clearTimeout(expiryTimer);if(pins)pins.clearLayers();summary.replaceChildren();var pts=[], closest=Infinity, now=performance.now();
      rows.forEach(function(x){
        var fresh=x.active&&x.validBefore>now&&TeamRouteOrder.usable(x), line=fresh?'Last location: '+textTime(x.fix_at)+' · about '+Math.round(x.accuracy_m)+' m accuracy':x.active?'On shift · no recent shared location':'Off shift';
        if(fresh){closest=Math.min(closest,x.validBefore);pts.push([x.lat,x.lng]);if(pins)L.circleMarker([x.lat,x.lng],{radius:9,color:'#fff',weight:2,fillColor:x.kind==='install'?'#04786a':'#1463ae',fillOpacity:1}).bindTooltip(h('span',{text:x.name+' · '+line})).addTo(pins);}
        summary.appendChild(h('div',{class:'shift-team-row'},h('b',{text:x.name+' ('+x.team+')'}),h('p',{class:'note',text:line}),A.btn('View route',function(){picker.value=x.team;picker.onchange();tools.scrollIntoView({block:'start'});},'small grey')));
      });
      if(map&&!loadedOnce&&pts.length){map.fitBounds(pts,{maxZoom:14,padding:[24,24],animate:false});loadedOnce=true;}
      if(closest<Infinity)expiryTimer=setTimeout(paint,Math.max(10,closest-performance.now()+25));
      updateOrder();
    }
    async function loadMap(){
      if(pending||!panel.isConnected)return;clearTimeout(liveTimer);pending=true;refresh.disabled=true;var n=++round,began=performance.now();
      try{
        var data=await rpc('signage_shift_map',{});if(!Array.isArray(data))throw Error('Location list could not be verified.');if(n!==round||!panel.isConnected)return;
        rows=data.map(function(x){return Object.assign({},x,{validBefore:began+Math.max(0,Math.min(180,x.expires_in_s||0))*1000});});
        msg.textContent='Last checked '+textTime(Date.now())+'.';var previous=picker.value;
        picker.replaceChildren(h('option',{value:'',text:'Choose a team'}));rows.forEach(function(x){picker.appendChild(h('option',{value:x.team,text:x.name+' ('+x.team+')'}));});if(rows.some(function(x){return x.team===previous;}))picker.value=previous;else if(previous){readTeam();priorityMsg.textContent='That team is no longer available.';}
        paint();
      }catch(e){if(panel.isConnected){msg.textContent=e.message||'Could not refresh team locations.';paint();}}
      finally{pending=false;if(panel.isConnected){refresh.disabled=false;if(auto.checked&&visible())liveTimer=setTimeout(loadMap,60000);}}
    }
    var stops=null, sorted=null, routeInfo=null, originKey=null, orderSeq=0, enabled=true;
    function currentOrigin(){return rows.find(function(x){return x.team===picker.value&&x.active&&x.validBefore>performance.now()&&TeamRouteOrder.usable(x);})||null;}
    async function updateOrder(){
      if(!ops.isConnected||!stops)return;
      var origin=currentOrigin(), key=origin?JSON.stringify([origin.fix_at,origin.lat,origin.lng]):'none';
      if(key===originKey)return;originKey=key;
      var n=++orderSeq, read=routeSeq;sorted=null;results.replaceChildren();clearRoutePins();
      routeOrigin.textContent=origin?'Priority first, then nearest next from the team’s last shared fix at '+textTime(origin.fix_at)+' (straight-line distance).':'No recent shared location. Priority first, then Object ID within each group. No distance order until the team shares a fix.';
      priorityMsg.textContent='Ordering assigned stops…';
      try{
        var result=await mapOrder(stops,origin?{lat:origin.lat,lng:origin.lng}:null);
        if(n!==orderSeq||read!==routeSeq||!ops.isConnected)return;
        if(origin&&origin.validBefore<=performance.now()){originKey=null;return updateOrder();}
        sorted=result.stops;showStops();
      }catch(e){if(n===orderSeq&&read===routeSeq&&ops.isConnected){originKey=null;priorityMsg.textContent=e.message||'Could not order the route.';}}
    }
    async function readTeam(){
      var code=picker.value,i=++routeSeq;orderSeq++;stops=sorted=routeInfo=originKey=null;results.replaceChildren();clearRoutePins();routeTitle.textContent='';routeOrigin.textContent='';
      enabled=true;routeRefresh.disabled=true;priorityMsg.textContent=code?'Reading current assignments…':'';if(!code){filter.value='';return;}
      try{
        var d=await rpc('signage_route_stops',{p_team:code});if(i!==routeSeq||!ops.isConnected)return;
        if(d?.team!==code||!Array.isArray(d.stops))throw Error('Could not verify the assigned route.');
        if(d.truncated)throw Error('This team has more than 5,000 stops. Split the assignments before viewing the route.');
        stops=d.stops;routeInfo={code:code,at:Date.now()};await updateOrder();
      }catch(e){if(i===routeSeq&&ops.isConnected)priorityMsg.textContent=(e.message||'Could not read this route.')+' Try Refresh team route.';}
      finally{if(i===routeSeq&&ops.isConnected)routeRefresh.disabled=false;}
    }
    function clearRoutePins(){if(routePins)routePins.clearLayers();mapLegend.textContent='';}
    function drawRoutePins(page,current,pageIndex){
      clearRoutePins();var hasCoords=0,groups=new Map();
      page.forEach(function(x){if(!TeamRouteOrder.usable(x.w))return;hasCoords++;
        var w=x.w,k=JSON.stringify([w.lat,w.lng]);if(!groups.has(k))groups.set(k,{lat:w.lat,lng:w.lng,items:[]});groups.get(k).items.push(x);
      });
      if(!map){mapLegend.textContent='Map unavailable. The ordered route is below.';return;}
      var pts=[];groups.forEach(function(g){
        var nums=g.items.map(function(x){return x.n;}),label=nums.length===1?String(nums[0]):nums[0]+' +'+(nums.length-1), pos=[g.lat,g.lng];
        var icon=L.divIcon({className:'shift-route-marker',html:h('span',{class:'shift-route-bubble'+(g.items.some(function(x){return x.w.priority;})?' priority':''),text:label}),iconSize:[42,32],iconAnchor:[21,16]});
        L.marker(pos,{icon:icon,title:'Route '+(nums.length===1?'stop ':'stops ')+nums.join(', '),zIndexOffset:300}).bindTooltip(h('span',{text:'Stops '+nums.join(', ')})).addTo(routePins);pts.push(pos);
      });
      mapLegend.textContent=current+' · '+hasCoords+' of '+page.length+' listed stops on the map. '+(hasCoords?'Numbered pins match the list. Orange includes priority; unnumbered dots are teams.':'Only stops with usable coordinates can be pinned.')+(hasCoords>groups.size?' Shared coordinates use one pin.':'');
      var k=JSON.stringify([current,pageIndex,Array.from(groups.keys())]);
      if(pts.length&&k!==mapPageKey){mapPageKey=k;map.fitBounds(pts,{maxZoom:17,padding:[32,32],animate:false});}
    }
    var routePageIndex=0, searchValue='';
    function showStops(){
      if(!sorted||!routeInfo)return;
      var q=filter.value.trim().toLowerCase(), current=routeInfo.code;
      if(searchValue!==q){searchValue=q;routePageIndex=0;}
      var found=sorted.map(function(w,j){return {w:w,n:j+1};}).filter(function(x){return !q||[x.w.objectid,x.w.cm_no].some(function(v){return String(v||'').toLowerCase().includes(q);});});
      results.replaceChildren();routeTitle.textContent=current+' · '+sorted.length.toLocaleString('en-US')+' assigned '+(sorted.length===1?'stop':'stops')+' · checked '+textTime(routeInfo.at)+'.';
      priorityMsg.textContent=q?found.length.toLocaleString('en-US')+' matching stops. Route numbers are unchanged.':sorted.length?'':'No assignments currently need a field visit for this team.';
      routePageIndex=Math.min(routePageIndex,Math.max(0,Math.ceil(found.length/30)-1));
      var start=routePageIndex*30, page=found.slice(start,start+30);
      drawRoutePins(page,current,routePageIndex);
      if(found.length>30){var nav=h('div',{class:'shift-route-pages'},h('span',{text:'Showing '+(start+1)+'–'+(start+page.length)+' of '+found.length.toLocaleString('en-US')+' stops on the map and list.'}));
        var back=A.btn('Previous 30',function(){routePageIndex--;showStops();},'small grey'),next=A.btn('Next 30',function(){routePageIndex++;showStops();},'small grey');
        back.disabled=start===0;next.disabled=start+30>=found.length;nav.append(back,next);results.appendChild(nav);}
      page.forEach(function(x){
          var w=x.w,label=w.kind==='install'?w.cm_no+' · '+w.objectid:w.objectid;
          var button=A.btn(w.priority?'Clear priority':'Set priority',async function(){
            if(!enabled||!ops.isConnected||picker.value!==current||!root.confirm((w.priority?'Clear priority for ':'Set priority for ')+label+' on '+current+'?'))return;
            enabled=false;button.disabled=true;
            try{
              var r=await rpc('signage_route_priority',{p_kind:w.kind,p_work_id:w.work_id,p_team:current,p_expected:w.priority,p_priority:!w.priority});
              if(r?.work_id!==w.work_id||r.team!==current||r.priority!==!w.priority)throw Error('Priority change could not be confirmed.');
              if(picker.value===current&&ops.isConnected){await readTeam();if(picker.value===current)priorityMsg.textContent=(r.priority?'Priority set for ':'Priority cleared for ')+label+'. '+priorityMsg.textContent;}
            }catch(e){if(picker.value===current&&ops.isConnected){priorityMsg.textContent=e.message||'Priority change could not be confirmed.';button.disabled=false;enabled=true;}}
          },'small grey');
          results.appendChild(h('div',{class:'card2 shift-stop'},h('b',{text:x.n+'. '+label}),w.priority?h('span',{class:'badge',text:'Priority'}):null,
            h('p',{class:'note',text:(w.zone?'Zone '+w.zone+' · ':'')+(TeamRouteOrder.usable(w)?'Coordinates available':'No usable coordinates')}),button));
      });
    }
    picker.onchange=function(){filter.value='';routePageIndex=0;mapPageKey='';readTeam();};filter.oninput=showStops;loadMap();
  }
  A.teamShifts={boot:boot};
  A.routes.push({hash:'#team-shift',page:'team_shift',fn:showTeam});
  A.routes.push({hash:'#team-locations',page:'team_locations',fn:showManager});
})(window);
