(function(){
'use strict';
const $=id=>document.getElementById(id);
const documentId='customer_document';
const lookupFields={
 customer_name:'name',customer_phone:'phone',customer_document:'document',customer_email:'email'
};
const identity=Object.keys(lookupFields);
const dates=['customer_birth_date','license_issue','license_expiry'];
const license=['driving_license','license_issued_by','license_issue','license_expiry'];
const basic=['customer_name',documentId,'customer_phone','customer_email','customer_nationality','customer_birth_date'];
const address=['customer_address','customer_address_line','customer_address_city_postal'];
const fields=new Set([...basic,...license,...address]);
const delay=300;
let current=null,serial=0,writes=0;
function value(id){return $(id)?.value||''}
function clean(v){return String(v??'').trim()}
function nameKey(v){return clean(v).normalize('NFD').replace(/\p{M}/gu,'').replace(/\s+/gu,' ').toLowerCase()}
function placeholder(v){return /^(?:pendiente(?: larios rental)?|integracion integracion|larios rental)$/.test(nameKey(v))}
function docKey(v){return clean(v).normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g,'')}
function phoneDigits(v){
 const text=clean(v);
 if(!/^([+]|00)?[0-9][0-9\s().-]*$/.test(text))return '';
 const digits=text.replace(/\D/g,'');
 return text.startsWith('00')?digits.slice(2):digits;
}
function phoneKey(v){
 const digits=phoneDigits(v);
 if(!/^(?:[+]|00)/.test(clean(v))){
  if(digits.length===9)return '34'+digits;
  if(digits.length<10)return '';
 }
 return /^[1-9]\d{7,14}$/.test(digits)?digits:'';
}
function lookup(id){
 const query=clean(value(id));
 if(query.length>160)return null;
 if(id==='customer_name'&&(placeholder(query)||nameKey(query).length<3||!/\p{L}/u.test(query)))return null;
 if(id==='customer_phone'&&phoneDigits(query).length<4)return null;
 if(id===documentId&&docKey(query).length<4)return null;
 if(id==='customer_email'&&query.length<3)return null;
 return {p_field:lookupFields[id],p_query:query};
}
function identityKey(id,v){
 if(id==='customer_phone')return phoneKey(v)||phoneDigits(v);
 if(id===documentId)return docKey(v);
 return id==='customer_email'?clean(v).toLowerCase():nameKey(v);
}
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
function clearSuggestions(){
 const n=$('lrReturningCustomerChoices');
 if(n){n.replaceChildren();n.hidden=true;n.style.display='none'}
}
function suggest(s,rows,message){
 clearSuggestions();
 if(!active(s)||!rows?.length){status(s,message||'');return}
 status(s,message||(rows.length>1?'Selecciona una de las coincidencias.':'Selecciona la ficha del cliente.'));
 let list=$('lrReturningCustomerChoices');
 if(!list){
  list=document.createElement('div');list.id='lrReturningCustomerChoices';
  list.setAttribute('role','group');list.setAttribute('aria-label','Clientes coincidentes');
  list.style.cssText='grid-column:1/-1;gap:4px;max-height:14rem;overflow:auto';
  $('lrReturningCustomerStatus').insertAdjacentElement('afterend',list);
 }
 list.hidden=false;list.style.display='grid';
 for(const row of rows){
  const button=document.createElement('button');button.type='button';
  button.style.cssText='text-align:left;padding:8px 10px;background:#f8fafc;color:#0f172a;border:1px solid #cbd5e1;border-radius:6px;white-space:normal';
  const details=[row.phone_tail&&'Tel. …'+row.phone_tail,row.document_tail&&'Doc. …'+row.document_tail,row.masked_email].filter(Boolean);
  button.textContent=[row.name,...details].join(' · ');
  button.addEventListener('click',()=>void select(s,row.id,button));
  list.append(button);
 }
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
 }else setField('customer_address',free);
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
function conflicts(id,entered,saved){
 if(!hasExisting(id,entered)||!clean(saved))return false;
 const a=identityKey(id,entered),b=identityKey(id,saved);
 if(!a||!b||a===b)return false;
 if(id==='customer_name')return !a.split(' ').every(part=>b.includes(part));
 if(id==='customer_phone'&&!phoneKey(entered))return !b.includes(a);
 if(id===documentId&&a.length<b.length&&!/^(?:[XYZ]\d{7}|\d{8})[A-Z]$/.test(a))return !b.includes(a);
 if(id==='customer_email'&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a))return !b.includes(a);
 return true;
}
function apply(s,customer,before,selected=false,rows=[]){
 const conflicting=identity.some(id=>conflicts(id,value(id),customer[id]));
 if(conflicting&&!selected){
  suggest(s,rows,'Los datos escritos apuntan a otra ficha. Selecciona el cliente para confirmar.');
  return;
 }
 const allowed=isBike()?basic.filter(id=>id!=='customer_birth_date'):[...basic,...license];
 for(const id of allowed){
  const e=inputField(id);if(!e||e.value!==before[id])continue;
  const v=display(id,e,customer[id]);
  const entered=hasExisting(id,e.value);
  const same=entered&&identity.includes(id)&&identityKey(id,e.value)===identityKey(id,v);
  if(same||(!v&&!(selected&&conflicting)))continue;
  const partial=entered&&identity.includes(id)&&!conflicts(id,e.value,v);
  if(!selected&&!partial&&(entered||s.dirty.has(id)))continue;
  const previous=e.value;
  setField(id,v);
  if(e.value!==previous){
   s.dirty.delete(id);
   s.managed.set(id,{previous,written:e.value});
  }
 }
 if(!isBike()&&(clean(customer.customer_address)||customer.customer_address_parts||(selected&&conflicting))&&
    address.every(id=>value(id)===before[id]&&(selected||(!s.dirty.has(id)&&!value(id))))){
  const previous=addressSnapshot(),previousParts=window.LariosAddress?.read?.();
  setAddress(customer.customer_address_parts,clean(customer.customer_address));
  const written=addressSnapshot();
  if(written.some((v,i)=>v!==previous[i])){
   for(const id of address)s.dirty.delete(id);
   s.address={previous,previousParts,written};
  }
 }
 s.profile=Object.fromEntries(identity.map(id=>[id,identityKey(id,value(id))]));
 clearSuggestions();
 status(s,customer.expired_license&&!isBike()?'Cliente encontrado. El permiso anterior está caducado. Introduce el vigente.':
   (s.managed.size||s.address?'Datos del cliente completados.':'Cliente encontrado. Se mantienen los datos ya escritos.'));
}
function cancel(s){clearTimeout(s.timer);s.timer=null;serial++;}
function snapshot(){return Object.fromEntries([...fields].map(id=>[id,value(id)]))}
async function request(s,args){
 return api('rpc/app_search_reservation_customers',{method:'POST',
  body:JSON.stringify({p_contract_id:s.contractId,...args})});
}
async function select(s,id,button){
 if(!active(s)||!id||!button.isConnected)return;
 cancel(s);
 const mark=serial,before=snapshot();
 for(const choice of button.parentElement.children)choice.disabled=true;
 status(s,'Cargando ficha…');
 try{
  const reply=await request(s,{p_customer_id:id});
  if(!active(s)||mark!==serial)return;
  if(reply?.status==='match'&&reply.customer){
   apply(s,reply.customer,before,true);
   inputField(s.lookupId)?.focus();
  }else{
   clearSuggestions();
   status(s,'La ficha ya no está disponible.');
  }
 }catch{
  if(!active(s)||mark!==serial||!button.isConnected)return;
  for(const choice of button.parentElement.children)choice.disabled=false;
  status(s,'No se ha podido abrir la ficha. Pulsa de nuevo para reintentar.');
 }
}
function schedule(s,id){
 cancel(s);
 clearSuggestions();
 const query=lookup(id);
 if(!active(s)||!query||typeof api!=='function')return;
 s.lookupId=id;
 const mark=serial;
 s.timer=setTimeout(async()=>{
  if(!active(s)||mark!==serial)return;
  const before=snapshot();
  try{
   const reply=await request(s,query);
   if(!active(s)||mark!==serial||lookup(id)?.p_query!==query.p_query)return;
   if(reply?.status==='match'&&reply.customer)apply(s,reply.customer,before,false,reply.customers);
   else if(reply?.status==='suggestions')suggest(s,reply.customers);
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
 if(!identity.includes(id))return;
 const entered=value(id);
 if(s.lastLookup?.id===id&&s.lastLookup.entered===entered)return;
 s.lastLookup={id,entered};
 if(s.profile){
  if(identityKey(id,value(id))===s.profile[id])return;
  restoreAutoFields(s,id);
 }
 status(s,'');schedule(s,id);
}
function initialLookup(s){
 if(current!==s||s.profile)return;
 const id=['customer_document','customer_phone','customer_email','customer_name'].find(id=>lookup(id));
 if(id)schedule(s,id);
}
document.addEventListener('keydown',e=>{
 if(!current||!active(current))return;
 const list=$('lrReturningCustomerChoices');
 if(e.key==='Escape'&&(e.target?.id===current.lookupId||list?.contains(e.target))){
  cancel(current);clearSuggestions();status(current,'');
 }else if(e.key==='ArrowDown'&&e.target?.id===current.lookupId&&list&&!list.hidden){
  e.preventDefault();list.querySelector('button:not([disabled])')?.focus();
 }
});
document.addEventListener('input',onedit);
document.addEventListener('change',onedit);
document.addEventListener('compositionend',onedit);
document.addEventListener('larios:reservation-opened',e=>{
 const id=String(e.detail?.id||e.detail?.record?.id||''), form=$('reservationForm');
 if(!form||!id||e.detail?.record?.status!=='draft'){
  if(current){cancel(current);clearSuggestions();const n=$('lrReturningCustomerStatus');if(n){n.textContent='';n.hidden=true}}
  current=null;return;
 }
 if(current?.contractId===id&&current.form===form){
  const s=current;queueMicrotask(()=>initialLookup(s));
  return;
 }
 if(current)cancel(current);
 clearSuggestions();
 const s={contractId:id,form,dirty:new Set(),managed:new Map(),address:null,profile:null,timer:null};
 current=s;
 const n=$('lrReturningCustomerStatus');if(n){n.textContent='';n.hidden=true}
 // Scanner and address modules hydrate synchronously during the same event.
 queueMicrotask(()=>initialLookup(s));
});
})();
