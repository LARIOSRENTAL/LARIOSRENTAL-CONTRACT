'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {performance}=require('node:perf_hooks');
const {test}=require('node:test');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../app-v84/www/pdf-authority-v3.js'),'utf8');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const id='11111111-1111-4111-8111-111111111111';

function editor({fontMs=0, draftMs=0, failRegular=0, failUpload=false}={}){
 const fees=[],alerts=[],downloads=[],ops=[],fonts=[],scripts=[],listeners=new Map();
 let pdfBytes,draftCompleted=false;
 const fields={};
 const el=()=>({style:{},dataset:{},children:[],classList:{add(){},remove(){}},setAttribute(){},appendChild(c){this.children.push(c)},remove(){},click(){if(this.href)downloads.push(this.download)}});
 Object.entries({customer_name:'CLIENTE SINTÉTICO',customer_phone:'600000000',customer_document:'TEST',vehicle_group:'E-BIKE',payment_method:'Efectivo',rental_price:'30',pickup_date:'2026-12-05',return_date:'2026-12-06'}).forEach(([k,value])=>fields[k]={...el(),value});
 for(const k of ['cash_without_card','terms_accepted','service_email_notice_acknowledged'])fields[k]={...el(),checked:true};
 fields.signatureCanvas={...el(),width:8,height:1,getContext:()=>({getImageData:()=>({data:Uint8Array.from({length:32},(_,i)=>i%4===3?255:0)})}),toDataURL:()=>'data:image/png;base64,from-synthetic-signature'};
 const button={...el(),textContent:'Generar contrato'};
 const document={documentElement:{dataset:{}},scripts,getElementById:k=>fields[k]||null,querySelectorAll:s=>s==='button'?[button]:[],createElement:el,head:{appendChild(s){scripts.push(s)}},body:{appendChild(){}},addEventListener(k,f){(listeners.get(k)||listeners.set(k,[]).get(k)).push(f)}};
 class LocalURL extends URL{static createObjectURL(blob){pdfBytes=blob.size;return 'blob:synthetic'}static revokeObjectURL(){}}
 const timeout=(f,t)=>{const ticket=setTimeout(f,t);ticket.unref();return ticket};
 const font={widthOfTextAtSize:()=>3};
 const ctx=vm.createContext({document,URL:LocalURL,Blob,location:{href:'https://synthetic.invalid/'},performance,requestAnimationFrame(){},console:{log(){},warn(){},error(){}},setTimeout:timeout,cfg:{supabaseUrl:'https://synthetic.invalid',supabasePublishableKey:'mock'},token:'mock',alert:x=>alerts.push(x),PDFLib:{rgb(){},PDFDocument:{async load(){ops.push('build');return {registerFontkit(){},getPage:()=>({drawText(){},drawRectangle(){},drawImage(){}}),embedFont:()=>font,embedPng:()=>({}),save:()=>new Uint8Array([37,80,68,70])}}}},fontkit:{},fetch:async(url,init={})=>{
   if(url.includes('NotoSans-')){
     const weight=url.includes('-400')?'400':'700';
     fonts.push({weight,cache:init.cache,startedBeforeDraftCompleted:!draftCompleted});
     await delay(fontMs);
     if(weight==='400'&&failRegular>0){failRegular--;return {ok:false}}
     return {ok:true,arrayBuffer:async()=>new ArrayBuffer(16)};
   }
   if(url.includes('/assets/'))return {ok:true,arrayBuffer:async()=>new ArrayBuffer(16)};
   if(url.endsWith('/rpc/app_save_contract')){
     const {p_payload:p}=JSON.parse(init.body);ops.push(p.status);fees.push(p.total);
     if(p.status==='draft'){await delay(draftMs);draftCompleted=true}
     return {ok:true,json:async()=>({id,status:p.status,contract_number:999999})};
   }
   if(url.includes('/storage/')){ops.push('upload');return {ok:!failUpload,text:async()=>'<failure in test>'}}
   if(url.endsWith('app_set_contract_artifacts')){
     ops.push('link');return {ok:true,json:async()=>({pdf_path:JSON.parse(init.body).p_pdf_path})};
   }
   if(url.endsWith('app_set_contract_generator')){ops.push('audit');return {ok:true,json:async()=>({})}}
   throw Error('Unexpected mocked request '+url);
 }});
 ctx.window=ctx;
 ctx.LariosReservations={save(){throw Error('Incorrect button handler')},close(){}};
 ctx.LariosCurrentContractId=id;
 return {ctx,ops,downloads,fonts,alerts,fees,button,get pdfBytes(){return pdfBytes},load(code=source){vm.runInContext(code,ctx)},open(){listeners.get('larios:reservation-opened')?.forEach(f=>f({detail:{id}}))},generate(){return ctx.LariosReservations.save('confirmed')}};
}

test('editar reserva: prefetches both Unicode fonts, caches shared asset bytes, saves and downloads once',async()=>{
 const e=editor({fontMs:15});
 e.load();e.open();e.open();e.load();e.open();
 assert.equal(e.fonts.length,2,'two resources only, even after reinstallation');
 // All static requests must start while the editor is open.
 assert.equal(e.ops.length,0);
 const first=e.generate();const repeat=e.generate();await Promise.all([first,repeat]);
 assert.deepEqual(e.ops,['draft','build','upload','link','confirmed','audit']);
 assert.deepEqual(e.downloads,['LR-999999.pdf']);
 assert.equal(e.pdfBytes,4);
 assert.deepEqual(e.fees,['30.00','30.00']);
 assert.equal(e.alerts.length,0);
 assert.equal(e.button.disabled,false);
 await e.generate();
 assert.equal(e.fonts.length,2);
 assert.ok(e.fonts.every(x=>x.cache==='force-cache'));
 assert.deepEqual(e.downloads,['LR-999999.pdf','LR-999999.pdf']);
 const native=editor({failRegular:1});native.load();native.open();
 await delay(20); // Failed speculative fetch must not lock generation.
 await native.generate();
 assert.deepEqual(native.fonts.map(x=>x.weight),['400','700','400']);
 assert.deepEqual(native.downloads,['LR-999999.pdf']);
 assert.equal(native.alerts.length,0);
});

test('editar reserva: waits for mandatory storage when assets are warm and blocks failed uploads',async()=>{
 const e=editor({failUpload:true});
 e.load();e.open();await e.generate();
 assert.deepEqual(e.ops,['draft','build','upload']);
 assert.deepEqual(e.downloads,[]);
 assert.match(e.alerts.join(' '),/No se pudo guardar el PDF/);
 assert.equal(e.button.disabled,false);
});

test('cold generation starts font assets in parallel with the draft, without reordering writes',async()=>{
 const e=editor({fontMs:30,draftMs:80});e.load();
 await e.generate();
 assert.equal(e.fonts.length,2);
 assert.ok(e.fonts.every(x=>x.startedBeforeDraftCompleted),'font fetches must already be in flight while draft is delayed');
 assert.deepEqual(e.ops,['draft','build','upload','link','confirmed','audit']);
 assert.deepEqual(e.downloads,['LR-999999.pdf']);
});
