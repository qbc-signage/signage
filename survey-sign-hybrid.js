(function(root){
'use strict';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), C=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
const files=['tesseract.min.js','worker.min.js','tesseract-core-lstm.wasm.js','eng.traineddata.gz'];
const path=x=>new URL('reflective-ocr-v1/'+x,document.baseURI).href, cacheName='signage-reflective-ocr-v1';
async function ready(){try{const c=await caches.open(cacheName);return (await Promise.all(files.map(f=>c.match(path(f))))).every(Boolean);}catch{return false;}}
async function preload(){if(!navigator.serviceWorker?.controller)throw Error('Offline cache unavailable');const c=await caches.open(cacheName);await Promise.all(files.map(f=>c.match(path(f)).then(v=>v||c.add(path(f)))));return ready();}
let lib;function engine(){if(root.Tesseract)return Promise.resolve(root.Tesseract);if(lib)return lib;lib=new Promise((ok,fail)=>{const s=document.createElement('script');s.src=path(files[0]);s.onload=()=>root.Tesseract?ok(root.Tesseract):fail(Error('No reader'));s.onerror=()=>fail(Error('No reader'));document.head.append(s);}).catch(e=>{lib=null;throw e;});return lib;}
function masks(source,N=128){const c=C(N,N),ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,N,N);ctx.drawImage(source,0,0,N,N);const z=ctx.getImageData(0,0,N,N).data;
 const red=new Uint8Array(N*N),strict=new Uint8Array(N*N),blue=new Uint8Array(N*N),green=new Uint8Array(N*N),gold=new Uint8Array(N*N),amber=new Uint8Array(N*N),pale=new Uint8Array(N*N),gray=new Float32Array(N*N),v=new Float32Array(N*N);
 for(let j=0;j<v.length;j++){const k=j*4,r=z[k]/255,g=z[k+1]/255,b=z[k+2]/255,m=Math.max(r,g,b),n=Math.min(r,g,b),s=(m-n)/(m+.001);v[j]=m;gray[j]=.299*r+.587*g+.114*b;
 red[j]=r>.29&&s>.37&&r>1.31*g+.042&&r>1.22*b+.02;strict[j]=red[j]&&r>1.74*g+.032&&r>1.37*b+.018&&s>.56;
 blue[j]=b>r*1.19+.035&&b>g*1.1&&s>.20&&m>.21;
 green[j]=g>r*.99&&g>b*1.43&&g>.43&&s>.32;gold[j]=r>.43&&g>.32&&g>r*.61&&b<g*.65&&s>.25;
 amber[j]=r>.22&&g>r*.55&&r>g*.99&&b<g*.70&&s>.29;
 pale[j]=s<.31&&m>.53;}
 return {N,c,red,strict,blue,green,gold,amber,pale,gray,v};}
function bbox(arr,N){let n=0,x1=N,x2=0,y1=N,y2=0;for(let i=0;i<arr.length;i++)if(arr[i]){const x=i%N,y=(i/N)|0;n++;x1=Math.min(x1,x);x2=Math.max(x2,x);y1=Math.min(y1,y);y2=Math.max(y2,y);}return {n,x1,x2,y1,y2,w:x2-x1+1,h:y2-y1+1};}
const sum=a=>a.reduce((s,v)=>s+v,0);
function band(m,N,b,lo,hi){let n=0,w=0;for(let y=b.y1+Math.ceil(lo*b.h);y<=Math.min(b.y2,b.y1+hi*b.h);y++){for(let x=b.x1;x<=b.x2;x++){n+=m[y*N+x];w++;}}return n/Math.max(1,w);}
function interior(m,N,b,pct){let n=0,w=0;for(let y=b.y1+Math.floor(b.h*pct);y<b.y2-b.h*pct;y++)for(let x=b.x1+Math.floor(b.w*pct);x<b.x2-b.w*pct;x++){n+=m[y*N+x];w++;}return n/Math.max(1,w);}
function support(m,N,b,ylo,yhi){const xx=[];for(let x=b.x1;x<=b.x2;x++){let n=0;for(let y=b.y1+Math.floor(b.h*ylo);y<=b.y1+b.h*yhi&&y<N;y++)n+=m[y*N+x];if(n>=2)xx.push(x);}return xx;}
function box(source){const k=masks(source,96),ctx=k.c.getContext('2d'),a=ctx.getImageData(0,0,96,96).data, m=new Uint8Array(9216);for(let i=0;i<m.length;i++){const k0=i*4;m[i]=!(Math.min(a[k0],a[k0+1],a[k0+2])>215&&Math.max(a[k0],a[k0+1],a[k0+2])-Math.min(a[k0],a[k0+1],a[k0+2])<22);}
 const v=bbox(m,96);return v.w>8&&v.h>8?[Math.max(0,(v.x1-1)/96),Math.max(0,(v.y1-1)/96),Math.min(1,(v.w+2)/96),Math.min(1,(v.h+2)/96)]:[0,0,1,1];}
function extract(im,p){const c=C(Math.max(10,Math.round(im.width*p[2])),Math.max(10,Math.round(im.height*p[3])));c.getContext('2d').drawImage(im,...p.map((v,i)=>v*(i%2?im.height:im.width)),0,0,c.width,c.height);return c;}
function affine(img,src,tgt,N){const c=C(N,N),ctx=c.getContext('2d');const [[x,y],[u,v],[w,z]]=src,[[x1,y1],[u1,v1],[w1,z1]]=tgt;const d=(u-x)*(z-y)-(w-x)*(v-y);if(Math.abs(d)<.001)return null;
 const a=((u1-x1)*(z-y)-(w1-x1)*(v-y))/d,b=((v1-y1)*(z-y)-(z1-y1)*(v-y))/d,cx=((w1-x1)*(u-x)-(u1-x1)*(w-x))/d,e=((z1-y1)*(u-x)-(v1-y1)*(w-x))/d;
 ctx.fillStyle='#fff';ctx.fillRect(0,0,N,N);ctx.setTransform(a,b,cx,e,x1-a*x-cx*y,y1-b*x-e*y);ctx.drawImage(img,0,0);return c;}
