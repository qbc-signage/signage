(function(root){
'use strict';
const box=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function morph(mask,w,h,rx,ry,dilate){const a=new Uint8Array(w*h),out=new Uint8Array(w*h),hit=n=>dilate?n>0:n===1;
 for(let y=0;y<h;y++){let count=0;for(let j=0;j<=rx;j++)count+=mask[y*w+j];for(let x=0;x<w;x++){const span=Math.min(w-1,x+rx)-Math.max(0,x-rx)+1;a[y*w+x]=hit(dilate?count:count/span);if(x>=rx)count-=mask[y*w+x-rx];if(x+rx+1<w)count+=mask[y*w+x+rx+1];}}
 for(let x=0;x<w;x++){let count=0;for(let j=0;j<=ry;j++)count+=a[j*w+x];for(let y=0;y<h;y++){const span=Math.min(h-1,y+ry)-Math.max(0,y-ry)+1;out[y*w+x]=hit(dilate?count:count/span);if(y>=ry)count-=a[(y-ry)*w+x];if(y+ry+1<h)count+=a[(y+ry+1)*w+x];}}
 return out;}
function pieces(m,w,h,min){const seen=new Uint8Array(w*h),q=new Int32Array(w*h),out=[];
 for(let i=0;i<m.length;i++)if(m[i]&&!seen[i]){let left=w,right=0,top=h,bottom=0,n=1;seen[i]=1;q[0]=i;const edges=[];
  for(let k=0;k<n;k++){const t=q[k],x=t%w,y=(t/w)|0;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
   const around=[x>0?t-1:-1,x<w-1?t+1:-1,y>0?t-w:-1,y<h-1?t+w:-1];if(around.some(j=>j<0||!m[j]))edges.push([x,y]);
   for(const j of around)if(j>=0&&m[j]&&!seen[j]){seen[j]=1;q[n++]=j;}}
  if(n>=min)out.push({x:left,y:top,w:right-left+1,h:bottom-top+1,n,edges});}return out;}
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
function hull(source){const a=source.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);if(a.length<3)return [];const go=a=>{const h=[];for(const p of a){while(h.length>1&&cross(h.at(-2),h.at(-1),p)<=0)h.pop();h.push(p);}h.pop();return h;};return go(a).concat(go(a.reverse()));}
function shorthand(poly){if(poly.length<4)return poly;const out=poly.slice();let per=0;for(let i=0;i<out.length;i++)per+=Math.hypot(out[i][0]-out[(i+1)%out.length][0],out[i][1]-out[(i+1)%out.length][1]);
 while(out.length>3){let next=-1,best=Infinity;for(let i=0;i<out.length;i++){const a=out[(i+out.length-1)%out.length],b=out[i],c=out[(i+1)%out.length],d=Math.abs(cross(a,c,b))/Math.max(1,Math.hypot(c[0]-a[0],c[1]-a[1]));if(d<best){best=d;next=i;}}if(best>per*.019)break;out.splice(next,1);}return out;}
function stats(p,w,r,light){let n=0,col=0,pale=0; const ys=p.map(y=>y[1]);
 for(let y=Math.min(...ys);y<=Math.max(...ys);y++){const spans=[];for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];if(y>=Math.min(a[1],b[1])&&y<Math.max(a[1],b[1]))spans.push(a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]));}
  if(spans.length<2)continue;const l=Math.ceil(Math.min(...spans)),h=Math.floor(Math.max(...spans));for(let x=l;x<=h;x++){const q=x+y*w;n++;col+=r[q];pale+=light[q];}}
 return {n,col:col/Math.max(1,n),pale:pale/Math.max(1,n)};}
