(function(){
'use strict';
const $=id=>document.getElementById(id);
const identity=['customer_phone','customer_email','customer_name'];
const documentId='customer_document';
const dates=['customer_birth_date','license_issue','license_expiry'];
const license=['driving_license','license_issued_by','license_issue','license_expiry'];
const basic=['customer_name',documentId,'customer_phone','customer_email','customer_nationality','customer_birth_date'];
const address=['customer_address','customer_address_line','customer_address_city_postal'];
const fields=new Set([...basic,...license,...address]);
const delay=520;
let current=null,serial=0,writes=0;
function value(id){return $(id)?.value||''}
function clean(v){return String(v??'').trim()}
function nameKey(v){return clean(v).normalize('NFD').replace(/\p{M}/gu,'').replace(/\s+/gu,' ').toLowerCase()}
function placeholder(v){return /^(?:pendiente(?: larios rental)?|integracion integracion|larios rental)$/.test(nameKey(v))}
function docKey(v){return clean(v).normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g,'')}
function phoneKey(v){
 const text=clean(v);if(!/^([+]|00)?[0-9][0-9\s().-]*$/.test(text))return '';
 let n=text.replace(/\D/g,'');if(text.startsWith('00'))n=n.slice(2);
 if(!/^(?:[+]|00)/.test(text))return n.length===9?'34'+n:'';
 return /^[1-9]\d{7,14}$/.test(n)?n:'';
}
function ids(){
 const phone=clean(value(identity[0])),email=clean(value(identity[1])),n=clean(value(identity[2])),name=placeholder(n)?'':n;
 const keys={phone:phoneKey(phone),email:email.toLowerCase(),name:nameKey(name)};
 if(phone&&!keys.phone||email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||
    name&&(!/\p{L}+\s+\p{L}+/u.test(keys.name)||keys.name.length<4))return null;
 return keys.phone||keys.email||keys.name?{phone,email,name,token:JSON.stringify(keys)}:null;
}
function identityKey(id,v){return id===identity[0]?phoneKey(v):id===identity[1]?clean(v).toLowerCase():nameKey(v)}
function inputField(id){const e=$(id);return e&&current?.form.contains(e)?e:null}
function active(s){
 return current===s&&s.form.isConnected&&s.form===$('reservationForm')&&
        String(window.LariosCurrentContractId||'')===s.contractId&&
        !$('reservation')?.classList.contains('hidden')&&s.form.dataset.contractStatus==='draft';
}
function status(s,t){
 if(!active(s))return;
 let n=$('lrReturningCustomerStatus');
 if(!n&&t){
  const at=inputField('customer_name');
  if(!at)return;
  n=document.createElement('p');n.id='lrReturningCustomerStatus';n.setAttribute('role','status');
  n.style.cssText='grid-column:1/-1;margin:0;color:#475569;font-size:.8rem';
  at.insertAdjacentElement('afterend',n);
 }
 if(n){n.textContent=t||'';n.hidden=!t;}
}
function emit(e){
 e.dispatchEvent(new Event('input',{bubbles:true}));
 e.dispatchEvent(new Event('change',{bubbles:true}));
}
function setField(id,value){
 const e=inputField(id);if(!e||e.disabled||e.readOnly)return;
 if(e.value===value)return;
 writes++;
 try{e.value=value;emit(e)}finally{writes--}
}
function display(id,e,v){
 const iso=clean(v);if(!dates.includes(id))return iso;
 const m=iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
 if(!m)return '';
 return e.type==='date'?iso:m[3]+'/'+m[2]+'/'+m[1];
}
function hasExisting(id,v){return !!clean(v)&&!(id==='customer_name'&&placeholder(v))}
function addressSnapshot(){return address.map(value)}
function setAddress(parts,free){
 const helper=window.LariosAddress;
 if(helper?.setParts){
  writes++;
  try{helper.setParts(parts&&typeof parts==='object'?parts:{street:free||'',number:'',city_postal:''});}
  finally{writes--;}
 }else if(free)setField('customer_address',free);
}
function restoreAutoFields(s,except){
 const keys=[...s.managed];
 s.managed.clear();
 for(const [id,m] of keys)if(id!==except&&value(id)===m.written&&!s.dirty.has(id))setField(id,m.previous);
 const ad=s.address;s.address=null;
 if(ad){
  const values=addressSnapshot();
  if(values.every((v,i)=>v===ad.written[i])&&!address.some(id=>s.dirty.has(id))) {
   setAddress(ad.previousParts,ad.previous[0]);
   // Use old visible address verbatim even if an older form lacked a snapshot.
   if(!ad.previousParts&&ad.previous[0]&&value('customer_address')!==ad.previous[0])
     setField('customer_address',ad.previous[0]);
  }else if(inputField(address[1])&&inputField(address[2])){
   // Preserve the staff edit, but remove an untouched address fragment put there by us.
   const before=[1,2].map((i)=>s.dirty.has(address[i])||values[i]!==ad.written[i]?values[i]:ad.previous[i]);
   setAddress({street_number:before[0],city_postal:before[1]},'');
  }
 }
 s.profile=null;
}
function isBike(){return /^(?:BICI(?:CLETA)?|E-?BIKE|B1|B2|C11)$/.test(clean(value('vehicle_group')).toUpperCase().replace(/\s/g,''))}
function apply(s,customer,before){
 const rawDoc=docKey(value(documentId)),savedDoc=docKey(customer[documentId]);
 if(rawDoc&&savedDoc&&rawDoc!==savedDoc){status(s,'El documento no coincide. No se han completado datos.');return;}
 const allowed=isBike()?basic.filter(id=>id!=='customer_birth_date'):[...basic,...license];
 for(const id of allowed){
  const e=inputField(id),v=e&&display(id,e,customer[id]);
  if(!v||s.dirty.has(id)||e.value!==before[id]||hasExisting(id,e.value))continue;
  const previous=e.value;
  setField(id,v);
  if(e.value!==previous)s.managed.set(id,{previous,written:e.value,key:identityKey(id,e.value)});
 }
 if(!isBike()&&(clean(customer.customer_address)||customer.customer_address_parts)&&
    address.every(id=>!s.dirty.has(id)&&!value(id)&&value(id)===before[id])){
  const previous=addressSnapshot(),previousParts=window.LariosAddress?.read?.();
  setAddress(customer.customer_address_parts,clean(customer.customer_address));
  const written=addressSnapshot();
  if(written.some((v,i)=>v!==previous[i]))s.address={previous,previousParts,written};
 }
 s.profile={keys:Object.fromEntries(identity.map(id=>[id,identityKey(id,customer[id])])),doc:savedDoc};
 status(s,customer.expired_license&&!isBike()?'Cliente encontrado. El permiso anterior está caducado; introduce el vigente.':
   (s.managed.size||s.address?'Datos del cliente completados.':'Cliente encontrado. Se mantienen los datos ya escritos.'));
}
function cancel(s){clearTimeout(s.timer);s.timer=null;serial++;}
function schedule(s){
 cancel(s);
 if(!active(s)||!ids())return;
 const mark=serial;
 s.timer=setTimeout(async()=>{
  if(!active(s)||mark!==serial)return;
  const q=ids();if(!q)return;
  if(s.profile)return;
  const before=Object.fromEntries([...fields].map(id=>[id,value(id)]));
  try{
   if(typeof api!=='function')return;
   const reply=await api('rpc/app_find_returning_customer',{method:'POST',
     body:JSON.stringify({p_contract_id:s.contractId,p_phone:q.phone||null,p_email:q.email||null,p_name:q.name||null})});
   if(!active(s)||mark!==serial||ids()?.token!==q.token)return;
   if(reply?.status==='match'&&reply.customer&&typeof reply.customer==='object')apply(s,reply.customer,before);
   else if(reply?.status==='ambiguous')status(s,'Hay varias coincidencias. Añade el teléfono o email completo.');
   else if(reply?.status==='conflict')status(s,'Los datos no coinciden con la misma ficha. Revisa antes de continuar.');
   else status(s,'');
  }catch{if(active(s)&&mark===serial)status(s,'No se ha podido buscar la ficha. Puedes seguir rellenando la reserva.');}
 },delay);
}
function onedit(e){
 if(writes||e.isComposing)return;
 const s=current,id=e.target?.id;
 if(!s||!active(s)||!fields.has(id)||!s.form.contains(e.target))return;
 const managed=s.managed.get(id);
 if(managed&&managed.written===value(id))return;
 s.dirty.add(id);s.managed.delete(id);
 if(identity.includes(id)||id===documentId){
  if(s.profile){
   const changed=id===documentId?docKey(value(id))!==s.profile.doc:
      identityKey(id,value(id))!==s.profile.keys[id];
   if(!changed)return;
   restoreAutoFields(s,id);
  }
  status(s,'');schedule(s);
 }
}
document.addEventListener('input',onedit);
document.addEventListener('change',onedit);
document.addEventListener('compositionend',onedit);
document.addEventListener('larios:reservation-opened',e=>{
 const id=String(e.detail?.id||e.detail?.record?.id||''), form=$('reservationForm');
 if(!form||!id||e.detail?.record?.status!=='draft'){
  if(current){cancel(current);const n=$('lrReturningCustomerStatus');if(n){n.textContent='';n.hidden=true}}
  current=null;return;
 }
 if(current?.contractId===id&&current.form===form){
  if(!current.profile)queueMicrotask(()=>{if(current?.contractId===id)schedule(current)});
  return;
 }
 if(current)cancel(current);
 const s={contractId:id,form,dirty:new Set(),managed:new Map(),address:null,profile:null,timer:null};
 current=s;
 const n=$('lrReturningCustomerStatus');if(n){n.textContent='';n.hidden=true}
 // Scanner and address modules hydrate synchronously during the same event.
 queueMicrotask(()=>{if(current===s)schedule(s)});
});
})();
