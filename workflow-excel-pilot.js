/* Version 1 staged workbook contract. This parser makes no writes. */
(function(root){
 'use strict';
 const VERSION='QBC-SIGNAGE-IMPORT/1';
 const map={
  Objects:{keys:['OBJECTID'],fields:{team:'text',zone:'text',lat:'lat',lng:'lng',sub_category:'text',defect_type:'text',pwa_eng_app:'text'},add:true},
  Surveys:{keys:['OBJECTID','survey_id'],fields:{post_height:'text',base_plate_size:'text',anchor_bolt_size:'text',foundation_size:'text',remarks:'text',inspection_date:'date'},add:true},
  Proposals:{keys:['OBJECTID','proposal_id'],fields:{batch:'text',inspection_date:'date'},add:true},
  Factory:{keys:['OBJECTID','proposal_id','factory_id'],fields:{s_no:'positive',lat:'lat',lng:'lng',pwa_eng:'text',fabrication_date:'date',installation_date:'date'},add:false},
  Installation:{keys:['OBJECTID','job_id'],fields:{notes:'text'},add:false},
  'Survey signs':{keys:['OBJECTID','survey_id','survey_sign_id','slot_no'],fields:{sign_id:'uuid',face_condition:'text',back_condition:'text',sign_size:'text',back_clip:'text'},add:true},
  'Proposal signs':{keys:['OBJECTID','proposal_id','proposal_sign_id'],fields:{qty:'positive',sign_action:'action',sign_size_mm:'positive',sign_size_l_mm:'positive',sign_size_w_mm:'positive',post_action:'action',post_qty:'nonnegative',post_type:'text',post_size_mm:'positive',foundation_action:'action',foundation_qty:'nonnegative',fnd_l_mm:'positive',fnd_w_mm:'positive',fnd_h_mm:'positive'},add:false},
  'Factory lines':{keys:['OBJECTID','proposal_id','factory_id','factory_item_id'],fields:{qty:'positive',face_ref:'text',shape:'text',material:'text',type:'text',size_mm:'text',post_type:'text',mounting_height_mm:'positive',height_mm:'positive',fnd_l_mm:'positive',fnd_w_mm:'positive',fnd_h_mm:'positive'},add:false},
  'Installation lines':{keys:['OBJECTID','job_id','install_item_id','proposal_sign_id'],fields:{sign_qty:'nonnegative',post_qty:'nonnegative',foundation_qty:'nonnegative',sign_size_mm:'text',sign_thickness_mm:'text',post_height_mm:'positive',post_mounting_height_mm:'positive',post_thickness_mm:'text',fnd_l_mm:'positive',fnd_w_mm:'positive',fnd_h_mm:'positive',scrap_sign_size:'text',scrap_post_size:'text',scrap_foundation_size:'text',remarks:'text'},add:true}
 };
 const typed=(v,type)=>{
  if(v==='[CLEAR]')return null;
  if(type==='action'){if(typeof v!=='string'||!['install','replace','none'].includes(v.toLowerCase()))throw Error('Choose Install, Replace or None.');return v.toLowerCase();}
  if(type==='uuid'){if(typeof v!=='string'||!uuid.test(v))throw Error('Use a sign catalogue UUID.');return v.toLowerCase();}
  if(type==='text'){
   if(typeof v!=='string'||v.length>1000)throw Error('Enter text (up to 1,000 characters).');return v;
  }
  if(type==='date'){
   if(v instanceof Date)v=v.toISOString().slice(0,10);
   if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw Error('Use a valid date, YYYY-MM-DD.');return v;
  }
  if(typeof v==='string'&&/^-?\d+(\.\d+)?$/.test(v))v=Number(v);
  if(typeof v!=='number'||!Number.isFinite(v)||(['positive','nonnegative'].includes(type)&&(!Number.isInteger(v)||v<(type==='positive'?1:0)||v>2147483647))||(type==='lat'&&Math.abs(v)>90)||(type==='lng'&&Math.abs(v)>180))throw Error('Enter a number within range.');return v;
 };
 const value=(v)=>{
  if(v===null||v===undefined)return '';
  if(typeof v==='string')return v.trim();
  if(typeof v==='number'||v instanceof Date)return v;
  throw Error('Use plain values only; formulas, hyperlinks, merged cells and rich text are not accepted.');
 };
 const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
 async function parse(deps,bytes){
  if(bytes.byteLength>2*1024*1024)throw Error('Workbook is larger than 2 MB. Split the batch.');
  const archive=await deps.JSZip.loadAsync(bytes);
  const entries=Object.values(archive.files).filter(f=>!f.dir);
  if(entries.length>64||entries.reduce((sum,f)=>sum+(f._data?.uncompressedSize??(25*1024*1024)),0)>20*1024*1024)throw Error('Workbook expands beyond the supported size. Split the batch.');
  if(Object.keys(archive.files).some(n=>/externalLinks|vbaProject|embeddings|activeX/i.test(n)))throw Error('External workbook links, macros and embedded files are not allowed.');
  const wb=new deps.ExcelJS.Workbook();await wb.xlsx.load(bytes);
  if(wb.worksheets.length!==1)throw Error('Use the one-sheet template for this section.');
  const ws=wb.worksheets[0], spec=Object.hasOwn(map,ws.name)&&map[ws.name];
  if(!spec||value(ws.getCell('A1').value)!==VERSION)throw Error('Unrecognized section or template version.');
  const mode=value(ws.getCell('B1').value);
  if(!['Add','Update'].includes(mode)||(mode==='Add'&&!spec.add))throw Error('Choose a supported mode: '+(spec.add?'Add or Update.':'Update only.'));
  const columns=[...spec.keys,...Object.keys(spec.fields)], seen=new Set(), positions=[];
  ws.getRow(2).eachCell((c,i)=>{const name=value(c.value);if(!columns.includes(name)||seen.has(name))throw Error('Unknown or duplicate column: '+name);seen.add(name);positions.push([name,i]);});
  if(!spec.keys.every(k=>seen.has(k)))throw Error('Missing identifier columns. Use the provided template.');
  if(ws.rowCount>202||ws.columnCount>columns.length||Object.keys(ws._merges||{}).length)throw Error('Use no more than 200 rows, no extra columns or merged cells.');
  const rows=[], problems=[], ids=new Map();
  for(let n=3;n<=ws.rowCount;n++){
   const row=ws.getRow(n), raw=Object.create(null);
   try{
    row.eachCell((c,i)=>{if(!positions.some(p=>p[1]===i))throw Error('A cell has no column heading.');});
    for(const [k,i] of positions)raw[k]=value(row.getCell(i).value);
    if(Object.values(raw).every(v=>v===''))continue;
    if(typeof raw.OBJECTID!=='string'||!raw.OBJECTID||raw.OBJECTID.length>128)throw Error('Enter OBJECTID as text to preserve leading zeros.');
    const key={objectid:raw.OBJECTID};
    for(const k of spec.keys.slice(1)){
     if(k==='slot_no'){
      if(mode==='Add') {if(!Number.isInteger(raw[k])||raw[k]<1||raw[k]>5)throw Error('Slot must be a whole number from 1 to 5.');key[k]=raw[k];}
      else if(raw[k]!=='')throw Error('Leave Slot blank on updates; existing line IDs do not change.');
      continue;
     }
     const required=(mode==='Update'&&!(ws.name==='Installation lines'&&k==='proposal_sign_id'))||(mode==='Add'&&((ws.name==='Survey signs'&&k==='survey_id')||(ws.name==='Installation lines'&&['job_id','proposal_sign_id'].includes(k))));
     if(required&&!(typeof raw[k]==='string'&&uuid.test(raw[k])))throw Error(k+' must contain the existing record UUID.');
     if(!required&&raw[k]!=='')throw Error(k+' must be blank when adding.');
     if(required)key[k]=raw[k].toLowerCase();
    }
    const id=ws.name==='Installation lines'&&mode==='Add'?key.job_id+':'+key.proposal_sign_id:key.slot_no?key.survey_id+':'+key.slot_no:key.survey_sign_id||key.proposal_sign_id||key.factory_item_id||key.install_item_id||(ws.name==='Factory'?key.proposal_id:key.survey_id||key.proposal_id||key.job_id||key.objectid);
    if(ids.has(id))throw Error('Duplicate key also on Excel row '+ids.get(id)+'.');
    ids.set(id,n);
    const patch={};
    for(const k of Object.keys(spec.fields))if(Object.hasOwn(raw,k)&&raw[k]!==''){
     if(k==='sign_id'&&mode!=='Add')throw Error('Replace a sign in the app so existing photo evidence cannot be reassigned.');
     if(k==='team'&&mode!=='Add')throw Error('Change team through the app, not Excel.');
     try{patch[k]=typed(raw[k],spec.fields[k]);}catch(e){throw Error(k+': '+e.message);}
    }
    rows.push({row:n,key,patch});
   }catch(e){problems.push({row:n,error:e.message});}
  }
  return {version:VERSION,section:ws.name,mode,rows,problems};
 }
 function editableIdentifiers(snapshot,section){
  const t=snapshot.tables,id=snapshot.objectid, one={OBJECTID:id};
  function fields(list,test,idKey,parent){return list.filter(test).map(x=>({...one,...(parent?.(x)||{}),[idKey]:x.id}));}
  const jobs=new Map(t.install_jobs.filter(j=>j.status==='in_progress').map(x=>[x.id,x]));
  const surveys=new Map(t.surveys.filter(s=>s.status==='in_progress').map(x=>[x.id,x]));
  const props=new Map(t.proposals.filter(p=>p.status==='draft'||p.status==='rejected').map(x=>[x.id,x]));
  const eligibleFactory=t.factory_records.filter(f=>!t.install_jobs.some(j=>j.cm_no===f.cm_no));
  const propForCM=new Map(t.proposals.filter(p=>p.status==='approved'||p.early_start&&p.early_start_approved_by).map(p=>[p.cm_no,p.id]));
  const fById=new Map(eligibleFactory.filter(f=>propForCM.has(f.cm_no)).map(f=>[f.id,propForCM.get(f.cm_no)]));
  switch(section){
   case 'Objects':return [one];
   case 'Surveys':return fields(t.surveys,x=>surveys.has(x.id),'survey_id');
   case 'Proposals':return fields(t.proposals,x=>x.status==='draft','proposal_id');
   case 'Factory':return fields(eligibleFactory,x=>fById.has(x.id),'factory_id',x=>({proposal_id:fById.get(x.id)}));
   case 'Installation':return fields(t.install_jobs,x=>jobs.has(x.id),'job_id');
   case 'Survey signs':return fields(t.survey_signs,x=>surveys.has(x.survey_id),'survey_sign_id',x=>({survey_id:x.survey_id}));
   case 'Proposal signs':return fields(t.proposal_signs,x=>props.has(x.proposal_id),'proposal_sign_id',x=>({proposal_id:x.proposal_id}));
   case 'Factory lines':return fields(t.factory_items,x=>fById.has(x.factory_id),'factory_item_id',x=>({factory_id:x.factory_id,proposal_id:fById.get(x.factory_id)}));
   case 'Installation lines':return fields(t.install_items,x=>jobs.has(x.job_id),'install_item_id',x=>({job_id:x.job_id}));
   default:return [];
  }
 }
 async function template(deps,section,mode,identifiers){
  if(!Object.hasOwn(map,section)||!['Add','Update'].includes(mode)||mode==='Add'&&!map[section].add)throw Error('Unsupported template.');
  const spec=map[section],wb=new deps.ExcelJS.Workbook(),ws=wb.addWorksheet(section,{views:[{state:'frozen',ySplit:2}]});
  ws.addRow([VERSION,mode]);ws.addRow([...spec.keys,...Object.keys(spec.fields)]);
  ws.getRow(2).eachCell((c,i)=>{
   const k=c.value, identity=i<=spec.keys.length, type=spec.fields[k];
   c.font={bold:true,color:{argb:'FFFFFFFF'}};
   c.fill={type:'pattern',pattern:'solid',fgColor:{argb:identity?'FF164A70':'FF286A56'}};
   c.alignment={vertical:'middle',wrapText:true};
   c.note=identity?(k==='OBJECTID'?'Enter the exact Object ID as text. Keep leading zeros.':k==='slot_no'?'Survey Add only: slot 1 is the main sign; slots 2 through 5 are plates. Leave blank for Update.':mode==='Update'?'Do not change the existing record ID. It identifies the row to update.':'Use the parent record ID if the Add instructions require it; leave the new record ID blank.'):
    (type==='date'?'YYYY-MM-DD. ':type==='action'?'Install, Replace or None. ':type==='positive'?'Enter a positive whole number. ':type==='nonnegative'?'Enter zero or a positive whole number. ':'')+(mode==='Update'?'Leave blank to keep the current value. Use [CLEAR] only for an optional value you intend to remove.':'Leave optional fields blank.');
  });
  ws.getRow(2).height=32;
  ws.autoFilter={from:{row:2,column:1},to:{row:2,column:spec.keys.length+Object.keys(spec.fields).length}};
  if(identifiers?.length>200)throw Error('More than 200 eligible rows; use smaller batches.');
  for(const ids of identifiers||[])ws.addRow(spec.keys.map(k=>ids[k]??null));
  ws.columns.forEach((col,i)=>{col.width=i<spec.keys.length?38:22;if((i<spec.keys.length&&spec.keys[i]!=='slot_no')||spec.fields[col.values[2]]==='text')col.numFmt='@';});
  return wb.xlsx.writeBuffer();
 }
 const api={VERSION,map,parse,template,editableIdentifiers};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.SignageExcelImport=api;
})(typeof window==='object'?window:globalThis);

