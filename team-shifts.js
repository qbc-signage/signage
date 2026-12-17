/* First-party shift controls. No off-shift fixes; no position persistence in browser storage. */
(function(root){
  'use strict';
  var A=root.App,h=A.h,db=A.db,T=root.SignageLanguage.t;
  var me, key, memo={}, state={}, wanted=false, mode='off', lastFix=null, waitID=null, generation=0, epoch=null;
  var control=Promise.resolve(), notice='', busy=false, banner=null, homePanel=null, cachedRoute=null, viewChanged=function(){};
  var visible=function(){return document.visibilityState==='visible';};
  var online=function(){return navigator.onLine!==false;};
  var field=function(){return me&&(me.role==='survey'||me.role==='install')&&A.pages.canSee(me.role);};
  function serial(fn){var p=control.then(fn,fn);control=p.catch(function(){});return p;}
  function rpc(name,args){return db.rpc(name,args).then(function(r){if(r.error)throw r.error;return r.data;});}
  function action(name,extra){return rpc('signage_shift',Object.assign({p_action:name,p_token:memo.token||null},extra||{}));}
  function persist(){try{if(memo.token)localStorage.setItem(key,JSON.stringify(memo));else localStorage.removeItem(key);}catch(_e){/* session memory only */}}
  function textTime(v){return v?new Intl.DateTimeFormat(root.SignageLanguage.locale(),{timeZone:'Asia/Qatar',numberingSystem:'latn',hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(v))+' '+T('Qatar'):'';}
  function update(){
    if(field()&&banner){banner.hidden=!!homePanel?.isConnected||(!state.active&&!memo.ending);
      banner.replaceChildren(h('span',{text:memo.ending?window.SignageLanguage.t("Shift end not yet synced"):mode==='live'?window.SignageLanguage.t("On shift · location sharing"):state.active?window.SignageLanguage.t("On shift · location paused"):''}),h('a',{href:'#team-shift',text:window.SignageLanguage.t("Shift status")}));}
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
        if(!r||r.shared!==true)throw Error(T('Location sharing could not be confirmed.'));
        lastFix=fix;mode='live';notice=T('Location shared at {1}.',textTime(r.observed_at));update();
      }catch(e){
        if(g!==generation||memo.ending)return;
        mode='paused';lastFix=null;notice=e?.code===1?T('Location is blocked in Chrome. Allow it, then tap Resume sharing. Your shift is still on.'):T('No current location could be shared. The map will hide an old fix when it expires.');
        if(e?.code===1){wanted=false;stopForHidden(true);}else update();
      }finally{if(g===generation&&wanted&&!memo.ending&&visible()&&online())waitID=setTimeout(function(){tick(g);},60000);}
    })();
  }
  function resume(){
    if(!wanted||!visible()||!online()||memo.ending||!state.active||!state.on_this_phone)return;
    cancelLocal();var g=generation;mode='checking';notice=T('Checking this phone’s location…');update();
    serial(async function(){
      if(g!==generation||!wanted||!visible()||!online()||memo.ending)return;
      try{var r=await action('resume',{p_epoch:epoch});epoch=r.epoch;if(g===generation)tick(g);}
      catch(_e){if(g===generation){try{await readStatus();}catch(_err){}notice=T('Could not resume sharing. Check shift status, then try Resume sharing.');mode='paused';update();}}
    });
  }
  async function startShift(){
    if(busy||!field()||!online()||state.active||memo.ending)return;
    if(!root.confirm(window.SignageLanguage.t("Start this team’s shift and share its latest location with Head Manager, Office and Factory Manager while Signage is open? End shift stops sharing.")))return;
    busy=true;notice=T('Starting shift…');update();
    try{
      if(!memo.token){memo={token:crypto.randomUUID()};persist();}
      var r=await serial(function(){return action('start');});
      if(!r?.active||!r.on_this_phone)throw Error('Shift start was not confirmed.');
      state=r;epoch=r.epoch;wanted=true;notice=T('Shift started.');resume();
    }catch(e){notice=(e.message||T('Could not start shift.'))+' Refresh shift status before retrying.';}
    finally{busy=false;update();}
  }
  async function endShift(quiet){
    if(busy||!memo.token||(!state.on_this_phone&&!memo.ending))return;
    if(!quiet&&!root.confirm(window.SignageLanguage.t("End this team’s shift and stop sharing its location?")))return;
    wanted=false;cancelLocal();memo.ending=true;persist();
    notice=T('Location has stopped on this phone. Confirming End shift…');update();
    if(!online()){notice=T('Location stopped on this phone. End shift will sync when you reconnect here; the last map pin expires within 3 minutes.');update();return;}
    busy=true;update();
    try{
      var r=await serial(function(){return action('end');});
      if(r?.active!==false)throw Error('End shift was not confirmed.');
      state={active:false};epoch=null;memo={};persist();mode='off';notice=T('Shift ended. Location sharing is off.');
    }catch(e){notice=T('Location stopped on this phone. End shift is not confirmed; check the connection and retry End shift.');}
    finally{busy=false;update();}
  }
  function boot(){
    me=A.getMe();if(!field()||banner)return;
    key='signage.shift.'+me.email+':'+me.team;
    try{var raw=JSON.parse(localStorage.getItem(key)||'{}');memo=typeof raw?.token==='string'?{token:raw.token,ending:!!raw.ending}:{};}catch(_e){memo={};}
    banner=h('aside',{class:'shift-strip',hidden:'',role:'status'});A.view.before(banner);
    if(memo.ending)void endShift(true);else if(online())void syncStatus().catch(function(){notice='Shift status could not be verified. Use Refresh shift status.';update();});
    document.addEventListener('visibilitychange',function(){if(!visible())stopForHidden();else if(memo.ending)void endShift(true);else if(wanted)resume();});
    root.addEventListener('pagehide',stopForHidden);
    root.addEventListener('offline',function(){cancelLocal();notice=memo.ending?T('End shift will sync on reconnect.'):T('Offline. No location is being shared from this phone.');update();});
    root.addEventListener('online',function(){if(memo.ending)void endShift(true);else void syncStatus().then(function(){if(wanted)resume();}).catch(function(){});});
  }

  // Use the same versioned URL which index.html and the service worker precache.
  var routeScript=Array.from(document.scripts).find(function(s){return s.src && /\/route-order\.js$/.test(new URL(s.src).pathname);});
  var routeWorkerURL=routeScript?routeScript.src:new URL('route-order.js',document.baseURI).href;
  function mapOrder(stops,origin){return new Promise(function(resolve,reject){
    var w;try{w=new Worker(routeWorkerURL);}catch(e){reject(e);return;}
    var timeout=setTimeout(function(){w.terminate();reject(Error('Route sorting took too long.'));},15000);
    w.onmessage=function(e){clearTimeout(timeout);w.terminate();if(e.data.error)reject(Error('Could not sort the route.'));else resolve(e.data);};
    w.onerror=function(){clearTimeout(timeout);w.terminate();reject(Error('Could not sort the route.'));};
    w.postMessage({stops:stops,origin:origin});
  });}
  function pinLabel(n,priority,count){return (priority?T('P{1}',n):String(n))+(count>1?' +'+(count-1):'');}
  function pinName(n,priority){return priority?T('Priority stop {1}',n):T('Route stop {1}',n);}
  function workHref(stop){return (stop.kind==='install'?'#install/':'#survey/')+encodeURIComponent(stop.work_id);}
  function mountHome(dash,outbox){
    if(!field())return false;
    var panel=h('section',{class:'card2 shift-card team-home-shift'}), status=h('p',{role:'status',class:'team-shift-state'}), detail=h('p',{class:'note'}), controls=h('div',{class:'team-shift-actions'});
    var route=h('section',{class:'card2 shift-card team-home-route'}), routeMsg=h('p',{class:'note',role:'status'}), list=h('div',{class:'team-route-list'}), mapArea=h('div',{class:'map shift-map team-home-map','aria-label':window.SignageLanguage.t("Map of your numbered route stops")}),mapNote=h('p',{class:'note'});
    var queueLink=h('a',{class:'team-queue-link',href:me.role==='survey'?'#survey':'#install',text:me.role==='survey'?window.SignageLanguage.t("To survey"):window.SignageLanguage.t("My jobs")});
    var routeRefresh=A.btn(window.SignageLanguage.t("Refresh route"),loadRoute,'small grey');
    panel.append(h('h3',{text:window.SignageLanguage.t("Shift")}),status,controls,detail,h('details',{class:'team-share-info'},h('summary',{text:window.SignageLanguage.t("How location sharing works")}),h('p',{class:'note',text:window.SignageLanguage.t("Head Manager, Office and Factory Manager can see your latest shared fix. No trail is kept. Switching to Maps or locking this phone can pause updates.")})));
    route.append(h('div',{class:'team-route-header'},h('h3',{text:window.SignageLanguage.t("Your route")}),queueLink),routeRefresh,routeMsg,mapArea,mapNote,list);
    outbox.before(panel);outbox.after(route);homePanel=panel;
    var map=null,pins=null,mapKey='';
    if(root.L){
      map=L.map(mapArea,{scrollWheelZoom:false,preferCanvas:true}).setView([25.28,51.50],10);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map);
      pins=L.layerGroup().addTo(map);
    }else {mapArea.hidden=true;mapNote.textContent=window.SignageLanguage.t("Map unavailable. Your stops can still be opened below.");}
    var observer=new MutationObserver(function(){if(!panel.isConnected){observer.disconnect();if(map)map.remove();window.removeEventListener('online',reconnect);if(homePanel===panel){homePanel=null;viewChanged=function(){};update();}}});observer.observe(A.view,{childList:true});
    function reconnect(){if(panel.isConnected)loadRoute();}window.addEventListener('online',reconnect);
    function draw(){
      if(!panel.isConnected)return;
      status.textContent=memo.ending?window.SignageLanguage.t("End shift not yet synced"):state.active?(state.on_this_phone?window.SignageLanguage.t("On shift"):window.SignageLanguage.t("On shift on another phone")):state.active===false?window.SignageLanguage.t("Off shift"):notice?window.SignageLanguage.t("Shift status not verified"):window.SignageLanguage.t("Checking shift status…");
      if(!online()&&typeof state.active!=='boolean'&&!memo.ending)status.textContent=window.SignageLanguage.t("Offline · shift status not verified");
      if(state.active&&state.started_at)status.textContent+=' · '+T('Started at {1}',textTime(state.started_at));
      detail.textContent=notice||(state.active?window.SignageLanguage.t("Location sharing is paused unless you resume on this phone."):window.SignageLanguage.t("No location is shared until you start a shift."));
      controls.replaceChildren();
      function button(label,fn,cls){var b=A.btn(T(label),fn,cls);b.disabled=busy||(!online()&&label!=='End shift'&&label!=='Retry End shift'&&label!=='Pause sharing');controls.appendChild(b);}
      if(memo.ending)button('Retry End shift',function(){void endShift(true);},'small');
      else if(state.active===false)button('Start shift',startShift,'small');
      else if(state.on_this_phone){
        if(mode==='live'||mode==='checking')button('Pause sharing',function(){wanted=false;stopForHidden(true);notice=T('Location sharing paused. The shift is still on.');update();},'small grey');
        else button('Resume sharing',function(){wanted=true;resume();},'small');
        button('End shift',function(){void endShift(false);},'small team-end');
      }
      else if(state.can_end_inactive)button('End inactive shift',async function(){
        if(!online()||!root.confirm(window.SignageLanguage.t("End the shift that has been inactive on the other phone for at least 15 minutes?")))return;
        busy=true;update();
        try{var r=await serial(function(){return action('end_expired');});if(r?.active!==false)throw Error('End not confirmed.');memo={};persist();state={active:false};epoch=null;mode='off';notice=T('Inactive shift ended.');}
        catch(e){notice=e.message||T('Could not close the other shift. Check the original phone.');}
        finally{busy=false;update();}
      },'small grey');
      button('Refresh shift status',function(){void syncStatus().catch(function(e){notice=e.message;update();});},'small grey');
    }
    var localStops=null, sorted=null, shownFix=null, refreshSerial=0, sortSerial=0, page=0, loading=false, sorting=false, freshness='';
    function freshFixForRoute(){return lastFix&&Date.now()-lastFix.at<180000?lastFix:null;}
    function setRouteMsg(){
      var total=sorted?sorted.stops.length:0;
      if(!online()){routeMsg.textContent=sorted?window.SignageLanguage.t("Offline. Showing the last route on this phone."):window.SignageLanguage.t("Offline. Connect to load this team’s route.");return;}
      if(freshness){routeMsg.textContent=freshness;return;}
      if(!sorted){routeMsg.textContent=window.SignageLanguage.t("Reading assigned stops…");return;}
      var number=total.toLocaleString('en-US'); routeMsg.textContent=T(total===1?'{1} assigned stop.':'{1} assigned stops.',number)+' '+(shownFix?T('Priority first, then nearest next from your shared fix at {1} (straight-line distance).',textTime(shownFix.at)):T(sorted.anchor==='priority'?'No recent shared location. Start at the first mapped priority stop, then take the nearest next stop (straight-line distance).':'No recent shared location or mapped priority stop to start from. Stops are ordered by priority, then Object ID.'))+(sorted.missing.length?' '+T('{1} without map coordinates.',sorted.missing.length):'');
    }
    viewChanged=function(){
      draw();if(!panel.isConnected)return;
      setRouteMsg();
      var wantedFix=freshFixForRoute();
      if(localStops&&!loading&&!sorting&&((wantedFix&&!shownFix)||(!wantedFix&&shownFix)))void sortStops(wantedFix);
    };
    function renderRoute(){
      if(!panel.isConnected||!sorted)return;
      list.replaceChildren();
      page=Math.max(0,Math.min(page,Math.ceil(sorted.stops.length/30)-1));
      var from=page*30, group=sorted.stops.slice(from,from+30), points=[], entries=new Map(), mapCount=0;
      if(pins)pins.clearLayers();
      if(sorted.stops.length>30){
        var prev=A.btn(window.SignageLanguage.t("Previous 30"),function(){page--;renderRoute();},'small grey'),next=A.btn(window.SignageLanguage.t("Next 30"),function(){page++;renderRoute();},'small grey');
        prev.disabled=from===0;next.disabled=from+group.length>=sorted.stops.length;
        list.appendChild(h('div',{class:'shift-route-pages'},h('span',{text:window.SignageLanguage.t("Showing {1}–{2} of {3} stops",(from+1),(from+group.length),(sorted.stops.length.toLocaleString('en-US')))}),prev,next));
      }
      group.forEach(function(stop,i){
        var n=from+i+1, url=TeamRouteOrder.navigation(stop), title=String(n)+'. '+stop.objectid, href=workHref(stop);
        var item=h('div',{class:'card2 shift-stop team-home-stop'},h('a',{href:href,class:'team-stop-open'},h('b',{text:title}),h('span',{'aria-hidden':'true',text:'›'})),
          stop.priority?h('span',{class:'badge',text:window.SignageLanguage.t("Priority")}):null,h('p',{class:'note',text:[stop.kind==='install'?stop.cm_no:null,stop.zone?T('Zone {1}',stop.zone):null].filter(Boolean).join(' · ')}));
        if(url){item.appendChild(h('a',{href:url,target:'_blank',rel:'noopener noreferrer',class:'shift-nav',text:window.SignageLanguage.t("Navigate")}));mapCount++;
          var k=JSON.stringify([stop.lat,stop.lng]);if(!entries.has(k))entries.set(k,{at:[stop.lat,stop.lng],rows:[]});entries.get(k).rows.push({n:n,stop:stop,href:href});}
        else item.appendChild(h('p',{class:'note',text:window.SignageLanguage.t("No usable coordinates. Tap the Object ID to open work.")}));
        list.appendChild(item);
      });
      if(map){
        entries.forEach(function(g){
          var nums=g.rows.map(function(x){return x.n;}), first=g.rows[0],label=pinLabel(first.n,first.stop.priority,nums.length), popup=h('div',{class:'team-pin-popup'});
          g.rows.forEach(function(x){popup.appendChild(h('a',{href:x.href,text:x.n+'. '+x.stop.objectid+(x.stop.kind==='install'?' · '+x.stop.cm_no:'')}));});
          var icon=L.divIcon({className:'shift-route-marker',html:h('span',{class:'shift-route-bubble'+(g.rows.some(function(x){return x.stop.priority;})?' priority':''),text:label}),iconSize:[nums.length>1?54:42,32],iconAnchor:[nums.length>1?27:21,16]});
          L.marker(g.at,{icon:icon,title:nums.length===1?pinName(first.n,first.stop.priority):T('Stops {1}',nums.join(', ')),alt:pinName(first.n,first.stop.priority)}).bindPopup(popup).addTo(pins);points.push(g.at);
        });
        var key=JSON.stringify(points);if(points.length&&key!==mapKey){mapKey=key;map.fitBounds(points,{maxZoom:17,padding:[28,28],animate:false});}
        mapNote.textContent=group.length?(window.SignageLanguage.t("{1} of {2} shown stops on the map. Tap an Object ID to open work; pins show the same stops.{3}",(mapCount),(group.length),(mapCount>entries.size?' Shared coordinates use one pin.':''))):window.SignageLanguage.t("No assigned stops to map.");
      }
      if(!group.length)list.appendChild(h('p',{class:'note',text:window.SignageLanguage.t("No assignments currently need a visit. Open the full queue to see your other work.")}));
      setRouteMsg();
    }
    async function sortStops(origin){
      if(!localStops)return;var n=++sortSerial;sorting=true;
      try{var result=await mapOrder(localStops,origin);if(n!==sortSerial||!panel.isConnected)return;
        if(!!origin!==!!freshFixForRoute()){sorting=false;void sortStops(freshFixForRoute());return;}
        shownFix=origin;sorted=result;renderRoute();
      }catch(_e){if(n===sortSerial&&panel.isConnected){freshness='Could not order the route. Refresh to retry.';setRouteMsg();}}
      finally{if(n===sortSerial)sorting=false;}
    }
    async function loadRoute(){
      if(!online()){setRouteMsg();return;}
      var i=++refreshSerial;loading=true;routeRefresh.disabled=true;freshness='Reading current assignments…';setRouteMsg();
      try{var d=await rpc('signage_route_stops',{});if(i!==refreshSerial||!panel.isConnected)return;
        if(d?.team!==me.team||d.kind!==me.role||!Array.isArray(d.stops)||d.stops.some(function(s){return s.kind!==me.role||typeof s.objectid!=='string'||typeof s.work_id!=='string';}))throw Error('This route could not be verified.');
        if(d.truncated)throw Error('Too many assigned stops to show safely. Ask Office to split the work.');
        localStops=d.stops;cachedRoute={key:key,stops:localStops};freshness='';await sortStops(freshFixForRoute());
      }catch(e){if(i===refreshSerial&&panel.isConnected){if(e?.code==='42501'||/active (account|field team).*required/i.test(e.message||'')){sortSerial++;sorting=false;cachedRoute=localStops=sorted=shownFix=null;if(pins)pins.clearLayers();list.replaceChildren();mapNote.textContent='';}freshness=(e.message||'Could not load the route.')+(sorted?' Showing the last route on this phone.':'');setRouteMsg();}}
      finally{if(i===refreshSerial&&panel.isConnected){loading=false;routeRefresh.disabled=false;}}
    }
    update();
    if(cachedRoute?.key===key){localStops=cachedRoute.stops;if(!online())void sortStops(null);}
    if(online())loadRoute();else setRouteMsg();
    return true;
  }

  function showManager(){
    if(!A.pages.canSee('team_locations'))return;
    A.clear();var panel=h('section',{class:'card2 shift-card'}),msg=h('p',{class:'note',role:'status'}),mapArea=h('div',{class:'map shift-map','aria-label':window.SignageLanguage.t("Team locations and numbered route stops")}),summary=h('div'), mapLegend=h('p',{class:'note',role:'status'}), routePins=null, mapPageKey='', mapFeedback=h('p',{class:'note',role:'status'});
    var ops=h('section',{class:'card2 shift-card'},h('h3',{text:window.SignageLanguage.t("Assigned team route")})),picker=h('select',{'aria-label':window.SignageLanguage.t("Team route")},h('option',{value:'',text:window.SignageLanguage.t("Choose a team")})),filter=h('input',{type:'search',placeholder:window.SignageLanguage.t("Find OBJECTID or CM number"),'aria-label':window.SignageLanguage.t("Find route stop")}),priorityMsg=h('p',{class:'note',role:'status'}),results=h('div');
    var auto=h('input',{type:'checkbox',checked:''}),liveTimer=null,expiryTimer=null,map=null,pins=null,rows=[],round=0,pending=false,loadedOnce=false,routeSeq=0;
    var refresh=A.btn(window.SignageLanguage.t("Refresh team locations"),loadMap,'small grey');
    var routeRefresh=A.btn(window.SignageLanguage.t("Refresh team route"),readTeam,'small grey'), routeOrigin=h('p',{class:'note'}), routeTitle=h('p',{class:'note'});
    routeRefresh.disabled=true;
    panel.append(h('h3',{text:window.SignageLanguage.t("Team locations")}),h('p',{class:'note',text:window.SignageLanguage.t("Latest shared fixes, not a movement history. A hidden tab, locked phone or loss of signal can leave a team without a pin.")}),refresh,h('label',{class:'shift-auto'},auto,h('span',{text:window.SignageLanguage.t("Refresh each minute while this map is open")})),msg,mapArea,mapLegend,mapFeedback,h('details',{},h('summary',{text:window.SignageLanguage.t("All team location statuses")}),summary));
    var tools=h('section',{class:'card2 shift-card'},h('h3',{text:window.SignageLanguage.t("Choose team route")}),picker,routeRefresh,filter);
    ops.append(routeTitle,routeOrigin,priorityMsg,results);A.view.append(h('h2',{text:window.SignageLanguage.t("Teams and routes")}),tools,panel,ops,A.backBtn());
    if(root.L){map=L.map(mapArea,{preferCanvas:true,scrollWheelZoom:false}).setView([25.28,51.50],10);L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map);pins=L.layerGroup().addTo(map);routePins=L.layerGroup().addTo(map);map.on('popupopen',function(){mapArea.classList.add('route-popup-open');});map.on('popupclose',function(){mapArea.classList.remove('route-popup-open');});}else mapArea.hidden=true;
    var observer=new MutationObserver(function(){if(!panel.isConnected){observer.disconnect();clearTimeout(liveTimer);clearTimeout(expiryTimer);if(map)map.remove();document.removeEventListener('visibilitychange',onVisibility);}});observer.observe(A.view,{childList:true});
    function onVisibility(){if(visible()&&auto.checked)loadMap();else clearTimeout(liveTimer);}document.addEventListener('visibilitychange',onVisibility);
    auto.onchange=function(){clearTimeout(liveTimer);if(auto.checked&&visible())loadMap();};
    function paint(){
      if(!panel.isConnected)return;
      clearTimeout(expiryTimer);if(pins)pins.clearLayers();summary.replaceChildren();var pts=[], closest=Infinity, now=performance.now();
      rows.forEach(function(x){
        var fresh=x.active&&x.validBefore>now&&TeamRouteOrder.usable(x), line=fresh?T('Last location: {1} · about {2} m accuracy',textTime(x.fix_at),Math.round(x.accuracy_m)):x.active?T('On shift · no recent shared location'):T('Off shift');
        if(fresh){closest=Math.min(closest,x.validBefore);pts.push([x.lat,x.lng]);if(pins)L.circleMarker([x.lat,x.lng],{radius:9,color:'#fff',weight:2,fillColor:x.kind==='install'?'#04786a':'#1463ae',fillOpacity:1}).bindTooltip(h('span',{text:x.name+' · '+line})).addTo(pins);}
        summary.appendChild(h('div',{class:'shift-team-row'},h('b',{text:x.name+' ('+x.team+')'}),h('p',{class:'note',text:line}),A.btn(window.SignageLanguage.t("View route"),function(){picker.value=x.team;picker.onchange();tools.scrollIntoView({block:'start'});},'small grey')));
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
        msg.textContent=window.SignageLanguage.t("Last checked {1}.",(textTime(Date.now())));var previous=picker.value;
        picker.replaceChildren(h('option',{value:'',text:window.SignageLanguage.t("Choose a team")}));rows.forEach(function(x){picker.appendChild(h('option',{value:x.team,text:x.name+' ('+x.team+')'}));});if(rows.some(function(x){return x.team===previous;}))picker.value=previous;else if(previous){readTeam();priorityMsg.textContent=window.SignageLanguage.t("That team is no longer available.");}
        paint();
      }catch(e){if(panel.isConnected){msg.textContent=e.message||window.SignageLanguage.t("Could not refresh team locations.");paint();}}
      finally{pending=false;if(panel.isConnected){refresh.disabled=false;if(auto.checked&&visible())liveTimer=setTimeout(loadMap,60000);}}
    }
    var stops=null, sorted=null, routeInfo=null, originKey=null, orderSeq=0, prioritySaving=false;
    function stopLabel(w){return w.kind==='install'?w.cm_no+' · '+w.objectid:w.objectid;}
    function priorityButton(x, current, popupNote){
      var w=x.w,label=stopLabel(w),desired=!w.priority,rendered=routeSeq;
      var button=A.btn(T(w.priority?'Clear priority':'Set priority'),async function(){
        if(prioritySaving||!button.isConnected||!ops.isConnected||picker.value!==current||rendered!==routeSeq||!sorted?.includes(w)||!online())return;
        if(!root.confirm(T(desired?'Set priority for {1} on team {2}?':'Clear priority for {1} on team {2}?',label,current)))return;
        prioritySaving=true;button.disabled=true;
        var progress=T('Updating priority for {1}…',label);mapFeedback.textContent=priorityMsg.textContent=progress;if(popupNote)popupNote.textContent=progress;
        try{
          var r=await rpc('signage_route_priority',{p_kind:w.kind,p_work_id:w.work_id,p_team:current,p_expected:w.priority,p_priority:desired});
          if(r?.work_id!==w.work_id||r.team!==current||r.priority!==desired)throw Error(T('Priority change could not be confirmed.'));
          if(picker.value===current&&ops.isConnected){
            await readTeam();
            if(picker.value===current&&ops.isConnected){
              var receipt=T(r.priority?'Priority set for {1}.':'Priority cleared for {1}.',label);
              var stillShown=sorted?.find(v=>v.kind===w.kind&&v.work_id===w.work_id);
              mapFeedback.textContent=receipt+' '+(stillShown?.priority===desired?T('The route was renumbered.'):T('Refresh the route to confirm the new order.'));
              priorityMsg.textContent=receipt+' '+priorityMsg.textContent;
            }
          }
        }catch(e){
          if(picker.value===current&&ops.isConnected){var err=e.message||T('Priority change could not be confirmed.');mapFeedback.textContent=priorityMsg.textContent=err;if(popupNote?.isConnected)popupNote.textContent=err;}
        }finally{prioritySaving=false;if(button.isConnected)button.disabled=false;}
      },'small grey route-pin-action');
      return button;
    }
    function currentOrigin(){return rows.find(function(x){return x.team===picker.value&&x.active&&x.validBefore>performance.now()&&TeamRouteOrder.usable(x);})||null;}
    async function updateOrder(){
      if(!ops.isConnected||!stops)return;
      var origin=currentOrigin(), key=origin?JSON.stringify([origin.fix_at,origin.lat,origin.lng]):'none';
      if(key===originKey)return;originKey=key;
      var n=++orderSeq, read=routeSeq;sorted=null;results.replaceChildren();clearRoutePins();
      routeOrigin.textContent='';
      priorityMsg.textContent=window.SignageLanguage.t("Ordering assigned stops…");
      try{
        var result=await mapOrder(stops,origin?{lat:origin.lat,lng:origin.lng}:null);
        if(n!==orderSeq||read!==routeSeq||!ops.isConnected)return;
        if(origin&&origin.validBefore<=performance.now()){originKey=null;return updateOrder();}
        routeOrigin.textContent=origin?T("Priority first, then nearest next from the team’s last shared fix at {1} (straight-line distance).",textTime(origin.fix_at)):T(result.anchor==='priority'?'No recent shared location. Start at the first mapped priority stop, then take the nearest next stop (straight-line distance).':'No recent shared location or mapped priority stop to start from. Stops are ordered by priority, then Object ID.');
        sorted=result.stops;showStops();
      }catch(e){if(n===orderSeq&&read===routeSeq&&ops.isConnected){originKey=null;priorityMsg.textContent=e.message||window.SignageLanguage.t("Could not order the route.");}}
    }
    async function readTeam(){
      var code=picker.value,i=++routeSeq;orderSeq++;stops=sorted=routeInfo=originKey=null;results.replaceChildren();clearRoutePins();routeTitle.textContent='';routeOrigin.textContent='';
      routeRefresh.disabled=true;priorityMsg.textContent=code?window.SignageLanguage.t("Reading current assignments…"):'';if(!code){filter.value='';return;}
      try{
        var d=await rpc('signage_route_stops',{p_team:code});if(i!==routeSeq||!ops.isConnected)return;
        if(d?.team!==code||!Array.isArray(d.stops))throw Error('Could not verify the assigned route.');
        if(d.truncated)throw Error('This team has more than 5,000 stops. Split the assignments before viewing the route.');
        stops=d.stops;routeInfo={code:code,at:Date.now()};await updateOrder();
      }catch(e){if(i===routeSeq&&ops.isConnected)priorityMsg.textContent=window.SignageLanguage.t("{1} Try Refresh team route.",(e.message||'Could not read this route.'));}
      finally{if(i===routeSeq&&ops.isConnected)routeRefresh.disabled=false;}
    }
    function clearRoutePins(){if(routePins)routePins.clearLayers();mapLegend.textContent='';}
    function drawRoutePins(page,current,pageIndex){
      clearRoutePins();var hasCoords=0,groups=new Map();
      page.forEach(function(x){if(!TeamRouteOrder.usable(x.w))return;hasCoords++;
        var w=x.w,k=JSON.stringify([w.lat,w.lng]);if(!groups.has(k))groups.set(k,{lat:w.lat,lng:w.lng,items:[]});groups.get(k).items.push(x);
      });
      if(!map){mapLegend.textContent=window.SignageLanguage.t("Map unavailable. The ordered route is below.");return;}
      var pts=[];groups.forEach(function(g){
        var nums=g.items.map(function(x){return x.n;}),first=g.items[0],label=pinLabel(first.n,first.w.priority,nums.length),pos=[g.lat,g.lng],wide=nums.length>1?54:42;
        var popup=h('section',{class:'route-pin-popup','aria-label':T('Map priority controls')});
        popup.appendChild(h('h4',{text:T(nums.length>1?'Stops at this location':'Stop at this location')}));
        g.items.forEach(function(x){
          var out=h('p',{class:'note route-pin-status',role:'status'});
          popup.appendChild(h('div',{class:'route-pin-option'},h('b',{text:pinName(x.n,x.w.priority)}),h('p',{text:stopLabel(x.w)}),priorityButton(x,current,out),out));
        });
        var icon=L.divIcon({className:'shift-route-marker',html:h('span',{class:'shift-route-bubble'+(first.w.priority?' priority':''),text:label}),iconSize:[wide,32],iconAnchor:[wide/2,16]});
        L.marker(pos,{icon:icon,title:nums.length===1?pinName(first.n,first.w.priority):T('Stops {1}',nums.join(', ')),alt:pinName(first.n,first.w.priority),zIndexOffset:300}).bindPopup(popup,{maxWidth:285}).addTo(routePins);pts.push(pos);
      });
      mapLegend.textContent=window.SignageLanguage.t("{1} · {2} of {3} listed stops on the map. {4}{5}",(current),(hasCoords),(page.length),(hasCoords?T('Tap a numbered pin to set or clear priority. Orange P numbers show the order of priority stops; unnumbered dots are teams.'):T('Only stops with usable coordinates can be pinned.')),(hasCoords>groups.size?' Shared coordinates use one pin.':''));
      var k=JSON.stringify([current,pageIndex,Array.from(groups.keys())]);
      if(pts.length&&k!==mapPageKey){mapPageKey=k;map.fitBounds(pts,{maxZoom:17,padding:[32,32],animate:false});}
    }
    var routePageIndex=0, searchValue='';
    function showStops(){
      if(!sorted||!routeInfo)return;
      var q=filter.value.trim().toLowerCase(), current=routeInfo.code;
      if(searchValue!==q){searchValue=q;routePageIndex=0;}
      var found=sorted.map(function(w,j){return {w:w,n:j+1};}).filter(function(x){return !q||[x.w.objectid,x.w.cm_no].some(function(v){return String(v||'').toLowerCase().includes(q);});});
      results.replaceChildren();routeTitle.textContent=window.SignageLanguage.t("{1} · {2} assigned {3} · checked {4}.",(current),(sorted.length.toLocaleString('en-US')),(sorted.length===1?'stop':'stops'),(textTime(routeInfo.at)));
      priorityMsg.textContent=q?window.SignageLanguage.t("{1} matching stops. Route numbers are unchanged.",(found.length.toLocaleString('en-US'))):sorted.length?'':window.SignageLanguage.t("No assignments currently need a field visit for this team.");
      routePageIndex=Math.min(routePageIndex,Math.max(0,Math.ceil(found.length/30)-1));
      var start=routePageIndex*30, page=found.slice(start,start+30);
      drawRoutePins(page,current,routePageIndex);
      if(found.length>30){var nav=h('div',{class:'shift-route-pages'},h('span',{text:window.SignageLanguage.t("Showing {1}–{2} of {3} stops on the map and list.",(start+1),(start+page.length),(found.length.toLocaleString('en-US')))}));
        var back=A.btn(window.SignageLanguage.t("Previous 30"),function(){routePageIndex--;showStops();},'small grey'),next=A.btn(window.SignageLanguage.t("Next 30"),function(){routePageIndex++;showStops();},'small grey');
        back.disabled=start===0;next.disabled=start+30>=found.length;nav.append(back,next);results.appendChild(nav);}
      page.forEach(function(x){
          var w=x.w,label=stopLabel(w),button=priorityButton(x,current);
          results.appendChild(h('div',{class:'card2 shift-stop'},h('b',{text:x.n+'. '+label}),w.priority?h('span',{class:'badge',text:window.SignageLanguage.t("Priority")}):null,
            h('p',{class:'note',text:(w.zone?T('Zone {1}',w.zone)+' · ':'')+(TeamRouteOrder.usable(w)?'Coordinates available':'No usable coordinates')}),button));
      });
    }
    picker.onchange=function(){mapFeedback.textContent='';filter.value='';routePageIndex=0;mapPageKey='';readTeam();};filter.oninput=showStops;loadMap();
  }
  A.teamShifts={boot:boot,mountHome:mountHome};
  A.routes.push({hash:'#team-locations',page:'team_locations',fn:showManager});
})(window);