function tri(m){const {N}=m;for(const mask of [m.strict,m.red]){const b=bbox(mask,N);if(b.n<N*N*.06||b.h<40||b.w<42||b.n>N*N*.59)continue;
 const h1=support(mask,N,b,.035,.18),h2=support(mask,N,b,.82,.96);
 const ratio=h1.length/Math.max(1,h2.length);if(ratio>.67&&ratio<1.5)continue;
 const down=ratio>=1.5,wide=down?h1:h2,tip=down?h2:h1;if(wide.length<b.w*.55||tip.length>b.w*.63||!tip.length)continue;
 const med=(tip[0]+tip[tip.length-1])/2, wing=wide[wide.length-1]-wide[0];if(med<wide[0]+wing*.2||med>wide[0]+wing*.8)continue;
 const base=down?b.y1:b.y2, end=down?b.y2:b.y1;
 const src=[[med,end],[wide[0],base],[wide[wide.length-1],base]],tgt=down?[[56,105],[5,7],[107,7]]:[[56,7],[5,105],[107,105]];
 const normalized=affine(m.c,src,tgt,112);if(!normalized)continue;
 const a=masks(normalized,112),draft=[];let light=[],gold=0,inside=0;
 for(let j=0;j<112*112;j++){const x=j%112,y=(j/112)|0;const dist=down?(99-y):(y-12);if(y>21&&y<94&&Math.abs(x-56)<dist*.49-9){draft.push(j);inside++;gold+=a.gold[j];if(!a.red[j])light.push(a.v[j]);}}
 if(!inside||gold/inside>.28)continue;
 light.sort((a,b)=>a-b);const cut=Math.max(.20,Math.min(.54,(light[Math.floor(light.length*.61)]||.72)*.70)), fg=new Float32Array(112*112);let redSign=0;
 for(const j of draft)if(!a.red[j]&&a.v[j]<cut)fg[j]=1;else if(a.red[j])redSign++;
 return {down,fg,redSign,green:sum(m.green)/m.green.length};
 }return null;}
// The left/right narrowing row may contain grouped artwork. Check both long
// strokes across the face: one straight, the other moves outward down the sign.
// Different triangles (two bent sides, a branch, crossbar) stay in the old checks.
// A down-pointing red rim with a light center is a selectable sign face, not a
// catalogue match by itself. A bright tail light or upright warning cannot vote.
function giveWayFace(source){
 const ar=source.width/source.height;if(ar<.84||ar>1.45)return false;
 const m=masks(source,64),N=m.N,b=bbox(m.red,N);
 if(b.w<39||b.h<35||b.w/b.h<.82||b.w/b.h>1.43)return false;
 const px=(x,y)=>Math.round(b.y1+(b.h-1)*y)*N+Math.round(b.x1+(b.w-1)*x);
 const hit=(x,y)=>[x-.035,x,x+.035].some(xx=>[y-.035,y,y+.035].some(yy=>m.red[px(xx,yy)]));
 const top=[.12,.28,.44,.56,.72,.88].filter(x=>hit(x,.065)).length;
 let side=0;for(const y of [.22,.37,.53,.68,.80]){
  const f=.055+y*.47;if(hit(f,y)&&hit(1-f,y))side++;
 }
 let light=0,reds=0,n=0;for(const y of [.24,.31,.38,.45,.52,.60])for(const x of [.37,.43,.5,.57,.63]){
  const i=px(x,y);n++;light+=m.gray[i]>.26&&m.v[i]>.36;reds+=m.red[i];
 }
 return top>=5&&side>=4&&hit(.5,.92)&&light/n>.60&&reds/n<.14;
}
function narrowingGlyph(tr){
 if(tr.down||tr.redSign>55)return false;
 const f=tr.fg,N=112,rr=[];
 for(let y=47;y<=88;y+=2){const runs=[];
  for(let x=35;x<=77;x++)if(f[y*N+x]){const a=x;while(x<77&&f[y*N+x+1])x++;runs.push([a,x]);}
  if(runs.length!==2||runs.some(([a,b])=>b-a<2||b-a>10)||runs[1][0]-runs[0][1]<4)return false;
  rr.push(runs.map(([a,b])=>(a+b)/2));}
 let other=0,total=0;for(let y=39;y<=91;y++)for(let x=10;x<102;x++)if(f[y*N+x]){total++;if(x<39||x>73)other++;}
 if(total<260||other>total*.09)return false;
 const med=(start,end,k)=>rr.slice(start,end).map(v=>v[k]).sort((a,b)=>a-b)[Math.floor((end-start)/2)];
 const from=[med(0,5,0),med(0,5,1)],to=[med(15,21,0),med(15,21,1)];
 if(from[1]-from[0]>17||to[1]-to[0]<from[1]-from[0]+4||to[1]-to[0]>30)return false;
 for(const fixed of [0,1]){const k=1-fixed,dir=fixed===0?1:-1,move=(to[k]-from[k])*dir,sv=rr.map(q=>q[fixed]),dv=rr.map(q=>q[k]*dir);
  if(Math.max(...sv)-Math.min(...sv)<=3&&move>=4.5&&move<=12&&dv.slice(1).every((v,j)=>v>=dv[j]-1.5)&&
    Math.abs(med(5,8,k)-from[k])<=3&&Math.abs(med(12,15,k)-to[k])<=3)return k===0?'left':'right';
 }
 return false;
}
function circle(m,key){const N=m.N,arr=m[key],b=bbox(arr,N);if(b.h<48||b.w<48||b.n<N*N*.06)return null;
 const mid=interior(arr,N,b,.22),corner=[];for(const [x,y] of [[.08,.08],[.92,.08],[.08,.92],[.92,.92]]){let n=0,k=0;for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){const xx=clamp(Math.round(b.x1+x*b.w)+i,0,N-1),yy=clamp(Math.round(b.y1+y*b.h)+j,0,N-1);k++;n+=arr[yy*N+xx];}corner.push(n/k);}
 if(corner.some(k=>k>.53)|| (key==='red'&&mid>.17) || (key==='blue'&&mid<.24))return null;
 const p=[b.x1/N,b.y1/N,b.w/N,b.h/N];return {box:p,frame:b};}
