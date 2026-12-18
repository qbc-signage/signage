(function(root){
'use strict';
// This limits where the optional UI appears; authorization for reads and saves remains with Survey.
const CLAIM='b0fb35e500af15fedadc51facac9f09e2d7f167266168e3a9445e36301c81bca', EXPIRES='2026-12-25T23:59:00+03:00', KEY='signage.survey-photo-trial.v1';
let local=null;
function consume(){
 const match=/^#survey-photo-try\/([A-Za-z0-9_-]{30,55})\/(.+)$/.exec(location.hash);if(!match)return;
 let id;try{id=decodeURIComponent(match[2]);}catch{return;}
 if(!/^[A-Za-z0-9_.-]{1,100}$/.test(id))return;
 local={token:match[1],id:id};try{sessionStorage.setItem(KEY,JSON.stringify(local));}catch{}
 const next=new URL(location.href);next.hash='#survey/'+encodeURIComponent(id);history.replaceState(null,'',next.href);
}
try{const prior=JSON.parse(sessionStorage.getItem(KEY)||'null');if(prior?.token&&prior?.id)local=prior;}catch{}
consume();root.addEventListener('hashchange',consume);
function forAsset(objectid){return local?.id===objectid;}
async function on(me,asset,survey){
 if(!local||!Number.isFinite(Date.parse(EXPIRES))||Date.now()>Date.parse(EXPIRES)||!root.crypto?.subtle||me?.role!=='survey'||!me.email||me.team!==asset?.team||me.team!==survey?.team||survey?.status!=='submitted'||asset?.objectid!==local.id||survey?.objectid!==local.id||!survey?.id)return false;
 const exact=[local.token,me.email.toLowerCase(),me.team,asset.objectid,survey.id].join('\n');
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(exact)))).map(x=>x.toString(16).padStart(2,'0')).join('');
 return sha===CLAIM;
}
root.SurveyPhotoTrial={forAsset,on};
})(window);
