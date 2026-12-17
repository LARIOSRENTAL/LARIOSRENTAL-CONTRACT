const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../app-v84/www/helmet-handover-v1.js'),'utf8');
function fixture(group='BICICLETA'){
 const listeners={}, items={}, groupField=items.vehicle_group={value:group};
 class El{
  constructor(){this.style={};this.callbacks={};this.attrs={};this.value=''}
  append(...els){for(const e of els)if(e.id)items[e.id]=e}
  before(label){items[label.id]=label;label.nextElementSibling=this}
  remove(){delete items[this.id]}
  addEventListener(event,fn){this.callbacks[event]=fn}
  setAttribute(attr,val){this.attrs[attr]=val}
  removeAttribute(attr){delete this.attrs[attr]}
  focus(){this.focused=true}
 }
 const table=new El();
 const document={
  getElementById:id=>items[id]||null,
  querySelector:q=>q==='#reservationForm .extrasTable'?table:null,
  createElement:()=>new El(),
  addEventListener:(event,fn)=>{listeners[event]=fn},
  readyState:'loading'
 };
 const window={};
 vm.runInNewContext(src,{window,document,queueMicrotask});
 const apply=(p={})=>window.LariosHelmetTracking.withFields(p);
 const problem=()=>window.LariosHelmetTracking.problem();
 const open=record=>{window.LariosCurrentContractId=record.id;listeners['larios:reservation-opened']({detail:{record}});return items.lrHelmetHandoverCount;};
 return {open,apply,problem,groupField,items,window};
}
test('autofills bicycle helmet count from original WhatsApp and keeps financial fields identical',()=>{
 const f=fixture(),i=f.open({id:'B',whatsapp_message:'10:20 2 bicis casa azul -4 + 2 cascos 1 día',reservation_detail:'REF 4',customer_reference_hint:'4'});
 assert.equal(i.value,'2');assert.equal(i.required,false);
 const p={extras_detail:[{key:'bike_seat',unit:5}],extras_total:'5.00',total:'72.00',accessories_notes:'Sillita bici x1'};
 const v=f.apply(p);assert.equal(v.helmet_count,2);assert.equal(v.accessories_notes,'Sillita bici x1, Casco x2');assert.equal(v.reservation_detail,'REF 4');assert.equal(v.customer_reference_hint,'4');assert.equal(v.total,p.total);assert.equal(v.extras_detail,p.extras_detail);assert.equal(v.extras_total,p.extras_total);
});
test('both scooter groups require an explicit count, permit zero, and retain an edit across a refresh',()=>{
 for(const g of ['50cc','125cc']){
  const f=fixture(g),i=f.open({id:g});
  assert.equal(i.required,true);assert.match(f.problem(),/número de cascos/);
  i.value='0';i.callbacks.input();assert.equal(f.problem(),'');assert.equal(f.apply().helmet_count,0);
  f.open({id:g,helmet_count:2});assert.equal(i.value,'0');
  i.value='1.5';i.callbacks.input();assert.match(f.problem(),/número de cascos/);
 }
});
test('bike/e-bike with no helmet indication remain optional and no inferred count from vehicle quantity',()=>{
 for(const group of ['BICICLETA','E-BIKE']){
  const f=fixture(group),i=f.open({id:'B',whatsapp_message:'10:20 2 bicis casa azul 4 días'});
  assert.equal(i.required,false);assert.equal(i.value,'');assert.equal(f.problem(),'');assert.deepEqual(f.apply(),{});
 }
});
test('ambiguous and negated phrases do not autofill; a persisted value and an explicit clear win',()=>{
 const f=fixture('EBIKE');
 assert.equal(f.open({id:'E',whatsapp_message:'2 cascos o 3 cascos'}).value,'');
 assert.equal(f.open({id:'F',whatsapp_message:'sin 2 cascos'}).value,'');
 const i=f.open({id:'G',whatsapp_message:'dos cascos',helmet_count:1});
 assert.equal(i.value,'1');
 i.value='';i.callbacks.input();assert.equal(f.apply().helmet_count,null);
 assert.equal(f.open({id:'H',helmet_count:null,whatsapp_message:'dos cascos'}).value,'');
});
test('known stored helmet accessory is visible; switching to car cannot inherit or serialize a bike count',()=>{
 const f=fixture(),i=f.open({id:'B',accessories_notes:'Casco x2'});
 assert.equal(i.value,'2');f.groupField.value='A';f.open({id:'C'});
 assert.equal(i.disabled,true);assert.deepEqual(f.apply(),{});
});
