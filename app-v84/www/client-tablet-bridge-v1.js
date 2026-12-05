(function(){'use strict';
var currentJob=null,pollTimer=null,devices=[],activeContractId=null,sentSnapshot=null,latestClientResponse={},liveViewOpen=false,jobCompleted=false;
var officeMerge=null,completionMessage='',editorSequence=0,applying=false,editorSignatureTouched=false;
var completedByContract=new Map();
var moneyFields=new Set(['insurance_total','franchise','contract_total','rental_price','young_driver_amount','discount_percent','rental_days','vehicle_quantity']);
var editFields=['terms_accepted','customer_phone','customer_email','customer_address','customer_address_line','customer_address_city_postal','full_insurance','insurance_total','franchise','contract_total','service_email_notice_acknowledged'];
var priceFields=['full_insurance','insurance_total','franchise','contract_total','rental_price','rental_days','vehicle_group','vehicle_quantity','tariff94','young_driver','young_driver_amount','discount_percent','customer_birth_date','pickup_date','pickup_time','return_date','return_time','return_location','additional_name','additional_birth_date','additional_driving_license','additional_license_issued_by','additional_license_issue','additional_license_expiry'];
var agreementFields=priceFields.concat(['customer_name','customer_document','customer_nationality','driving_license','license_issued_by','license_issue','license_expiry','additional_document','additional_nationality','assigned_vehicle_group','vehicle_plate','vehicle_model','vehicle_color','pickup_location']);
function $(id){return document.getElementById(id)}
function controlValue(e){
  if(!e)return undefined;
  if(e.type==='checkbox'||e.type==='radio')return e.checked;
  var value=String(e.value||'').trim();
  if((moneyFields.has(e.id)||/(?:_qty|_price)$/.test(e.id))&&value&&Number.isFinite(Number(value.replace(',','.'))))return Number(value.replace(',','.'));
  if(e.type==='time'&&/^\d{2}:\d{2}:00$/.test(value))return value.slice(0,5);
  return value;
}
function equivalent(e,value){
  if(e?.type==='checkbox'||e?.type==='radio')return controlValue(e)===value;
  return String(controlValue(e)??'')===String(value??'').trim();
}
function needsAgreementCheck(key){return agreementFields.includes(key)||!editFields.includes(key)}
function agreementValues(){return [...snapshotOffice('').fields.entries()].filter(x=>needsAgreementCheck(x[0])&&typeof x[0]==='string').sort((a,b)=>a[0].localeCompare(b[0]))}
function matchesAgreement(merge){
  var now=snapshotOffice('').fields;
  return [...new Set([...merge.fields.keys(),...now.keys()])].every(k=>!needsAgreementCheck(k)||(!merge.dirty.has(k)&&merge.fields.get(k)===now.get(k)));
}
function signedResponse(r){return r?.data_checked===true&&r?.accepted_terms===true&&/^data:image\/png;base64,[a-z0-9+/=]+$/i.test(r.signature_data_url||'')&&Number.isFinite(Date.parse(r.accepted_terms_at||''))}
function storedConsentKey(id){return 'lr_tablet_consent_binding_'+id}
async function consentFingerprint(){
  if(!window.crypto?.subtle||!window.TextEncoder)return '';
  var bytes=new TextEncoder().encode(JSON.stringify(agreementValues()));
  var hash=await window.crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
async function saveBinding(id,r){
  if(!signedResponse(r))return;
  try{
    var hash=await consentFingerprint();
    if(hash)sessionStorage.setItem(storedConsentKey(id),JSON.stringify({hash:hash,at:r.accepted_terms_at}));
  }catch(_){}
}
function receiptNotice(response){
  var field=$('terms_accepted');
  if(!field||!signedResponse(response))return;
  var note=$('lrTabletReceiptNote');
  if(!note){note=document.createElement('p');note.id='lrTabletReceiptNote';note.className='notice';note.setAttribute('role','status');(field.closest('label')||field).insertAdjacentElement('afterend',note)}
  note.textContent='La tablet envió una firma y la aceptación, pero no se ha podido comprobar que correspondan a esta versión de la reserva. No se han aplicado. Vuelve a enviar la reserva a la tablet para confirmar.';
}
function recordResponse(record){
  var p=Object.assign({},record?.app_payload||{},record||{});
  return {data_checked:p.client_data_checked,accepted_terms:p.client_terms_accepted,accepted_terms_at:p.client_terms_accepted_at,signature_data_url:p.client_signature_data_url};
}

function officeControls(){return [...new Set(editFields.concat(agreementFields))].map($).filter(Boolean).concat(Array.from(document.querySelectorAll('#reservationForm .extrasTable input, #reservationForm [id^="v2_"], #reservationForm [id^="fx_"]')).filter(function(e){return /^(INPUT|SELECT)$/.test(e.tagName)}));}
function snapshotOffice(id){
  var fields=new Map();
  officeControls().forEach(function(e){fields.set(e.id||e,controlValue(e))});
  return{fields:fields,dirty:new Set(),contractId:id,form:$('reservationForm')};
}
function clearTabletTerms(form){
  if(!form)return;
  delete form.dataset.clientTermsAccepted;
  delete form.dataset.clientTermsAcceptedAt;
  delete form.dataset.clientTermsContractId;
  delete form.dataset.clientDataChecked;
  delete form.dataset.clientSignatureDataUrl;
  delete form.dataset.clientSignatureDrawn;
}
function tabletTermsAcceptedAt(){
  var form=$('reservationForm');
  if(!$('terms_accepted')?.checked||!form?.dataset.clientTermsContractId||
     form.dataset.clientTermsContractId!==String(window.LariosCurrentContractId||''))return '';
  return form.dataset.clientTermsAcceptedAt||'';
}
function trackOfficeEdit(e){
  var field=e.target,key=field?.id||field;
  if(applying)return;
  if(key==='terms_accepted'&&!field.checked){
    clearTabletTerms($('reservationForm'));
    try{sessionStorage.removeItem(storedConsentKey(window.LariosCurrentContractId||''));}catch(_){}
  }
  // Existing pricing and hydration modules dispatch synthetic changes. Keep
  // true operator touches, but compare the final, canonical field values for
  // programmatic updates (e.g. 78 becoming 78.00 or unchanged extras rebuilt).
  if(officeMerge&&!jobCompleted&&String(window.LariosCurrentContractId||'')===String(officeMerge.contractId)&&officeMerge.fields.has(key)&&
     (e.isTrusted||!needsAgreementCheck(key)))officeMerge.dirty.add(key);
}
document.addEventListener('input',trackOfficeEdit,true);
document.addEventListener('change',trackOfficeEdit,true);
function val(id){return String($(id)?.value||'').trim()}
function num(id){return Number(String($(id)?.value||'0').replace(',','.'))||0}
function checked(id){return!!$(id)?.checked}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
async function rpc(name,body){
  var r=await fetch(cfg.supabaseUrl+'/rest/v1/rpc/'+name,{
    method:'POST',
    headers:{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(body||{})
  });
  var d=null;try{d=await r.json()}catch(e){}
  if(!r.ok)throw new Error((d&&d.message)||'No se pudo conectar con la tablet');
  return d;
}
function extrasText(){var parts=[];document.querySelectorAll('.extrasTable input[type=checkbox]:checked').forEach(function(e){var label=e.closest('label')?.textContent||e.getAttribute('aria-label')||'';if(label.trim())parts.push(label.trim())});return parts.join(', ')}
function groupCode(){return (val('assigned_vehicle_group')||val('vehicle_group')||window.LariosCurrentContract?.category||'').toUpperCase().replace(/^GRUPO\s+/,'').replace(/[_ ]/g,'-')}
function categoryKey(){
  var g=groupCode(),simple=g.replace(/[^A-Z0-9]/g,'');
  if(/^(?:G|MOTO)?50(?:CC)?$/.test(simple)||simple==='M1')return '50cc';
  if(/^(?:G|MOTO)?125(?:CC)?$/.test(simple)||simple==='M2')return '125cc';
  if(/^(EBIKE|BICIELECTRICA|BICICLETAELECTRICA|C11|B2)$/.test(simple))return 'E-BIKE';
  if(/^(BICI|BICICLETA|BICINORMAL|B1)$/.test(simple))return 'BICICLETA';
  return g?'Grupo '+g:'';
}
async function insuranceQuote(){
  var key=categoryKey().toUpperCase(),days=Math.max(1,Number(val('rental_days')||1)||1);
  var fallback={quote:num('insurance_total'),franchise:num('franchise')};
  try{
    var r=await fetch(cfg.supabaseUrl+'/rest/v1/pricing?select=category,insurance_first_day,insurance_extra_day,franchise&active=eq.true',{headers:{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token}});
    if(!r.ok)return fallback;
    var rows=await r.json(),row=rows.find(function(x){return String(x.category||'').toUpperCase()===key});
    if(!row)return fallback;
    return{quote:Number(row.insurance_first_day||0)+Math.max(0,days-1)*Number(row.insurance_extra_day||0),franchise:Number(row.franchise||0)};
  }catch(e){return fallback}
}
async function snapshot(){
  var parts=window.LariosAddress?.payload?.()||{};
  var values={
    contract_id:window.LariosCurrentContractId||'',
    contract_number:document.querySelector('#reservationTitle')?.textContent?.match(/\d{4,}/)?.[0]||'',
    customer_name:val('customer_name'),
    customer_document:val('customer_document'),
    customer_birth_date:val('customer_birth_date'),
    customer_phone:val('customer_phone'),
    customer_email:val('customer_email'),
    customer_address:val('customer_address'),...parts,
    driving_license:val('driving_license'),
    license_issued_by:val('license_issued_by'),
    license_issue:val('license_issue'),
    license_expiry:val('license_expiry'),
    vehicle_group:val('vehicle_group'),
    assigned_vehicle_group:val('assigned_vehicle_group'),
    category:window.LariosCurrentContract?.category||'',
    vehicle_type:window.LariosCurrentContract?.vehicle_type||'',
    vehicle_model:val('vehicle_model'),
    vehicle_plate:val('vehicle_plate'),
    pickup_date:val('pickup_date'),
    pickup_time:val('pickup_time'),
    pickup_location:val('pickup_location'),
    return_date:val('return_date'),
    return_time:val('return_time'),
    return_location:val('return_location'),
    rental_days:val('rental_days'),
    rental_price:num('rental_price'),
    full_insurance:checked('full_insurance'),
    service_email_notice_acknowledged:checked('service_email_notice_acknowledged'),
    insurance_total:num('insurance_total'),
    total:num('contract_total'),
    extras:extrasText(),
    conditions_url:'https://www.lariosrental.com/condiciones-generales/'
  };
  var p=await insuranceQuote();
  var rules=window.LariosTabletVehicleRules;
  var allowed=!rules||rules.allowsFull(values);
  return Object.assign(values,{full_insurance:allowed&&values.full_insurance,full_insurance_quote:allowed?p.quote:0,franchise:rules?.standardFranchise({...values,franchise:p.franchise})??p.franchise});
}
function modal(){var m=$('lrTabletModal');if(m)return m;m=document.createElement('div');m.id='lrTabletModal';m.innerHTML='<div class="lrTabletShade"></div><div class="lrTabletBox"><button class="lrTabletX" type="button">×</button><h2>Tablets de oficina</h2><div id="lrTabletBody"></div></div>';document.body.appendChild(m);m.querySelector('.lrTabletX').onclick=closeModal;m.querySelector('.lrTabletShade').onclick=closeModal;return m}
function closeModal(){var m=$('lrTabletModal');if(m)m.classList.remove('show')}
function setBody(html){modal().classList.add('show');$('lrTabletBody').innerHTML=html}
function fresh(x){return!!x&&Date.now()-new Date(x).getTime()<20000}
function currentEditorMatches(){var section=$('reservation');return !!activeContractId&&String(window.LariosCurrentContractId||'')===String(activeContractId)&&section&&!section.classList.contains('hidden')}
function addressText(r){var p=r&&r.customer_address_parts||{},street=[p.street||'',p.number||''].filter(Boolean).join(' '),city=[p.city||'',p.postal_code||''].filter(Boolean).join(' ');return [street,city].filter(Boolean).join(', ')||r?.customer_address||''}
function liveRow(label,value){return '<div class="lrTabletLiveRow"><span>'+esc(label)+'</span><b>'+esc(value||'—')+'</b></div>'}
function liveMarkup(r){r=r||{};var insurance=typeof r.full_insurance==='boolean'?(r.full_insurance?'Seguro completo':'Seguro estándar'):'Aún sin elegir';var terms=r.accepted_terms?'Aceptadas':'Pendiente';var signature=r.has_signature?'Firma iniciada':'Pendiente';return '<div id="lrTabletLiveContent">'+liveRow('Teléfono',r.customer_phone)+liveRow('Email',r.customer_email)+liveRow('Domicilio',addressText(r))+liveRow('Seguro mostrado',insurance)+liveRow('Total mostrado',r.total==null?'':money(r.total))+liveRow('Condiciones',terms)+liveRow('Firma',signature)+'<div class="lrTabletLiveFoot">Actualizado en directo · la pantalla se refresca automáticamente</div></div>'}
function refreshLiveView(r){if(r)latestClientResponse=r;var slot=$('lrTabletLiveContent');if(slot)slot.outerHTML=liveMarkup(latestClientResponse)}
function showLiveView(){if(!activeContractId||!currentJob)return alert('Primero envía la reserva a una tablet.');liveViewOpen=true;setBody('<div class="lrTabletLiveTitle">Datos que está completando el cliente</div><div id="lrTabletLiveState" class="lrTabletState">'+(jobCompleted?esc(completionMessage||'✓ Datos recibidos'):'Esperando actividad de la tablet…')+'</div>'+liveMarkup(latestClientResponse));}
async function showTabletPicker(){
  try{
    setBody('<div class="lrTabletState">Buscando tablets…</div>');
    var d=await rpc('app_tablet_list_devices',{});
    devices=(Array.isArray(d)?d:[]).filter(function(x){return fresh(x.last_seen_at)});
    var html='<div class="lrTabletHint">Selecciona la tablet a la que quieres enviar este contrato:</div>';
    if(!devices.length){
      html+='<div class="lrTabletState">No hay ninguna tablet conectada ahora mismo.</div><div class="lrTabletHint">Abre <b>cliente.html</b> en el iPad y espera unos segundos.</div>';
    }else{
      devices.forEach(function(x){
        html+='<button type="button" class="lrTabletDevice" data-id="'+esc(x.id)+'"><b>'+esc((x.label||'Tablet')+' · '+(x.pair_code||''))+'</b><span>'+(fresh(x.last_seen_at)?'Disponible':'Conectada')+'</span></button>';
      });
    }
    setBody(html);
    document.querySelectorAll('.lrTabletDevice').forEach(function(b){b.onclick=function(){sendToTablet(b.dataset.id)}});
  }catch(e){setBody('<div class="lrTabletError">'+esc(e.message)+'</div>')}
}
async function sendToTablet(deviceId){
  var id=window.LariosCurrentContractId;
  if(!id)return alert('Abre primero una reserva.');
  try{
    setBody('<div class="lrTabletState">Enviando contrato…</div>');
    // Both snapshots are taken before the pricing request yields. Keystrokes
    // entered while the tablet assignment is in flight belong to the office.
    var pending=snapshot();
    officeMerge=snapshotOffice(id);jobCompleted=false;
    var merge=officeMerge,snap=await pending;
    if(merge!==officeMerge||String(window.LariosCurrentContractId||'')!==String(id))return;
    var job=await rpc('app_tablet_assign',{p_device_id:deviceId,p_contract_id:id,p_payload:snap});
    if(merge!==officeMerge)return;
    merge.job=job;currentJob=job;
    activeContractId=id;sentSnapshot=snap;latestClientResponse={customer_phone:snap.customer_phone,customer_email:snap.customer_email,customer_address:snap.customer_address,customer_address_parts:snap.customer_address_parts,full_insurance:snap.full_insurance,insurance_total:snap.insurance_total,franchise:snap.franchise,total:snap.total};jobCompleted=false;completionMessage='';liveViewOpen=false;
    ensureViewButton();
    var device=devices.find(function(x){return x.id===deviceId})||{};
    setBody('<div class="lrTabletState lrTabletDone">✓ Enviado a '+esc(device.label||('Tablet '+(device.pair_code||'')))+'</div><div id="lrTabletLive" class="lrTabletState">Cliente completando datos…</div><button type="button" class="lrTabletLiveButton" onclick="LariosClientTablet.viewLive()">Ver lo que rellena el cliente</button>');
    if(pollTimer)clearInterval(pollTimer);
    pollTimer=setInterval(checkStatus,2500);
    checkStatus();
  }catch(e){setBody('<div class="lrTabletError">'+esc(e.message)+'</div>')}
}
async function checkStatus(){
  var job=currentJob,id=activeContractId,merge=officeMerge;
  if(!job||merge?.job!==job||jobCompleted)return;
  try{
    var d=await rpc('app_tablet_job',{p_job_id:job});
    if(job!==currentJob||merge!==officeMerge||jobCompleted)return;
    var s=Array.isArray(d)?d[0]:d;
    if(!s)return;
    var live=$('lrTabletLive');
    if(s.status==='pending'){
      if(live)live.textContent='Cliente completando datos…';
      if(s.response)refreshLiveView(s.response);
      var state=$('lrTabletLiveState');if(state)state.textContent='Cliente completando los datos…';
    }
    if(s.status==='completed'){
      if(pollTimer){clearInterval(pollTimer);pollTimer=null}
      latestClientResponse=Object.assign({},latestClientResponse,s.response||{},{has_signature:!!(s.response&&s.response.signature_data_url)});jobCompleted=true;
      var inEditor=currentEditorMatches()&&merge.form===$('reservationForm');
      var response=s.response||{},result={};
      if(inEditor){
        applying=true;
        try{result=applyResponse(response,merge)}finally{applying=false}
        if(result.agreementApplied)saveBinding(id,response);
      }else if(signedResponse(response))completedByContract.set(String(id),{response:response,merge:merge});

      if(result.agreementChanged)latestClientResponse=Object.assign({},latestClientResponse,{accepted_terms:false,has_signature:false,signature_data_url:''});
      refreshLiveView(latestClientResponse);
      completionMessage=result.agreementChanged?'La reserva cambió en la oficina. Vuelve a enviarla a la tablet para firmar.':result.conflict?'✓ Datos recibidos. Se han respetado los cambios de la oficina.':inEditor?(result.agreementApplied?'✓ Datos y firma recibidos en el contrato':'✓ Datos recibidos. Revisa las condiciones y la firma.'):'✓ Datos recibidos en la reserva enviada.';
      document.dispatchEvent(new CustomEvent('larios:client-tablet-completed',{detail:{contract_id:id}}));
      try{await rpc('app_tablet_ack',{p_job_id:job})}catch(e){}
      if(merge!==officeMerge)return;
      if(live){live.className='lrTabletState '+(result.agreementChanged?'lrTabletError':'lrTabletDone');live.textContent=completionMessage}
      var state=$('lrTabletLiveState');if(state)state.textContent=completionMessage;
    }
  }catch(e){console.warn('Tablet status',e)}
}
function setField(id,value){var e=$(id);if(!e||value==null||equivalent(e,value))return;if(e.type==='checkbox')e.checked=value;else e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}
function signatureCanvas(){return $('signatureCanvas')||$('signature_canvas')||document.querySelector('canvas[data-signature], .signature canvas')}
function trackOfficeSignature(e){
  if(e.target!==signatureCanvas()&&e.target!==$('signatureFull'))return;
  markOfficeSignatureChanged();
}
function markOfficeSignatureChanged(){
  editorSignatureTouched=true;
  var id=String(window.LariosCurrentContractId||'');
  if(officeMerge&&id===String(officeMerge.contractId))officeMerge.dirty.add('signature');
  completedByContract.delete(id);
  try{sessionStorage.removeItem(storedConsentKey(id));}catch(_){}
}
document.addEventListener('click',function(e){
  if(e.target?.closest?.('#sigAccept,[onclick*="LariosContractUX.clearSignature"]'))markOfficeSignatureChanged();
},true);
document.addEventListener('pointerdown',trackOfficeSignature,true);
document.addEventListener('touchstart',trackOfficeSignature,true);
function drawSignature(dataUrl,merge){
  var c=signatureCanvas();
  if(!c||!dataUrl)return false;
  var version=editorSequence;
  var img=new Image();
  img.onload=function(){
    if(version!==editorSequence||String(window.LariosCurrentContractId||'')!==String(merge.contractId)||$('reservation')?.classList.contains('hidden')||
       merge.form!==$('reservationForm')||merge.dirty.has('signature')||c!==signatureCanvas()||!$('terms_accepted')?.checked)return;
    var x=c.getContext('2d');if(!x||!img.width||!img.height)return;
    x.clearRect(0,0,c.width,c.height);var scale=Math.min(c.width/img.width,c.height/img.height),w=img.width*scale,h=img.height*scale;
    x.drawImage(img,(c.width-w)/2,(c.height-h)/2,w,h);c.dataset.clientSignature='1';
  };
  img.src=dataUrl;return true;
}
function applySignedResponse(r,merge){
  var form=merge.form;
  if(!form||!signedResponse(r))return false;
  $('lrTabletReceiptNote')?.remove();
  setField('terms_accepted',true);
  form.dataset.clientDataChecked='1';
  form.dataset.clientTermsAccepted='1';
  form.dataset.clientTermsContractId=String(merge.contractId);
  form.dataset.clientTermsAcceptedAt=new Date(r.accepted_terms_at).toISOString();
  form.dataset.clientSignatureDataUrl=r.signature_data_url;
  form.dataset.clientSignatureDrawn=drawSignature(r.signature_data_url,merge)?'1':'0';
  return true;
}
async function restoreAgreement(record,version){
  var id=String(record?.id||''),status=String(record?.status||'');
  if(!id||status!=='draft'||editorSignatureTouched||String(window.LariosCurrentContractId||'')!==id||version!==editorSequence||$('reservation')?.classList.contains('hidden'))return;
  var deferred=completedByContract.get(id);
  if(deferred){
    // Reopen may already contain the selected coverage persisted by tablet_submit.
    // Compare against the sent agreement plus those three insurance values.
    var merge=deferred.merge,response=deferred.response;
    var expected={...merge,fields:new Map(merge.fields)};
    for(const [key,val] of [['full_insurance',response.full_insurance],['insurance_total',response.insurance_total],['franchise',response.franchise],['contract_total',response.total]]){
      if(expected.fields.has(key)&&typeof val!=='undefined')expected.fields.set(key,val);
    }
    if(matchesAgreement(expected)&&!merge.dirty.has('terms_accepted')&&!merge.dirty.has('signature')){
      var target={contractId:id,form:$('reservationForm'),dirty:new Set()};
      applying=true;
      try{applySignedResponse(response,target)}finally{applying=false}
      completedByContract.delete(id);
      saveBinding(id,response);
      return;
    }
  }
  var r=recordResponse(record);
  receiptNotice(r);
  try{
    var raw=sessionStorage.getItem(storedConsentKey(id));
    if(!raw||!signedResponse(r))return;
    var proof=JSON.parse(raw);
    if(proof.at!==r.accepted_terms_at)return;
    var hash=await consentFingerprint();
    if(!hash||hash!==proof.hash||version!==editorSequence||String(window.LariosCurrentContractId||'')!==id||$('reservation')?.classList.contains('hidden'))return;
    if(hash!==await consentFingerprint()||editorSignatureTouched||version!==editorSequence||String(window.LariosCurrentContractId||'')!==id)return;
    applying=true;
    try{applySignedResponse(r,{contractId:id,form:$('reservationForm'),dirty:new Set()})}finally{applying=false}
  }catch(_){}
}
function expectedPriceValue(k,incoming,merge){
  return merge.fields.has(k)&&typeof incoming==='number'&&Number.isFinite(incoming)&&Number(merge.fields.get(k))!==incoming;
}
function applyResponse(r,merge){
  var base=sentSnapshot||{},conflict=false;
  function untouched(key){var field=typeof key==='string'?$(key):key;return !merge.dirty.has(key)&&merge.fields.get(key)===controlValue(field)}
  function incoming(id,value){if(untouched(id))setField(id,value);else if(controlValue($(id))!==value)conflict=true}
  var addressIds=['customer_address','customer_address_line','customer_address_city_postal'];
  // Compare before merging: selecting coverage on the tablet alone does not
  // make the agreement stale; changing its underlying terms in the office does.
  var currentKeys=officeControls().map(function(e){return e.id||e});
  var agreementChanged=[...new Set([...merge.fields.keys(),...currentKeys])].some(function(key){
    return needsAgreementCheck(key)&&!untouched(key);
  });
  ['customer_phone','customer_email'].forEach(function(id){
    if(typeof r[id]==='string'&&r[id].trim()!==base[id])incoming(id,r[id]);
  });
  var parts=r.customer_address_parts,addressKeys=['street','number','city','postal_code','street_number','city_postal'];
  var hasParts=parts&&typeof parts==='object'&&addressKeys.some(function(k){return typeof parts[k]==='string'});
  var changedAddress=hasParts?addressKeys.some(function(k){return typeof parts[k]==='string'&&parts[k].trim()!==String(base.customer_address_parts?.[k]||'').trim()}):typeof r.customer_address==='string'&&r.customer_address.trim()!==base.customer_address;
  if(changedAddress){
    // Keep an office-edited address together; don't combine a street and city from competing versions.
    if(addressIds.every(untouched)){
      if(hasParts&&window.LariosAddress?.setParts)window.LariosAddress.setParts(parts);
      else setField('customer_address',r.customer_address);
    }else conflict=true;
  }
  var insuranceChanged=typeof r.full_insurance==='boolean'&&
    (r.full_insurance!==merge.fields.get('full_insurance')||
      ['insurance_total','franchise','contract_total'].some(k=>{
        var incomingValue=k==='contract_total'?r.total:r[k];
        return expectedPriceValue(k,incomingValue,merge);
      }));
  if(insuranceChanged){
    // The tablet used the sent pricing context. Do not mix it with office
    // overrides or a different vehicle, period, extras or price basis.
    if(!agreementChanged){
      incoming('full_insurance',r.full_insurance);
      if(typeof r.insurance_total==='number'&&Number.isFinite(r.insurance_total))setField('insurance_total',r.insurance_total);
      if(typeof r.franchise==='number'&&Number.isFinite(r.franchise))setField('franchise',r.franchise);
      if(typeof r.total==='number'&&Number.isFinite(r.total))setField('contract_total',r.total);
    }else conflict=true;
  }
  if(typeof r.service_email_notice_acknowledged==='boolean'&&r.service_email_notice_acknowledged!==base.service_email_notice_acknowledged)incoming('service_email_notice_acknowledged',r.service_email_notice_acknowledged);
  var agreementApplied=false;
  if(!agreementChanged&&untouched('terms_accepted')&&!merge.dirty.has('signature'))agreementApplied=applySignedResponse(r,merge);
  else if(r.accepted_terms||r.signature_data_url)conflict=true;
  return{conflict:conflict,agreementChanged:agreementChanged,agreementApplied:agreementApplied};
}
function ensureViewButton(){var b=$('lrViewTablet'),res=$('reservation'),tb=res&&res.querySelector('.toolbar');if(!tb)return;if(!b){b=document.createElement('button');b.type='button';b.id='lrViewTablet';b.className='lrViewTablet';b.textContent='Ver en directo';b.onclick=showLiveView;var send=$('lrSendTablet');if(send)send.insertAdjacentElement('afterend',b);else tb.appendChild(b)}b.disabled=!currentJob||String(window.LariosCurrentContractId||'')!==String(activeContractId);b.title=b.disabled?'Envía primero esta reserva a una tablet':'Ver los datos que está escribiendo el cliente';}
function ensureButton(){
  var res=$('reservation');
  if(!res||res.classList.contains('hidden'))return;
  var tb=res.querySelector('.toolbar');
  if(!tb)return;
  if(!$('lrSendTablet')){var b=document.createElement('button');b.type='button';b.id='lrSendTablet';b.className='lrSendTablet';b.textContent='Enviar a tablet';b.onclick=showTabletPicker;tb.appendChild(b)}
  ensureViewButton();
}
var style=document.createElement('style');
style.textContent='.lrSendTablet,.lrViewTablet{border:0;border-radius:9px;padding:9px 12px;font-weight:800;white-space:nowrap}.lrSendTablet{margin-left:auto;background:#2563eb;color:white}.lrViewTablet{background:#0f766e;color:white}.lrViewTablet:disabled{background:#cbd5e1;color:#475569}.lrTabletShade{position:fixed;inset:0;background:rgba(17,24,39,.55)}#lrTabletModal{display:none;position:fixed;inset:0;z-index:99999;align-items:center;justify-content:center;padding:20px}#lrTabletModal.show{display:flex}.lrTabletBox{position:relative;background:#fff;border-radius:18px;padding:24px;width:min(520px,100%);max-height:90dvh;overflow:auto;box-shadow:0 22px 55px rgba(0,0,0,.25)}.lrTabletX{position:absolute;right:12px;top:8px;border:0;background:none;font-size:30px}.lrTabletHint{color:#6b7280;font-size:13px;margin:8px 0}.lrTabletState{padding:12px;border-radius:10px;background:#f3f4f6;font-weight:700;margin-top:8px}.lrTabletDone{background:#ecfdf5;color:#065f46}.lrTabletError{background:#fef2f2;color:#991b1b;padding:12px;border-radius:10px}.lrTabletDevice{display:flex;justify-content:space-between;align-items:center;width:100%;padding:13px;margin:8px 0;border:1px solid #d1d5db;border-radius:10px;background:white;text-align:left}.lrTabletDevice span{font-size:12px;color:#6b7280}.lrTabletLiveTitle{font-size:20px;font-weight:900;margin:8px 38px 12px 0}.lrTabletLiveButton{width:100%;margin-top:12px;padding:12px;border:0;border-radius:10px;background:#0f766e;color:#fff;font-weight:900}.lrTabletLiveRow{display:grid;grid-template-columns:38% 62%;gap:8px;padding:11px 4px;border-bottom:1px solid #e5e7eb;font-size:14px}.lrTabletLiveRow span{color:#64748b}.lrTabletLiveRow b{overflow-wrap:anywhere;text-align:right;color:#111827}.lrTabletLiveFoot{padding-top:12px;color:#64748b;font-size:12px}@media(max-width:520px){.lrSendTablet,.lrViewTablet{font-size:11px;padding:8px 7px}.lrTabletBox{padding:18px}}';
document.head.appendChild(style);
document.addEventListener('larios:reservation-opened',function(event){
  var version=++editorSequence;editorSignatureTouched=false;
  clearTabletTerms($('reservationForm'));
  $('lrTabletReceiptNote')?.remove();
  setTimeout(ensureButton,50);
  // Extras and the legacy canvas are hydrated/reset in the same edit-open
  // event. Restore only after those handlers, and only for this exact editor.
  setTimeout(function(){restoreAgreement(event.detail?.record,version)},320);
});
var ob=new MutationObserver(function(){ensureButton()});ob.observe(document.body,{subtree:true,attributes:true,attributeFilter:['class'],childList:true});
setTimeout(ensureButton,700);
window.LariosClientTablet={open:showTabletPicker,status:checkStatus,viewLive:showLiveView,acceptedAt:tabletTermsAcceptedAt};
})();
