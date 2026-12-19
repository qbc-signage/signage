(function(root){
'use strict';
const T=(...a)=>root.SignageLanguage.t(...a), W=120,H=160,S=40, MIN_SIM=.25;
const cut=(v,a,b)=>Math.max(a,Math.min(v,b));
const canvas=(w,h)=>{let c=document.createElement('canvas');c.width=w;c.height=h;return c;};
const bank=new Map(), validData=s=>/^data:image\/(?:png|jpe?g|webp);base64,/i.test(s||'');
function glyphs(image,crop){
  const c=canvas(W,H),ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='white';ctx.fillRect(0,0,W,H);
  ctx.drawImage(image,...(crop||[0,0,image.width,image.height]),0,0,W,H);
  const a=ctx.getImageData(0,0,W,H).data, blue=new Uint8Array(W*H), ink=new Uint8Array(W*H);let bn=0;
  for(let k=0;k<blue.length;k++){
    const i=k*4,r=a[i]/255,g=a[i+1]/255,b=a[i+2]/255,max=Math.max(r,g,b),min=Math.min(r,g,b),sat=(max-min)/(max+.001);
    if(b>r*1.19+.035&&b>g*1.1&&sat>.2&&max>.21){blue[k]=1;bn++;}
    const x=k%W,y=(k/W)|0; if(x>=8&&x<W-8&&y>=10&&y<H-10&&sat<.26&&max>.56)ink[k]=1;
  }
  if(bn<.22*blue.length)return [];
  const marks=new Uint16Array(ink.length), q=new Int32Array(ink.length), comps=[];let mark=0;
  for(let s=0;s<ink.length;s++){
    if(!ink[s]||marks[s])continue;
    let z=0,e=1,left=W,right=0,top=H,bottom=0; q[0]=s;marks[s]=++mark;
    while(z<e){const k=q[z++],x=k%W,y=(k/W)|0;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      for(const j of [x>0?k-1:-1,x<W-1?k+1:-1,y>0?k-W:-1,y<H-1?k+W:-1])if(j>=0&&ink[j]&&!marks[j]){marks[j]=mark;q[e++]=j;}}
    const w=right-left+1,h=bottom-top+1;if(e<100||h<18||w<14||h>142||w>104)continue;
    let hu=0,count=0;
    for(let y=Math.max(0,top-4);y<=Math.min(H-1,bottom+4);y++)for(let x=Math.max(0,left-4);x<=Math.min(W-1,right+4);x++){count++;hu+=blue[y*W+x];}
    if(hu/count<.21)continue;
    const m=canvas(w,h),mc=m.getContext('2d'),data=mc.createImageData(w,h),inside=new Uint8Array(w*h),visited=new Uint8Array(w*h),outside=[];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const j=y*w+x;inside[j]=marks[(y+top)*W+x+left]===mark;data.data[j*4]=data.data[j*4+1]=data.data[j*4+2]=inside[j]*255;data.data[j*4+3]=255;if((x===0||x===w-1||y===0||y===h-1)&&!inside[j]){visited[j]=1;outside.push(j);}}
    for(let t=0;t<outside.length;t++){const k=outside[t],x=k%w,y=(k/w)|0;for(const j of [x>0?k-1:-1,x<w-1?k+1:-1,y>0?k-w:-1,y<h-1?k+w:-1])if(j>=0&&!inside[j]&&!visited[j]){visited[j]=1;outside.push(j);}}
    mc.putImageData(data,0,0); const sm=canvas(S,S),sc=sm.getContext('2d');sc.drawImage(m,0,0,S,S);const p=sc.getImageData(0,0,S,S).data;
    comps.push({mask:Float32Array.from({length:S*S},(_,i)=>p[i*4]/255),holes:1-(e+outside.length)/(w*h),aspect:w/h,hue:hu/count,area:e});
  }
  return comps.sort((a,b)=>b.area-a.area).slice(0,8);
}
function visibleBox(im){
 const scale=Math.min(1,240/Math.max(im.width,im.height)),w=Math.max(1,Math.round(im.width*scale)),h=Math.max(1,Math.round(im.height*scale)),p=canvas(w,h),c=p.getContext('2d');
 c.fillStyle='white';c.fillRect(0,0,w,h);c.drawImage(im,0,0,w,h);const a=c.getImageData(0,0,w,h).data;
 let xl=w,xr=0,yt=h,yb=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,r=a[i],g=a[i+1],b=a[i+2],max=Math.max(r,g,b),min=Math.min(r,g,b);if(min>209&&max-min<23)continue;xl=Math.min(xl,x);xr=Math.max(xr,x);yt=Math.min(yt,y);yb=Math.max(yb,y);}
 if(xr<=xl||yb<=yt)return [0,0,im.width,im.height];
 xl=Math.max(0,xl-1);xr=Math.min(w-1,xr+1);yt=Math.max(0,yt-1);yb=Math.min(h-1,yb+1);
 return [xl/scale,yt/scale,(xr-xl+1)/scale,(yb-yt+1)/scale];
}
function distance(a,b){let s=0;for(let i=0;i<a.mask.length;i++)s+=Math.abs(a.mask[i]-b.mask[i]);return s/a.mask.length+Math.abs(a.holes-b.holes)*.8+Math.min(.7,Math.abs(Math.log(a.aspect/b.aspect)))*.1+Math.abs(a.hue-b.hue)*.1;}
async function fetchRef(row){
 const prior=bank.get(row.id);if(prior?.data===row.photo_data)return prior.signatures;
 if(!validData(row.photo_data))return [];
 try {const img=new Image();img.src=row.photo_data;await img.decode();const result=glyphs(img,visibleBox(img));if(bank.size>=800)bank.clear();bank.set(row.id,{data:row.photo_data,signatures:result});return result;}
 catch{return [];}
}
async function artThumb(row,img){
 try{const im=new Image();im.src=row.photo_data;await im.decode();const box=visibleBox(im),c=canvas(80,80),ctx=c.getContext('2d'),k=72/Math.max(box[2],box[3]);
 ctx.fillStyle='white';ctx.fillRect(0,0,80,80);ctx.drawImage(im,...box,(80-box[2]*k)/2,(80-box[3]*k)/2,box[2]*k,box[3]*k);if(img.isConnected)img.src=c.toDataURL();}catch{/* use original thumbnail */}}
