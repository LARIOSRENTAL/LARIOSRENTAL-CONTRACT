const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const source=process.env.LARIOS_SOURCE||path.resolve(__dirname,'../app-v84/www');
const core=process.env.LARIOS_RESERVATIONS||path.resolve(source,'reservations.js');
const cases=[
  {number:'101', status:'returned',return_effective_at:'2026-12-04T23:15:59.124322+00:00',expect:'05/12/2026 a las 00:15'},
  {number:'102', status:'collected',app_payload:{return_effective_at:'2026-12-05T13:07:00+01:00'},expect:'05/12/2026 a las 13:07'},
  {number:'103', status:'returned',expectedUnknown:true,updated_at:'2026-12-05T18:30:00Z'},
  {number:'104', status:'returned',return_effective_at:'2026-12-05T16:30:00',expectedUnknown:true},
  {number:'105', status:'returned',return_effective_at:'2026-02-31T16:30:00Z',expectedUnknown:true},
  {number:'106', status:'active',return_effective_at:'2026-12-05T13:07:00+01:00'},
  {number:'107', status:'returned',return_effective_at:'2026-07-12T10:12:25Z',expect:'12/07/2026 a las 12:12'}
];
const data=cases.map(c=>({...c,contract_number:'LR-000'+c.number,id:'fixture-'+c.number,
  return_location:'OFICINA',return_at:'2026-12-05T15:30:00Z',pickup_at:'2026-12-04T08:30:00Z',customer_name:'Prueba',vehicle_group:'A'}));
(async()=>{
 const dom=new JSDOM('<div id="agenda"></div>',{url:'https://demo.invalid/',runScripts:'outside-only',pretendToBeVisual:true});
 try{
  const w=dom.window,d=w.document;
  w.cfg={supabaseUrl:'https://fixture.invalid',supabasePublishableKey:'fixture'};
  w.token='fixture';
  w.fetch=async (url,opt)=>{
   if(url.includes('/rpc/app_list_agenda')){
    assert.equal(JSON.parse(opt.body).p_date,'2026-12-05');
    return {ok:true,json:async()=>data};
   }
   if(/collaborators|collaborator_aliases/.test(url))return {ok:true,json:async()=>[]};
   throw Error('Unexpected non-fixture request: '+url);
  };
  w.eval(fs.readFileSync(core,'utf8'));
  w.eval(fs.readFileSync(path.join(source,'agenda-actual-collection-v1.js'),'utf8'));
  await w.LariosReservations.loadAgenda('2026-12-05');
  await new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)));
  const cards=[...d.querySelectorAll('.agendaCol:nth-child(2) .agendaItem')];
  assert.equal(cards.length,cases.length);
  for(const item of cases){
   const card=cards.find(e=>e.querySelector('.agendaNumber')?.textContent.endsWith(item.number));
   assert.ok(card,item.number);
   assert.equal(card.querySelector('.agendaTime').textContent,'16:30','scheduled time/agenda selection unchanged');
   const actual=card.querySelector('.lrActualCollection');
   if(item.expect){
    assert.equal(actual.querySelector('time').textContent,item.expect,item.number);
    assert.ok(actual.querySelector('time').getAttribute('datetime').endsWith('Z'));
    assert.ok(card.querySelector('.agendaReturnCollectedAction').disabled);
   }else if(item.expectedUnknown){
    assert.equal(actual.textContent,'Fecha y hora de recogida no registradas');
    assert.equal(actual.querySelector('time'),null);
   }else{
    assert.equal(actual,null,'open WhatsApp payment return clock is not displayed as recorded collection');
    assert.equal(card.querySelector('.agendaReturnCollectedAction').textContent,'Marcar como recogido');
   }
  }
  console.log('PASS: actual agenda return cards show recorded Madrid time across midnight/DST; preserve planned time; no fabricated historical time or premature closed badge.');
 }finally{dom.window.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
