(function(root){
'use strict';
const T=(...a)=>root.SignageLanguage.t(...a), keys=['luminance_y','chroma_x','chroma_y'], labels=['Y','x','y'], colourList=['White','Yellow','Red','Green','Blue','Other'];
const columns='photo_id,proposal_sign_id,sign_no,colour,luminance_y,chroma_x,chroma_y,verified_at';
function format(row){const h=App.h;return h('div',{class:'reflective-result'},h('b',{dir:'auto',text:T(row.colour)}),h('div',{class:'reflective-values'},...keys.map((k,i)=>h('span',{},h('small',{text:labels[i]}),h('strong',{dir:'ltr',text:Number(row[k]).toFixed(4)})))));}
function mount(cfg){const O=root.ChromaticityOCR,h=App.h;
 const list=h('div',{class:'reflective-list'}), card=h('section',{class:'reflective-card chromaticity-card','aria-label':T('Chromaticity test')}), edit=h('div',{class:'reflective-edit chromaticity-edit',hidden:''});
 const sticky=h('p',{class:'note','role':'status'}),msg=h('p',{class:'note','role':'status'});
 const canvas=()=>document.createElement('canvas'),src=canvas(),view=canvas();view.className='reflective-crop chromaticity-crop';view.setAttribute('aria-label',T('Chromaticity screen crop'));
 const marked=h('div',{class:'chromaticity-frame',hidden:'',dir:'ltr'}),crop=h('div',{class:'reflective-frame-guide',hidden:''},h('b',{text:T('Frame the Chromaticity screen')}),h('p',{text:T('Keep CIE Yxy, the colour box and all three readings inside the frame. Leave the photo stamp outside.')}));marked.append(view);
 const zoom=h('img',{class:'chromaticity-result-image',alt:T('Cropped Chromaticity screen'),hidden:''});
 const file=h('input',{type:'file',accept:'image/*',capture:'environment','aria-label':T('Chromaticity tester photo')}),pick=h('label',{class:'reflective-pick'},h('span',{text:T('Take Chromaticity photo')}),file);
 const open=App.btn(T('Add Chromaticity test'),()=>{if(!cfg.canEdit())return;cfg.setOpen(true);edit.hidden=false;open.hidden=true;file.focus();},'grey small');
 const photoReady=h('small',{class:'note',text:T('Tester photo ready'),hidden:''});
 const scan=App.btn(T('Scan readings and colour'),read,'grey small'),adjust=App.btn(T('Adjust crop'),()=>{clearSuggestion();if(colourFromSwatch)col.value='';colourFromSwatch=false;colourHint.textContent='';markChanged();marked.hidden=crop.hidden=false;zoom.hidden=true;adjust.hidden=true;scan.hidden=false;viewFrame.hidden=!root.MeterScreenFrame;},'grey small');scan.hidden=adjust.hidden=true;

 const frameImage=h('img',{alt:T('Enlarged view of the framed screen'),class:'meter-frame-image'});
 const frameReview=h('aside',{class:'meter-frame-review',hidden:'','aria-live':'polite'},h('b',{text:T('Check the framed screen')}),h('p',{text:T('Check that every digit is inside the frame. Adjust the corners if needed, then scan or enter the readings by hand.')}),frameImage);
 function hideFrameReview(){frameReview.hidden=true;frameImage.removeAttribute('src');viewFrame?.setAttribute('aria-expanded','false');}
 function showFrameReview(){if(!original||busy||!cfg.canEdit()||!O.proper(points))return;
  try{const url=root.MeterScreenFrame?.preview(src,points,'chromaticity');if(!url)throw Error('Frame unavailable');frameImage.src=url;frameReview.hidden=false;viewFrame.setAttribute('aria-expanded','true');requestAnimationFrame(()=>{if(!frameReview.hidden)frameReview.scrollIntoView({block:'nearest'});});}
  catch{hideFrameReview();msg.textContent=T('Could not preview this frame. Adjust the four corners or enter the readings by hand.');}
 }
 const viewFrame=App.btn(T('Preview frame'),()=>frameReview.hidden?showFrameReview():hideFrameReview(),'grey small');viewFrame.hidden=true;viewFrame.setAttribute('aria-expanded','false');
 const offline=App.btn(T('Download offline scanning'),async()=>{offline.disabled=true;try{await O.preload();offline.hidden=true;msg.textContent=T('Offline scanning is ready on this phone.');}catch{msg.textContent=T('Offline scanning not ready. Enter readings by hand or try again when connected.');}finally{offline.disabled=false;}},'grey small');O.ready().then(y=>{if(y)offline.hidden=true;});
 const fields=keys.map(k=>h('input',{type:'text',inputmode:'decimal',dir:'ltr',maxlength:'10',autocomplete:'off','data-chromaticity':k}));const hints=keys.map(()=>h('small',{class:'note'}));
 const col=h('select',{'aria-label':T('Measured colour')},h('option',{value:'',text:T('Select colour')}),...colourList.map(c=>h('option',{value:c,text:T(c)})));
 const colourHint=h('small',{class:'note chromaticity-colour-hint','aria-live':'polite'});
 const useSwatch=App.btn('',()=>{if(!suggestedColour||busy||!original||!cfg.canEdit()||col.value)return;
  const chosen=suggestedColour;clearSuggestion();col.value=chosen;colourFromSwatch=true;
  colourHint.textContent=T('Selected from the screen swatch. Check the measured colour.');markChanged();col.focus();
 },'grey small');useSwatch.hidden=true;
 const swatchAction=h('div',{class:'reflective-actions',hidden:''},useSwatch);
 function clearSuggestion(){suggestedColour='';useSwatch.hidden=swatchAction.hidden=true;}
 function offerSuggestion(k){suggestedColour=k;useSwatch.textContent=T('Use suggested colour: {1}',T(k));useSwatch.hidden=swatchAction.hidden=false;
  colourHint.textContent=T('The swatch suggests a colour. Choose it or select the measured colour yourself.');}

 const other=h('input',{type:'text',maxlength:'40'});const field=(name,input)=>h('label',{class:'fld'},h('span',{text:name}),input);
 const otherField=field(T('Colour name'),other),checked=h('input',{type:'checkbox'});
 const save=App.btn(T('Confirm and save Chromaticity test'),saveReceipt),cancel=App.btn(T('Cancel test'),()=>{if(busy)return;if(original&&!root.confirm(T('Discard this unsaved test?')))return;reset();},'grey small');
 let original=null,takenAt=null,imported=false,points=[],busy=false,epoch=0,drag=null,colourFromSwatch=false,suggestedColour='';
 const txt=(i)=>O.norm(fields[i].value),picked=()=>col.value==='Other'?other.value.trim():col.value;
 function update(){otherField.hidden=col.value!=='Other';save.disabled=busy||!original||!checked.checked||!picked()||!O.compatible(fields.map((_,i)=>txt(i)))||!cfg.canEdit();}
 function markChanged(){checked.checked=false;update();}
 fields.forEach(b=>b.addEventListener('input',()=>{if(suggestedColour||colourFromSwatch){clearSuggestion();if(colourFromSwatch)col.value='';colourFromSwatch=false;colourHint.textContent=T('Readings changed. Check the measured colour again.');}markChanged();}));
 other.addEventListener('input',markChanged);col.oninput=()=>{clearSuggestion();colourFromSwatch=false;colourHint.textContent='';markChanged();};checked.onchange=update;
 function reset(){hideFrameReview();viewFrame.hidden=true;clearSuggestion();epoch++;drag=null;original=null;colourFromSwatch=false;colourHint.textContent='';imported=false;takenAt=null;points=[];view.width=view.height=1;file.value='';edit.hidden=true;open.hidden=false;marked.hidden=crop.hidden=zoom.hidden=photoReady.hidden=scan.hidden=adjust.hidden=true;zoom.removeAttribute('src');[...fields,other,col].forEach(b=>b.value='');hints.forEach(x=>x.textContent='');checked.checked=false;msg.textContent='';cfg.setOpen(false);update();open.focus();}
 const names=['Top-left crop corner','Top-right crop corner','Bottom-right crop corner','Bottom-left crop corner'];
 const dots=names.map((n,i)=>{const b=h('button',{type:'button',class:'chromaticity-dot','aria-label':T(n)});b.onpointerdown=e=>{if(busy||!original||e.button>0)return;e.preventDefault();b.focus({preventScroll:true});drag={pointer:e.pointerId,i};b.setPointerCapture(e.pointerId);};
  b.onkeydown=e=>{const q={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!q||!original)return;e.preventDefault();const gain=e.altKey?.001:e.shiftKey?.05:.009;move(i,points[i][0]+q[0]*src.width*gain,points[i][1]+q[1]*src.height*gain);};marked.append(b);return b;});
 marked.onpointermove=e=>{if(!drag||drag.pointer!==e.pointerId)return;const r=view.getBoundingClientRect();move(drag.i,(e.clientX-r.left)*src.width/r.width,(e.clientY-r.top)*src.height/r.height);};
 marked.onpointerup=marked.onpointercancel=marked.onlostpointercapture=e=>{if(drag?.pointer===e.pointerId)drag=null;};
 function move(i,x,y){if(busy||!original)return;const p=points.slice();p[i]=[Math.max(1,Math.min(src.width-1,x)),Math.max(1,Math.min(src.height-1,y))];if(O.proper(p)){points=p;hideFrameReview();markChanged();paint();}}
 function paint(){view.width=src.width;view.height=src.height;const c=view.getContext('2d');c.drawImage(src,0,0);c.beginPath();c.rect(0,0,src.width,src.height);points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle='rgba(13,24,38,.53)';c.fill('evenodd');c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.lineWidth=Math.max(3,src.width/152);c.strokeStyle='#6affdc';c.stroke();dots.forEach((d,i)=>{d.style.left=100*points[i][0]/src.width+'%';d.style.top=100*points[i][1]/src.height+'%';});}
 async function load(f,isImported,canPick=()=>true){if(!f||busy||!cfg.canEdit()||!canPick())return;if(original&&fields.some(x=>x.value)&&!root.confirm(T('Replace this unsaved photo and clear its readings?')))return;
  const token=++epoch,at=Date.now(), u=URL.createObjectURL(f);busy=true;update();
  try{const pic=new Image();pic.src=u;await pic.decode();if(token!==epoch||!cfg.canEdit()||!edit.isConnected||!canPick())return;
   const ratio=Math.min(1,2200/Math.max(pic.naturalWidth,pic.naturalHeight));src.width=Math.round(pic.naturalWidth*ratio);src.height=Math.round(pic.naturalHeight*ratio);src.getContext('2d').drawImage(pic,0,0,src.width,src.height);
   const start=src.width/src.height<.9?[[.14,.36],[.96,.37],[.95,.70],[.17,.69]]:[[.06,.09],[.94,.09],[.94,.91],[.06,.91]];
   points=start.map(([x,y])=>[x*src.width,y*src.height]);original=f;imported=isImported===true;takenAt=imported?null:at;
   photoReady.textContent=T(imported?'Imported from phone':'Tester photo ready');photoReady.hidden=marked.hidden=crop.hidden=scan.hidden=false;adjust.hidden=zoom.hidden=true;fields.forEach(x=>x.value='');hints.forEach(x=>x.textContent='');col.value=other.value='';clearSuggestion();colourFromSwatch=false;colourHint.textContent='';checked.checked=false;hideFrameReview();viewFrame.hidden=!root.MeterScreenFrame;paint();msg.textContent=T('Frame the screen, then scan or enter the three readings.');
  }catch{msg.textContent=T('Could not open this photo. Try another photo.');}finally{URL.revokeObjectURL(u);busy=false;update();}}
 file.onchange=()=>{const f=file.files[0];file.value='';void load(f,false);};
 async function read(){if(!original||busy||!cfg.canEdit()||!O.proper(points))return;
  hideFrameReview();const token=epoch;busy=true;clearSuggestion();if(colourFromSwatch){col.value='';colourFromSwatch=false;}colourHint.textContent='';markChanged();[scan,adjust,viewFrame,file,cancel,...fields,col,other,checked].forEach(x=>x.disabled=true);msg.textContent=T('Reading Chromaticity on this phone…');
  try{const r=await O.read(src,points);if(token!==epoch||!edit.isConnected||!cfg.canEdit())return;
   zoom.src=r.panel.toDataURL('image/png');zoom.hidden=false;marked.hidden=crop.hidden=scan.hidden=viewFrame.hidden=true;adjust.hidden=false;
   if(!r.mode){msg.textContent=T('CIE Yxy screen not confirmed. Adjust the crop or enter the values manually.');return;}
   if(!col.value){
    // The suggested hue was checked against the scan, not against any older values already in the form.
    const conflict=[1,2].some(i=>txt(i)&&r.values[i]&&Number(txt(i))!==Number(r.values[i]));
    if(!conflict&&['White','Red','Blue'].includes(r.colour))offerSuggestion(r.colour);
    else colourHint.textContent=T('Colour uncertain. Choose the measured colour.');
   }
   r.values.forEach((v,i)=>{if(v&&!fields[i].value){fields[i].value=v;hints[i].textContent=T('From scan');}});
   msg.textContent=T(r.values.every(Boolean)?'Check Y, x and y against the photo, then confirm the measured colour.':'Check the photo and enter any missing values.');
  }catch{msg.textContent=T('Scan unavailable. Enter readings by hand or try another photo.');}
  finally{busy=false;[scan,adjust,viewFrame,file,cancel,...fields,col,other,checked].forEach(x=>x.disabled=false);update();}}
 async function saveReceipt(){update();if(save.disabled)return;const record={confirmed:true,colour:picked(),mode:'CIE Yxy',...Object.fromEntries(keys.map((k,i)=>[k,txt(i)]))};const f=original,at=takenAt,im=imported;
  busy=true;[scan,adjust,viewFrame,file,cancel,...fields,col,other,checked].forEach(x=>x.disabled=true);update();msg.textContent=T('Saving the confirmed test and photo…');
  try{await cfg.save(f,at,record,im);reset();sticky.textContent=T('Test and photo saved on this phone. They sync together when online.');}
  catch{msg.textContent=T('Test was not saved. The readings are still on this screen. Try again.');}
  finally{busy=false;[scan,adjust,viewFrame,file,cancel,...fields,col,other,checked].forEach(x=>x.disabled=false);update();}}
 const choices=cfg.phoneImport?cfg.phoneImport.attach(pick,document.createTextNode(''),load,'Chromaticity tester photo'):pick;
 edit.append(choices,photoReady,crop,marked,h('div',{class:'reflective-actions'},viewFrame),frameReview,h('div',{class:'reflective-actions'},scan,adjust,offline),msg,zoom,field(T('Measured colour'),col),colourHint,swatchAction,otherField,
  h('div',{class:'chromaticity-fields'},...fields.map((x,i)=>h('div',{},field(labels[i],x),hints[i]))),h('label',{class:'reflective-confirm'},checked,h('span',{text:T('I checked the CIE Yxy readings and the measured colour against the photo.')})),h('div',{class:'reflective-actions'},save,cancel));
 card.append(h('b',{text:T('Chromaticity test')}),h('p',{class:'note',text:T('CIE Yxy: Y, x and y. This does not change the reflectivity result.')}),list,sticky);if(cfg.editable)card.append(open,edit);update();
 return {node:card,draw:(saved,queued,canEdit)=>{open.disabled=!canEdit;update();list.replaceChildren();saved.forEach(p=>{const line=format(p);line.append(cfg.syncedPhoto(p));list.append(line);});queued.forEach(it=>{const line=format(it.meta.chromaticity.test);const p=cfg.queuedPhoto(it);if(p)line.append(p);
  if(it.meta.importedFromPhone===true)line.append(h('small',{class:'note',text:T('Imported from phone')}));const failed=it.status==='stuck';line.append(h('small',{class:failed?'bad note':'note',text:T(failed?'Needs attention. Still on this phone.':'Waiting to upload')}));
  if(failed&&cfg.canRecover())line.append(App.btn(T('Retry test upload'),()=>cfg.retry(it),'grey small'),App.btn(T('Discard local test'),()=>cfg.discard(it),'grey small'));list.append(line);});}};
}
root.ChromaticityTest={mount,format,columns,category:'chromaticity_test_reading'};
})(window);
