const assert=require('node:assert/strict');
const fs=require('node:fs');
const {test}=require('node:test');
const {JSDOM}=require('jsdom');
const {resolve}=require('node:path');
const local=resolve(__dirname,'../app-v84/www');
const manager=fs.readFileSync(process.env.LARIOS_VEHICLE_MANAGER||resolve(local,'vehicle-manager-v1.js'),'utf8');
const authority=fs.readFileSync(process.env.LARIOS_FINAL_AUTHORITY||resolve(local,'final-authority.js'),'utf8');
const plate='2468TST';
const fakeVehicle={id:'00000000-0000-4000-8000-000000000001',registration:plate,make:'MARCA PRUEBA',model:'MODELO',ownership_type:'third_party',status:'available'};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function fixture({staticScript=true,runAuthority=true,runDuplicateManually=false}={}){
 const dom=new JSDOM(`<head></head><body><main id="home"><button class="card" onclick="openScreen('vehicles')">Vehículos</button></main>${staticScript?'<script src="vehicle-manager-v1.js?v=fleet-cards-20261205"></script>':''}</body>`,
   {url:'https://fleet.invalid/',runScripts:'dangerously'});
 const w=dom.window,d=w.document,downloads=[],photos=[];
 w.LariosAccess={isAdmin:()=>true,isEmployee:()=>false};
 w.openScreen=()=>assert.fail('wrong vehicle screen');
 w.api=async s=>s.split('?')[0]==='vehicles'?[fakeVehicle]:[];
 w.LariosVehicleCornerPhotos={mount(_,v){photos.push(v.id);}};
 // Resource downloads are isolated: reproduce the exact loader ordering
 // and execute only the fleet bundle when final-authority inserts its script.
 const append=w.Node.prototype.appendChild;
 w.Node.prototype.appendChild=function(node){
   const result=append.call(this,node);
   if(node.tagName==='SCRIPT'&&new URL(node.src||w.location.href).pathname.endsWith('/vehicle-manager-v1.js')){
     downloads.push(node.src);w.queueMicrotask(()=>w.eval(manager));
   }
   return result;
 };
 if(runAuthority)w.eval(authority);
 if(staticScript)w.eval(manager);
 const first=w.LariosVehicleManager;
 if(runDuplicateManually)w.eval(manager);
 await wait(100);
 return {w,d,downloads,photos,first,close:()=>dom.window.close()};
}
async function verifyButtons(x){
 await x.w.LariosVehicleManager.open();
 x.d.querySelector('[data-lr-vm-action="card"]').click();
 const editor=x.d.getElementById('lrVehicleEditor');
 assert.match(editor.textContent,/Ficha del vehículo: 2468TST/);
 assert.deepEqual(x.photos,[fakeVehicle.id]);
 x.d.querySelector('[data-lr-vm-close]').click();
 x.d.querySelector('[data-lr-vm-action="edit"]').click();
 assert.equal(editor.querySelector('#lrVmPlate')?.value,plate);
 assert.equal(editor.querySelector('#lrVmOwner')?.value,'third_party');
}
test('production static manager and final-authority keep one fleet screen, with Ficha and Editar working',async()=>{
 const x=await fixture();
 try{
  // Fail for the deployed regression on the same buttons the user clicked.
  await verifyButtons(x);
  assert.equal(x.downloads.length,0);
  assert.equal(x.d.querySelectorAll('#lrVehiclePanel').length,1);
  assert.equal(x.w.LariosVehicleManager,x.first);
 }finally{x.close();}
});
test('second evaluation of the bundle cannot orphan the original click controller',async()=>{
 const x=await fixture({runAuthority:false,runDuplicateManually:true});
 try{
  await verifyButtons(x);
  assert.equal(x.w.LariosVehicleManager,x.first);
  assert.equal(x.d.querySelectorAll('#lrVehiclePanel').length,1);
 }finally{x.close();}
});
test('legacy entry without an explicit manager script still loads one working control',async()=>{
 const x=await fixture({staticScript:false});
 try{
  assert.equal(x.downloads.length,1);
  assert.equal(x.d.querySelectorAll('#lrVehiclePanel').length,1);
  await verifyButtons(x);
 }finally{x.close();}
});
