(function(root){
  'use strict';
  var doc=root.document, dict=Object.create(null), overrides=Object.create(null), current='en', pending=null, account='', bar=null, configured=false, callbacks=[];
  var known=function(v){return v==='en'||v==='ar';};
  function get(key){try{return root.localStorage.getItem(key);}catch(_){return null;}}
  function set(key,v){try{root.localStorage.setItem(key,v);}catch(_){/* keep current-page choice */}}
  function key(){return account?'signage.language.v1.'+account:'signage.language.v1.guest';}
  function t(text){
    var args=arguments;if(typeof text!=='string')return text;
    var translated=current==='ar'?(Object.hasOwn(overrides,text)?overrides[text]:(Object.hasOwn(dict,text)?dict[text]:text)):text;
    if(args.length===1)return translated;
    return translated.replace(/\{([1-9][0-9]*)\}/g,function(tok,k){
      var i=Number(k);if(i>=args.length)return tok;
      var out=String(args[i]);return current==='ar'&&out?'\u2068'+out+'\u2069':out;
    });
  }
  var statusLabels={registered:'Registered',awaiting_proposal:'Awaiting proposal',awaiting_approval:'Awaiting approval',ready_for_factory:'Ready for factory',factory_cm:'In factory',ready_for_installation:'Ready for installation',pending_review:'Pending review',not_started:'Not started',in_progress:'In progress',draft:'Draft',submitted:'Submitted',approved:'Approved',rejected:'Rejected',complete:'Complete',returned:'Returned',queued:'Queued',stuck:'Needs attention'};
  function status(value){
    if(current!=='ar'||typeof value!=='string')return value;
    return t(statusLabels[value]||value);
  }
  function changed(){
    doc.documentElement.lang=current;doc.documentElement.dir=current==='ar'?'rtl':'ltr';
    doc.title=t('Signage system');
    var brand=doc.getElementById('app-title');if(brand)brand.textContent=t('Signage system');
    if(bar){bar.querySelector('[data-lang-status]').textContent=pending?t('Language will change on Home. Save your work before leaving this page.'):' ';bar.querySelectorAll('button[data-lang]').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.lang===current));});var group=bar.querySelector('[role=group]');group.setAttribute('aria-label',t('App language'));}
  }
  function apply(lang,rebuild){current=lang;pending=null;changed();if(rebuild)callbacks.forEach(function(fn){fn();});}
  function select(lang){
    if(!known(lang))return;set(key(),lang);
    if(!account||!root.location.hash||root.location.hash==='#home')apply(lang,true);
    else{pending=lang===current?null:lang;changed();}
  }
  function bindAccount(email){
    account=String(email||'').trim().toLowerCase();var saved=get(key());
    if(!known(saved)){var guest=get('signage.language.v1.guest');saved=known(guest)?guest:'en';if(account)set(key(),saved);}
    apply(saved,false);
  }
  function restoreHome(){if(pending)apply(pending,false);}
  function install(){
    if(configured)return;bar=doc.getElementById('app-language');if(!bar)return;configured=true;
    var group=doc.createElement('div');group.className='app-languages';group.setAttribute('role','group');
    [['en','English'],['ar','العربية']].forEach(function(x){var b=doc.createElement('button');b.type='button';b.dataset.lang=x[0];b.lang=x[0];b.dir=x[0]==='ar'?'rtl':'ltr';b.textContent=x[1];b.onclick=function(){select(x[0]);};group.appendChild(b);});
    var pendingText=doc.createElement('span');pendingText.dataset.langStatus='';pendingText.setAttribute('role','status');bar.append(group,pendingText);changed();
  }
  root.SignageLanguage={t:t,status:status,defaultArabic:function(en){return Object.hasOwn(dict,en)?dict[en]:en;},setArabicOverrides:function(data){overrides=Object.assign(Object.create(null),data);changed();},load:function(data){dict=Object.assign(Object.create(null),data);changed();},bindAccount:bindAccount,restoreHome:restoreHome,install:install,onChange:function(fn){callbacks.push(fn);},locale:function(){return current==='ar'?'ar-QA':'en-GB';},language:function(){return current;}};
  bindAccount('');
  if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',install,{once:true});else install();
})(window);
