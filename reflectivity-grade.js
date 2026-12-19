(function(root){
'use strict';
const colours=Object.freeze(['White','Yellow','Red','Green','Blue']);
const obs=Object.freeze(['0.2°','0.5°','1.0°']);
const readingKeys=Object.freeze(['r02','r05','r1']);
// Integer hundredths mirror numeric limits on the server; no rounded-delta acceptance.
function hundredths(v,limit=false){
 if(v===null||v===undefined||(typeof v!=='string'&&typeof v!=='number'))return null;
 const s=String(v).trim().replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15)).replace(/[٫,]/g,'.').replace(/−/g,'-');
 if(!(limit?/^[0-9]{1,6}(?:\.[0-9]{1,2})?$/:/^[0-9]{1,5}(?:\.[0-9])?$/).test(s))return null;
 const [a,b='']=s.split('.'), n=Number(a)*100+Number(b.padEnd(2,'0'));
 return limit&&n===0?null:n;
}
function golden(version){
 if(!Number.isSafeInteger(version?.revision)||version.revision<1||!version.rows||Object.keys(version.rows).length!==colours.length)return null;
 const rows={}; for(const c of colours){const r=version.rows[c];if(!Array.isArray(r)||r.length!==3)return null;
  const values=r.map(v=>hundredths(v,true));if(values.includes(null))return null;rows[c]=values;}
 return {revision:version.revision,rows};
}
function spot(version,input){
 const v=golden(version), colour=input?.colour;
 const row=v&&colours.includes(colour)&&v.rows[colour];
 const readings=readingKeys.map(k=>hundredths(input?.[k]));
 const confirmed=input?.confirmed===true, angle=String(input?.setup_angle??'').trim().replace(/−/g,'-').replace(/[٫,]/g,'.').replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15));
 const basis=row?{revision:v.revision,limits:row.map(x=>x/100)}:{revision:v?.revision??null,limits:null};
 if(!row||!confirmed||!/^[-]4(?:\.0)?$/.test(angle)||readings.includes(null))return {...basis,status:'pending',angles:[]};
 const values=readings.map((n,i)=>({min:row[i]/100,reading:n/100,passes:n>=row[i]}));
 return {...basis,status:values.every(v=>v.passes)?'pass':'fail',angles:values};
}
function sign(session,records){
 const required=session?.colours;const unique=new Set(Array.isArray(required)?required:[]),matches=new Map();
 const invalid=session?.confirmed!==true||!session.jobId||!session.signId||!session.scopeId||!Number.isSafeInteger(session.revision)||session.revision<1||!Array.isArray(required)||!required.length||unique.size!==required.length||required.some(c=>!colours.includes(c));
 if(invalid)return {status:'pending',missing:[],review:[]};
 for(const r of records||[]){if(r?.jobId!==session.jobId||r.signId!==session.signId||r.scopeId!==session.scopeId||r.revision!==session.revision||!r.photoId||r.committed!==true||!unique.has(r.colour))continue;
  const a=matches.get(r.colour)||new Map();a.set(r.photoId,a.has(r.photoId)&&a.get(r.photoId)!==r.status?'pending':r.status);matches.set(r.colour,a);}
 const missing=[],review=[],seenPhotos=new Set();let fail=false;
 for(const c of required){const a=matches.get(c);if(!a){missing.push(c);continue;}const vals=[...a.entries()];
  if(vals.length!==1||seenPhotos.has(vals[0][0])||!['pass','fail'].includes(vals[0][1])){review.push(c);continue;}
  seenPhotos.add(vals[0][0]);if(vals[0][1]==='fail')fail=true;
 }
 // An evidenced low spot is a failed spot immediately. A final sign result
 // waits for a complete, unambiguous evidence set for every declared colour.
 return {status:missing.length||review.length?'pending':fail?'fail':'pass',missing,review};
}
root.ReflectivityGrade={colours,obs,golden,spot,sign};
})(typeof window==='undefined'?globalThis:window);
