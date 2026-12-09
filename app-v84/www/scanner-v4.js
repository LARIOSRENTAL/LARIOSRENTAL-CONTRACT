(function(){
'use strict';
window.LARIOS_SCANNER_VERSION='V4';
if(!window.LariosScanner)return;
const base={...window.LariosScanner};
const $=id=>document.getElementById(id);
let scanKind='identity',scanWho='main',lastResult=null,ocr=null,ocrWorkerPromise=null;

function state(t){const e=$('scanState');if(e)e.textContent=t||'';}
function clean(v){return String(v||'').replace(/\s+/g,' ').trim();}
function upper(v){return clean(v).toUpperCase();}
function esc(v){return String(v||'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));}
function setField(id,v){if(!v)return false;const e=$(id);if(!e)return false;e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true;}

function validDate(d,m,y){const x=new Date(Date.UTC(y,m-1,d));if(y<1900||y>2100||x.getUTCFullYear()!==y||x.getUTCMonth()!==m-1||x.getUTCDate()!==d)return'';return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;}
function parseDate(v){const s=upper(v).normalize('NFD').replace(/[\u0300-\u036f]/g,' ').replace(/\s*([.\/-])\s*/g,'$1');let m=s.match(/(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2,4})/);if(m){let y=Number(m[3]);if(y<100)y+=(y>35?1900:2000);return validDate(Number(m[1]),Number(m[2]),y);}const mons={ENE:1,JAN:1,FEB:2,MAR:3,ABR:4,APR:4,MAY:5,JUN:6,JUL:7,AGO:8,AUG:8,SEP:9,SEPT:9,OCT:10,NOV:11,DIC:12,DEC:12};m=s.match(/(\d{1,2})\s+([A-Z]{3,5})\s+(\d{2,4})/);if(m&&mons[m[2]]){let y=Number(m[3]);if(y<100)y+=(y>35?1900:2000);return validDate(Number(m[1]),mons[m[2]],y);}return'';}
function validName(v){let s=clean(v).replace(/\d+/g,' ').replace(/[^A-Za-zÀ-ÿ' -]/g,' ').replace(/\s+/g,' ').trim();s=s.split(' ').filter(t=>t.length>2).join(' ');if(s.length<3||s.length>60)return'';if(/PERMISO|CONDUC|LICEN|FUHRER|FÜHRER|REINO|ESPANA|ESPAÑA|ARGENTINA|EUROP|FECHA|DATE|NACIMIENTO|BIRTH|ADDRESS|DOMICILIO|SEGURIDAD|TRANSPORTE/i.test(s))return'';return s;}
function validLicence(v){const s=upper(v).replace(/[^A-Z0-9-]/g,'');if(s.length<5||s.length>18||!/\d{4,}/.test(s))return'';return s;}
function spanishPermitName(lines){
 const read=(labels)=>{const re=new RegExp('^\\s*(?:'+labels+')\\s*[.)\\-:]?\\s*(.*)$','i');for(let i=0;i<lines.length;i++){const m=String(lines[i].text||'').match(re);if(!m)continue;let value=clean(m[1]);const stops=['2','3','4a','4b','4c','5','7','8','9'].map(numberedMarker);for(const stop of stops){const hit=stop.exec(value);if(hit)value=clean(value.slice(0,hit.index));}if(labels.includes('1')&&i+1<lines.length&&/^[A-Za-zÀ-ÿ'’ -]{3,32}$/.test(lines[i+1].text)&&!numberedMarker('2').test(lines[i+1].text))value=clean(value+' '+lines[i+1].text);return validName(value);}return'';};
 const surname=read('1|I|l'),given=read('2|Z');return given&&surname?clean(given+' '+surname):'';
}
function linesFrom(items){return (items||[]).filter(x=>x&&x.text&&Number(x.score||0)>=0.78).map(x=>({text:clean(x.text),score:Number(x.score||0)}));}
function lineAfter(lines,idx){for(let i=idx+1;i<Math.min(lines.length,idx+3);i++){if(lines[i].text)return lines[i].text;}return'';}
function numberedMarker(label){const token=String(label).replace(/([abc])/gi,'\\s*$1');return new RegExp('(?:^|\\s)'+token+'(?=\\s|[.):;-]|$)\\s*[.)]?\\s*[:;-]?\\s*','i');}
function numbered(lines,label){
 const stops=['1','2','3','4a','4b','4c','5','7','8','9'].filter(x=>x!==label).map(numberedMarker);
 const marker=numberedMarker(label);
 const next=(text)=>{let at=-1;for(const re of stops){const hit=re.exec(text);if(hit&&(at<0||hit.index<at))at=hit.index;}return at;};
 for(let i=0;i<lines.length;i++){
  const line=lines[i].text,hit=marker.exec(line);if(!hit)continue;
  let value=line.slice(hit.index+hit[0].length),cut=next(value);if(cut>=0)value=value.slice(0,cut);
  value=clean(value);
  if(label==='1'&&i+1<lines.length&&next(lines[i+1].text)<0){
   const continuation=clean(lines[i+1].text);
   if(continuation.length<=30&&/^[A-Za-zÀ-ÿ' -]+$/.test(continuation)&&continuation.split(/\s+/).length<=3)value=clean(value+' '+continuation);
  }
  if(value)return value;
 }
 return'';
}
function labelled(lines,labels){for(let i=0;i<lines.length;i++){const u=upper(lines[i].text);for(const label of labels){const L=upper(label);const p=u.indexOf(L);if(p>=0){const tail=clean(lines[i].text.slice(p+label.length).replace(/^\s*[:#º°./-]+\s*/,''));return tail||lineAfter(lines,i);}}}return'';}
function country(text){const t=upper(text).normalize('NFD').replace(/[\u0300-\u036f]/g,'');if(/REINO DE ESPANA|PERMISO DE CONDUCCION|\bESPANA\b|\bSPAIN\b|\bDGT\b|(?:^|\s)5\s*[.)]?\s*\d{8}-?[A-Z]\b/.test(t))return'ESPAÑA';if(/\bOSTERREICH\b|\bAUSTRIA\b/.test(t))return'AUSTRIA';if(/NEDERLAND|NETHERLANDS|RIJBEWIJS|NLD[0-9]/.test(t))return'PAÍSES BAJOS';if(/RZECZPOSPOLITA|PRAWO JAZDY|POLSKA/.test(t))return'POLONIA';if(/REPUBLIQUE FRANCAISE|FRANCE|PERMIS DE CONDUIRE.*FRANCAISE/.test(t))return'FRANCIA';if(/REPUBBLICA ITALIANA|PATENTE DI GUIDA|ITALIA/.test(t))return'ITALIA';if(/BUNDESREPUBLIK|DEUTSCHLAND|GERMANY/.test(t))return'ALEMANIA';if(/\bFUHRERSCHEIN\b/.test(t))return'ALEMANIA';if(/LICENCIA NACIONAL DE CONDUCIR|REPUBLICA ARGENTINA|BUENOS AIRES/.test(t))return'ARGENTINA';return'';}function nationalityFromCountry(v){const c=upper(v).normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/\\s+/g,'');return({ESPANA:'ESPAÑOLA',AUSTRIA:'AUSTRIACA',ALEMANIA:'ALEMANA',FRANCIA:'FRANCESA',ITALIA:'ITALIANA',PORTUGAL:'PORTUGUESA',BELGICA:'BELGA','PAISESBAJOS':'NEERLANDESA',HOLANDA:'NEERLANDESA',HUNGRIA:'HUNGARA',POLONIA:'POLACA',SUECIA:'SUECA',ARGENTINA:'ARGENTINA'})[c]||v||'';}\nfunction numberedAddress(lines){return numbered(lines,'8');}
function parseIdentity(items){const lines=linesFrom(items),text=lines.map(x=>x.text).join('\n'),c=country(text),r={};if(c)r.country=c;if(c==='ARGENTINA'){const sur=validName(labelled(lines,['APELLIDO / LAST NAME','APELLIDO','LAST NAME']));const given=validName(labelled(lines,['NOMBRE / FIRST NAME','NOMBRE','FIRST NAME']));if(sur&&given)r.name=`${given} ${sur}`;const lic=validLicence(labelled(lines,['N° LICENCIA / LICENSE N°','Nº LICENCIA','LICENSE N','LICENCIA']));if(lic)r.license=lic;r.birth=parseDate(labelled(lines,['FECHA DE NAC. / DATE OF BIRTH','FECHA DE NAC','DATE OF BIRTH']));r.issue=parseDate(labelled(lines,['OTORGAMIENTO / DATE OF ISSUE','OTORGAMIENTO','DATE OF ISSUE']));r.expiry=parseDate(labelled(lines,['VENCIMIENTO / EXPIRES','VENCIMIENTO','EXPIRES']));const ad=clean(labelled(lines,['DOMICILIO / ADDRESS','DOMICILIO','ADDRESS']));if(ad.length>=5&&ad.length<=120)r.address=ad;}else{const sur=validName(numbered(lines,'1')),given=validName(numbered(lines,'2'));if(sur&&given)r.name=`${given} ${sur}`;else{const fallback=spanishPermitName(lines);if(fallback)r.name=fallback;}r.birth=parseDate(numbered(lines,'3'));r.issue=parseDate(numbered(lines,'4a'));r.expiry=parseDate(numbered(lines,'4b'));const licenceText=numbered(lines,'5')||((text.split(/\r?\n/).map(line=>line.match(/^\s*[5S]\s*[-.) :]*\s*([A-Z0-9-]{5,20})/i)).find(Boolean)||[])[1]||'');const lic=validLicence(licenceText);if(lic)r.license=lic;const address=c==='ESPAÑA'?'':numberedAddress(lines);if(address.length>=8&&address.length<=100&&/^[A-Za-zÀ-ÿ0-9,.'’ -]+$/.test(address))r.address=address;}const allDates=[...new Set([...text.matchAll(/\b\d{1,2}[.\\/-]\d{1,2}[.\\/-]\d{2,4}\b/g)].map(m=>parseDate(m[0])).filter(Boolean))];if(c==='ESPAÑA'){if(!r.birth&&allDates.length===3)r.birth=allDates[0];if(!r.issue&&allDates.length===3)r.issue=allDates[1];if(!r.expiry&&allDates.length===3)r.expiry=allDates[2];if(r.issue&&r.expiry&&r.issue===r.expiry)delete r.issue;}if(r.issue){const today=new Date().toISOString().slice(0,10);if(r.issue>=today)delete r.issue;}if(r.issue&&r.expiry&&(r.issue===r.expiry||r.expiry<r.issue))delete r.expiry;const compact=upper(text).replace(/\s+/g,'');const explicitDoc=labelled(lines,['DNI','NIE','PASAPORTE','DOCUMENTO']);const hasPermitField=c==='ESPAÑA'||!!numbered(lines,'5')||!!r.issue||!!r.expiry||/(?:^|\s)4\s*a(?:\s|[.):;-]|\d)/im.test(text);if(!hasPermitField){const doc=validLicence(explicitDoc)||(compact.match(/(?:[XYZ]\d{7}[A-Z]|\d{8}[A-Z])/i)||[])[0];if(doc)r.document=doc;}for(const k of Object.keys(r))if(!r[k])delete r[k];return r;}

function hideLegacyDetectedFields(){const scan=$('scan');if(!scan)return;scan.querySelectorAll('[data-legacy-scan],.scanLegacyFields').forEach(e=>e.remove());const heading=[...scan.querySelectorAll('.section')].find(e=>/Datos detectados/i.test(e.textContent||''));if(heading){let n=heading.nextElementSibling;while(n&&!(n.tagName==='BUTTON'&&/Aplicar al contrato/i.test(n.textContent||''))){const next=n.nextElementSibling;if(n.id!=='scanText'&&n.id!=='scanV4Result')n.remove();n=next;}}}
function resultBox(){let b=$('scanResult')||$('scanV4Result');if(b)return b;b=document.createElement('div');b.id='scanV4Result';b.className='notice';b.style.margin='10px 0';const btn=[...document.querySelectorAll('#scan button')].find(e=>/Aplicar al contrato/i.test(e.textContent||''));if(btn)btn.parentNode.insertBefore(b,btn);return b;}
function render(r){const b=resultBox();if(!b)return;if(!r||Object.keys(r).length===0){const raw=String($('scanRaw')?.textContent||'').trim();b.innerHTML='<b>La foto se procesó, pero no se pudieron estructurar los campos.</b><div class="muted">Texto leído por OCR para diagnóstico:</div>'+(raw?'<pre style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px">'+esc(raw)+'</pre>':'<div class="muted">El motor no devolvió texto. Revisa la conexión al cargar el idioma OCR.</div>');return;}const map=[['Nombre','name'],['Documento','document'],['Permiso','license'],['Nacimiento','birth'],['Expedición','issue'],['Caducidad','expiry'],['País','country'],['Domicilio','address']];b.innerHTML='<b>Datos detectados para revisar</b>'+map.filter(x=>r[x[1]]).map(([l,k])=>`<div style="display:grid;grid-template-columns:120px 1fr;gap:8px;padding:5px 0"><strong>${l}</strong><span>${esc(r[k])}</span></div>`).join('');}

async function getTesseractWorker(){
 if(ocrWorkerPromise)return ocrWorkerPromise;
 ocrWorkerPromise=(async()=>{
  if(!window.Tesseract){
   await new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    script.onload=resolve;script.onerror=()=>reject(new Error('No se pudo cargar Tesseract OCR'));
    document.head.appendChild(script);
   });
  }
  if(!window.Tesseract)throw new Error('El motor OCR web no está disponible');
  state('Preparando OCR en español… la primera carga puede tardar.');
  return await window.Tesseract.createWorker('eng',1,{logger:m=>{
   if(m&&m.status==='loading language traineddata')state('Descargando idioma OCR…');
   else if(m&&m.status==='recognizing text')state('Leyendo permiso… '+Math.round((m.progress||0)*100)+'%');
  }});
 })().catch(e=>{ocrWorkerPromise=null;throw e;});
 ocr=await ocrWorkerPromise;
 return ocr;
}

async function prepareLicenceImage(file){
 const bmp=await createImageBitmap(file);
 const sx=Math.round(bmp.width*0.10), sy=Math.round(bmp.height*0.18);
 const sw=Math.round(bmp.width*0.86), sh=Math.round(bmp.height*0.78);
 const scale=Math.min(2,Math.max(1.35,1800/Math.max(sw,sh)));
 const canvas=document.createElement('canvas');
 canvas.width=Math.round(sw*scale);canvas.height=Math.round(sh*scale);
 const ctx=canvas.getContext('2d');
 ctx.filter='grayscale(1) contrast(1.22)';
 ctx.drawImage(bmp,sx,sy,sw,sh,0,0,canvas.width,canvas.height);
 ctx.filter='none';
 return canvas;
}
async function recognizeIdentity(file,nativeText){
 let text=String(nativeText||'').trim();
 if(!text){
  const worker=await getTesseractWorker();
  await worker.setParameters({tessedit_pageseg_mode:'11',preserve_interword_spaces:'1'});
  const result=await worker.recognize(await prepareLicenceImage(file));
  text=String(result?.data?.text||'').trim();
 }
 if(!text)throw new Error('No se detectó texto legible');
 if($('scanText'))$('scanText').value=text;
 if($('scanRaw'))$('scanRaw').textContent=text;
 const items=linesFrom(text.split(/\\r?\\n/).map(line=>({text:line,score:1})));
 const parsed=parseIdentity(items);
 if(!Object.keys(parsed).length)throw new Error('El motor no pudo estructurar ningún campo del permiso');
 return parsed;
}
async function decodeQR(file){const bmp=await createImageBitmap(file);if('BarcodeDetector' in window){try{const d=new BarcodeDetector({formats:['qr_code']});const codes=await d.detect(bmp);if(codes&&codes[0]&&codes[0].rawValue)return codes[0].rawValue;}catch(e){}}if(!window.jsQR)await new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';s.onload=ok;s.onerror=no;document.head.appendChild(s);});const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;const ctx=c.getContext('2d');ctx.drawImage(bmp,0,0);const im=ctx.getImageData(0,0,c.width,c.height);const q=window.jsQR(im.data,im.width,im.height,{inversionAttempts:'attemptBoth'});return q&&q.data||'';}
function regFromQR(raw){const s=clean(raw);let m=s.match(/^LRV:([A-Z0-9-]{4,12})$/i);if(m)return upper(m[1]);try{const j=JSON.parse(s);if(j&&j.registration)return upper(j.registration);}catch(e){}m=s.match(/(?:registration|matricula|plate)=([A-Z0-9-]{4,12})/i);return m?upper(m[1]):'';}
async function recognizeVehicle(file){state('Leyendo QR del llavero…');const raw=await decodeQR(file);if(!raw)throw new Error('No se detectó ningún QR');const reg=regFromQR(raw);if(!reg)throw new Error('El QR no tiene un identificador de vehículo válido');const rows=await window.api('vehicles?select=registration,make,model,fuel_type,category,color&registration=eq.'+encodeURIComponent(reg)+'&limit=1');const v=rows&&rows[0];if(!v)throw new Error('No existe el vehículo '+reg+' en la flota');return{plate:v.registration,model:clean([v.make,v.model].filter(Boolean).join(' ')),fuel:v.fuel_type||'',group:v.category||'',color:v.color||''};}

function prepareWebCameraPicker(){
 if(window.Capacitor?.isNativePlatform?.())return;
 const input=$('scanFile'),button=$('scanChoose');
 if(!input||!button)return;
 const parent=input.parentElement;
 if(parent&&parent.dataset&&parent.dataset.webCameraPicker==='1')return;
 const wrapper=document.createElement('div');
 wrapper.dataset.webCameraPicker='1';
 wrapper.style.cssText='position:relative;width:100%;min-height:48px;';
 button.parentNode.insertBefore(wrapper,button);
 wrapper.appendChild(button);
 wrapper.appendChild(input);
 input.classList.remove('hidden');
 input.style.cssText='position:absolute;inset:0;width:100%;height:100%;opacity:0.01;z-index:10;display:block;cursor:pointer;';
 input.onchange=function(){selected(this);};
}
function showWaiting(){
 const box=resultBox();
 box.innerHTML='<b>Esperando captura</b><div class="muted" style="margin-top:5px">Los datos aparecerán después de procesar la fotografía.</div>';
}
function open(kind,who){
 scanKind=kind==='keys'?'keys':'identity';scanWho=who==='additional'?'additional':'main';lastResult=null;
 let scan=$('scan'),reservation=$('reservation');
 if(!scan)return false;
 scan.classList.remove('hidden');if(reservation)reservation.classList.add('hidden');
 const title=$('scanTitle');if(title)title.textContent=scanKind==='keys'?'Escanear llavero del vehículo':'Escanear documentación';
 const help=$('scanHelp');
 if(help)help.innerHTML=scanKind==='keys'?'Escanea el QR del llavero.':'<b>Campos del permiso:</b> 1 apellidos · 2 nombre · 3 nacimiento · 4a expedición · 4b caducidad · 5 número de permiso · 8 domicilio (si aparece).<br>El navegador usa OCR web. Revisa los datos antes de aplicarlos.';
 const input=$('scanFile'),button=$('scanChoose'),applyButton=$('scanApply'),saveButton=$('scanSave'),back=$('scanBack');
 if(input){input.onchange=function(){selected(this);};}
 if(button)button.onclick=choose;
 if(applyButton)applyButton.onclick=apply;
 if(saveButton&&base.upload)saveButton.onclick=()=>base.upload();
 if(back)back.onclick=()=>{if(scan)scan.classList.add('hidden');if(reservation)reservation.classList.remove('hidden');};
 prepareWebCameraPicker();showWaiting();
 state(window.Capacitor?.isNativePlatform?.()?'Escáner Android preparado.':'Escáner OCR web preparado.');
 if(scanKind==='identity'&&!window.Capacitor?.isNativePlatform?.())getTesseractWorker().catch(e=>console.warn('No se pudo precargar OCR',e));
 return true;
}
async function choose(){
 if(window.Capacitor?.isNativePlatform?.()){
  try{
   if(!window.LariosNativeScanner)throw new Error('No está disponible el escáner nativo de Android. Actualiza la APK.');
   state('Abriendo escáner nativo de Android…');
   const shot=await window.LariosNativeScanner.capture();
   const response=await fetch(shot.webPath);
   if(!response.ok)throw new Error('No se pudo abrir la fotografía local');
   const file=new File([await response.blob()],'documento.jpg',{type:'image/jpeg'});
   await selected({files:[file]},shot.text);
  }catch(e){
   lastResult=null;render(null);
   state(/cancel/i.test(e?.message||'')?'Captura cancelada.':(e?.message||'Error al abrir el escáner Android'));
  }
  return;
 }
 const i=$('scanFile');
 if(!i)return;
 i.value='';
 // iOS Safari blocks programmatic clicks on display:none file inputs.
 i.classList.remove('hidden');
 i.style.cssText+=';position:fixed;left:1px;top:1px;width:2px;height:2px;opacity:0.01;z-index:2147483647;';
 try{
  if(typeof i.showPicker==='function')i.showPicker();
  else i.click();
 }catch(e){
  try{i.click();}catch(err){state('No se pudo abrir la cámara o fototeca: '+(err&&err.message||err));}
 }
 window.setTimeout(()=>i.classList.add('hidden'),1200);
}
async function selected(input,nativeText){const file=input&&input.files&&input.files[0];if(!file)return;lastResult=null;const p=$('scanPreview');if(p){p.src=URL.createObjectURL(file);p.classList.remove('hidden');}hideLegacyDetectedFields();try{lastResult=scanKind==='keys'?await recognizeVehicle(file):await recognizeIdentity(file,nativeText);render(lastResult);state('Lectura completada. Revisa los datos antes de aplicarlos.');}catch(e){console.error('Scanner V4',e);render(null);state((e&&e.message?e.message:'No se pudo leer el documento')+'. No se ha modificado el contrato.');}}
function apply(){if(!lastResult){alert('No hay una lectura suficientemente fiable para aplicar.');return;}let n=0;if(scanKind==='keys'){n+=setField('vehicle_plate',lastResult.plate)?1:0;n+=setField('vehicle_model',lastResult.model)?1:0;n+=setField('fuel_type',lastResult.fuel)?1:0;n+=setField('vehicle_group',lastResult.group)?1:0;n+=setField('vehicle_color',lastResult.color)?1:0;}else if(scanWho==='additional'){n+=setField('additional_name',lastResult.name)?1:0;n+=setField('additional_driving_license',lastResult.license||lastResult.document)?1:0;n+=setField('additional_birth_date',lastResult.birth)?1:0;n+=setField('additional_license_issue',lastResult.issue)?1:0;n+=setField('additional_license_expiry',lastResult.expiry)?1:0;n+=setField('additional_license_issued_by',lastResult.country)?1:0;}else{n+=setField('customer_name',lastResult.name)?1:0;n+=setField('customer_document',lastResult.document)?1:0;n+=setField('driving_license',lastResult.license)?1:0;n+=setField('customer_birth_date',lastResult.birth)?1:0;n+=setField('license_issue',lastResult.issue)?1:0;n+=setField('license_expiry',lastResult.expiry)?1:0;n+=setField('license_issued_by',lastResult.country)?1:0;n+=setField('customer_nationality',nationalityFromCountry(lastResult.country))?1:0;n+=setField('customer_address',lastResult.address)?1:0;}if(window.LariosContractUX&&LariosContractUX.recalculate)LariosContractUX.recalculate();state(n+' campos aplicados.');base.close();}

window.LariosScanner={...base,open,choose,selected,apply};
console.log('Larios Scanner V4 loaded');
})();