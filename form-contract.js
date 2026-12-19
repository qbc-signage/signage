/* Shared, fail-closed logic for a verified, immutable form contract. Pending work:
 * connect to the job-specific server snapshot and server transition guards.
 * Do not treat absent/cached/unverified policy as permission to submit. */
(function(root){
'use strict';
const safeType=(x)=>x&&typeof x==='object'&&!Array.isArray(x);
function read(v,{caseId,phase}={}){
 if(!safeType(v)||v.case_id!==caseId||v.phase!==phase||typeof v.scope!=='string'||!Number.isInteger(v.revision)||v.revision<0||!safeType(v.rules))return null;
 let meter=null;
 if(v.meter_eligibility!==undefined){const m=v.meter_eligibility;if(phase!=='install'||!safeType(m)||typeof m.reflectivity!=='boolean'||typeof m.chromaticity!=='boolean')return null;meter=Object.freeze({...m});}
 const data=new Map();
 for(const [k,r] of Object.entries(v.rules)){
  if(!/^(field|test):[a-z0-9_.]+$|^photo:(survey|install|scrap):[a-z0-9_]+$/.test(k)||!safeType(r)||typeof r.shown!=='boolean'||typeof r.required!=='boolean'||(!r.shown&&r.required)||(r.protected&&!r.shown))return null;
  if(k.startsWith('photo:')&&(!Number.isInteger(r.min)||r.min<0||r.min>20||r.required!==(r.min>0)||!['job','sign'].includes(r.per)))return null;
  data.set(k,Object.freeze({...r}));
 }
 return Object.freeze({caseId,phase,scope:v.scope,revision:v.revision,toJSON:()=>({case_id:caseId,phase,scope:v.scope,revision:v.revision,rules:Object.fromEntries(data),...(meter?{meter_eligibility:meter}:{})}),meter,rule:k=>data.get(k)||null,rules:(kind)=>Array.from(data.entries()).filter(([k])=>k.startsWith(kind+':'))});
}
async function load(phase,caseId,owner){
 const provider=root.TeamFormPolicySource;if(!provider)return null;
 const value=await provider.read({phase,caseId,owner});
 if(value?.legacy===true)return null;
 const contract=read(value,{phase,caseId});if(!contract)throw Error('Team rules could not be verified. Reload before submitting.');return contract;
}
function stamp(ctx,actor,team){return ctx?{caseId:ctx.caseId,scope:ctx.scope,revision:ctx.revision,actor:actor||'',team:team||''}:null;}
function sameStamp(a,b){return a&&b&&['caseId','scope','revision','actor','team'].every(k=>a[k]===b[k]);}
function photoRules(ctx,rules){
 if(!ctx)return rules;
 return ctx.rules('photo').filter(([,r])=>r.shown).map(([k,r])=>{const [,owner_type,category]=k.split(':');return {owner_type,category,label:r.label,per:r.per,part:r.part,pdf_group:r.pdf_group,sort_order:r.order,min_count:r.min};}).sort((a,b)=>a.sort_order-b.sort_order);
}
const present=(v)=>v!==null&&v!==undefined&&(typeof v!=='number'||Number.isFinite(v))&&(!Array.isArray(v)||v.length>0)&&(typeof v!=='string'||v.trim()!=='');
const visible=(ctx,key,actuallyApplies=true)=>actuallyApplies!==false&&ctx?.rule(key)?.shown!==false;
const required=(ctx,key,actuallyApplies=true)=>visible(ctx,key,actuallyApplies)&&ctx?.rule(key)?.required===true;
// Preserve existing saved hidden values. Do not clear hidden data or accept a tampered client payload for it.
function visiblePatch(ctx,patch,fieldPrefix='field:'){
 return Object.fromEntries(Object.entries(patch||{}).filter(([key])=>visible(ctx,fieldPrefix+key)));
}
// Counts include only members of the caller's verified scope; conditional rules are resolved by the form/project logic.
function missing(ctx,bindings){
 if(!ctx)return [];
 const out=[];
 for(const b of bindings){
  if(!required(ctx,b.key,b.applies))continue;
  if(b.key.startsWith('photo:')){const min=ctx.rule(b.key).min*(b.multiplier??1);if(!(b.savedCount>=min))out.push({label:b.label,key:b.key,target:b.target,count:b.savedCount,needed:min});}
  else if(b.key.startsWith('test:')){if(b.allowed===true&&b.verifiedPhotoReceipt!==true)out.push({label:b.label,key:b.key,target:b.target});}
  else if(!present(b.value))out.push({label:b.label,key:b.key,target:b.target});
 }
 return out;
}
root.FormContract={read,load,stamp,sameStamp,photoRules,present,visible,required,visiblePatch,missing};
})(window);