function intersect(a,b){const z=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));return z/Math.max(1,Math.min(a.w*a.h,b.w*b.h));}
function find(source){const s=Math.min(1,680/Math.max(source.width,source.height)), W=Math.max(1,Math.round(source.width*s)),H=Math.max(1,Math.round(source.height*s)),c=box(W,H),cx=c.getContext('2d',{willReadFrequently:true});cx.drawImage(source,0,0,W,H);const d=cx.getImageData(0,0,W,H).data;
 const red=new Uint8Array(W*H),strict=new Uint8Array(W*H),blue=new Uint8Array(W*H),yellow=new Uint8Array(W*H),pale=new Uint8Array(W*H),paleRed=new Uint8Array(W*H);
 for(let i=0;i<red.length;i++){const j=i*4,r=d[j]/255,g=d[j+1]/255,b=d[j+2]/255,max=Math.max(r,g,b),min=Math.min(r,g,b),sat=(max-min)/(max+.001);let hue=0;if(max>min)hue=(max===r?((g-b)/(max-min)+6)%6:max===g?(b-r)/(max-min)+2:(r-g)/(max-min)+4)*30;
  red[i]=r>.27&&r>1.30*g+.043&&r>1.20*b+.023&&sat>.34;strict[i]=r>.31&&r>1.74*g+.032&&r>1.37*b+.018&&sat>.56;
  blue[i]=b>r*1.21+.032&&b>g*1.09&&sat>.2&&max>.22;yellow[i]=hue>=12&&hue<=52&&sat>.27&&max>.27&&r>g*.99&&g>b*1.28;
  pale[i]=sat<.41&&max>.53;paleRed[i]=sat<.41&&max>.385;}
 const out=[],size=Math.max(1,Math.round(Math.min(W,H)/340));
 for(const [family,raw,filtered] of [['red',red,red],['red',strict,strict],['blue',blue,blue],['yellow',yellow,yellow]]){
  const refined=morph(morph(filtered,W,H,size,size,true),W,H,size,size,false);
  for(const z of pieces(refined,W,H,Math.max(38,W*H*.00030))){const {x,y,w,h}=z,r=w/h,area=w*h/(W*H);
   if(Math.min(w,h)<Math.max(14,Math.min(W,H)*.037)||area<.0020||area>.77||r<.33||r>9.6||y<2||y+h>=H-2||((x<2||x+w>=W-2)&&(family!=='red'||w<W*.5)))continue;
   if(w>W*.86&&h<H*.13||area<.12&&y+h>H*.915&&(x<W*.20||x+w>W*.80)||y<H*.115&&(x<W*.22||x+w>W*.80))continue;
   const c=hull(z.edges),vertices=shorthand(c).length;if(vertices<3||vertices>10)continue;
   const t=stats(c,W,raw,family==='red'?paleRed:pale),shape=t.n/(w*h);if(shape<.41)continue;
   if(family==='blue'&&(t.col<.26||t.pale<.043&&(r<2.1||t.col>.88)))continue;
   if(family==='yellow'&&t.col<.27)continue;
   if(family==='red'&&(t.col<.12||r<2&&t.pale<(shape<.66?.18:.12)))continue;
   const triangle=family==='red'&&vertices<=5&&shape>=.43&&shape<.69&&t.pale>.30;
   if(family==='red'&&x<2&&!triangle)continue;
   const center=1-Math.min(1,Math.hypot((x+w/2-W/2)/W,(y+h/2-H/2)/H)*1.8), bonus=triangle?.135:0;
   const circularBlue=family==='blue'&&r>.74&&r<1.36&&vertices>=5&&shape>.59&&shape<.91&&t.pale>.14?.082:0;
   const score=circularBlue+bonus+.32*shape+.15*Math.min(1,z.n/Math.max(1,t.n)*(family==='red'?3:2))+.12*(vertices<=8?1:0)+.24*Math.min(1,area/.075)**.5+.13*center-.065*Math.min(Math.abs(Math.log((r+.001)/1.22)),2.3)+.07*Math.min(1,t.col/.50);
   out.push({...z,score,family});}
 }
 const chunks=pieces(blue,W,H,20).filter(a=>a.h>=Math.max(8,H*.015)&&a.h<=H*.30&&a.w>=5&&a.w<=W*.27&&a.w/a.h>.28&&a.w/a.h<3&&a.n>a.w*a.h*.17);
 for(const a of chunks){const z=chunks.filter(b=>Math.abs((b.y+b.h/2)-(a.y+a.h/2))<a.h*.32&&b.h/a.h>.67&&b.h/a.h<1.45&&Math.abs(b.x-a.x)<W*.47);if(z.length<4)continue;
  const x=Math.min(...z.map(b=>b.x)),r=Math.max(...z.map(b=>b.x+b.w)),y=Math.min(...z.map(b=>b.y)),end=Math.max(...z.map(b=>b.y+b.h)),w=r-x,h=end-y;
  if(w/h<2.6||w>W*.89||y<H*.13||h<H*.045||end>H*.90||x<2||r>=W-2)continue;
  let n=0;for(let i=y;i<end;i++)for(let j=x;j<r;j++)n+=blue[i*W+j];if(n/(w*h)<.22||n/(w*h)>.79)continue;
  const runs=[.3,.52,.73].map(f=>{let count=0,k=(y+Math.floor(h*f))*W;for(let j=x+1;j<r;j++)if(blue[k+j]!==blue[k+j-1])count++;return count;});if(Math.min(...runs)<6)continue;out.push({x,y,w,h,score:.852,family:'blueboard'});}
 const keep=[];
 for(const z of out.sort((a,b)=>b.score-a.score)){if(keep.some(b=>intersect(b,z)>.73))continue;keep.push({x:z.x,y:z.y,w:z.w,h:z.h,score:z.score,family:z.family});}
 const norm=z=>({x:z.x/W,y:z.y/H,w:z.w/W,h:z.h/H,score:z.score,family:z.family});
 return {strong:keep.filter(z=>z.score>=.745).slice(0,4).map(norm),weak:keep.filter(z=>z.score>=.60).slice(0,7).map(norm)};
}
function crop(source,r,pad=.041){const x0=clamp(r.x-r.w*pad,0,1),y0=clamp(r.y-r.h*pad,0,1),x1=clamp(r.x+r.w*(1+pad),0,1),y1=clamp(r.y+r.h*(1+pad),0,1),w=(x1-x0)*source.width,h=(y1-y0)*source.height,s=Math.min(1,640/Math.max(w,h)),c=box(Math.max(16,Math.round(w*s)),Math.max(16,Math.round(h*s)));c.getContext('2d').drawImage(source,x0*source.width,y0*source.height,w,h,0,0,c.width,c.height);return c;}
async function allowed(me,asset,survey){
 const claim='81926e60efd61c70493554ee21bf63ce8328bfd57dd7241e6b5f2c0666c4837c';
 if(!root.crypto?.subtle||me?.role!=='survey'||typeof me.email!=='string'||!me.team||me.team!==asset?.team||me.team!==survey?.team||survey?.status!=='in_progress'||asset?.objectid!==survey?.objectid)return false;
 const input=new TextEncoder().encode(['survey-full-photo-live-v1',me.email.toLowerCase(),me.team].join('\n'));
 const hash=Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',input))).map(n=>n.toString(16).padStart(2,'0')).join('');return hash===claim;
}
root.SurveySignLocate={find,crop,allowed};
})(window);
