window.LariosReservations=(function(){
const $=id=>document.getElementById(id);let editId=null,cache=[],currentAgendaDate='',editOpenSeq=0,editFlight=null,editFlightId='',collaboratorPlaceNames=new Set(),collaboratorPlacesLoaded=false;
function setEditingId(id){editId=id||null;window.LariosCurrentContractId=editId}
function reservationReferenceValue(){
  for(const id of ['reservation_detail','customer_reference','room_reference']){
    const el=$(id);if(el&&String(el.value||'').trim())return String(el.value).trim();
  }
  for(const label of document.querySelectorAll('#reservationForm label')){
    if(/habitaci[oó]n\s*\/\s*referencia|referencia/i.test(label.textContent||'')){
      const el=label.querySelector('input,textarea');if(el&&String(el.value||'').trim())return String(el.value).trim();
    }
  }
  return '';
}
function h(){return {'apikey':cfg.supabasePublishableKey,'Authorization':'Bearer '+token,'Content-Type':'application/json'}}
async function rpc(name,body){const r=await fetch(cfg.supabaseUrl+'/rest/v1/rpc/'+name,{method:'POST',headers:h(),body:JSON.stringify(body||{})});if(!r.ok)throw new Error(await r.text());return r.json()}
function normPlace(v){return String(v||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ')}
async function loadCollaboratorPlaces(){
  if(collaboratorPlacesLoaded)return;
  try{
    const [cr,ar]=await Promise.all([
      fetch(cfg.supabaseUrl+'/rest/v1/collaborators?select=name&active=eq.true',{headers:h()}),
      fetch(cfg.supabaseUrl+'/rest/v1/collaborator_aliases?select=alias',{headers:h()})
    ]);
    if(!cr.ok||!ar.ok)throw new Error('No se pudo cargar colaboradores');
    const [collabs,aliases]=await Promise.all([cr.json(),ar.json()]);
    collaboratorPlaceNames=new Set([...collabs.map(x=>normPlace(x.name)),...aliases.map(x=>normPlace(x.alias))].filter(Boolean));
    collaboratorPlacesLoaded=true;
  }catch(e){console.warn('No se pudo cargar la lista de colaboradores para devoluciones',e)}
}
function isCollaboratorPlace(value){
  const s=normPlace(value);if(!s||!collaboratorPlacesLoaded)return false;
  const generic=new Set(['hotel','apart','apartamento','apartamentos','hostal','hostel','malaga','centro','city','room','rooms','boutique','soho','casa','calle','avenida']);
  const sTokens=new Set(s.split(/[^a-z0-9]+/).filter(t=>t.length>=5&&!generic.has(t)));
  for(const name of collaboratorPlaceNames){
    if(!name||generic.has(name))continue;
    if(s===name||s.includes(name)||(s.length>=5&&name.includes(s)))return true;
    const nTokens=name.split(/[^a-z0-9]+/).filter(t=>t.length>=5&&!generic.has(t));
    if(nTokens.some(t=>sTokens.has(t)))return true;
  }
  return false;
}
function localDate(d){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);return p.find(x=>x.type==='year').value+'-'+p.find(x=>x.type==='month').value+'-'+p.find(x=>x.type==='day').value}
function selectedAgendaDate(){return $('agendaDate')?.value||localDate(new Date())}
function reservationDate(time){const now=new Date(),parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hour12:false}).format(now).split(':');const nowM=+parts[0]*60 + +parts[1],q=String(time||'00:00').split(':');const target=+q[0]*60 + +q[1];const d=new Date(now.getTime()+(target<nowM?86400000:0));return localDate(d)}
function val(id){return String($(id)?.value??'').trim()}function checked(id){return !!$(id)?.checked}
const lrExtraDefs={additional_driver:{label:'Conductor adicional',daily:5,max:null},child_seat:{label:'Sillita',daily:6,max:40},carplay:{label:'CarPlay',daily:6,max:40},gps:{label:'GPS',daily:6,max:40},booster:{label:'Elevador',daily:5,max:25},gloves:{label:'Guantes',daily:5,max:25},bike_seat:{label:'Sillita bici',daily:5,max:25},phone_holder:{label:'Soporte móvil',daily:5,max:25},helmet:{label:'Casco',daily:5,max:25}};
function selectedExtrasPayload(){const out=[],days=Math.max(1,Number(val('rental_days')||1)||1);for(const [key,d] of Object.entries(lrExtraDefs)){const box=$('v2_'+key)||$('fx_'+key)||$('extra_'+key);if(!box?.checked)continue;const qtyEl=$('v2_'+key+'_qty')||$('fx_'+key+'_qty')||$('extra_'+key+'_qty'),priceEl=$('v2_'+key+'_price')||$('fx_'+key+'_price')||$('extra_'+key+'_price'),qty=Math.max(1,Number(qtyEl?.value||1)||1),automatic=Math.min(days*d.daily,d.max==null?Infinity:d.max),unit=priceEl&&String(priceEl.value||'').trim()!==''?(Number(String(priceEl.value).replace(',','.'))||automatic):automatic;out.push({key,label:d.label,qty,unit,total:qty*unit,daily:d.daily,max:d.max,manual:priceEl?.dataset.manualPrice==='1'})}for(const n of [1,2]){const label=val('v2_custom'+n+'_name');if(!label)continue;const qty=Math.max(1,Number(val('v2_custom'+n+'_qty')||1)||1),unit=Number(String(val('v2_custom'+n+'_price')||0).replace(',','.'))||0;out.push({key:'custom'+n,label,qty,unit,total:qty*unit,daily:0,max:null,manual:true})}return out}
function addDays(iso,days){const p=String(iso).split('-').map(Number),d=new Date(Date.UTC(p[0],p[1]-1,p[2]));d.setUTCDate(d.getUTCDate()+Math.max(1,Number(days)||1));return d.toISOString().slice(0,10)}
function explicitDate(day,month,year){const now=new Date(),y=year?Number(year):Number(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric'}).format(now));let d=new Date(Date.UTC(y,Number(month)-1,Number(day)));const today=localDate(now);if(!year&&d.toISOString().slice(0,10)<today)d=new Date(Date.UTC(y+1,Number(month)-1,Number(day)));return d.toISOString().slice(0,10)}
function ensureQuickModal(){if($('quickReservationModal'))return;const style=document.createElement('style');style.textContent='.qrOverlay{position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:20px;z-index:9999;overflow-y:auto}.qrBox{width:min(720px,100%);max-height:calc(100dvh - 40px);overflow-y:auto;background:#fff;border-radius:18px;padding:28px;box-shadow:0 24px 70px rgba(0,0,0,.25)}.qrHead{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}.qrEyebrow{font-size:12px;letter-spacing:.12em;color:#15803d;font-weight:800}.qrBox h2{margin:8px 0 10px;font-size:26px}.qrClose{border:1px solid #d1d5db;background:#fff;border-radius:10px;font-size:24px;width:46px;height:46px}.qrHint{color:#6b7280;line-height:1.45;margin:0 0 14px}.qrBox textarea{min-height:180px;border:2px solid #cbd5e1}.qrExamples{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0 18px}.qrExamples span{font-size:12px;color:#6b7280}.qrExample{border:1px solid #d1d5db;background:#fff;border-radius:7px;padding:8px 10px;color:#166534}.qrActions{display:flex;justify-content:flex-end;gap:10px}.qrActions button{padding:12px 18px;border-radius:10px;font-weight:700}.qrCancel{background:#fff;border:1px solid #d1d5db}.qrCreate{background:#166534;color:white;border:1px solid #166534}@media(max-width:600px){.qrBox{padding:20px}.qrActions{flex-direction:column-reverse}.qrActions button{width:100%}}';document.head.appendChild(style);const el=document.createElement('div');el.id='quickReservationModal';el.className='qrOverlay hidden';el.innerHTML='<div class="qrBox"><div class="qrHead"><div><div class="qrEyebrow">NUEVA RESERVA</div><h2>Pegar mensaje de WhatsApp</h2></div><button class="qrClose" onclick="LariosReservations.closeQuick()">×</button></div><p class="qrHint">Sin fecha: si la hora aún no ha llegado, la reserva es para hoy; si ya pasó, es para mañana. También puedes comenzar con una fecha concreta, por ejemplo 21/8.</p><textarea id="quickMessage" placeholder="Ej. 9:00 g c atarazanas 1dia 308"></textarea><div class="qrExamples"><span>Ejemplos</span><button class="qrExample" onclick="LariosReservations.example(\'9:00 g c atarazanas 1dia 308\')">9:00 g c atarazanas 1dia 308</button><button class="qrExample" onclick="LariosReservations.example(\'21/8 9:00 g c malaga centro 2 dias paco\')">21/8 9:00 g c malaga centro 2 dias paco</button></div><div id="quickError" style="color:#b91c1c;font-size:13px;margin-bottom:10px"></div><div class="qrActions"><button class="qrCancel" onclick="LariosReservations.closeQuick()">Cancelar</button><button class="qrCreate" onclick="LariosReservations.createQuick()">✧ Crear reserva</button></div></div>';document.body.appendChild(el)}
function ensureAgendaStyle(){if($('agendaCardStyle'))return;const s=document.createElement('style');s.id='agendaCardStyle';s.textContent='.agendaCol{min-height:180px}.agendaHead{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #111827;padding-bottom:9px;margin-bottom:8px}.agendaHead h3{margin:0}.agendaCount{font-size:12px;color:#6b7280}.agendaItem.rich{position:relative;padding:14px 12px 12px 20px;border:0;border-bottom:1px solid #e5e7eb;border-radius:0}.agendaItem.rich:before{content:"";position:absolute;left:4px;top:21px;width:9px;height:9px;border-radius:50%;background:#15803d;box-shadow:0 0 0 4px #dcfce7}.agendaItem.rich .agendaTime{font-size:20px;font-weight:800;color:#111827;margin-bottom:6px}.agendaItem.rich .agendaPlace{font-size:16px;font-weight:700;color:#111827}.agendaItem.rich .agendaMeta{font-size:13px;color:#6b7280;margin:5px 0}.agendaItem.rich .agendaPhone{display:block;width:max-content;max-width:100%;font-size:13px;color:#166534;text-decoration:none;font-weight:700;margin:5px 0;overflow-wrap:anywhere}.agendaItem.rich .agendaPhone:hover{text-decoration:underline}.agendaItem.rich .agendaExtras{display:inline-block;margin:5px 0;padding:4px 8px;border-radius:7px;background:#ecfdf5;color:#166534;font-size:12px;font-weight:800;line-height:1.4;overflow-wrap:anywhere}.agendaItem.rich .agendaNumber{font-size:12px;color:#15803d;font-weight:800;margin:7px 0}.agendaItem.rich .agendaActions{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}.agendaItem.rich button{width:auto;padding:8px 12px;margin-top:0;border:1px solid #d1d5db;background:#fff;color:#166534;font-weight:700}.agendaReturnAdminActions{margin-top:8px}.agendaReturnModifyActions{display:flex;gap:8px;flex-wrap:wrap}.agendaReturnCollectedActions{margin-top:10px;padding-top:10px;border-top:1px solid #e5e7eb}.agendaReturnCollectedAction{color:#b91c1c!important;border-color:#fecaca!important;background:#fff!important}.agendaItem.rich.picked:before{background:#dc2626!important;box-shadow:0 0 0 4px #fee2e2!important}.agendaItem.rich.picked .agendaNumber{color:#dc2626!important}.agendaItem.rich.picked .agendaReturnCollectedAction{background:#dc2626!important;color:#fff!important;border-color:#b91c1c!important}.lrRoleEmployee .agendaReturnAdminAction{display:none!important}.agendaItem.rich .agendaPrint{background:#1d4ed8!important;color:#fff!important;border-color:#1d4ed8!important}.agendaItem.rich .agendaCancelReservation{background:#dc2626!important;color:#fff!important;border-color:#b91c1c!important}.agendaEmpty{padding:34px 8px;text-align:center;color:#6b7280}.lrDepositBadge{padding:10px;margin:9px 0;border-radius:9px;font-weight:900;text-align:center;background:#fef08a;color:#713f12;border:1px solid #eab308}.lrReturnPaymentBadge{padding:10px;margin:9px 0;border-radius:9px;font-weight:900;text-align:center;background:#ffedd5;color:#9a3412;border:1px solid #f97316}.lrReturnLocationAttention{display:inline-block!important;background:#fef08a!important;color:#713f12!important;border-bottom:3px solid #eab308!important;padding:3px 5px!important;border-radius:5px!important}.lrFuelOutControl{grid-column:1/-1;margin:10px 0;padding:12px;border:1px solid #d1d5db;border-radius:10px;background:#fff}.lrFuelOutTitle{font-weight:800;margin-bottom:8px;color:#111827}.lrFuelOutGrid{display:grid;grid-template-columns:repeat(9,1fr);gap:6px}.lrFuelOutGrid button{padding:9px 4px;border:1px solid #d1d5db;border-radius:7px;background:#fff;color:#111827;font-weight:700}.lrFuelOutGrid button.on{background:#166534!important;color:#fff!important;border-color:#166534!important}@media(max-width:600px){.lrFuelOutGrid{grid-template-columns:repeat(5,1fr)}}';document.head.appendChild(s)}
function openNew(){if(window.LariosAccess?.isEmployee?.())return alert('Solo los administradores pueden crear reservas manualmente.');window.LariosWebBooking?.open(null);ensureQuickModal();$('quickError').textContent='';$('quickMessage').value='';$('quickReservationModal').classList.remove('hidden');setTimeout(()=>$('quickMessage')?.focus(),30)}
function closeQuick(){$('quickReservationModal')?.classList.add('hidden')}
function example(text){ensureQuickModal();$('quickMessage').value=text;$('quickMessage').focus()}
function parseQuick(text){let work=String(text||'').trim().replace(/\s+/g,' ');if(!work)throw new Error('Pega primero el mensaje de WhatsApp.');const original=work;let date=null,time=null,days=1,group='',location='',customer='',detail='';const dm=work.match(/\b(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?\b/);if(dm){let y=dm[3];if(y&&y.length===2)y='20'+y;date=explicitDate(dm[1],dm[2],y);work=work.replace(dm[0],' ').replace(/\s+/g,' ').trim()}const tm=work.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);if(tm){time=String(tm[1]).padStart(2,'0')+':'+tm[2];work=work.replace(tm[0],' ').replace(/\s+/g,' ').trim()}if(!time)throw new Error('No encuentro una hora. Usa un formato como 9:00.');const daym=work.match(/\b(\d+)\s*(?:d[ií]a|d[ií]as|dia|dias|d)\b/i);if(daym){days=Math.max(1,Number(daym[1])||1);work=work.replace(daym[0],' ').replace(/\s+/g,' ').trim()}const gm=work.match(/\b(?:g|grupo)\s*[:\-]?\s*([a-z0-9]+)\b/i);if(gm){group=gm[1].toUpperCase();work=work.replace(gm[0],' ').replace(/\s+/g,' ').trim()}let parts=work.split(' ').filter(Boolean);if(parts.length){const tail=parts[parts.length-1];if(/^\+?\d[\d\s-]{5,}$/.test(tail)||/^\d{2,4}$/.test(tail)){detail=tail;parts.pop()}else if(/^[a-záéíóúüñ'-]{2,}$/i.test(tail)&&parts.length>1){customer=tail.charAt(0).toUpperCase()+tail.slice(1);parts.pop()}}location=parts.join(' ').trim();const pickup=date||reservationDate(time);return {status:'draft',customer_name:customer||'Pendiente',customer_document:'',customer_email:'',customer_phone:'',customer_nationality:'',customer_address:'',driving_license:'',license_issued_by:'',license_expiry:'',vehicle_group:group,vehicle_plate:'',vehicle_model:'',vehicle_color:'',fuel_type:'',pickup_date:pickup,pickup_time:time,pickup_location:location,return_date:addDays(pickup,days),return_time:time,return_location:location,rental_days:String(days),rental_price:'0',full_insurance:false,insurance_total:'0',discount_percent:'0',vat_percent:'21',total:'0',deposit:'0',payment_method:'',reservation_detail:detail,whatsapp_message:original}}
async function createQuick(){if(window.LariosAccess?.isEmployee?.())return alert('Solo los administradores pueden crear reservas manualmente.');const btn=document.querySelector('.qrCreate');const err=$('quickError');err.textContent='';try{const p=parseQuick($('quickMessage').value);if(btn){btn.disabled=true;btn.textContent='Creando…'}await rpc('app_save_contract',{p_payload:p});closeQuick();if($('agendaDate'))$('agendaDate').value=p.pickup_date;await loadAgenda(p.pickup_date);if(typeof changeAgendaDate==='function')changeAgendaDate()}catch(e){err.textContent=e.message||String(e)}finally{if(btn){btn.disabled=false;btn.textContent='✧ Crear reserva'}}}
function close(){sessionStorage.removeItem('lr_force_resume_contract');sessionStorage.removeItem('lr_resume_contract');editOpenSeq++;editFlight=null;editFlightId='';try{window.LariosWebBooking?.open(null)}catch(e){console.warn('No se pudo limpiar el estado del editor',e)}setEditingId(null);$('reservation')?.classList.add('hidden');$('home')?.classList.remove('hidden');$('list')?.classList.add('hidden');try{window.LariosInteractionFix?.recoverPage?.()}catch(e){console.warn('No se pudo recuperar la interacción de la página',e)}const pending=loadAgenda(selectedAgendaDate());Promise.resolve(pending).finally(()=>{requestAnimationFrame(()=>{try{window.LariosInteractionFix?.recoverPage?.()}catch(_){}document.body.style.overflow=''})});return pending}
function payload(status){const p={
id:editId||window.LariosCurrentContractId||'',status:status||'draft',
customer_name:val('customer_name'),customer_document:val('customer_document'),customer_email:val('customer_email')||'',customer_phone:val('customer_phone'),customer_nationality:val('customer_nationality'),customer_address:val('customer_address'),...(window.LariosAddress?.payload?.()||{}),customer_birth_date:val('customer_birth_date'),
driving_license:val('driving_license'),license_issued_by:val('license_issued_by'),license_issue:val('license_issue'),license_expiry:val('license_expiry'),
additional_name:val('additional_name'),additional_driving_license:val('additional_driving_license'),additional_license_issued_by:val('additional_license_issued_by'),additional_birth_date:val('additional_birth_date'),additional_license_issue:val('additional_license_issue'),additional_license_expiry:val('additional_license_expiry'),
vehicle_group:val('vehicle_group'),assigned_vehicle_group:val('assigned_vehicle_group'),vehicle_quantity:val('vehicle_quantity')||'1',vehicle_plate:val('vehicle_plate'),vehicle_model:val('vehicle_model'),vehicle_color:val('vehicle_color'),fuel_type:val('fuel_type'),km_out:val('km_out'),km_in:val('km_in'),fuel_out:val('fuel_out'),fuel_out_selected_at:/^[0-8]\/8$/.test(val('fuel_out'))&&$('fuel_out')?.dataset.userSelected==='1'?new Date().toISOString():null,fuel_in:val('fuel_in'),
pickup_date:val('pickup_date')||reservationDate(val('pickup_time')),pickup_time:val('pickup_time'),pickup_location:val('pickup_location'),return_date:val('return_date'),return_time:val('return_time'),return_location:val('return_location'),rental_days:val('rental_days')||'1',
tariff94:checked('tariff94'),tariff_name:$('tariff94')?.dataset.tariffName||'',tariff_markup_percent:$('tariff94')?.dataset.markup||'',
rental_price:val('rental_price')||'0',full_insurance:checked('full_insurance'),insurance_total:val('insurance_total')||'0',young_driver:checked('young_driver'),young_driver_amount:val('young_driver_amount')||'0',
discount_percent:val('discount_percent')||'0',vat_percent:val('vat_percent')||'21',total:val('contract_total')||'0',deposit:val('deposit')||'0',franchise:val('franchise')||'0',payment_method:val('payment_method'),
reservation_detail:reservationReferenceValue(),
terms_accepted:!!document.getElementById('terms_accepted')?.checked,terms_accepted_at:document.getElementById('terms_accepted')?.checked?(window.LariosClientTablet?.acceptedAt?.()||window.LariosCurrentContract?.terms_accepted_at||new Date().toISOString()):null,service_email_notice_acknowledged:!!document.getElementById('service_email_notice_acknowledged')?.checked,billing_notes:val('billing_notes'),accessories_notes:selectedExtrasPayload().map(x=>x.label+' x'+x.qty).join(', ')||val('accessories_notes'),extras_detail:selectedExtrasPayload(),card_expiry:val('card_expiry'),cash_without_card:checked('cash_without_card'),agency:val('agency')
};return window.LariosHelmetTracking?.withFields(p)||p;}
async function save(status){const helmets=window.LariosHelmetTracking?.problem();if(helmets)return alert(helmets);if(!val('customer_name'))return alert('Indica el nombre del cliente.');if(!val('pickup_time'))return alert('Indica la hora de entrega.');if(!val('customer_email')&&!confirm('El cliente no tiene email. ¿Desea continuar sin email?'))return;const current=cache.find(v=>v.id===(editId||window.LariosCurrentContractId)),generated=current&&current.status!=='draft',targetStatus=generated&&status==='draft'?current.status:status;try{const outgoing={...(current||{}),...window.LariosWebBooking?.preservePayload(payload(targetStatus)),status:targetStatus};const d=await rpc('app_save_contract',{p_payload:outgoing});upsertCache(d);setEditingId(d.id||editId);alert(generated&&status==='draft'?'Cambios guardados. El PDF anterior se conserva; pulsa «Regenerar contrato» si también necesitas actualizarlo.':status==='confirmed'?'Contrato confirmado. La reserva queda bloqueada en entregas y pasa a la agenda de devoluciones.':'Reserva guardada.');close()}catch(e){alert('No se pudo guardar: '+e.message)}}
let agendaLoadVersion=0;
async function loadAgenda(date){
 const target=date||selectedAgendaDate(),version=++agendaLoadVersion;
 try{
  const [records]=await Promise.all([rpc('app_list_agenda',{p_date:target}),loadCollaboratorPlaces()]);
  if(version!==agendaLoadVersion)return;
  currentAgendaDate=target;cache=records;renderAgenda(target);
 }catch(e){
  if(version===agendaLoadVersion&&$('agenda'))$('agenda').innerHTML='<div class="notice">No se pudo cargar la agenda. Pulsa Actualizar para reintentar.</div>';
 }
}
function when(x,prefix){return x[prefix+'_at']?new Date(x[prefix+'_at']):null}function sameDay(d,iso){return d&&localDate(d)===iso}function hour(d){return d?new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit'}).format(d):'—'}
function vehicleType(x){const map={C:'Peugeot 208 o similar'},isWeb=x?.renthub_created_from_web===true||x?.source==='renthub_web_email'||x?.app_payload?.renthub_created_from_web===true;if(isWeb&&String(x.status||'draft')==='draft')return 'Grupo '+(x.vehicle_group||x.category||'pendiente');if(x.vehicle_plate)return x.vehicle_plate+(x.vehicle_model?' · '+x.vehicle_model:'');if(x.vehicle_model&&!/^\d{2,4}$/.test(String(x.vehicle_model)))return x.vehicle_model;return map[String(x.vehicle_group||'').toUpperCase()]||('Grupo '+(x.vehicle_group||'pendiente'))}
function customerPhone(x){let p=String(x.customer_phone||'').trim();if(!p&&/^\+?\d[\d\s()-]{5,}$/.test(String(x.reservation_detail||'').trim()))p=String(x.reservation_detail).trim();return p}
function phoneLine(x){const p=customerPhone(x);if(!p)return'';const dial=p.replace(/[^0-9+]/g,'');return '<a class="agendaPhone" href="tel:'+esc(dial)+'">Tel. '+esc(p)+'</a>'}
function agendaExtrasLine(x){let raw=x?.extras_detail;if(typeof raw==='string'){try{raw=JSON.parse(raw)}catch{raw=[]}}if(!Array.isArray(raw))raw=Array.isArray(raw?.items)?raw.items:Array.isArray(raw?.extras)?raw.extras:[];const items=raw.map(item=>{if(typeof item==='string')return item.trim();const label=String(item?.label||lrExtraDefs[item?.key]?.label||'').trim();if(!label)return'';const qty=Math.max(1,Number(item.qty)||1);return label+(qty>1?' × '+qty:'')}).filter(Boolean);const notes=String(x?.accessories_notes||'').trim(),text=items.length?items.join(', '):notes;return text?'<div class="agendaExtras">Extras: '+esc(text)+'</div>':''}
function detailText(x){let d=x.reservation_detail||'';if(!d&&/^\d{2,4}$/.test(String(x.vehicle_model||'')))d=x.vehicle_model;if(!d)return'';const clean=String(d).trim();if(/^\d{2,4}$/.test(clean))return'Habitación '+clean;if(/^\+?\d[\d\s()-]{5,}$/.test(clean))return'';return clean}
function agendaLocation(x,kind){
  const raw=String(x?.[kind+'_location']||'').trim();
  if(!raw)return '';
  const n=normPlace(raw);
  if(/\b(aeropuerto|airport|aeroporto|aeroport|flughafen)\b/.test(n))return 'Aeropuerto';
  if(/\b(cruceros?|cruise|croisiere|croisieres|crociere|crociere|kreuzfahrt|kreuzfahrten)\b/.test(n))return 'Cruceros';
  if(/\b(estacion(?: de)? tren|train station|railway station|stazione ferroviaria|gare(?: ferroviaire)?|bahnhof|bahnhof)\b/.test(n))return 'Estación de tren';
  if(/\b(oficina principal|main office|office principale|bureau principal|ufficio principale|hauptburo|hauptbuero)\b/.test(n))return 'OFICINA';
  if(/\b(otra ubicacion|other location|autre emplacement|autre lieu|altra ubicazione|anderer standort|anderer ort)\b/.test(n)){
    const sources=[x?.web_customer_notes,x?.observations,x?.customer_observations,x?.notes,x?.app_payload?.web_customer_notes,x?.app_payload?.observations,x?.app_payload?.notes];
    for(const source of sources){
      let t=String(source||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
      if(!t)continue;
      t=t.replace(/^(?:observaciones?|comments?|customer notes?|notes?|osservazioni|observations?|anmerkungen|bemerkungen|remarques?)\s*[:\-]\s*/i,'');
      const street=t.match(/\b(?:calle|c\/?|avenida|avda\.?|av\.?|paseo|plaza|pasaje|camino|street|st\.?|road|rd\.?|avenue|ave\.?|rue|boulevard|via|viale|strasse|straße|ulica|ul\.?)\s+[^,;.!?\n]+/i);
      if(street)return street[0].trim();
      const numbered=t.match(/\b\d{1,5}\s+[\p{L}][\p{L}\s.'’-]{2,40}\b(?:street|road|avenue|st\.?|rd\.?)\b/iu);
      if(numbered)return numbered[0].trim();
    }
    return '';
  }
  return raw;
}
function agendaPlace(x,kind){
  const location=agendaLocation(x,kind);
  const original=normPlace(x?.[kind+'_location']),isOther=/\b(otra ubicacion|other location|autre emplacement|autre lieu|altra ubicazione|anderer standort|anderer ort)\b/.test(original),simplified=isOther||location==='OFICINA'||location==='Aeropuerto'||location==='Cruceros'||location==='Estación de tren';
  const detail=simplified?'':detailText(x);
  return [location,detail].filter(Boolean).join(' · ');
}
function daysText(x){const n=Math.max(1,Number(x.rental_days)||1);return n+' '+(n===1?'día':'días')}
function agendaSnapshot(date){const selected=date||currentAgendaDate||selectedAgendaDate(),deliveries=cache.filter(x=>x.status!=='cancelled'&&sameDay(when(x,'pickup'),selected)).sort((x,y)=>(when(x,'pickup')||0)-(when(y,'pickup')||0)),returns=cache.filter(x=>!['draft','cancelled'].includes(x.status)&&sameDay(when(x,'return'),selected)).sort((x,y)=>(when(x,'return')||0)-(when(y,'return')||0));return{date:selected,deliveries,returns}}
function renderAgenda(date){ensureAgendaStyle();const a=$('agenda');if(!a)return;const {deliveries,returns}=agendaSnapshot(date);a.innerHTML='<div class="agendaCol"><div class="agendaHead"><h3>Entregas</h3><span class="agendaCount">'+deliveries.length+' '+(deliveries.length===1?'prevista':'previstas')+'</span></div>'+(deliveries.length?deliveries.map(delivery).join(''):'<div class="agendaEmpty">No hay entregas previstas para esta fecha.</div>')+'</div><div class="agendaCol"><div class="agendaHead"><h3>Devoluciones</h3><span class="agendaCount">'+returns.length+' '+(returns.length===1?'prevista':'previstas')+'</span></div>'+(returns.length?returns.map(ret).join(''):'<div class="agendaEmpty">No hay devoluciones previstas para esta fecha.</div>')+'</div>'}
function delivery(x){const locked=x.status!=='draft',place=agendaPlace(x,'pickup'),agency=String(x.agency||'').trim(),agencyLine=agency?'<div class="agendaAgency">Colaborador: '+esc(agency)+'</div>':'',contactLine=phoneLine(x),extrasLine=agendaExtrasLine(x),hasPdf=!!x.pdf_path;const main='<button class="agendaReservationEdit" '+(locked?'disabled':'')+' onclick="LariosReservations.edit(\''+x.id+'\')">'+(locked?'Contrato bloqueado':'Editar reserva')+'</button>';const print=locked&&hasPdf?'<button class="agendaPrint" onclick="LariosReservations.printContract(\''+x.id+'\')">Imprimir contrato</button>':'';const cancel=!locked?'<button class="agendaCancelReservation" data-admin-only="true" onclick="LariosReservations.cancelReservation(\''+x.id+'\')">Cancelar reserva</button>':'';return '<div class="agendaItem rich '+(locked?'locked':'')+'"><div class="agendaTime">'+hour(when(x,'pickup'))+'</div><div class="agendaPlace">'+esc(place||'Lugar pendiente')+'</div><div class="agendaMeta">'+esc((x.customer_name&&x.customer_name!=='Pendiente')?x.customer_name:'Cliente pendiente')+' · '+esc(vehicleType(x))+' · '+esc(daysText(x))+'</div>'+contactLine+extrasLine+agencyLine+(locked&&x.delivered_by?'<div class="agendaMeta">Contrato realizado por: '+esc(x.delivered_by)+'</div>':'')+'<div class="agendaNumber">'+esc(x.contract_number||'Reserva')+'</div><div class="agendaActions">'+main+print+cancel+'</div></div>'}
function returnLocationNeedsAttention(value){
  const s=normPlace(value);
  if(!s)return false;
  // Estas ubicaciones deben resaltarse aunque existan como colaboradores.
  if(/\b(dulce hogar|inmobiliaria dulce hogar|parque flat|el parque apart|benhostone|behostone|l apartament|l apartamentos|los flamencos|parking express)\b/.test(s))return true;
  // Oficina y aeropuerto nunca se resaltan.
  if(/\b(ofi|oficina|pasaje noblejas|aeropuerto|airport)\b/.test(s))return false;
  // Cualquier lugar que coincida con un colaborador o alguno de sus alias se omite.
  if(isCollaboratorPlace(s))return false;
  // El resto de ubicaciones especiales/no colaborador se resaltan.
  return true;
}
function ret(x){const picked=x.status==='returned'||x.status==='collected',generated=x.status!=='draft'&&x.status!=='cancelled',place=agendaPlace(x,'return'),contactLine=phoneLine(x),extrasLine=agendaExtrasLine(x),attention=returnLocationNeedsAttention(x.return_location),deposit=Number(x.deposit||0),depositMethod=String(x.deposit_method||'').toLowerCase(),depositDone=!!x.deposit_return_confirmed_at,depositBadge=deposit>0&&depositMethod!=='preauthorization'?'<div class="lrDepositBadge">'+(depositDone?'DEPÓSITO DEVUELTO · ':'⚠ DEPÓSITO PENDIENTE DE DEVOLUCIÓN · ')+deposit.toFixed(2).replace('.',',')+' €</div>':'',returnDue=Number(x.return_payment_due??x.app_payload?.return_payment_due??0),returnReason=String(x.return_payment_reason||x.app_payload?.return_payment_reason||''),returnReview=String(x.return_payment_review||x.app_payload?.return_payment_review||''),financeAlert=String(x.return_finance_alert||x.app_payload?.return_finance_alert||'').trim(),returnPaymentBadge=financeAlert?'<div class=\"lrReturnPaymentBadge\">'+esc(financeAlert)+'<\\/div>':returnDue>0?'<div class="lrReturnPaymentBadge">'+esc(x.return_payment_banner||('PTE. DE PAGO '+returnDue.toFixed(2).replace('.',',')+' € · '+returnReason))+'</div>':returnReview?'<div class="lrReturnPaymentBadge">REVISAR DEVOLUCIÓN · '+esc(returnReview)+'</div>':'',adminActions=generated&&!picked?'<div class="agendaReturnAdminActions"><div class="agendaReturnModifyActions"><button class="agendaReturnAdminAction" data-admin-only="true" onclick="LariosLifecycle.extend(\''+x.id+'\')">Ampliar reserva</button><button class="agendaReturnAdminAction" data-admin-only="true" onclick="LariosLifecycle.changeVehicle(\''+x.id+'\')">Cambio de vehículo</button></div><div class="agendaReturnCollectedActions"><button class="agendaReturnAdminAction agendaReturnCollectedAction" data-admin-only="true" onclick="LariosReservations.collected(\''+x.id+'\')">Marcar como recogido</button></div></div>':'<div class="agendaReturnCollectedActions"><button class="agendaReturnAdminAction agendaReturnCollectedAction" data-admin-only="true" disabled>Vehículo recogido</button></div>';return '<div class="agendaItem rich '+(picked?'picked':'')+'"><div class="agendaTime">'+hour(when(x,'return'))+'</div><div class="agendaPlace'+(attention?' lrReturnLocationAttention':'')+'">'+esc(place||'Lugar pendiente')+'</div><div class="agendaMeta">'+esc(x.customer_name||'Cliente')+' · '+esc(vehicleType(x))+'</div>'+contactLine+extrasLine+'<div class="agendaNumber">'+esc(x.contract_number||'Contrato')+'</div>'+depositBadge+returnPaymentBadge+adminActions+'</div>'}
function displayDateValue(v){const s=String(v||'').slice(0,10),m=s.match(/^(\\d{4})-(\\d{2})-(\\d{2})$/);return m?m[3]+'/'+m[2]+'/'+m[1]:String(v||'')}
function upsertCache(x){if(!x?.id)return;const i=cache.findIndex(v=>v.id===x.id);if(i>=0)cache[i]=x;else cache.push(x)}
function ensureVehicleGroupValue(raw){
  const el=$('vehicle_group');if(!el)return;
  const canon=({M1:'50CC',M2:'125CC',B1:'BICICLETA',B2:'E-BIKE','50':'50CC','125':'125CC'})[String(raw||'').trim().toUpperCase()]||String(raw||'').trim().toUpperCase();
  if(!canon)return;
  if(el.tagName==='SELECT'){
    let opt=[...el.options].find(o=>String(o.value||'').trim().toUpperCase()===canon||String(o.textContent||'').trim().toUpperCase()===canon);
    if(!opt){opt=document.createElement('option');opt.value=canon;opt.textContent=canon==='125CC'?'125cc':canon==='50CC'?'50cc':canon;el.appendChild(opt)}
    el.value=opt.value;
  }else el.value=canon;
}
async function persistFuelLevel(value){
  const id=editId||window.LariosCurrentContractId;if(!id)return;
  try{await rpc('app_set_contract_fuel',{p_contract_id:id,p_fuel:value||''})}catch(e){console.warn('No se pudo guardar el nivel de combustible',e)}
}
function ensureFuelLevelControl(x){
  const form=$('reservationForm');if(!form)return;
  const group=String(x?.vehicle_group||$('vehicle_group')?.value||'').toUpperCase().replace(/^GRUPO\s+/,'').replace(/[_ ]/g,'-');
  const bike=['BICICLETA','E-BIKE'].includes(group);
  let input=$('fuel_out');
  if(!input){
    input=document.createElement('input');input.type='hidden';input.id='fuel_out';input.name='fuel_out';
    form.appendChild(input);
  }
  // El selector nativo/antiguo queda siempre oculto. Solo usamos la botonera visual.
  if(input.tagName==='SELECT'){input.style.display='none';input.setAttribute('aria-hidden','true');input.tabIndex=-1}
  const legacyLabel=input.closest('label');if(legacyLabel)legacyLabel.style.display='none';
  let box=$('lrFuelOutControl');
  if(!box){
    box=document.createElement('div');box.id='lrFuelOutControl';box.className='lrFuelOutControl';
    box.innerHTML='<div class="lrFuelOutTitle">Nivel de combustible en la entrega</div><div class="lrFuelOutGrid"></div>';
    const anchor=$('fuel_type')?.closest('label')||$('fuel_type')?.parentElement||form.firstElementChild;
    (anchor?.parentElement||form).insertBefore(box,anchor?.nextSibling||null);
    const grid=box.querySelector('.lrFuelOutGrid');
    for(let i=0;i<=8;i++){
      const b=document.createElement('button');b.type='button';b.dataset.value=i+'/8';b.textContent=i+'/8';
      b.onclick=async()=>{
        input.value=b.dataset.value;
        input.dataset.userSelected='1';
        grid.querySelectorAll('button').forEach(q=>q.classList.toggle('on',q===b));
        await persistFuelLevel(input.value)
      };
      grid.appendChild(b)
    }
  }
  if(bike){
    box.style.display='none';
    input.value='';
    input.dataset.userSelected='0';
    persistFuelLevel('').catch(()=>{});
    return
  }
  box.style.display='';
  const rawSaved=String(x?.fuel_out||x?.delivery_fuel||x?.app_payload?.fuel_out||'').trim();
  const explicitlySelected=!!x?.app_payload?.fuel_out_selected_at||/^[0-8]\/8$/.test(rawSaved);
  const saved=explicitlySelected?rawSaved:'';
  input.value=saved;
  input.dataset.userSelected=explicitlySelected?'1':'0';
  box.querySelectorAll('.lrFuelOutGrid button').forEach(b=>b.classList.toggle('on',b.dataset.value===saved));
}
function stripCardPan(value){
 if(Array.isArray(value))return value.map(stripCardPan);
 if(!value||typeof value!=='object')return value;
 const out={};
 for(const [key,item] of Object.entries(value)){
  if(/^(?:card_number|pan|primary_account_number)$/i.test(key))continue;
  out[key]=stripCardPan(item);
 }
 return out;
}
function bindEditableMaskedCard(el){
 if(!el||el.dataset.lrEditableMaskedCard==='1')return;
 el.dataset.lrEditableMaskedCard='1';
 el.addEventListener('focus',()=>{
  if(el.dataset.stripeMasked==='1'){el.value='';el.dataset.stripeMasked='editing'}
 });
 el.addEventListener('input',()=>{
  if(el.dataset.stripeMasked==='editing'&&String(el.value||'').replace(/\D/g,'').length>=5){
   delete el.dataset.stripeMasked;delete el.dataset.lrMaskedLast4;
  }
 });
 el.addEventListener('blur',()=>{
  if(el.dataset.stripeMasked==='editing'&&!String(el.value||'').trim()){
   el.value='•••• '+String(el.dataset.lrMaskedLast4||'');el.dataset.stripeMasked='1';
  }
 });
}
function fill(x){
  if(!x)return;
  x={...x,customer_name:x.customer_name??x.app_payload?.customer_name??''};
  setEditingId(x.id);
  window.LariosCurrentContract=x;
  window.LariosWebBooking?.open(x);
  const generated=x.status!=='draft',form=$('reservationForm');if(form)form.dataset.contractStatus=x.status||'draft';
  if($('reservationTitle'))$('reservationTitle').textContent=generated?'Editar contrato '+(x.contract_number||''):'Editar reserva';
  const plain=['customer_name','customer_document','customer_email','customer_phone','customer_nationality','customer_address','driving_license','license_issued_by','additional_name','additional_driving_license','additional_license_issued_by','vehicle_group','assigned_vehicle_group','vehicle_quantity','vehicle_plate','vehicle_model','vehicle_color','fuel_type','km_out','km_in','fuel_out','fuel_in','pickup_location','return_location','rental_days','rental_price','insurance_total','young_driver_amount','discount_percent','vat_percent','deposit','franchise','payment_method','billing_notes','accessories_notes','agency','card_number','card_expiry'];
  plain.forEach(k=>{const el=$(k);if(!el||x[k]===undefined||x[k]===null)return;if(k==='vehicle_group')ensureVehicleGroupValue(x[k]);else{if(k==='payment_method'&&el.tagName==='SELECT'&&!Array.from(el.options||[]).some(o=>String(o.value)===String(x[k]))){const option=document.createElement('option');option.value=x[k];option.textContent=x[k];el.appendChild(option)}el.value=x[k]}});
  const customerNameField=$('customer_name');
  if(customerNameField&&customerNameField.dataset.lrClearPlaceholderOnFocus!=='1'){
    customerNameField.dataset.lrClearPlaceholderOnFocus='1';
    customerNameField.addEventListener('focus',()=>{
      if(/^pendiente(?: +larios +rental)?$/i.test(String(customerNameField.value||'').trim())){
        customerNameField.value='';
        customerNameField.dispatchEvent(new Event('input',{bubbles:true}));
      }
    });
  }
  const cardField=$('card_number'),expiryField=$('card_expiry'),cardClosed=['returned','collected'].includes(String(x.status||'').toLowerCase()),storedDigits=String(x.card_number||'').replace(/\D/g,''),last4=String(x.card_last4||'').replace(/\D/g,'').slice(-4)||(storedDigits.length>=12?storedDigits.slice(-4):'');
  if(cardField){cardField.readOnly=cardClosed;cardField.disabled=cardClosed;delete cardField.dataset.stripeMasked;delete cardField.dataset.lrMaskedLast4}
  if(expiryField){expiryField.readOnly=cardClosed;expiryField.disabled=cardClosed}
  if(cardClosed){
    if(cardField){cardField.value='';cardField.placeholder='Tarjeta borrada al cerrar el alquiler';cardField.dataset.lrCardClosed='1'}
    if(expiryField){expiryField.value='';expiryField.placeholder='No disponible tras la recogida';expiryField.dataset.lrCardClosed='1'}
  }else{
    if(cardField){cardField.placeholder='TARJETA';delete cardField.dataset.lrCardClosed}
    if(expiryField){expiryField.placeholder='CADUCIDAD';delete expiryField.dataset.lrCardClosed}
    if(cardField&&/^\d{4}$/.test(last4)){cardField.value='•••• '+last4;cardField.readOnly=false;cardField.disabled=false;cardField.dataset.stripeMasked='1';cardField.dataset.lrMaskedLast4=last4;bindEditableMaskedCard(cardField)}
  }
  if(String(x.vehicle_group||'').toUpperCase().replace(/\s+/g,'')==='125CC'&&Number(x.rental_price||0)>0){const rp=$('rental_price');if(rp){rp.value=x.rental_price;rp.dataset.manualPrice='1';rp.dataset.priceReady='1'}if($('contract_total')&&Number(x.total||0)>0)$('contract_total').value=x.total}
  if($('contract_total')&&x.total!==undefined&&x.total!==null)$('contract_total').value=x.total;
  for(const k of ['customer_birth_date','license_issue','license_expiry','additional_birth_date','additional_license_issue','additional_license_expiry']){if($(k)&&x[k])$(k).value=displayDateValue(x[k])}
  if(x.pickup_at){const d=new Date(x.pickup_at);if($('pickup_date'))$('pickup_date').value=localDate(d);if($('pickup_time'))$('pickup_time').value=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hour12:false}).format(d)}
  if(x.return_at){const d=new Date(x.return_at);if($('return_date'))$('return_date').value=localDate(d);if($('return_time'))$('return_time').value=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hour12:false}).format(d)}
  for(const [id,key] of [['full_insurance','full_insurance'],['young_driver','young_driver'],['tariff94','tariff94'],['cash_without_card','cash_without_card']])if($(id))$(id).checked=!!x[key];
  if(generated)for(const id of ['rental_price','insurance_total','young_driver_amount','franchise']){const el=$(id);if(el){el.dataset.manualPrice='1';el.dataset.priceReady='1'}}
  const buttons=document.querySelectorAll('.finalActions button');if(buttons[0])buttons[0].textContent=generated?'Guardar cambios':'Guardar reserva';if(buttons[1]){buttons[1].textContent=generated?'Regenerar contrato y enviar':'Generar contrato y enviar';buttons[1].disabled=cardClosed;buttons[1].title=cardClosed?'El contrato no se puede volver a generar cuando el vehículo ya ha sido recogido':'';buttons[1].setAttribute('aria-disabled',cardClosed?'true':'false')}
  $('reservation')?.classList.remove('hidden');$('home')?.classList.add('hidden');$('list')?.classList.add('hidden');
  ensureVehicleGroupValue(x.vehicle_group||x.category||x.app_payload?.vehicle_group||'');
  ensureFuelLevelControl(x);
}
document.addEventListener('click',function(ev){
 const buttons=[...document.querySelectorAll('.finalActions button')],clicked=ev.target?.closest?.('.finalActions button');
 if(clicked&&clicked===buttons[1]&&['returned','collected'].includes(String(window.LariosCurrentContract?.status||'').toLowerCase())){
  ev.preventDefault();ev.stopImmediatePropagation();alert('El contrato no se puede generar de nuevo porque el vehículo ya ha sido recogido.');
 }
},true);
// Keep the editor's initial values separate from the record refreshed by the tablet.
let alreadyDoneBaseline=null;
function rememberAlreadyDoneForm(id){
  alreadyDoneBaseline={id:String(id),values:payload('draft')};
}
function snapshotAlreadyDoneChanges(id){
  const key=String(id||''),section=$('reservation'),form=$('reservationForm');
  if(!key||key!==String(window.LariosCurrentContractId||'')||key!==alreadyDoneBaseline?.id
     ||!section||section.classList.contains('hidden')||form?.dataset.contractStatus!=='draft'){
    throw Error('Vuelve a abrir la reserva antes de marcar el contrato como realizado.');
  }
  const helmets=window.LariosHelmetTracking?.problem();if(helmets)throw Error(helmets);
  const changes={},before=alreadyDoneBaseline.values,after=payload('draft');
  for(const [name,value] of Object.entries(after)){
    // This action does not capture card details or replace an existing consent timestamp.
    if(['id','status','card_expiry','terms_accepted_at'].includes(name))continue;
    if(JSON.stringify(value)!==JSON.stringify(before[name]))changes[name]=value;
  }
  if(typeof after.helmet_count==='number'&&!Object.hasOwn(window.LariosCurrentContract?.app_payload||{},'helmet_count')&&!Object.hasOwn(window.LariosCurrentContract||{},'helmet_count')){
    changes.helmet_count=after.helmet_count;changes.accessories_notes=after.accessories_notes;
  }
  if(changes.terms_accepted===true)changes.terms_accepted_at=after.terms_accepted_at;
  return changes;
}
function emitReservationOpened(x){try{document.dispatchEvent(new CustomEvent('larios:reservation-opened',{detail:{id:x.id,record:x}}))}catch(e){console.warn('Reservation opened event',e)}}
function openEditorAtTop(id){
 const reset=()=>{
  if(window.LariosCurrentContractId!==id)return;
  const section=$('reservation');if(!section||section.classList.contains('hidden'))return;
  // The agenda and editor share the page scroll position. Reset the editor and
  // its scrollable ancestors, including iOS's document scrolling element.
  for(let el=section;el;el=el.parentElement){el.scrollTop=0;el.scrollLeft=0}
  if(document.scrollingElement)document.scrollingElement.scrollTop=0;
  window.scrollTo({top:0,left:0,behavior:'instant'});
 };
 reset();
 // Hydration can rebuild sections in the next frame. This runs only on Edit,
 // never on tablet refreshes, validations or while filling in the contract.
 if(window.requestAnimationFrame)window.requestAnimationFrame(()=>window.requestAnimationFrame(reset));
}
document.addEventListener('larios:client-tablet-completed',async function(event){
  const id=event?.detail?.contract_id||window.LariosCurrentContractId||editId;
  if(!id)return;
  try{
    const fresh=await rpc('app_contract_record',{p_contract_id:id});
    if(fresh&&fresh.id){
      upsertCache(fresh);
      // The operator may have unsaved edits in this form while the customer
      // completes the tablet flow. Refresh the backing record/cache only;
      // filling the whole editor here resets every field to its saved value.
      if(String(window.LariosCurrentContractId||'')===String(id)){
        window.LariosCurrentContract=fresh;
      }
      // Do not emit reservation-opened for this cache refresh: its listeners
      // rehydrate form controls (including address, pricing and signature).
    }
  }catch(e){console.warn('No se pudo refrescar el contrato tras la tablet',e)}
});
function reservationEditFeedback(message,sectionId){
  const target=$(sectionId||'agenda');if(!target)return;
  let box=$('lrReservationEditFeedback');
  if(!box){box=document.createElement('div');box.id='lrReservationEditFeedback';box.className='notice';box.setAttribute('role','status')}
  box.textContent=String(message||'No se pudo abrir la reserva.');
  if(box.parentElement!==target)target.prepend(box);
}
async function edit(id){
  const key=String(id||'').trim();if(!key)return;
  if(editFlight&&String(editFlightId)===key)return editFlight;
  const seq=++editOpenSeq;editFlightId=key;setEditingId(key);
  $('lrReservationEditFeedback')?.remove();
  const cached=cache.find(v=>String(v.id)===key)||null;
  let opened=false;
  if(cached&&window.LariosAccess?.isEmployee?.()&&cached.status!=='draft'){
    setEditingId(null);
    reservationEditFeedback('Este contrato ya está generado. Solo los administradores pueden editarlo.','agenda');
    editFlightId='';
    return;
  }
  if(cached){
    try{
      fill(cached);opened=true;emitReservationOpened(cached);rememberAlreadyDoneForm(key);openEditorAtTop(key);
      try{window.LariosInteractionFix?.run?.()}catch(_){}
    }catch(e){
      console.error('No se pudo abrir la reserva desde la agenda',e);
      setEditingId(null);$('reservation')?.classList.add('hidden');$('home')?.classList.remove('hidden');$('list')?.classList.add('hidden');
      try{window.LariosInteractionFix?.recoverPage?.()}catch(_){}
      reservationEditFeedback('No se pudo abrir la reserva. La agenda sigue disponible; vuelve a intentarlo.', 'agenda');
      editFlight=null;editFlightId='';
      return;
    }
  }
  const task=(async()=>{
    try{
      const record=await rpc('app_contract_record',{p_contract_id:key});
      if(seq!==editOpenSeq||String(window.LariosCurrentContractId||'')!==key)return;
      const chosen=record?.id?record:cached;
      if(!chosen)throw new Error('No se encontró el registro. Actualiza la agenda y vuelve a intentarlo.');
      if(window.LariosAccess?.isEmployee?.()&&chosen.status!=='draft'){
        if(opened){$('reservation')?.classList.add('hidden');$('home')?.classList.remove('hidden')}
        setEditingId(null);
        reservationEditFeedback('Este contrato ya está generado. Solo los administradores pueden editarlo.','agenda');
        return;
      }
      upsertCache(chosen);window.LariosCurrentContract=chosen;
      // The agenda record already contains the editable fields. Rehydrate only
      // when the database has a newer version, avoiding a second form rebuild.
      const newer=!opened||!cached||String(chosen.updated_at||'')!==String(cached.updated_at||'');
      if(newer){fill(chosen);emitReservationOpened(chosen);rememberAlreadyDoneForm(key);openEditorAtTop(key)}
      try{window.LariosInteractionFix?.run?.()}catch(_){}
    }catch(e){
      if(seq!==editOpenSeq||String(window.LariosCurrentContractId||'')!==key)return;
      console.warn('No se pudo refrescar la reserva al abrirla',e);
      if(opened){
        reservationEditFeedback('No se pudo actualizar desde el servidor. Se mantienen los datos de la agenda y el formulario sigue disponible.','reservation');
      }else{
        setEditingId(null);$('reservation')?.classList.add('hidden');$('home')?.classList.remove('hidden');$('list')?.classList.add('hidden');
        reservationEditFeedback('No se pudo abrir la reserva. Actualiza la agenda y vuelve a intentarlo.','agenda');
      }
    }
  })().finally(()=>{if(seq===editOpenSeq){editFlight=null;editFlightId=''}});
  editFlight=task;
  return task;
}
async function printContract(id){if(window.LariosContractDownload?.print)return LariosContractDownload.print(id);alert('El módulo de impresión todavía no está disponible. Vuelve a intentarlo en unos segundos.')}
async function cancelReservation(id){if(window.LariosAccess?.isAdmin?.()!==true)return alert('Solo los administradores pueden cancelar reservas.');let x=cache.find(v=>v.id===id)||null;if(!x){try{x=await rpc('app_contract_record',{p_contract_id:id})}catch(e){console.warn('No se pudo cargar la reserva para cancelar',e)}}if(!x?.id)return alert('No se encuentra la reserva. Actualiza la agenda.');const futureDraft=!!(x.renthub_id||x.renthub_contract_id)&&x.status==='draft'&&!x.pdf_path&&Date.parse(x.pickup_at||x.delivery_date||'')>Date.now();try{const r=await fetch(cfg.supabaseUrl+'/functions/v1/renthub-transfer',{method:'POST',headers:h(),body:JSON.stringify({action:'cancel',contract_id:id})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||d.error||'No se pudo cancelar la reserva');alert(d.renthub_cancelled?'Reserva cancelada en Larios Rental y en Renthub ('+d.external_reference+').':'Reserva cancelada en Larios Rental. La reserva de Renthub no se ha tocado porque no cumplía las condiciones de cancelación automática.');await loadAgenda(selectedAgendaDate())}catch(e){alert('No se ha cancelado la reserva. '+e.message)}}
async function collected(id){
 if(typeof window.LariosLifecycle?.collected==='function')return window.LariosLifecycle.collected(id);
 const x=cache.find(v=>String(v.id)===String(id));if(!x){alert('No se encontró la reserva en la agenda. Actualiza la agenda e inténtalo de nuevo.');return}editId=String(id);
 try{
  const safeRecord=stripCardPan({...x,id,status:'returned',card_number:null,card_last4:null,card_expiry:null,card_expiry_month:null,card_expiry_year:null});
  const saved=await rpc('app_save_contract',{p_payload:{...safeRecord,pickup_date:x.pickup_at?localDate(new Date(x.pickup_at)):'',pickup_time:x.pickup_at?new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(x.pickup_at)):'',return_date:x.return_at?localDate(new Date(x.return_at)):'',return_time:x.return_at?new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(x.return_at)):''}});if(saved?.status&&saved.status!=='returned')throw new Error('El servidor no confirmó el cierre de la reserva. Estado recibido: '+saved.status);
  const read=await fetch(cfg.supabaseUrl+'/rest/v1/contracts?select=app_payload&id=eq.'+encodeURIComponent(id),{headers:h()});
  if(!read.ok)throw new Error('La reserva se marcó recogida, pero no se pudieron limpiar los datos visibles de tarjeta: '+await read.text());
  const rows=await read.json(),payload=rows?.[0]?.app_payload&&typeof rows[0].app_payload==='object'?rows[0].app_payload:{};
  const scrub=value=>{if(Array.isArray(value))return value.map(scrub);if(!value||typeof value!=='object')return value;const out={};for(const [key,item] of Object.entries(value)){if(/^(?:card_number|card_last4|card_expiry|card_expiry_month|card_expiry_year|pan|primary_account_number)$/i.test(key))continue;out[key]=scrub(item)}return out};
  const cleanPayload=scrub(payload);
  const clear=await fetch(cfg.supabaseUrl+'/rest/v1/contracts?id=eq.'+encodeURIComponent(id),{method:'PATCH',headers:h(),body:JSON.stringify({card_last4:null,card_expiry_month:null,card_expiry_year:null,app_payload:cleanPayload})});
  if(!clear.ok)throw new Error('La reserva se marcó recogida, pero no se pudieron borrar los datos visibles de tarjeta: '+await clear.text());
  if(window.LariosCurrentContractId===id){
   const c=$('card_number'),e=$('card_expiry');if(c){c.value='';c.disabled=true;c.readOnly=true;c.placeholder='Tarjeta borrada al cerrar el alquiler'}if(e){e.value='';e.disabled=true;e.readOnly=true;e.placeholder='No disponible tras la recogida'}
  }
  await loadAgenda(selectedAgendaDate())
 }catch(e){alert('No se pudo completar la recogida: '+e.message)}finally{editId=null}
}
function esc(s){return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
let lastAgendaEditId='',lastAgendaEditAt=0;
function handleAgendaEditActivation(event){
  const button=event.target?.closest?.('.agendaReservationEdit');
  if(!button||button.disabled)return;
  const inline=button.getAttribute('onclick')||'';
  const id=inline.split("LariosReservations.edit('")[1]?.split("')")[0];if(!id)return;
  const now=Date.now();
  // En iOS el mismo toque suele llegar como pointerup y después como click.
  if(event.type==='click'&&event.detail>0&&id===lastAgendaEditId&&now-lastAgendaEditAt<900){event.preventDefault();event.stopImmediatePropagation();return}
  if(event.type==='pointerup'){lastAgendaEditId=id;lastAgendaEditAt=now}
  else if(event.detail===0||id!==lastAgendaEditId||now-lastAgendaEditAt>=900){lastAgendaEditId=id;lastAgendaEditAt=now}
  event.preventDefault();event.stopImmediatePropagation();
  edit(id).catch(error=>{console.error('No se pudo abrir la reserva',error);reservationEditFeedback('No se pudo abrir la reserva. Pulsa de nuevo «Editar reserva».','agenda')});
}
const agendaEditRoot=$('agenda');
if(agendaEditRoot){
  agendaEditRoot.addEventListener('pointerup',handleAgendaEditActivation,true);
  agendaEditRoot.addEventListener('click',handleAgendaEditActivation,true);
}
return {openNew,closeQuick,example,createQuick,close,save,loadAgenda,edit,printContract,cancelReservation,collected,reservationDate,getAgendaSnapshot:agendaSnapshot,snapshotAlreadyDoneChanges,agendaLocation,agendaPlace,returnLocationNeedsAttention,__coreEdit:edit,__coreVersion:'20260918-stable1'};
})();

