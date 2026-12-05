const assert=require('node:assert/strict');
const fs=require('node:fs');
const {test}=require('node:test');
const {JSDOM}=require('jsdom');
const {resolve,dirname}=require('node:path');
const src=resolve(__dirname,'../app-v84/www/vehicle-manager-v1.js');
const index=process.env.LARIOS_INDEX||resolve(dirname(src),'index.html');
const tick=()=>new Promise(r=>setImmediate(r));
const UUID1='00000000-0000-4000-8000-000000000001';
const UUID2='00000000-0000-4000-8000-000000000002';
const FLEET=[
 {id:UUID1,registration:'PRUEBA1',make:'MARCA PRUEBA',model:'UNO',fuel_type:'GASOLINA',category:'A',current_km:1234,color:'BLANCO',status:'rented'},
 {id:UUID2,registration:'PRUEBA2',make:'MARCA PRUEBA',model:'DOS',fuel_type:'ELÉCTRICO',category:'B',current_km:0,color:'BLANCO',status:'available'},
 {id:'retired',registration:'NO MOSTRAR',status:'retired'}, {id:'sold',registration:'NO MOSTRAR',status:'sold'},
];
function setup({admin=false,occupancyDown=false,fleetDown=false,photos=true,checkIndex=false}={}){
 const html=fs.existsSync(index)?fs.readFileSync(index,'utf8'):'';
 if(checkIndex)assert.match(html,/<script[^>]+src="vehicle-manager-v1\.js(?:\?[^"]*)?"/);
 const menuScript=html.match(/<script id="lr-menu-top[^"]*">([\s\S]*?)<\/script>/)?.[1];
 if(checkIndex)assert.ok(menuScript,'actual header menu script missing');
 const dom=new JSDOM('<header class="top"></header><div id="login" class="hidden"></div><main id="home"><button class="card" onclick="openScreen(\'vehicles\')">Vehículos</button></main><section id="reservation"><input id="fuel_out" value="6/8"></section>',{runScripts:'dangerously',url:'https://test.invalid/'});
 const w=dom.window,calls=[],mounts=[],legacy=[];
 w.console.warn=()=>{};
 w.LariosAccess={isAdmin:()=>admin,isEmployee:()=>!admin};
 w.openScreen=(view)=>legacy.push(view);
 w.api=async(path,options={})=>{
   const url=new URL(path,'https://data.test.invalid/');
   calls.push({url,method:options.method||'GET'});
   if(url.pathname==='/vehicles'){if(fleetDown)throw Error('fixture');return FLEET;}
   if(url.pathname==='/contracts'){if(occupancyDown)throw Error('fixture');return [{status:'confirmed',category:'A',quantity:1,vehicle_id:UUID1}];}
   throw Error('Unexpected request');
 };
 if(photos)w.LariosVehicleCornerPhotos={mount(root,vehicle,canEdit){
   mounts.push({id:vehicle.id,canEdit});root.textContent='Álbum de prueba';
 }};
 w.eval(fs.readFileSync(src,'utf8'));
 if(menuScript)w.eval(menuScript);
 return {w,d:w.document,calls,mounts,legacy,close:()=>dom.window.close()};
}
test('real header registers Vehicles manager and keeps the lower legacy shortcut functional',async()=>{
 const x=setup({admin:true,checkIndex:process.env.LARIOS_INDEX!=null});
 try{
   await tick();
   assert.equal(x.calls.length,0,'no occupancy requests before opening the panel');
   const headerButton=[...x.d.querySelectorAll('#lrMenuTop button')].find(b=>b.textContent==='Vehículos');
   if(headerButton)headerButton.click();
   else x.d.querySelector('#home button').click();
   await tick();
   assert.equal(x.d.querySelectorAll('.lrVmRow').length,2);
   assert.match(x.d.querySelector('.lrVmRow').textContent,/PRUEBA1.*ALQUILADO/s);
   assert.match(x.d.querySelectorAll('.lrVmRow')[1].textContent,/PRUEBA2.*DISPONIBLE/s);
   assert.equal(x.d.querySelector('#fuel_out').value,'6/8');
   assert.deepEqual(x.legacy,[]);
   assert.equal(x.calls.filter(c=>c.method!=='GET').length,0);
   const fields=x.calls.find(c=>c.url.pathname==='/contracts').url.searchParams.get('select');
   assert.equal(fields,'status,category,quantity,vehicle_id,vehicle_plate:app_payload->>vehicle_plate');
   assert.doesNotMatch(fields,/customer|card/i);
   x.d.querySelectorAll('[data-lr-vm-action="card"]')[1].click();
   assert.match(x.d.querySelector('#lrVehicleEditor').textContent,/Ficha del vehículo: PRUEBA2/);
   assert.match(x.d.querySelector('#lrVehicleEditor').textContent,/Álbum de prueba/);
   assert.deepEqual(x.mounts,[{id:UUID2,canEdit:true}]);
   assert.match(x.d.querySelector('#lrVehicleEditor').textContent,/Kilometraje\s*0 km/);
   x.d.querySelector('[data-lr-vm-close]').click();
   assert.equal(x.d.querySelector('#lrVehicleEditor').textContent,'');
   x.w.LariosVehicleManager.close();
   assert.equal(x.d.body.style.overflow,'');
   x.d.querySelector('#home button').click();await tick();
   assert.ok(!x.d.getElementById('lrVehiclePanel').classList.contains('hidden'));
   assert.deepEqual(x.legacy,[]);
 }finally{x.close();}
});
test('existing vehicle detail and photo panel survive occupancy/API failures with role-safe photos',async()=>{
 const x=setup({occupancyDown:true,admin:false});
 try{
   await x.w.LariosVehicleManager.open();
   assert.match(x.d.getElementById('lrVehicleBody').textContent,/estado registrado/);
   assert.match(x.d.querySelector('.lrVmRow').textContent,/ALQUILADO/);
   assert.equal(x.d.querySelectorAll('[data-lr-vm-action="edit"]').length,0);
   x.d.querySelector('[data-lr-vm-action="card"]').click();
   assert.deepEqual(x.mounts,[{id:UUID1,canEdit:false}]);
 }finally{x.close();}
 const y=setup({photos:false});
 try{
   await y.w.LariosVehicleManager.open();
   y.d.querySelector('[data-lr-vm-action="card"]').click();
   assert.match(y.d.getElementById('lrVehicleEditor').textContent,/PRUEBA1/);
   assert.match(y.d.getElementById('lrVehicleEditor').textContent,/fotos no están disponibles/);
 }finally{y.close();}
 const z=setup({fleetDown:true});
 try{
   await z.w.LariosVehicleManager.open();
   assert.match(z.d.getElementById('lrVehicleBody').textContent,/Actualizar para reintentar/);
 }finally{z.close();}
});