async function rank(image,rows,current=()=>true){
 const query=glyphs(image);if(!query.length)return [];
 const scored=[];
 for(let i=0;i<rows.length;i+=8){if(!current())return [];await Promise.all(rows.slice(i,i+8).filter(r=>r.code!=='UNKNOWN'&&validData(r.photo_data)).map(async row=>{
  const ref=await fetchRef(row);if(!ref.length)return;const score=Math.min(...ref.map((x,j)=>distance(query[0],x)+j*.05));if(score<=MIN_SIM)scored.push({row,score});}));}
 return scored.sort((a,b)=>a.score-b.score||String(a.row.id).localeCompare(String(b.row.id))).slice(0,3).map(x=>x.row);
}
function permitted(rows){return rows.filter(r=>r.code&&r.code!=='UNKNOWN'&&r.is_hidden!==true&&r.sign_categories?.is_hidden!==true);}
function closeFamily(rows,code){const v=permitted(rows).filter(r=>String(r.code).trim().toUpperCase()===code);return v.length===1?v[0]:null;}
function touchedSameFace(region,corners,src){
 if(!region)return false;const xs=corners.map(p=>p[0]/src.width),ys=corners.map(p=>p[1]/src.height),l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys);
 const width=Math.max(0,Math.min(r,region.x+region.w)-Math.max(l,region.x));
 const height=Math.max(0,Math.min(b,region.y+region.h)-Math.max(t,region.y));
 return width*height>=.69*Math.max((r-l)*(b-t),region.w*region.h);
}
function scopedFamily(rows,hint){
 return hint?closeFamily(rows,String(hint).trim().toUpperCase()):null;
}
// Inverse homography from a rectangle into four ordered photo corners. No photo bytes leave the client.
function warp(source,p){
 const dl=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);const [p0,p1,p2,p3]=p;
 const ratio=cut((dl(p0,p1)+dl(p2,p3))/Math.max(1,dl(p0,p3)+dl(p1,p2)),.34,6.2);
 const W=ratio>1?480:Math.round(480*ratio),H=ratio>1?Math.round(480/ratio):480;
 const out=canvas(W,H),ctx=out.getContext('2d');const a=source.getContext('2d').getImageData(0,0,source.width,source.height).data;
 const q=ctx.createImageData(W,H),[[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=p;
 const u0=x1-x2,u1=x3-x2,u2=x0-x1+x2-x3,v0=y1-y2,v1=y3-y2,v2=y0-y1+y2-y3;
 const det=u0*v1-u1*v0;if(Math.abs(det)<20)throw Error('Crop is too small');const k=(u2*v1-u1*v2)/det,l=(u0*v2-u2*v0)/det;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const u=x/(W-1),v=y/(H-1),d=1+k*u+l*v;
  const xx=cut(Math.round(((x1-x0+k*x1)*u+(x3-x0+l*x3)*v+x0)/d),0,source.width-1),yy=cut(Math.round(((y1-y0+k*y1)*u+(y3-y0+l*y3)*v+y0)/d),0,source.height-1);
  const i=4*(xx+yy*source.width),j=4*(x+y*W);q.data[j]=a[i];q.data[j+1]=a[i+1];q.data[j+2]=a[i+2];q.data[j+3]=255;}
 ctx.putImageData(q,0,0);return out;
}
const proper=p=>p.every(([x,y],i)=>{const [b,c]=p[(i+1)%4],[d,e]=p[(i+2)%4];return (b-x)*(e-c)-(c-y)*(d-b)>100;});
function mount(rows,{onPick,manual,photoMode,previewOnly,autoPhoto,initialPhoto}){
 const h=App.h,pane=h('section',{class:'sign-photo-finder','aria-label':T('Find sign from photo')});
 const trigger=App.btn(T('Find sign from photo'),()=>{body.hidden=false;trigger.hidden=true;photoMode(true);file.focus();},'grey small');
 const body=h('div',{class:'sign-photo-body',hidden:''}), status=h('p',{class:'note',role:'status',text:T('Choose a clear photo of one sign face. The photo is used only for matching.')});
 const file=h('input',{type:'file',accept:'image/*',capture:'environment','aria-label':T('Choose sign photo')}), fileText=h('span',{text:T('Take or choose photo')});
 const frame=h('div',{class:'sign-photo-frame',hidden:'','aria-label':T('Crop the sign face'),dir:'ltr'}), draw=canvas(1,1);frame.append(draw);
 const names=['Top-left crop corner','Top-right crop corner','Bottom-right crop corner','Bottom-left crop corner'];
 let src=null,corners=[],run=0,inProgress=false,chosen=null,focusRegion=null,familyCode=null,manualCrop=false,closestRow=null,detected=null;
 const areaHelp=h('p',{class:'note sign-area-help',hidden:'',text:T('If your sign has no outline, tap it in the photo to adjust the crop.')});
 const areaChoices=h('div',{class:'sign-area-choices',hidden:'','aria-label':T('Check the sign area')});
 const locate=h('div',{class:'sign-locate',hidden:'','data-fit':'natural'}),whole=h('img',{alt:T('Original sign photo'),class:'sign-locate-image'}),markers=h('div',{class:'sign-locate-markers'});locate.append(whole,markers);
 const mode=autoPhoto&&!!root.SurveySignLocate;
 const caption=h('small',{class:'note',text:T('Catalogue suggestions')});
 const result=h('div',{class:'sign-photo-result',hidden:''}), readout=h('p',{class:'sign-photo-readout',hidden:'',role:'status'}), compare=h('img',{alt:T('Your cropped sign'),class:'sign-photo-compare'}), choices=h('div',{class:'sign-photo-choices'});
 const familySearch=App.btn(T('Search this sign family'),()=>{if(familyCode)search(familyCode);},'grey small');familySearch.hidden=true;
 const scan=App.btn(T('Find matching signs'),doRank,'small');scan.hidden=true;
 const offline=App.btn(T('Download text reader for offline use'),async()=>{if(!root.SurveySignHybrid)return;offline.disabled=true;status.textContent=T('Downloading the text reader…');try{if(!await root.SurveySignHybrid.preload())throw Error('Could not download');offline.hidden=true;status.textContent=T('Text and number scanning is ready offline on this phone.');}catch{status.textContent=T('Offline text reading is not ready. Use catalogue search or try when connected.');}finally{offline.disabled=false;}},'grey small');
 if(root.SurveySignHybrid)root.SurveySignHybrid.ready().then(v=>{if(v)offline.hidden=true;});else offline.hidden=true;
 const adjust=App.btn(T(mode?'Check the sign area':'Adjust sign crop'),()=>{if(!src)return;if(mode){result.hidden=true;adjust.hidden=true;manualCrop=false;chosen=null;use.disabled=true;void autoFind(true);return;}openManualCrop();},'grey small');adjust.hidden=true;
 const manualBox=App.btn(T('Adjust sign crop'),openManualCrop,'grey small');manualBox.hidden=true;
 const editClosest=App.btn(T('Edit suggested reference'),editReference,'grey small');editClosest.hidden=true;
 function editReference(){if(inProgress||!pane.isConnected||result.hidden)return;
  body.hidden=true;photoMode(false);
  manual(chosen?.code||closestRow?.code||'',row=>{if(!pane.isConnected)return;photoMode(true);body.hidden=false;
   if(row){readout.hidden=true;caption.textContent=T('Edited reference · Check and confirm');status.textContent=T('Compare your edited reference with the photo before confirming.');choices.replaceChildren();const b=option(row);select(row,b);}
   (row?use:editClosest).focus();
  });
 }
 function openManualCrop(){if(!src||inProgress)return;run++;manualCrop=true;result.hidden=locate.hidden=areaChoices.hidden=manualBox.hidden=editClosest.hidden=familySearch.hidden=areaHelp.hidden=true;frame.hidden=scan.hidden=false;scan.disabled=false;chosen=null;
  if(focusRegion){const r=focusRegion,x=src.width,y=src.height;corners=[[r.x*x,r.y*y],[(r.x+r.w)*x,r.y*y],[(r.x+r.w)*x,(r.y+r.h)*y],[r.x*x,(r.y+r.h)*y]];}
  frame.style.maxWidth=(Math.min(320,300*src.width/src.height))+'px';paint();status.textContent=T('Move the four dots to the corners of the sign face.');}
 const use=App.btn(T(previewOnly?'Preview selected reference':'Use selected reference'),()=>{if(chosen&&pane.isConnected&&!inProgress&&!use.disabled){use.disabled=true;onPick(chosen);}},'small');use.disabled=true;
 const handles=names.map((n,i)=>{const b=h('button',{type:'button',class:'sign-photo-dot','aria-label':T(n)});
  b.onpointerdown=e=>{e.preventDefault();b.focus();b.setPointerCapture(e.pointerId);};
  b.onpointermove=e=>{if(!src||!b.hasPointerCapture(e.pointerId))return;const r=draw.getBoundingClientRect();move(i,[(e.clientX-r.x)*src.width/r.width,(e.clientY-r.y)*src.height/r.height]);};
  b.onkeydown=e=>{const p={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!p||!src)return;e.preventDefault();move(i,[corners[i][0]+p[0]*src.width*(e.shiftKey?.05:.012),corners[i][1]+p[1]*src.height*(e.shiftKey?.05:.012)]);};frame.append(b);return b;});
 function move(i,[x,y]){if(inProgress)return;const p=corners.slice();p[i]=[cut(x,1,src.width-2),cut(y,1,src.height-2)];if(proper(p)){corners=p;paint();}}
 function paint(){draw.width=src.width;draw.height=src.height;const cx=draw.getContext('2d');cx.drawImage(src,0,0);cx.strokeStyle='#34f5ce';cx.lineWidth=Math.max(3,src.width/110);cx.beginPath();corners.forEach(([x,y],i)=>i?cx.lineTo(x,y):cx.moveTo(x,y));cx.closePath();cx.stroke();handles.forEach((b,i)=>{b.style.left=(100*corners[i][0]/src.width)+'%';b.style.top=(100*corners[i][1]/src.height)+'%';});}
 file.onchange=()=>{const f=file.files[0];file.value='';if(f)void openPhoto(f);};
 async function openPhoto(f){if(!f||!pane.isConnected)return;
  const token=++run;inProgress=true;chosen=null;focusRegion=null;detected=null;manualCrop=false;closestRow=null;manualBox.hidden=editClosest.hidden=true;result.hidden=true;locate.hidden=areaChoices.hidden=areaHelp.hidden=true;frame.hidden=true;scan.hidden=true;adjust.hidden=true;use.disabled=true;src=null;
  if(f instanceof Blob&&f.size>28*1024*1024){status.textContent=T('Photo too large. Take a new photo or use catalogue search.');inProgress=false;return;}
  const own=f instanceof Blob,good=own||(typeof f==='string'&&(/^blob:/.test(f)||/^data:image\/(?:jpe?g|png|webp);base64,/i.test(f)));
  if(!good){status.textContent=T('Could not open this photo. Retake it or use catalogue search.');inProgress=false;return;}
  const url=own?URL.createObjectURL(f):f;status.textContent=T('Opening photo…');
  try{const im=new Image();im.src=url;await im.decode();if(token!==run||!pane.isConnected)return;
    const s=Math.min(1,1600/Math.max(im.naturalWidth,im.naturalHeight)),w=Math.round(im.naturalWidth*s),hh=Math.round(im.naturalHeight*s);if(w<24||hh<24)throw Error('Small photo');
    src=canvas(w,hh);src.getContext('2d').drawImage(im,0,0,w,hh);corners=[[w*.13,hh*.12],[w*.87,hh*.12],[w*.87,hh*.88],[w*.13,hh*.88]];
    fileText.textContent=T('Use another photo');
    if(mode){inProgress=false;await autoFind(false);return;}
    frame.style.maxWidth=(Math.min(320,300*w/hh))+'px';frame.hidden=false;scan.hidden=false;scan.disabled=false;paint();status.textContent=T('Move the four dots to the corners of the sign face.');
  }catch{if(token===run)status.textContent=T('Could not open this photo. Retake it or use catalogue search.');}
  finally{if(own)URL.revokeObjectURL(url);if(token===run)inProgress=false;}
 }
 async function autoFind(forceTap){if(!src||inProgress||!pane.isConnected)return;status.textContent=T('Looking for a sign in the photo…');
  const stamp=++run;familyCode=null;familySearch.hidden=true;inProgress=true;await new Promise(r=>requestAnimationFrame(()=>r()));if(stamp!==run||!pane.isConnected)return;
  let f;try{f=detected||root.SurveySignLocate.find(src);detected=f;}catch{inProgress=false;status.textContent=T('Match unavailable. Search the catalogue or try another photo.');return;}inProgress=false;focusRegion=null;
  if(!forceTap&&f.strong.length===1){focusRegion=f.strong[0];locate.hidden=areaChoices.hidden=areaHelp.hidden=true;await doRank();return;}
  const night=f.strong.some(r=>r.family==='stopOctagon'||r.family==='entryCircle'||r.family==='closestStop');
  const picks=(forceTap&&night?f.weak:(f.strong.length?f.strong:f.weak)).slice().sort((a,b)=>{
   const ay=a.y+a.h/2,by=b.y+b.h/2;
   return Math.floor(ay/.115)-Math.floor(by/.115)||(a.x+a.w/2)-(b.x+b.w/2)||ay-by;
  });
  manualBox.hidden=false;status.textContent=T(!picks.length?'No clear sign found in this frame. Try a closer sign-face photo or use catalogue search.':picks.length>1?'More than one possible sign. Tap the one you mean.':'Tap the sign you want to match.');
  const k=Math.min(1,500/src.width,700/src.height),mini=canvas(Math.max(1,Math.round(src.width*k)),Math.max(1,Math.round(src.height*k)));
  mini.getContext('2d').drawImage(src,0,0,mini.width,mini.height);whole.src=mini.toDataURL();locate.style.width=Math.min(340,410*src.width/src.height)+'px';locate.hidden=areaHelp.hidden=false;markers.replaceChildren();areaChoices.replaceChildren();areaChoices.hidden=picks.length<2;
  for(const [i,r] of picks.entries()){
   const label=T('Match sign area {1}',i+1), choose=()=>{if(inProgress||!pane.isConnected)return;focusRegion=r;locate.hidden=areaChoices.hidden=areaHelp.hidden=true;void doRank();};
   const pick=h('button',{type:'button',class:'sign-locate-marker',text:String(i+1),'aria-label':label});
   Object.assign(pick.style,{left:r.x*100+'%',top:r.y*100+'%',width:r.w*100+'%',height:r.h*100+'%'});pick.onclick=choose;markers.append(pick);
   if(picks.length>1){
    const cut=root.SurveySignLocate.crop(src,r,.07), tile=canvas(92,62),c=tile.getContext('2d'),s=Math.min(tile.width/cut.width,tile.height/cut.height),w=cut.width*s,hh=cut.height*s;
    c.fillStyle='#e4edf7';c.fillRect(0,0,tile.width,tile.height);c.drawImage(cut,(tile.width-w)/2,(tile.height-hh)/2,w,hh);
    const choice=h('button',{type:'button',class:'sign-area-choice','aria-label':label},h('img',{src:tile.toDataURL(),alt:''}),h('span',{text:String(i+1),dir:'ltr'}));choice.onclick=choose;areaChoices.append(choice);
   }
  }
 }
 whole.onclick=e=>{
  if(!src||inProgress||locate.hidden||!pane.isConnected)return;
  const b=whole.getBoundingClientRect();if(!b.width||!b.height)return;
  const x=cut((e.clientX-b.left)/b.width,0,1),y=cut((e.clientY-b.top)/b.height,0,1),wf=.27,hf=Math.min(.34,wf*src.width/src.height);
  focusRegion={x:cut(x-wf/2,.012,.988-wf),y:cut(y-hf/2,.012,.988-hf),w:wf,h:hf};
  openManualCrop();
 };
 function select(row,btn){if(!pane.isConnected)return;chosen=row;choices.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));use.disabled=false;}
 function option(row){const thumb=Signs.thumb(row,68);artThumb(row,thumb);const b=h('button',{class:'sign-photo-choice',type:'button','aria-pressed':'false'},thumb,h('span',null,h('b',{text:row.code,dir:'ltr'}),h('span',{text:row.name,dir:'auto'})));b.onclick=()=>select(row,b);choices.append(b);return b;}
 async function doRank(){if(!src||(mode&&!manualCrop?!focusRegion:!proper(corners))||inProgress||!pane.isConnected)return;
  if(mode&&!manualCrop&&focusRegion.family==='blueFragment'){status.textContent=T('No reliable suggestion. Check the sign area or use catalogue search.');adjust.hidden=false;manualBox.hidden=false;return;}
  inProgress=true;chosen=null;use.disabled=true;manualBox.hidden=editClosest.hidden=adjust.hidden=true;closestRow=null;familyCode=null;familySearch.hidden=true;const token=++run;
  const alive=()=>token===run&&pane.isConnected;
  scan.disabled=true;status.textContent=T('Comparing with the catalogue on this phone…');
  try {const area=mode&&!manualCrop?focusRegion:null;
    const cut=area?root.SurveySignLocate.crop(src,area):warp(src,corners),offered=permitted(rows);
    const shapeFamily=area?.family||(manualCrop&&touchedSameFace(focusRegion,corners,src)?focusRegion?.family:null);
    const special={closestStop:'R100',closestChevron:'W301-L/R',closestFreeway:'G101',closestUTurn:'R112'}[shapeFamily];
    const check=special?{rows:[],detail:'lowConfidenceShape'}:root.SurveySignHybrid?await root.SurveySignHybrid.classify(cut,offered,alive,area?.family||null):{rows:null};
    let found=check.rows===null?await rank(cut,offered,alive):check.rows;
    if(!alive())return;
    if(!found.length){
      const fromScope=['countdownUnclear','pathUnclear','passFamily'].includes(check.detail)?scopedFamily(offered,check.familyCode):null;
      if(special)closestRow=closeFamily(offered,special);
      else if(fromScope)closestRow=fromScope;
      if(closestRow)found=[closestRow];
    }
    if(!alive())return;
    choices.replaceChildren();readout.hidden=true;familyCode=mode&&!found.length?check.familyCode:null;familySearch.hidden=!familyCode;
    caption.textContent=T(closestRow?'Closest catalogue match · Check and edit':!found.length?'No catalogue suggestion':['speed','schoolSpeed','countdown','pathSide','narrowSide'].includes(check.detail)?'Catalogue family (example only)':'Catalogue suggestions');
    compare.src=cut.toDataURL();result.hidden=false;frame.hidden=true;scan.hidden=true;adjust.hidden=false;manualBox.hidden=!mode||manualCrop;
    editClosest.hidden=!closestRow;
    if(!found.length){status.textContent=T(check.detail==='countdownUnclear'&&familyCode?'Could not confirm the bar count. Search Countdown markers.':check.detail==='reader'?'Text reader unavailable. Search the catalogue or download for offline use.':check.detail==='speedUnclear'?'Could not confirm the number. Check the sign and search the catalogue.':mode?'No reliable suggestion. Check the sign area or use catalogue search.':'No reliable suggestion. Adjust the crop, retake the photo, or search the catalogue.');use.hidden=true;return;}
    if(check.reading){readout.hidden=false;
      if(check.detail==='countdown')readout.textContent=T('Marker read: {1}, {2} bar(s), {3}. The catalogue groups these variants.',check.reading.variant,check.reading.bars,T(check.reading.lean==='risesRight'?'bars rise to the right':'bars fall to the right'));
      else if(check.detail==='narrowSide')readout.textContent=T(check.reading==='left'?'Layout read: road narrows from the left.':'Layout read: road narrows from the right.');
      else if(check.detail==='pathSide')readout.textContent=T(check.reading==='left'?'Layout read: bicycle on the left, pedestrian on the right.':'Layout read: bicycle on the right, pedestrian on the left.');
      else readout.textContent=T(check.detail==='speed'||check.detail==='schoolSpeed'?'Number read: {1}. Check it against the photo. The catalogue groups speeds under one reference.':'Wording read: {1}. Check it against the photo.',check.reading);
    }
    status.textContent=T(closestRow?'Closest match only. Check the shape, colour, arrows and wording. Edit if needed.':'Suggestions only. Compare the symbols, arrows and wording before choosing.');use.hidden=false;
    found.forEach(option);
  } catch{if(alive())status.textContent=T('Match unavailable. Search the catalogue or try another photo.');}
  finally{if(alive()){inProgress=false;scan.disabled=false;}}
 }
 function search(code){run++;chosen=null;src=null;detected=null;familyCode=null;familySearch.hidden=true;use.disabled=true;inProgress=false;body.hidden=true;trigger.hidden=false;frame.hidden=scan.hidden=adjust.hidden=result.hidden=locate.hidden=areaChoices.hidden=areaHelp.hidden=true;whole.removeAttribute('src');markers.replaceChildren();fileText.textContent=T('Take or choose photo');status.textContent=T('Choose a clear photo of one sign face. The photo is used only for matching.');compare.removeAttribute('src');draw.width=draw.height=1;choices.replaceChildren();manualBox.hidden=editClosest.hidden=true;closestRow=null;manualCrop=false;photoMode(false);manual(typeof code==='string'?code:'');}
 body.append(h('label',{class:'sign-photo-upload',...(initialPhoto?{hidden:''}:{})},fileText,file),status,h('small',{class:'note sign-photo-privacy',text:T(initialPhoto?'Matching does not upload this photo again.':'This photo is not added to the survey.')}),frame,locate,areaChoices,areaHelp,h('div',{class:'sign-photo-buttons'},scan,adjust,manualBox),result,offline,familySearch,App.btn(T('Use catalogue search'),search,'grey small'));
 result.append(readout,h('div',{class:'sign-photo-comparison'},h('div',null,h('small',{class:'note',text:T('Your photo')}),compare),h('div',null,caption,choices)),h('div',{class:'sign-photo-buttons'},editClosest,use));
 pane.append(trigger,h('small',{class:'note sign-photo-limit',text:T('Pilot: clear parking, direction, warning and selected speed signs. Use catalogue search if there is no match.')}),body);if(initialPhoto){queueMicrotask(()=>{if(!pane.isConnected)return;body.hidden=false;trigger.hidden=true;photoMode(true);void openPhoto(initialPhoto);});}return pane;
}
root.SurveySignPhoto={mount,rank};
})(window);
