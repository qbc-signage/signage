(function (root) {
'use strict';
var CACHE='signage-reflective-ocr-v1', PATH='reflective-ocr-v1/', files=['tesseract.min.js','worker.min.js','tesseract-core-lstm.wasm.js','eng.traineddata.gz'];
const url=p=>new URL(PATH+p,document.baseURI).href;
const trans=(...args)=>root.SignageLanguage.t(...args);
const dec=v=>String(v).trim().replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0) & 15)).replace(/[٫,]/g,'.').replace(/−/g,'-');
const check=v=>/^[0-9]{1,5}[.][0-9]$/.test(v);
const columns='photo_id,proposal_sign_id,sign_no,colour,r02,r05,r1,temperature_c,humidity_pct,setup_angle,machine_time,verified_at';
const angles=['0.2°','0.5°','1.0°'];
const REVIEW_METER_DISPLAY='-4', REVIEW_CARD_ENTRANCE='4';
const CARD_MIN=Object.freeze({White:Object.freeze([430,250,80]),Yellow:Object.freeze([350,200,65]),Red:Object.freeze([110,60,20]),Green:Object.freeze([45,25,10]),Blue:Object.freeze([20,10,4])});
const colorWord=s=>{ const m=/^(white|yellow|red|green|blue)$/i.exec(s.trim());return m?m[1][0].toUpperCase()+m[1].slice(1).toLowerCase():''; };
// The sign on the angle is evidence. Never take its absolute value.
const entranceWord=s=>{const m=/^([+−-]?)(\d{1,2}(?:\.\d)?)\s*°?$/.exec(s.trim());return m?m[1].replace('−','-')+m[2]:'';};
const compatibleAngle=angle=>/^-4(?:\.0)?$/.test(dec(angle));
const meetsCard=(colour,vals,entrance,confirmed)=>{
 const mins=Object.hasOwn(CARD_MIN,colour)?CARD_MIN[colour]:null;
 const diffs=mins?mins.map((v,i)=>check(dec(vals?.[i]))?Math.round((+dec(vals[i])-v)*10)/10:null):null;
 const ready=confirmed===true&&compatibleAngle(entrance)&&diffs?.every(d=>d!==null)&&vals.length===3;
 return {mins,diffs,cardCheck:!ready?null:diffs.every(d=>d>=0)};
};
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const convex=p=>p.every(([x,y],i)=>{const [b,c]=p[(i+1)%4],[d,e]=p[(i+2)%4];return (b-x)*(e-c)-(c-y)*(d-b)>100;});
function rectify(image,corners){const c=canvas(540,900), cx=c.getContext('2d'), dest=cx.createImageData(c.width,c.height), src=image.getContext('2d').getImageData(0,0,image.width,image.height).data;
 const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=corners;
 const dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3,dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3;
 const den=dx1*dy2-dx2*dy1,g=(dx3*dy2-dx2*dy3)/den,h=(dx1*dy3-dx3*dy1)/den;
 for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
  const u=x/(c.width-1),v=y/(c.height-1),d=1+g*u+h*v;
  const sx=clamp(Math.round(((x1-x0+g*x1)*u+(x3-x0+h*x3)*v+x0)/d),0,image.width-1),sy=clamp(Math.round(((y1-y0+g*y1)*u+(y3-y0+h*y3)*v+y0)/d),0,image.height-1);
  const a=(sx+sy*image.width)*4,b=(x+y*c.width)*4;dest.data.set(src.subarray(a,a+4),b);
 } cx.putImageData(dest,0,0);return c;
}
function prep(src,[x,y,w,h]){const p=canvas(w+30,h+30),ctx=p.getContext('2d'),seg=src.getContext('2d').getImageData(x,y,w,h),a=seg.data, hist=new Uint32Array(256);
 for(let i=0;i<a.length;i+=4){let v=Math.round(.299*a[i]+.587*a[i+1]+.114*a[i+2]);a[i]=v;hist[v]++;}
 const quantile=f=>{let n=0;for(let v=0;v<256;v++){n+=hist[v];if(n>=w*h*f)return v;}return 255;};
 const low=quantile(.01),high=quantile(.99), inv=quantile(.5)<128;
 for(let i=0;i<a.length;i+=4){const v=clamp((a[i]-low)*255/Math.max(1,high-low),0,255);a[i]=a[i+1]=a[i+2]=inv?255-v:v;a[i+3]=255;}
 ctx.fillStyle='white';ctx.fillRect(0,0,p.width,p.height);ctx.putImageData(seg,15,15);return p;
}
function prepBadge(src,[x,y,w,h],angle=false){
 const a=src.getContext('2d').getImageData(x,y,w,h),c=canvas(w,h),out=canvas(w*3+30,h*3+30);const cx=c.getContext('2d'),ox=out.getContext('2d');
 for(let j=0;j<a.data.length;j+=4){const [r,g,b]=a.data.subarray(j,j+3),hi=Math.max(r,g,b),lo=Math.min(r,g,b),mean=(r+g+b)/3;
  const ink=angle?mean<=120:lo>155&&hi-lo<110&&mean>192;a.data[j]=a.data[j+1]=a.data[j+2]=ink?0:255;a.data[j+3]=255;}
 cx.putImageData(a,0,0);ox.fillStyle='white';ox.fillRect(0,0,out.width,out.height);ox.drawImage(c,15,15,w*3,h*3);return out;
}
// The channels isolate text from coloured badge backgrounds and harmless screen streaks.
// This never reads a badge background as the selected colour.
function prepAlt(src,[x,y,w,h],channel,light=true,binary=false,zoom=3){
 const seg=src.getContext('2d').getImageData(x,y,w,h),data=seg.data,hist=new Uint32Array(256);
 for(let i=0;i<data.length;i+=4){const v=channel===3?Math.round(.299*data[i]+.587*data[i+1]+.114*data[i+2]):data[i+channel];data[i]=v;hist[v]++;}
 const q=f=>{let n=0;for(let v=0;v<256;v++){n+=hist[v];if(n>=w*h*f)return v;}return 255;};
 const lo=q(.03),hi=q(.96),den=Math.max(18,hi-lo);
 for(let i=0;i<data.length;i+=4){let v=clamp((data[i]-lo)*255/den,0,255);if(light)v=255-v;if(binary)v=v<128?0:255;data[i]=data[i+1]=data[i+2]=v;data[i+3]=255;}
 const buffer=canvas(w,h),out=canvas(w*zoom+48,h*zoom+48);buffer.getContext('2d').putImageData(seg,0,0);
 const ctx=out.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,out.width,out.height);ctx.imageSmoothingQuality='high';ctx.drawImage(buffer,24,24,w*zoom,h*zoom);return out;
}
const same=(a,b)=>a&&a===b?a:'';
let library;
async function ready(){if(!root.caches)return false;try{const cache=await caches.open(CACHE); return (await Promise.all(files.map(f=>cache.match(url(f))))).every(Boolean);}catch{return false;}}
async function prepare(){if(!root.caches||!navigator.serviceWorker?.controller)throw Error('Offline storage not ready.');const cache=await caches.open(CACHE);
 await Promise.all(files.map(f=>cache.match(url(f)).then(r=>r||cache.add(new Request(url(f),{cache:'reload'})))));
 if(!await ready())throw Error('Missing OCR files.');}
