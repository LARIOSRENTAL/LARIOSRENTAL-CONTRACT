const assert=require('node:assert/strict');
const fs=require('node:fs');
const {test}=require('node:test');
const {JSDOM}=require('jsdom');
const {resolve}=require('node:path');
const src=resolve(__dirname,'../app-v84/www');
const tick=async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));};
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const own={id:uid(1),registration:'1234ABC',make:'MARCA',model:'PROPIA',ownership_type:'owned',status:'available'};
const third={id:uid(2),registration:'2345BCD',make:'MARCA',model:'TEMPORAL',ownership_type:'third_party',status:'available'};
const archived={id:uid(3),registration:'3456CDE',make:'MARCA',model:'ARCHIVADA',ownership_type:'third_party',status:'retired',third_party_archived_at:'2026-12-01T10:00:00Z'};
function install(w,name){w.eval(fs.readFileSync(resolve(src,name),'utf8'));}
function fixture(admin=true){
 const dom=new JSDOM('<style>.hidden{display:none}</style><main id="home"><button class="card" onclick="openScreen(\'vehicles\')">Vehículos</button></main>',{url:'https://test.invalid/',runScripts:'dangerously'});
 const w=dom.window,d=w.document,calls=[],mounts=[],alerts=[],confirms=[];
 let archivedRows=[archived,{...own,status:'retired',third_party_archived_at:'2026-11-01T10:00:00Z'}],activeRows=[own,third,archived],permit=false;
 w.LariosAccess={isAdmin:()=>admin,isEmployee:()=>!admin};
 w.alert=x=>alerts.push(x);w.confirm=x=>{confirms.push(x);return permit};
 w.console.warn=()=>{};
 w.LariosVehicleCornerPhotos={mount(_,v,editable){mounts.push([v.id,editable]);}};
 w.api=async(path,opt={})=>{
   const url=new URL(path,'https://api.invalid/');
   calls.push({url,opt});
   if(url.pathname==='/contracts')return [];
   if(url.pathname==='/rpc/app_reactivate_third_party_vehicle'){
     assert.equal(opt.method,'POST');assert.deepEqual(JSON.parse(opt.body),{p_vehicle_id:archived.id});
     activeRows=[own,third,{...archived,status:'available',third_party_archived_at:null}];
     archivedRows=archivedRows.filter(v=>v.id!==archived.id);return true;
   }
   if(url.pathname==='/vehicles')return opt.method?null:url.searchParams.get('status')==='eq.retired'?archivedRows:activeRows;
   throw new Error('unexpected network call');
 };
 install(w,'vehicle-manager-v1.js');
 return {w,d,calls,mounts,alerts,confirms,permit:v=>{permit=v;},close:()=>dom.window.close()};
}
test('third-party ownership in the existing active fleet; add/edit preserve manual source',async()=>{
 const x=fixture();
 try{
  await x.w.LariosVehicleManager.open();
  assert.equal(x.d.querySelectorAll('.lrVmRow').length,2);
  assert.match(x.d.querySelector('.lrVmRow').textContent,/Propio/);
  assert.match(x.d.querySelectorAll('.lrVmRow')[1].textContent,/De terceros/);
  x.d.querySelector('[data-lr-filter-owner="third_party"]').click();
  assert.equal(x.d.querySelectorAll('.lrVmRow').length,1);
  assert.match(x.d.querySelector('.lrVmRow').textContent,/2345BCD/);
  x.d.querySelector('[data-lr-vm-action="edit"]').click();
  assert.equal(x.d.querySelector('#lrVmOwner').value,'third_party');
  x.w.LariosVehicleManager.newVehicle();
  assert.equal(x.d.querySelector('#lrVmOwner').value,'owned');
  const set=(sel,value)=>x.d.querySelector(sel).value=value;
  set('#lrVmPlate','9876xyz');set('#lrVmMake','Fixture');set('#lrVmModel','Temporal');set('#lrVmOwner','third_party');
  x.d.querySelector('#lrVehicleForm').dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));
  await tick();
  const post=x.calls.find(r=>r.opt.method==='POST');
  assert.equal(post.url.pathname,'/vehicles');
  assert.deepEqual(JSON.parse(post.opt.body),{registration:'9876XYZ',make:'FIXTURE',model:'TEMPORAL',fuel_type:null,ownership_type:'third_party'});
  assert.equal(x.alerts.at(-1),'Vehículo añadido.');
  assert.ok(!x.calls.some(r=>r.opt.method==='DELETE'));
 }finally{x.close();}
});
test('archive stays searchable and read-only; only explicit admin confirmation reactivates',async()=>{
 const x=fixture();
 try{
  await x.w.LariosVehicleManager.open();
  x.d.querySelector('[data-lr-vm-action="archive"]').click();await tick();
  assert.match(x.d.getElementById('lrVehicleBody').textContent,/Terceros archivados/);
  assert.equal(x.d.querySelectorAll('.lrVmRow').length,1,'owned retired rows never shown in third-party archive');
  const input=x.d.getElementById('lrVmArchiveSearch');
  input.value='nada';input.dispatchEvent(new x.w.Event('input'));
  assert.equal(x.d.querySelectorAll('.lrVmRow').length,0);
  input.value='3456 cde';input.dispatchEvent(new x.w.Event('input'));
  assert.equal(x.d.querySelectorAll('.lrVmRow').length,1);
  x.d.querySelector('[data-lr-vm-action="card"]').click();
  assert.match(x.d.getElementById('lrVehicleEditor').textContent,/Archivado/);
  assert.deepEqual(x.mounts,[[archived.id,false]]);
  x.d.querySelector('[data-lr-vm-action="reactivate"]').click();await tick();
  assert.equal(x.calls.filter(c=>c.opt.method==='POST').length,0);
  x.permit(true);
  x.d.querySelector('[data-lr-vm-action="reactivate"]').click();await tick();
  assert.equal(x.calls.filter(c=>c.opt.method==='POST').length,1);
  assert.equal(x.d.querySelectorAll('.lrVmRow').length,0);
  x.d.querySelector('[data-lr-vm-action="active"]').click();await tick();
  assert.equal(x.d.querySelectorAll('.lrVmRow').length,3);
  assert.match(x.d.getElementById('lrVmRows').textContent,/3456CDE/);
 }finally{x.close();}
 const y=fixture(false);
 try{
  await y.w.LariosVehicleManager.open();
  y.d.querySelector('[data-lr-vm-action="archive"]').click();await tick();
  assert.equal(y.d.querySelectorAll('.lrVmRow').length,1);
  assert.equal(y.d.querySelector('[data-lr-vm-action="reactivate"]'),null);
 }finally{y.close();}
});
test('plate selectors exclude retired vehicles and refresh the original cached fleet',async()=>{
 const dom=new JSDOM('<section id="reservation"><input id="vehicle_plate"></section>',{url:'https://fleet.invalid/',runScripts:'dangerously'});
 const w=dom.window,calls=[];
 let rows=[own,third],time=200000;
 w.Date.now=()=>time;
 w.api=async path=>{calls.push(path);return rows;};
 try{
  install(w,'vehicle-core-v1.js');install(w,'vehicle-typeahead-v1.js');
  const initial=await w.LariosVehicleTypeahead.load();
  assert.equal(initial.length,2);
  assert.match(calls[0],/status=not\.in\.\(retired,sold\)/);
  rows=[own,{...third,status:'retired'}];
  time+=31000;
  const refreshed=await w.LariosVehicleTypeahead.load();
  assert.equal(refreshed.length,1);
  assert.equal(w.LariosVehicleTypeahead.__test.search(rows,'2345').length,0);
  rows=[own,third];
  w.dispatchEvent(new w.Event('larios:vehicle-fleet-changed'));
  await w.LariosVehicleCore.refresh({applyMatch:false});
  assert.equal((await w.LariosVehicleTypeahead.load()).length,2);
 }finally{dom.window.close();}
});
