const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const { webcrypto } = require('node:crypto');

const root = process.env.LARIOS_SOURCE || 'app-v84/www';
const tick = () => new Promise(resolve => setImmediate(resolve));
const settleOpen = () => new Promise(resolve=>setTimeout(resolve,370));
const flush = async () => { for (let i = 0; i < 5; i++) await tick(); };
const saved = {
  status: 'draft', updated_at: 'fixture-1', customer_name: 'Nombre guardado',
  customer_phone: '100100', customer_email: 'guardado@example.invalid',
  customer_address: 'Calle Antigua 12, Ciudad 10001',
  customer_address_parts: {street:'Calle Antigua', number:'12', city:'Ciudad', postal_code:'10001'},
  vehicle_plate:'VEH-ANTERIOR', agency:'Colaborador guardado', rental_price:78,
  total:78, insurance_total:0, franchise:600, full_insurance:false,
};
const tabletAddress = {
  street:'Calle Tablet', number:'22', city:'Otra ciudad', postal_code:'10002',
  street_number:'Calle Tablet 22', city_postal:'Otra ciudad 10002',
};
async function setup({priceBlocked=false}={}){
  const dom = new JSDOM(`<section id="home"></section><section id="list"></section>
    <section id="reservation" class="hidden"><div class="toolbar"></div>
    <h2 id="reservationTitle"></h2><form id="reservationForm">
    ${['customer_name','customer_phone','customer_email','customer_address','vehicle_plate','agency','pickup_time','rental_price','insurance_total','franchise','contract_total','discount_percent'].map(id=>`<input id="${id}">`).join('')}
    ${['terms_accepted','full_insurance','service_email_notice_acknowledged','young_driver'].map(id=>`<input type="checkbox" id="${id}">`).join('')}
    <div class="extrasTable"><label><input id="extra_fixture" type="checkbox">Extra de prueba</label></div><canvas id="signatureCanvas"></canvas>
    </form></section>`,{url:'https://test.invalid/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,d=w.document,$=id=>d.getElementById(id);
  Object.defineProperty(w.crypto,'subtle',{value:webcrypto.subtle});
  w.TextEncoder=TextEncoder;
  const observers=[], Observer=w.MutationObserver;
  w.MutationObserver=class extends Observer{constructor(fn){super(fn);observers.push(this)}};
  const c={status:{status:'pending'}, ack:0, opens:[], assigned:null, finishPrice:null, refreshCount:0, records:{}};
  w.cfg={supabaseUrl:'https://fixture.invalid',supabasePublishableKey:'fixture'};
  w.money=value=>String(value);
  w.LariosWebBooking={open(){},preservePayload:p=>p};
  w.token='fixture';w.scrollTo=()=>{};w.setInterval=()=>1;w.clearInterval=()=>{};w.alert=assert.fail;
  w.Image=class{
    width=10;height=10;
    set src(url){if(this.onload)this.onload();}
  };
  w.HTMLCanvasElement.prototype.getContext=function(){
    return{clearRect:()=>{this.dataset.ink='';},drawImage:()=>{this.dataset.ink='tablet';}};
  };
  const pricePromise=priceBlocked?new Promise(resolve=>{c.finishPrice=resolve}):null;
  w.fetch=async (url,options)=>{
    const call=url.split('/').pop(),body=JSON.parse(options.body||'{}');
    if(url.includes('/pricing?')&&pricePromise)await pricePromise;
    return {ok:true,json:async()=>{
      if(url.includes('/pricing?'))return [];
      if(call==='app_save_contract'){c.saved=body.p_payload;return c.saved;}
      if(call==='app_list_agenda'||call.startsWith('collaborators?')||call.startsWith('collaborator_aliases?'))return [];
      if(call==='app_contract_record'){c.refreshCount++;return {...saved,id:body.p_contract_id,updated_at:'fixture-'+c.refreshCount,...c.records[body.p_contract_id]};}
      if(call==='app_tablet_list_devices')return [{id:'test-tablet',label:'Tablet de prueba',last_seen_at:new Date().toISOString()}];
      if(call==='app_tablet_assign'){c.assigned=body.p_payload;return 'job-'+body.p_contract_id;}
      if(call==='app_tablet_job')return c.status;
      if(call==='app_tablet_ack'){c.ack++;return true;}
      throw Error('Unhandled fixture request '+call);
    }};
  };
  d.addEventListener('larios:reservation-opened',e=>c.opens.push(e.detail.id));
  for(const name of ['customer-address-v1.js','reservations.js','client-tablet-bridge-v1.js'])
    w.eval(fs.readFileSync((name==='customer-address-v1.js'?'app-v84/www':root)+'/'+name,'utf8'));
  d.dispatchEvent(new w.Event('DOMContentLoaded'));
  await w.LariosReservations.edit('local-A');
  const input=(id,value)=>{
    const el=$(id);
    if(el.type==='checkbox')el.checked=value;else el.value=value;
    el.dispatchEvent(new w.Event(el.type==='checkbox'?'change':'input',{bubbles:true}));
  };
  const send=async()=>{await flush();$('lrSendTablet').click();await flush();d.querySelector('.lrTabletDevice').click();await flush();};
  const complete=async (response)=>{
    c.status={status:'completed',response};
    await Promise.all([w.LariosClientTablet.status(),w.LariosClientTablet.status()]);
    await flush();
  };
  return {w,$,c,input,send,complete,close:()=>{observers.forEach(observer=>observer.disconnect());dom.window.close();}};
}
(async()=>{
  {
    const f=await setup({priceBlocked:true});
    try{
      f.input('customer_name','Nombre en oficina antes de enviar');
      await f.send();
      f.input('customer_phone',''); // explicit clear wins over tablet correction
      f.input('agency',''); // unrelated local clear wins over stale server value
      f.input('vehicle_plate','VEH-CAMBIO-PC');
      f.input('customer_address_line',''); // cannot restore stale saved street
      f.input('rental_price','91.25');
      f.input('contract_total','91.25');
      f.input('young_driver',true);
      f.input('service_email_notice_acknowledged',true);
      f.input('service_email_notice_acknowledged',false); // touched even if it matches the baseline
      f.$('signatureCanvas').dispatchEvent(new f.w.Event('pointerdown',{bubbles:true}));
      f.$('signatureCanvas').dataset.ink='office';
      f.c.finishPrice();
      await flush();
      await f.complete({
        customer_phone:'200200',customer_email:'tablet@example.invalid',
        customer_address_parts:tabletAddress,
        full_insurance:true,insurance_total:15,franchise:0,total:93,
        service_email_notice_acknowledged:true,data_checked:true,accepted_terms:true,
        accepted_terms_at:'2026-12-05T13:00:00Z',signature_data_url:'data:image/png;base64,test',
      });
      assert.equal(f.$('customer_address_line').value,'');
      assert.equal(f.c.assigned.customer_phone,'100100','tablet request uses one stable snapshot');
      assert.equal(f.$('customer_address_city_postal').value,'Ciudad 10001');
      assert.equal(f.$('customer_name').value,'Nombre en oficina antes de enviar');
      assert.equal(f.$('customer_phone').value,'');
      assert.equal(f.$('vehicle_plate').value,'VEH-CAMBIO-PC');
      assert.equal(f.$('agency').value,'');
      assert.equal(f.$('rental_price').value,'91.25');
      assert.equal(f.$('contract_total').value,'91.25');
      assert.equal(f.$('full_insurance').checked,false);
      assert.equal(f.$('young_driver').checked,true);
      assert.equal(f.$('service_email_notice_acknowledged').checked,false);
      assert.equal(f.$('customer_email').value,'tablet@example.invalid');
      assert.equal(f.$('reservationForm').dataset.clientTermsAccepted,undefined);
      assert.equal(f.$('terms_accepted').checked,false,'stale tablet acceptance must never check the office form');
      assert.equal(f.$('reservationForm').dataset.clientDataChecked,undefined);
      assert.equal(f.$('reservationForm').dataset.clientSignatureDataUrl,undefined);
      assert.equal(f.$('signatureCanvas').dataset.ink,'office');
      assert.deepEqual(f.c.opens,['local-A'],'completion must never act as reopening the editor');
      assert.equal(f.c.ack,1,'racing polls must not process a job twice');
      assert.equal(f.c.refreshCount,2,'completion still refreshes the backing record');
      assert.equal(f.$('lrTabletLive').textContent,'La reserva cambió en la oficina. Vuelve a enviarla a la tablet para firmar.');
      f.w.LariosClientTablet.viewLive();
      assert.equal(f.$('lrTabletLiveState').textContent,'La reserva cambió en la oficina. Vuelve a enviarla a la tablet para firmar.');
    }finally{f.close();}
  }
  {
    const f=await setup();
    try{
      f.input('service_email_notice_acknowledged',true);
      await f.send();
      f.input('rental_price','78.00'); // generated pricing format change is not a new agreement
      await f.complete({customer_phone:'',customer_email:'nuevo@example.invalid',customer_address_parts:tabletAddress,
        full_insurance:true,insurance_total:15,franchise:0,total:93,service_email_notice_acknowledged:false,
        data_checked:true,accepted_terms:true,accepted_terms_at:'2026-12-05T13:00:00Z',signature_data_url:'data:image/png;base64,test'});
      assert.equal(f.$('customer_phone').value,'');
      assert.equal(f.$('customer_email').value,'nuevo@example.invalid');
      assert.equal(f.$('customer_address_line').value,'Calle Tablet 22');
      assert.equal(f.$('customer_address_city_postal').value,'Otra ciudad 10002');
      assert.equal(f.$('full_insurance').checked,true);
      assert.equal(f.$('insurance_total').value,'15');
      assert.equal(f.$('franchise').value,'0');
      assert.equal(f.$('contract_total').value,'93');
      assert.equal(f.$('service_email_notice_acknowledged').checked,false);
      assert.equal(f.$('reservationForm').dataset.clientTermsAccepted,'1');
      assert.ok(f.$('reservationForm').dataset.clientSignatureDataUrl);
      assert.equal(f.$('signatureCanvas').dataset.ink,'tablet');
      assert.equal(f.$('terms_accepted').checked,true);
      assert.equal(f.w.LariosClientTablet.acceptedAt(),'2026-12-05T13:00:00.000Z');
      f.input('pickup_time','10:00');
      f.w.alert=msg=>assert.equal(msg,'Reserva guardada.');
      await f.w.LariosReservations.save('draft');
      await flush();
      assert.equal(f.c.saved.terms_accepted,true);
      assert.equal(f.c.saved.terms_accepted_at,'2026-12-05T13:00:00.000Z');
    }finally{f.close();}
  }
  {
    const f=await setup();
    try{
      await f.send();
      f.input('customer_name','Otro titular de prueba');
      await f.complete({customer_email:'contacto-tablet@example.invalid',full_insurance:true,insurance_total:15,
        data_checked:true,accepted_terms:true,accepted_terms_at:'2026-12-05T13:00:00Z',signature_data_url:'data:image/png;base64,test'});
      assert.equal(f.$('customer_name').value,'Otro titular de prueba');
      assert.equal(f.$('customer_email').value,'contacto-tablet@example.invalid');
      assert.equal(f.$('full_insurance').checked,false);
      assert.equal(f.$('reservationForm').dataset.clientTermsAccepted,undefined);
      assert.equal(f.$('terms_accepted').checked,false,'stale tablet acceptance must never check the office form');
      assert.equal(f.$('signatureCanvas').dataset.ink,undefined);
      assert.match(f.$('lrTabletLive').textContent,/Vuelve a enviarla/);
    }finally{f.close();}
  }
  {
    const f=await setup();
    try{
      await f.send();
      await f.w.LariosReservations.edit('local-B');
      f.input('customer_address_line','Borrador de otra reserva');
      f.input('customer_name','Otras señas');
      await f.complete({customer_email:'tablet-A@example.invalid',customer_address_parts:tabletAddress});
      assert.equal(f.w.LariosCurrentContractId,'local-B');
      assert.equal(f.w.LariosCurrentContract.id,'local-B');
      assert.equal(f.$('customer_address_line').value,'Borrador de otra reserva');
      assert.equal(f.$('customer_name').value,'Otras señas');
      assert.equal(f.$('customer_email').value,saved.customer_email);
      assert.deepEqual(f.c.opens,['local-A','local-B']);
    }finally{f.close();}
  }
  {
    const f=await setup();
    try{
      const response={data_checked:true,accepted_terms:true,accepted_terms_at:'2026-12-05T13:00:00Z',signature_data_url:'data:image/png;base64,test',full_insurance:false,insurance_total:0,franchise:600,total:78};
      await f.send();
      f.$('reservation').classList.add('hidden');
      f.c.records['local-A']={client_data_checked:true,client_terms_accepted:true,client_terms_accepted_at:response.accepted_terms_at,client_signature_data_url:response.signature_data_url};
      await f.complete(response);
      assert.equal(f.$('terms_accepted').checked,false,'hidden editor does not receive a late signature');
      await f.w.LariosReservations.edit('local-A');
      await settleOpen();
      assert.equal(f.$('terms_accepted').checked,true,'same unchanged reservation restores late signature when reopened');
      assert.equal(f.$('signatureCanvas').dataset.ink,'tablet');
      f.$('signatureCanvas').dataset.ink='';
      f.$('terms_accepted').checked=false;
      await f.w.LariosReservations.edit('local-A');
      await settleOpen();
      assert.equal(f.$('terms_accepted').checked,true,'same-session accepted binding survives a second reopen');
      f.$('signatureCanvas').dataset.ink='';
      f.$('terms_accepted').checked=false;
      f.c.records['local-A'].rental_price=99;
      await f.w.LariosReservations.edit('local-A');
      await settleOpen();
      assert.equal(f.$('terms_accepted').checked,false,'changed rental amount invalidates prior signed context');
      assert.equal(f.$('signatureCanvas').dataset.ink,'');
      assert.match(f.$('lrTabletReceiptNote').textContent,/No se han aplicado/);
    }finally{f.close();}
  }
  {
    const f=await setup();
    try{
      f.c.records['local-A']={client_data_checked:true,client_terms_accepted:true,client_terms_accepted_at:'2026-12-05T13:00:00Z',client_signature_data_url:'data:image/png;base64,test'};
      await f.w.LariosReservations.edit('local-A');
      await settleOpen();
      assert.equal(f.$('terms_accepted').checked,false);
      assert.equal(f.$('signatureCanvas').dataset.ink,undefined);
      assert.match(f.$('lrTabletReceiptNote').textContent,/La tablet envió una firma y la aceptación/);
    }finally{f.close();}
  }
  console.log('PASS tablet preserves in-flight and cleared office drafts, imports unchanged-field updates, and leaves a different reservation alone');
})().catch(err=>{console.error(err);process.exitCode=1;});
