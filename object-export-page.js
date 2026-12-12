/* Read-only one-object export. The RPC checks the user's current active role. */
(function(root){
  'use strict';
  var A=root.App, h=A.h;
  var groups=[['Object',['assets']],['Survey',['surveys','survey_signs']],['Proposal',['proposals','proposal_signs','proposal_plate_refs','proposal_versions']],['Factory',['factory_records','factory_items']],['Installation, review and scrap',['install_jobs','install_items']],['Photo register',['photos']]];
  async function preview(id){
    var r=await A.db.rpc('export_object_snapshot',{p_objectid:id});
    if(r.error) throw r.error;
    return r.data;
  }
  function show(){
    A.clear();
    if(A.getMe()?.role!=='head_manager') return;
    var input=h('input',{type:'text',autocomplete:'off',required:'required'}), button=h('button',{type:'submit',text:'Review object'}),
      form=h('form',null,h('label',{class:'fld'},h('span',{text:'Object ID'}),input),button), summary=h('div'), status=h('p',{class:'note',role:'status'});
    A.view.appendChild(h('h2',{text:'Object backup export'}));
    A.view.appendChild(h('p',{text:'Download a ZIP with separate Excel files and the available photo evidence for one object. Export does not change any records or Drive files.'}));
    A.view.appendChild(form); A.view.appendChild(summary); A.view.appendChild(status);
    input.addEventListener('input',function(){summary.replaceChildren();status.textContent='';});
    form.onsubmit=async function(e){
      e.preventDefault(); var id=input.value.trim(); if(!id)return;
      button.disabled=true; input.disabled=true; summary.replaceChildren();status.textContent='Checking object…';
      try{
        var s=await preview(id), t=s.tables, card=h('div',{class:'card2'},h('h3',{text:id})),
          list=h('dl'), removed=t.photos.filter(function(p){return !!p.removed_at;}).length;
        groups.forEach(function(g){
          var n=g[1].reduce(function(total,k){return total+t[k].length;},0);
          list.appendChild(A.row(g[0],n+' '+(n===1?'row':'rows')));
        });
        card.appendChild(list);
        if(removed) card.appendChild(h('p',{class:'note',text:removed+' previously removed photo record(s) are listed in Excel. A removed photo may no longer have a file.'}));
        var exportBtn=h('button',{type:'button',text:'Download Excel and photos ZIP'});
        card.appendChild(exportBtn);summary.appendChild(card);status.textContent='';
        exportBtn.onclick=async function(){
          exportBtn.disabled=true;button.disabled=true;input.disabled=true;status.textContent='Checking for changes…';
          try{
            var fresh=await preview(id);
            if(JSON.stringify(s)!==JSON.stringify(fresh)) throw new Error('Records changed since the preview. Review the object again.');
            var files=[], unavailable=0;
            for(var p of t.photos){
              try{
                if(!p.drive_file_id)throw new Error('No Drive file');
                status.textContent='Reading photo evidence ('+(files.length+unavailable+1)+' of '+t.photos.length+')…';
                var url=await root.Photos.dataUrl(A.db,p.drive_file_id);
                if(!/^data:image\/jpeg;base64,/.test(url)) throw new Error('Not a JPEG');
                var data=Uint8Array.from(atob(url.split(',')[1]),function(c){return c.charCodeAt(0);});
                if(data.length<4||data[0]!==255||data[1]!==216)throw new Error('Unreadable JPEG');
                files.push({id:p.id,name:p.id+'.jpg',data:data});
              }catch(err){if(!p.removed_at)throw new Error('A current photo is unavailable. No ZIP was downloaded. '+(err.auth?'Sign in again and retry.':'Try again after the photo can be opened.')); unavailable++;}
            }
            var archive=await root.ObjectExport.build({ExcelJS:root.ExcelJS,JSZip:root.JSZip},s,files);
            await root.ObjectExport.verify({ExcelJS:root.ExcelJS,JSZip:root.JSZip},archive.zip,id);
            var blobUrl=URL.createObjectURL(new Blob([archive.zip],{type:'application/zip'}));
            var link=h('a',{href:blobUrl,download:'object-'+id.replace(/[^a-zA-Z0-9_-]/g,'_')+'.zip'});
            document.body.appendChild(link);link.click();link.remove();setTimeout(function(){URL.revokeObjectURL(blobUrl);},30000);
            status.textContent='Download started.'+(unavailable?' '+unavailable+' removed photo file(s) were unavailable; their records are in the ZIP.':'');
          }catch(err){status.textContent=err.message||'Export failed.';}
          finally{exportBtn.disabled=false;button.disabled=false;input.disabled=false;}
        };
      }catch(err){status.textContent=err.message||'Could not read this object.';}
      finally{button.disabled=false;input.disabled=false;}
    };
  }
  A.routes.push({hash:'#object-export',page:'object_export',fn:show});
})(window);