// R207 is a black P on a light face with a red ring and a single top-left slash.
// A red border alone, a diagonal alone, or another crossed glyph is not a match.
function noEntry(source){
 const aspect=source.width/source.height;if(aspect<.62||aspect>1.34)return false;
 const c=C(64,64),ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0,64,64);const d=ctx.getImageData(0,0,64,64).data;
 const red=new Uint8Array(4096),lum=new Uint8Array(4096);for(let i=0;i<red.length;i++){const p=i*4,r=d[p],g=d[p+1],b=d[p+2];red[i]=r>13&&r>g*1.36+6&&r>b*1.24+3;lum[i]=Math.round(.299*r+.587*g+.114*b);}
 const b=bbox(red,64);if(Math.min(b.h,b.w)<43||b.w/b.h<.65||b.w/b.h>1.35)return false;
 function sample(x,y){return Math.round(b.y1+(b.h-1)*y)*64+Math.round(b.x1+(b.w-1)*x);}
 const shape=[];let q=0;for(let a=0;a<16;a++){const t=a*Math.PI/8,u=Math.cos(t),v=Math.sin(t);if(Math.abs(v)<.29)continue;let hit=false;for(const rr of [.38,.42,.46])hit ||= !!red[sample(.5+rr*u,.5+rr*v)];shape.push(hit);}
 if(shape.filter(Boolean).length<shape.length-2||[[.06,.06],[.94,.06],[.06,.94],[.94,.94]].filter(([x,y])=>red[sample(x,y)]).length>1)return false;
 for(const slope of [-.22,-.15,-.08,0,.08,.15,.22])for(const y0 of [.43,.49,.55]){
  let ok=0,strip=0;for(let xx=0;xx<26;xx++){const x=.10+.80*xx/25,y=y0+slope*(x-.5);
   const b0=sample(x,y),a=sample(x,y-.18),z=sample(x,y+.18),lit=lum[b0];
   if(!red[b0]&&!red[sample(x,y+.034)]&&!red[sample(x,y-.034)]&&lit>Math.max(20,lum[a]+10,lum[z]+10))strip++;
   if(red[a]&&red[z])ok++;
  }
  if(strip>=24&&ok>=19)return true;
 }return false;
}
function parkingProhibition(source,m0){
 if(source.width/source.height<.68||source.width/source.height>1.48)return null;
 const m=m0||masks(source),N=m.N;
 for(const border of [m.strict,m.red]){
  const b=bbox(border,N);if(Math.min(b.w,b.h)<N*.59||b.w/b.h<.72||b.w/b.h>1.38)continue;
  const a=masks(extract(source,[b.x1/N,b.y1/N,b.w/N,b.h/N]),64),mask=a.red;
  let sectors=0;for(let k=0;k<16;k++){
   const t=k*Math.PI/8;let ok=false;for(let rr=26;rr<=31;rr++){const x=Math.round(31.5+rr*Math.cos(t)),y=Math.round(31.5+rr*Math.sin(t));if(mask[y*64+x])ok=true;}if(ok)sectors++;}
  if(sectors<14)continue;
  let slash=0,opposite=0;for(let p=12;p<=51;p++){
   if([p-3,p,p+3].some(q=>mask[p*64+q]))slash++;
   if(Math.abs(p-31.5)>9&&[60-p,63-p,66-p].some(q=>mask[p*64+q]))opposite++;
  }
  if(slash<31||opposite>9)continue;
  let cornerBlue=0,white=0,n=0;const glyph=new Float32Array(64*64);
  for(let y=10;y<54;y++)for(let x=10;x<54;x++){
   if((x-31.5)**2+(y-31.5)**2>24**2)continue;const k=y*64+x;if(mask[k])continue;
   n++;white+=a.v[k]>.62;cornerBlue+=a.blue[k];if(a.v[k]<.43&&a.gray[k]<.38)glyph[k]=1;
  }
  if(!n||white/n<.48||cornerBlue/n>.12||sum(glyph)<105||sum(glyph)>880)continue;
  return glyph;
 }
 return null;
}
function glyphCircle(im,box){const sign=extract(im,box), a=masks(sign,56),out=new Float32Array(56*56);for(let i=0;i<out.length;i++){const x=i%56,y=(i/56)|0;if((x-28)**2+(y-28)**2<22**2)out[i]=a.pale[i];}return out;}
// The white fork can look warm on a dirty sign under street lights. Recover only
// a connected light Y inside a blue disc, then compare it with the actual R106 art.
function splitGlyph(source, disc, warmOnly){
 const N=56,a=masks(extract(source,disc.box),N),mask=new Uint8Array(N*N),levels=[];
 for(let y=10;y<46;y++)for(let x=10;x<46;x++)if(a.blue[y*N+x])levels.push(a.gray[y*N+x]);
 if(levels.length<250)return null;levels.sort((x,y)=>x-y);
 const cut=Math.max(.34,levels[levels.length>>1]+.17);let warm=0,n=0;
 for(let y=3;y<N-3;y++)for(let x=3;x<N-3;x++){
  if((x-27.5)**2+(y-27.5)**2>25**2)continue;const i=y*N+x;
  if(!a.blue[i]&&(a.pale[i]||a.gold[i])&&a.gray[i]>cut){mask[i]=1;n++;warm+=a.gold[i];}
 }
 if(n<190||n>1120||warmOnly&&warm<Math.max(100,n*.37))return null;
 const fill=(x0,y0,x1,y1)=>{let t=0;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)t+=mask[y*N+x];return t/((x1-x0)*(y1-y0));};
 const left=fill(10,13,20,24),right=fill(36,13,46,24);
 if(Math.min(left,right)<.22||fill(24,11,32,24)>.29||fill(24,36,32,48)<.34||fill(22,27,34,35)<.29||
    fill(8,35,17,48)>.24||fill(39,35,48,48)>.24)return null;
 // Opposing disconnected arrows, scattered highlights and blank sign faces are not a fork.
 const seen=new Uint8Array(N*N);let largest=0;
 for(let i=0;i<mask.length;i++)if(mask[i]&&!seen[i]){const q=[i];seen[i]=1;
  for(let j=0;j<q.length;j++){const p=q[j],x=p%N;for(const k of [x?p-1:-1,x<N-1?p+1:-1,p-N,p+N])if(k>=0&&k<mask.length&&mask[k]&&!seen[k]){q.push(k);seen[k]=1;}}
  largest=Math.max(largest,q.length);
 }
 return largest/n>=.76?mask:null;
}
// The Keep Right/Left family is a single diagonal arrow in a blue disc.
// A dark disc can still carry a bright amber-looking arrow under streetlights.
// Match both mirror directions against the same shape; this is only a family hint.
const PASS_PATTERNS=(()=>{
 const poly=[[.17,.27],[.28,.16],[.68,.56],[.68,.40],[.82,.54],[.82,.82],[.55,.82],[.41,.68],[.58,.68]];
 const inside=(x,y)=>{let yes=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const [u,v]=poly[i],[a,b]=poly[j];if((v>y)!==(b>y)&&x<(a-u)*(y-v)/(b-v)+u)yes=!yes;}return yes;};
 const out=[];for(const side of [1,-1])for(const shift of [-.035,0,.035])for(const offset of [-.035,0,.035]){
  const idx=[];for(let j=0;j<56*56;j++){
   const x=(j%56+.5)/56,y=((j/56|0)+.5)/56;
   if(inside((side===1?x:1-x)+shift,y+offset))idx.push(j);
  }out.push([side,Uint16Array.from(idx)]);
 }return out;
})();
function passArrow(source){
 const ar=source.width/source.height;if(ar<.72||ar>1.36)return null;
 const N=56,a=masks(source,N),rim=bbox(a.blue,N);
 if(rim.w<N*.76||rim.h<N*.76||rim.w/rim.h<.77||rim.w/rim.h>1.28)return null;
 const norm=masks(extract(source,[rim.x1/N,rim.y1/N,rim.w/N,rim.h/N]),N),levels=[];
 let outer=0,inner=0,corner=0;
 for(let j=0;j<N*N;j++){const x=(j%N+.5)/N-.5,y=((j/N|0)+.5)/N-.5,d=Math.hypot(x,y);
  if(d<.41&&norm.blue[j])levels.push(norm.gray[j]);
  if(d>.36&&d<.463){outer++;inner+=norm.blue[j];}
  if(d>.59&&norm.blue[j])corner++;
 }
 if(levels.length<670||inner/outer<.70||corner>124)return null;
 levels.sort((a,b)=>a-b);const light=Math.max(.31,levels[Math.floor(levels.length*.72)]+.19),ink=new Uint8Array(N*N);
 for(let j=0;j<N*N;j++){
  const x=(j%N+.5)/N-.5,y=((j/N|0)+.5)/N-.5;
  if(Math.hypot(x,y)<.451&&!norm.blue[j]&&norm.gray[j]>=light)ink[j]=1;
 }
 const count=sum(ink);if(count<320||count>1010)return null;
 let right=0,left=0;
 for(const [side,idx] of PASS_PATTERNS){let exact=0;for(const j of idx)exact+=ink[j];
  const ratio=exact/(count+idx.length-exact);if(side===1)right=Math.max(right,ratio);else left=Math.max(left,ratio);
 }
 if(Math.max(right,left)<.65||Math.abs(right-left)<.23)return null;
 return right>left?'right':'left';
}
function warmSplitArrow(source){
 const a=source.width/source.height;if(a<.68||a>1.42)return false;
 const m=masks(source),d=circle(m,'blue');return !!d&&!!splitGlyph(source,d,true);
}
function overlapArrow(a,b){
 let best=0;const N=56,n=sum(a)+sum(b);
 for(const dx of [-3,0,3])for(const dy of [-3,0,3]){let same=0;for(let y=4;y<52;y++)for(let x=4;x<52;x++)same+=a[y*N+x]&b[(y+dy)*N+x+dx];best=Math.max(best,same/(n-same));}
 return best;
}
function near(a,b,N){let best=1;for(const x of [-3,0,3])for(const y of [-3,0,3]){let s=0;for(let i=0;i<a.length;i++){const u=i%N+x,v=(i/N|0)+y;s+=Math.abs(a[i]-(u>=0&&u<N&&v>=0&&v<N?b[v*N+u]:0));}best=Math.min(best,s/a.length);}return best;}
const allowed=(s,code)=>String(s.code).replace(/\s+/g,'')===code.replace(/\s+/g,'')&&!s.is_hidden&&!s.sign_categories?.is_hidden&&/^data:image\/(?:png|jpe?g|webp);base64,/i.test(s.photo_data||'');
function record(rows,code,name){return rows.find(s=>allowed(s,code)&&name.test(s.name||''));}
const refCache=new Map();
async function readArt(r){const prior=refCache.get(r.id);if(prior?.src===r.photo_data)return prior.data;try{const img=new Image();img.src=r.photo_data;await img.decode();const c=extract(img,box(img)),m=masks(c),data={tri:tri(m),round:circle(m,'blue'),img:c};refCache.set(r.id,{src:r.photo_data,data});return data;}catch{return null;}}
function bands(im,list){return list.map(p=>extract(im,p));}
function prepText(source){const c=C(435,Math.max(78,Math.round(435*source.height/source.width))),ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(source,9,9,c.width-18,c.height-18);const a=ctx.getImageData(0,0,c.width,c.height);let hist=[];
 for(let j=0;j<a.data.length;j+=4){const v=Math.round(.299*a.data[j]+.587*a.data[j+1]+.114*a.data[j+2]);hist.push(v);a.data[j]=a.data[j+1]=a.data[j+2]=v;} hist.sort((a,b)=>a-b);const low=hist[(hist.length*.025)|0],hi=hist[(hist.length*.975)|0];for(let j=0;j<a.data.length;j+=4){const v=clamp(255*(a.data[j]-low)/Math.max(1,hi-low),0,255);a.data[j]=a.data[j+1]=a.data[j+2]=v;}ctx.putImageData(a,0,0);return c;}