function getLibrary(){if(root.Tesseract)return Promise.resolve(root.Tesseract);if(library)return library;
 library=new Promise((resolve,reject)=>{const tag=document.createElement('script');tag.src=url('tesseract.min.js');tag.onload=()=>root.Tesseract?resolve(root.Tesseract):reject(Error('OCR unavailable'));tag.onerror=()=>reject(Error('OCR unavailable'));document.head.append(tag);}).catch(e=>{library=null;throw e;});return library;}
async function recognize(image,corners,labels=false){let worker,timer,expired=false;const panel=rectify(image,corners);
 const op=async()=>{const T=await getLibrary();if(expired)throw Error('Expired');
 worker=await T.createWorker('eng',1,{workerPath:url('worker.min.js'),corePath:url('tesseract-core-lstm.wasm.js'),langPath:url(''),cacheMethod:'none',workerBlobURL:false,errorHandler:()=>{}});
 if(expired){await worker.terminate();throw Error('Expired');}
 await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:'0123456789.'});
 const col=(await worker.recognize(prep(panel,[218,340,305,435]))).data.text.trim().split(/\s+/);
 const found=['','',''],rowRaw=['','',''];
 if(col.length===3){await worker.setParameters({tessedit_pageseg_mode:'7'});for(const [i,y] of [[0,351],[1,479],[2,616]]){
   const row=(await worker.recognize(prep(panel,[218,y,302,130]))).data.text.trim();rowRaw[i]=row;found[i]=check(row)&&row===col[i]?row:'';}}
 if(!labels)return {found};
 const word=async img=>(await worker.recognize(img)).data.text.trim();
 if(found.filter(Boolean).length>=2&&found.some(x=>!x)){
  const i=found.findIndex(x=>!x),y=[344,470,616][i],boxes=[[214,y,275,90],[220,y+4,265,84]];
  const agree=same(await word(prepAlt(panel,boxes[0],1,true,false,4)),await word(prepAlt(panel,boxes[1],2,true,true,4)));
  if(check(agree)&&[col[i],rowRaw[i]].every(x=>!check(x)||x===agree))found[i]=agree;
 }
 await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'});
 const recognized=[];for(const box of [[374,105,144,66],[374,215,144,63]])recognized.push(colorWord(await word(prepBadge(panel,box))));
 let colour=same(...recognized);
 if(!colour&&found.filter(Boolean).length>=2){
  const alt=[];for(const box of [[355,105,158,66],[355,207,158,67]])alt.push(colorWord(await word(prepAlt(panel,box,3,true,true))));
  const agreed=same(...alt);if(agreed&&recognized.every(x=>!x||x===agreed))colour=agreed;
 }
 await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789-+.'});
 const signed=s=>{const t=entranceWord(s);return /^[+-]/.test(t)?t:'';};
 const reads=[];for(const box of [[231,219,70,65],[228,218,70,68]])reads.push(signed(await word(prepBadge(panel,box,true))));
 let meterAngle=same(...reads);
 if(!meterAngle&&colour&&found.filter(Boolean).length>=2){
  for(const binary of [false,true]){
   const alt=[];for(const box of [[220,218,70,46],[227,220,55,44]])alt.push(signed(await word(prepAlt(panel,box,1,false,binary,4))));
   const agreed=same(...alt);if(agreed&&reads.every(x=>!x||x===agreed)){meterAngle=agreed;break;}
  }
 }
 return {found,colour,meterAngle};};
 try{const out=await Promise.race([op(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('OCR timed out')),30000);})]);return {panel,...out};}
 finally{expired=true;clearTimeout(timer);if(worker)worker.terminate().catch(()=>{});}}