/* LOCAL REVIEW ONLY. Does not replace existing asset/catalogue import. */
(function(root){
 'use strict';
 const A=root.App,h=A.h,X=root.SignageExcelImport;
 A.pages.catalog.push({key:'workflow_import',label:'Workflow Excel import (pilot)',hash:'#workflow-import',roles:['head_manager'],grey:true});
 const deps={ExcelJS:root.ExcelJS,JSZip:root.JSZip};
 async function rpc(name,args){const r=await A.db.rpc(name,args);if(r.error)throw r.error;return r.data;}
 function download(name,bytes,mime){const url=URL.createObjectURL(new Blob([bytes],{type:mime}));const a=h('a',{href:url,download:name});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
 function show(){
  A.clear();if(A.getMe()?.role!=='head_manager')return;
  const section=h('select'),mode=h('select'), file=h('input',{type:'file',accept:'.xlsx'}), status=h('p',{role:'status',class:'note'}), result=h('div');
  const objectInput=h('input',{type:'text',autocomplete:'off',placeholder:window.SignageLanguage.t("Optional for blank template")});
  const previewBtn=h('button',{text:window.SignageLanguage.t("Preview workbook"),type:'button',disabled:'disabled'}), templateBtn=h('button',{text:window.SignageLanguage.t("Download template"),type:'button'});
  const field=(label,input)=>h('label',{class:'fld'},h('span',{text:label}),input);
  const T=root.SignageLanguage.t;
  const option=t=>h('option',{text:T(t),value:t});
  Object.keys(X.map).forEach(s=>section.append(option(s)));
  let serial=0,locked=false;
  function invalidate(){serial++;result.replaceChildren();status.textContent=''; previewBtn.disabled=locked||file.files.length!==1;}
  function updateModes(){mode.replaceChildren(...(X.map[section.value].add?['Add','Update']:['Update']).map(option));syncMode();invalidate();}
  function syncMode(){objectInput.disabled=locked||mode.value!=='Update';}
  section.onchange=updateModes;mode.onchange=()=>{syncMode();invalidate();};file.onchange=invalidate;
  updateModes();
  templateBtn.onclick=async()=>{
   if(locked)return;lock(true);status.textContent=window.SignageLanguage.t("Preparing template…");
   try{
    const s=section.value,m=mode.value,id=objectInput.value.trim();let ids;
    if(m==='Update'&&id){const snap=await rpc('export_object_snapshot',{p_objectid:id});ids=X.editableIdentifiers(snap,s);if(!ids.length)throw Error('No eligible records for this object and section.');}
    download('Signage-'+s+'-'+m+'.xlsx',await X.template(deps,s,m,ids),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    status.textContent=id&&m==='Update'?window.SignageLanguage.t("{1} eligible record(s) included. Change only editable columns; keep the IDs.",(ids.length)):window.SignageLanguage.t("Blank template downloaded.");
   }
   catch(e){status.textContent=e.message;}finally{lock(false);}
  };
  function reportRows(rows){
   result.replaceChildren();const counts={Create:0,Update:0,Unchanged:0,Blocked:0,Derived:0};rows.forEach(r=>counts[r.result]++);
   result.append(h('h3',{text:window.SignageLanguage.t("Preview")}),h('p',{text:Object.keys(counts).map(k=>T(k)+': '+counts[k]).join(' · ')}));
   rows.forEach(r=>{
    const card=h('div',{class:'card2'},h('b',{text:(r.result==='Derived'?T('Generated work description'):T('Excel row {1} · {2}',r.row,T(r.result)))+(r.key?.objectid?' · '+r.key.objectid:'')}));
    if(r.error)card.append(h('p',{class:'bad',text:T(r.error)}));
    const value=v=>v==null?T('Blank'):String(v);
    for(const k of Object.keys(r.new||{})) card.append(A.row(k.replaceAll('_',' '),r.result==='Create'?value(r.new[k]):value(r.old[k])+' → '+value(r.new[k])));
    if(r.seed_lines?.length) card.append(h('p',{class:'note',text:window.SignageLanguage.t("{1} draft sign line(s) copied from the submitted survey.",(r.seed_lines.length))}));
    result.append(card);
   });
   const blocked=rows.filter(r=>r.result==='Blocked');
   if(blocked.length)result.append(h('button',{type:'button',text:window.SignageLanguage.t("Download row errors"),onclick:async()=>{
    const wb=new deps.ExcelJS.Workbook(),ws=wb.addWorksheet('Row errors');ws.addRow(['Excel row','Object ID','Problem']);blocked.forEach(r=>ws.addRow([r.row,r.key?.objectid||'',r.error]));
    download('signage-import-errors.xlsx',await wb.xlsx.writeBuffer(),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
   }}));
  }
  function lock(b){locked=b;templateBtn.disabled=b;section.disabled=b;mode.disabled=b;file.disabled=b;syncMode();previewBtn.disabled=b||file.files.length!==1;}
  previewBtn.onclick=async()=>{
   if(locked||!file.files.length)return;
   const run=++serial;lock(true);result.replaceChildren();status.textContent=window.SignageLanguage.t("Reading workbook…");
   try{
    const data=await X.parse(deps,await file.files[0].arrayBuffer());
    if(data.section!==section.value||data.mode!==mode.value)throw Error('The file does not match the selected section and mode.');
    if(run!==serial)return;
    if(data.problems.length){reportRows(data.problems.map(r=>({...r,result:'Blocked'})));status.textContent=window.SignageLanguage.t("Fix the workbook errors before previewing the database changes.");return;}
    const p=await rpc('excel_import_preview',{p_payload:data});if(run!==serial)return;
    reportRows(p.rows);status.textContent=p.batch_id?window.SignageLanguage.t("Review each change below. Nothing has been saved."):window.SignageLanguage.t("Nothing can be committed from this preview.");
    if(!p.batch_id)return;
    const confirmInput=h('input',{type:'text',autocomplete:'off'}), apply=h('button',{type:'button',text:window.SignageLanguage.t("Apply reviewed batch"),disabled:'disabled'});
    const refresh=()=>{apply.disabled=confirmInput.value!=='APPLY';apply.style.opacity=apply.disabled?'0.45':'1';apply.style.cursor=apply.disabled?'not-allowed':'pointer';};
    confirmInput.oninput=refresh;refresh();
    apply.onclick=async()=>{
     if(locked||run!==serial||confirmInput.value!=='APPLY')return;
     lock(true);apply.disabled=true;confirmInput.disabled=true;status.textContent=window.SignageLanguage.t("Applying reviewed batch…");
     try{const saved=await rpc('excel_import_commit',{p_batch:p.batch_id,p_confirm:confirmInput.value});++serial;result.replaceChildren();status.textContent=window.SignageLanguage.t("Saved {1} row(s).",(saved.rows_written));}
     catch(e){status.textContent=window.SignageLanguage.t("{1} Preview the workbook again before retrying.",(e.message||'Import failed.'));}
     finally{lock(false);}
    };
    result.append(h('div',{class:'card2'},field(window.SignageLanguage.t("Type APPLY to confirm"),confirmInput),apply));
   }catch(e){status.textContent=T(e.message)||window.SignageLanguage.t("Could not preview workbook.");}
   finally{lock(false);}
  };
  A.view.append(h('h2',{text:window.SignageLanguage.t("Workflow Excel import")}),h('p',{text:window.SignageLanguage.t("Choose a section and mode. Blank cells leave existing values unchanged. Use [CLEAR] only for an optional value you intend to remove. Submission, approvals, assignments and closing stay in the app.")}),h('div',{class:'card2'},field(window.SignageLanguage.t("Section"),section),field(window.SignageLanguage.t("Mode"),mode),field(window.SignageLanguage.t("Object ID for Update template"),objectInput),templateBtn,field(window.SignageLanguage.t("Workbook"),file),previewBtn),status,result);
 }
 A.routes.push({hash:'#workflow-import',page:'workflow_import',fn:show});
})(window);
