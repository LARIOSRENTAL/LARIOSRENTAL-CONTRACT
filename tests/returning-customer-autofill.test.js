const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const path=require('node:path');
const src=process.env.LARIOS_SOURCE||path.resolve(__dirname,'../app-v84/www');
const stable=process.env.LARIOS_STABLE_SOURCE||src;
const T='3fd8ebca-e7f2-4c5a-8b84-e42b2645c291', U='58944ead-13dc-4fb9-8767-de2195a43758';
const returned={status:'match',customer:{customer_id:'prior-profile',customer_name:'María de Prueba',customer_document:'TEST123456',
 customer_phone:'+34600012345',customer_email:'cliente@example.invalid',customer_birth_date:'1992-09-11',customer_nationality:'España',
 customer_address:'Camino de Prueba 15, Málaga 29000',customer_address_parts:{street:'Camino de Prueba',number:'15',city:'Málaga',postal_code:'29000'},
 driving_license:'PERMISO876',license_issued_by:'España',license_issue:'2011-06-10',license_expiry:'2031-06-10',
 unexpected_hidden_field:'no',additional_name:'No trasladar',card_number:'NO-TRANSFER',terms_accepted:true}};
const choices=[{id:'prior-profile',name:'María de Prueba',phone_tail:'2345',document_tail:'3456'},
 {id:'other-profile',name:'María de Ensayo',phone_tail:'7890'}];
const pause=(n=360)=>new Promise(resolve=>setTimeout(resolve,n));
const fields=['customer_name','customer_document','customer_phone','customer_email','customer_address','customer_nationality',
 'customer_birth_date','vehicle_group','driving_license','license_issue','license_expiry','license_issued_by','card_number','additional_name','agency'];
