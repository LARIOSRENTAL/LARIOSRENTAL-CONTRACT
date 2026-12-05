const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const PDF = require('../static/vendor/pdf-lib.min.js');
// In this harness app code runs in jsdom but PDF-lib runs in Node. Its runtime
// instanceof Array check needs a Node array; in the web app both share a realm.
for(const method of ['setKeywords','copyPages']){
  const original=PDF.PDFDocument.prototype[method];
  PDF.PDFDocument.prototype[method]=function(...args){
    const index=method==='setKeywords'?0:1;
    args[index]=Array.from(args[index]);
    return original.apply(this,args);
  };
}
const photoSource = fs.readFileSync(require.resolve('../app-v84/www/vehicle-corner-photos-v1.js'), 'utf8');
const authoritySource = fs.readFileSync(require.resolve('../app-v84/www/pdf-authority-v3.js'), 'utf8');
const managerSource = fs.readFileSync(require.resolve('../app-v84/www/vehicle-manager-v1.js'), 'utf8');
const indexSource = fs.readFileSync(require.resolve('../app-v84/www/index.html'), 'utf8');
const migration = fs.readFileSync(require.resolve('../supabase/migrations/20261204113000_vehicle_corner_photos.sql'), 'utf8');
const fixture = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgFBgcGBQgHBgcJCAgJDBMMDAsLDBgREg4THBgdHRsYGxofIywlHyEqIRobJjQnKi4vMTIxHiU2OjYwOiwwMTD/2wBDAQgJCQwKDBcMDBcwIBsgMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDD/wAARCAAKABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAgb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCZAFDP/9k=','base64');
const id = '00112233-4455-6677-8899-aabbccddeeff';
const id2 = '00112233-4455-6677-8899-aabbccddee00';
const plate = '0000ZZZ', plate2 = '0001ZZZ';
const contractId='10000000-0000-4000-8000-000000000001';
const testRecord = {id:contractId,status:'draft',vehicle_plate:plate,vehicle_group:'B',vehicle_quantity:1};
const vehicles = [{id,registration:plate},{id:id2,registration:plate2}];
const dates = ['2026-11-18T18:17:00Z','2026-11-18T18:18:00Z','2026-11-18T18:19:00Z','2026-11-18T18:20:00Z'];
const wait=async (predicate,label)=>{
  for(let n=0;n<60;n++){
    if(predicate())return;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.fail(label);
};
function mountFixture(initial={}){
  const dom=new JSDOM(`<!doctype html><section id="reservation">
    <form id="reservationForm"><input id="vehicle_plate" value="${plate}">
    <input id="vehicle_group" value="B"><input id="vehicle_quantity" value="1">
    <div class="contractStep"><canvas id="damageCanvas"></canvas><button type="button" id="keepDrawing">Borrar marcas</button></div>
    </form></section><div id="lrVehicleEditor"></div>`,{url:'https://synthetic.invalid/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,d=w.document,stats={list:0,download:0,uploads:0,urlRevokes:0,fetches:[]};
  const store=new Map(Object.entries(initial));
  const failures={list:false,upload:false,issuedTimeout:false,download:new Set()};
  const priorPdfs=new Map();
  const jpeg=()=>new Blob([fixture],{type:'image/jpeg'});
  w.Blob=Blob;
  w.cfg={supabaseUrl:'https://synthetic.invalid',supabasePublishableKey:'mock-publishable'};
  w.token='mock-staff-session';
  w.LariosCurrentContractId=testRecord.id;
  w.LariosCurrentContract={...testRecord};
  w.LariosVehicleCore={load:async()=>vehicles};
  w.URL.createObjectURL=()=>('blob:synthetic/'+Math.random());
  w.URL.revokeObjectURL=()=>{stats.urlRevokes++};
  w.Image=class{
    set src(_) {this.naturalWidth=16;this.naturalHeight=10;queueMicrotask(()=>this.onload?.())}
  };
  w.HTMLCanvasElement.prototype.getContext=()=>({fillRect(){},drawImage(){}});
  w.HTMLCanvasElement.prototype.toBlob=(callback)=>queueMicrotask(()=>callback(jpeg()));
  w.fetch=async (raw,opts={})=>{
    const url=new URL(raw);
    assert.equal(url.host,'synthetic.invalid');
    assert.equal(opts.headers.Authorization,'Bearer mock-staff-session');
    stats.fetches.push([url.pathname,opts.method||'GET']);
    if(url.pathname==='/storage/v1/object/list/vehicle-corner-photos'){
      stats.list++;
      if(failures.list)return {ok:false};
      const {prefix}=JSON.parse(opts.body);
      const rows=[...store.entries()].filter(([key])=>key.startsWith(prefix+'/')).map(([key,row])=>{
        return {name:key.slice(prefix.length+1),updated_at:row.date};
      });
      return {ok:true,json:async()=>rows};
    }
    if(url.pathname.startsWith('/storage/v1/object/authenticated/contracts/')){
      if(failures.issuedTimeout)return new Promise(()=>{});
      const bytes=priorPdfs.get(url.pathname.split('/contracts/')[1]);
      return {ok:!!bytes,headers:{get:()=>bytes?.length||0},arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
    }
    const key=url.pathname.split('/vehicle-corner-photos/')[1];
    if(opts.method==='POST'){
      stats.uploads++;
      assert.equal(opts.headers['Content-Type'],'image/jpeg');
      assert.equal(opts.headers['x-upsert'],'true');
      if(failures.upload)return {ok:false};
      store.set(key,{date:dates[3],blob:opts.body});
      return {ok:true};
    }
    assert.match(url.pathname,/^\/storage\/v1\/object\/authenticated\//);
    stats.download++;
    if(failures.download.has(key)||!store.has(key))return {ok:false};
    return {ok:true,blob:async()=>store.get(key).blob||jpeg()};
  };
  w.eval(photoSource);
  const api=w.LariosVehicleCornerPhotos;
  return {dom,w,d,stats,store,failures,priorPdfs,api,jpeg};
}
async function pdfWith(api,record,prior){
  const doc=await PDF.PDFDocument.create();
  doc.addPage([595,842]);doc.addPage([595,842]);
  const font=await doc.embedFont(PDF.StandardFonts.Helvetica);
  const bold=await doc.embedFont(PDF.StandardFonts.HelveticaBold);
  const added=await api.appendToPdf(doc,font,bold,record,prior,PDF);
  const verified=await PDF.PDFDocument.load(await doc.save());
  return {added,doc:verified};
}
async function checkGenerateButton(fixture,expectPhotos,issuedOptions){
  const {w,d,stats}=fixture, form=d.getElementById('reservationForm');
  const required={customer_name:'CLIENTE SINTÉTICO',customer_phone:'600000000',customer_document:'PRUEBA',
    driving_license:'PRUEBA',payment_method:'Efectivo',rental_price:'87',rental_days:'1',fuel_out:'3/8'};
  for(const [id,value] of Object.entries(required)){
    const input=d.createElement('input');input.id=id;input.value=value;form.append(input);
  }
  d.getElementById('fuel_out').dataset.userSelected='1';
  for(const id of ['terms_accepted','service_email_notice_acknowledged','cash_without_card']){
    const checkbox=d.createElement('input');checkbox.type='checkbox';checkbox.id=id;checkbox.checked=true;form.append(checkbox);
  }
  const signature=d.createElement('canvas'),pixels=new Uint8ClampedArray(8*4);
  for(let i=3;i<pixels.length;i+=4)pixels[i]=255;
  signature.id='signatureCanvas';signature.width=8;signature.height=1;
  signature.getContext=()=>({getImageData:()=>({data:pixels})});
  signature.toDataURL=()=> 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=';
  form.append(signature);
  const buttons=d.createElement('div'),button=d.createElement('button');
  buttons.className='finalActions';button.textContent=issuedOptions?'Regenerar contrato y enviar':'Generar contrato y enviar';button.type='button';
  buttons.append(button);form.append(buttons);
  const saveStatuses=[],alerts=[];
  let uploaded,preview,clicked;
  w.alert=message=>alerts.push(message);
  w.PDFLib=PDF;
  w.fontkit=require('../app-v84/node_modules/@pdf-lib/fontkit');
  const contractPath=contractId+'/LR-999999.pdf';
  if(issuedOptions){
    w.LariosCurrentContract={...testRecord,status:'confirmed',pdf_path:contractPath};
    fixture.priorPdfs.set(contractPath,issuedOptions.bytes);
    fixture.failures.issuedTimeout=issuedOptions.timeout;
  }
  const offlineFetch=w.fetch;
  w.fetch=async (raw,opts={})=>{
    const url=new URL(raw);
    assert.equal(url.host,'synthetic.invalid');
    if(url.pathname.startsWith('/assets/')){
      const bytes=fs.readFileSync(require.resolve('../app-v84/www'+url.pathname));
      return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
    }
    if(url.pathname.endsWith('/rpc/app_save_contract')){
      const status=JSON.parse(opts.body).p_payload.status;saveStatuses.push(status);
      return {ok:true,json:async()=>({...testRecord,status,contract_number:999999})};
    }
    if(url.pathname.endsWith('/object/contracts/'+contractPath)){uploaded=opts.body;return {ok:true}}
    if(url.pathname.endsWith('/rpc/app_set_contract_artifacts'))return {ok:true,json:async()=>({pdf_path:contractPath})};
    if(url.pathname.endsWith('/rpc/app_set_contract_generator'))return {ok:true,json:async()=>({})};
    assert.ok(!url.pathname.includes('send-contract'),'no email service in this test');
    return offlineFetch(raw,opts);
  };
  const existingURL=w.URL.createObjectURL;
  w.URL.createObjectURL=blob=>{if(blob.type==='application/pdf')preview=blob;return existingURL(blob)};
  w.HTMLAnchorElement.prototype.click=function(){};
  w.LariosReservations={save(){throw Error('Authoritative button handler did not install')},close(){}};
  w.eval(authoritySource);
  button.addEventListener('click',()=>{clicked=w.LariosReservations.save('confirmed')});
  button.click();await clicked;
  if(issuedOptions?.timeout){
    assert.equal(alerts.length,1);
    assert.match(alerts[0],/Se conserva el contrato emitido/);
    assert.deepEqual(saveStatuses,[],'unreadable original cannot change reservation status');
    assert.equal(uploaded,undefined,'must not overwrite the issued PDF');
    assert.equal(preview,undefined,'must not show an incomplete regeneration');
    assert.equal(button.disabled,false,'regeneration can be retried');
    return stats;
  }
  assert.deepEqual(alerts,[]);
  assert.deepEqual(saveStatuses,['draft','confirmed']);
  assert.ok(preview,'the generated PDF is opened/downloaded');
  assert.equal(preview,uploaded,'download is the same PDF as the linked artifact');
  const doc=await PDF.PDFDocument.load(await preview.arrayBuffer());
  assert.equal(doc.getPageCount(),expectPhotos?3:2,'either the original two pages, or one photo page appended after them');
  if(expectPhotos)assert.equal(photoCount(doc),issuedOptions?.count||4);
  return stats;
}
function photoCount(doc){
  const page=doc.getPage(doc.getPageCount()-1);
  const xob=page.node.Resources()?.lookupMaybe(PDF.PDFName.of('XObject'),PDF.PDFDict);
  return xob?.keys().length||0;
}
(async()=>{
  assert.match(indexSource,/script src="vehicle-corner-photos-v1\.js/);
  assert.match(authoritySource,/appendToPdf\(doc,font,bold,record,[^;]+\)\}catch/);
  assert.ok(authoritySource.indexOf('appendToPdf(doc') < authoritySource.indexOf('const bytes=await doc.save()'));
  assert.match(managerSource,/LariosVehicleManager\.photos/);
  assert.match(managerSource,/LariosVehicleCornerPhotos\.mount\(section,vehicle,admin\(\)\)/);
  assert.match(migration,/values \('vehicle-corner-photos', 'vehicle-corner-photos', false, 819200, array\['image\/jpeg'\]\)/);
  assert.match(migration,/public\.app_current_role\(\) in \('employee', 'admin'\)/);
  assert.match(migration,/exists \(select 1 from public\.vehicles v where v\.id = split_part/);

  const first=mountFixture();
  try{
    const {w,d,api,stats,store,failures,jpeg}=first;
    assert.equal(api.__test.findVehicle('0000-ZZZ',vehicles).id,id);
    assert.equal(api.__test.findVehicle(plate,[...vehicles,{...vehicles[0],id:id2}]),null);
    assert.equal(api.__test.isSingleVehicle('E-BIKE',1),false);
    assert.equal(api.__test.isSingleVehicle('B',2),false);
    assert.equal(api.__test.formatDate(dates[0]).includes('19:17'),true);
    await wait(()=>d.querySelectorAll('#lrContractVehiclePhotos .lrVehiclePhotoCell').length===4,'4 angles in Editar reserva');
    assert.ok(d.getElementById('damageCanvas'));
    assert.ok(d.getElementById('keepDrawing'));
    assert.equal(d.querySelectorAll('#lrContractVehiclePhotos input[capture=environment]').length,4);
    assert.equal(d.querySelectorAll('#lrContractVehiclePhotos input[required]').length,0);
    const empty=await pdfWith(api,testRecord);
    assert.equal(empty.added,false);assert.equal(empty.doc.getPageCount(),2);
    assert.equal(stats.download,0,'empty slots cause no photo downloads');

    const input=d.querySelector('#lrContractVehiclePhotos input[capture=environment]');
    const attach=()=>{Object.defineProperty(input,'files',{value:[jpeg()],configurable:true});input.dispatchEvent(new w.Event('change',{bubbles:true}))};
    failures.upload=true;attach();
    await wait(()=>d.querySelector('#lrContractVehiclePhotos [role=status]').textContent.includes('No se guardó'),'upload error is visible without blocking');
    assert.equal((await pdfWith(api,testRecord)).doc.getPageCount(),2);
    failures.upload=false;attach();
    await wait(()=>d.querySelector('#lrContractVehiclePhotos [role=status]').textContent.includes('foto guardada'),'camera capture saves on vehicle');
    assert.ok(store.has(id+'/front-left.jpg'));
    const partial=await pdfWith(api,testRecord);
    assert.equal(partial.added,true);assert.equal(partial.doc.getPageCount(),3);assert.equal(photoCount(partial.doc),1);
    await assert.rejects(pdfWith(api,testRecord,{...testRecord,status:'confirmed',pdf_path:'existing-artifact'}),/Se conserva el contrato emitido/);

    const second=mountFixture(Object.fromEntries(api.__test.angles.map(([key],i)=>[id+'/'+key+'.jpg',{date:dates[i]}])));
    try{
      const snapshot=await pdfWith(second.api,testRecord);
      assert.equal(snapshot.added,true);
      assert.equal(snapshot.doc.getPageCount(),3);
      assert.equal(photoCount(snapshot.doc),4,'vehicle images survive a fresh session');
      assert.equal(second.stats.list,1);
      const incorrect=await pdfWith(second.api,{...testRecord,vehicle_id:id2});
      assert.equal(incorrect.doc.getPageCount(),2,'never attach images of a different vehicle');
      const other=await pdfWith(second.api,{...testRecord,vehicle_plate:plate2});
      assert.equal(other.doc.getPageCount(),2);
      const issuedPath=contractId+'/LR-999999.pdf';
      second.priorPdfs.set(issuedPath,await partial.doc.save());
      const oldPhoto=await pdfWith(second.api,testRecord,{...testRecord,status:'confirmed',pdf_path:issuedPath});
      assert.equal(oldPhoto.doc.getPageCount(),3,'existing issued annex stays at the end on explicit regeneration');
      assert.equal(photoCount(oldPhoto.doc),1,'never replace the one historic image with four newer images');
      assert.equal(oldPhoto.doc.getKeywords(),'larios-corner-photo-annex-v1:'+contractId);
      second.priorPdfs.delete(issuedPath);
      await assert.rejects(pdfWith(second.api,testRecord,{...testRecord,status:'confirmed',pdf_path:issuedPath}),/Se conserva el contrato emitido/);
      const unmarked=await PDF.PDFDocument.create();unmarked.addPage();unmarked.addPage();unmarked.addPage();
      second.priorPdfs.set(issuedPath,await unmarked.save());
      const priorWithoutAnnex=await pdfWith(second.api,testRecord,{...testRecord,status:'confirmed',pdf_path:issuedPath});
      assert.equal(priorWithoutAnnex.doc.getPageCount(),2,'does not copy any last page without the specific annex marker');
    }finally{second.dom.window.close()}

    const timeout=mountFixture();
    try{
      // Simulates a photo store that is down, not the contract store.
      timeout.failures.list=true;
      const noAnnex=await pdfWith(timeout.api,testRecord);
      assert.equal(noAnnex.doc.getPageCount(),2);
    }finally{timeout.dom.window.close()}
  }finally{first.dom.window.close()}
  if(fs.existsSync(require('node:path').join(__dirname,'../app-v84/node_modules/@pdf-lib/fontkit'))){
    for(const photos of [true,false]){
      const context=mountFixture(photos?Object.fromEntries(['front-left','front-right','rear-left','rear-right'].map((key,i)=>[id+'/'+key+'.jpg',{date:dates[i]}])):{});
      try{
        if(!photos)context.failures.list=true;
        await checkGenerateButton(context,photos);
      }finally{context.dom.window.close()}
    }
    const prior=mountFixture({[id+'/front-left.jpg']:{date:dates[0]}});
    let priorBytes;
    try{priorBytes=await (await pdfWith(prior.api,testRecord)).doc.save()}
    finally{prior.dom.window.close()}
    for(const timeout of [false,true]){
      const context=mountFixture({[id+'/rear-left.jpg']:{date:dates[1]}});
      try{
        await checkGenerateButton(context,true,{timeout,bytes:priorBytes,count:1});
        const reads=context.stats.fetches.filter(([path])=>path.includes('/authenticated/contracts/'));
        assert.equal(reads.length,1,'reads historical snapshot once');
      }finally{context.dom.window.close()}
    }
    console.log('PASS Generar contrato with 0/4 photos; Regenerar retains historical annex and does not write on timeout');
  }else{
    console.log('SKIP full button fixture: npm ci --prefix app-v84 installs fontkit');
  }
  console.log('PASS optional corner capture, compatible diagram, private vehicle storage, final PDF page and no-photo fallback');
})().catch(error=>{console.error(error);process.exitCode=1});