function label(text,control){return App.h('label',{class:'fld'},App.h('span',{text:trans(text)}),control);}
function DecField(key){const a=App.h('input',{inputmode:'decimal',type:'text',placeholder:'0.0',maxlength:'7',autocomplete:'off',dir:'ltr'});a.dataset.reading=key;return a;}
function format(r){const h=App.h;const line=h('div',{class:'reflective-values'});
 angles.forEach((a,i)=>line.append(h('span',null,h('small',{text:a}),h('strong',{text:Number(r[['r02','r05','r1'][i]]).toFixed(1)}))));
 const details=[r.temperature_c!=null?[r.temperature_c+' °C','ltr']:null,r.humidity_pct!=null?[r.humidity_pct+' %RH','ltr']:null,r.setup_angle!=null?[trans('Tester angle: {1}',String(r.setup_angle)+'°'),'auto']:null,r.machine_time?[trans('Tester clock: {1}',String(r.machine_time).replace('T',' ')),'auto']:null].filter(Boolean);
 return h('div',{class:'reflective-result'},h('b',{text:trans(r.colour),dir:'auto'}),line,details.length?h('div',{class:'reflective-meta note'},...details.map(([text,dir])=>h('small',{text,dir}))):null);}
function mount(cfg){const colourTrial=cfg.colourTrial===true, grading=root.ReflectivityGrade;const h=App.h, card=h('section',{class:'reflective-card','aria-label':trans('Reflective test')}), list=h('div',{class:'reflective-list'}), section=h('div',{class:'reflective-edit',hidden:''}), sticky=h('p',{class:'note',role:'status'});
 const open=App.btn(trans('Add reflective test'),()=>{if(!cfg.canEdit())return;chooseColours();cfg.setOpen(true);section.hidden=false;syncStart();open.hidden=true;file.focus();},'grey small');
 const file=h('input',{type:'file',accept:'image/*',capture:'environment','aria-label':trans('Tester photo')});
 const photoLabel=h('span',{text:trans('Take tester photo')}),pick=h('label',{class:'reflective-pick'},photoLabel,file);
 const note=h('p',{class:'note',text:trans('Take a tester photo straight on and avoid reflections.')});
 const crop=canvas(1,1);crop.className='reflective-crop';crop.hidden=true;crop.setAttribute('aria-label',trans('Tester screen crop'));
 const photoReady=h('small',{class:'reflective-photo-ready note',hidden:'',text:trans('Tester photo ready')});
 const sample=h('img',{class:'reflective-source',alt:trans('Tester photo for comparison')});
 const zoom=h('button',{type:'button',class:'reflective-zoom',hidden:'','aria-label':trans('Enlarge tester screen'),onclick:()=>{if(sample.getAttribute('src')&&root.Viewer)Viewer.open({url:sample.src,canRemove:false});}},sample);
 let original=null, image=null, corners=[], at=null, imported=false, drag=-1, working=false, version=0, providedPhoto=false;
 const message=h('p',{role:'status',class:'note',text:trans('Take a photo, then enter or scan the readings.')});
 const scan=App.btn(trans('Scan three readings'),doScan,'grey small');scan.hidden=true;
 const framing=h('div',{class:'reflective-frame-guide',hidden:''},h('b',{text:trans('Frame the lit screen, not the tester')}),h('p',{text:trans('Drag the four dots to the display corners. Keep the timestamp and Save / Print / Return in the box. Leave the case, map and photo stamp outside.') }));

 const frameImage=h('img',{alt:trans('Enlarged view of the framed screen'),class:'meter-frame-image'});
 const frameReview=h('aside',{class:'meter-frame-review',hidden:'','aria-live':'polite'},h('b',{text:trans('Check the framed screen')}),h('p',{text:trans('Check that every digit is inside the frame. Adjust the corners if needed, then scan or enter the readings by hand.')}),frameImage);
 function hideFrameReview(){frameReview.hidden=true;frameImage.removeAttribute('src');viewFrame?.setAttribute('aria-expanded','false');}
 function showFrameReview(){if(!image||working||!cfg.canEdit()||!convex(corners))return;
  try{const url=root.MeterScreenFrame?.preview(image,corners,'reflectivity');if(!url)throw Error('Frame unavailable');frameImage.src=url;frameReview.hidden=false;viewFrame.setAttribute('aria-expanded','true');requestAnimationFrame(()=>{if(!frameReview.hidden)frameReview.scrollIntoView({block:'nearest'});});}
  catch{hideFrameReview();message.textContent=trans('Could not preview this frame. Adjust the four corners or enter the readings by hand.');}
 }
 const viewFrame=App.btn(trans('Preview frame'),()=>frameReview.hidden?showFrameReview():hideFrameReview(),'grey small');viewFrame.hidden=true;viewFrame.setAttribute('aria-expanded','false');
 let proposalFrame=null,priorFrame=null;
 const useFrame=App.btn(trans('Use suggested frame'),()=>{if(working||!proposalFrame||!cfg.canEdit())return;
  priorFrame=corners.map(p=>p.slice());corners=proposalFrame.map(p=>p.slice());useFrame.hidden=true;restoreFrame.hidden=false;confirmBox.checked=false;refresh();draw();showFrameReview();
 },'grey small');useFrame.hidden=true;
 const restoreFrame=App.btn(trans('Return to my frame'),()=>{if(working||!priorFrame||!cfg.canEdit())return;corners=priorFrame;priorFrame=null;restoreFrame.hidden=true;useFrame.hidden=!proposalFrame;confirmBox.checked=false;refresh();hideFrameReview();draw();},'grey small');restoreFrame.hidden=true;
 const adjust=App.btn(trans('Adjust crop'),()=>{zoom.hidden=true;crop.hidden=framing.hidden=false;scan.hidden=false;viewFrame.hidden=!colourTrial||!root.MeterScreenFrame;useFrame.hidden=!proposalFrame||!!priorFrame;restoreFrame.hidden=!priorFrame;adjust.hidden=true;},'grey small');adjust.hidden=true;
 const offline=App.btn(trans('Download offline scanning'),async()=>{
  offline.disabled=true;message.textContent=trans('Downloading scanning files…');
  try{await prepare();offline.hidden=true;message.textContent=trans('Offline scanning is ready on this phone.');}
  catch{message.textContent=trans('Offline scanning not ready. Enter readings by hand or try again when connected.');}
  finally{offline.disabled=false;}
 },'grey small');ready().then(v=>{if(v)offline.hidden=true;});
 const colour=h('select');(colourTrial?['','White','Yellow','Red','Green','Blue','Other']:['','White','Red','Blue','Other']).forEach(c=>colour.append(h('option',{value:c,text:trans(c||'Select colour')})));
 const colourProof=h('small',{class:'note'}), comparison=h('div',{class:'reflective-thresholds','aria-live':'polite'});
 const other=h('input',{type:'text',maxlength:'40'}), otherBox=label('Colour name',other);otherBox.hidden=true;
 const r=['r02','r05','r1'].map(DecField), hints=r.map(()=>h('small',{class:'note'}));
 const confirmBox=h('input',{type:'checkbox'});
 const temp=DecField('temperature_c'), humid=DecField('humidity_pct'), angle=DecField('setup_angle'), time=h('input',{type:'datetime-local',step:'1',dir:'ltr'});
 const angleField=label('Tester angle (°)',angle),gradeAngle=h('div',{class:'reflective-grade-angle',hidden:''});
 const meta=h('details',null,h('summary',{text:trans('More tester values (optional)')}),label('Temperature (°C)',temp),label('Humidity (%RH)',humid),angleField,label('Tester clock (as shown)',time),h('small',{class:'note',text:trans('The tester clock is separate from the photo time.')}));
 const save=App.btn(trans('Confirm and save test'),commit);
 const cancel=App.btn(trans('Cancel test'),()=>{if(working)return;if(original&&!root.confirm(trans('Discard this unsaved test?')))return;reset();},'grey small');
 const grad=h('div',{class:'reflective-thresholds reflective-grade-block',hidden:''});
 const gs=h('div',{'role':'status'}), gradeMessage=h('p',{class:'note','role':'status'}), roster=h('div',{class:'reflective-roster',hidden:''});
 const checks=(grading?.colours||[]).map(c=>{const b=h('input',{type:'checkbox',value:c});return [c,b];});
 const verify=h('input',{type:'checkbox'});let startRequest=null,starting=false,latestTestRows=[],latestQueued=[],latestCanEdit=false,editingRoster=false;
 const getGrade=()=>cfg.grade?.get?.()||null, session=()=>getGrade()?.session||null;
 const flag=(name,state)=>h('strong',{class:'reflective-grade-'+state,text:trans(name)});
 function lockedColours(v){const out=new Set();for(const x of v?.grades||[])if(x.scopeId===v.session?.id)out.add(x.colour);
  for(const it of latestQueued){const z=it.meta.reflective;if(z?.gradingSession===v?.session?.id)out.add(z.test.colour);}return out;}
 function chooseColours(){const gr=getGrade(), state=gr?.session, used=lockedColours(gr), raw=colour.value;
  const modes=state?state.colours:colourTrial?['White','Yellow','Red','Green','Blue','Other']:['White','Red','Blue','Other'];
  colour.replaceChildren(h('option',{value:'',text:trans('Select colour')}),...modes.map(c=>h('option',{value:c,text:trans(c),...(used.has(c)?{disabled:''}:{})})));
  colour.value=modes.includes(raw)&&!used.has(raw)?raw:'';
  const dst=state?gradeAngle:meta;if(angleField.parentNode!==dst)dst.append(angleField);gradeAngle.hidden=!state;
 }
 async function startRoster(){const v=getGrade(), cells=checks.filter(c=>c[1].checked).map(c=>c[0]);if(starting||!section.hidden||!v||v.session&&!editingRoster||!v.active&&!v.session||!verify.checked||!cells.length||!cfg.canEdit()||editingRoster&&lockedColours(v).size)return;
  if(!startRequest)startRequest=crypto.randomUUID();starting=true;start.disabled=true;checks.forEach(x=>x[1].disabled=true);verify.disabled=true;
  gradeMessage.textContent=trans('Starting the versioned sign test…');
  try{await cfg.grade.start((v.session||v.active).revision,cells,startRequest,editingRoster?v.session.id:null);startRequest=null;editingRoster=false;gradeMessage.textContent='';chooseColours();drawGrade();}
  catch(e){gradeMessage.textContent=trans(e?.code==='40001'?'The active limits changed. Reopen this job before starting.':'Could not confirm the sign test. Retry without changing its colours or reopen the job.');}
  finally{starting=false;checks.forEach(x=>x[1].disabled=false);verify.disabled=false;syncStart();}
 }
 const start=App.btn(trans('Confirm colours and start test'),startRoster,'grey small');
 const cancelRoster=App.btn(trans('Cancel'),()=>{if(!starting){editingRoster=false;startRequest=null;gradeMessage.textContent='';drawGrade();}},'grey small');cancelRoster.hidden=true;
 function syncStart(){start.disabled=starting||!section.hidden||!verify.checked||!checks.some(x=>x[1].checked)||!latestCanEdit;}
 checks.forEach(x=>x[1].onchange=()=>{verify.checked=false;startRequest=null;syncStart();});verify.onchange=syncStart;
 roster.append(h('b',{text:trans('Which reflective colours are on this sign?')}),h('div',{class:'reflective-roster-options'},...checks.map(([c,b])=>h('label',{},b,h('span',{text:trans(c)})))),h('label',{class:'reflective-confirm'},verify,h('span',{text:trans('I checked these are all the reflective colours on this sign and this table applies.')})),start,cancelRoster);
 grad.append(gs,roster,gradeMessage);
 function drawGrade(){const v=getGrade(), ss=v?.session;
  grad.hidden=!v; if(!v)return;
  if(!ss){const version=v.active?.revision;gs.replaceChildren(h('b',{text:trans('Installation Pass / Fail')}),h('p',{class:'note',text:!v.single?trans('A whole-sign grade needs one identified installed sign.'):version?trans('Active limits · Version {1}',version):trans('No active limits for a new sign test.')}));
   roster.hidden=!(v.single&&version&&latestCanEdit);start.textContent=trans('Confirm colours and start test');cancelRoster.hidden=true;open.textContent=trans('Add an ungraded reading');open.hidden=!section.hidden;syncStart();return;}
  const used=lockedColours(v);roster.hidden=!editingRoster||used.size>0;cancelRoster.hidden=roster.hidden;start.textContent=trans('Confirm corrected colours');open.textContent=trans('Add graded spot');open.hidden=!section.hidden||editingRoster||ss.colours.every(c=>used.has(c));const byId=new Set(latestTestRows.map(t=>t.photo_id));
  const records=(v.grades||[]).filter(r=>r.scopeId===ss.id&&byId.has(r.id)).map(r=>({...r,photoId:r.id,jobId:cfg.grade.jobId,committed:true}));
  const overall=grading.sign({...ss,jobId:cfg.grade.jobId,scopeId:ss.id},records);
  gs.replaceChildren(h('b',{text:trans('Installation Pass / Fail')}),h('div',{class:'reflective-grade-result'},flag(overall.status==='pass'?'Sign: Pass':overall.status==='fail'?'Sign: Fail':'Sign: Pending',overall.status),h('small',{class:'note',text:trans('Limits version {1}',ss.revision)})),
   h('p',{class:'note',text:trans('One saved spot per colour. All three readings must meet the minimums.')}),h('ul',{},...ss.colours.map(c=>{const t=records.find(r=>r.colour===c);return h('li',{},h('span',{text:trans(c)}),flag(t?t.status==='pass'?'Pass':'Fail':'Not graded',t?.status||'pending'));})),h('small',{class:'note',text:trans('This result grades reflectivity only. It does not approve or submit the work order.')}));
  if(!used.size&&!editingRoster&&latestCanEdit&&section.hidden)gs.append(App.btn(trans('Correct sign colours'),()=>{checks.forEach(([c,b])=>b.checked=ss.colours.includes(c));verify.checked=false;startRequest=null;editingRoster=true;drawGrade();syncStart();},'grey small'));
 }
 function refresh(){otherBox.hidden=colour.value!=='Other';save.disabled=working||!providedPhoto||!confirmBox.checked||r.some(i=>!check(dec(i.value)))||!colour.value||(colour.value==='Other'&&!other.value.trim());
  const pinned=session();
  if(pinned){
   const z=grading.spot(pinned,{colour:colour.value,confirmed:confirmBox.checked,setup_angle:angle.value,r02:r[0].value,r05:r[1].value,r1:r[2].value});
   const allowed=pinned.colours.includes(colour.value)&&!lockedColours(getGrade()).has(colour.value);
   save.disabled=save.disabled||!allowed||z.status==='pending';comparison.hidden=!providedPhoto;comparison.replaceChildren(flag(z.status==='pass'?'Spot: Pass':z.status==='fail'?'Spot: Fail':'Spot: Pending',z.status),h('p',{class:'note',text:trans('Limits version {1}',pinned.revision)}));
   if(!compatibleAngle(angle.value))comparison.append(h('small',{class:'note',text:trans('Confirm the tester shows −4° to use this table.')}));
   if(z.limits){const grid=h('div',{class:'reflective-values'});angles.forEach((a,i)=>grid.append(h('span',{},h('small',{text:a}),h('strong',{text:check(dec(r[i].value))?dec(r[i].value):'—'}),h('small',{text:trans('Card minimum: {1}',z.limits[i])}),...(z.angles[i]?[flag(z.angles[i].passes?'Pass':'Fail',z.angles[i].passes?'pass':'fail')]:[]))));comparison.append(grid);}
   return;
  }
  const c=meetsCard(colour.value,r.map(i=>i.value),dec(angle.value),confirmBox.checked); // Card comparison only, not a grade.
  comparison.hidden=!colourTrial||!providedPhoto;if(!colourTrial)return;comparison.replaceChildren(h('b',{text:trans('Needs review')}),h('p',{class:'note',text:trans('Installation reflectivity photo only. Take one reading photo per sign colour. Each colour must meet all three card minimums. No sign grade until the sign colours and limits are verified.')}));
  if(angle.value)comparison.append(h('small',{class:'note',text:compatibleAngle(angle.value)?trans('This tester shows −4°. Compare with the card’s 4° entrance limits.'):trans('Tester shows {1}°. No verified mapping to this card.',dec(angle.value))}));
  if(c.cardCheck!==null)comparison.append(h('p',{class:'note',text:trans(c.cardCheck?'This spot: all three readings meet the card minimums.':'This spot: at least one reading is below the card minimum.')}));
  if(c.mins){const g=h('div',{class:'reflective-values'});angles.forEach((a,i)=>g.append(h('span',null,h('small',{text:a}),h('strong',{text:check(dec(r[i].value))?dec(r[i].value):'—'}),h('small',{text:trans('Card minimum: {1}',c.mins[i])}))));comparison.append(g);}
 }
 [colour,other,...r,temp,humid,angle,time].forEach(el=>el.addEventListener('input',()=>{confirmBox.checked=false;const i=r.indexOf(el);if(i>=0)hints[i].textContent=trans('Entered by hand');refresh();}));confirmBox.onchange=refresh;
 function reset(){hideFrameReview();proposalFrame=priorFrame=null;viewFrame.hidden=useFrame.hidden=restoreFrame.hidden=true;version++;section.hidden=true;open.hidden=false;original=image=null;imported=false;at=null;providedPhoto=false;photoLabel.textContent=trans('Take tester photo');photoReady.hidden=true;crop.hidden=framing.hidden=scan.hidden=adjust.hidden=zoom.hidden=true;sample.removeAttribute('src');crop.width=crop.height=1;file.value='';r.concat([other,temp,humid,angle,time]).forEach(el=>el.value='');hints.forEach(el=>el.textContent='');colour.value='';colourProof.textContent='';confirmBox.checked=false;message.textContent=trans('Take a photo, then enter or scan the readings.');cfg.setOpen(false);refresh();open.focus();}
 function draw(){const cx=crop.getContext('2d');cx.drawImage(image,0,0);if(colourTrial){cx.beginPath();cx.rect(0,0,crop.width,crop.height);corners.forEach(([x,y],i)=>i?cx.lineTo(x,y):cx.moveTo(x,y));cx.closePath();cx.fillStyle='rgba(20,27,40,.50)';cx.fill('evenodd');}cx.lineWidth=Math.max(4,image.width/135);cx.strokeStyle='#60ffe3';cx.beginPath();corners.forEach(([x,y],i)=>i?cx.lineTo(x,y):cx.moveTo(x,y));cx.closePath();cx.stroke();corners.forEach(([x,y])=>{cx.beginPath();cx.arc(x,y,Math.max(10,image.width/70),0,Math.PI*2);cx.fillStyle='#60ffe3';cx.fill();});}
 function pos(e){const b=crop.getBoundingClientRect();return [clamp((e.clientX-b.x)*crop.width/b.width,0,crop.width-1),clamp((e.clientY-b.y)*crop.height/b.height,0,crop.height-1)];}
 crop.onpointerdown=e=>{if(working)return;const [x,y]=pos(e);drag=corners.map(([a,b],i)=>[Math.hypot(a-x,b-y),i]).sort((a,b)=>a[0]-b[0])[0][1];crop.setPointerCapture(e.pointerId);};
 crop.onpointermove=e=>{if(drag<0||working)return;const p=corners.slice();p[drag]=pos(e);if(convex(p)){corners=p;hideFrameReview();confirmBox.checked=false;refresh();draw();}};
 crop.onpointerup=crop.onpointercancel=()=>drag=-1;
 file.onchange=async()=>{const f=file.files[0];file.value='';return loadPhoto(f,false);};
 async function loadPhoto(f,fromGallery,canPick=()=>true){if(!f||working||!cfg.canEdit()||!canPick())return;
  if(original&&r.some(i=>i.value)&&!root.confirm(trans('Replace this unsaved photo and clear its readings?')))return;
  const token=++version,u=URL.createObjectURL(f);working=true;refresh();
  try{const im=new Image();im.src=u;await im.decode();if(token!==version||!cfg.canEdit()||!canPick())return;
   const scale=Math.min(1,1600/Math.max(im.naturalWidth,im.naturalHeight));const w=Math.round(im.naturalWidth*scale),hh=Math.round(im.naturalHeight*scale);
   if(w<20||hh<20)throw Error('Unreadable photo');
   image=canvas(w,hh);image.getContext('2d').drawImage(im,0,0,w,hh);original=f;imported=fromGallery===true;at=imported?null:Date.now();providedPhoto=true;photoReady.textContent=trans(imported?'Imported from phone':'Tester photo ready');photoLabel.textContent=trans('Replace tester photo');photoReady.hidden=false;
   crop.width=w;crop.height=hh;const wide=w>hh,cx=wide?.27:.08,cy=wide?.12:.06;corners=[[w*cx,hh*cy],[w*(1-cx),hh*cy],[w*(1-cx),hh*(1-cy)],[w*cx,hh*(1-cy)]];
   r.concat([other,temp,humid,angle,time]).forEach(el=>el.value='');hints.forEach(el=>el.textContent='');colour.value='';colourProof.textContent='';confirmBox.checked=false;zoom.hidden=true;sample.removeAttribute('src');adjust.hidden=true;scan.hidden=crop.hidden=false;framing.hidden=!colourTrial;draw();
   hideFrameReview();priorFrame=null;proposalFrame=colourTrial?root.MeterScreenFrame?.propose(image,'reflectivity'):null;
   if(proposalFrame&&!convex(proposalFrame))proposalFrame=null;viewFrame.hidden=!colourTrial||!root.MeterScreenFrame;useFrame.hidden=!proposalFrame;restoreFrame.hidden=true;
   message.textContent=trans('Drag the four dots to the screen corners, then scan, or enter the readings by hand.');
  }catch{message.textContent=trans('Could not open the photo. Try another photo.');}
  finally{URL.revokeObjectURL(u);working=false;refresh();}}
 async function doScan(){if(!image||working||!cfg.canEdit()||!convex(corners))return;
  if(r.some(i=>i.value)&&!root.confirm(trans('Replace current readings with scan suggestions?')))return;
  hideFrameReview();working=true;confirmBox.checked=false;scan.disabled=cancel.disabled=file.disabled=viewFrame.disabled=useFrame.disabled=restoreFrame.disabled=true;r.forEach(el=>el.disabled=true);refresh();message.textContent=trans('Reading the tester on this phone…');
  try{const out=await recognize(image,corners,colourTrial);if(!cfg.canEdit())return;
   out.found.forEach((v,i)=>{r[i].value=v;hints[i].textContent=trans(v?'Suggested. Check against the photo.':'Enter from the tester photo.');});
   if(out.colour&&!colour.value)colour.value=out.colour;
   if(colourTrial)colourProof.textContent=trans(out.colour?'Tester labels agree. Confirm the measured colour.':'Could not confirm the colour from the tester. Choose it manually.');
   if(out.meterAngle&&!angle.value)angle.value=out.meterAngle;
   sample.src=out.panel.toDataURL();zoom.hidden=adjust.hidden=false;crop.hidden=framing.hidden=scan.hidden=viewFrame.hidden=useFrame.hidden=restoreFrame.hidden=true;
   message.textContent=trans('Check each reading and choose the colour. Type any missing readings.');
  }catch{message.textContent=trans('Scan unavailable. Enter readings by hand or try another photo.');}
  finally{working=false;scan.disabled=cancel.disabled=file.disabled=viewFrame.disabled=useFrame.disabled=restoreFrame.disabled=false;r.forEach(el=>el.disabled=false);refresh();}}
 async function commit(){refresh();if(save.disabled||!cfg.canEdit())return;
  const nums=[temp,humid,angle], inrange=(i,min,max)=>!dec(i.value)||(/^-?[0-9]{1,3}([.][0-9])?$/.test(dec(i.value))&&+dec(i.value)>=min&&+dec(i.value)<=max);
  if(![[temp,-100,200],[humid,0,100],[angle,-180,180]].every(v=>inrange(...v))){message.textContent=trans('Check the optional temperature, humidity and tester angle.');return;}
  const payload={confirmed:true,colour:(colour.value==='Other'?other.value.trim():colour.value),r02:dec(r[0].value),r05:dec(r[1].value),r1:dec(r[2].value),machine_time:time.value||null};
  nums.forEach(el=>payload[el.dataset.reading]=dec(el.value)||null);
  working=true;scan.disabled=cancel.disabled=file.disabled=true;[colour,other,...r,...nums,time,confirmBox].forEach(el=>el.disabled=true);refresh();message.textContent=trans('Saving the confirmed test and photo…');
  try{await cfg.save(original,at,payload,imported,session()?.id||null);reset();sticky.textContent=trans('Test and photo saved on this phone. They sync together when online.');}
  catch{message.textContent=trans('Test was not saved. The readings are still on this screen. Try again.');}
  finally{working=false;scan.disabled=cancel.disabled=file.disabled=false;[colour,other,...r,...nums,time,confirmBox].forEach(el=>el.disabled=false);refresh();}}
 const layout=h('div',{class:'reflective-compare'},zoom,h('div',null,label('Colour',colour),colourProof,otherBox,...r.map((el,i)=>h('div',null,label(angles[i],el),hints[i]))));
 const choices=colourTrial&&cfg.phoneImport?cfg.phoneImport.attach(pick,document.createTextNode(''),loadPhoto,'Tester photo'):pick;
 section.append(note,h('div',{class:'reflective-capture'},choices,photoReady),framing,crop,h('div',{class:'reflective-actions'},useFrame,restoreFrame,viewFrame),frameReview,h('div',{class:'reflective-actions'},scan,adjust,offline),message,layout,gradeAngle,comparison,meta,h('label',{class:'reflective-confirm'},confirmBox,h('span',{text:trans(colourTrial?'I checked the three readings, colour and tester angle against the photo.':'I checked the three readings and colour against the tester.')})),h('div',{class:'reflective-actions'},save,cancel));
 card.append(h('b',{text:trans('Reflective test')}),h('small',{class:'note',text:trans('Optional. One test per tester photo.') }), grad,list,sticky);if(cfg.editable)card.append(open,section);refresh();
 return {node:card,draw:(synced,queued,canEdit)=>{open.disabled=!canEdit;latestTestRows=synced;latestQueued=queued;latestCanEdit=canEdit;drawGrade();list.replaceChildren();synced.forEach(p=>{const e=format(p),v=getGrade(),res=v?.grades?.find(g=>g.id===p.photo_id);if(res)e.append(h('div',{class:'reflective-grade-result'},flag(res.status==='pass'?'Spot: Pass':'Spot: Fail',res.status),h('small',{class:'note',text:trans('Limits version {1}',res.revision)})));else if(v)e.append(h('small',{class:'note',text:trans('Not graded')}));e.append(cfg.syncedPhoto(p));list.append(e);});queued.forEach(it=>{const e=format(it.meta.reflective.test);if(cfg.queuedPhoto){const b=cfg.queuedPhoto(it);if(b)e.append(b);}
  if(it.meta.importedFromPhone===true)e.append(h('small',{class:'note',text:trans('Imported from phone')}));
  e.append(h('div',{class:it.status==='stuck'?'bad note':'note',text:trans(it.status==='stuck'?'Needs attention. Still on this phone.':'Waiting to upload')}));
  if(cfg.canRecover() && it.status==='stuck'){e.append(App.btn(trans('Retry test upload'),()=>cfg.retry(it),'grey small'),App.btn(trans('Discard local test'),()=>cfg.discard(it),'grey small'));}list.append(e);});}};
}
root.ReflectiveTest={mount,format,columns,category:'reflective_test_reading'};
})(window);
