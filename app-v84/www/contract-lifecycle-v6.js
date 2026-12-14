(function(){
'use strict';
const $=id=>document.getElementById(id);
const money=n=>(Number(n)||0).toFixed(2);
const number=v=>Number(String(v??0).replace(',','.'))||0;
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const extraDefinitions={
  additional_driver:{label:'Conductor adicional',daily:5,max:null},
  child_seat:{label:'Sillita',daily:6,max:40},carplay:{label:'CarPlay',daily:6,max:40},gps:{label:'GPS',daily:6,max:40},
  booster:{label:'Elevador',daily:5,max:25},gloves:{label:'Guantes',daily:5,max:25},bike_seat:{label:'Sillita bici',daily:5,max:25},phone_holder:{label:'Soporte móvil',daily:5,max:25}
};
let contracts=[],pricing=[],editingId=null,installed=false,extensionContract=null;
function headers(){return{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'}}
function readableError(text,fallback='No se pudo completar la operación'){try{const d=JSON.parse(String(text||''));return d.message||d.error||d.details||fallback}catch(_){return String(text||'').trim()||fallback}}
async function sessionFetch(url,options={},retry=true){const r=await fetch(url,options);if(retry&&(r.status===401||r.status===403)&&typeof window.refreshSession==='function'&&await window.refreshSession())return sessionFetch(url,{...options,headers:{...(options.headers||{}),Authorization:'Bearer '+token}},false);return r}
async function rpc(name,body={}){const r=await sessionFetch(cfg.supabaseUrl+'/rest/v1/rpc/'+name,{method:'POST',headers:headers(),body:JSON.stringify(body)});if(!r.ok)throw new Error(readableError(await r.text()));return r.json()}
async function rest(path,options={}){const r=await sessionFetch(cfg.supabaseUrl+'/rest/v1/'+path,{...options,headers:{...headers(),...(options.headers||{})}});if(!r.ok)throw new Error(readableError(await r.text()));return r.status===204?null:r.json()}
async function refreshData(){const [rows,rates]=await Promise.all([rpc('app_list_contracts'),rest('pricing?select=*&active=eq.true&order=category')]);contracts=Array.isArray(rows)?rows:[];pricing=Array.isArray(rates)?rates:[];return contracts}
async function refreshAgendaData(){const snapshot=window.LariosReservations?.getAgendaSnapshot?.();if(snapshot)contracts=[...(snapshot.deliveries||[]),...(snapshot.returns||[])];if(!Array.isArray(pricing)||pricing.length===0)pricing=await rest('pricing?select=*&active=eq.true&order=category');return contracts}
function contract(id){return contracts.find(x=>x.id===id)}
function categoryKey(group){const g=String(group||'').toUpperCase().replace(/^GRUPO\s+/,'');if(g==='50CC')return'50cc';if(g==='125CC')return'125cc';return['BICICLETA','E-BIKE'].includes(g)?g:(g?'Grupo '+g:'')}
function priceRow(group){return pricing.find(x=>String(x.category).toUpperCase()===categoryKey(group).toUpperCase())}
function baseRental(row,days){days=Math.max(1,Number(days)||1);if(!row)return 0;if(row.pricing_type==='daily_tiers'){const daily=days<=3?row.tier_1_3_daily:days<=7?row.tier_4_7_daily:row.tier_8_plus_daily;return number(daily)*days}if(days<=7)return number(row['day_'+days]);return number(row.day_7)+number(row.extra_day)*(days-7)}
function insurance(row,days,enabled,qty=1){if(!row||!enabled)return 0;return(number(row.insurance_first_day)+Math.max(0,days-1)*number(row.insurance_extra_day))*qty}
function young(days,enabled){return enabled?(days===1?15:days*10):0}
function datetime(date,time){if(!date)return null;const d=new Date(date+'T'+(time||'00:00')+':00');return isNaN(d)?null:d}
function extensionDaysBetween(start,end){return start&&end&&end>start?Math.max(1,Math.ceil(Math.max(0,end-start-3*3600000)/86400000)):1}
function isoDate(d){return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10)}
function isoTime(d){return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')}
function madridParts(value){const d=new Date(value);return{date:new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).format(d),time:new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hour12:false}).format(d)}}
function displayDate(v){const m=String(v||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?`${m[3]}/${m[2]}/${m[1]}`:String(v||'')}
function currentReturn(x){return x.return_at?madridParts(x.return_at):{date:x.return_date||'',time:x.return_time||''}}
function extrasFrom(x){if(Array.isArray(x.extras_detail))return x.extras_detail;const notes=String(x.accessories_notes||'');const out=[];for(const [key,d] of Object.entries(extraDefinitions)){if(!new RegExp(d.label,'i').test(notes))continue;const q=(notes.match(new RegExp(d.label+'\\s*x(\\d+)','i'))||[])[1];out.push({key,label:d.label,qty:Math.max(1,number(q)||1),daily:d.daily,max:d.max})}return out}
function extrasAt(x,days){return extrasFrom(x).reduce((sum,item)=>{const def=extraDefinitions[item.key];if(!def)return sum;return sum+Math.max(1,number(item.qty)||1)*Math.min(days*def.daily,def.max==null?Infinity:def.max)},0)}
function extensionCalculation(x,extraDays){
  const oldDays=Math.max(1,number(x.rental_days)||1),newDays=oldDays+Math.max(1,number(extraDays)||1),row=priceRow(x.vehicle_group),qty=['BICICLETA','E-BIKE'].includes(String(x.vehicle_group||'').toUpperCase())?Math.max(1,number(x.vehicle_quantity)||1):1;
  let oldRent=baseRental(row,oldDays)*qty,newRent=baseRental(row,newDays)*qty;
  if(x.tariff94){const markup=1+number(x.tariff_markup_percent||row?.season_94_markup||20)/100;oldRent*=markup;newRent*=markup}
  const baseDelta=Math.max(0,newRent-oldRent),discountPercent=Math.max(0,number(x.discount_percent)),discountDelta=baseDelta*discountPercent/100;
  const insuranceDelta=Math.max(0,insurance(row,newDays,!!x.full_insurance,qty)-insurance(row,oldDays,!!x.full_insurance,qty));
  const youngDelta=Math.max(0,young(newDays,!!x.young_driver)-young(oldDays,!!x.young_driver));
  const extrasDelta=Math.max(0,extrasAt(x,newDays)-extrasAt(x,oldDays));
  const amount=Math.max(0,baseDelta-discountDelta+insuranceDelta+youngDelta+extrasDelta);
  return{oldDays,newDays,baseDelta,discountDelta,insuranceDelta,youngDelta,extrasDelta,amount,total:number(x.total)+amount};
}
function ensureModal(){let el=$('lrLifecyclePage');if(el)return el;el=document.createElement('div');el.id='lrLifecyclePage';el.className='lrLifecyclePage hidden';document.body.appendChild(el);return el}
function closePage(){ensureModal().classList.add('hidden');ensureModal().innerHTML=''}
function showPage(title,body){const el=ensureModal();el.innerHTML=`<div class="lrLifecycleShell"><div class="lrLifecycleHead"><button type="button" onclick="LariosLifecycle.close()">←</button><h2>${escapeHtml(title)}</h2></div>${body}</div>`;el.classList.remove('hidden');el.scrollTop=0}
function paymentOptions(){return'<option value="">Seleccionar</option><option value="Pendiente de pago">Pendiente de pago</option><option value="Efectivo">Efectivo</option><option value="Tarjeta">Tarjeta</option><option value="Enlace Stripe">Enlace Stripe</option><option value="Transferencia">Transferencia</option>'}
async function openExtension(id){
  if(window.LariosAccess?.isAdmin?.()!==true)return alert('Solo los administradores pueden ampliar reservas.');
  if(!contracts.length)await refreshData();const x=contract(id);if(!x||x.status==='draft')return alert('Primero hay que generar el contrato.');extensionContract=x;
  const r=currentReturn(x),next=datetime(r.date,r.time)||new Date();next.setDate(next.getDate()+1);const calc=extensionCalculation(x,1);
  showPage('Ampliar reserva',`<form id="lrExtensionForm"><div class="lrPanel"><h3>Devolución actual</h3><div class="formGrid"><label>Fecha<input id="lrExtFromDate" type="date" value="${escapeHtml(r.date)}" readonly></label><label>Hora<input id="lrExtFromTime" type="time" value="${escapeHtml(r.time)}" readonly></label><label class="wide">Lugar<input id="lrExtFromLocation" value="${escapeHtml(x.return_location||'')}" readonly></label></div></div><div class="lrPanel"><h3>Ampliación</h3><div class="formGrid"><label>Días de ampliación<input id="lrExtDays" type="number" min="1" value="1"></label><label>Devolución ampliada<input id="lrExtDate" type="date" value="${isoDate(next)}"></label><label>Hora<input id="lrExtTime" type="time" value="${isoTime(next)}"></label><label class="wide">Lugar<input id="lrExtLocation" value="${escapeHtml(x.return_location||'')}"></label></div></div><div class="lrPanel"><h3>Precio ampliación</h3><div id="lrExtBreakdown" class="priceBox"></div><div class="formGrid"><label>Precio ampliación<input id="lrExtAmount" type="number" min="0" step="0.01" value="${money(calc.amount)}"></label><label>Precio total alquiler<input id="lrExtGrandTotal" type="number" step="0.01" value="${money(calc.total)}" readonly></label><label>Forma de pago *<select id="lrExtPayment">${paymentOptions()}</select></label><label>Comisión de la ampliación *<select id="lrExtCommission"><option value="">Seleccionar</option><option value="yes">Con comisión</option><option value="no">Sin comisión</option></select></label></div></div><div id="lrExtStatus" class="lrLifecycleStatus hidden" role="alert"></div><div class="lrLifecycleActions"><button type="button" class="secondary" onclick="LariosLifecycle.close()">Cancelar</button><button id="lrExtGenerate" type="button" class="primary">Generar contrato ampliado</button></div></form>`);
  const daysEl=$('lrExtDays'),dateEl=$('lrExtDate'),timeEl=$('lrExtTime'),amountEl=$('lrExtAmount');
  function render(resetAmount=true){const c=extensionCalculation(x,daysEl.value);if(resetAmount&&amountEl.dataset.manual!=='1')amountEl.value=money(c.amount);$('lrExtGrandTotal').value=money(number(x.total)+number(amountEl.value));$('lrExtBreakdown').innerHTML=`<div class="priceLine"><span>Diferencial tarifa</span><b>${money(c.baseDelta)} €</b></div><div class="priceLine"><span>Descuento sobre tarifa</span><b>-${money(c.discountDelta)} €</b></div><div class="priceLine"><span>Seguro</span><b>${money(c.insuranceDelta)} €</b></div><div class="priceLine"><span>Conductor joven</span><b>${money(c.youngDelta)} €</b></div><div class="priceLine"><span>Extras</span><b>${money(c.extrasDelta)} €</b></div>`}
  function fromDays(){const start=datetime(r.date,r.time);if(start){const d=new Date(start.getTime()+Math.max(1,number(daysEl.value))*86400000);dateEl.value=isoDate(d);timeEl.value=isoTime(d)}amountEl.dataset.manual='';render(true)}
  function fromReturn(){const start=datetime(r.date,r.time),end=datetime(dateEl.value,timeEl.value);if(start&&end&&end>start)daysEl.value=String(extensionDaysBetween(start,end));amountEl.dataset.manual='';render(true)}
  const generateBtn=$('lrExtGenerate');
  
  daysEl.addEventListener('input',fromDays);daysEl.addEventListener('change',fromDays);dateEl.addEventListener('change',fromReturn);timeEl.addEventListener('change',fromReturn);amountEl.addEventListener('input',()=>{amountEl.dataset.manual='1';render(false)});$('lrExtensionForm').addEventListener('submit',e=>e.preventDefault());render(true);extensionStatus('Listo para generar · AMPLIACIONES V6');
}
async function loadPdfLib(){if(window.PDFLib)return;await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='vendor/pdf-lib.min.js';s.onload=resolve;s.onerror=()=>reject(new Error('No se pudo cargar PDF-lib'));document.head.appendChild(s)})}
async function fetchContractPdf(x){if(!x.pdf_path)throw new Error('El contrato inicial no tiene un PDF guardado.');const urls=[cfg.supabaseUrl+'/storage/v1/object/authenticated/contracts/'+x.pdf_path,cfg.supabaseUrl+'/storage/v1/object/contracts/'+x.pdf_path];for(const url of urls){const r=await sessionFetch(url,{headers:headers()});if(r.ok)return r.arrayBuffer()}throw new Error('No se pudo recuperar el PDF inicial.')}
function drawRows(page,font,bold,title,rows){page.drawText(title,{x:50,y:785,size:19,font:bold,color:PDFLib.rgb(.08,.12,.18)});page.drawLine({start:{x:50,y:770},end:{x:545,y:770},thickness:2,color:PDFLib.rgb(.95,.65,.08)});let y=735;for(const [label,value] of rows){page.drawText(String(label),{x:55,y,size:10,font:bold,color:PDFLib.rgb(.15,.18,.22)});const text=String(value??'-'),lines=[];let current='';for(const word of text.split(/\s+/)){const candidate=(current+' '+word).trim();if(font.widthOfTextAtSize(candidate,10)>330&&current){lines.push(current);current=word}else current=candidate}if(current)lines.push(current);for(const line of lines){page.drawText(line,{x:210,y,size:10,font,color:PDFLib.rgb(.08,.1,.14)});y-=13}y-=13}}
async function appendedPdf(x,title,rows){await loadPdfLib();const doc=await PDFLib.PDFDocument.load(await fetchContractPdf(x)),font=await doc.embedFont(PDFLib.StandardFonts.Helvetica),bold=await doc.embedFont(PDFLib.StandardFonts.HelveticaBold),page=doc.addPage([595.28,841.89]);drawRows(page,font,bold,title,rows);return new Blob([await doc.save()],{type:'application/pdf'})}
async function uploadPdf(x,blob,kind){const suffix=new Date().toISOString().replace(/\D/g,'').slice(0,14),path=x.id+'/'+String(x.contract_number||'contrato').replace(/[^A-Za-z0-9_-]/g,'')+'-'+kind+'-'+suffix+'.pdf';const r=await sessionFetch(cfg.supabaseUrl+'/storage/v1/object/contracts/'+path,{method:'POST',headers:{...headers(),'Content-Type':'application/pdf','x-upsert':'false'},body:blob});if(!r.ok)throw new Error('No se pudo guardar el PDF actualizado: '+readableError(await r.text()));return path}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
async function emailContract(id){try{const r=await sessionFetch(cfg.supabaseUrl+'/functions/v1/send-contract',{method:'POST',headers:{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({contract_id:id})});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||'El PDF se guardó, pero no se pudo enviar el correo.')}catch(e){if(/Load failed|Failed to fetch|Network request failed|network connection was lost/i.test(String(e?.message||e))){console.warn('Safari no pudo leer la confirmación del envío; no se reintenta para evitar duplicados');return}throw e}}
function extensionStatus(message,error=false){const el=$('lrExtStatus');if(!el)return;el.textContent=message;el.classList.toggle('hidden',!message);el.classList.toggle('error',!!error)}
async function generateExtension(x,commissionIncluded){
  const btn=$('lrExtGenerate');if(!btn||btn.disabled)return;extensionStatus('');if(typeof commissionIncluded!=='boolean'){extensionStatus('Selecciona obligatoriamente si la ampliación genera comisión.',true);$('lrExtCommission').focus();return}const payment=$('lrExtPayment').value;if(!payment){extensionStatus('Selecciona una forma de pago para generar el contrato ampliado.',true);$('lrExtPayment').focus();return}
  const extraDays=Math.max(1,number($('lrExtDays').value)),auto=extensionCalculation(x,extraDays),amount=Math.max(0,number($('lrExtAmount').value)),data={extension_days:extraDays,previous_return_date:$('lrExtFromDate').value,previous_return_time:$('lrExtFromTime').value,previous_return_location:$('lrExtFromLocation').value,new_return_date:$('lrExtDate').value,new_return_time:$('lrExtTime').value,new_return_location:$('lrExtLocation').value,base_delta:auto.baseDelta,discount_delta:auto.discountDelta,insurance_delta:auto.insuranceDelta,young_driver_delta:auto.youngDelta,extras_delta:auto.extrasDelta,extension_total:amount,new_total:number(x.total)+amount,new_rental_days:auto.newDays,payment_method:payment,payment_pending:payment==='Pendiente de pago',commission_included:commissionIncluded};
  if(!data.new_return_date||!data.new_return_time||!data.new_return_location){extensionStatus('Completa la fecha, hora y lugar de la devolución ampliada.',true);return}const start=datetime(data.previous_return_date,data.previous_return_time),end=datetime(data.new_return_date,data.new_return_time);if(!start||!end||end<=start){extensionStatus('La devolución ampliada debe ser posterior a la devolución actual.',true);return}
  btn.disabled=true;btn.textContent='Preparando PDF…';extensionStatus('Preparando la página de ampliación…');try{const blob=await appendedPdf(x,'DATOS AMPLIACIÓN',[['Contrato',x.contract_number],['Días de ampliación',data.extension_days],['Devolución anterior',`${displayDate(data.previous_return_date)} ${data.previous_return_time} · ${data.previous_return_location}`],['Devolución ampliada',`${displayDate(data.new_return_date)} ${data.new_return_time} · ${data.new_return_location}`],['Precio ampliación',money(data.extension_total)+' EUR'],['Precio total alquiler',money(data.new_total)+' EUR'],['Comisión al colaborador',data.commission_included?'Con comisión':'Sin comisión'],['Forma de pago',data.payment_method]]);btn.textContent='Guardando…';extensionStatus('Guardando la ampliación y actualizando la agenda…');const path=await uploadPdf(x,blob,'ampliacion');await rpc('app_extend_contract',{p_contract_id:x.id,p_data:data,p_pdf_path:path});download(blob,String(x.contract_number)+'-ampliacion.pdf');btn.textContent='Enviando…';extensionStatus('PDF generado. Enviando al cliente…');let mailError='';try{await emailContract(x.id)}catch(e){mailError=e.message}closePage();try{await refreshAgenda()}catch(e){console.warn('La ampliación terminó; la agenda se actualizará en la próxima recarga',e)}alert(mailError?'Contrato ampliado generado. '+mailError:'Contrato ampliado, guardado y enviado correctamente.')}catch(e){const message=e?.message||String(e);extensionStatus('No se pudo generar la ampliación: '+message,true);alert('No se pudo generar la ampliación: '+message)}finally{btn.disabled=false;btn.textContent='Generar contrato ampliado'}
}
function startExtension(x,commissionIncluded){const btn=$('lrExtGenerate');if(!btn||btn.dataset.running==='1')return;btn.dataset.running='1';btn.textContent='Iniciando…';extensionStatus('Comprobando los datos de la ampliación…');Promise.resolve().then(()=>generateExtension(x,commissionIncluded)).catch(e=>{const message=e?.message||String(e);extensionStatus('No se pudo iniciar la ampliación: '+message,true);alert('No se pudo iniciar la ampliación: '+message)}).finally(()=>{if(btn){delete btn.dataset.running;if(!btn.disabled)btn.textContent='Generar contrato ampliado'}})}
async function generateExtensionById(id){return openExtension(id)}
async function openVehicleChange(id){
  if(window.LariosAccess?.isAdmin?.()!==true)return alert('Solo los administradores pueden cambiar el vehículo.');
  if(!contracts.length)await refreshData();const x=contract(id);if(!x||x.status==='draft')return alert('Primero hay que generar el contrato.');const now=new Date(),p=madridParts(now);
  showPage('Cambio de vehículo',`<form id="lrVehicleForm" onsubmit="return false"><div class="lrPanel"><h3>Vehículo sustituido</h3><div class="formGrid"><label>Vehículo actual<input value="${escapeHtml(x.vehicle_model||'')}" readonly></label><label>Matrícula actual<input value="${escapeHtml(x.vehicle_plate||'')}" readonly></label><label>Combustible vehículo cambiado<select id="lrOldFuel"><option value="">Seleccionar</option>${Array.from({length:9},(_,i)=>`<option>${i}/8</option>`).join('')}</select></label></div></div><div class="lrPanel"><h3>Nuevo vehículo</h3><div class="formGrid"><label>Marca<input id="lrNewMake"></label><label>Modelo<input id="lrNewModel"></label><label>Matrícula<input id="lrNewPlate"></label><label>Tipo combustible<select id="lrNewFuelType"><option value="">Seleccionar</option><option>GASOLINA</option><option>DIESEL</option><option>HIBRIDO</option><option>ELECTRICO</option><option>NINGUNO</option></select></label><label>Nivel combustible<select id="lrNewFuelLevel"><option value="">Seleccionar</option>${Array.from({length:9},(_,i)=>`<option>${i}/8</option>`).join('')}</select></label></div></div><div class="lrPanel"><h3>Datos del cambio</h3><div class="formGrid"><label>Fecha<input id="lrChangeDate" type="date" value="${p.date}"></label><label>Hora<input id="lrChangeTime" type="time" value="${p.time}"></label><label class="wide">Motivo del cambio<textarea id="lrChangeReason"></textarea></label></div></div><div class="lrLifecycleActions"><button type="button" class="secondary" onclick="LariosLifecycle.close()">Cancelar</button><button id="lrVehicleGenerate" type="button" class="primary">Generar cambio de vehículo</button></div></form>`);$('lrVehicleGenerate').onclick=()=>generateVehicleChange(x);
}
async function generateVehicleChange(x){
  const btn=$('lrVehicleGenerate'),data={old_vehicle_model:x.vehicle_model||'',old_vehicle_plate:x.vehicle_plate||'',old_vehicle_fuel:$('lrOldFuel').value,new_vehicle_make:$('lrNewMake').value.trim(),new_vehicle_model:$('lrNewModel').value.trim(),new_vehicle_plate:$('lrNewPlate').value.trim().toUpperCase().replace(/\s/g,''),new_vehicle_fuel_type:$('lrNewFuelType').value,new_vehicle_fuel_level:$('lrNewFuelLevel').value,change_date:$('lrChangeDate').value,change_time:$('lrChangeTime').value,reason:$('lrChangeReason').value.trim()};
  if(!data.new_vehicle_make||!data.new_vehicle_model||!data.new_vehicle_plate||!data.new_vehicle_fuel_type||!data.new_vehicle_fuel_level||!data.change_date||!data.change_time||!data.reason||!data.old_vehicle_fuel)return alert('Completa todos los datos del cambio de vehículo.');
  btn.disabled=true;btn.textContent='Generando…';try{
    const blob=await appendedPdf(x,'CAMBIO DE VEHÍCULO',[['Contrato',x.contract_number],['Vehículo sustituido',`${data.old_vehicle_model} · ${data.old_vehicle_plate}`],['Combustible vehículo sustituido',data.old_vehicle_fuel],['Nuevo vehículo',`${data.new_vehicle_make} ${data.new_vehicle_model}`],['Matrícula nueva',data.new_vehicle_plate],['Combustible nuevo',`${data.new_vehicle_fuel_type} · ${data.new_vehicle_fuel_level}`],['Fecha y hora del cambio',`${displayDate(data.change_date)} ${data.change_time}`],['Motivo',data.reason]]),path=await uploadPdf(x,blob,'cambio-vehiculo');
    await rpc('app_change_contract_vehicle',{p_contract_id:x.id,p_data:data,p_pdf_path:path});
    const warnings=[];
    try{download(blob,String(x.contract_number)+'-cambio-vehiculo.pdf')}catch(e){warnings.push('El PDF quedó guardado, pero no se descargó automáticamente.')}
    try{await emailContract(x.id)}catch(e){warnings.push(e.message)}
    closePage();
    try{await refreshAgenda()}catch(e){console.warn('El cambio terminó; la agenda se actualizará en la próxima recarga',e);warnings.push('Actualiza la agenda para ver el nuevo vehículo.')}
    alert(warnings.length?'Cambio de vehículo guardado correctamente. '+warnings.join(' '):'Cambio de vehículo guardado y enviado correctamente.');
  }catch(e){alert('No se pudo generar el cambio: '+e.message)}finally{btn.disabled=false;btn.textContent='Generar cambio de vehículo'}
}
function recordByNumber(text){const normalize=v=>String(v||'').trim().toUpperCase().replace(/^LR-/,'').replace(/^0+(?=\d)/,'');const normalized=normalize(text);return contracts.find(x=>normalize(x.contract_number)===normalized)}
function decorateAgenda(){
  const isAdmin=window.LariosAccess?.isAdmin?.()===true;
  document.querySelectorAll('.agendaItem.rich').forEach(card=>{const x=recordByNumber(card.querySelector('.agendaNumber')?.textContent);if(!x)return;card.dataset.lifecycle='1';const isReturn=/Devoluciones/i.test(card.closest('.agendaCol')?.querySelector('.agendaHead')?.textContent||'');
    if(!isAdmin){
      card.querySelectorAll('.agendaLifecycleActions').forEach(el=>el.remove());
      if(isReturn)card.querySelectorAll('button').forEach(el=>el.remove());
    }
    if(isReturn&&number(x.deposit)>0&&x.deposit_method!=='preauthorization'&&!card.querySelector('.lrDepositBadge')){const badge=document.createElement('div');badge.className='lrDepositBadge';badge.textContent=x.deposit_return_confirmed_at?'DEPÓSITO DEVUELTO · '+money(x.deposit)+' €':'⚠ DEPÓSITO PENDIENTE DE DEVOLUCIÓN · '+money(x.deposit)+' €';card.appendChild(badge)}
    const pendingBadge=card.querySelector('.lrPendingBadge');if(isReturn&&number(x.pending_payment_amount)>0){const label='PENDIENTE DE PAGO · '+money(x.pending_payment_amount)+' €';if(pendingBadge){if(pendingBadge.textContent!==label)pendingBadge.textContent=label}else{const badge=document.createElement('div');badge.className='lrPendingBadge';badge.textContent=label;card.appendChild(badge)}}else pendingBadge?.remove();
    const pay=x.app_payload&&typeof x.app_payload==='object'?x.app_payload:{},payStatus=x.payment_status||pay.payment_status||'',isWebPayment=/renthub_web|web_email/i.test(String(pay.source||''))||!!(pay.renthub_created_from_web||pay.source_booking_code||pay.renthub_original_web_code),paidBadge=card.querySelector('.lrStripePaidBadge'),stripePendingBadge=card.querySelector('.lrStripePendingBadge');if(payStatus==='paid'){stripePendingBadge?.remove();const amount=number(pay.web_original_price||pay.total||x.total||x.rental_total),label=(isWebPayment?'PAGADO WEB · ':'PAGADO · ')+money(amount)+' €';if(paidBadge){if(paidBadge.textContent!==label)paidBadge.textContent=label}else{const badge=document.createElement('div');badge.className='lrStripePaidBadge';badge.textContent=label;card.appendChild(badge)}}else if(payStatus==='pending'){paidBadge?.remove();const amount=number(pay.web_pending_payment||x.pending_payment_amount||pay.total||x.total||x.rental_total),label='PAGO PENDIENTE · '+money(amount)+' €';if(stripePendingBadge){if(stripePendingBadge.textContent!==label)stripePendingBadge.textContent=label}else{const badge=document.createElement('div');badge.className='lrStripePendingBadge';badge.textContent=label;card.appendChild(badge)}}else{paidBadge?.remove();stripePendingBadge?.remove()}
    if(isAdmin&&isReturn&&x.status!=='draft'&&x.status!=='returned'&&x.status!=='collected'){const nativeActions=card.querySelector('.agendaReturnModifyActions');const fallbackActions=card.querySelector('.agendaLifecycleActions');if(nativeActions){fallbackActions?.remove()}else if(!fallbackActions){const actions=document.createElement('div');actions.className='agendaLifecycleActions';actions.innerHTML=`<button type="button" onclick="LariosLifecycle.extend('${x.id}')">Ampliar reserva</button><button type="button" onclick="LariosLifecycle.changeVehicle('${x.id}')">Cambio de vehículo</button>`;card.appendChild(actions)}}
  })
}
async function refreshAgenda(){if(typeof changeAgendaDate==='function')await changeAgendaDate();setTimeout(decorateAgenda,120);void refreshAgendaData().catch(e=>console.warn('Actualización de agenda',e))}
const returningIds=new Set();
async function markReturned(id,depositConfirmed,fuelCharge=null,paymentConfirmed=false,returnDate=null,returnTime=null){
 if(returningIds.has(id))return;
 returningIds.add(id);
 const buttons=[...document.querySelectorAll('.agendaItem.rich button')].filter(b=>(b.getAttribute('onclick')||'').includes(id)&&/recogid|devolver/i.test(b.textContent||''));
 buttons.forEach(b=>{b.disabled=true;b.dataset.lrPendingReturn='1';b.textContent='Guardando...'});
 try{
  await rpc('app_mark_contract_returned_with_fuel_v2',{p_contract_id:id,p_deposit_confirmed:!!depositConfirmed,p_fuel_charge:fuelCharge,p_payment_confirmed:!!paymentConfirmed,p_return_date:returnDate,p_return_time:returnTime});
  closePage();
  // The server has now confirmed the return. Update button state immediately.
  buttons.forEach(b=>{b.textContent='Vehículo recogido';b.dataset.lrPendingReturn='';b.disabled=true});
  void refreshAgenda();
 }catch(e){
  buttons.forEach(b=>{b.disabled=false;b.textContent='Marcar como recogido';delete b.dataset.lrPendingReturn});
  alert('No se pudo marcar la recogida: '+e.message);
 }finally{returningIds.delete(id)}
}
function returnFuelChargeEstimate(x){
 const saved=x?.return_fuel_charge_amount??x?.app_payload?.return_fuel_charge_amount;
 const group=String(x?.vehicle_group||x?.category||'').toUpperCase().replace(/^GRUPO\s*/,'');
 const tank={A:100,B:100,C:100,D:100,F:100,J:100,K:100,G:120,I:120,L:120,H:140,Q:140,'50CC':8,'125CC':8,M1:8,M2:8}[group];
 if(!tank)return Math.max(0,number(saved));
 const eighths=v=>{const m=String(v||'').match(/^\s*([0-8])\s*\/\s*8\s*$/);return m?Number(m[1]):null};
 let out=eighths(x?.fuel_out||x?.delivery_fuel),inside=eighths(x?.fuel_in||x?.return_fuel);
 if(out===null||inside===null){
  const reason=String(x?.return_payment_reason||x?.app_payload?.return_payment_reason||x?.return_finance_alert||'');
  const m=reason.match(/COMBUSTIBLE\s+([0-8])\/8\s*\(ENTREGA\s+([0-8])\/8/i);
  if(m){inside=Number(m[1]);out=Number(m[2])}
 }
 const calculated=out!==null&&inside!==null&&inside<out?Math.round(((out-inside)*tank/8)*100)/100:0;
 return Math.max(0,Number(saved)||0,calculated);
}
function returnAmountDue(x){return Math.max(0,number(x?.return_payment_due??x?.app_payload?.return_payment_due),number(x?.pending_payment_amount??x?.app_payload?.pending_payment_amount),returnFuelChargeEstimate(x))}
function returnDateTimeParts(value){
 const d=new Date(value);if(!Number.isFinite(d.getTime()))return null;
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d);
 const o=Object.fromEntries(parts.map(p=>[p.type,p.value]));
 return {date:o.year+'-'+o.month+'-'+o.day,time:o.hour+':'+o.minute};
}
async function requestFuelChargeConfirmation(id,depositConfirmed){
 let x=contract(id);if(!x)return alert('No se encontró el contrato para confirmar el cobro.');
 // Agenda cards use a slim snapshot. Load the authoritative payload before deciding
 // whether a WhatsApp return message exists or which return timestamp it recorded.
 let payload=x.app_payload&&typeof x.app_payload==='object'?x.app_payload:{};
 if(!payload.return_source_message){
  try{
   const rows=await rest('contracts?select=id,app_payload,return_date,return_time&id=eq.'+encodeURIComponent(id));
   if(Array.isArray(rows)&&rows[0]){
    x={...x,...rows[0]};
    payload=x.app_payload&&typeof x.app_payload==='object'?x.app_payload:{};
   }
  }catch(e){console.warn('No se pudo recuperar el mensaje asociado a la devolución',e)}
 }
 const amount=returnAmountDue(x),buttonId=String(id).replace(/[^a-zA-Z0-9-]/g,'');
 const sourceAt=payload.return_source_message?returnDateTimeParts(payload.return_effective_at):null;
 const date=sourceAt?.date||String(x.return_date||payload.return_date||'').slice(0,10);
 const time=sourceAt?.time||String(x.return_time||payload.return_time||'').slice(0,5);
 const dateAttrs=sourceAt?' readonly':'',timeAttrs=sourceAt?' readonly':'';
 const timingNote=sourceAt?'Hora tomada del mensaje de WhatsApp y protegida frente a cambios manuales.':'No hay mensaje de WhatsApp asociado. Confirma o cambia la fecha y hora reales de devolución.';
 const html='<div class="lrFuelReturnConfirm"><b>CONFIRMAR COBRO · '+escapeHtml(x.contract_number||'')+'</b><p>'+timingNote+'</p><div class="formGrid"><label>Fecha de devolución<input id="lrReturnDate" type="date" value="'+escapeHtml(date)+'"'+dateAttrs+' required></label><label>Hora de devolución<input id="lrReturnTime" type="time" value="'+escapeHtml(time)+'"'+timeAttrs+' required></label></div><p>Confirma cuánto se ha cobrado. Puedes indicar 0 € si no se ha cobrado nada.</p><label>Importe cobrado (€)<input id="lrFuelChargeAmount" type="number" min="0" step="0.01" inputmode="decimal" value="'+amount.toFixed(2)+'"></label><div class="lrLifecycleActions"><button type="button" class="secondary" onclick="LariosLifecycle.close()">Cancelar</button><button type="button" class="lrAcceptFuel" id="lrFuelConfirm">Confirmar e indicar como recogido</button></div></div>';
 showPage('Confirmar devolución y cobro',html);
 $('lrFuelConfirm').onclick=()=>confirmFuelReturn(id,depositConfirmed);
}
async function confirmFuelReturn(id,depositConfirmed){
 const raw=String($('lrFuelChargeAmount')?.value??'').trim().replace(',','.');
 const amount=Number(raw),date=String($('lrReturnDate')?.value||''),time=String($('lrReturnTime')?.value||'');
 if(!raw||!Number.isFinite(amount)||amount<0){alert('Indica un importe válido. Escribe 0 € si no se ha cobrado nada.');return}
 if(!date||!time){alert('Selecciona la fecha y hora reales de devolución.');return}
 await markReturned(id,depositConfirmed,amount,true,date,time);
}
async function collected(id){if(window.LariosAccess?.isAdmin?.()!==true)return alert('Solo los administradores pueden gestionar la recogida del vehículo.');if(!contracts.length)await refreshData();const x=contract(id);if(!x)return alert('No se encontró el contrato de esta devolución. Actualiza la agenda e inténtalo de nuevo.');if(x.deposit_method==='preauthorization'&&window.LariosGuarantees){await window.LariosGuarantees.completeReturn(id);return}if(number(x.deposit)>0&&!x.deposit_return_confirmed_at){showPage('Confirmar devolución del depósito',`<div class="lrDepositConfirm"><b>DEPÓSITO · ${money(x.deposit)} €</b><p>Confirma que se ha gestionado la devolución de este depósito antes de marcar el vehículo como recogido.</p><div class="lrLifecycleActions"><button class="secondary" type="button" onclick="LariosLifecycle.close()">Cancelar</button><button class="lrAcceptDeposit" type="button" onclick="LariosLifecycle.confirmDeposit('${x.id}')">Aceptar y continuar</button></div></div>`);return}await requestFuelChargeConfirmation(id,false)}
function selectedExtrasUi(){let total=0;for(const key of Object.keys(extraDefinitions)){if(!$('v2_'+key)?.checked)continue;const qty=Math.max(1,number($('v2_'+key+'_qty')?.value)||1),price=number($('v2_'+key+'_price')?.value);total+=qty*price;const out=$('v2_'+key+'_total');if(out)out.textContent=money(qty*price).replace('.',',')+' €'}for(const n of [1,2]){const name=$('v2_custom'+n+'_name')?.value.trim(),qty=Math.max(1,number($('v2_custom'+n+'_qty')?.value)||1),price=number($('v2_custom'+n+'_price')?.value),value=name?qty*price:0;total+=value;const out=$('v2_custom'+n+'_total');if(out)out.textContent=money(value).replace('.',',')+' €'}return total}
function calculateTotal({rent=0,insuranceTotal=0,youngTotal=0,extrasTotal=0,parking=0,discountPercent=0}){const discount=number(rent)*Math.max(0,number(discountPercent))/100,total=Math.max(0,number(rent)-discount+number(insuranceTotal)+number(youngTotal)+number(extrasTotal)+number(parking));return{discount,total}}
function authoritativeTotal(){if(window.LariosWebBooking?.preservePrice())return;const rent=number($('rental_price')?.value),insuranceTotal=number($('insurance_total')?.value),youngTotal=$('young_driver')?.checked?number($('young_driver_amount')?.value):0,extrasTotal=selectedExtrasUi(),parking=['50CC','125CC','BICICLETA','E-BIKE'].includes(String($('vehicle_group')?.value||'').toUpperCase())?0:(/aeropuerto|airport|easy\s*parking/i.test($('return_location')?.value||'')?15:0),result=calculateTotal({rent,insuranceTotal,youngTotal,extrasTotal,parking,discountPercent:$('discount_percent')?.value});if($('contract_total'))$('contract_total').value=money(result.total);const box=$('priceBreakdown');if(box){const html=`<div class="priceLine"><span>Alquiler</span><b>${money(rent)} €</b></div><div class="priceLine"><span>Seguro</span><b>${money(insuranceTotal)} €</b></div><div class="priceLine"><span>Conductor &lt;25</span><b>${money(youngTotal)} €</b></div><div class="priceLine"><span>Extras</span><b>${money(extrasTotal)} €</b></div><div class="priceLine"><span>Easy Parking</span><b>${money(parking)} €</b></div><div class="priceLine"><span>Descuento (solo alquiler)</span><b>-${money(result.discount)} €</b></div><div class="priceLine priceTotal"><span>Total</span><b>${money(result.total)} €</b></div>`;if(box.innerHTML!==html)box.innerHTML=html}return result.total}
function hydrateFinancials(x){if(!x||x.status!=='draft')return;for(const [id,key] of [['rental_price','rental_price'],['insurance_total','insurance_total'],['franchise','franchise'],['young_driver_amount','young_driver_amount']]){const el=$(id);if(el&&x[key]!=null){const explicit=x[key+'_manual']===true;if(['rental_price','insurance_total'].includes(key)&&number(x[key])===0&&!explicit){delete el.dataset.manualPrice}else{el.value=money(x[key]);el.dataset.manualPrice='1'}}}for(const [id,key] of [['discount_percent','discount_percent'],['deposit','deposit']])if($(id)&&x[key]!=null)$(id).value=x[key];if($('young_driver'))$('young_driver').checked=!!x.young_driver;for(const item of Array.isArray(x.extras_detail)?x.extras_detail:[]){if(item.key?.startsWith('custom')){const n=item.key.replace('custom','');if($('v2_custom'+n+'_name'))$('v2_custom'+n+'_name').value=item.label||'';if($('v2_custom'+n+'_qty'))$('v2_custom'+n+'_qty').value=item.qty||1;if($('v2_custom'+n+'_price'))$('v2_custom'+n+'_price').value=money(item.unit);continue}if($('v2_'+item.key))$('v2_'+item.key).checked=true;if($('v2_'+item.key+'_qty'))$('v2_'+item.key+'_qty').value=item.qty||1;if($('v2_'+item.key+'_price')){$('v2_'+item.key+'_price').value=money(item.unit);$('v2_'+item.key+'_price').dataset.manualPrice=item.manual?'1':''}}if(window.LariosAutoPricing)window.LariosAutoPricing.recalculate(false);else authoritativeTotal()}
function patchPrices(){if(window.LariosWebBooking?.preservePrice())return;
  const form=$('reservationForm');if(!form)return;
  for(const id of ['rental_price','insurance_total','franchise','young_driver_amount']){
    const el=$(id);if(!el)continue;el.readOnly=false;el.removeAttribute('readonly');el.disabled=false;el.removeAttribute('disabled');
    if(el.dataset.lifecyclePrice!=='1'){el.dataset.lifecyclePrice='1';el.addEventListener('input',()=>{el.dataset.manualPrice='1';setTimeout(authoritativeTotal,0)})}
  }
  const days=Math.max(1,number($('rental_days')?.value)||1);
  for(const [key,d] of Object.entries(extraDefinitions)){
    const price=$('v2_'+key+'_price');if(!price)continue;
    if(price.dataset.lifecyclePrice!=='1'){price.dataset.lifecyclePrice='1';price.addEventListener('input',()=>{price.dataset.manualPrice='1';setTimeout(authoritativeTotal,0)})}
    if(price.dataset.manualPrice!=='1')price.value=money(Math.min(days*d.daily,d.max==null?Infinity:d.max));
  }
  if(form.dataset.lifecycleTotals!=='1'){
    form.dataset.lifecycleTotals='1';
    form.addEventListener('input',e=>{
      const id=String(e.target?.id||'');
      const relevant=['rental_price','insurance_total','franchise','young_driver_amount','discount_percent','rental_days','vehicle_quantity','return_location'].includes(id)||/^v2_/.test(id)||/^fx_/.test(id)||/^extra_/.test(id);
      if(!relevant)return;
      if(e.target?.id==='discount_percent'){e.stopImmediatePropagation();authoritativeTotal();return}
      setTimeout(()=>{patchPrices();authoritativeTotal()},0);
    },true);
    form.addEventListener('change',e=>{
      if(['vehicle_group','rental_days','vehicle_quantity','tariff94','full_insurance','customer_birth_date','pickup_date'].includes(e.target?.id)){
        const reset={vehicle_group:['rental_price','insurance_total','franchise','young_driver_amount'],rental_days:['rental_price','insurance_total','young_driver_amount'],vehicle_quantity:['rental_price','insurance_total'],tariff94:['rental_price'],full_insurance:['insurance_total','franchise'],customer_birth_date:['young_driver_amount'],pickup_date:['young_driver_amount']}[e.target.id]||[];
        reset.forEach(id=>{if($(id))delete $(id).dataset.manualPrice});
        if(e.target.id==='rental_days')Object.keys(extraDefinitions).forEach(k=>{if($('v2_'+k+'_price'))delete $('v2_'+k+'_price').dataset.manualPrice});
        setTimeout(()=>{patchPrices();authoritativeTotal()},20);
      }else setTimeout(authoritativeTotal,0);
    },true);
  }
  authoritativeTotal();
}
function install(){
  if(installed||!window.LariosReservations)return;
  installed=true;
  let agendaRefresh=null,lastAgendaRefresh=0,agendaTimer=0;
  const ensureAgenda=async(force=false)=>{
    if(agendaRefresh)return agendaRefresh;
    if(!force&&Date.now()-lastAgendaRefresh<1200){decorateAgenda();return}
    lastAgendaRefresh=Date.now();
    agendaRefresh=refreshAgendaData()
      .then(()=>{decorateAgenda();window.dispatchEvent(new CustomEvent('larios:agenda-controls-ready'))})
      .catch(e=>console.warn('Agenda lifecycle',e))
      .finally(()=>{agendaRefresh=null});
    return agendaRefresh
  };
  const scheduleAgenda=(force=false)=>{
    if(agendaTimer)return;
    agendaTimer=setTimeout(()=>{agendaTimer=0;ensureAgenda(force)},40)
  };
  let priceTimer=0;
  const schedulePrices=()=>{if(window.LariosTypingPerformance?.active?.()||priceTimer)return;priceTimer=setTimeout(()=>{priceTimer=0;if(!window.LariosTypingPerformance?.active?.()&&!$('reservation')?.classList.contains('hidden'))patchPrices()},80)};
  const reservation=$('reservation'),form=$('reservationForm'),agenda=$('agenda');

  // LariosReservations is intentionally read-only. Do not monkey-patch its methods.
  // Use the existing reservation-opened event to hydrate lifecycle pricing.
  document.addEventListener('larios:reservation-opened',e=>{
    const x=e?.detail?.record||contract(e?.detail?.id);
    editingId=e?.detail?.id||x?.id||editingId;
    setTimeout(()=>{patchPrices();if(x)hydrateFinancials(x)},120);
  });
  document.addEventListener('larios:typing-idle',schedulePrices);

  if(reservation)new MutationObserver(schedulePrices).observe(reservation,{attributes:true,attributeFilter:['class']});
  if(form)new MutationObserver(records=>{
    if(records.some(r=>Array.from(r.addedNodes).some(n=>n.nodeType===1&&(n.matches?.('input,select')||n.querySelector?.('#rental_price,#v2_additional_driver')))))schedulePrices()
  }).observe(form,{childList:true,subtree:true});

  if(agenda){
    // Intercept return collection for admins so deposit/preauthorization handling
    // continues to use the lifecycle flow without replacing LariosReservations.collected.
    agenda.addEventListener('click',e=>{
      const btn=e.target?.closest?.('button');
      const card=btn?.closest?.('.agendaItem.rich');
      const isReturn=card&&/Devoluciones/i.test(card.closest('.agendaCol')?.querySelector('.agendaHead')?.textContent||'');
      if(!btn||!isReturn)return;
      const onclick=btn.getAttribute('onclick')||'';
      if(/LariosReservations\.collected\(/.test(onclick)){
        e.preventDefault();e.stopImmediatePropagation();
        if(window.LariosAccess?.isAdmin?.()!==true)return;
        const direct=onclick.match(/LariosReservations\.collected\(['\"]([0-9a-f-]{36})['\"]\)/i);
        const x=direct?null:recordByNumber(card.querySelector('.agendaNumber')?.textContent);
        const id=direct?.[1]||x?.id;
        if(id)Promise.resolve(collected(id)).catch(err=>alert(err?.message||String(err)));
        else alert('No se encontró el contrato de esta devolución. Actualiza la agenda e inténtalo de nuevo.');
        return;
      }
      const modify=onclick.match(/LariosLifecycle\.(extend|changeVehicle)\(['"]([0-9a-f-]{36})['"]\)/i);
      if(modify){
        e.preventDefault();e.stopImmediatePropagation();
        if(window.LariosAccess?.isAdmin?.()!==true)return;
        const action=modify[1]==='extend'?'extend':'changeVehicle';
        const handler=window.LariosLifecycle?.[action];
        if(typeof handler!=='function'){alert('No está disponible la acción de '+(action==='extend'?'ampliar reserva':'cambiar vehículo')+'. Recarga la agenda e inténtalo de nuevo.');return}
        Promise.resolve(handler(modify[2])).catch(err=>alert(err?.message||String(err)));
      }
    },true);
    new MutationObserver(records=>{
      if(records.some(r=>Array.from(r.addedNodes).some(n=>n.nodeType===1&&(n.matches?.('.agendaItem.rich')||n.querySelector?.('.agendaItem.rich')))))scheduleAgenda(true)
    }).observe(agenda,{childList:true,subtree:true});
  }

  window.addEventListener('larios:access-ready',()=>scheduleAgenda(true));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)scheduleAgenda(true)});
  window.addEventListener('focus',()=>scheduleAgenda(true));
  [0,300,900,1800,4000].forEach(ms=>setTimeout(()=>scheduleAgenda(true),ms));
}
function css(){const s=document.createElement('style');s.textContent='.agendaLifecycleActions{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:8px}.agendaLifecycleActions button{display:block!important;width:100%!important;background:#fff!important;color:#166534!important;border:1px solid #86b99b!important}.agendaReturnCollectedAction,.agendaReturnCollectedActions button{color:#b91c1c!important;border-color:#fecaca!important;background:#fff!important}.lrDepositBadge,.lrPendingBadge,.lrStripePaidBadge,.lrStripePendingBadge{padding:10px;margin:8px 0;border-radius:9px;font-weight:900;text-align:center}.lrDepositBadge{background:#fef08a;color:#713f12;border:1px solid #eab308}.lrReturnPaymentBadge{padding:10px;margin:8px 0;border-radius:9px;font-weight:900;text-align:center;background:#ffedd5;color:#9a3412;border:1px solid #f97316}.lrPendingBadge{background:#fed7aa;color:#9a3412;border:1px solid #f97316}.lrStripePaidBadge{background:#dcfce7;color:#166534;border:1px solid #22c55e}.lrStripePendingBadge{background:#dbeafe;color:#1e40af;border:1px solid #60a5fa}.lrLifecyclePage{position:fixed;inset:0;z-index:100000;background:#f4f6f8;overflow:auto;padding:env(safe-area-inset-top) 14px 30px}.lrLifecyclePage.hidden{display:none}.lrLifecycleShell{max-width:900px;margin:auto;background:#fff;min-height:100%;padding:18px}.lrLifecycleHead{display:flex;align-items:center;gap:12px;border-bottom:1px solid #e5e7eb;margin-bottom:15px}.lrLifecycleHead button{border:0;border-radius:9px;padding:10px 14px;font-size:20px}.lrPanel{padding:14px 0;border-bottom:1px solid #e5e7eb}.lrPanel h3{margin:0 0 12px}.lrLifecycleActions{display:flex;gap:10px;margin-top:18px}.lrLifecycleActions button{flex:1;padding:13px;border-radius:10px;font-weight:800}.lrDepositConfirm{max-width:600px;margin:60px auto;padding:25px;background:#fef9c3;border:2px solid #eab308;border-radius:16px}.lrDepositConfirm>b{display:block;font-size:24px;color:#713f12}.lrAcceptDeposit{background:#ca8a04;color:#fff;border:0}.lrFuelReturnConfirm{max-width:600px;margin:60px auto;padding:25px;background:#fff7ed;border:2px solid #f97316;border-radius:16px}.lrFuelReturnConfirm>b{display:block;font-size:24px;color:#9a3412}.lrAcceptFuel{background:#166534;color:#fff;border:0}@media(max-width:600px){.agendaLifecycleActions,.lrLifecycleActions{grid-template-columns:1fr;flex-direction:column}.lrLifecycleShell{padding:12px}}';document.head.appendChild(s)}
function statusCss(){const s=document.createElement('style');s.textContent='.lrLifecycleStatus{margin-top:14px;padding:12px;border:1px solid #86b99b;background:#f0fdf4;color:#166534;border-radius:10px;font-weight:700}.lrLifecycleStatus.error{border-color:#fca5a5;background:#fef2f2;color:#b91c1c}';document.head.appendChild(s)}
document.addEventListener('click',function(event){const button=event.target?.closest?.('#lrExtGenerate');if(!button||button.disabled)return;event.preventDefault();event.stopPropagation();const commission=$('lrExtCommission')?.value||'',payment=$('lrExtPayment')?.value||'';if(!commission){extensionStatus('Selecciona si esta ampliación genera comisión antes de continuar.',true);$('lrExtCommission')?.focus();return}if(!payment){extensionStatus('Selecciona una forma de pago para generar el contrato ampliado.',true);$('lrExtPayment')?.focus();return}if(!extensionContract){extensionStatus('No se encontró la reserva que se va a ampliar. Vuelve a abrir la ampliación.',true);return}startExtension(extensionContract,commission==='yes')},true);
window.LariosLifecycle={extend:openExtension,generateExtension:generateExtensionById,submitExtension:()=>{const choice=$('lrExtCommission')?.value;if(!choice){extensionStatus('Selecciona si esta ampliación genera comisión antes de continuar.',true);$('lrExtCommission')?.focus();return}if(!extensionContract){extensionStatus('No se encontró la reserva que se va a ampliar. Vuelve a abrir la ampliación.',true);return}startExtension(extensionContract,choice==='yes')},changeVehicle:openVehicleChange,collected,close:closePage,confirmDeposit:id=>requestFuelChargeConfirmation(id,true),confirmFuelReturn,__test:{baseRental,extensionCalculation,extensionDaysBetween,calculateTotal,setPricing:rows=>{pricing=rows}}};
if(!document.querySelector?.('script[data-renthub-manual]')){const renthubScript=document.createElement('script');renthubScript.src='renthub-manual-v1.js?v=sync-status-fuel-cancel-20261008-1';renthubScript.dataset.renthubManual='1';document.head.appendChild(renthubScript)}
if(!document.querySelector?.('script[data-contract-panel]')){const panelScript=document.createElement('script');panelScript.src='contract-panel-v1.js?v=pdf-required-send-20260929';panelScript.dataset.contractPanel='1';document.head.appendChild(panelScript)}
css();statusCss();if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(install,3800));else setTimeout(install,3800);
})();
