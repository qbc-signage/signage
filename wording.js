/* App-wide Arabic copy. This never changes workflow records or redraws a form. */
(function(root){
 'use strict';
 var A=root.App,h=A.h,L=root.SignageLanguage,T=L.t, catalogue=root.SignageWordingCatalogue||[];
 var byId=new Map(catalogue.map(function(r){return [r[0],r];}));
 var state=new Map(), cacheKey='signage.wording.ar.v1', synced=false, readJob=null, readAt=0, started=false, homeChanged=null, noticeTimer=null;
 var uiVersion=0;
 function clean(q){return String(q||'').normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g,'').replace(/ة/g,'ه').replace(/ى/g,'ي').trim().toLowerCase();}
 function tokens(s){return Array.from(String(s).matchAll(/\{[1-9][0-9]*\}/g),function(m){return m[0];}).sort();}
 function valid(r,x){return typeof x==='string'&&/\S/u.test(x)&&Array.from(x).length<=2000&&!/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/u.test(x)&&tokens(x).join(' ')===tokens(r[1]).join(' ');}
 function merge(rows){
  var updated=false;
  if(!Array.isArray(rows))return false;
  rows.forEach(function(x){
   var r=byId.get(x?.row_id), prior=r&&state.get(r[0]);
   if(!r||!Number.isInteger(x.revision)||x.revision<0||(prior&&x.revision<=prior.revision))return;
   if(x.arabic!==null&&!valid(r,x.arabic))return;
   state.set(r[0],{row_id:r[0],arabic:x.arabic,revision:x.revision});updated=updated||prior?.arabic!==x.arabic;
  });
  if(updated){
   var overrides=Object.create(null);state.forEach(function(v,id){if(v.arabic!==null)overrides[byId.get(id)[1]]=v.arabic;});
   L.setArabicOverrides(overrides);
   try{root.localStorage.setItem(cacheKey,JSON.stringify(Array.from(state.values())));}catch(_){}
   if(homeChanged)homeChanged();
  }
  return updated;
 }
 async function refresh(force){
  if(!A.getMe()||navigator.onLine===false)return false;
  if(readJob)return readJob;
  if(!force&&Date.now()-readAt<15000)return synced;
  readAt=Date.now();
  readJob=(async function(){try{
   var r=await A.db.rpc('signage_get_wording');
   if(r.error||!Array.isArray(r.data)){synced=false;return false;}
   merge(r.data);synced=true;return true;
  }catch(_){synced=false;return false;}})();
  try{return await readJob;}finally{readJob=null;}
 }
 function start(onChange){
  if(started)return;started=true;homeChanged=onChange;
  try{merge(JSON.parse(root.localStorage.getItem(cacheKey)||'[]'));}catch(_){}
  root.addEventListener('online',function(){void refresh(true);});
  docVisible();function docVisible(){document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')void refresh(false);});}
  if(typeof A.db.channel==='function')try{
   A.db.channel('signage-arabic-wording-v1').on('postgres_changes',{event:'*',schema:'public',table:'signage_arabic_wording'},function(payload){
    if(payload?.new)merge([payload.new]);
    clearTimeout(noticeTimer);noticeTimer=setTimeout(function(){void refresh(true);},700);
   }).subscribe(function(s){if(s==='SUBSCRIBED')void refresh(true);});
  }catch(_){}
  void refresh(true);
 }
 function rowFor(r){return state.get(r[0])||{row_id:r[0],revision:0,arabic:null};}
 function current(r){return rowFor(r).arabic??L.defaultArabic(r[1]);}
 function withToken(tag,attrs,src,value){
  var node=h(tag,attrs), words=T(src).split('{1}');node.append(document.createTextNode(words[0]||''));
  if(words.length>1)node.append(h('bdi',{text:value,dir:'ltr',class:'wd-id'}),document.createTextNode(words.slice(1).join('{1}')));
  else node.append(' ',h('bdi',{text:value,dir:'ltr',class:'wd-id'}));return node;
 }
 function bilingualLine(value,lang){return h('p',{class:'wd-phrase',text:value,lang:lang,dir:lang==='ar'?'rtl':'ltr'});}
 function show(){
  if(!A.getMe()||A.getMe().role!=='head_manager')return;
  A.clear();var version=++uiVersion;
  var cap=h('h2',{text:T('Wording')}), about=h('p',{class:'note',text:T('Edit the Arabic shown in Signage. English stays as the reference.')});
  var info=h('p',{class:'note',text:T('A saved change is active for everyone. Open forms keep their current wording until reopened. Offline phones update when they reconnect.')});
  var lookup=h('input',{type:'search',class:'full',placeholder:T('Find English, Arabic or a row ID'),'aria-label':T('Find English, Arabic or a row ID'),dir:'auto'}), filter=h('select',{'aria-label':T('Screen group')});
  var all=[...new Set(catalogue.map(function(r){return r[2];}))];
  filter.append(h('option',{text:T('All screens'),value:''}));all.forEach(function(v){filter.append(h('option',{text:T(v),value:v}));});
  var edited=h('input',{type:'checkbox'}), editedLabel=h('label',{class:'wd-toggle'},edited,h('span',{text:T('Show edited wording only')}));
  var panel=h('div',{class:'wd-controls'},lookup,filter,editedLabel), status=h('p',{class:'note',role:'status'});
  var results=h('div',{class:'wd-results'}), count=h('p',{class:'note',role:'status',tabindex:'-1'}), nav=h('div',{class:'wd-pager'});
  var page=0,size=10, editOpen=null, savedNotice="";
  var retry=A.btn(T('Check again'),function(){void load();},'grey small');retry.hidden=true;
  A.view.append(cap,about,info,panel,status,retry,count,results,nav,A.backBtn());
  var connection=function(){if(!cap.isConnected)return;setStatus();if(!editOpen){draw();if(navigator.onLine!==false)void load();}};
  root.addEventListener('online',connection);root.addEventListener('offline',connection);root.addEventListener('hashchange',function(){root.removeEventListener('online',connection);root.removeEventListener('offline',connection);},{once:true});
  function setStatus(){retry.hidden=synced||navigator.onLine===false;status.textContent=savedNotice|| (navigator.onLine===false?T('Offline. Connect to edit wording.'):synced?'':T('Could not verify the current wording. Editing is unavailable until it loads.'));}
  function load(){retry.hidden=true;status.textContent=T('Checking saved wording…');return refresh(true).then(function(){if(version===uiVersion&&cap.isConnected&&!editOpen){setStatus();draw();}});}
  function changePage(n){page=n;draw();count.focus({preventScroll:true});count.scrollIntoView({block:'start'});}
  function draw(){
   if(!cap.isConnected)return;
   var q=clean(lookup.value),group=filter.value;
   var hit=catalogue.filter(function(r){return (!group||r[2]===group)&&(!edited.checked||rowFor(r).arabic!==null)&&(!q||[r[0],r[1],current(r),L.defaultArabic(r[1])].some(function(v){return clean(v).includes(q);}));});
   page=Math.min(page,Math.max(0,Math.ceil(hit.length/size)-1));var start=page*size, end=Math.min(start+size,hit.length);
   count.textContent=hit.length?T('Showing {1} to {2} of {3} phrases',start+1,end,hit.length):T('No matching phrases');
   results.replaceChildren();nav.replaceChildren();
   hit.slice(start,end).forEach(function(r){var custom=rowFor(r).arabic!==null;
    var top=h('div',{class:'wd-meta'},h('b',{text:r[0],dir:'ltr'}),h('span',{text:T(r[2])}),custom?h('span',{class:'badge',text:T('Edited')}):null);
    var pair=h('div',{class:'wd-pair'},h('div',null,h('span',{class:'note',text:'English'}),bilingualLine(r[1],'en')),h('div',null,h('span',{class:'note',text:'العربية',lang:'ar',dir:'rtl'}),bilingualLine(current(r),'ar')));
    var edit=A.btn(T('Edit Arabic'),function(){open(r);},'small grey');edit.type='button';edit.disabled=!synced||navigator.onLine===false;edit.setAttribute('aria-label',T('Edit Arabic for {1}',r[0]));
    results.append(h('article',{class:'wd-row'},top,pair,edit));
   });
   if(page>0)nav.append(A.btn(T('Previous page'),function(){changePage(page-1);},'grey small'));
   if(end<hit.length)nav.append(A.btn(T('Next page'),function(){changePage(page+1);},'small'));
   if(q||group||edited.checked)nav.append(A.btn(T('Clear filters'),function(){lookup.value='';filter.value='';edited.checked=false;changePage(0);},'grey small'));
  }
  function open(r){
   if(editOpen||!synced||navigator.onLine===false||A.getMe()?.role!=='head_manager')return;
   savedNotice='';status.className='note';var seen=rowFor(r), title=withToken('h3',{id:'wd-title'},'Edit Arabic for {1}',r[0]);
   var dialog=h('dialog',{class:'wd-dialog','aria-labelledby':'wd-title'}), text=h('textarea',{dir:'rtl',lang:'ar',rows:'4',maxlength:'2000','aria-label':T('Arabic wording')});
   text.value=current(r);
   var sample=h('p',{class:'wd-phrase',lang:'ar',dir:'rtl'}), note=h('p',{role:'status',class:'note'}), buttons=h('div',{class:'wd-pager'});
   var busy=false, conflict=false, resetPending=false;
   var save=A.btn(T('Save Arabic wording'),function(){void write(text.value);});
   var reset=A.btn(T('Reset to default…'),function(){resetPending=true;note.textContent=T('Reset this phrase to its built-in Arabic for everyone?');update();confirm.focus();},'grey');
   var confirm=A.btn(T('Confirm reset'),function(){void write(null);},'grey');
   var cancel=A.btn(T('Cancel'),function(){if(!busy){if(resetPending){resetPending=false;note.textContent='';update();reset.focus();}else dialog.close();}},'grey');
   [save,reset,confirm,cancel].forEach(function(b){b.type='button';});
   function update(){
    sample.textContent=resetPending?L.defaultArabic(r[1]):text.value;
    save.hidden=resetPending;save.disabled=busy||conflict||resetPending||!valid(r,text.value)||text.value===current(r);reset.disabled=busy||conflict||resetPending||seen.arabic===null;
    reset.hidden=seen.arabic===null||resetPending;confirm.hidden=!resetPending;confirm.disabled=busy||conflict;cancel.disabled=busy;text.disabled=busy||resetPending;
   }
   function close(){if(dialog.open)dialog.close();else dialog.remove();}
   function leave(){close();}
   dialog.addEventListener('cancel',function(e){if(busy)e.preventDefault();});dialog.addEventListener('close',function(){root.removeEventListener('hashchange',leave);dialog.remove();editOpen=null;if(cap.isConnected){setStatus();draw();}});
   async function write(value){
    if(busy||conflict||!dialog.isConnected)return;
    if(navigator.onLine===false){note.textContent=T('Offline. Connect to edit wording.');return;}
    if(value!==null&&!valid(r,value)){note.textContent=T('Keep all placeholders and use 1 to 2,000 visible characters.');return;}
    busy=true;note.textContent=T('Saving wording…');update();
    try{
     var res=await A.db.rpc('signage_save_wording',{p_row_id:r[0],p_arabic:value,p_expected_revision:seen.revision});
     var x=res.data;
     if(res.error||x?.row_id!==r[0]||!Number.isInteger(x.revision)||typeof x.conflict!=='boolean')throw Error('Not confirmed');
     if(x.conflict){merge([x]);conflict=true;note.textContent=T('Someone changed this phrase. Copy your draft if needed, close this editor, and reopen the phrase.');return;}
     if(x.arabic!==value||x.revision<seen.revision)throw Error('Not confirmed');
     merge([x]);savedNotice=value===null?T('Default Arabic restored for everyone.'):T('Arabic wording saved for everyone.');status.className='ok';close();
    }catch(_){
     // The reply may have been lost after commit. Keep the draft and re-read before allowing a retry.
     await refresh(true);conflict=true;
     if(dialog.isConnected)note.textContent=T('Save could not be confirmed. Copy your draft if needed and reopen this phrase before retrying.');
    }finally{busy=false;update();}
   }
   text.oninput=function(){note.textContent=valid(r,text.value)?'':T('Keep all placeholders and use 1 to 2,000 visible characters.');update();};
   buttons.append(save,reset,confirm,cancel);
   dialog.append(title,h('span',{class:'note',text:T('English reference')}),bilingualLine(r[1],'en'),
    h('span',{class:'note',text:T('Built-in Arabic')}),bilingualLine(L.defaultArabic(r[1]),'ar'),
    h('label',{class:'fld'},h('span',{text:T('Arabic wording')}),text),h('span',{class:'note',text:T('Preview')}),sample,note,buttons);
   editOpen=dialog;root.addEventListener('hashchange',leave,{once:true});document.body.append(dialog);dialog.showModal();update();text.focus();
  }
  lookup.oninput=filter.onchange=edited.onchange=function(){page=0;draw();};draw();void load();
 }
 A.wording={start:start,refresh:refresh};A.routes.push({hash:'#wording',page:'wording',fn:show});
})(window);
