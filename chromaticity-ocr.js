(function(root){
'use strict';
const make=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
const path=f=>new URL('reflective-ocr-v1/'+f,document.baseURI).href;
const cache='signage-reflective-ocr-v1',files=['tesseract.min.js','worker.min.js','tesseract-core-lstm.wasm.js','eng.traineddata.gz'];
const norm=x=>String(x??'').trim().replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)&15)).replace(/[٫,]/g,'.');
const tuple=['Y','x','y'];
function value(v,k){const text=norm(v);if(!new RegExp(k==='Y'?'^[0-9]{1,5}(?:\\.[0-9]{1,4})?$':'^(?:0|1)(?:\\.[0-9]{1,4})?$').test(text))return null;const n=Number(text);return k!=='Y'&&n>1?null:text;}
function compatible(v){return v.length===3&&tuple.every((k,i)=>value(v[i],k)!==null)&&Math.round(Number(v[1])*10000)+Math.round(Number(v[2])*10000)<=10000;}
function scanValue(s,k){const z=norm(s);return /^\d{1,5}\.\d{4}$/.test(z)?value(z,k):null;}
function parse(raw){
 const out=['','',''];let idx=0,last=-1;const rx=/^\s*([YyXx¥])\s*[:=|]?\s*([0-9٠-٩۰-۹]+\s*[.٫,]\s*[0-9٠-٩۰-۹]{4})\s*$/;
 for(const line of String(raw||'').split(/\r?\n/)){const m=rx.exec(line);if(!m)continue;const k=m[1];
  idx=k.toLowerCase()==='x'?1:last<1?((k==='Y'||k==='¥')?0:2):2;
  if(idx<=last)return ['','',''];const n=scanValue(m[2].replace(/\s+/g,''),tuple[idx]);if(n){out[idx]=n;last=idx;}
 }
 return out;
}
function combine(rows,context){if(!context)return ['','',''];const out=tuple.map((_,i)=>{const v=rows.map(r=>r[i]).filter(Boolean);return v.length>=2&&new Set(v).size===1?v[0]:'';});
 if(out[1]&&out[2]&&!compatible([out[0]||'0',out[1],out[2]])){out[1]='';out[2]='';}return out;
}
const mode=s=>/\bC\s*I\s*E\s*Y\s*[xX]\s*[yY]\b/i.test(String(s).replace(/[\r\n]+/g,' '));
const proper=p=>p.length===4&&p.every(([x,y],i)=>{const [b,c]=p[(i+1)%4],[d,e]=p[(i+2)%4];return (b-x)*(e-c)-(c-y)*(d-b)>100;});
function rectify(source,p){const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=p;
 const dx=x1-x2,ex=x3-x2,fx=x0-x1+x2-x3,dy=y1-y2,ey=y3-y2,fy=y0-y1+y2-y3;
 const det=dx*ey-ex*dy;if(!proper(p)||Math.abs(det)<100)throw Error('Check crop corners');
 const g=(fx*ey-ex*fy)/det,k=(dx*fy-fx*dy)/det,W=860,H=540,c=make(W,H),cx=c.getContext('2d',{willReadFrequently:true});
 const src=source.getContext('2d').getImageData(0,0,source.width,source.height).data,dst=cx.createImageData(W,H);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const u=x/(W-1),v=y/(H-1),w=1+g*u+k*v;
  const a=Math.max(0,Math.min(source.width-1,Math.round((x0+(x1-x0+g*x1)*u+(x3-x0+k*x3)*v)/w)));
  const b=Math.max(0,Math.min(source.height-1,Math.round((y0+(y1-y0+g*y1)*u+(y3-y0+k*y3)*v)/w)));
  const i=(b*source.width+a)*4,j=(y*W+x)*4;dst.data[j]=src[i];dst.data[j+1]=src[i+1];dst.data[j+2]=src[i+2];dst.data[j+3]=255;
 }
 cx.putImageData(dst,0,0);return c;
}
function legacySwatch(panel){
 const w=215,h=135,tmp=make(w,h),cx=tmp.getContext('2d',{willReadFrequently:true});cx.imageSmoothingQuality='high';cx.drawImage(panel,0,0,w,h);const a=cx.getImageData(0,0,w,h).data;
 const diff=(a,b)=>a.map((x,i)=>x-b[i]);
 const median=xs=>xs.sort((x,y)=>x-y)[Math.floor(xs.length/2)];
 function patch(x,y,rx,ry){const v=[[],[],[]];for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
  const z=(Math.round(h*(y+j*ry/2))*w+Math.round(w*(x+i*rx/2)))*4;v.forEach((s,k)=>s.push(a[z+k]));
 }return v.map(median);}
 function kind(p,b){const [r,g,v]=p,[dr,dg,db]=diff(p,b);
  if(dr>78&&r-g>53&&r-v>39&&dg<63)return 'Red';
  if(dr>66&&dg>51&&db>26&&r>81&&r/g>.65&&r/v>.52&&Math.abs(dr-dg)<53)return 'White';
  if(v>150&&db>50&&dg>62&&dr<53&&g-r>62&&v-r>85)return 'Blue';
  return '';
 }
 const tally={};
 for(let ix=23;ix<=31;ix++)for(let iy=13;iy<=20;iy++){
  const x=ix/100,y=iy/100;
  const outside=[patch(x+.055,y,.011,.015),patch(x+.057,y+.035,.011,.014),patch(x,y+.084,.015,.015)];
  const bg=[0,1,2].map(i=>median(outside.map(p=>p[i])));
  // Its surroundings must still look like the instrument's blue panel.
  if(outside.some(p=>p[2]-p[1]<24||p[2]-p[0]<42||Math.max(...diff(p,bg).map(Math.abs))>34))continue;
  const inside=[patch(x,y,.015,.023),patch(x-.011,y-.019,.006,.01),patch(x+.011,y+.019,.006,.01),patch(x-.011,y+.019,.006,.01),patch(x+.011,y-.019,.006,.01)];
  const k=kind(inside[0],bg);
  if(!k||inside.slice(1).filter(p=>kind(p,bg)===k&&Math.max(...diff(p,inside[0]).map(Math.abs))<=49).length!==4)continue;
  // Three paired edges plus the solid interior reject glare across the panel,
  // text and coloured borders that do not form a small isolated swatch.
  if([patch(x+.040,y,.008,.012),patch(x,y+.061,.010,.009),patch(x-.043,y,.005,.012)].filter(p=>kind(p,bg)!==k).length<3)continue;
  tally[k]=(tally[k]||0)+1;
 }
 const rank=Object.entries(tally).sort((a,b)=>b[1]-a[1]);
 return rank.length===1&&rank[0][1]>=3?rank[0][0]:'';
}
/* Use a square inside the CIE display, directly below the red header and to the
   right of the sample ID. The verified x and y readings may veto a hue, but
   never create a suggestion without a matching visible swatch. */