async function fixture({defaultName='Pendiente Larios Rental',isBike=false,route}={}){
 const dom=new JSDOM(`<section id="home"></section><section id="list"></section><section id="reservation" class="hidden"><div class="toolbar"></div>
 <h2 id="reservationTitle"></h2><form id="reservationForm">${fields.map(id=>`<input id="${id}"${id==='customer_birth_date'?' type="date"':''}>`).join('')}
 <input type="checkbox" id="terms_accepted"><canvas id="signatureCanvas"></canvas></form></section>`,
 {url:'https://test.invalid/',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document,$=id=>d.getElementById(id);
 const observer=w.MutationObserver,obs=[];
 w.MutationObserver=class extends observer{constructor(fn){super(fn);obs.push(this)}};
 w.cfg={supabaseUrl:'https://test.invalid',supabasePublishableKey:'unused'};w.token='test';w.scrollTo=()=>{};w.alert=assert.fail;
 w.fetch=async (url,options)=>{
  if(url.endsWith('/rpc/app_contract_record')){
   const p=JSON.parse(options.body),record={id:p.p_contract_id,status:'draft',updated_at:'1',
     customer_name:p.p_contract_id===T?defaultName:'Otro Usuario',customer_phone:'',customer_email:'',customer_document:'',
     customer_nationality:'',customer_address:'',driving_license:'',license_issue:'',license_expiry:'',license_issued_by:'',
     customer_birth_date:'',vehicle_group:isBike?'E-BIKE':'A',card_number:'',agency:'Original'};
   return {ok:true,json:async()=>record};
  }
  if(url.endsWith('/rpc/app_set_contract_fuel'))return {ok:true,json:async()=>true};
  throw Error('unexpected request');
 };
 const calls=[];
 w.api=async (name,options)=>{
  assert.equal(name,'rpc/app_search_reservation_customers');const p=JSON.parse(options.body);calls.push(p);
  return route?route(p):returned;
 };
 for(const name of ['customer-address-v1.js','reservations.js','customer-autofill-v1.js'])
  w.eval(fs.readFileSync(path.join(name==='customer-autofill-v1.js'?src:stable,name),'utf8'));
 d.dispatchEvent(new w.Event('DOMContentLoaded'));
 const edit=id=>w.LariosReservations.edit(id);
 const type=(id,val)=>{
  const e=$(id);e.value=val;e.dispatchEvent(new w.Event('input',{bubbles:true}));
 };
 await edit(T);
 return {w,$,calls,edit,type,close(){obs.forEach(o=>o.disconnect());dom.window.close()}};
}
(async()=>{
 {
  const x=await fixture();try{
   x.type('customer_phone','600012345');await pause();
   assert.deepEqual(x.calls,[{p_contract_id:T,p_field:'phone',p_query:'600012345'}]);
   assert.equal(x.$('customer_name').value,'María de Prueba');
   assert.equal(x.$('customer_email').value,'cliente@example.invalid');
   assert.equal(x.$('customer_phone').value,'600012345','input was used as-is');
   assert.equal(x.$('customer_document').value,'TEST123456');
   assert.equal(x.$('customer_birth_date').value,'1992-09-11');
   assert.equal(x.$('license_issue').value,'10/06/2011');
   assert.equal(x.$('customer_address_line').value,'Camino de Prueba 15');
   assert.equal(x.$('customer_address_city_postal').value,'Málaga 29000');
   assert.equal(x.$('terms_accepted').checked,false);
   assert.equal(x.$('card_number').value,'');
   assert.equal(x.$('additional_name').value,'');
   assert.equal(x.$('agency').value,'Original');
   assert.match(x.$('lrReturningCustomerStatus').textContent,/completados/);
   x.type('customer_address_line','Otra calle 21');
   x.type('customer_phone','611111111');
   assert.equal(x.$('customer_email').value,'');
   assert.equal(x.$('customer_document').value,'');
   assert.equal(x.$('customer_address_line').value,'Otra calle 21');
   assert.equal(x.$('customer_address_city_postal').value,'');
  }finally{x.close()}
 }
 {
  const x=await fixture({route(p){return p.p_customer_id?returned:{status:'suggestions',customers:choices}}});try{
   x.type('customer_name','Maria de Pr');await pause();
   assert.match(x.$('lrReturningCustomerStatus').textContent,/Selecciona/);
   assert.equal(x.$('customer_document').value,'');
   const options=x.$('lrReturningCustomerChoices');
   assert.equal(options.children.length,2);
   const name=x.$('customer_name');
   name.dispatchEvent(new x.w.Event('change',{bubbles:true}));
   assert.equal(options.children.length,2,'blur does not cancel the selectable results');
   options.firstElementChild.click();await pause(20);
   assert.equal(x.calls[1].p_customer_id,'prior-profile');
   assert.equal(name.value,'María de Prueba');
   assert.equal(x.$('customer_document').value,'TEST123456');
   assert.equal(options.hidden,true);
  }finally{x.close()}
 }
 {
  const x=await fixture();try{
   x.type('customer_document','TEST-123 456');await pause();
   assert.equal(x.calls[0].p_field,'document');
   assert.equal(x.$('customer_name').value,'María de Prueba');
   assert.equal(x.$('customer_phone').value,'+34600012345');
   assert.equal(x.$('customer_document').value,'TEST-123 456');
  }finally{x.close()}
 }
 {
  const x=await fixture({route(){return {...returned,customers:choices}}});try{
   x.type('customer_phone','600012345');x.type('customer_email','otro@example.invalid');await pause();
   assert.equal(x.$('customer_name').value,'Pendiente Larios Rental');
   assert.equal(x.$('customer_document').value,'');
   assert.match(x.$('lrReturningCustomerStatus').textContent,/otra ficha/);
  }finally{x.close()}
 }
 {
  let complete;
  const x=await fixture({route:p=>p.p_contract_id===T?new Promise(r=>complete=r):{status:'none'}});try{
   x.type('customer_phone','600012345');await pause();
   x.type('customer_nationality','Portugal');
   x.type('customer_address_line','Otra calle 7');
   x.type('customer_document','TEST654321');
   complete(returned);await pause(40);
   assert.equal(x.$('customer_document').value,'TEST654321');
   assert.equal(x.$('customer_email').value,'');
   assert.equal(x.$('customer_nationality').value,'Portugal');
   assert.equal(x.$('customer_address_line').value,'Otra calle 7');
  }finally{x.close()}
 }
 {
  let complete;
  const x=await fixture({route:p=>p.p_contract_id===T?new Promise(r=>complete=r):{status:'none'}});try{
   x.type('customer_email','cliente@example.invalid');await pause();
   assert.equal(typeof complete,'function');
   await x.edit(U);complete(returned);await pause(40);
   assert.equal(x.$('customer_document').value,'');
   assert.equal(x.$('customer_email').value,'');
   assert.equal(x.w.LariosCurrentContractId,U);
  }finally{x.close()}
 }
 {
  const x=await fixture({isBike:true});try{
   x.type('customer_email','cliente@example.invalid');await pause();
   assert.equal(x.$('customer_name').value,'María de Prueba');
   assert.equal(x.$('customer_document').value,'TEST123456');
   assert.equal(x.$('customer_birth_date').value,'');
   assert.equal(x.$('driving_license').value,'');
   assert.equal(x.$('customer_address_line').value,'');
  }finally{x.close()}
 }
 {
  const x=await fixture({defaultName:'María de Prueba',route:p=>p.p_customer_id?{status:'match',customer:{
    customer_name:'María de Prueba',customer_phone:'+34600012345',expired_license:true}}:{status:'suggestions',customers:choices}});try{
   await pause();assert.equal(x.calls[0].p_query,'María de Prueba');
   assert.equal(x.$('customer_phone').value,'');
   x.$('lrReturningCustomerChoices').firstElementChild.click();await pause(20);
   assert.equal(x.$('customer_phone').value,'+34600012345');
   assert.match(x.$('lrReturningCustomerStatus').textContent,/caducado/);
  }finally{x.close()}
 }
 console.log('PASS: actual reservation edit entry; partial name selection and phone/document/email auto-fill, conflict and ambiguity, staff edits and races, bikes and expired licence, no payment or consent fields');
})().catch(err=>{console.error(err);process.exitCode=1;});
