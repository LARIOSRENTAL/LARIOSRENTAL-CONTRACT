const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const dir=process.env.SAVE_SOURCE||'app-v84/www';
const code=fs.readFileSync(dir+'/vehicle-manager-v1.js','utf8');
const index=fs.readFileSync(dir+'/index.html','utf8');
const api=index.match(/async function api\(path,opt=\{\},retry=true\)\{.*?(?=async function)/s)[0];
const delay=()=>new Promise(r=>setTimeout(r,15));
const row={id:'11111111-2222-4333-8444-555555555555',registration:'1234ABC',make:'MARCA',model:'MODELO',status:'available',ownership_type:'owned'};
function json(value,status=200){return new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}})}
async function setup({mode='shared',failReload=false,failWrite=false}={}){
 const dom=new JSDOM('<div id="home"></div><div id="list"></div>',{url:'https://test.invalid/',runScripts:'outside-only'});
 const w=dom.window,d=w.document,$=k=>d.getElementById(k);
 const data={count:0,gets:0,alerts:[],body:null};
 w.LariosAccess={isAdmin:()=>true};w.cfg={supabaseUrl:'https://fixture.invalid',supabasePublishableKey:'fixture'};
 w.token='fixture';w.hdr=()=>({'Content-Type':'application/json'});w.alert=s=>data.alerts.push(s);w.scrollTo=()=>{};
 let release;
 w.fetch=async (url,opt={})=>{
   const name=url.split('/rest/v1/').pop();
   if(opt.method==='POST'||opt.method==='PATCH'){
    assert.equal(opt.headers.Prefer,'return=minimal');data.count++;data.body=JSON.parse(opt.body);
    if(failWrite)return json({code:'23505',message:'duplicate key'},409);
    if(opt.method==='POST'){
      await new Promise(resolve=>{release=resolve});
      return new Response(null,{status:201});
    }
    return new Response(null,{status:204});
   }
   if(name.startsWith('vehicles?')){
    data.gets++;
    if(failReload&&data.gets>1)return json({message:'fixture unavailable'},500);
    return json([row]);
   }
   if(name.startsWith('contracts?'))return json([]);
   throw Error('Unexpected mocked route: '+name);
 };
 if(mode==='shared')w.eval(api);
 w.eval(code);
 d.dispatchEvent(new w.Event('DOMContentLoaded'));await delay();
 await w.LariosVehicleManager.open();
 return {w,d,$,data,release:()=>release?.(),close:()=>dom.window.close()};
}
function submit(f){
 const form=f.$('lrVehicleForm');form.dispatchEvent(new f.w.Event('submit',{bubbles:true,cancelable:true}));
 return form;
}
function fill(f){
 f.w.LariosVehicleManager.newVehicle();
 f.$('lrVmPlate').value='9999 ZZZ';f.$('lrVmMake').value='KIA';f.$('lrVmModel').value='PICANTO';f.$('lrVmFuel').value='GASOLINA';
}
(async()=>{
 for(const mode of ['shared','fallback']){
  const f=await setup({mode});
  try{
   fill(f);const form=submit(f);
   if(!process.env.SAVE_BASELINE){
    submit(f);
    assert.equal(form.querySelector('button[type="submit"]').disabled,true);
   }
   assert.equal(f.data.count,1,'no repeat POST for a double submit');
   f.release();await delay();
   assert.equal(f.data.body.registration,'9999ZZZ');
   assert.deepEqual(f.data.alerts,['Vehículo añadido.']);
   assert.equal(f.$('lrVehicleForm'),null);
   f.w.LariosVehicleManager.edit(row.id);
   submit(f);await delay();
   assert.deepEqual(f.data.alerts,['Vehículo añadido.','Vehículo actualizado.']);
  }finally{f.close()}
 }
 const f=await setup({failReload:true});
 try{fill(f);submit(f);f.release();await delay();
  assert.equal(f.data.count,1);
  assert.match(f.data.alerts[0],/^Vehículo añadido.*Actualizar/);
  assert.equal(f.$('lrVehicleForm'),null);
 }finally{f.close()}
 const e=await setup({failWrite:true});
 try{fill(e);submit(e);await delay();
  assert.equal(e.data.count,1);
  assert.match(e.data.alerts[0],/^Ya existe un vehículo/);
  assert.ok(e.$('lrVehicleForm'));
 }finally{e.close()}
 console.log('PASS 201 empty in shared and fallback transport, 204 edits, no double submit, refreshed-list failure still reports success, genuine 409 still reported.');
})().catch(err=>{console.error(err);process.exitCode=1;});
