const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const root=process.env.LARIOS_SOURCE||'app-v84/www';
const row=(category,franchise,insurance_first_day)=>({category,franchise,insurance_first_day,day_1:68});
(async()=>{
 const dom=new JSDOM('<section id="reservation"><form id="reservationForm" data-contract-status="draft"><input id="vehicle_group"><input id="assigned_vehicle_group"><input id="rental_days" value="1"><input id="vehicle_quantity" value="1"><input id="rental_price"><input id="insurance_total"><input id="contract_total"><input id="franchise"><label><input id="full_insurance" type="checkbox"></label></form></section>',{url:'https://test.invalid/',runScripts:'outside-only'});
 const w=dom.window,d=w.document,$=id=>d.getElementById(id);
 w.token='fixture';w.cfg={supabaseUrl:'https://test.invalid'};w.fetch=async()=>({ok:true,json:async()=>[row('Grupo A',600,15),row('125cc',400,null),row('50cc',400,null),row('BICICLETA',50,null),row('E-BIKE',150,null)]});
 let paid=false;
 w.LariosWebBooking={preservePrice:()=>paid};
 try{
  for(const name of ['tablet-vehicle-rules-v1.js','pricing-autocalc-v2.js'])w.eval(fs.readFileSync(root+'/'+name,'utf8'));
  $('vehicle_group').value='A';await w.LariosAutoPricing.reload();
  assert.equal($('insuranceFull').hidden,false);
  $('insuranceFull').click();
  assert.equal($('full_insurance').checked,true);
  assert.equal(Number($('contract_total').value),83);
  for(const [group,excess] of [['125cc',400],['50cc',400],['BICICLETA',50],['E-BIKE',150]]){
   $('vehicle_group').value=group;$('full_insurance').checked=true;w.LariosAutoPricing.sync();
   assert.equal($('insuranceFull').hidden,true);
   assert.equal(w.getComputedStyle($('insuranceFull')).display,'none');
   assert.equal($('insuranceStandard').hidden,false);
   assert.equal($('full_insurance').checked,false);
   assert.equal(Number($('franchise').value),excess);
   assert.match($('insuranceStandardExcess').textContent,new RegExp('^'+excess));
   $('insuranceFull').onclick();
   assert.equal($('full_insurance').checked,false);
  }
  $('vehicle_group').value='A';$('assigned_vehicle_group').value='125CC';paid=true;
  $('rental_price').value='120';$('contract_total').value='120';w.LariosAutoPricing.sync();
  assert.equal($('insuranceFull').hidden,true);
  assert.match($('insuranceStandardExcess').textContent,/^400/);
  assert.equal(Number($('contract_total').value),120);
  $('assigned_vehicle_group').value='';w.LariosAutoPricing.sync();
  assert.equal($('insuranceFull').hidden,false);
  assert.equal(Number($('contract_total').value),120);
 }finally{w.close()}
 console.log('PASS office insurance cards exclude full insurance on motorcycles/bicycles, preserve prepaid amounts, and leave car coverage available');
})().catch(err=>{console.error(err);process.exitCode=1;});
