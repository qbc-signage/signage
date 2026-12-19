/* Per-login permission for choosing an existing Survey or Installation evidence photo. */
(function (root) {
  'use strict';
  const A=root.App, h=A.h, T=root.SignageLanguage.t, TABLE='phone_photo_access';
  function eligible(me){return !!me?.email&&['survey','install','office','head_manager'].includes(me.role);}
  async function read(me) {
    if(!eligible(me)||navigator.onLine===false)return false;
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),3500);
    try {
      let q=A.db.from(TABLE).select('enabled').eq('email',me.email);
      if(typeof q.abortSignal==='function')q=q.abortSignal(controller.signal);
      const r=await q.maybeSingle();
      if(r.error)throw Error('unavailable');
      return navigator.onLine!==false&&A.getMe()?.email===me.email&&r.data?.enabled===true;
    } finally {clearTimeout(timer);}
  }
  // A single check on open or reconnect feeds every evidence button in this form.
  function form(me,current,editable=current){
    if(!eligible(me))return null;
    const lifecycle=new AbortController();
    let generation=0,allowed=false;
    function paint(){A.view.querySelectorAll('[data-phone-evidence-visibility]').forEach(node=>{node.hidden=!allowed||!editable();});}
    async function refresh(){
      const g=++generation;allowed=false;paint();
      if(navigator.onLine===false||!current())return;
      const on=await read(me).catch(()=>false);
      if(g!==generation||!current())return;
      allowed=on;paint();
    }
    const observer=new MutationObserver(()=>{if(!current()){observer.disconnect();lifecycle.abort();}});
    observer.observe(A.view,{childList:true});
    root.addEventListener('offline',refresh,{signal:lifecycle.signal});
    root.addEventListener('online',refresh,{signal:lifecycle.signal});
    void refresh();
    return {canChoose:async()=>allowed&&editable()&&await read(me).catch(()=>false)&&editable(),attach(camera,file,prepare,sourceLabel){
      const device=h('input',{type:'file',accept:'image/*',style:'display:none','data-phone-evidence':''});
      const hint=h('p',{class:'note','data-phone-evidence-visibility':'',text:T('Imported photos count as evidence. Original time and location are not verified.')});
      const msg=h('div',{class:'note',role:'status'});
      const active=()=>device.isConnected&&editable();
      const button=A.btn(T('Choose from phone'),()=>{if(allowed&&active()&&navigator.onLine!==false)device.click();},'small grey');
      button.setAttribute('aria-label',T('Choose from phone for {1}',sourceLabel?T(sourceLabel):camera.textContent.replace(/^Take photo:\s*/,'')));
      device.onchange=async()=>{
        const f=device.files[0];device.value='';if(!f||!active())return;
        if(!await read(me).catch(()=>false)||!active()){
          if(active()){allowed=false;paint();msg.textContent=T('Choose from phone is unavailable. Try again online or take a photo.');}return;
        }
        msg.textContent='';await prepare(f,true,active);
      };
      button.setAttribute('data-phone-evidence-visibility','');
      button.hidden=hint.hidden=!allowed||!editable();
      return h('div',null,h('div',{class:'row'},camera,button),file,device,hint,msg);
    },paint};
  }
  async function show() {
    const actor=A.getMe(); if(actor?.role!=='head_manager')return;
    A.clear();
    const status=h('p',{class:'note',role:'status',text:T('Checking the saved setting…')});
    const search=h('input',{type:'search',placeholder:T('Find an account'),'aria-label':T('Find an account'),disabled:''});
    const list=h('div');
    const card=h('section',{class:'card2'},
      h('p',{class:'note',text:T('Allow individual users to choose existing photos in the Survey and Installation forms they can already edit. Off by default.')}),
      h('p',{class:'note',text:T('The camera still works offline. Turning off access does not remove photos already attached.')}),search,status,list);
    A.view.append(h('h2',{text:T('Phone photo access')}),card,A.backBtn());
    const current=()=>card.isConnected&&A.getMe()?.role==='head_manager'&&A.getMe()?.email===actor.email;
    async function all(make){
      const out=[];for(let i=0;i<10000;i+=500){const r=await make().range(i,i+499);if(r.error)throw Error('unavailable');out.push(...r.data);if(r.data.length<500)return out;}throw Error('too many accounts');
    }
    try{
      if(navigator.onLine===false)throw Error('offline');
      const [accounts,access]=await Promise.all([
        all(()=>A.db.from('app_users').select('email,name,role,team').eq('active',true).in('role',['survey','install','office','head_manager']).order('email')),
        all(()=>A.db.from(TABLE).select('email,enabled').order('email'))]);
      if(!current())return;
      const granted=new Map(access.map(r=>[r.email,r.enabled]));
      accounts.sort((a,b)=>a.name.localeCompare(b.name)||a.email.localeCompare(b.email));
      const accountsNodes=accounts.map(u=>{
        let saved=granted.get(u.email)===true;
        const note=h('div',{class:'note',role:'status',text:T(saved?'Allowed':'Not allowed')});
        const check=h('input',{type:'checkbox','aria-label':T('Choose from phone for {1}',u.name)});check.checked=saved;
        const button=A.btn(T('Save'),save,'small');button.disabled=true;
        const roleName={survey:'Survey team',install:'Installation team',office:'Office',head_manager:'Head Manager'}[u.role];
        const row=h('article',{class:'card2'},h('b',{text:u.name}),h('div',{class:'note',text:T(roleName)+(u.team?' · '+u.team:'')}),h('div',{class:'note',dir:'ltr',text:u.email}),
          h('label',{class:'row'},h('span',{text:T('Choose from phone')}),check),button,note);
        check.onchange=()=>{button.disabled=check.checked===saved;};
        async function save(){
          if(!current()||check.disabled||check.checked===saved||navigator.onLine===false)return;
          const wanted=check.checked;check.disabled=button.disabled=true;note.textContent=T('Saving…');
          try{
            const r=await A.db.from(TABLE).upsert({email:u.email,enabled:wanted}).select('email,enabled').single();
            if(r.error||r.data?.email!==u.email||r.data?.enabled!==wanted)throw Error('not confirmed');
            if(current()){saved=wanted;check.disabled=false;note.textContent=T(saved?'Saved. Allowed.':'Saved. Not allowed.');}
          }catch{if(current())note.textContent=T('Could not confirm the change. Open this page again while online.');}
        }
        list.append(row);return {row,text:[u.name,u.email,u.team||'',T(roleName)].join(' ').toLowerCase()};
      });
      search.disabled=false;status.textContent=accounts.length?'':T('No eligible accounts.');
      search.oninput=()=>{const term=search.value.trim().toLowerCase();accountsNodes.forEach(x=>x.row.hidden=!x.text.includes(term));};
    }catch{
      if(current())status.textContent=T('Could not check the setting. Open this page again while online.');
    }
  }
  A.SurveyPhoneImport={form};
  A.routes.push({hash:'#survey-photo-import',page:'survey_photo_import',fn:show});
})(window);