async function readText(crops,type,alive){if(!navigator.onLine&&!await ready())return {unavailable:true,rows:[]};let w,timer,expired=false;
 const op=async()=>{const T=await engine();if(expired||!alive())return [];w=await T.createWorker('eng',1,{workerPath:path(files[1]),corePath:path(files[2]),langPath:path(''),cacheMethod:'none',workerBlobURL:false,errorHandler:()=>{}});if(expired||!alive()){await w.terminate();return [];}
 const out=[];for(let i=0;i<crops.length&&alive();i++){
  const form=crops[i].form||type;await w.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:form==='speed'?'0123456789':'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz '});
  let cp=prepText(crops[i].img||crops[i]);if(form==='words'&&i%2===1){const cx=cp.getContext('2d'),v=cx.getImageData(0,0,cp.width,cp.height);for(let j=0;j<v.data.length;j+=4)for(let k=0;k<3;k++)v.data[j+k]=255-v.data[j+k];cx.putImageData(v,0,0);}
  const s=(await w.recognize(cp)).data.text.trim().toUpperCase().replace(/\s+/g,' ');out.push(s);
 }return out;};
 try {const rows=await Promise.race([op(),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('OCR timed out')),35000);})]);return {rows};}catch{return {unavailable:true,rows:[]};}finally{expired=true;clearTimeout(timer);if(w)w.terminate().catch(()=>{});}}
