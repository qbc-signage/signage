/* Display-only cues. Forms still own their existing save and submit actions. */
(function(A){
  'use strict';
  var h=A.h;
  A.formCues=function(o){
    var state=h('div',{class:'fc-state',role:'status'}), detail=h('div',{class:'fc-detail'});
    var items=h('ul'), heading=h('summary'), checks=h('details',{class:'fc-checks',hidden:''},heading,items);
    var panel=h('section',{class:'fc','aria-label':o.title},
      h('div',{class:'fc-kicker',text:o.title}),state,detail,checks);
    A.view.appendChild(panel);
    function set(el,v){if(el.textContent!==v)el.textContent=v;}
    function status(mode,title,body){panel.dataset.mode=mode;set(state,title);set(detail,body||'');}
    function show(itemsToShow,label){
      var prior=items.dataset.key,key=JSON.stringify(itemsToShow);
      if(key!==prior){items.dataset.key=key;items.replaceChildren();itemsToShow.forEach(function(s){items.appendChild(h('li',{text:s}));});}
      set(heading,label||'Details');
      checks.hidden=!itemsToShow.length;if(!itemsToShow.length)checks.open=false;
    }
    function jump(target,label){
      target.classList.add('fc-actions');target.tabIndex=-1;
      panel.appendChild(h('button',{type:'button',class:'fc-jump',text:label||'Go to actions',onclick:function(){target.focus({preventScroll:true});target.scrollIntoView({block:'start'});}}));
    }
    status(o.mode||'neutral',o.state||'',o.detail||'');
    return {status:status,checks:show,jump:jump};
  };
})(window.App);
