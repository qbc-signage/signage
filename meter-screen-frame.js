(function(root){
'use strict';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),dot=(p,q)=>p[0]*q[0]+p[1]*q[1],sub=(p,q)=>[p[0]-q[0],p[1]-q[1]],scale=(p,k)=>[p[0]*k,p[1]*k],add=(p,q)=>[p[0]+q[0],p[1]+q[1]];
function pixels(canvas){const k=Math.min(1,540/Math.max(canvas.width,canvas.height)),w=Math.round(k*canvas.width),h=Math.round(k*canvas.height);const c=document.createElement('canvas');c.width=w;c.height=h;const cx=c.getContext('2d',{willReadFrequently:true});cx.drawImage(canvas,0,0,w,h);return {w,h,data:cx.getImageData(0,0,w,h).data};}
function blobs(frame,accept,min=23,max=.08){
 const {w,h,data}=frame,m=new Uint8Array(w*h),d=new Uint8Array(w*h),q=new Int32Array(w*h),out=[];
 for(let i=0;i<m.length;i++){
  const y=(i/w)|0,x=i%w,j=i*4;
  m[i]=+(y>h*.12&&y<h*.91&&x>w*.025&&x<w*.975&&accept(data[j],data[j+1],data[j+2]));
 }
 for(let i=w+1;i<m.length-w-1;i++)if(m[i]||(m[i-1]&&m[i+1]||m[i-w]&&m[i+w]))d[i]=1;
 for(let i=0;i<d.length;i++)if(d[i]){
  let n=1;d[i]=0;q[0]=i;let sx=0,sy=0,xx=0,yy=0,xy=0;
  for(let j=0;j<n;j++){const k=q[j],x=k%w,y=k/w|0;sx+=x;sy+=y;xx+=x*x;yy+=y*y;xy+=x*y;
   for(const p of [x>0?k-1:-1,x<w-1?k+1:-1,k-w,k+w])if(p>=0&&p<d.length&&d[p]){d[p]=0;q[n++]=p;}}
  if(n<min||n>w*h*max)continue;
  const cx=sx/n,cy=sy/n,uxx=xx/n-cx*cx,uyy=yy/n-cy*cy,theta=.5*Math.atan2(2*(xy/n-cx*cy),uxx-uyy),u=[Math.cos(theta),Math.sin(theta)],v=[-u[1],u[0]];
  if(Math.abs(theta)>.58)continue;
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;for(let j=0;j<n;j++){const k=q[j],p=[k%w,(k/w)|0],x=dot(p,u),y=dot(p,v);l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}
  const width=r-l+1,height=b-t+1,ratio=width/height;
  if(width<6||height<4||ratio<.92||ratio>8||n/(width*height)<.51)continue;
  out.push({p:[cx,cy],u,v,w:width,h:height,theta,n});
 }
 return out.sort((a,b)=>b.n-a.n).slice(0,30);
}
const green=(r,g,b)=>g>=89&&g-r>=24&&g-b>=13&&b>=19;
const blue=(r,g,b)=>b>=105&&b-r>=27&&g-r>=13&&b-g>=7;
const gold=(r,g,b)=>r>=125&&r-b>=30&&g-b>=16&&g>r*.57;
const pink=(r,g,b)=>r>=135&&r-g>=30&&r-b>=10&&b>=43&&g>=28;
function finish(frame,candidates){
 if(!candidates.length)return null;candidates.sort((a,b)=>b.score-a.score);const a=candidates[0],d=candidates.find(x=>Math.hypot(...sub(x.center,a.center))>.24*a.width);
 if(d&&d.score>.80*a.score)return null;
 const pts=a.points.map(([x,y])=>[x/frame.w,y/frame.h]);
 if(pts.some(([x,y])=>x<.018||x>.982||y<.045||y>.923))return null;
 if(pts[0][0]<.332&&pts[0][1]<.225||pts[1][0]>.56&&pts[1][1]<.126)return null;
 return pts;
}
function reflect(frame){
 const ys=blobs(frame,gold),bs=blobs(frame,blue),gs=blobs(frame,green),cs=blobs(frame,pink),cand=[];
 for(const a of gs){if(a.w/a.h<1.85||a.w<27)continue;
  const u=a.u,v=a.v;
  for(const g of gs){if(a===g||g.w/a.w<.33||g.w/a.w>.65||g.w/g.h>2.45||Math.abs(g.theta-a.theta)>.30)continue;
   const delta=sub(g.p,a.p),down=dot(delta,v),right=dot(delta,u);
   if(down/a.w<1.35||down/a.w>2.42||right/a.w<.59||right/a.w>1.20)continue;
   const H=down/.655, topWidth=a.w/.595;
   const humidity=bs.find(z=>dot(sub(a.p,z.p),v)>H*.085&&dot(sub(a.p,z.p),v)<H*.194&&Math.abs(dot(sub(z.p,a.p),u))<topWidth*.14&&z.w>=a.w*.69&&z.w<=a.w*1.38&&Math.abs(z.theta-a.theta)<.25);
   const side=cs.find(z=>dot(sub(z.p,a.p),u)>topWidth*.32&&dot(sub(z.p,a.p),u)<topWidth*.55&&Math.abs(dot(sub(z.p,a.p),v))<H*.07&&z.w>=g.w*.67&&z.w<=g.w*1.63);
   if(!humidity||!side)continue;
   for(const b of bs){const gb=sub(g.p,b.p),gap=dot(gb,u),dv=dot(gb,v);
    if(b===humidity||gap<Math.max(10,g.w*.72)||gap>g.w*1.7||Math.abs(dv)>Math.max(3,g.h*.49)||b.w/g.w<.71||b.w/g.w>1.47||b.h/g.h<.72||b.h/g.h>1.52||b.w/b.h>2.45)continue;
    for(const y of [...ys,...cs]){const by=sub(b.p,y.p),left=dot(by,u);
     if(left/gap<.76||left/gap>1.22||Math.abs(dot(by,v))>Math.max(3,b.h*.58)||y.w/b.w<.65||y.w/b.w>1.48||y.h/b.h<.52||y.h/b.h>1.57)continue;
     const row=sub(g.p,y.p),bottomWidth=Math.hypot(...row)/.609, ub=scale(row,1/Math.hypot(...row));
     if(bottomWidth/topWidth<.75||bottomWidth/topWidth>1.20||bottomWidth/H<.42||bottomWidth/H>.84)continue;
     const topX=scale(u,topWidth),bottomX=scale(ub,bottomWidth),topY=scale(v,H);
     const top=add(add(a.p,scale(topX,-.301)),scale(topY,-.267));
     const bottomLeft=add(add(b.p,scale(bottomX,-.497)),scale(topY,.074));
     const t=(x,y)=>add(add(top,scale(topX,x)),scale(topY,y)), bot=(x,y)=>add(add(bottomLeft,scale(bottomX,x)),scale(topY,y));
     cand.push({points:[t(-.056,-.055),t(1.066,-.055),bot(1.066,.037),bot(-.056,.037)],center:t(.5,.5),width:topWidth,score:(a.n+b.n+g.n+y.n)*(1-.27*Math.abs(left/gap-1))});
    }
   }
  }
 }
 return finish(frame,cand);
}
function propose(canvas,mode){
 if(!canvas||canvas.width<90||canvas.height<90||mode!=='reflectivity')return null;
 try{const f=pixels(canvas),c=reflect(f);return c?c.map(([x,y])=>[x*canvas.width,y*canvas.height]):null;}catch{return null;}
}
// Preview only: operates on the in-memory working canvas, never the saved photo.
function preview(source,points,mode){
 const c=document.createElement('canvas');[c.width,c.height]=mode==='reflectivity'?[365,600]:[640,410];
 const dc=c.getContext('2d'),b=dc.createImageData(c.width,c.height),a=source.getContext('2d').getImageData(0,0,source.width,source.height).data;
 const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=points;
 const p=x1-x2,q=x3-x2,r=x0-x1+x2-x3,s=y1-y2,t=y3-y2,u=y0-y1+y2-y3,det=p*t-q*s;
 if(Math.abs(det)<1)return null;const g=(r*t-q*u)/det,h=(p*u-r*s)/det;
 for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
  const U=x/(c.width-1),V=y/(c.height-1),d=1+g*U+h*V;
  if(d<.01)return null;
  const X=clamp(Math.round(((x1*(1+g)-x0)*U+(x3*(1+h)-x0)*V+x0)/d),0,source.width-1);
  const Y=clamp(Math.round(((y1*(1+g)-y0)*U+(y3*(1+h)-y0)*V+y0)/d),0,source.height-1);
  const i=(Y*source.width+X)*4,j=(y*c.width+x)*4;b.data[j]=a[i];b.data[j+1]=a[i+1];b.data[j+2]=a[i+2];b.data[j+3]=255;
 }
 dc.putImageData(b,0,0);return c.toDataURL('image/png');
}
root.MeterScreenFrame=Object.freeze({propose,preview});
})(window);