function chevrons(im){const m=masks(im,100),a=m.blue;const row=y=>{const r=[];for(let i=1;i<99;i++)if(a[100*y+i]!==a[100*y+i-1])r.push(i);return r;};const r1=row(33),r2=row(53),r3=row(72);
 if(sum(a)/a.length<.19||sum(a)/a.length>.82||Math.min(r1.length,r2.length,r3.length)<6)return null;const shift=r=>r.reduce((s,x)=>s+Math.min(...r2.map(y=>Math.abs(x-y))),0)/r.length;if(Math.max(shift(r1),shift(r3))<1.7)return null;return m;}
function stopBands(source){
 const picks=[[.15,.51,.72,.31],[.10,.47,.81,.34],[.16,.52,.69,.25],[.18,.48,.65,.27],[.10,.49,.81,.37],[.19,.53,.65,.28]];
 const target=[];for(const [theta,shape] of [[0,[.12,.53,.76,.30]],[-.10,[.10,.51,.80,.33]],[.10,[.10,.51,.80,.33]]]){
  const w=source.width,h=source.height,c=C(w,h),x=c.getContext('2d',{willReadFrequently:true});x.translate(w/2,h/2);x.rotate(theta);x.drawImage(source,-w/2,-h/2);x.resetTransform();const a=x.getImageData(0,0,w,h);
  for(let j=0;j<a.data.length;j+=4){const r=a.data[j],g=a.data[j+1],b=a.data[j+2],neutral=Math.min(g,b),value=Math.max(0,neutral-Math.max(0,r-neutral)*.25);a.data[j]=a.data[j+1]=a.data[j+2]=value;}
  x.putImageData(a,0,0);target.push(extract(c,shape));
 }
 return [...target,...bands(source,picks)];
}

