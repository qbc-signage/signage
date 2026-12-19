(function(root){
'use strict';
const COLOURS=['White','Yellow','Red','Green','Blue'], OBS=['0.2°','0.5°','1.0°'];
const BASE_ROWS={White:[430,250,80],Yellow:[350,200,65],Red:[110,60,20],Green:[45,25,10],Blue:[20,10,4]};
const normalize=s=>String(s).trim().replace(/[٠-٩۰-۹]/g,x=>String(x.charCodeAt(0)&15)).replace(/[٫,]/g,'.');
const valid=s=>/^[0-9]{1,6}(?:\.[0-9]{1,2})?$/.test(normalize(s))&&Number(normalize(s))>0;
function html(tag,attributes={},...children){const e=document.createElement(tag);for(const [k,v] of Object.entries(attributes)){if(k==='text')e.textContent=v;else if(k==='onClick')e.addEventListener('click',v);else e.setAttribute(k,v);}e.append(...children);return e;}
function mount(rootEl,initial,ledger){const h=html;let revision=initial,editing=false,staged=null,pending=false;const t=(...p)=>root.SignageLanguage?.t(...p)??p[0];
 const message=h('p',{class:'rl-notice','role':'status',text:''});
 function draw(){rootEl.replaceChildren();const canEdit=ledger.active(),pass=h('span',{class:'rl-state',text:t('Needs verification')});
 rootEl.append(h('div',{class:'rl-title'},h('h1',{text:t('Reflectivity limits')}),pass),h('p',{class:'rl-small',text:t('Installation reflectivity photo · Draft preview only')}),
 h('p',{text:t('Set the minimum reading for each colour and observation angle. Head Manager only.')}));
 rootEl.append(h('div',{class:'rl-warning'},h('b',{text:t('Not used for Pass or Fail')}),h('p',{text:t('For this tester and card, −4° on the tester uses the card’s 4° entrance limits. The limits are for installation tester photos. Each sign colour needs its own test spot. All three readings must meet the limits for that colour.')})));
 rootEl.append(h('div',{class:'rl-meta',text:staged?`${t('Draft version')} ${revision.revision+1} · ${t('based on version')} ${revision.revision}`:`${t('Version')} ${revision.revision} · ${t(revision.source)}`}),h('p',{class:'rl-small',text:t('Minimum coefficient of retroreflection')}));
 const table=h('table',{class:'rl-table'}), tbody=h('tbody');table.append(h('thead',{},h('tr',{},h('th',{scope:'col',text:t('Colour')}),...OBS.map(a=>h('th',{scope:'col',text:a})))),tbody);rootEl.append(table);
 const refs={};for(const c of COLOURS){const cells=revision.rows[c];let values=cells; if(staged)values=staged.rows[c];
  refs[c]=values.map((n,i)=>editing&&!staged?h('input',{type:'text',value:String(n),inputmode:'decimal',maxlength:'9','aria-label':`${t(c)} ${OBS[i]}`}):h('span',{text:String(n),class:staged&&cells[i]!==Number(n)?'rl-changed':''}));
  tbody.append(h('tr',{},h('th',{scope:'row',text:t(c)}),...refs[c].map(x=>h('td',{},x))));}
 if(editing&&!staged){const why=h('input',{type:'text',maxlength:'180',placeholder:t('Reason or specification reference')});rootEl.append(h('label',{class:'rl-label'},h('span',{text:t('Reason for the change')}),why));
  const review=()=>{const rows=Object.fromEntries(COLOURS.map(c=>[c,refs[c].map(input=>input.value)]));
   for(const c of COLOURS)for(let i=0;i<3;i++){const el=refs[c][i]; el.removeAttribute('aria-invalid');if(!valid(rows[c][i])){el.setAttribute('aria-invalid','true');message.textContent=t('Enter a positive number in each cell.');el.focus();return;}}
   const changes=[];for(const c of COLOURS)for(let i=0;i<3;i++)if(+normalize(rows[c][i])!==revision.rows[c][i])changes.push(`${t(c)} ${OBS[i]}: ${revision.rows[c][i]} → ${+normalize(rows[c][i])}`);
   if(!changes.length){message.textContent=t('No values changed.');return;}
   if(!why.value.trim()){message.textContent=t('Add a short reason or specification reference.');why.focus();return;}
   staged={rows:Object.fromEntries(COLOURS.map(c=>[c,rows[c].map(x=>Number(normalize(x)))])),why:why.value.trim(),changes,request:crypto.randomUUID()};message.textContent='';draw();};
  rootEl.append(h('div',{class:'rl-actions'},h('button',{type:'button',onClick:review,text:t('Review changes')}),h('button',{type:'button',class:'rl-secondary',onClick:()=>{editing=false;message.textContent='';draw();},text:t('Cancel')})));
 }else if(staged){rootEl.append(h('section',{class:'rl-history'},h('h2',{text:`${t('Review draft version')} ${revision.revision+1}`}),h('ul',{},...staged.changes.map(text=>h('li',{text}))),h('p',{text:staged.why}),h('p',{text:t('A new draft does not change earlier inspections or turn on grading.')})));
  const save=h('button',{type:'button',text:t('Save draft version'),onClick:async()=>{
   if(pending||!ledger.active())return;
   pending=true;save.disabled=true;cancel.disabled=true;message.textContent=t('Saving draft…');
   try{
    const next=await ledger.save(revision.revision,staged.rows,staged.why,staged.request);
    if(!ledger.active())return;
    revision=next;staged=null;editing=false;message.textContent=t('Draft saved. It is not used for grading.');draw();
   }catch(e){if(ledger.active())message.textContent=t(e?.code==='40001'?'Another version was saved. Reopen this page to load it.':e?.code==='42501'?'Your account cannot save this draft.':'Could not confirm the save. Retry the same draft or reopen to check.');}
   finally{pending=false;save.disabled=false;cancel.disabled=false;}
  }});
  const cancel=h('button',{type:'button',class:'rl-secondary',text:t('Cancel draft'),onClick:()=>{if(!pending){staged=null;editing=false;message.textContent='';draw();}}});
  rootEl.append(h('div',{class:'rl-actions'},save,cancel));
 }else if(canEdit){rootEl.append(h('div',{class:'rl-actions'},h('button',{type:'button',onClick:()=>{editing=true;message.textContent='';draw();},text:t('Edit limits')})));}
 else rootEl.append(h('p',{class:'rl-small',text:t('Read only. Only the Head Manager can edit limits.')}));
 rootEl.append(message);
 const old={revision:1,colour:'Red',limits:BASE_ROWS.Red};rootEl.append(h('section',{class:'rl-history'},h('h2',{text:t('Earlier inspections keep their limits')}),h('p',{text:`${t('Example reading')} · ${t('Version')} ${old.revision} · ${t(old.colour)}: ${old.limits.join(' / ')}.`}),h('p',{class:'rl-small',text:t('A later version does not recalculate it.')})));
 }
 draw();return {draw};
}
const A=root.App,T=(...args)=>root.SignageLanguage.t(...args);
A.routes.push({hash:'#reflectivity-limits',page:'reflectivity_limits',fn:async()=>{
 const email=A.getMe()?.email; const active=()=>location.hash==='#reflectivity-limits'&&A.getMe()?.email===email&&A.canEditReflectivityLimits();
 if(!active())return;
 A.clear();const card=html('section',{class:'rl-app','aria-label':T('Reflectivity limits')},html('p',{text:T('Loading…')}));
 A.view.append(card,A.backBtn());
 const showError=()=>card.replaceChildren(html('p',{role:'status',text:T('Could not load limits. Check the connection and reopen this page.')}));
 try{
  const response=await A.db.rpc('signage_reflectivity_draft_read');
  if(!active()||!card.isConnected)return;
  if(response.error||!response.data)throw response.error;
  mount(card,response.data,{active:()=>active()&&card.isConnected,save:async(p_base,p_rows,p_reason,p_request)=>{
   const r=await A.db.rpc('signage_reflectivity_draft_save',{p_base,p_rows,p_reason,p_request});
   if(r.error||!r.data)throw r.error;return r.data;
  }});
 }catch(e){if(active()&&card.isConnected)showError();}
}});
})(window);
