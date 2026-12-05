(function(){
'use strict';
const bucket='vehicle-corner-photos';
const angles=[
  ['front-left','Delantera izquierda'],['front-right','Delantera derecha'],
  ['rear-left','Trasera izquierda'],['rear-right','Trasera derecha']
];
const pathPattern=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const compactMaxBytes=800*1024, originalMaxBytes=1024*1024, validFiles=/^image\/(?:jpeg|png|webp|heic|heif)$/i;
const sessions=new Map(), readingFiles=new Map();
const $=id=>document.getElementById(id);
let editorTimer, editorObserver, photoCssAdded=false, activeSessionToken;
const plateKey=value=>String(value||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
const isSingleVehicle=(group,quantity)=>!['BICICLETA','EBIKE'].includes(String(group||'').toUpperCase().replace(/[^A-Z]/g,''))&&Number(quantity||1)===1;
function getToken(){
  const current=typeof token==='undefined'?'':token;
  if(current!==activeSessionToken){
    activeSessionToken=current;
    sessions.clear();
    readingFiles.clear();
    document.querySelectorAll('.lrVehiclePhotoImg').forEach(image=>clearPreview(image));
  }
  return current;
}
function headers(extra={}){
  const accessToken=getToken();
  if(!accessToken)throw Error('Sesión no disponible');
  return {apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+accessToken,...extra};
}
function deadline(fn,ms){
  const controller=typeof AbortController==='function'?new AbortController():null;
  let timer;
  return Promise.race([
    Promise.resolve().then(()=>fn(controller?.signal)),
    new Promise((_,reject)=>{timer=setTimeout(()=>{controller?.abort();reject(Error('Tiempo de espera agotado'))},ms)})
  ]).finally(()=>clearTimeout(timer));
}
function endpoint(path){return cfg.supabaseUrl.replace(/\/$/,'')+'/storage/v1/'+path}
function storageKey(id,angle){return id+'/'+angle+'.jpg'}
function formatDate(value){
  const date=new Date(value||'');
  return Number.isNaN(date.getTime())?'':new Intl.DateTimeFormat('es-ES',{
    timeZone:'Europe/Madrid',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'
  }).format(date);
}
function getState(id){
  getToken();
  if(!sessions.has(id)){
    sessions.set(id,{photos:new Map(),known:new Set(),loaded:false,loadedAt:0,version:0,busy:new Set()});
    // Photos are private; keep a small in-memory cache, not persistent local storage.
    if(sessions.size>12){
      const oldest=[...sessions].find(([key,value])=>key!==id&&!value.pending&&!value.busy.size);
      if(oldest)sessions.delete(oldest[0]);
    }
  }
  return sessions.get(id);
}
async function requestList(id,auth,signal){
  const r=await fetch(endpoint('object/list/'+bucket),{method:'POST',headers:{...auth,'Content-Type':'application/json'},
    body:JSON.stringify({prefix:id,limit:8}),signal,cache:'no-store'});
  if(!r.ok)throw Error('No se pudieron consultar las fotos guardadas');
  return (await r.json()).filter(row=>angles.some(([key])=>row.name===key+'.jpg'));
}
function fetchPhoto(id,angle,row,auth){
  const rev=String(row.updated_at||row.created_at||'');
  const hash=id+':'+angle+':'+rev;
  if(readingFiles.has(hash))return readingFiles.get(hash);
  const p=deadline(async signal=>{
    const url=endpoint('object/authenticated/'+bucket+'/'+storageKey(id,angle))+'?v='+encodeURIComponent(rev);
    const response=await fetch(url,{headers:auth,signal,cache:'no-store'});
    if(!response.ok)throw Error('No se pudo leer una fotografía');
    const blob=await response.blob();
    if(blob.type!=='image/jpeg'||!blob.size||blob.size>originalMaxBytes)throw Error('Formato o tamaño de la fotografía no válido');
    return {blob,date:rev};
  },4500).finally(()=>readingFiles.delete(hash));
  readingFiles.set(hash,p);
  return p;
}
function loadPhotos(id){
  const st=getState(id);
  if(st.pending)return st.pending;
  // Empty slots are cached briefly too, to avoid reading the bucket repeatedly.
  if(st.loaded&&Date.now()-st.loadedAt<60_000)return Promise.resolve(st);
  const auth=headers(),session=activeSessionToken,version=st.version;
  st.pending=deadline(signal=>requestList(id,auth,signal),4500).then(async rows=>{
    if(getToken()!==session||version!==st.version)return st;
    st.known=new Set(rows.map(r=>r.name.slice(0,-4)));
    for(const [angle] of angles)if(!st.known.has(angle))st.photos.delete(angle);
    const results=await Promise.allSettled(rows.map(async row=>{
      const angle=row.name.slice(0,-4),rev=String(row.updated_at||row.created_at||'');
      if(st.photos.get(angle)?.date===rev)return;
      // Do not temporarily show an older file when we know it was replaced.
      if(getToken()===session&&version===st.version)st.photos.delete(angle);
      const photo=await fetchPhoto(id,angle,row,auth);
      if(getToken()===session&&version===st.version)st.photos.set(angle,photo);
    }));
    if(getToken()===session&&version===st.version){
      st.loaded=true;
      st.loadedAt=results.some(x=>x.status==='rejected')?0:Date.now();
    }
    return st;
  }).finally(()=>{st.pending=null});
  return st.pending;
}
function loadOptional(id){
  try{return loadPhotos(id)}catch(error){return Promise.reject(error)}
}
function decode(blob){
  // Let the browser apply EXIF orientation, then redraw to remove EXIF/GPS
  // metadata and cap PDF size. Browsers without HEIF decoding report a retry.
  return new Promise((resolve,reject)=>{
    const image=new Image(),url=URL.createObjectURL(blob);
    image.onload=()=>{URL.revokeObjectURL(url);resolve(image)};
    image.onerror=()=>{URL.revokeObjectURL(url);reject(Error('No se pudo abrir la imagen. Prueba en formato JPG.'))};
    image.src=url;
  });
}
async function cleanJpeg(file){
  if(!file?.size||file.size>25*1024*1024||(file.type&&!validFiles.test(file.type)))throw Error('Usa una foto JPG, PNG, WEBP o HEIC de hasta 25 MB.');
  const image=await decode(file);
  const {naturalWidth:w,naturalHeight:h}=image;
  if(!w||!h)throw Error('La imagen está vacía');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw Error('No se pudo preparar la fotografía');
  for(const [side,quality] of [[1500,.82],[1150,.72],[850,.66]]){
    const scale=Math.min(1,side/Math.max(w,h));
    canvas.width=Math.max(1,Math.round(w*scale)); canvas.height=Math.max(1,Math.round(h*scale));
    ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
    if(jpeg?.size&&jpeg.type==='image/jpeg'&&jpeg.size<=compactMaxBytes)return jpeg;
  }
  throw Error('No se pudo reducir el tamaño de la foto');
}
function exifOrientation(bytes,start,end){
  // Read only orientation from IFD0; never copy EXIF (possibly GPS) into PDF.
  if(end-start<14||String.fromCharCode(...bytes.subarray(start,start+6))!=='Exif\0\0')return 0;
  const tiff=start+6,view=new DataView(bytes.buffer,bytes.byteOffset+tiff,end-tiff);
  const mark=view.getUint16(0),little=mark===0x4949;
  if((!little&&mark!==0x4d4d)||view.getUint16(2,little)!==42)return 0;
  const ifd=view.getUint32(4,little);
  if(ifd<8||ifd>view.byteLength-2)return 0;
  const count=view.getUint16(ifd,little);
  if(count>Math.floor((view.byteLength-ifd-2)/12))return 0;
  for(let i=0;i<count;i++){
    const entry=ifd+2+12*i;
    if(view.getUint16(entry,little)!==0x0112||view.getUint16(entry+2,little)!==3||
       view.getUint32(entry+4,little)!==1)continue;
    const value=view.getUint16(entry+8,little);
    if(value>=1&&value<=8)return value;
  }
  return 0;
}
function inspectJpeg(bytes,forPdf=false){
  const invalid=()=>Error('El archivo no contiene un JPG válido.');
  if(bytes.length<4||bytes.length>originalMaxBytes||bytes[0]!==0xff||bytes[1]!==0xd8)throw invalid();
  const segments=forPdf?[bytes.subarray(0,2)]:null;
  let p=2,orientation=0,frame=false,scan=false;
  while(p<bytes.length){
    const from=p;
    if(bytes[p++]!==0xff)throw invalid();
    while(bytes[p]===0xff)p++;
    const code=bytes[p++];
    if(code===0xd9){
      if(!frame||!scan||p!==bytes.length)throw invalid();
      if(!forPdf)return {orientation:orientation||1};
      segments.push(bytes.subarray(from,p));
      const clean=new Uint8Array(segments.reduce((n,part)=>n+part.length,0));
      let offset=0;
      for(const part of segments){clean.set(part,offset);offset+=part.length}
      return {orientation:orientation||1,bytes:clean};
    }
    if(!((code>=0xe0&&code<=0xef)||[0xc0,0xc1,0xc2,0xc4,0xda,0xdb,0xdd,0xfe].includes(code))||p+2>bytes.length)throw invalid();
    const length=bytes[p]*256+bytes[p+1],start=p+2,end=p+length;
    if(length<2||end>bytes.length)throw invalid();
    if(code>=0xc0&&code<=0xc2){
      if(frame||length<11||bytes[start]!==8)throw invalid();
      const h=bytes[start+1]*256+bytes[start+2],w=bytes[start+3]*256+bytes[start+4],channels=bytes[start+5];
      if(!w||!h||w*h>50_000_000||![1,3,4].includes(channels)||length!==8+3*channels)throw invalid();
      frame=true;
    }
    if(code===0xe1&&!orientation)orientation=exifOrientation(bytes,start,end);
    // Keep only JPEG structure and the fixed Adobe color transform marker.
    // Drop all other APP data, comments, and attached thumbnails.
    const adobe=code===0xee&&length===14&&String.fromCharCode(...bytes.subarray(start,start+5))==='Adobe';
    if(forPdf&&(code<0xe0||adobe))segments.push(bytes.subarray(from,end));
    p=end;
    if(code!==0xda)continue;
    if(!frame||length<6)throw invalid();
    scan=true;
    const entropyStart=p;
    while(p<bytes.length){
      if(bytes[p++]!==0xff)continue;
      const marker=p-1;
      while(bytes[p]===0xff)p++;
      if(bytes[p]===0||bytes[p]>=0xd0&&bytes[p]<=0xd7){p++;continue}
      p=marker;break;
    }
    if(p===entropyStart||p>=bytes.length)throw invalid();
    if(forPdf)segments.push(bytes.subarray(entropyStart,p));
  }
  throw invalid();
}
async function selectedJpeg(file){
  if(!file?.size||file.size>originalMaxBytes)throw Error('El JPG original debe pesar como máximo 1 MiB.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  inspectJpeg(bytes);
  const original=file.type==='image/jpeg'?file:new Blob([bytes],{type:'image/jpeg'});
  const image=await decode(original);
  if(!image.naturalWidth||!image.naturalHeight)throw Error('La imagen está vacía');
  return original;
}
async function storePhoto(id,angle,file,camera){
  const st=getState(id),session=activeSessionToken;
  if(st.busy.has(angle))return;
  st.busy.add(angle);
  try{
    const selectedOriginal=!camera&&(/^image\/(?:jpeg|jpg)$/i.test(file.type)
      ||(!file.type&&/\.jpe?g$/i.test(file.name||'')));
    const jpeg=await (selectedOriginal?selectedJpeg(file):cleanJpeg(file));
    if(getToken()!==session)throw Error('La sesión ha cambiado. Vuelve a abrir la ficha.');
    const auth=headers({'Content-Type':'image/jpeg','x-upsert':'true','Cache-Control':'no-cache'});
    await deadline(async signal=>{
      const r=await fetch(endpoint('object/'+bucket+'/'+storageKey(id,angle)),{method:'POST',headers:auth,body:jpeg,signal});
      if(!r.ok)throw Error('No se guardó la foto. Puedes reintentarlo o continuar sin ella.');
    },12000);
    if(getToken()!==session)throw Error('La sesión ha cambiado.');
    // Update only after acknowledged storage. A failed upload never appears
    // as saved and cannot get mistaken for a historical recorded photo.
    st.version++;
    st.photos.set(angle,{blob:jpeg,date:new Date().toISOString()});
    st.known.add(angle);
    st.loadedAt=0;
  }finally{st.busy.delete(angle)}
}
function el(tag,cls,text){
  const node=document.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;return node;
}
function initCss(){
  if(photoCssAdded)return;
  photoCssAdded=true;
  const css=document.createElement('style');css.textContent='.lrVehiclePhotos{margin:14px 0;padding:12px;border:1px solid #d5dce1;border-radius:10px}.lrVehiclePhotos[hidden]{display:none}.lrVehiclePhotos>h4{margin:0 0 6px}.lrVehiclePhotos>p{margin:6px 0}.lrVehiclePhotoGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:8px}.lrVehiclePhotoCell{min-width:0;padding:7px;border:1px solid #d5dce1;border-radius:8px}.lrVehiclePhotoCell img{width:100%;aspect-ratio:4/3;object-fit:contain;display:block;background:#f1f5f9}.lrVehiclePhotoCell img[hidden]{display:none}.lrVehiclePhotoCell small{display:block;color:#465768;margin:5px 0}.lrVehiclePhotoActions{display:flex;flex-wrap:wrap;gap:4px}.lrVehiclePhotoActions button{font:inherit;font-size:.86em;padding:6px 7px}.lrVehiclePhotoActions input[hidden]{display:none}.lrVehiclePhotoError{color:#8f1b1b}';
  document.head.append(css);
}
function clearPreview(image){
  if(image.dataset.localUrl)URL.revokeObjectURL(image.dataset.localUrl);
  delete image.dataset.localUrl;
  image.removeAttribute('src');image.hidden=true;
}
function changePreview(image,blob){
  if(image.__lrBlob===blob&&(!blob||image.dataset.localUrl))return;
  clearPreview(image);image.__lrBlob=blob;
  if(!blob)return;
  image.src=image.dataset.localUrl=URL.createObjectURL(blob);
  image.hidden=false;
}
const previewWatch=new WeakMap();
function releaseOnDetach(root){
  if(previewWatch.has(root)||typeof MutationObserver!=='function')return;
  const parent=root.parentNode;
  if(!parent)return;
  const observer=new MutationObserver(()=>{
    if(document.contains(root))return;
    root.querySelectorAll('.lrVehiclePhotoImg').forEach(clearPreview);
    observer.disconnect();previewWatch.delete(root);
  });
  const targets=[parent];
  const editor=root.closest('#reservationForm,#lrVehicleEditor');
  if(editor&&editor!==parent)targets.push(editor);
  if(editor?.parentNode&&!targets.includes(editor.parentNode))targets.push(editor.parentNode);
  targets.forEach(target=>observer.observe(target,{childList:true}));
  previewWatch.set(root,observer);
}
function mount(root,vehicle,writable,visibleContract=()=>true){
  initCss();root.querySelectorAll('.lrVehiclePhotoImg').forEach(clearPreview);root.replaceChildren();root.classList.add('lrVehiclePhotos');root.hidden=false;
  root.append(el('h4','','Fotos de las cuatro esquinas (opcional)'));
  if(!vehicle||!pathPattern.test(vehicle.id)){
    root.append(el('p','','Asigna primero una matrícula de la flota para guardar o usar sus fotos.'));return;
  }
  root.append(el('p','',vehicle.registration+' · '+(writable?'Las fotos guardadas se usan en futuros contratos. Puedes generar el contrato sin fotos. Los JPG elegidos de hasta 1 MiB se guardan sin retocar.':'Fotos guardadas en la ficha.')));
  const status=el('p','','Cargando fotos guardadas…');status.setAttribute('role','status');
  const grid=el('div','lrVehiclePhotoGrid');root.append(status,grid);
  const st=getState(vehicle.id),session=activeSessionToken,slots=new Map();
  const current=()=>getToken()===session&&document.contains(grid)&&visibleContract();
  const paint=()=>{
    if(!current())return;
    for(const [angle,ui] of slots){
      const photo=st.photos.get(angle);
      changePreview(ui.img,photo?.blob);
      ui.info.textContent=st.busy.has(angle)?'Guardando…':photo?'Registrada: '+(formatDate(photo.date)||'sin fecha disponible'):st.known.has(angle)?'No se pudo cargar':'Sin foto';
      for(const b of ui.actions.querySelectorAll('button'))b.disabled=st.busy.has(angle);
    }
  };
  for(const [angle,label] of angles){
    const cell=el('div','lrVehiclePhotoCell'),img=el('img','lrVehiclePhotoImg'),info=el('small','','Sin foto'),actions=el('div','lrVehiclePhotoActions');
    img.alt='Esquina '+label.toLowerCase();img.hidden=true;
    cell.append(el('strong','',label),img,info,actions);grid.append(cell);
    slots.set(angle,{img,info,actions});
    if(!writable)continue;
    for(const camera of [true,false]){
      const input=el('input');input.type='file';input.hidden=true;
      input.accept='image/jpeg,image/png,image/webp,image/heic,image/heif';
      if(camera)input.setAttribute('capture','environment');
      const button=el('button','secondary',camera?'Hacer foto':'Elegir foto');
      button.type='button';button.setAttribute('aria-label',(camera?'Hacer foto: ':'Elegir foto: ')+label);
      button.addEventListener('click',()=>{if(current())input.click()});
      input.addEventListener('change',async()=>{
        const file=input.files?.[0];input.value='';
        if(!file||!current())return;
        const task=storePhoto(vehicle.id,angle,file,camera);paint();
        try{await task;if(current()){status.className='';status.textContent=label+': foto guardada en la ficha.'}}
        catch(error){if(current()){status.className='lrVehiclePhotoError';status.textContent=label+': '+error.message+' El PDF se puede generar sin esta foto.'}}
        finally{paint()}
      });
      actions.append(button,input);
    }
  }
  const fallbackMessage='No se pudieron cargar las fotos. El contrato se puede generar sin ellas.';
  const retry=el('button','secondary','Reintentar cargar fotos');retry.type='button';retry.hidden=true;root.append(retry);
  const refresh=async()=>{
    retry.hidden=true;
    let message='';
    try{
      await loadOptional(vehicle.id);
      if(st.known.size>st.photos.size)message='No se pudieron cargar todas las fotos. Las disponibles se podrán usar en el PDF.';
    }catch(_){message=fallbackMessage}
    if(!current())return;
    status.className=message?'lrVehiclePhotoError':'';
    status.textContent=message;
    retry.hidden=!message;
    paint();
  };
  retry.addEventListener('click',()=>{st.loadedAt=0;void refresh()});
  releaseOnDetach(root);paint();void refresh();
}
function findVehicle(plate,rows){
  const key=plateKey(plate);
  if(!key)return null;
  const matches=(Array.isArray(rows)?rows:[]).filter(v=>pathPattern.test(v?.id||'')&&plateKey(v.registration)===key);
  // A plate that resolves ambiguously must never select another vehicle's photos.
  return matches.length===1?matches[0]:null;
}
async function resolveVehicle(plate){
  if(!plateKey(plate)||!getToken())return null;
  const rows=await window.LariosVehicleCore?.load?.();
  const match=findVehicle(plate,rows);
  if(match)return match;
  if(rows?.filter(v=>plateKey(v?.registration)===plateKey(plate)).length>1)return null;
  // Covers a new fleet entry or an empty initial fleet cache.
  if(typeof api!=='function')return null;
  const raw=String(plate||'').trim().toUpperCase();
  if(!/^[A-Z0-9][A-Z0-9 -]{1,14}$/.test(raw))return null;
  return findVehicle(plate,await api('vehicles?select=id,registration&status=neq.retired&status=neq.sold&limit=2&registration=eq.'+encodeURIComponent(raw)));
}
function getEditorSelection(){
  const res=$('reservation'),id=window.LariosCurrentContractId||'';
  const record=window.LariosCurrentContract;
  const recordStatus=String(record?.status||'draft').toLowerCase();
  const plate=$('vehicle_plate')?.value||'';
  const group=$('vehicle_group')?.value;
  const qty=$('vehicle_quantity')?.value;
  const currentDraft=recordStatus==='draft'&&!record?.pdf_path;
  const openContract=recordStatus==='confirmed'&&window.LariosAccess?.isAdmin?.()===true;
  const enabled=!!(res&&!res.classList.contains('hidden')&&id&&(currentDraft||openContract)&&isSingleVehicle(group,qty));
  return {res,id,plate,enabled,key:id+':'+plateKey(plate)+':'+enabled};
}
let renderedSelection='',renderRun=0;
async function syncEditor(){
  const selection=getEditorSelection();
  const canvas=$('damageCanvas');
  const anchor=canvas?.closest('.contractStep')||canvas?.parentElement;
  let root=$('lrContractVehiclePhotos');
  if(!anchor||!selection.enabled){
    if(root){root.hidden=true;root.querySelectorAll('.lrVehiclePhotoImg').forEach(clearPreview)}
    renderedSelection='';++renderRun;return;
  }
  if(!root){
    root=el('section');root.id='lrContractVehiclePhotos';
    // Keep the original damage diagram and controls inside the same step.
    anchor.append(root);
    renderedSelection='';
  }
  if(renderedSelection===selection.key)return;
  renderedSelection=selection.key;const run=++renderRun;
  root.querySelectorAll('.lrVehiclePhotoImg').forEach(clearPreview);
  mount(root,null,false);
  let vehicle=null;
  try{vehicle=await resolveVehicle(selection.plate)}catch(_){}
  if(run!==renderRun||!document.contains(root)||getEditorSelection().key!==selection.key)return;
  mount(root,vehicle,true,()=>getEditorSelection().key===selection.key);
}
function scheduleEditor(){
  clearTimeout(editorTimer);editorTimer=setTimeout(()=>void syncEditor(),100);
}
function install(){
  document.addEventListener('input',e=>{if(e.target?.id==='vehicle_plate')scheduleEditor()},true);
  document.addEventListener('change',e=>{if(['vehicle_plate','vehicle_group','vehicle_quantity'].includes(e.target?.id))scheduleEditor()},true);
  document.addEventListener('larios:reservation-opened',scheduleEditor);
  window.addEventListener('larios:access-ready',()=>{getToken();renderedSelection='';scheduleEditor()});
  const reservation=$('reservation');
  if(reservation&&typeof MutationObserver==='function'){
    editorObserver=new MutationObserver(records=>{
      if(records.some(r=>r.type==='attributes'||[...r.addedNodes].some(n=>n.nodeType===1&&(n.id==='damageCanvas'||n.querySelector?.('#damageCanvas')))))scheduleEditor();
    });
    editorObserver.observe(reservation,{attributes:true,attributeFilter:['class']});
    const form=$('reservationForm');if(form)editorObserver.observe(form,{childList:true,subtree:true});
  }
  scheduleEditor();
}
const annexMarker=id=>'larios-corner-photo-annex-v1:'+id;
function markAnnex(doc,id){
  const current=doc.getKeywords(),marker=annexMarker(id);
  if(!String(current||'').split(/\s+/).includes(marker))doc.setKeywords(current?[current,marker]:[marker]);
}
async function readIssuedAnnex(id,path,PDF){
  // Read only this contract's own standard stored artifact, before saving changes.
  const [folder,name,extra]=String(path||'').split('/');
  const unavailable=()=>Error('No se pudo comprobar el anexo del PDF anterior. Se conserva el contrato emitido; vuelve a intentarlo.');
  const session=getToken();
  if(!(pathPattern.test(id)&&folder===id&&/^LR-[0-9]+\.pdf$/.test(name||'')&&extra===undefined&&session))throw unavailable();
  try{
    const original=await deadline(async signal=>{
      const response=await fetch(endpoint('object/authenticated/contracts/'+folder+'/'+name),{headers:headers(),signal,cache:'no-store'});
      const maxPdfBytes=6*1024*1024;
      if(!response.ok||Number(response.headers.get('Content-Length')||0)>maxPdfBytes)throw unavailable();
      const bytes=await response.arrayBuffer();
      if(bytes.byteLength>maxPdfBytes)throw unavailable();
      return PDF.PDFDocument.load(bytes,{updateMetadata:false});
    },1700);
    if(getToken()!==session)throw unavailable();
    const marked=String(original.getKeywords()||'').split(/\s+/).includes(annexMarker(id));
    if(marked&&original.getPageCount()<3)throw unavailable();
    return {path,id,original:marked?original:null};
  }catch(_){throw unavailable()}
}
async function appendToPdf(doc,font,bold,record,before,PDF,issued){
  if(!record?.id)return false;
  const previous=before?.id===record.id?before:null;
  const issuedPath=record.pdf_path||previous?.pdf_path;
  if(issuedPath){
    if(issued&&(issued.id!==record.id||issued.path!==issuedPath))throw Error('El PDF emitido ha cambiado. Vuelve a abrir la reserva antes de regenerarlo.');
    const checked=issued||await readIssuedAnnex(record.id,issuedPath,PDF);
    if(!checked.original)return false;
    const [page]=await doc.copyPages(checked.original,[checked.original.getPageCount()-1]);
    markAnnex(doc,record.id);
    doc.addPage(page);
    return true;
  }
  if((record.status&&record.status!=='draft')||(previous?.status&&previous.status!=='draft')||
    !isSingleVehicle(record.vehicle_group||record.category,record.vehicle_quantity||record.quantity))return false;
  const plate=record.vehicle_plate?.trim()||'';
  if(!plateKey(plate))return false;
  let vehicle,st;
  try{
    await deadline(async ()=>{
      vehicle=await resolveVehicle(plate);
      if(!vehicle||(record.vehicle_id&&record.vehicle_id!==vehicle.id))return;
      st=getState(vehicle.id);
      if(st.pending||!st.loaded)await loadOptional(vehicle.id);
    },1700);
  }catch(_){/* Optional: salvage photos already loaded, without holding the PDF. */}
  if(!vehicle||!st||!getToken()||sessions.get(vehicle.id)!==st)return false;
  const photos=await Promise.all(angles.map(async ([key])=>{
    const photo=st.photos.get(key);
    if(!photo)return null;
    try{
      const jpg=inspectJpeg(new Uint8Array(await photo.blob.arrayBuffer()),true);
      return {image:await doc.embedJpg(jpg.bytes.buffer),orientation:jpg.orientation,date:photo.date};
    }catch(_){return null}
  }));
  if(!photos.some(Boolean))return false;
  const {width,height}=doc.getPage(0).getSize();
  const margin=36,gap=16,cardW=(width-2*margin-gap)/2,cardH=(height-2*margin-105-gap)/2;
  const page=doc.addPage();
  try{
    page.setSize(width,height);
    const rgb=PDF.rgb,ink=rgb(.08,.14,.20),muted=rgb(.31,.36,.41),border=rgb(.82,.86,.89);
    const line=(text,x,y,size,weight=font,color=ink)=>page.drawText(text,{x,y,size,font:weight,color});
    line('Estado del vehículo · Anexo fotográfico',margin,height-55,18,bold);
    line('Matrícula: '+plate,margin,height-78,11,bold);
    line('Fecha de registro en ficha; puede ser anterior a este contrato.',margin,height-97,9,font,muted);
    angles.forEach(([,label],i)=>{
      const x=margin+(i%2)*(cardW+gap), y=height-115-cardH-Math.floor(i/2)*(cardH+gap);
      page.drawRectangle({x,y,width:cardW,height:cardH,borderWidth:1,borderColor:border});
      line(label,x+10,y+cardH-21,11,bold);
      const photo=photos[i],date=formatDate(photo?.date);
      if(!photo){line('Sin foto disponible',x+10,y+cardH/2,10,font,muted);return}
      const contentH=cardH-64,contentW=cardW-20,swapped=photo.orientation>=5;
      const {width:iw,height:ih}=photo.image;
      const scale=Math.min(contentW/(swapped?ih:iw),contentH/(swapped?iw:ih));
      const w=iw*scale,h=ih*scale;
      drawOrientedPhoto(page,photo,x+(cardW-(swapped?h:w))/2,y+25+(contentH-(swapped?w:h))/2,w,h,PDF);
      line(date?'Registrada: '+date:'Fecha de registro no disponible',x+10,y+10,8,font,muted);
    });
    markAnnex(doc,record.id);
    return true;
  }catch(_){
    // If optional annex rendering fails, leave only the original contract.
    doc.removePage(doc.getPageCount()-1);
    return false;
  }
}
function drawOrientedPhoto(page,photo,x,y,w,h,PDF){
  if(photo.orientation===1){page.drawImage(photo.image,{x,y,width:w,height:h});return}
  // PDF's coordinate origin is bottom-left; EXIF orientation is top-left.
  const transform=[
    null,null,[-1,0,0,1,w,0],[-1,0,0,-1,w,h],[1,0,0,-1,0,h],
    [0,-1,-1,0,h,w],[0,-1,1,0,0,w],[0,1,1,0,0,0],[0,1,-1,0,h,0]
  ][photo.orientation];
  if(!transform)throw Error('Orientación de JPG no válida');
  const [a,b,c,d,tx,ty]=transform;
  page.pushOperators(PDF.pushGraphicsState(),PDF.concatTransformationMatrix(a,b,c,d,x+tx,y+ty));
  page.drawImage(photo.image,{x:0,y:0,width:w,height:h});
  page.pushOperators(PDF.popGraphicsState());
}
window.LariosVehicleCornerPhotos={mount,appendToPdf,readIssuedAnnex,__test:{angles,findVehicle,isSingleVehicle,formatDate,inspectJpeg}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
})();