// A vertical separator is required for a separated path; a shared path or
// a mandatory direction arrow does not pass this gate.
function pathGlyph(source,disc,template=false){
 const N=56,m=masks(extract(source,disc.box),N),mask=new Uint8Array(N*N),baseline=[];
 for(let j=0;j<m.blue.length;j++)if(m.blue[j])baseline.push(m.gray[j]);if(baseline.length<600)return null;
 baseline.sort((a,b)=>a-b);const cut=Math.max(.34,baseline[baseline.length>>1]+(template?.10:.15));
 const rgba=m.c.getContext('2d').getImageData(0,0,N,N).data;
 for(let y=2;y<54;y++)for(let x=2;x<54;x++)if((x-27.5)**2+(y-27.5)**2<26**2){const i=y*N+x,j=i*4,r=rgba[j],g=rgba[j+1],b=rgba[j+2];
  const warm=r>=g*.96&&r<=g*1.45&&g>b*1.03&&r>b*1.15;mask[i]=!m.blue[i]&&(m.pale[i]||warm)&&m.gray[i]>cut?1:0;}
 let divider=null;
 for(const slope of [-.17,-.085,0,.085,.17])for(let at=19;at<=37;at++){
  let yes=0;for(let y=8;y<=47;y++){const x=Math.round(at+slope*(y-27));yes+=mask[y*N+x-1]||mask[y*N+x]||mask[y*N+x+1];}
  if(!divider||yes>divider.yes)divider={yes,at,slope};
 }
 if(divider.yes<31)return null;
 let gapL=0,gapR=0,tops=0;
 for(let y=10;y<44;y++){const x=Math.round(divider.at+divider.slope*(y-27));
  if(y<22&&(mask[y*N+x-1]||mask[y*N+x]||mask[y*N+x+1]))tops++;
  gapL+=mask[y*N+x-4]||mask[y*N+x-5];gapR+=mask[y*N+x+4]||mask[y*N+x+5];
 }
 if(tops<9||(!template&&Math.max(gapL,gapR)>22))return null;
 let l=0,r=0;for(let y=11;y<47;y++)for(let x=4;x<52;x++)if(mask[y*N+x]){const d=x-divider.at-divider.slope*(y-27);if(d<-5)l++;if(d>5)r++;}
 if(Math.min(l,r)<(template?20:50)||Math.max(l,r)/Math.min(l,r)>(template?7:3.9))return null;
 return mask;
}
function pathFrame(source){const a=source.width/source.height;if(a<.70||a>1.42)return false;const m=masks(source),d=circle(m,'blue');return !!d&&!!pathGlyph(source,d);}
function flipMask(mask,N){return Uint8Array.from(mask,(_,i)=>mask[(i/N|0)*N+N-1-i%N]);}
function profileOverlap(a,b,N=56){
 const na=sum(a),nb=sum(b);let best=0;
 for(const dx of [-4,-2,0,2,4])for(const dy of [-2,0,2])for(const skew of [-.10,0,.10]){
  let hit=0;for(let y=4;y<N-4;y++)for(let x=5;x<N-5;x++){const bx=x+dx+Math.round(skew*(y-N/2));if(bx>=0&&bx<N)hit+=a[y*N+x]&b[(y+dy)*N+bx];}
  best=Math.max(best,hit/(na+nb-hit));
 }return best;
}
// Rectangular countdown markers: assess the panel, then count coherent
// parallel bright strokes at the correct slope, not the largest single glyph.
function countdown(source){
 const aspect=source.width/source.height;if(aspect<.43||aspect>.74)return null;
 const a=masks(source,64),N=a.N;
 const bg=Uint8Array.from(a.blue,(v,i)=>v||a.green[i]),bounds=bbox(bg,N);if(bounds.w<45||bounds.h<47||bounds.n<N*N*.40)return null;
 const {x1,y1,w,h}=bounds;const frac=(x0,y0,x2,y2)=>{let n=0,k=0;for(let y=Math.round(y1+y0*h);y<Math.min(N,Math.round(y1+y2*h));y++)for(let x=Math.round(x1+x0*w);x<Math.min(N,Math.round(x1+x2*w));x++){n+=bg[y*N+x];k++;}return n/Math.max(1,k);};
 if(frac(.07,.14,.20,.86)<.56||frac(.80,.14,.93,.86)<.54||frac(.22,.06,.78,.19)<.56)return null;
 const m=masks(extract(source,[x1/N,y1/N,w/N,h/N]),N),levels=[];for(let j=0;j<m.blue.length;j++)if(m.blue[j]||m.green[j])levels.push(m.gray[j]);
 levels.sort((a,b)=>a-b);const cut=Math.max(.46,levels[levels.length>>1]+.15),ink=Uint8Array.from(m.blue,(v,j)=>!v&&!m.green[j]&&(m.pale[j]||m.gold[j])&&m.gray[j]>cut?1:0);
 // Confirm the whole pattern against a second, panel-relative mask. A shaded
 // amber stroke can be below the fixed white/gold cut and still be a real bar.
 const shadowCut=levels[levels.length>>1]+.145;
 const relative=Uint8Array.from(ink,(q,j)=>q||(!m.blue[j]&&!m.green[j]&&m.amber[j]&&m.gray[j]>shadowCut)?1:0);
 function scan(ink){const groups=[];
 for(let sk=-.52;sk<.53;sk+=.035){if(Math.abs(sk)<.14)continue;const sweep=[];
  for(let y=8;y<58;y++){let hit=0,left=0,right=0;
   for(let x=13;x<51;x++){const t=y+Math.round((x-31.5)*sk);if(t<4||t>=60)continue;const q=ink[t*N+x];hit+=q;if(x<24)left+=q;if(x>39)right+=q;}
   if(hit>=25&&left>=5&&right>=5)sweep.push([y,hit]);}
  const runs=[];for(const [y,hit] of sweep){const z=runs.at(-1);if(z&&z.end+1===y){z.end=y;z.peak=Math.max(z.peak,hit);}else runs.push({start:y,end:y,peak:hit});}
  if(runs.length<1||runs.length>3||runs.some(z=>z.end-z.start<1||z.end-z.start>10))continue;
  const centers=runs.map(z=>(z.start+z.end)/2);
  if(centers.at(-1)<34||centers.at(-1)>52||centers[0]<12||centers.some((v,i)=>i&&v-centers[i-1]<8))continue;
  if(centers.length===3&&Math.abs(centers[2]-2*centers[1]+centers[0])>4)continue;
  groups.push({n:runs.length,sk,runs,score:runs.reduce((v,z)=>v+z.peak*(z.end-z.start+1),0)});
 }
 groups.sort((x,y)=>y.score-x.score);const best=groups[0];if(!best)return null;
 const conflict=groups.find(g=>(g.n!==best.n||Math.sign(g.sk)!==Math.sign(best.sk))&&g.score>=best.score*.82);
 let stray=0,n=0;for(let x=13;x<51;x++)for(let y=9;y<57;y++)if(ink[y*N+x]){n++;const aligned=y-Math.round((x-31.5)*best.sk);if(!best.runs.some(z=>aligned>=z.start-2&&aligned<=z.end+2))stray++;}
 return {...best,unclear:!!conflict||stray>n*.26};}
 const standard=scan(ink), shadow=scan(relative), enough=x=>x&&x.score>=75&&!x.unclear;
 if(!standard&&!shadow)return null;
 const agrees=standard&&shadow&&standard.n===shadow.n&&Math.sign(standard.sk)===Math.sign(shadow.sk);
 const extendsThree=shadow?.n===3&&standard?.n===2&&enough(shadow)&&enough(standard)&&
   Math.abs(shadow.sk-standard.sk)<.18&&standard.runs.every(r=>shadow.runs.some(t=>Math.abs(r.start+r.end-t.start-t.end)<=6))&&
   shadow.runs.every(r=>r.peak>=31&&r.end-r.start>=2);
 if(!extendsThree&&!(agrees&&enough(standard)&&enough(shadow)))return {unclear:true};
 const best=extendsThree?shadow:standard;
 return {bars:best.n,variant:'W'+(112-best.n),lean:best.sk<0?'risesRight':'fallsRight'};
}
// School zone board: an upper red-ring speed sign and a separate pale, lettered
// plaque on a yellow-green backing. Other speed limits don't use this branch.
function schoolBoard(source){
 const aspect=source.width/source.height;if(aspect<.43||aspect>.81)return null;
 const m=masks(source,64),N=m.N,mat=Uint8Array.from(m.gold,(v,i)=>v||m.green[i]),b=bbox(mat,N);
 if(b.n<.16*N*N||b.w<41||b.h<47||b.n>.78*N*N)return null;
 const c=extract(source,[b.x1/N,b.y1/N,b.w/N,b.h/N]),a=masks(c,64),bg=Uint8Array.from(a.gold,(v,i)=>v||a.green[i]);
 const fill=(mask,x0,y0,x1,y1)=>{let n=0;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)n+=mask[y*N+x];return n/((x1-x0)*(y1-y0));};
 const red=bbox(a.red,N);if(red.w<35||red.w>59||red.h<21||red.h>35||red.y1>11||red.y2>39||red.x1>15||red.x2<47)return null;
 if(fill(a.red,23,12,41,28)>.22||fill(a.red,9,8,17,33)<.16||fill(a.red,47,8,55,33)<.16||
    fill(bg,3,30,8,59)<.31||fill(bg,56,30,61,59)<.31||fill(a.pale,13,45,52,60)<.28)return null;
 return c;
}
async function schoolRead(c,alive){
 return readText([...bands(c,[[.24,.12,.52,.31],[.25,.14,.49,.26],[.21,.11,.57,.32]]).map(img=>({img,form:'speed'})),
  ...bands(c,[[.13,.77,.75,.18],[.17,.76,.70,.20],[.20,.78,.63,.17]]).map(img=>({img,form:'words'}))], 'school',alive);
}
async function classify(source,offered,alive,region){const aspect=source.width/source.height,m=masks(source),red=sum(m.red)/m.red.length,blue=sum(m.blue)/m.blue.length,hot=sum(m.gold)/m.gold.length;
 if(!alive())return {rows:[]};
 const expanded=typeof region==='string';
 const board=expanded&&schoolBoard(source);
 if(board){const r=record(offered,'R400',/^school zone posted speed$/i);if(!r)return {rows:[],detail:'schoolUnknown'};
  const read=await schoolRead(board,alive);if(read.unavailable)return {rows:[],detail:'reader',familyCode:'R400'};
  const digits=read.rows.slice(0,3).map(t=>t.replace(/\s/g,'')),same=digits.find(x=>/^[1-9]0$/.test(x)&&digits.filter(y=>y===x).length>=2);
  const word=read.rows.slice(3).filter(x=>x.replace(/\s/g,'')==='SCHOOL').length;
  return word>=2&&same?{rows:[r],detail:'schoolSpeed',reading:same,familyCode:'R400'}:{rows:[],detail:'schoolUnknown',familyCode:'R400'};
 }
 const marker=expanded&&(blue>.20||sum(m.green)/m.green.length>.25)?countdown(source):null;
 if(marker){const key='W109-L/R W110-L/R W111-L/R',r=record(offered,key,/^countdown markers$/i);
  return r&&!marker.unclear?{rows:[r],detail:'countdown',reading:marker,familyCode:key}:{rows:[],detail:'countdownUnclear',familyCode:r?key:null};
 }
 if(region==='amberWarning')return {rows:[],detail:'triangle'};
 if(region==='entryCircle'){const r=record(offered,'R117',/^no entry\s*$/i);return {rows:r&&noEntry(source)?[r]:[],detail:'noEntry'};}
 if(region==='stopOctagon'){
  const r=record(offered,'R100',/^stop\s*$/i);if(!r)return {rows:[]};
  const t=await readText(stopBands(source),'words',alive);
  if(t.unavailable)return {rows:[],detail:'reader'};
  return {rows:t.rows.some(s=>s.replace(/\s+/g,'')==='STOP')&&t.rows.filter(s=>/^[IL]?STOP$/.test(s.replace(/\s+/g,''))).length>=2?[r]:[],detail:'stop'};
 }
 if(red>.12&&red<.63){const glyph=parkingProhibition(source,m);if(glyph){
  const r=record(offered,'R207',/^no parking\s*$/i),art=r&&await readArt(r),template=art&&parkingProhibition(art.img);
  return {rows:template&&near(glyph,template,64)<.068?[r]:[],detail:'noParking'};
 }}
 if(region==='passArrow'||(aspect>.72&&aspect<1.36&&blue>.22&&red<.12&&passArrow(source)))
  return {rows:[],detail:'passFamily',familyCode:'R108- L/R'};
 // Blue/white chevrons: check for repeated alternating bands in a separate wide-board class.
 if(aspect>=2.45&&chevrons(source)){const r=record(offered,'W300-L/R',/multiple chevron/i);return {rows:r?[r]:[],detail:'board'};}
 // Distinguish red-bordered regulatory circles from blue minimum-speed signs before reading digits.
 if(aspect>.62&&aspect<2.35&&red>.09&&red<.55){
  const tr=tri(m);
  if(tr?.down){const r=record(offered,'R101',/^give way\s*$/i);if(!r)return {rows:[],detail:'triangle'};
   const art=(await readArt(r))?.tri;const ok=art?.down&&sum(tr.fg)>22&&near(tr.fg,art.fg,112)<.058;
   return {rows:ok?[r]:[],detail:'triangle'};}
  if(tr&&!tr.down){
   const taper=expanded&&narrowingGlyph(tr), width=taper&&record(offered,'W204-L/R',/^roadway narrows on left/i);
   if(width)return {rows:[width],detail:'narrowSide',reading:taper};
   const codes=[...(expanded?[['W108',/^roundabout$/i]]:[]),['W410',/speed hump/i],['W103-L/R',/side intersection/i],['W104-L/R',/staggered intersection/i],['W105-L/R',/no through roadway/i],['W438',/speed humps.*school/i]];
   const scores=[];for(const [id,n] of codes){const r=record(offered,id,n);if(!r)continue;const x=(await readArt(r))?.tri;if(!x||x.down)continue;
    if(id==='W438'&&tr.green<.034||id==='W410'&&tr.green>.052)continue;
    let score=near(tr.fg,x.fg,112);if(id==='W105-L/R'&&tr.redSign<35)score+=.006;scores.push([score,r]);}
   const s=scores.sort((a,b)=>a[0]-b[0]);if(!s.length||s[0][0]>=.058)return {rows:[],detail:'triangle'};
   // An unsupported but closer warning symbol should not be forced into the pilot list.
   const support=new Set(codes.map(x=>x[0])),other=offered.filter(r=>/^W/.test(r.code)&&!support.has(r.code)&&!r.is_hidden&&!r.sign_categories?.is_hidden&&r.photo_data);
   let conflict=Infinity;
   for(let k=0;k<other.length&&alive();k+=8){await Promise.all(other.slice(k,k+8).map(async r=>{const v=(await readArt(r))?.tri;if(v&&!v.down)conflict=Math.min(conflict,near(v.fg,tr.fg,112));}));}
   if(conflict+.003<s[0][0])return {rows:[],detail:'triangle'};
   return {rows:s.filter(x=>x[0]<=Math.min(.059,s[0][0]+.008)).slice(0,3).map(x=>x[1]),detail:'triangle'};
  }
  const c=circle(m,'red');if(c){if(hot>.095)return {rows:[]};const r=record(offered,'R148[A-F]',/maximum posted speed/i);if(!r)return {rows:[]};
   const found=await readText(bands(source,[[.14,.19,.69,.57],[.18,.17,.63,.60],[.20,.53,.58,.34],[.23,.55,.54,.28],[.18,.56,.60,.26]]),'speed',alive);
   const votes={};for(const s of found.rows)if(/^(?:[1-9]0|1[0-3]0)$/.test(s))votes[s]=(votes[s]||0)+1;
   const order=Object.entries(votes).sort((a,b)=>b[1]-a[1]);if(found.unavailable)return {rows:[],detail:'reader'};
   if(!order.length||order[0][1]<2||order[1]?.[1]===order[0][1])return {rows:[],detail:'speedUnclear'};
   return {rows:[r],detail:'speed',reading:order[0][0]};
  }
 }
 // A red wide text panel may only map if the exact bilingual sign's English message is legible.
 if(aspect>2.2&&red>.41&&interior(m.red,m.N,bbox(m.red,m.N),.18)>.45){const r=record(offered,'W107',/reduction in speed/i);if(!r)return {rows:[]};
  const t=await readText(bands(source,[[.055,.46,.90,.41],[.06,.48,.89,.37],[.075,.50,.86,.34],[.09,.48,.84,.39],[.045,.40,.91,.50],[.035,.435,.935,.465]]),'words',alive);
  if(t.unavailable)return {rows:[],detail:'reader'}; if(t.rows.filter(s=>/^(?:[A-Z] )?REDUCE SPEED NOW$/.test(s)).length>=2)return {rows:[r],detail:'words',reading:'REDUCE SPEED NOW'};return {rows:[]};}
 // A blue circle with a clear arrow is matched only to its pictured mandatory direction class.
 if(aspect>.63&&aspect<1.58&&blue>.23&&red<.10){const c=circle(m,'blue');if(c){const q=glyphCircle(source,c.box),all=[];
   const path=expanded&&pathGlyph(source,c);
   if(path){const r=record(offered,'R306-L/R',/^separated path$/i),a=r&&await readArt(r),ref=a?.round&&pathGlyph(a.img,a.round,true);
    if(r&&ref){const l=profileOverlap(path,ref),rr=profileOverlap(path,flipMask(ref,56)),best=Math.max(l,rr);
     if(best>=.29&&Math.abs(l-rr)>=(best<.35?.135:.08))return {rows:[r],detail:'pathSide',reading:l>rr?'left':'right',familyCode:'R306-L/R'};
     if(best>=.29)return {rows:[],detail:'pathUnclear',familyCode:'R306-L/R'};
    }
    if(region==='pathPlate'&&r&&ref&&Math.max(profileOverlap(path,ref),profileOverlap(path,flipMask(ref,56)))>=.24)return {rows:[],detail:'pathUnclear',familyCode:'R306-L/R'};
   }
   const warm=splitGlyph(source,c,true);
   if(warm){const r=record(offered,'R106',/^multiple diverge$/i),a=r&&await readArt(r),ref=a?.round&&splitGlyph(a.img,a.round,false);
    return {rows:ref&&overlapArrow(warm,ref)>=.55?[r]:[],detail:'splitArrow'};}
   // Don't rank mostly absent arrow ink against sparse unrelated blue-circle templates.
   if(region==='warmSplit'||sum(q)<75)return {rows:[],detail:'blueUnclear'};
   for(const r of offered){if(!/^R10[3456789]|^R11[12]/.test(r.code)||!/^data:image\//i.test(r.photo_data||''))continue;const a=await readArt(r);if(a?.round){const n=near(q,glyphCircle(a.img,a.round.box),56);all.push([n,r]);}}
   all.sort((a,b)=>a[0]-b[0]);
   // Dedicated separated-path checks must not turn a shared path into a blue arrow.
   if(expanded&&all[0]?.[0]<.124){const shared=record(offered,'R305',/^shared path$/i),art=shared&&await readArt(shared);
    if(art?.round&&near(q,glyphCircle(art.img,art.round.box),56)+.022<all[0][0])return {rows:[],detail:'sharedPathUnclear',familyCode:'R305'};
   }
   return {rows:all.length&&all[0][0]<.124?all.filter(e=>e[0]<=Math.min(.135,all[0][0]+.022)).slice(0,3).map(e=>e[1]):[],detail:'blueCircle'};}}
 // A prominent yellow board isn't sent through the parking matcher or shown a hidden temporary sign.
 if(hot>.17||red>.12||blue<.19)return {rows:[]};
 return {rows:null,detail:'blueFallback'};
}
root.SurveySignHybrid={classify,preload,ready,parkingProhibition,noEntry,giveWayFace,passArrow,warmSplitArrow,pathFrame,countdown,schoolBoard};
})(window);
