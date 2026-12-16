/* Local-only proximity grouping. The same valid point set yields the same groups. */
(function (root) {
  "use strict";
  function compareId(a,b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; }
  function group(points, size) {
    if (!Number.isInteger(size) || size<1 || size>1000) throw new Error("Enter a whole number from 1 to 1,000.");
    var dedup=new Set(), sphere=Math.PI/180;
    var live=points.map(function(p){
      if(typeof p.id!=="string"||!p.id||dedup.has(p.id)||!Number.isFinite(p.lat)||!Number.isFinite(p.lng)||Math.abs(p.lat)>90||Math.abs(p.lng)>180)throw new Error("Invalid or repeated map point.");
      dedup.add(p.id);
      var lat=p.lat*sphere,lng=p.lng*sphere,c=Math.cos(lat);
      return {id:p.id,lat:p.lat,lng:p.lng,xyz:[c*Math.cos(lng),c*Math.sin(lng),Math.sin(lat)],node:null};
    });
    live.sort(function(a,b){return b.lat-a.lat||a.lng-b.lng||compareId(a,b);});
    if(size===1)return live.map(function(p){return [p.id];});
    if(size>=live.length && live.length)return [live.map(function(p){return p.id;})];
    function tree(points,d,parent) {
      if(!points.length)return null;
      var ax=d%3;points.sort(function(a,b){return a.xyz[ax]-b.xyz[ax]||compareId(a,b);});
      var m=points.length>>1, n={p:points[m],ax:ax,parent:parent,left:null,right:null,active:true,count:points.length};
      n.p.node=n; n.left=tree(points.slice(0,m),d+1,n);n.right=tree(points.slice(m+1),d+1,n);return n;
    }
    var rootNode=tree(live.slice(),0,null);
    function take(point) {var n=point.node;n.active=false;for(;n;n=n.parent)n.count--;return point.id;}
    function nearest(anchor) {
      var best=null, score=Infinity;
      function visit(n){
        if(!n||!n.count)return;
        var p=n.p, d=anchor.xyz[n.ax]-p.xyz[n.ax], dist=0;
        if(n.active){for(var i=0;i<3;i++){var q=anchor.xyz[i]-p.xyz[i];dist+=q*q;}if(dist<score||(dist===score&&compareId(p,best)<0)){best=p;score=dist;}}
        var near=d<=0?n.left:n.right,far=d<=0?n.right:n.left;
        visit(near);if(d*d<=score)visit(far);
      }
      visit(rootNode);return best;
    }
    var out=[];
    for(var i=0;i<live.length;i++){
      if(!live[i].node.active)continue;
      var anchor=live[i], ids=[take(anchor)];
      while(ids.length<size&&rootNode.count)ids.push(take(nearest(anchor)));
      out.push(ids);
    }
    return out;
  }
  if(typeof module!=="undefined"&&module.exports)module.exports={group:group};
  else if(typeof WorkerGlobalScope!=="undefined" && root instanceof WorkerGlobalScope){
    root.onmessage=function(e){try{root.postMessage({groups:group(e.data.points,e.data.size)});}catch(err){root.postMessage({error:err.message||"Could not create groups."});}};
  }else root.AssetProximity={group:group};
})(typeof window!=="undefined"?window:globalThis);
