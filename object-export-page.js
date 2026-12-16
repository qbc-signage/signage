(function(root){'use strict';
const sections={'Object.xlsx':[['Objects','assets']],'Survey.xlsx':[['Surveys','surveys'],['Survey signs','survey_signs']],'Proposal.xlsx':[['Proposals','proposals'],['Signs','proposal_signs'],['Plate references','proposal_plate_refs'],['Versions','proposal_versions']],'Factory.xlsx':[['Records','factory_records'],['Items','factory_items']],'Installation.xlsx':[['Jobs','install_jobs'],['Items','install_items']],'Photos.xlsx':[['Register','photos']]};
const MAX={objects:50,rows:5000,raw:3*1024*1024,photo:1024*1024,volume:8*1024*1024,photosPerVolume:40,photosTotal:400};
function filter(list,q='',zone=''){q=q.trim().toLowerCase();return list.filter(r=>(!zone||(zone==='<unassigned>'?r.zone==null:r.zone===zone))&&(!q||[r.id,...r.cms].some(x=>x.toLowerCase().includes(q))));}
function selection(list,{scope,q='',zone='',id='',cm='',survey=false}){
 const matched=filter(list,q,zone);
 if(scope==='all')return {scope,ids:list.map(x=>x.id),description:'All objects (ignores filters)'};
 if(scope==='filtered')return {scope,ids:matched.map(x=>x.id),description:'Matching objects and all their CMs',q,zone};
 if(scope==='cm'){const e=matched.filter(x=>x.cms.includes(cm));if(e.length!==1)throw Error('Select one exact matching CM.');return {scope,ids:[e[0].id],cm,survey:!!survey,description:'Exact CM '+cm+(survey?' with shared survey':' without shared survey')};}
 throw Error('Select an export scope.');
}
const rawBytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
async function workbookZip(deps,snapshots,plan){
 const {ExcelJS,JSZip}=deps;const list=snapshots;if(list.length===0||list.length>MAX.objects||list.length!==plan.ids.length||list.some((s,i)=>s.objectid!==plan.ids[i]||(plan.scope==='cm'&&s.cm!==plan.cm)))throw Error('Selection changed or too many objects. Choose a smaller filter.');
 const raw=list.reduce((a,x)=>a+rawBytes(x),0),n=list.reduce((a,s)=>a+Object.values(s.tables).reduce((b,x)=>b+x.length,0),0);if(raw>MAX.raw||n>MAX.rows)throw Error('Data export is too large. Choose a smaller filter.');
 const zip=new JSZip();const rowCounts={};
 for(const [file,sheets] of Object.entries(sections)){const wb=new ExcelJS.Workbook();for(const [name,table] of sheets){const rows=list.flatMap(s=>(s.tables[table]||[]).map(r=>({...r,export_objectid:s.objectid})));rowCounts[table]=rows.length;const headers=['export_objectid',...new Set(rows.flatMap(r=>Object.keys(r).filter(k=>k!=='export_objectid')))];const ws=wb.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});ws.addRow(headers);for(const r of rows)ws.addRow(headers.map(k=>r[k]==null?null:typeof r[k]==='object'?JSON.stringify(r[k]):r[k]));ws.autoFilter={from:{row:1,column:1},to:{row:1,column:headers.length}};ws.getRow(1).font={bold:true};ws.columns.forEach(c=>c.width=22);}
 zip.file(file,await wb.xlsx.writeBuffer());}
 zip.file('manifest.json',JSON.stringify({format:'workflow-data-export-v1',plan,rowCounts,photo_binaries_included:false,cm_history_bodies_omitted:plan.scope==='cm',created_at:new Date().toISOString()},null,2));
 return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
function photoPlans(snaps){const items=snaps.flatMap(s=>(s.tables.photos||[]).filter(r=>!r.removed_at||r.drive_file_id).map(r=>({...r,object:s.objectid})));if(items.length>MAX.photosTotal)throw Error('Photo selection too large. Use a smaller filter.');return Array.from({length:Math.ceil(items.length/MAX.photosPerVolume)},(_,i)=>items.slice(i*MAX.photosPerVolume,(i+1)*MAX.photosPerVolume));}
async function photoVolume(JSZip,items,read,start,scope){const z=new JSZip(),loaded=[],missing=[];let bytes=0,next=start;
 for(;next<items.length;next++){const p=items[next];let b;try{b=await read(p.drive_file_id);if(!b||b.length<4||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)throw Error('No valid JPEG');}catch(e){if(!p.removed_at)throw Error('A current photo is unavailable. No file was downloaded for this volume.');missing.push(p.id);continue;}
 if(b.length>MAX.photo)throw Error('A photo exceeds 1 MiB. No file was downloaded for this volume.');if(bytes+b.length>MAX.volume)break;bytes+=b.length;
 if(!/^[a-f0-9-]{36}$/i.test(p.id))throw Error('Invalid photo reference.');z.file('photos/'+p.id+'.jpg',b);loaded.push({id:p.id,objectid:p.object,bytes:b.length});}
 z.file('manifest.json',JSON.stringify({format:'workflow-photo-volume-v1',scope,from:start+1,through:next,photos:loaded,unavailable_removed_ids:missing},null,2));const zip=await z.generateAsync({type:'uint8array',compression:'STORE'});if(zip.length>MAX.volume+65536)throw Error('Photo volume too large.');return {zip,next,count:loaded.length};}
const api={filter,selection,workbookZip,photoPlans,photoVolume,MAX};if(typeof module==='object'&&module.exports)module.exports=api;else root.WorkflowReadExport=api;
})(typeof window==='object'?window:globalThis);
/* Insert after the existing one-object form; no route replacement. */
(function(root){'use strict';
root.attachWorkflowExportPanel=function(A,container,openObject){
 const h=A.h,W=root.WorkflowReadExport,make=(tag,text)=>h(tag,{text}), label=(text,input)=>h('label',{class:'fld'},make('span',text),input);
 const input=h('input',{type:'search',placeholder:window.SignageLanguage.t("Search Object ID or CM number")}),zone=h('select'),cm=h('select'), shared=h('input',{type:'checkbox'}), photos=h('input',{type:'checkbox'}), out=h('div'), list=h('div'), status=h('p',{role:'status',class:'note'}), buttons=h('div');
 let items=[],rev=0,review=null,snaps=[],blocks=[],busy=false,block=0,offset=0;
 function showOptions(el,opts){el.replaceChildren(...opts.map(([v,t])=>h('option',{value:v,text:t})));}
 async function rpc(name,args){const r=await A.db.rpc(name,args);if(r.error)throw r.error;return r.data;}
 function redraw(){rev++;review=null;snaps=[];out.replaceChildren();status.textContent='';list.replaceChildren();const matched=W.filter(items,input.value,zone.value), prev=cm.value;showOptions(cm,[['','Choose exact CM'],...matched.flatMap(r=>r.cms.map(c=>[c,c+' · '+r.id]))]);if([...cm.options].some(o=>o.value===prev))cm.value=prev;
 list.append(make('p',matched.length+' matching object(s)'));
 if(matched.length>50)list.append(make('p','Showing the first 50 results. Narrow your search to review a download.'));
 for(const r of matched.slice(0,50)){const row=h('div',{class:'card2'},make('p',r.id+' · '+(r.zone||'Unassigned')+' · '+(r.cms.join(', ')||'No CM')));if(openObject)row.append(h('button',{type:'button',text:window.SignageLanguage.t("Review object backup: {1}",(r.id)),onclick:()=>openObject(r.id)}));list.append(row);}
 }
 const download=(name,raw)=>{const u=URL.createObjectURL(new Blob([raw],{type:'application/zip'})),a=h('a',{href:u,download:name});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);};
 async function run(scope){if(busy)return;busy=true;const version=++rev;review=null;out.replaceChildren();status.textContent=window.SignageLanguage.t("Checking selection…");try{
  const plan=W.selection(items,{scope,q:input.value,zone:zone.value,cm:cm.value,survey:shared.checked});if(!plan.ids.length||plan.ids.length>W.MAX.objects)throw Error('Choose 1 to '+W.MAX.objects+' objects using filters.');
  const fresh=await rpc('export_workflow_directory');const now=W.selection(fresh,{scope,q:input.value,zone:zone.value,cm:cm.value,survey:shared.checked});if(JSON.stringify(now.ids)!==JSON.stringify(plan.ids))throw Error('Matching objects changed. Reopen this page and check filters.');
  if(version!==rev)return;review=plan;status.textContent=window.SignageLanguage.t("Selection ready.");const includes=photos.checked;const info=make('p',plan.ids.length+' object(s): '+plan.ids.join(', '));info.style.overflowWrap='anywhere';out.append(make('h3',plan.description),info,make('p',includes?'Excel ZIP contains data and a photo register. Photo files are separate, optional volumes below.':'Excel ZIP contains data and a photo register, without photo files.'));
  if(scope==='cm')out.append(make('p','Other CMs are excluded. Proposal version summaries are included; historical snapshot bodies are omitted.'));
  const excel=h('button',{type:'button',text:window.SignageLanguage.t("Download Excel ZIP")}), next=h('button',{type:'button',text:window.SignageLanguage.t("Download next photo volume"),disabled:'disabled'});out.append(excel);if(includes)out.append(next,make('p','Download each volume separately; a current photo that cannot be opened stops its volume.'));
  async function sameSelection(){const f=await rpc('export_workflow_directory');const p=W.selection(f,{scope,q:plan.q||'',zone:plan.zone||'',cm:plan.cm||'',survey:plan.survey});if(JSON.stringify(p.ids)!==JSON.stringify(plan.ids))throw Error('Matching objects changed. Review again.');}
  const readSnapshot=id=>plan.scope==='cm'?rpc('export_exact_cm',{p_cm:plan.cm,p_include_shared_survey:plan.survey}):rpc('export_object_snapshot',{p_objectid:id});
  excel.onclick=async()=>{if(busy||review!==plan)return;busy=true;next.disabled=true;snaps=[];blocks=[];status.textContent=window.SignageLanguage.t("Preparing Excel files…");try{await sameSelection();const packet=[];let size=0;for(const id of plan.ids){const s=await readSnapshot(id);size+=new TextEncoder().encode(JSON.stringify(s)).length;if(size>W.MAX.raw)throw Error('Data exceeds the download size limit. Choose a smaller filter.');packet.push(s);}const bin=await W.workbookZip({ExcelJS:root.ExcelJS,JSZip:root.JSZip},packet,plan);if(review!==plan)return;download('signage-workflow-data.zip',bin);snaps=packet;status.textContent=window.SignageLanguage.t("Excel download started.");if(includes){blocks=W.photoPlans(snaps);block=0;offset=0;next.disabled=!blocks.length;if(!blocks.length)status.textContent+=' No photo files in this selection.';}}catch(e){status.textContent=(snaps.length?'Excel download started; photo volumes not available: ':'No Excel ZIP downloaded. ')+e.message;}finally{busy=false;}};
  next.onclick=async()=>{if(busy||review!==plan||!blocks[block])return;busy=true;next.disabled=true;status.textContent=window.SignageLanguage.t("Reading photo files…");try{await sameSelection();for(const id of new Set(blocks[block].map(p=>p.object))){if(JSON.stringify(await readSnapshot(id))!==JSON.stringify(snaps.find(s=>s.objectid===id)))throw Error('Photo records changed. Review and download a fresh selection.');}const v=await W.photoVolume(root.JSZip,blocks[block],async id=>{const u=await root.Photos.dataUrl(A.db,id);if(!u.startsWith('data:image/jpeg;base64,'))throw Error('Invalid photo');const data=u.split(',')[1];if(data.length>Math.ceil(W.MAX.photo/3)*4)throw Error('Photo too large');return Uint8Array.from(atob(data),c=>c.charCodeAt(0));},offset,plan);if(review!==plan)return;download('signage-photos-'+(block+1)+'-'+(offset+1)+'.zip',v.zip);offset=v.next;if(offset>=blocks[block].length){block++;offset=0;}status.textContent=window.SignageLanguage.t("Photo volume download started.{1}",(blocks[block]?' Select next to continue.':' All requested volumes finished.'));}catch(e){status.textContent=window.SignageLanguage.t("Photo export incomplete. This volume was not downloaded. {1}",(e.message));}finally{busy=false;next.disabled=!blocks[block];}};
 }catch(e){status.textContent=e.message;}finally{busy=false;}}
 input.oninput=redraw;zone.onchange=redraw;[cm,shared,photos].forEach(e=>e.onchange=()=>{rev++;review=null;out.replaceChildren();status.textContent=window.SignageLanguage.t("Selection changed. Review again.");});
 buttons.append(...[['Review all data (ignores filters)','all'],['Review filtered objects','filtered'],['Review exact CM only','cm']].map(([text,key])=>h('button',{type:'button',text,onclick:()=>run(key)})));
 const section=h('section',{class:'card2'});section.append(make('h2','Search and download workflow data'),make('p','Search by Object ID or CM number, or filter by the object’s current Zone. Filtered object exports include all their CMs. Use exact CM to exclude siblings.'),label('Search',input),label('Zone',zone),list,label('Exact CM',cm),h('label',null,shared,make('span',' Include shared object survey in exact CM export')),h('br'),h('label',null,photos,make('span',' Offer separate photo volumes')),buttons,out,status);container.append(section);
 if(A.getMe()?.role!=='head_manager'){section.remove();return;}status.textContent=window.SignageLanguage.t("Loading export directory…");rpc('export_workflow_directory').then(data=>{items=data;showOptions(zone,[['','All zones'],...Array.from(new Set(data.map(r=>r.zone))).sort().map(z=>[z||'<unassigned>',z||'Unassigned'])]);redraw();}).catch(e=>status.textContent=e.message);
};
})(window);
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
    var input=h('input',{type:'text',autocomplete:'off',required:'required'}), button=h('button',{type:'submit',text:window.SignageLanguage.t("Review object")}),
      form=h('form',null,h('label',{class:'fld'},h('span',{text:window.SignageLanguage.t("Object ID")}),input),button), summary=h('div'), status=h('p',{class:'note',role:'status'});
    A.view.appendChild(h('h2',{text:window.SignageLanguage.t("Object backup export")}));
    A.view.appendChild(h('p',{text:window.SignageLanguage.t("Download a ZIP with separate Excel files and the available photo evidence for one object. Export does not change any records or Drive files.")}));
    A.view.appendChild(form); A.view.appendChild(summary); A.view.appendChild(status);
    input.addEventListener('input',function(){summary.replaceChildren();status.textContent='';});
    form.onsubmit=async function(e){
      e.preventDefault(); var id=input.value.trim(); if(!id)return;
      button.disabled=true; input.disabled=true; summary.replaceChildren();status.textContent=window.SignageLanguage.t("Checking object…");
      try{
        var s=await preview(id), t=s.tables, card=h('div',{class:'card2'},h('h3',{text:id})),
          list=h('dl'), removed=t.photos.filter(function(p){return !!p.removed_at;}).length;
        groups.forEach(function(g){
          var n=g[1].reduce(function(total,k){return total+t[k].length;},0);
          list.appendChild(A.row(g[0],n+' '+(n===1?'row':'rows')));
        });
        card.appendChild(list);
        if(removed) card.appendChild(h('p',{class:'note',text:window.SignageLanguage.t("{1} previously removed photo record(s) are listed in Excel. A removed photo may no longer have a file.",(removed))}));
        var exportBtn=h('button',{type:'button',text:window.SignageLanguage.t("Download Excel and photos ZIP")});
        card.appendChild(exportBtn);summary.appendChild(card);status.textContent='';
        exportBtn.onclick=async function(){
          exportBtn.disabled=true;button.disabled=true;input.disabled=true;status.textContent=window.SignageLanguage.t("Checking for changes…");
          try{
            var fresh=await preview(id);
            if(JSON.stringify(s)!==JSON.stringify(fresh)) throw new Error('Records changed since the preview. Review the object again.');
            var files=[], unavailable=0;
            for(var p of t.photos){
              try{
                if(!p.drive_file_id)throw new Error('No Drive file');
                status.textContent=window.SignageLanguage.t("Reading photo evidence ({1} of {2})…",(files.length+unavailable+1),(t.photos.length));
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
            status.textContent=window.SignageLanguage.t("Download started.{1}",(unavailable?' '+unavailable+' removed photo file(s) were unavailable; their records are in the ZIP.':''));
          }catch(err){status.textContent=err.message||window.SignageLanguage.t("Export failed.");}
          finally{exportBtn.disabled=false;button.disabled=false;input.disabled=false;}
        };
      }catch(err){status.textContent=err.message||window.SignageLanguage.t("Could not read this object.");}
      finally{button.disabled=false;input.disabled=false;}
    };
    if(root.attachWorkflowExportPanel) root.attachWorkflowExportPanel(A,A.view,function(id){
      if(button.disabled||input.disabled)return;
      input.value=id;input.dispatchEvent(new Event('input'));form.scrollIntoView({block:'start'});form.requestSubmit(button);
    });
  }
  A.routes.push({hash:'#object-export',page:'object_export',fn:show});
})(window);
