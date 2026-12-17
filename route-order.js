/* Local route sorting. No coordinates are sent to a routing service. */
(function(root){
  "use strict";
  function usable(p){return p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180;}
  function xyz(p){var r=Math.PI/180,a=p.lat*r,b=p.lng*r,c=Math.cos(a);return [c*Math.cos(b),c*Math.sin(b),Math.sin(a)];}
  function stable(a,b){var x=String(a.objectid),y=String(b.objectid);if(x!==y)return x<y?-1:1;x=String(a.work_id);y=String(b.work_id);return x===y?0:x<y?-1:1;}
  function order(stops,origin){
    var hasOrigin=usable(origin),from=hasOrigin?xyz(origin):null,out=[],missing=[],anchor=hasOrigin?"team":"none";
    [true,false].forEach(function(priority){
      var eligible=stops.filter(function(s){return !!s.priority===priority;}).sort(stable), rows=[];
      eligible.forEach(function(s){if(usable(s))rows.push({item:s,point:xyz(s)});else missing.push(s);});
      var chosen=new Uint8Array(rows.length), start=0;
      if(!from){
        // With no team fix, seed from the first mappable priority stop by stable
        // ID. Without any mappable priority there is no anchor, so keep ID order.
        if(!priority || !rows.length){out.push.apply(out,rows.map(function(r){return r.item;}));return;}
        out.push(rows[0].item);from=rows[0].point;chosen[0]=1;start=1;anchor="priority";
      }
      for(var i=start;i<rows.length;i++){
        var best=-Infinity, index=-1;
        for(var j=0;j<rows.length;j++)if(!chosen[j]){
          var p=rows[j].point,d=p[0]*from[0]+p[1]*from[1]+p[2]*from[2];
          if(d>best+1e-14){index=j;best=d;}
        }
        chosen[index]=1;out.push(rows[index].item);from=rows[index].point;
      }
    });
    var shown=[];[true,false].forEach(function(priority){shown.push.apply(shown,out.filter(function(s){return !!s.priority===priority;}));shown.push.apply(shown,missing.filter(function(s){return !!s.priority===priority;}));});
    return {ordered:out,missing:missing,stops:shown,hasOrigin:hasOrigin,anchor:anchor};
  }
  function navigation(stop){
    if(!usable(stop))return null;
    var params=new URLSearchParams({api:"1",destination:stop.lat+","+stop.lng,travelmode:"driving",dir_action:"navigate"});
    return "https://www.google.com/maps/dir/?"+params.toString();
  }
  var api={order:order,navigation:navigation,usable:usable};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  else if(typeof WorkerGlobalScope!=="undefined"&&root instanceof WorkerGlobalScope){root.onmessage=function(e){try{root.postMessage(order(e.data.stops,e.data.origin));}catch(_err){root.postMessage({error:true});}};}
  else root.TeamRouteOrder=api;
})(typeof window!=="undefined"?window:globalThis);
