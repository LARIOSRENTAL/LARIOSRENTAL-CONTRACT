const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {JSDOM}=require('jsdom');
global.window={addEventListener(){}};
global.document={readyState:'loading',addEventListener(){}};
require('../app-v84/www/vehicle-typeahead-v1.js');
const t=global.window.LariosVehicleTypeahead.__test;
const rows=[
  {registration:'9504MZP',make:'Toyota',model:'Aygo'},
  {registration:'1234MZP',make:'Kia',model:'Picanto'},
  {registration:'5678ABC',make:'Seat',model:'Ibiza'},
];
assert.deepEqual(t.search(rows,'mzp').map(v=>v.registration),['1234MZP','9504MZP']);
assert.deepEqual(t.search(rows,'9504-').map(v=>v.registration),['9504MZP']);
assert.deepEqual(t.search(rows,''),[]);
assert.deepEqual(t.search(rows,'not-a-plate'),[]);
assert.equal(t.norm(' ab-12 3 '),'AB123');
const source=name=>readFileSync(join(__dirname,'../app-v84/www',name),'utf8');

async function testEditReservation(){
  const scanner=source('scanner.js');
  const vehicleHeading=scanner.indexOf('<span>04</span> Vehículo, salida y devolución');
  const gridStart=scanner.indexOf('<div class="formGrid">',vehicleHeading);
  const gridEnd=scanner.indexOf('</div></div>',gridStart);
  assert.ok(vehicleHeading>=0&&gridStart>vehicleHeading&&gridEnd>gridStart,'use the vehicle controls rendered in Editar reserva');
  const vehicleFields=scanner.slice(gridStart,gridEnd+6);
  const dom=new JSDOM('<main><section id="reservation"><form id="reservationForm">'+vehicleFields+'</form></section></main>',{runScripts:'outside-only'});
  const {window}=dom,{document}=window;
  const $=id=>document.getElementById(id);
  const form=$('reservationForm');
  const observers=[];
  window.MutationObserver=class extends window.MutationObserver{
    constructor(callback){super(callback);observers.push(this)}
  };
  try{
    window.api=async()=>rows;
    window.HTMLElement.prototype.getClientRects=function(){return this.closest('[hidden]')?[]:[{}]};
    window.eval(source('vehicle-core-v1.js'));
    window.eval(source('vehicle-typeahead-v1.js'));
    window.eval(source('form-keyboard-navigation-v1.js'));
    window.LariosVehicleCore.install();
    window.LariosVehicleTypeahead.install();
    await window.LariosVehicleTypeahead.load();
    const order=()=>Array.from(form.querySelectorAll('#vehicle_plate,#vehicle_model,#vehicle_color')).map(el=>el.id);
    assert.deepEqual(order(),['vehicle_plate','vehicle_model','vehicle_color']);
    const plate=$('vehicle_plate');
    plate.focus();
    plate.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));
    assert.equal(document.activeElement,$('vehicle_model'),'Tab moves from matrícula to modelo');
    $('vehicle_model').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));
    assert.equal(document.activeElement,plate,'Shift+Tab moves back to matrícula');
    plate.value='9504';
    plate.dispatchEvent(new window.Event('input',{bubbles:true}));
    await new Promise(resolve=>setTimeout(resolve,0));
    const suggestion=form.querySelector('[role="option"]');
    assert.ok(suggestion);
    suggestion.click();
    assert.equal(plate.value,'9504MZP');
    assert.equal($('vehicle_model').value,'Toyota Aygo');
    assert.equal($('vehicle_model').readOnly,true);
    form.innerHTML=vehicleFields;
    window.LariosVehicleCore.install();
    window.LariosVehicleTypeahead.install();
    window.LariosVehicleTypeahead.install();
    assert.deepEqual(order(),['vehicle_plate','vehicle_model','vehicle_color'],'the order survives opening another reservation');
    assert.equal(form.querySelectorAll('.lrPlateTypeaheadWrap').length,1);
  }finally{observers.forEach(observer=>observer.disconnect());window.close()}
}
testEditReservation().then(()=>console.log('vehicle plate editing, keyboard order and autofill: ok')).catch(error=>{console.error(error);process.exitCode=1});
