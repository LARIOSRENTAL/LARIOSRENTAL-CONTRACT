(function(){
'use strict';
const $=id=>document.getElementById(id);
let mode='identity',who='main',lastFile=null,lastResult=null,engines={};
let scanRun=0, previewUrl=null, lastWebRead=null, webReadQueue=Promise.resolve(), engineScript;
function native(){return window.Capacitor?.isNativePlatform?.()===true}
function setFooter(){const f=document.querySelector('.foot');if(f)f.textContent='Larios Rental · V8.4 · '+(native()?'ESCÁNER NATIVO ML KIT':'Scanner V6 WEB · LLAVERO OCR');}
function state(msg){const e=$('scanState');if(e)e.textContent=msg||'';}
function clean(v){return String(v||'').replace(/\s+/g,' ').trim();}
function upper(v){return clean(v).toUpperCase();}
function esc(v){return String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function emit(id,v){if(!v)return false;const e=$(id);if(!e)return false;e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true;}
function scanShell(){const s=$('scan');if(!s)return null;s.innerHTML=`<div class="toolbar"><button class="back" type="button" id="scanBack">←</button><b id="scanTitle">Scanner web</b></div><div class="notice" style="border:2px solid #16a34a"><b id="scanEngine">SCANNER DE PERMISOS ACTIVO</b><div id="scanHelp" class="muted" style="margin-top:6px"></div></div><input id="scanFile" class="hidden" type="file" accept="image/*" capture="environment"><button id="scanChoose" type="button" class="primary" style="width:100%;margin-top:12px">Abrir cámara</button><img id="scanPreview" class="scanPreview hidden" alt="Vista previa"><p id="scanState" class="muted">Preparado.</p><div id="scanResult" class="notice" style="margin-top:12px"><b>Esperando captura</b></div><details id="scanDebug" style="margin-top:10px"><summary>Diagnóstico de lectura</summary><pre id="scanRaw" style="white-space:pre-wrap;font-size:11px"></pre></details><button id="scanSave" type="button" class="secondary" style="width:100%;margin-top:12px">Guardar foto privada</button><button id="scanApply" type="button" class="primary" style="width:100%;margin-top:12px">Aplicar al contrato</button>`;$('scanBack').onclick=close;$('scanChoose').onclick=choose;$('scanFile').onchange=function(){selected(this)};$('scanSave').onclick=upload;$('scanApply').onclick=apply;$('scanApply').disabled=true;return s;}
function open(kind,target){mode=kind==='keys'?'keys':'identity';who=target==='additional'?'additional':'main';resetScan();scanShell();const s=$('scan'),r=$('reservation');if(s)s.classList.remove('hidden');if(r)r.classList.add('hidden');$('scanTitle').textContent=mode==='keys'?'Escanear llavero del vehículo':'Escanear permiso de conducir';$('scanEngine').textContent=mode==='keys'?'OCR DE LLAVEROS ACTIVO':'SCANNER WEB DE PERMISOS ACTIVO';$('scanHelp').textContent=mode==='keys'?'Haz una foto nítida del llavero. El OCR leerá MATRÍCULA, MARCA, MODELO y FUEL/COMBUSTIBLE y contrastará la matrícula con la flota.':'Haz una foto frontal, cercana, recta y sin reflejos. Revisa el nombre, número del permiso, fechas y domicilio cuando figure. Pulsa Aplicar para copiar los datos detectados al contrato.';if(native()){$('scanEngine').textContent='ESCÁNER NATIVO ACTIVO';$('scanHelp').textContent='Lectura local en la tablet. Fotografía el documento sin reflejos y revisa los datos antes de aplicar.'}state(native()?'Escáner nativo preparado.':(mode==='keys'?'OCR de llaveros preparado.':'Scanner web de permisos preparado.'));}
function resetScan(){
 scanRun++;
 if(previewUrl)URL.revokeObjectURL?.(previewUrl);
 previewUrl=null;lastFile=null;lastResult=null;lastWebRead=null;
}
function close(){resetScan();const s=$('scan'),r=$('reservation');if(s)s.classList.add('hidden');if(r)r.classList.remove('hidden');}
async function choose(){if(native()){try{if(!window.LariosNativeScanner)throw Error('La lectura nativa no está disponible en esta APK.');state('Abriendo cámara nativa…');const shot=await window.LariosNativeScanner.capture();const response=await fetch(shot.webPath);if(!response.ok)throw Error('No se pudo abrir la fotografía local.');const file=new File([await response.blob()],'documento.jpg',{type:'image/jpeg'});await selected({files:[file]},shot.text)}catch(e){lastResult=null;showResult(null);state((e?.message||'Error de cámara')+'. El contrato no se ha modificado.')}return}const i=$('scanFile');if(i){i.value='';i.click();}}
function validDate(d,m,y){const x=new Date(Date.UTC(y,m-1,d));if(y<1900||y>2100||x.getUTCFullYear()!==y||x.getUTCMonth()!==m-1||x.getUTCDate()!==d)return'';return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;}
function dateFrom(v){const s=upper(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'');const iso=s.match(/\b(\d{4})-([01]\d)-([0-3]\d)\b/);if(iso)return validDate(Number(iso[3]),Number(iso[2]),Number(iso[1]));let m=s.match(/(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2,4})/);if(m){let y=Number(m[3]);if(y<100)y+=(y>35?1900:2000);return validDate(Number(m[1]),Number(m[2]),y);}const mm={ENE:1,JAN:1,FEB:2,MAR:3,ABR:4,APR:4,MAY:5,JUN:6,JUL:7,AGO:8,AUG:8,SEP:9,SEPT:9,OCT:10,NOV:11,DIC:12,DEC:12};m=s.match(/(\d{1,2})\s+([A-Z]{3,5})\s+(\d{2,4})/);if(m&&mm[m[2]]){let y=Number(m[3]);if(y<100)y+=(y>35?1900:2000);return validDate(Number(m[1]),mm[m[2]],y);}return'';}

function localISODate(date=new Date()){const x=new Date(date.getTime()-date.getTimezoneOffset()*60000);return x.toISOString().slice(0,10)}
function minimumAdultBirthDate(){const d=new Date();d.setFullYear(d.getFullYear()-18);return localISODate(d)}
function licenceDateCandidates(text){const out=new Set();for(const m of String(text||'').matchAll(/\b\d{1,2}[.\/-]\d{1,2}[.\/-](?:\d{2}|\d{4})\b/g)){const d=dateFrom(m[0]);if(d)out.add(d)}return [...out].sort()}
function goodName(v){let s=clean(v).replace(/\d+/g,' ').replace(/[^\p{L}' -]/gu,' ').replace(/\s+/g,' ').trim();if(s.length<2||s.length>60)return'';let words=s.split(/\s+/).filter(Boolean);if(words.length>4||words.some(w=>w.length>24)||!words.some(w=>w.length>=3)||words.every(w=>w===w.toLowerCase()))return'';if(/PERMISO|CONDUC|LICEN|FUHRER|FÜHRER|REINO|ESPANA|ESPAÑA|ARGENTINA|EUROP|FECHA|DATE|BIRTH|DOMICILIO|ADDRESS|SEGURIDAD|TRANSPORTE|RIJBEWIJS|BELGI|BELGIQUE|DRIVING|HEERLEN|GENK|MODEL|UNION|SUBJECT|CATEGOR|TITULAR|SIGNATURE|LICENCE|PERMIS|DOZVOLA|HRVATSKA/i.test(s))return'';const particles=/^(?:de|del|la|las|los|van|der|den|von|di|da|do|dos|ten|ter|te|le|du|st)$/i;while(words.length>1&&words[words.length-1]===words[words.length-1].toLowerCase()&&!particles.test(words[words.length-1]))words.pop();s=words.join(' ');return s.length>=2?s:'';}
function goodLicence(v){const tokens=upper(v).match(/[A-Z0-9][A-Z0-9.\/-]{4,}/g)||[];let raw=tokens.sort((a,b)=>b.length-a.length)[0]||upper(v).replace(/[^A-Z0-9.\/-]/g,'');if(/^(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}[./-]\d{1,2}[./-]\d{1,2})$/.test(raw))return '';const match=raw.match(/^([A-Z]{1,5})(.*)$/);if(match)raw=match[1]+match[2].replace(/O/g,'0').replace(/S/g,'5').replace(/G/g,'3');const compact=raw.replace(/[^A-Z0-9]/g,'');return compact.length>=5&&compact.length<=20&&/\d{4,}/.test(compact)?raw:'';}
function rawLines(items){return(items||[]).map(x=>({text:clean(x.text),score:Number(x.score||0)})).filter(x=>x.text)}function trustedLines(items){return rawLines(items).filter(x=>x.score>=0)}function joined(lines){return lines.map(x=>x.text).join('\n')}
function numberMarker(label,anchored=true){const escaped=String(label).replace(/a/i,'\\s*a').replace(/b/i,'\\s*b').replace(/c/i,'\\s*c');return new RegExp((anchored?'^\\s*':'(?:^|\\s)')+escaped+'(?=\\s|[.),:;-]|$)\\s*[.)]?\\s*[:;,\\-]?\\s*','i')}
function findNumbered(lines,label){
 const labels=['1','2','3','4a','4b','4c','5','7','8','9'];
 const stops=labels.filter(field=>field!==label).map(field=>field.length===1
  ?new RegExp('(?:^|\\s)'+field+'[.):](?=\\s|$)')
  :numberMarker(field,false));
 const marker=numberMarker(label),inline=numberMarker(label,false),values=[];
 function cut(text,hit){let end=text.length;for(const re of stops){const m=re.exec(text);if(m&&m.index>hit.index&&m.index<end)end=m.index}return clean(text.slice(hit.index+hit[0].length,end))}
 function acceptable(value){if(label==='3'){const d=dateFrom(value);return Boolean(d&&d<=minimumAdultBirthDate())}if(label==='4a'){const d=dateFrom(value);return Boolean(d&&d<=localISODate())}if(label==='4b')return Boolean(dateFrom(value));if(label==='5')return Boolean(goodLicence(value));if(label==='1'||label==='2')return Boolean(goodName(value));return Boolean(value)}
 for(let i=0;i<lines.length;i++){
  const line=lines[i].text,anchored=marker.exec(line),hit=anchored||inline.exec(line);
  if(!hit)continue;
  let value=cut(line,hit);
  const next=lines[i+1]?.text||'';
  if(anchored&&acceptable(value)&&next&&!labels.some(field=>numberMarker(field).test(next))){
   if((label==='1'||label==='2')&&/^\p{Lu}[\p{Lu} '’-]+$/u.test(next)&&goodName(next))value+=' '+next;
   if(label==='8'&&/[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(next))value+=' '+next;
  }
  if(value)values.push(value);
 }
 for(const value of values)if(acceptable(value))return value;
 return /^(?:3|4a|4b)$/i.test(label)?'':(values[0]||'')
}
function findInlineNumbered(lines,label){const marker=numberMarker(label,false);for(const line of lines){const hit=marker.exec(line.text);if(hit)return clean(line.text.slice(hit.index+hit[0].length))}return''}
function findLabel(lines,labels){for(let i=0;i<lines.length;i++){const line=upper(lines[i].text);for(const lab of labels){const L=upper(lab),p=line.indexOf(L);if(p>=0){const tail=clean(lines[i].text.slice(p+lab.length).replace(/^\s*[:#º°./-]+\s*/,''));if(tail)return tail;if(lines[i+1])return lines[i+1].text}}}return''}
function licenceAfterLabel(lines){for(let i=0;i<lines.length;i++){if(!/LICEN[CS](?:IA|E)/i.test(lines[i].text))continue;for(let j=i;j<lines.length&&j<=i+3;j++){const candidates=String(lines[j].text||'').match(/[A-Z0-9][A-Z0-9.\/-]{4,24}/gi)||[];for(const candidate of candidates){if(/LICEN[CS]|NACIONAL|CONDUCIR/i.test(candidate))continue;const value=goodLicence(candidate);if(value)return value}}}return''}
function countryFrom(text,allowBadge=true){
 const rawLines=String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const lines=rawLines.map(line=>line.toUpperCase());
 const firstField=lines.findIndex(line=>/^1\s*[.):]/.test(line));
 const headerLines=lines.slice(0,firstField<0?6:firstField);
 const header=headerLines.join(' ');
 if(/\bREINO\s+DE\s+ESPANA\b/.test(header))return 'ESPAÑA';
 if(/\bBUNDESREPUBLIK\b|\bGERMANY\b|\bFUHRERSCHEIN\b.*\bDEUTSCHLAND\b/.test(header))return 'ALEMANIA';
 if(/\bHRVATSKA\b|\bCROATIA\b|\bHRVATSKI\b/.test(header))return 'CROACIA';
 if(/\bBELGIE\b|\bBELGIEN\b|\bBELGIUM\b|\bBELGIQUE\b/.test(header))return 'BÉLGICA';
 if(/\bNEDERLAND\b|\bNETHERLANDS\b/.test(header))return 'PAÍSES BAJOS';
 if(/\bRZECZPOSPOLITA POLSKA\b|\bPRAWO JAZDY\b|\bPOLSKA\b|\bPOLAND\b/.test(header))return 'POLONIA';
 if(/\bU\s*K DRIVING LICEN[CS]E\b|\bUNITED KINGDOM\b/.test(header))return 'REINO UNIDO';
 if(/\bOSTERREICH\b|\bAUSTRIA\b/.test(header))return 'AUSTRIA';
 if(/\bREPUBLIQUE FRANCAISE\b/.test(header))return 'FRANCIA';
 if(/\bREPUBBLICA ITALIANA\b/.test(header))return 'ITALIA';
 const all=lines.join('\n');
 if(/\bSVERIGE\b/.test(header)||/\b4\s*C[.):]?\s*TRANSPORTSTYRELSEN\b/.test(all))return 'SUECIA';
 if(/\bPERMIS DE CONDUIRE\b/.test(header)&&/^4\s*A[.):]?[^\n]*\b[4A]\s*C[.):]?\s*GENK\b/m.test(all))return 'BÉLGICA';
 if(/\bTLAXCALA\b/.test(header)&&/\b(?:CURP|MEXICANA|VENCIMIENTO)\b/.test(all))return 'MÉXICO';
 if(/\bLICENCIA NACIONAL DE CONDUCIR\b|\bREPUBLICA ARGENTINA\b|\bBUENOS AIRES\b/.test(all))return 'ARGENTINA';
 if(/\b4C[.)]?\s*(?:DGT\b|DIRECCION GENERAL DE TRAFICO\b)/.test(all)||
    (/\bPERMISO\s+DE\s+CONDUCCION\b/.test(header)&&/^5\s*[.)]?\s*(?:\d{8}|[XYZ]\d{7})[ -]?[A-Z]\b/m.test(all)))return 'ESPAÑA';
 if(/\b4C[.)]?\s*DVLA\b/.test(all))return 'REINO UNIDO';
 if(/\b4C[.)]?\s*BH\s+MODLING\b/.test(all))return 'AUSTRIA';
 if(!allowBadge)return '';
 const codes={A:'AUSTRIA',B:'BÉLGICA',BG:'BULGARIA',CH:'SUIZA',CY:'CHIPRE',CZ:'REPÚBLICA CHECA',D:'ALEMANIA',DK:'DINAMARCA',E:'ESPAÑA',EST:'ESTONIA',F:'FRANCIA',FIN:'FINLANDIA',GR:'GRECIA',H:'HUNGRÍA',HR:'CROACIA',I:'ITALIA',IRL:'IRLANDA',L:'LUXEMBURGO',LT:'LITUANIA',LV:'LETONIA',M:'MALTA',N:'NORUEGA',NL:'PAÍSES BAJOS',P:'PORTUGAL',PL:'POLONIA',RO:'RUMANÍA',S:'SUECIA',SK:'ESLOVAQUIA',SLO:'ESLOVENIA',UK:'REINO UNIDO'};
 const badges=new Set(rawLines.slice(0,headerLines.length).filter(line=>/^[A-Z]{1,3}$/.test(line)&&codes[line]));
 if(badges.size!==1)return '';
 const [badge]=badges;
 // The EU model text is multilingual. An isolated A also needs a matching title.
 return badge==='A'&&!/\bFUHRERSCHEIN\b/.test(header)?'':codes[badge];
}
function parseIdentity(items,inferDates=true){const lines=trustedLines(items),text=joined(lines),result={},c=countryFrom(text);if(c)result.country=c;if(c==='ARGENTINA'){const sur=goodName(findLabel(lines,['APELLIDO / LAST NAME','APELLIDO','LAST NAME'])),given=goodName(findLabel(lines,['NOMBRE / FIRST NAME','NOMBRE','FIRST NAME']));if(sur&&given)result.name=`${given} ${sur}`;const lic=licenceAfterLabel(lines)||goodLicence(findLabel(lines,['N° LICENCIA / LICENSE N°','Nº LICENCIA','LICENSE N','LICENCIA']));if(lic)result.license=lic;result.birth=dateFrom(findLabel(lines,['FECHA DE NAC. / DATE OF BIRTH','FECHA DE NAC','DATE OF BIRTH']));result.issue=dateFrom(findLabel(lines,['OTORGAMIENTO / DATE OF ISSUE','OTORGAMIENTO','DATE OF ISSUE']));result.expiry=dateFrom(findLabel(lines,['VENCIMIENTO / EXPIRES','VENCIMIENTO','EXPIRES']));const ad=clean(findLabel(lines,['DOMICILIO / ADDRESS','DOMICILIO','ADDRESS']));if(ad.length>=5&&ad.length<=80)result.address=ad}else{const sur=goodName(findNumbered(lines,'1')),given=goodName(findNumbered(lines,'2')).replace(/^(?:MR|MRS|MS|MISS|DR)\s+/i,'');if(sur&&given)result.name=`${given} ${sur}`;result.birth=dateFrom(findNumbered(lines,'3'));result.issue=dateFrom(findNumbered(lines,'4a'));result.expiry=dateFrom(findNumbered(lines,'4b')||findInlineNumbered(lines,'4b'));const dates=licenceDateCandidates(text),adultDates=dates.filter(d=>d<=minimumAdultBirthDate());if(result.birth&&result.birth>minimumAdultBirthDate())result.birth='';if(inferDates&&!result.birth&&adultDates.length)result.birth=adultDates[0];const afterBirth=dates.filter(d=>!result.birth||d>result.birth);if(inferDates&&!result.issue){const past=afterBirth.filter(d=>d<=localISODate());if(past.length)result.issue=past[0]}/* Caducidad solo se rellena si se reconoce explícitamente el campo 4b. */const polishLicense=(text.match(/\b\d{5}\/\d{2}\/\d{5,8}\b/)||[])[0];const printedLicence=findNumbered(lines,'5');const ukLicence=c==='REINO UNIDO'&&upper(printedLicence).match(/\b[A-Z9]{5}\d{6}[A-Z9]{2}\d[A-Z0-9]{2}(?:\d{2})?\b/);const lic=ukLicence?ukLicence[0]:goodLicence(printedLicence);if(c==='POLONIA'&&polishLicense)result.license=polishLicense;else if(lic)result.license=lic;const ad=clean(findNumbered(lines,'8'));if(ad.length>=8&&ad.length<=100&&/^[\p{L}\d\s,.'/#-]+$/u.test(ad)&&!/RIJBEWIJS|PERMIS|FÜHRER|FUHRER|DRIVING|LICEN[CS]|EUROP|MODEL|UNION|TITULAR|CATEGOR|SIGNATURE|FECHA|BIRTH|HEERLEN|GENK/i.test(ad))result.address=ad}if(!result.name&&/DRIVING LICEN[CS]E|PERMIS DE CONDUIRE|F[ÜU]HRERSCHEIN|RIJBEWIJS|PRAWO JAZDY|VOZA.CKA DOZVOLA/i.test(text)){const candidates=[],bad=/FÜHRER|FUHRER|DRIVING|LICEN[CS]|PERMIS|RIJBEWIJS|VOZA|DOZVOLA|BUNDESREPUBLIK|DEUTSCHLAND|HRVATSKA|EUROPE|EUROP|MODEL|UNION|SUBJECT|CATEGOR|SIGNATURE|REPUBLIKA|DATE|BIRTH|FECHA/i;for(const line of lines){if(/\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}/.test(line.text))break;if(bad.test(line.text))continue;const tokens=line.text.match(/\p{Lu}[\p{L}'-]{2,}/gu)||[];if(!tokens.length)continue;const token=tokens.sort((a,b)=>b.length-a.length)[0];if(token.length>=3)candidates.push(token)}if(candidates.length>=2)result.name=candidates[1]+' '+candidates[0]}if(!result.license&&/DRIVING LICEN[CS]E|PERMIS DE CONDUIRE|F[ÜU]HRERSCHEIN|RIJBEWIJS/i.test(text)){const polish=(text.match(/\b\d{5}\/\d{2}\/\d{5,8}\b/)||[])[0],german=(text.match(/\b[A-Z]\d[A-Z0-9]{7,12}\b/i)||[])[0],n=polish||german||(text.match(/(?:^|\s)(\d{8,12})(?=\s|$)/m)||[])[1];if(n)result.license=goodLicence(n)}for(const k of Object.keys(result))if(!result[k])delete result[k];return result}
function coreCount(r){return['name','license','birth','issue','expiry','country'].filter(k=>r&&r[k]).length}
function showResult(r){const b=$('scanResult');if(!b)return;if(!r||!Object.keys(r).length){b.innerHTML='<b>Sin datos fiables</b><div class="muted" style="margin-top:5px">No se copiará nada al contrato.</div>';return}const map=[['Nombre','name'],['Documento','document'],['Permiso','license'],['Nacimiento','birth'],['Expedición','issue'],['Caducidad','expiry'],['País emisor','country'],['Domicilio','address'],['Matrícula','plate'],['Marca','make'],['Modelo','model'],['Combustible','fuel']];b.innerHTML='<b>Datos detectados para revisar</b>'+map.filter(([l,k])=>r[k]).map(([l,k])=>`<div style="display:grid;grid-template-columns:120px 1fr;gap:8px;padding:5px 0"><strong>${l}</strong><span>${esc(r[k])}</span></div>`).join('')}
function ocrAsset(file){
 return new URL('./vendor/tesseract-v5/'+file,window.location.href).href;
}
function loadScript(){
 if(window.Tesseract)return Promise.resolve();
 if(!engineScript){
  engineScript=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   script.src=ocrAsset('tesseract.min.js');
   const fail=()=>{
    clearTimeout(timer);
    script.remove();
    reject(new Error('No se pudo cargar el motor OCR local'));
   };
   const timer=setTimeout(fail,20000);
   script.onload=()=>{clearTimeout(timer);resolve()};
   script.onerror=fail;
   document.head.appendChild(script);
  }).catch(error=>{engineScript=null;throw error});
 }
 return engineScript;
}
function withOCRTimeout(promise,message,milliseconds=20000){
 let timer;
 return Promise.race([promise,new Promise((_,reject)=>{
  timer=setTimeout(()=>reject(new Error(message)),Math.max(0,milliseconds));
 })]).finally(()=>clearTimeout(timer));
}
const engineStarts=new Map();
async function getEngine(language='spa+eng'){
 if(engines[language])return engines[language];
 if(!engineStarts.has(language)){
  const loading=(async()=>{
   await loadScript();
   if(!window.Tesseract)throw new Error('El motor OCR no se cargó');
   const starting=window.Tesseract.createWorker(language,1,{
    workerPath:ocrAsset('worker.min.js'),
    corePath:ocrAsset(''),
    langPath:ocrAsset(''),
    workerBlobURL:false,
    errorHandler:()=>{}
   });
   try{
    engines[language]=await withOCRTimeout(starting,'El motor OCR local tardó demasiado en iniciarse');
    return engines[language];
   }catch(error){
    starting.then(worker=>worker.terminate()).catch(()=>{});
    throw error;
   }
  })().finally(()=>engineStarts.delete(language));
  engineStarts.set(language,loading);
 }
 return engineStarts.get(language);
}
async function openPermitImage(file){
 try{return await createImageBitmap(file)}catch{
  const url=URL.createObjectURL(file);
  try{const img=new Image();img.src=url;await img.decode();return img}
  finally{URL.revokeObjectURL(url)}
 }
}
function drawPermit(image,{left=0,width=1,top=0,height=1,contrast=false,zoom=1.3}={}){
 const sourceX=Math.round(image.width*left),sourceWidth=Math.round(image.width*width),sourceY=Math.round(image.height*top),sourceHeight=Math.round(image.height*height);
 const scale=Math.min(zoom,1800/Math.max(sourceWidth,sourceHeight));
 const canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(sourceWidth*scale));
 canvas.height=Math.max(1,Math.round(sourceHeight*scale));
 const context=canvas.getContext('2d',{alpha:false});
 context.fillStyle='#fff';
 context.fillRect(0,0,canvas.width,canvas.height);
 context.imageSmoothingQuality='high';
 context.drawImage(image,sourceX,sourceY,sourceWidth,sourceHeight,0,0,canvas.width,canvas.height);
 if(contrast){
  const pixels=context.getImageData(0,0,canvas.width,canvas.height);
  for(let i=0;i<pixels.data.length;i+=4){
   const gray=.299*pixels.data[i]+.587*pixels.data[i+1]+.114*pixels.data[i+2];
   pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=(gray-124)*1.5+128;
  }
  context.putImageData(pixels,0,0);
 }
 return canvas;
}
function readFrenchOpticalLine(text){
 const candidates=new Map();
 for(const line of String(text||'').toUpperCase().split(/\r?\n/)){
  const compact=line.replace(/[ \t]/g,'').replace(/DIFRA/g,'D1FRA');
  const match=compact.match(/D1FRA(\d{2}[A-Z]{2}\d{5})\d(\d{6})([A-Z]+<*)([0-9O])/);
  if(!match||match[0].length!==30)continue;
  const code=match[0].replace(/O$/,'0'),weights=[7,3,1];
  const check=[...code.slice(0,-1)].reduce((sum,char,index)=>sum+(char==='<'?0:parseInt(char,36))*weights[index%3],0);
  if(check%10!==Number(code.at(-1)))continue;
  const [,license,date,surname]=match;
  const expiry=validDate(Number(date.slice(4,6)),Number(date.slice(2,4)),2000+Number(date.slice(0,2)));
  if(expiry)candidates.set(license+expiry,{license,expiry,surname:surname.replace(/<+$/,'')});
 }
 return candidates.size===1?[...candidates.values()][0]:null;
}
function parseIdentityText(text,inferDates=true){
 return parseIdentity(String(text||'').split(/\r?\n/).map(line=>({text:line,score:1})),inferDates);
}
function isNewJerseyLicence(text){
 return /\bNEW\s+JERSEY\b/i.test(text)&&/\b(?:DRIVER\s+LICEN[CS]E|MVC|REAL\s+ID)\b/i.test(text);
}

function parseNewJerseyLicence(text){
 const originalLines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const lines=originalLines.map(line=>line.toUpperCase());
 const result={country:'ESTADOS UNIDOS'};
 const number=text.toUpperCase().match(/\b([A-Z]\d{4})[ \t]*(\d{5})[ \t]*(\d{5})(?!\d)/);
 if(number)result.license=number.slice(1).join('');
 const datePattern=String.raw`(\d[ \t]*\d)[-/.](\d{2})[-/.](\d{4})`;
 function readDate(match){
  return match?validDate(Number(match[2]),Number(match[1].replace(/\s/g,'')),Number(match[3])):'';
 }
 const dob=new RegExp(String.raw`\b(?:DOB|[DPC]O[PSB])[ \t.:]*`+datePattern);
 const issued=new RegExp(String.raw`\bI?SS[ \t.:]*`+datePattern);
 const expires=new RegExp(String.raw`\bEXP[ \t.:]*`+datePattern);
 const birth=readDate(lines.join('\n').match(dob));
 if(birth&&birth<=minimumAdultBirthDate())result.birth=birth;
 const issueLine=lines.find(line=>issued.test(line))||'';
 const issue=readDate(issueLine.match(issued));
 if(issue&&issue<=localISODate())result.issue=issue;
 const explicitExpiry=lines.findIndex(line=>expires.test(line));
 const pairedExpiry=new RegExp(String.raw`\b(?:EXP|EXE|P)[ \t.:]*`+datePattern);
 const expiry=explicitExpiry<0?readDate(issueLine.match(pairedExpiry)):readDate(lines[explicitExpiry].match(expires));
 if(expiry)result.expiry=expiry;

 const streetPattern=/^(\d+\s+[A-Z][A-Z .'-]*?\s(?:COURT|CT|STREET|ST|ROAD|RD|AVENUE|AVE|DRIVE|DR|LANE|LN|WAY|PLACE|PL)\b)/;
 const townPattern=/^([A-Z][A-Z .'-]+,\s*NJ\s+\d{5}(?:-\d{4})?)\b/;
 const addressLine=lines.findIndex(line=>streetPattern.test(line));
 const town=lines[addressLine+1]?.match(townPattern);
 if(addressLine>=0&&town)result.address=lines[addressLine].match(streetPattern)[1]+' '+town[1];
 const datesEnd=Math.max(explicitExpiry,lines.indexOf(issueLine),lines.findIndex(line=>dob.test(line)));
 const nameLines=originalLines.slice(datesEnd+1,datesEnd+4);
 const names=nameLines.map(line=>line.replace(/\s+[a-z](?=[\s:]*$)/,'').match(/^[A-Z][A-Z' -]{2,30}(?=\s*[-—~|]|\s*$)/)?.[0].trim()).filter(Boolean);
 if(datesEnd>=0&&names.length===2&&names.every(name=>goodName(name)))result.name=names[1]+' '+names[0];
 return result;
}

function isIllinoisLicence(text){
 return /\bILLINOIS\b/i.test(text)&&/\b(?:LICEN[CS]E|SECRETARY OF STATE|FEDERAL LIMITS APPLY)\b/i.test(text)||
  /\bSECRETARY OF STATE\b/i.test(text)&&/\bUSA\b/i.test(text)&&/\b[A-Z]\d{3}-\d{4}-\d{4}\b/.test(text);
}

function parseIllinoisLicence(text){
 const lines=text.toUpperCase().split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const result={country:'ESTADOS UNIDOS'};
 const number=text.toUpperCase().match(/\b([A-Z]\d{3})[ \t-]+(\d{4})[ \t-]+(\d{4})\b/);
 if(number)result.license=number.slice(1).join('-');
 const datePattern=/(\d{2})[/-](\d{2})[/-](\d{4})\b/;
 function labelledDate(label){
  const match=lines.join('\n').match(new RegExp(label.source+datePattern.source));
  return match?validDate(Number(match[2]),Number(match[1]),Number(match[3])):'';
 }
 const birth=labelledDate(/\b(?:DOB[ .:]*|3\s+(?:[A-Z0-9]{2,4}[ .:]+)?)/);
 const issue=labelledDate(/\b(?:ISS|[4A]A[ .:]*[IL1]SS)[ .:]*/);
 const expiry=labelledDate(/\b(?:EXP[ .:]*|4B[ .:]*(?:EXP[ .:]*)?)/);
 if(birth&&birth<=minimumAdultBirthDate())result.birth=birth;
 if(issue&&issue<=localISODate())result.issue=issue;
 if(expiry)result.expiry=expiry;

 const street=/^(?:[8F0O]\s+)?(\d+\s+[A-Z][A-Z .'-]*?\s(?:COURT|CT|STREET|ST|ROAD|RD|AVENUE|AVE|DRIVE|DR|LANE|LN|WAY|PLACE|PL)\b)/;
 const town=/^(?:[08][., ]+)?([A-Z][A-Z .'-]+,\s*IL\.?\s+\d{5}(?:-\d{4})?)\b/;
 const townIndex=lines.findIndex(line=>town.test(line));
 const streetLine=lines[townIndex-1]?.match(street);
 if(streetLine){
  result.address=streetLine[1]+' '+lines[townIndex].match(town)[1].replace(/\bIL\./,'IL');
  const given=lines[townIndex-2]?.match(/^(?:[20]\s+)?([A-Z][A-Z' -]{2,30})$/)?.[1];
  const surname=lines[townIndex-3]?.match(/^(?:[14E&+ .]+\s+)?([A-Z][A-Z' -]{2,44})$/)?.[1];
  if(goodName(given)&&goodName(surname))result.name=given+' '+surname;
 }
 return result;
}

function frenchGivenNames(readings,surname){
 const variants=new Set();
 for(const reading of readings){
  const lines=rawLines(reading.split(/\r?\n/).map(line=>({text:line,score:1})));
  const given=goodName(findNumbered(lines,'2'));
  if(!given)continue;
  const printed=goodName(findNumbered(lines,'1')).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
  if(printed===surname)return given;
  // Only compare labelled readings whose visible surname agrees with the checked optical line
  // apart from up to one stray character on either edge.
  const givenLine=lines.findIndex(line=>numberMarker('2',false).test(line.text));
  const nearby=givenLine<0?'':joined(lines.slice(Math.max(0,givenLine-2),givenLine));
  const tokens=nearby.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().match(/[A-Z]+/g)||[];
  if([printed,...tokens].some(token=>{
   const offset=token.indexOf(surname);
   return offset>=0&&offset<=1&&token.length-offset-surname.length<=1;
  }))variants.add(given);
 }
 const names=[...variants].map(value=>value.split(' '));
 if(names.length<2||names.some(words=>words.length!==names[0].length))return '';
 const agreed=[];
 for(let i=0;i<names[0].length;i++){
  const alternatives=[...new Set(names.map(words=>words[i]))].sort((a,b)=>a.length-b.length);
  const preferred=alternatives[0];
  const compatible=alternatives.every(word=>word===preferred||
   (preferred.length>=4&&word.length===preferred.length+1&&(word.startsWith(preferred)||word.endsWith(preferred))));
  if(!compatible)return '';
  agreed.push(preferred);
 }
 return agreed.join(' ');
}
function parseWebIdentity(text,optical=readFrenchOpticalLine(text)){
 if(isIllinoisLicence(text))return parseIllinoisLicence(text);
 if(isNewJerseyLicence(text))return parseNewJerseyLicence(text);
 if(optical){
  const fields=parseIdentityText(text,false);
  const given=frenchGivenNames([text],optical.surname);
  if(given)fields.name=given+' '+optical.surname;
  else delete fields.name;
  return {...fields,country:'FRANCIA',license:optical.license,expiry:optical.expiry};
 }
 const normalized=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 if(!/\bQUEBEC\b/i.test(normalized)||!/PERMIS\s+DE\s+CONDUIRE|[A-Z]\d{4}\s*-\s*\d{6}\s*-\s*\d{2}/i.test(normalized)){
  return parseIdentityText(text,false);
 }
 const result={country:'CANADÁ'};
 const licence=normalized.match(/\b([A-Z]\d{4})[ \t]*-[ \t]*(\d{6})[ \t]*-[ \t]*(\d{2})\b/i);
 if(licence)result.license=licence.slice(1).join('-').toUpperCase();
 const birthLabel=/\bDate de naissance\b/i;
 const birthIndex=text.search(birthLabel);
 const names=text.slice(0,birthIndex<0?0:birthIndex)
  .split(/\r?\n/).filter(line=>!/(?:Qu[eé]bec|Permis de conduire)/i.test(line))
  .slice(-7).map(line=>line.replace(/^\s*(?:[12][.):]?|[.,'’"“])\s*/,'').trim())
  .filter(line=>/^\p{Lu}{2}[\p{Lu} '’.-]*$/u.test(line)).map(goodName).filter(Boolean);
 if(names.length===2)result.name=names[1]+' '+names[0];
 function labelledDate(label){
  const hit=normalized.match(new RegExp('\\b(?:'+label+')\\b[^0-9\\n]{0,18}\\s*(\\d{4})\\s*[-./]\\s*(\\d{2})\\s*[-./]\\s*(\\d{2})','i'));
  return hit?validDate(Number(hit[3]),Number(hit[2]),Number(hit[1])):'';
 }
 const birth=labelledDate('date de naissance');
 const issue=labelledDate('[vy]alide le');
 const expiry=labelledDate('expire le');
 const [year,month,day]=birth.split('-');
 // The published Québec number format repeats the printed birth date as DDMMYY.
 const consistentBirth=!licence||!birth||licence[2]===day+month+year.slice(-2);
 if(birth&&consistentBirth&&birth<=minimumAdultBirthDate())result.birth=birth;
 if(issue&&issue<=localISODate()&&(!result.birth||issue>result.birth))result.issue=issue;
 if(expiry&&expiry>(result.issue||result.birth||''))result.expiry=expiry;
 const mailing=text.match(/\b\d{1,6}[ \t]+[\p{L}\d '’.,-]{4,70}\r?\n\s*(?:(?:APP\.?|APT\.?).+\r?\n\s*)?[\p{L} '’.,-]{2,60}\s*\(?QC\)?[ \t]+[A-Z]\d[A-Z][ \t]*\d[A-Z]\d\b/iu);
 if(mailing)result.address=clean(mailing[0]);
 return result;
}
const permitFields=['name','license','birth','issue','expiry'];
function hasPermitData(result){return [...permitFields,'address'].some(field=>result[field])}
function checkPermitDates(result){
 if(result.birth&&result.issue&&result.issue<=result.birth)delete result.issue;
 if(result.expiry&&result.expiry<=(result.issue||result.birth||''))delete result.expiry;
 const license=String(result.license||'').replace(/[^0-9]/g,'');
 if(/^[0-9./-]+$/.test(result.license||'')&&[result.birth,result.issue,result.expiry].some(date=>{
  if(!date)return false;
  const [year,month,day]=date.split('-');
  return [year+month+day,day+month+year,day+month+year.slice(-2)].includes(license);
 }))delete result.license;
 return result;
}
function completePermit(result){
 return permitFields.every(key=>result[key])&&(result.country!=='CANADÁ'||Boolean(result.address));
}
const permitScanBudget=7500;
const permitTimeoutMessage='La lectura superó el tiempo disponible';
async function webOCR(file,run,deadline){
 const remaining=()=>deadline-Date.now();
 const progress=message=>{if(run===scanRun)state(message)};
 const digest=window.crypto?.subtle&&await withOCRTimeout(file.arrayBuffer().then(buffer=>window.crypto.subtle.digest('SHA-256',buffer)),permitTimeoutMessage,remaining());
 const key=digest&&Array.from(new Uint8Array(digest)).join(',');
 if(key&&key===lastWebRead?.key)return lastWebRead.result;
 if(run!==scanRun)return null;
 if(remaining()<=0)throw new Error(permitTimeoutMessage);
 progress('Preparando el permiso…');
 const language='eng+spa';
 const opening=openPermitImage(file);
 let image,worker;
 try{
  [image,worker]=await withOCRTimeout(Promise.all([opening,getEngine(language)]),permitTimeoutMessage,remaining());
 }catch(error){
  opening.then(value=>value.close?.()).catch(()=>{});
  throw error;
 }
 const explicitIssuers=new Set(),opticalReadings=new Map(),readings=[];
 let stateLicence=null;
 let parsed={};
 let recognitionStopped=false;
 async function recognize(pageMode,canvas){
  try{
   if(remaining()<=0)throw new Error(permitTimeoutMessage);
   await withOCRTimeout(worker.setParameters({tessedit_pageseg_mode:pageMode,user_defined_dpi:'300'}),permitTimeoutMessage,remaining());
   if(remaining()<=0)throw new Error(permitTimeoutMessage);
   const reading=await withOCRTimeout(worker.recognize(canvas),permitTimeoutMessage,remaining());
   return String(reading?.data?.text||'').trim();
  }catch(error){
   delete engines[language];
   worker.terminate().catch(()=>{});
   if(!hasPermitData(parsed)&&!explicitIssuers.size&&!opticalReadings.size)throw error;
   recognitionStopped=true;
   return '';
  }
 }
 function mergeReading(reading){
  if(!reading)return;
  readings.push(reading);
  const optical=readFrenchOpticalLine(reading);
  if(optical)opticalReadings.set(optical.license+optical.expiry,optical);
  if(!stateLicence){
   stateLicence=isIllinoisLicence(reading)?parseIllinoisLicence:isNewJerseyLicence(reading)?parseNewJerseyLicence:null;
   if(stateLicence){parsed={};explicitIssuers.clear();opticalReadings.clear()}
  }
  const other=checkPermitDates(stateLicence?stateLicence(reading):parseWebIdentity(reading,optical));
  const explicit=['CANADÁ','ESTADOS UNIDOS'].includes(other.country)?other.country:countryFrom(reading,false);
  if(explicit)explicitIssuers.add(explicit);
  const country=opticalReadings.size===1?'FRANCIA':explicitIssuers.size===1?[...explicitIssuers][0]:'';
  let merged={...other,...parsed};
  if(country==='CANADÁ'&&parsed.country!=='CANADÁ')merged=other;
  const licenceScore=value=>{
   const compact=String(value||'').replace(/[^A-Z0-9]/gi,'').toUpperCase();
   return (/^[A-Z]{1,6}\d/.test(compact)?4:0)+(/^[A-Z]/.test(compact)?2:0)+Math.min(compact.length,20)/100;
  };
  if((country!=='CANADÁ'||other.country==='CANADÁ')&&licenceScore(other.license)>licenceScore(merged.license))merged.license=other.license;
  if(country)merged.country=country;
  else delete merged.country;
  if(opticalReadings.size===1){
   const verified=[...opticalReadings.values()][0];
   merged.license=verified.license;
   merged.expiry=verified.expiry;
   const given=frenchGivenNames(readings,verified.surname);
   if(given)merged.name=given+' '+verified.surname;
   else delete merged.name;
  }
  parsed=checkPermitDates(merged);
 }
 const reliableIssuer=()=>opticalReadings.size===1||explicitIssuers.size===1;
 const canRetry=()=>!recognitionStopped&&remaining()>300;
 const usefulResult=()=>hasPermitData(parsed)||reliableIssuer();
 const frenchOpticalHint=()=>!stateLicence&&readings.some(text=>/D[1I]FRA|<</i.test(text));
 try{
  if(run!==scanRun)return null;
  progress('Leyendo permiso…');
  const full=drawPermit(image);
  mergeReading(await recognize('3',full));
  if(run!==scanRun)return null;
  const frenchContrast=!stateLicence&&(frenchOpticalHint()||readings.some(text=>
   /ERMIS\s+DE\s+CON/i.test(text)&&/\bPR[ÉE]FET\b/i.test(text)));
  if(canRetry()&&(!completePermit(parsed)||!reliableIssuer())){
   progress('Verificando datos del permiso…');
   const retry=stateLicence===parseNewJerseyLicence?drawPermit(image,{left:.32,width:.6,top:.33,height:.36,contrast:true,zoom:2}):frenchContrast?drawPermit(image,{contrast:true}):full;
   mergeReading(await recognize(stateLicence===parseNewJerseyLicence||frenchContrast?'6':'11',retry));
  }
  if(run!==scanRun)return null;
  if(canRetry()&&(!completePermit(parsed)||!reliableIssuer())&&(usefulResult()||frenchOpticalHint())){
   const retry=stateLicence===parseNewJerseyLicence?drawPermit(image,{left:.35,width:.55,top:.34,height:.33,zoom:2}):frenchContrast?full:drawPermit(image,{contrast:true});
   mergeReading(await recognize(frenchContrast?'11':'6',retry));
  }
  if(run!==scanRun)return null;
  if(canRetry()&&(!parsed.license||!parsed.expiry)&&!opticalReadings.size&&frenchOpticalHint()){
   mergeReading(await recognize('11',drawPermit(image,{top:.55,height:.45,contrast:true})));
  }
  if(run!==scanRun)return null;
  // A single short token from the background cannot establish the issuer.
  if(!reliableIssuer()){
   delete parsed.country;
   if(!parsed.license)delete parsed.name;
  }
  const result={text:readings.join('\n\n'),parsed,confirmedIssuer:reliableIssuer()};
  if(key&&(hasPermitData(parsed)||result.confirmedIssuer))lastWebRead={key,result};
  return result;
 }finally{image.close?.()}
}

async function readIdentity(file,nativeText,run){
 let result;
 if(nativeText){
  const text=String(nativeText);
  result={text,parsed:parseIdentityText(text)};
 }else{
  const deadline=Date.now()+permitScanBudget;
  const pending=webReadQueue.then(()=>webOCR(file,run,deadline));
  webReadQueue=pending.catch(()=>{});
  result=await withOCRTimeout(pending,permitTimeoutMessage,permitScanBudget+250);
 }
 if(run!==scanRun||!result)return null;
 $('scanRaw').textContent=result.text;
 if(!hasPermitData(result.parsed)&&!result.confirmedIssuer){
  throw new Error('No se pudieron identificar campos del permiso. Prueba con una foto más cercana y sin reflejos');
 }
 return result.parsed;
}
function vehicleLines(text){return String(text||'').replace(/\r/g,'').split('\n').map(clean).filter(Boolean)}
function labelRegex(labels){return new RegExp('(?:'+labels.join('|')+')\\s*[:;=._-]*\\s*(.*)$','i')}
function vehicleValues(text,labels){const values=[],ls=vehicleLines(text),re=labelRegex(labels),any=/(?:MATR[IÍ1L]CULA|MATR.CULA|PLATE|REGISTRATION|MARCA|MAKE|BRAND|MODELO|MODEL|FUEL|FUE[L1I]|COMBUSTIBLE|CARBURANTE)/i;for(let i=0;i<ls.length;i++){const m=ls[i].match(re);if(!m)continue;let tail=clean(m[1]||'').replace(/^[:;=._-]+/,'').trim();if(tail)values.push(tail);else for(let j=i+1;j<ls.length&&j<=i+2;j++){const c=clean(ls[j]);if(c&&!any.test(c)&&c.length<=45){values.push(c);break}}}return[...new Set(values)]}
function normalizePlate(v){let s=upper(v).replace(/[^A-Z0-9]/g,'');s=s.replace(/^(?:MATRICULA|MATR1CULA|MATRLCULA)/,'');let m=s.match(/(\d{4})([A-Z0-9]{3})/);if(m)return m[1]+m[2].replace(/0/g,'O').replace(/1/g,'I');m=s.match(/([A-Z]{1,3})(\d{3,5})([A-Z]{0,3})/);return m?(m[1]+m[2]+m[3]):''}
function normalizeFuel(v){const s=upper(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'');if(/DIESEL|GASOIL/.test(s))return'DIESEL';if(/GASOLINA|UNLEADED|PETROL|\b95\b|\b98\b/.test(s))return'GASOLINA';if(/ELECTR|\bEV\b/.test(s))return'ELECTRICO';if(/HIBRID|HYBRID/.test(s))return'HIBRIDO';return''}
function cleanVehicleValue(v){return upper(v).replace(/^(?:MARCA|MAKE|BRAND|MODELO|MODEL)\s*[:;=._-]*/i,'').replace(/[:|].*$/,'').replace(/[^A-Z0-9ÁÉÍÓÚÜÑ .\/-]/g,'').replace(/[.]+$/,'').trim()}
function shortestClean(values){return values.map(cleanVehicleValue).filter(Boolean).sort((a,b)=>a.length-b.length)[0]||''}
function parseVehicleText(text){const plates=vehicleValues(text,['MATR[IÍ1L]CULA','MATR.CULA','PLATE','REGISTRATION']).map(normalizePlate).filter(Boolean),make=shortestClean(vehicleValues(text,['MARCA','MAKE','BRAND'])),model=shortestClean(vehicleValues(text,['MODELO','MODEL'])),fuels=vehicleValues(text,['FUEL','FUE[L1I]','COMBUSTIBLE','CARBURANTE']).map(normalizeFuel).filter(Boolean),result={};if(plates[0])result.plate=plates[0];if(make)result.make=make;if(model)result.model=model;if(fuels[0])result.fuel=fuels[0];return result}
function rawPlateCandidates(text){const labelled=vehicleValues(text,['MATR[IÍ1L]CULA','MATR.CULA','PLATE','REGISTRATION']),direct=upper(text).match(/\d{4}[\s._-]*[A-Z0-9]{3,4}/g)||[];return[...new Set([...labelled,...direct].map(v=>upper(v).replace(/[^A-Z0-9]/g,'')).filter(v=>v.length>=6&&v.length<=14))]}
function editDistance(a,b){const row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let previous=row[0];row[0]=i;for(let j=1;j<=b.length;j++){const saved=row[j];row[j]=Math.min(row[j]+1,row[j-1]+1,previous+(a[i-1]===b[j-1]?0:1));previous=saved}}return row[b.length]}
function bestFleetVehicle(rows,text,result){const candidates=[result.plate,...rawPlateCandidates(text)].filter(Boolean).map(x=>upper(x).replace(/[^A-Z0-9]/g,''));if(!candidates.length)return null;let best=null,bestDistance=99,ties=0;for(const vehicle of rows||[]){const registered=upper(vehicle.registration).replace(/[^A-Z0-9]/g,'');if(!registered)continue;const distance=Math.min(...candidates.map(candidate=>editDistance(candidate.slice(-8),registered)));if(distance<bestDistance){best=vehicle;bestDistance=distance;ties=1}else if(distance===bestDistance)ties++}return bestDistance<=3&&ties===1?best:null}
async function vehicleCanvas(file){const bmp=await createImageBitmap(file),sx=Math.round(bmp.width*.04),sy=Math.round(bmp.height*.08),sw=Math.round(bmp.width*.92),sh=Math.round(bmp.height*.84),scale=Math.min(4,3200/Math.max(sw,sh)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(sw*scale));canvas.height=Math.max(1,Math.round(sh*scale));const ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(bmp,sx,sy,sw,sh,0,0,canvas.width,canvas.height);const image=ctx.getImageData(0,0,canvas.width,canvas.height),data=image.data;for(let i=0;i<data.length;i+=4){const gray=.299*data[i]+.587*data[i+1]+.114*data[i+2],value=Math.max(0,Math.min(255,(gray-118)*1.45+128));data[i]=data[i+1]=data[i+2]=value}ctx.putImageData(image,0,0);return canvas}
async function readVehicle(file,nativeText){let text=nativeText||'';if(!text){const ocr=await getEngine(),image=await vehicleCanvas(file),reads=[];for(const pageMode of ['6','11','3']){state('Leyendo llavero… pasada '+(reads.length+1)+' de 3');await ocr.setParameters({tessedit_pageseg_mode:pageMode,preserve_interword_spaces:'1',user_defined_dpi:'300'});const r=await ocr.recognize(image),value=String(r?.data?.text||'').trim();if(value)reads.push(value)}text=reads.join('\n--- OTRA LECTURA ---\n');} $('scanRaw').textContent=text||'(sin texto)';if(!text)throw new Error('El OCR no detectó texto en el llavero');const result=parseVehicleText(text);try{const rows=await api('vehicles?select=registration,make,model,fuel_type&limit=500'),v=bestFleetVehicle(rows,text,result);if(v){result.plate=v.registration||result.plate;result.make=v.make||result.make;result.model=v.model||result.model;result.fuel=v.fuel_type||result.fuel}}catch(e){console.warn('No se pudo contrastar el llavero con la flota',e)}if(!result.plate||!result.make||!result.model||!result.fuel)throw new Error('No se reconocieron las cuatro etiquetas MATRÍCULA, MARCA, MODELO y FUEL');return result}
async function selected(input,nativeText){
 const file=input?.files?.[0];
 if(!file)return;
 const run=++scanRun;
 lastFile=file;
 lastResult=null;
 $('scanApply').disabled=true;
 if(previewUrl)URL.revokeObjectURL?.(previewUrl);
 previewUrl=URL.createObjectURL(file);
 const preview=$('scanPreview');
 preview.src=previewUrl;
 preview.classList.remove('hidden');
 $('scanResult').innerHTML='<b>Procesando fotografía…</b>';
 $('scanRaw').textContent='';
 state('Preparando fotografía…');
 try{
  if(native()&&!nativeText)throw Error('La cámara nativa debe aportar el texto leído localmente.');
  const result=mode==='keys'?await readVehicle(file,nativeText):await readIdentity(file,nativeText,run);
  if(run!==scanRun)return;
  lastResult=result;
  showResult(result);
  $('scanApply').disabled=false;
  state(mode==='identity'&&!native()&&!completePermit(result)
   ?'Lectura parcial. Revisa los datos detectados y completa los campos que falten.'
   :'Revisa los datos detectados antes de pulsar Aplicar.');
 }catch(error){
  if(run!==scanRun)return;
  showResult(null);
  state((error?.message||'No se pudo leer la fotografía').replace(/[.]+$/,'')+'. El contrato no se ha modificado.');
 }
}
function apply(){if(!lastResult){alert('No hay una lectura fiable para aplicar.');return}let n=0;if(mode==='keys'){n+=emit('vehicle_plate',lastResult.plate)?1:0;n+=emit('vehicle_model',clean([lastResult.make,lastResult.model].filter(Boolean).join(' ')))?1:0;n+=emit('fuel_type',lastResult.fuel)?1:0}else if(who==='additional'){n+=emit('additional_name',lastResult.name)?1:0;n+=emit('additional_driving_license',lastResult.license||lastResult.document)?1:0;n+=emit('additional_birth_date',lastResult.birth)?1:0;n+=emit('additional_license_issue',lastResult.issue)?1:0;n+=emit('additional_license_expiry',lastResult.expiry)?1:0;n+=emit('additional_license_issued_by',lastResult.country)?1:0}else{n+=emit('customer_name',lastResult.name)?1:0;const documentValue=lastResult.document||(lastResult.country!=='CANADÁ'&&!$('customer_document')?.value?lastResult.license:'');n+=emit('customer_document',documentValue)?1:0;n+=emit('driving_license',lastResult.license)?1:0;n+=emit('customer_birth_date',lastResult.birth)?1:0;n+=emit('license_issue',lastResult.issue)?1:0;n+=emit('license_expiry',lastResult.expiry)?1:0;n+=emit('license_issued_by',lastResult.country)?1:0;
 const group=upper($('vehicle_group')?.value).replace(/^GRUPO\s+/,'').replace(/[\s-]/g,'');
 if(!native()&&!['BICICLETA','EBIKE'].includes(group)&&!clean($('customer_nationality')?.value)){
  n+=emit('customer_nationality',lastResult.country)?1:0;
 }
 n+=emit('customer_address',lastResult.address)?1:0}window.LariosContractUX?.recalculate?.();state(n+' campos aplicados al contrato.');close()}
async function upload(){if(!lastFile){alert('Primero haz una foto.');return null}try{const ext=(lastFile.name?.split('.').pop()||'jpg').toLowerCase(),uid=crypto.randomUUID?crypto.randomUUID():String(Date.now()),path='mobile/'+new Date().toISOString().slice(0,10)+'/'+uid+'.'+ext,r=await fetch(cfg.supabaseUrl+'/storage/v1/object/documents/'+path,{method:'POST',headers:{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':lastFile.type||'image/jpeg','x-upsert':'false'},body:lastFile});if(!r.ok)throw new Error(await r.text());state('Foto guardada de forma privada.');return path}catch(e){alert('No se pudo guardar la imagen: '+e.message);return null}}
window.LariosScanner={open,close,choose,selected,apply,upload,__testParseIdentityText:parseIdentityText,__testParseWebIdentity:parseWebIdentity,__testParseVehicleText:parseVehicleText,__testBestFleetVehicle:bestFleetVehicle};setFooter();console.log('Scanner V6 WEB + llavero OCR robusto loaded');
})();