function swatch(panel,values=[]){
 const w=430,h=270,tmp=make(w,h),cx=tmp.getContext('2d',{willReadFrequently:true});
 cx.imageSmoothingQuality='high';cx.drawImage(panel,0,0,w,h);const a=cx.getImageData(0,0,w,h).data;
 const sample=(x,y)=>{const z=(y*w+x)*4;return [a[z],a[z+1],a[z+2]];};
 const median=xs=>xs.sort((x,y)=>x-y)[Math.floor(xs.length/2)];
 const spread=items=>{const med=[0,1,2].map(i=>median(items.map(p=>p[i])));return [med,median(items.map(p=>Math.max(...p.map((v,i)=>Math.abs(v-med[i])))))];};
 const lum=([r,g,b])=>.299*r+.587*g+.114*b;
 const sampleBox=(cx,cy,rx,ry)=>{const p=[];for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++)p.push(sample(Math.round(cx+x*rx/2),Math.round(cy+y*ry/2)));return spread(p);};
 function components(x0,y0,x1,y1,enabled){
  x0=Math.max(1,Math.floor(x0));y0=Math.max(1,Math.floor(y0));x1=Math.min(w-2,Math.ceil(x1));y1=Math.min(h-2,Math.ceil(y1));
  const W=x1-x0+1,H=y1-y0+1;if(W<3||H<3)return [];const labels=new Uint8Array(W*H),q=new Int32Array(W*H),boxes=[];
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(enabled(sample(x+x0,y+y0),x+x0,y+y0))labels[y*W+x]=1;
  for(let i=0;i<labels.length;i++)if(labels[i]){
   let n=1,l=W,r=0,t=H,b=0;labels[i]=0;q[0]=i;
   for(let j=0;j<n;j++){const k=q[j],x=k%W,y=k/W|0;l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
    for(const p of [x>0?k-1:-1,x+1<W?k+1:-1,k-W,k+W])if(p>=0&&p<labels.length&&labels[p]){labels[p]=0;q[n++]=p;}}
   const width=r-l+1,height=b-t+1;
   if(n>=16&&width>=4&&height>=3)boxes.push({n,l:l+x0,r:r+x0,t:t+y0,b:b+y0,w:width,h:height,fill:n/(width*height),touch:l===0||r===W-1||t===0||b===H-1});
  }return boxes;
 }
 const redHeader=([r,g,b])=>r>=92&&r-g>=26&&r-b>=10&&b>=15;
 // Require a thick red band: the thin rule can run across the entire display.
 const heads=components(1,1,.60*w,.29*h,(_p,x,y)=>y<h-4&&[y-1,y+1,y+4].every(yy=>redHeader(sample(x,yy)))).filter(b=>b.l<.22*w&&b.t<.22*h&&b.w>=.14*w&&b.w<=.54*w&&b.h>=4&&b.h<=.13*h&&b.w/b.h>=3.2&&b.w/b.h<20&&b.fill>=.37);
 const [,x,y]=values;if(!x||!y)return '';
 const X=Number(x),Y=Number(y);
 const hueOK={Blue:X>=.130&&X<=.180&&Y>=.092&&Y<=.226,Red:X>=.566&&X<=.650&&Y>=.292&&Y<=.358,White:X>=.292&&X<=.337&&Y>=.309&&Y<=.355};
 const kind=(p,bg)=>{const [r,g,b]=p,[dr,dg,db]=p.map((v,i)=>v-bg[i]);
  if(dr>=42&&r-g>=32&&r>=b*.86&&dr-dg>=24&&dr-db>=29)return 'Red';
  if(db>=29&&b-r>=35&&db-dr>=24&&g-r>=15&&b>=85&&dg>=13)return 'Blue';
  if(dr>=46&&dg>=42&&db>=28&&r>=109&&r>=g*.73&&r>=b*.59&&Math.abs(dr-dg)<=48)return 'White';
  return '';
 };
 const original=legacySwatch(panel), legacy=hueOK[original]?original:'';
 const wanted=hueOK.Blue?'Blue':hueOK.Red?'Red':'';if(!wanted||legacy)return legacy;
 const candidates=[];
 for(const hdr of heads){
  const scale=hdr.w;
  for(let cx=Math.round(hdr.l+.60*scale);cx<=hdr.l+.94*scale;cx+=2)for(let cy=hdr.b+5;cy<=hdr.b+Math.max(16,hdr.h*2.35);cy+=2){
   for(const s of [.052,.066,.080,.094]){
    const rx=s*scale,ry=rx*.89;
    if(cy-1.10*ry<=hdr.b||cx+1.78*rx>=.67*w||cy+1.75*ry>=.43*h)continue;
    const quick=kind(sample(cx,cy),sample(Math.round(cx+1.55*rx),cy));if(quick!==wanted)continue;
    const [p,v]=sampleBox(cx,cy,rx*.50,ry*.50);if(v>19)continue;
    const outside=[[cx+1.55*rx,cy],[cx+1.60*rx,cy+1.43*ry],[cx,cy+1.50*ry]].map(([x,y])=>sampleBox(x,y,rx*.20,ry*.20));
    const [bg,dis]=spread(outside.map(x=>x[0]));
    if(dis>24||outside.some(([q,m])=>m>27||q[2]-q[0]<17||q[2]-q[1]<8||lum(q)>142))continue;
    const k=kind(p,bg);if(!k||!hueOK[k]||outside.some(([q])=>kind(q,bg)===k||Math.max(...q.map((v,i)=>v-bg[i]))>25))continue;
    const inner=[[-.61,-.58],[-.61,.58],[.61,.58],[.61,-.58]].map(([dx,dy])=>sampleBox(cx+dx*rx,cy+dy*ry,rx*.22,ry*.21)[0]);
    if(inner.some(q=>kind(q,bg)!==k||Math.max(...q.map((v,i)=>Math.abs(v-p[i])))>32))continue;
    const edges=[[-1.39,0],[1.39,0],[0,1.39],[0,-1.22]].map(([dx,dy])=>sampleBox(cx+dx*rx,cy+dy*ry,rx*.16,ry*.17)[0]);
    if(edges.some(q=>kind(q,bg)===k)||edges.slice(0,3).filter(q=>Math.max(...p.map((v,i)=>Math.abs(v-q[i])))>=34).length<3)continue;
    const score=1-v/40-Math.abs((cx-hdr.l)/hdr.w-.78)*.7-.15*Math.abs(s-.071)*10;
    candidates.push({x:cx,y:cy,k,score});
   }
  }
 }
 candidates.sort((a,b)=>b.score-a.score);const best=candidates[0];
 if(!best||candidates.length<2)return legacy;
 if(candidates.some(a=>a.k!==best.k||Math.hypot(a.x-best.x,a.y-best.y)>10&&a.score>.82*best.score))return '';
 return legacy&&legacy!==best.k?'':best.k;
}
function enhance(source,box,channel=0,binary=false){const [x,y,w,h]=box.map((q,i)=>Math.round(q*(i%2?source.height:source.width)));
 const img=source.getContext('2d').getImageData(x,y,w,h),a=img.data,hist=new Uint32Array(256);
 for(let i=0;i<a.length;i+=4){const z=Math.round(channel===1?.22*a[i]+.78*a[i+1]:.40*a[i]+.60*a[i+1]);a[i]=z;hist[z]++;}
 const q=f=>{let n=0;for(let z=0;z<256;z++){n+=hist[z];if(n>=f*w*h)return z;}return 255;};
 const lo=q(.18),hi=q(.97),span=Math.max(12,hi-lo);
 for(let i=0;i<a.length;i+=4){let z=255*(1-Math.max(0,Math.min(1,(a[i]-lo)/span)));if(binary)z=z<118?0:255;a[i]=a[i+1]=a[i+2]=z;}
 const c=make(w+42,h+42),cx=c.getContext('2d');cx.fillStyle='white';cx.fillRect(0,0,c.width,c.height);cx.putImageData(img,21,21);return c;
}
let readyScript;
async function ready(){if(!root.caches)return false;try{const s=await caches.open(cache);return (await Promise.all(files.map(f=>s.match(path(f))))).every(Boolean);}catch{return false;}}
async function preload(){if(!root.caches||!navigator.serviceWorker?.controller)throw Error('Offline storage unavailable');const s=await caches.open(cache);await Promise.all(files.map(f=>s.match(path(f)).then(k=>k||s.add(path(f)))));return ready();}
function library(){if(root.Tesseract)return Promise.resolve(root.Tesseract);return readyScript||(readyScript=new Promise((ok,no)=>{const s=document.createElement('script');s.src=path(files[0]);s.onload=()=>root.Tesseract?ok(root.Tesseract):no(Error('Reader unavailable'));s.onerror=()=>no(Error('Reader unavailable'));document.head.append(s);}).catch(e=>{readyScript=null;throw e;}));}
async function read(source,corners){const panel=rectify(source,corners);let worker,closed=false,timer;const run=async()=>{
 const t=await library();if(closed)throw Error('Expired');worker=await t.createWorker('eng',1,{workerPath:path(files[1]),corePath:path(files[2]),langPath:path(''),cacheMethod:'none',workerBlobURL:false,errorHandler:()=>{}});if(closed){await worker.terminate();throw Error('Expired');}
 await worker.setParameters({tessedit_pageseg_mode:'6'});
 const txt=async(c)=>{if(closed)throw Error('Expired');return (await worker.recognize(c)).data.text;};
 let ctx=await txt(enhance(panel,[0,.10,.29,.65]));
 if(!mode(ctx))ctx=await txt(enhance(panel,[0,.07,.33,.70],1));
 if(!mode(ctx)){for(const box of [[0,.23,.245,.23],[.01,.265,.225,.14],[0,.10,.26,.58]]){if(mode(ctx))break;ctx=await txt(enhance(panel,box,1,true));}}
 if(!mode(ctx))return {panel,mode:false,values:['','',''],colour:''};
 const raw=[];
 raw.push(await txt(enhance(panel,[.35,.19,.62,.56])));
 raw.push(await txt(enhance(panel,[.34,.17,.62,.60],1)));
 if(!combine(raw.map(parse),true).every(Boolean))raw.push(await txt(enhance(panel,[.33,.18,.64,.61],0,true)));
 if(!combine(raw.map(parse),true).every(Boolean)){raw.push(await txt(enhance(panel,[.36,.20,.61,.55],1,true)));raw.push(await txt(enhance(panel,[.40,.20,.57,.55])));}
 const values=combine(raw.map(parse),true);
 return {panel,mode:true,values,colour:swatch(panel,values)};
 };try{return await Promise.race([run(),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('Reader timed out')),26000);})]);}
 finally{clearTimeout(timer);closed=true;if(worker)worker.terminate().catch(()=>{});}}
root.ChromaticityOCR={norm,tuple,value,compatible,parse,combine,mode,proper,swatch,read,ready,preload};
})(typeof window==='undefined'?globalThis:window);
