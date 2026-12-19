/* Preview registry: use stable field keys, not translated labels, for each team form. */
(function(root){
'use strict';
const field=(group,key,label,{required=false,lock='',applies=''}={})=>({id:'field:'+key,group,key,label,kind:'field',initial:required?'required':'optional',lock,applies});
const many=(group,entries)=>entries.map(([key,label,opts])=>field(group,key,label,opts));
const lock=(why,required=true)=>({required,lock:why});
const surveyPhotoWaived={lock:'Keep visible so the surveyor can report a missing sign or post and use the existing photo exception.'};
const survey=[
 ...many('Identification',[['main_sign','Main sign reference',lock('The proposal needs an identified main sign.')],['plate_ref','Additional plate references',{...lock('Keep visible so plates already recorded on the site do not disappear.',false),applies:'Only when a plate exists; uses the same detail rules as the main sign.'}],['gps','Submit location',lock('Required for the field Survey team. Office survey entry is a separate existing workflow.')]]),
 ...many('Main sign and plates',[['face_condition','Sign face condition',surveyPhotoWaived],['sign_size','Sign size (mm)'],['back_condition','Back of sign condition',surveyPhotoWaived],['back_clip','Back clip']]),
 ...many('Post and foundation',[['post_condition','Post condition',surveyPhotoWaived],['post_height','Post height'],['base_plate_condition','Base plate condition'],['base_plate_size','Base plate size'],['anchor_bolt_condition','Anchor bolt condition'],['anchor_bolt_size','Anchor bolt size'],['foundation_condition','Foundation condition'],['foundation_size','Foundation size']]),
 ...many('Other details',[['fixing_type','Fixing type'],['cap','Cap'],['grouting','Grouting'],['remarks','Remarks'],['inspection_date','Inspection date']])];
const qty=lock('Installation quantities must still match the proposal and Factory handover.');
const removed=['sign','post','foundation'];
const install=[
 ...many('Sign',[['sign_qty','Installed sign quantity',qty],['sign_size_mm','Sign size (mm)'],['sign_thickness_mm','Sign thickness (mm)']]),
 ...many('Post',[['post_qty','Installed post quantity',qty],['post_height_mm','Post height (mm)'],['post_mounting_height_mm','Mounting height (mm)'],['post_thickness_mm','Post thickness (mm)']]),
 ...many('Foundation',[['foundation_qty','Installed foundation quantity',qty],['fnd_l_mm','Foundation length (mm)'],['fnd_w_mm','Foundation width (mm)'],['fnd_h_mm','Foundation height (mm)']]),
 ...removed.flatMap(part=>many('Removed (scrap)',[[`scrap_${part}`,`Record ${part} removed`,lock('This answer controls the matching removal fields and evidence.',false)],[`scrap_${part}_qty`,`Removed ${part} quantity`,lock('The count determines how many photos to collect when this part is removed.')],[`scrap_${part}_size`,`Removed ${part} size`,lock('The current submission check requires the size when this part is removed.')]])),
 field('Other details','notes','Notes')];
const factoryQty=lock('Factory quantities are handed to Installation; zero or blank for an unmade support keeps its current meaning.',false);
const factory=[
 ...many('Work order',[['cm_no','CM number',lock('Read-only work-order identifier.')],['objectid','OBJECTID',lock('Read-only asset identifier.')],['s_no','Serial number'],['cm_status','CM status'],['zone','Zone'],['lat','Latitude'],['lng','Longitude'],['pwa_eng','PWA engineer'],['fabrication_date','Fabrication date'],['installation_date','Installation date']]),
 ...many('Sign',[['sign.face_ref','Sign face reference'],['sign.shape','Shape'],['sign.material','Material'],['sign.type','Type'],['sign.size_mm','Sign size (mm)'],['sign.qty','Sign quantity',lock('A positive sign quantity is needed before handover.')]]),
 ...many('Post',[['post.qty','Post quantity',factoryQty],['post.post_type','Post type'],['post.mounting_height_mm','Mounting height (mm)'],['post.height_mm','Post height (mm)']]),
 ...many('Foundation',[['foundation.qty','Foundation quantity',factoryQty],['foundation.fnd_l_mm','Foundation length (mm)'],['foundation.fnd_w_mm','Foundation width (mm)'],['foundation.fnd_h_mm','Foundation height (mm)']]),
 field('Handover','handover_team','Receiving Installation team',{...lock('Factory must pick one real, active Installation team to hand a CM over.'),applies:'At handover, not on Save draft.'})];
const tests=[['reflectivity','Reflective test','A tester photo and verified readings stay together. Existing pilot permission and reflectivity rules are unchanged.'],['chromaticity','Chromaticity test','A tester photo, chosen colour and verified Y/x/y stay together. Existing pilot access is unchanged.']].map(([key,label,applies])=>({id:'test:'+key,kind:'test',group:'Meter tests',key,label,initial:'optional',applies}));
const formTitles={survey:'Survey',install:'Installation and Removed',factory:'Factory'};
function catalogue(flow,rows){
 const fields={survey,install,factory}[flow];if(!fields)return [];
 const photo=(rows||[]).filter(r=>flow==='survey'?r.owner_type==='survey':flow==='install'&&['install','scrap'].includes(r.owner_type)).map(r=>{
  const min=Number(r.min_count), full=r.owner_type==='survey'&&['survey_full_sign','survey_full'].includes(r.category);
  const location=r.owner_type==='scrap'?'Per removed item':r.per==='sign'?r.part?'Per '+r.part+' on a sign slot':'Per sign slot':'Per job';
  return {id:'photo:'+r.owner_type+':'+r.category,kind:'photo',key:r.category,label:r.label,group:r.owner_type==='scrap'?'Removed photos':'Photo slots',initial:min>0?'required':'optional',min:Number.isInteger(min)?min:0,
    applies:full?'Also supplies the defect photo for the proposal and the existing Finder pilot.':location,lock:full?'Keeps the defect-photo and Finder inputs intact. The current minimum stays in effect.':''};
 });
 return [...fields,...photo,...(flow==='install'?tests:[])];
}
function validate(row,rule){
 if(!row||row.lock||typeof rule?.shown!=='boolean'||typeof rule?.required!=='boolean'||(!rule.shown&&rule.required))return null;
 if(row.kind!=='photo')return {shown:rule.shown,required:rule.required};
 if(!rule.required)return {shown:rule.shown,required:false,min:0};
 const min=Number(rule.min);return Number.isInteger(min)&&min>=1&&min<=20?{shown:true,required:true,min}:null;
}
function base(row){const setting={shown:true,required:row.initial==='required'};return row.kind==='photo'?{...setting,min:row.min}:setting;}
function changeCount(list,over){return list.filter(r=>{const v=validate(r,over[r.id]);return v&&JSON.stringify(v)!==JSON.stringify(base(r));}).length;}
root.FormControlCatalogue={catalogue,validate,base,changeCount,formTitles};
})(window);
