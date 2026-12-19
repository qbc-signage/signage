/* Design review only: active forms and database are not modified. */
(function(root){
'use strict';
const A=root.App,h=A.h,C=root.FormControlCatalogue,T=(...s)=>root.SignageLanguage.t(...s);
const requirement=r=>r.required?'Required':'Optional';
const typeNames={field:'Fields',photo:'Photo slots',test:'Meter tests'};
const opt=(value,text)=>h('option',{value,text});
const chunk=(l,node)=>h('label',{class:'fld'},h('span',{text:T(l)}),node);
const p=(text,cls='note')=>h('p',{class:cls,text:T(text)});
const button=(text,fn,cls='grey')=>A.btn(T(text),fn,cls);
function heading(l,x){return h(l,{text:T(x)});}
function chip(text,extra=''){return h('span',{class:'form-control-chip '+extra,text:T(text)});}
function groupRows(items){const groups=new Map();items.forEach(r=>{if(!groups.has(r.group))groups.set(r.group,[]);groups.get(r.group).push(r);});return groups;}
async function mount(parent,rules){
 const canPreview=me=>['head_manager','office'].includes(me?.role);if(!canPreview(A.getMe()))return;
 const actor=A.getMe().email;const current=()=>parent.isConnected&&canPreview(A.getMe())&&A.getMe()?.email===actor;
 const panel=h('section',{class:'form-control-panel','aria-label':T('Team form controls')});parent.appendChild(panel);
 panel.append(p('Loading active teams…'));
 const q=await A.db.from('teams').select('code,name,type,active').eq('active',true).order('code');if(!current())return;
 panel.replaceChildren();if(q.error){panel.append(p('Could not load the team list. Reload to try again.','bad'));return;}
 const teams=(q.data||[]).filter(t=>t.active===true&&['survey','install'].includes(t.type)&&typeof t.code==='string'&&t.code);
 teams.sort((a,b)=>a.type.localeCompare(b.type)||a.code.localeCompare(b.code));teams.push({code:'@factory',name:'Factory staff',type:'factory'});
 let team=teams.find(t=>t.type==='install')||teams[0],kind='field',preview=false,review=false,request=0;
 const provider=root.TeamFormSettingsSource; const versions=new Map(); const loading=new Set(); let planned=null,publishing=false;
 const changes=new Map();const lookup=()=>{if(!changes.has(team.code))changes.set(team.code,Object.create(null));return changes.get(team.code);};
 const catalog=()=>C.catalogue(team.type,rules);
 const token=v=>v?String(v.revision)+'|'+v.fingerprint:'local';
 function verified(v,scope){
   if(!v||v.scope!==scope.code||v.phase!==scope.type||!Number.isInteger(v.revision)||v.revision<0||typeof v.fingerprint!=='string'||! /^[0-9a-f]{32}$/.test(v.fingerprint)||!v.overrides||Array.isArray(v.overrides)||typeof v.overrides!=='object')throw Error('Rules could not be verified.');
   return v;
 }
 async function loadScope(){
   if(!provider||versions.has(team.code)||loading.has(team.code))return;
   const scope=team;loading.add(scope.code);draw();
   try{const v=verified(await provider.read({scope:scope.code,actor}),scope);if(current())versions.set(scope.code,{version:v});}
   catch{if(current())versions.set(scope.code,{error:true});}
   finally{loading.delete(scope.code);if(current()&&team===scope)draw();}
 }
 const active=row=>C.validate(row,versions.get(team.code)?.version?.overrides?.[row.id])||C.base(row);
 const describe=r=>r.shown?T(r.required?'Show · Required':'Show · Optional'):T('Hide · Optional');
 const header=h('div',{class:'form-control-heading'},h('div',{},heading('h3','Team form controls'),p(provider?.publish?'Choose separately what each team sees and what it must record. Changes apply only after review and publication.':'Choose separately what each team sees and what it must record. This preview does not change live forms.'),p(provider?.publish?'Office and Head Manager can publish team rules.':'Proposed editors: Office and Head Manager could both publish team rules. No permissions have changed.')),chip(provider?.publish?'Versioned settings':'Preview only','preview'));
 const teamSelect=h('select',{'aria-label':T('Team')});
 [['survey','Survey teams'],['install','Installation teams'],['factory','Factory']].forEach(([type,label])=>{const list=teams.filter(t=>t.type===type);if(!list.length)return;
  teamSelect.append(h('optgroup',{label:T(label)},...list.map(t=>opt(t.code,t.code.startsWith('@')?T(t.name):t.code+(t.name&&t.name!==t.code?' · '+t.name:'')))));});teamSelect.value=team.code;
 const summary=h('div',{class:'form-control-summary','aria-live':'polite'}),tabs=h('div',{class:'form-control-tabs','aria-label':T('Rule type')}),body=h('div',{class:'form-control-body'}),status=h('p',{class:'note',role:'status'});
 const previewBtn=button('Preview team form',()=>{if(!current())return;preview=!preview;review=false;draw();body.scrollIntoView({block:'nearest'});},'');
 const reviewBtn=button('Review changes',async()=>{
   if(!current()||!Object.keys(lookup()).length)return;
   const scope=team,attempt=++request;reviewBtn.disabled=true;
   if(provider){
    try{const now=verified(await provider.read({scope:scope.code,actor}),scope);if(!current()||team!==scope||attempt!==request)return;
     if(token(now)!==token(versions.get(scope.code)?.version)){
      versions.set(scope.code,{version:versions.get(scope.code)?.version,stale:true});draw();status.textContent=T('Rules changed while you were editing. Reset this preview and review the latest version.');return;
     }
    }catch{if(current()&&team===scope){draw();status.textContent=T('Could not verify the latest rules. Nothing was published.');}return;}
   }
   if(current()&&team===scope&&attempt===request){
     const frozen=versions.get(scope.code)?.version;
     const overrides={...(frozen?.overrides||{})};
     for(const row of catalog())if(lookup()[row.id]){
       const selected=lookup()[row.id];
       if(JSON.stringify(selected)===JSON.stringify(C.base(row)))delete overrides[row.id];else overrides[row.id]=selected;
     }
     planned={scope:scope.code,actor,revision:frozen?.revision,fingerprint:frozen?.fingerprint,overrides,requestId:root.crypto?.randomUUID?.()};
     preview=false;review=true;draw();body.scrollIntoView({block:'nearest'});
   }
 },'grey');
 const reset=button('Reset this team preview',()=>{if(!current()||publishing)return;request++;changes.delete(team.code);if(versions.get(team.code)?.stale||versions.get(team.code)?.error)versions.delete(team.code);preview=false;review=false;draw();loadScope();status.textContent=T('Preview reset. Nothing was saved.');},'grey');
 teamSelect.onchange=()=>{if(!current()||publishing)return;team=teams.find(t=>t.code===teamSelect.value)||teams[0];kind='field';preview=false;review=false;request++;status.textContent='';draw();loadScope();};
 panel.append(header,h('div',{class:'form-control-toolbar'},chunk('Team',teamSelect),h('div',{class:'form-control-actions'},previewBtn,reviewBtn,reset)),summary,tabs,body,status,
   p('Draft choices stay in this preview. Hiding a field or photo slot would not delete existing records. Access to a job or pilot is not changed.'));
 const state=row=>C.validate(row,lookup()[row.id])||active(row);
 function meta(row){return row.kind==='photo'?(row.applies||'Photo evidence'):row.applies;}
 function count(){const n=Object.keys(lookup()).length,v=versions.get(team.code);summary.replaceChildren(heading('b',C.formTitles[team.type]),chip(n?T(n===1?'{1} draft change':'{1} draft changes',n):(v?.version?.revision?'No draft changes':'Using current defaults')));if(v?.version)summary.append(chip(T('Current revision {1}',v.version.revision)));reset.disabled=!n&&!v?.stale&&!v?.error;reviewBtn.disabled=!n||!!v?.stale||!!v?.error;previewBtn.disabled=loading.has(team.code)||!!v?.error;}
 function setting(row){
  const rowState=state(row), base=C.base(row), line=h('div',{class:'form-control-rule','data-rule':row.id});
  const about=h('div',{class:'form-control-about'},h('b',{text:T(row.label)}));if(meta(row))about.append(p(meta(row)));
  if(row.lock){line.append(about,h('div',{class:'form-control-fixed'},chip(rowState.required?'Fixed · Required':'Fixed · Visible'),p(row.lock)));return line;}
  const visibility=h('select',{'aria-label':T('Visibility for {1}',T(row.label))},opt('show',T('Show')),opt('hide',T('Hide')));
  const needed=h('select',{'aria-label':T('Requirement for {1}',T(row.label))},opt('optional',T('Optional')),opt('required',T('Required')));
  visibility.value=rowState.shown?'show':'hide';needed.value=rowState.required?'required':'optional';
  const right=h('div',{class:'form-control-choice'},h('div',{class:'form-control-pair'},chunk('Visibility',visibility),chunk('Requirement',needed)));
  const label=h('small',{class:'note',text:T('Current default: Show · {1}',T(requirement(base)))}),hint=h('small',{class:'note','aria-live':'polite'});
  if(row.kind==='photo'&&base.required)label.textContent=T('Current default: Show · Required · {1} photo(s)',base.min);
  const min=h('input',{type:'number',min:'1',max:'20',inputmode:'numeric','aria-label':T('Minimum photos for {1}',T(row.label))});min.value=String(rowState.min||Math.max(1,row.min||1));
  const minLabel=chunk('Photo minimum',min);if(row.kind==='photo')right.append(minLabel);right.append(hint,label);
  function controls(){
   const shown=visibility.value==='show',required=needed.value==='required';
   visibility.querySelector('option[value=hide]').disabled=required;needed.querySelector('option[value=required]').disabled=!shown;
   minLabel.hidden=!required;hint.textContent=T(required?'Make it Optional before hiding.':!shown?'Show this item before making it Required.':'');
   return C.validate(row,{shown,required,min:min.value});
  }
  const change=()=>{if(!current())return;const v=controls();if(!v){const old=state(row);visibility.value=old.shown?'show':'hide';needed.value=old.required?'required':'optional';min.value=String(old.min||Math.max(1,row.min||1));controls();status.textContent=T('This combination or photo minimum is not allowed. The setting did not change.');return;}
   if(JSON.stringify(v)===JSON.stringify(active(row)))delete lookup()[row.id];else lookup()[row.id]=v;line.dataset.changed=lookup()[row.id]?'yes':'no';count();status.textContent='';};
  controls();visibility.onchange=needed.onchange=min.onchange=change;line.dataset.changed=lookup()[row.id]?'yes':'no';line.append(about,right);return line;
 }

 function previewForm(rows){
  const visible=rows.filter(r=>state(r).shown),hidden=rows.filter(r=>!state(r).shown);
  const note=h('section',{class:'form-control-teamview'},heading('h4','Team view preview'),p('This is a sample form, not a real job. Conditional fields still show only when they apply.'));
  for(const [group,items] of groupRows(visible)){
   const card=h('section',{class:'form-control-group'},heading('h4',group));items.forEach(r=>{const s=state(r);
    const text=s.required&&r.kind==='photo'?T('Required · {1} photo(s)',s.min):T(requirement(s));
    const l=h('div',{class:'form-control-example','data-preview-rule':r.id},h('div',{},h('b',{text:T(r.label)})),chip(text,s.required?'required':''));
    if(meta(r))l.firstChild.append(p(meta(r)));card.append(l);
   });note.append(card);
  }
  if(hidden.length)note.append(p(T('Hidden from this form: {1}',hidden.map(r=>T(r.label)).join(', '))));
  body.append(note);
 }
 function reviewForm(rows){
  const n=h('section',{class:'form-control-teamview','data-form-review':'yes'},heading('h4','Review proposed changes'),p(provider?.publish?'Nothing is published until you confirm. Existing work keeps the settings it started with.':'Nothing is published from this preview. Existing work keeps the settings it started with.'));
  for(const row of rows.filter(r=>lookup()[r.id])){
   const before=active(row),after=state(row);
   const text=(rule)=>describe(rule)+(row.kind==='photo'&&rule.required?' · '+T('{1} photo(s)',rule.min):'');
   n.append(h('div',{class:'form-control-example','data-review-rule':row.id},heading('b',row.label),p(T('{1} → {2}',text(before),text(after)))));
  }
  if(provider?.publish&&planned?.requestId){
   const submit=button('Publish these settings',async()=>{
    if(!current()||publishing||team.code!==planned?.scope||versions.get(team.code)?.stale)return;
    const command=planned;publishing=true;submit.disabled=true;teamSelect.disabled=true;status.textContent=T('Publishing team rules…');
    try{
     const out=await provider.publish(command);
     if(!current()||team.code!==command.scope)return;
     if(!out||out.scope!==command.scope||out.revision!==command.revision+1)throw Error('Publish response did not match the reviewed team.');
     changes.delete(command.scope);versions.delete(command.scope);planned=null;review=false;draw();await loadScope();status.textContent=T('Published revision {1} for new work only.',out.revision);
    }catch(e){if(current()&&team.code===command.scope){
       if(e?.code==='40001'){versions.set(command.scope,{...versions.get(command.scope),stale:true});review=false;draw();status.textContent=T('Rules changed while you were editing. Reset this preview and review the latest version.');}
       else status.textContent=T('Publish was not confirmed. Retry this same review or reload the current revision.');
    }}finally{publishing=false;if(current()){teamSelect.disabled=false;submit.disabled=false;}}
   },'');n.append(p('Publish applies only to work that starts after this revision. It does not change existing work or pilot access.'),submit);
  }
  n.append(button('Back to controls',()=>{if(publishing)return;review=false;draw();}));body.append(n);
 }
 function draw(){
  if(!current())return;count();const all=catalog();tabs.hidden=preview||review;tabs.replaceChildren();body.replaceChildren();previewBtn.textContent=T(preview?'Back to controls':'Preview team form');
  if(loading.has(team.code)){body.append(p('Loading team rules…'));return;}
  if(versions.get(team.code)?.error){body.append(p('Could not verify the latest rules. Nothing was published.','bad'));return;}
  if(review){reviewForm(all);return;}
  if(preview){previewForm(all);return;}
  const available=['field','photo','test'].filter(k=>k!=='test'||team.type==='install');
  available.forEach(k=>{const b=button(typeNames[k],()=>{kind=k;draw();tabs.querySelector('[aria-pressed=true]')?.focus();},k===kind?'':'grey');b.setAttribute('aria-pressed',String(k===kind));tabs.append(b);});
  const editing=all.filter(r=>r.kind===kind);
  if(!editing.length){body.append(p(kind==='photo'?'This form does not currently have photo slots.':'No controls in this section.'));return;}
  if(kind==='test')body.append(p('These settings would apply only where the existing pilot and job allow the tester card. Required means a verified test and its photo, not one or the other.'));
  for(const [group,rows] of groupRows(editing)){const section=h('section',{class:'form-control-group'},heading('h4',group));rows.forEach(r=>section.append(setting(r)));body.append(section);}
 }
 draw();loadScope();
}
root.TeamFormControlsPreview={mount};
})(window);
