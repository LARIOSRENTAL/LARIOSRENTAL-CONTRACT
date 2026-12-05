const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '../',process.env.LARIOS_SOURCE || 'app-v84/www');
const pageNames = ['cliente.html','cliente-v2.html','cliente-v3.html','cliente-v4.html'];
const savedAddress={street:'Calle de prueba',number:'1',city:'Ciudad privada',postal_code:'00000'};
function testPage(name){
  const html=fs.readFileSync(path.join(root,name),'utf8');
  const dom=new JSDOM(html,{url:'https://test.invalid/'+name,runScripts:'outside-only'});
  const w=dom.window,d=w.document,$=id=>d.getElementById(id);
  const notices=[], requests=[], timers=new Map();
  let active=null,poll,seq=0;
  let delaySeq=0;
  w.scrollTo=()=>{};
  w.alert=msg=>notices.push(msg);
  w.setInterval=fn=>{poll=fn;return 1};
  w.clearInterval=()=>{};
  w.setTimeout=fn=>{timers.set(++delaySeq,fn);return delaySeq};
  w.clearTimeout=id=>timers.delete(id);
  w.requestAnimationFrame=fn=>{fn();return 1};
  w.HTMLCanvasElement.prototype.getBoundingClientRect=()=>({width:200,height:100,left:0,top:0});
  w.HTMLCanvasElement.prototype.getContext=()=>({scale(){},setTransform(){},clearRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){}});
  w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/png;base64,test-only';
  w.LARIOS_CONFIG={supabaseUrl:'https://fixture.invalid',supabasePublishableKey:'fixture'};
  w.XMLHttpRequest=class{
    open(_,url){this.method=url.split('/').pop();}
    setRequestHeader(){}
    send(body){
      const params=JSON.parse(body);
      requests.push({method:this.method,params});
      this.status=200;this.readyState=4;
      this.responseText=JSON.stringify(this.method==='tablet_poll'?active:true);
      this.onreadystatechange();
    }
  };
  function flush(){for(const [id,fn] of [...timers]){timers.delete(id);fn();}}
  function open(vehicle_group,data={}){
    flush(); // finish the previous job's "received" screen
    active={job_id:'fixture-'+(++seq),payload:{vehicle_group,customer_phone:'600000000',customer_email:'contacto@example.invalid',
      customer_address:'Calle de prueba 1, Ciudad privada 00000',customer_address_parts:savedAddress,
      full_insurance:true,full_insurance_quote:15,insurance_total:15,franchise:450,rental_price:60,total:75,...data}};
    poll();
    flush();
    assert.equal($('step1').classList.contains('hidden'),false,name+': job loaded: '+vehicle_group+' · '+$('pairStatus').textContent);
  }
  function payloadFor(method){
    return requests.filter(r=>r.method===method&&r.params.p_job_id===active.job_id).at(-1)?.params.p_response;
  }
  function signAndSubmit(){
    w.confirmData();flush();
    $('terms').checked=true;
    const c=$('sig');
    const event={preventDefault(){},clientX:1,clientY:2};
    const pointer=typeof c.onpointerdown==='function';
    c[pointer?'onpointerdown':'onmousedown'](event);
    c[pointer?'onpointermove':'onmousemove']({...event,clientX:2});
    c[pointer?'onpointerup':'onmouseup'](event);
    flush();
    w.submitAll();
    const response=payloadFor('tablet_submit');
    assert.ok(response,name+': signed reply sent');
    assert.equal(response.customer_phone,'600000000');
    assert.equal(response.customer_email,'contacto@example.invalid');
    assert.equal(response.accepted_terms,true);
    return response;
  }
  try{
    for(const script of d.querySelectorAll('script')){
      if(!script.getAttribute('src'))w.eval(script.textContent);
      else if(script.getAttribute('src').startsWith('tablet-'))w.eval(fs.readFileSync(path.join(root,script.getAttribute('src').split('?')[0]),'utf8'));
    }
    for(const group of ['BICICLETA','E-BIKE','Bici eléctrica','B1','B2']){
      open(group);
      assert.equal($('lrCustomerAddress').hidden,true);
      assert.equal($('lrCustomerAddress').disabled,true);
      assert.deepEqual([...$('step1').querySelectorAll('input:not(:disabled)')].map(e=>e.id),['phone','email']);
      assert.equal($('fullBox').hidden,true,name+': no full coverage option for '+group);
      (w.selectInsurance||w.chooseInsurance||(()=>{}))(true); // a stale UI event must not bypass the exclusion
      w.goStep(2);
      assert.equal($('step2').classList.contains('hidden'),false);
      assert.doesNotMatch($('priceRows').textContent,/Seguro completo|Full insurance/);
      w.goStep(3);
      assert.doesNotMatch($('reviewRows').textContent,/Ciudad privada|Calle de prueba/);
      const response=signAndSubmit();
      assert.equal(Object.hasOwn(response,'customer_address'),false);
      assert.equal(Object.hasOwn(response,'customer_address_parts'),false);
      assert.notEqual(response.full_insurance,true);
      if(name==='cliente.html'){
        const live=payloadFor('tablet_update');
        assert.ok(live);
        assert.equal(Object.hasOwn(live,'customer_address'),false);
        assert.equal(Object.hasOwn(live,'customer_address_parts'),false);
        assert.equal(live.full_insurance,false);
      }
    }
    for(const group of ['50cc','Grupo 125 cc','moto','M1','M2','125','G 125 cc','Group Scooter']){
      open(group);
      assert.equal($('lrCustomerAddress').hidden,false);
      assert.equal($('fullBox').hidden,true,name+': no full coverage option for '+group);
      $('customer_address_city_postal').value='';
      const blockedAt=notices.length;
      w.goStep(2);
      assert.equal(notices.length,blockedAt+1);
      assert.match(notices.at(-1),/domicilio/);
      $('customer_address_city_postal').value='Ciudad privada 00000';
      w.goStep(2);w.goStep(3);
      const response=signAndSubmit();
      assert.equal(response.customer_address_parts.city,'Ciudad privada');
      assert.equal(response.full_insurance,false);
      assert.equal(response.franchise,400);
    }
    open('Grupo A',{assigned_vehicle_group:'125CC',franchise:600});
    assert.equal($('fullBox').hidden,true,name+': actual scooter outranks booked car');
    assert.equal($('standardFranchise').textContent,'400,00 €');
    for(const group of ['Grupo D','A']){
      open(group,{full_insurance:name==='cliente-v2.html'});
      assert.equal($('lrCustomerAddress').hidden,false);
      assert.equal($('lrCustomerAddress').disabled,false);
      assert.equal($('fullBox').hidden,false,name+': cars still offer full coverage');
      (w.selectInsurance||w.chooseInsurance||(()=>{}))(true);
      w.goStep(2);
      assert.match($('priceRows').textContent,/Seguro completo/);
      w.goStep(3);
      assert.match($('reviewRows').textContent,/Ciudad privada/);
      const response=signAndSubmit();
      assert.equal(response.customer_address_parts.city,'Ciudad privada');
      if(name!=='cliente-v2.html'){assert.equal(response.full_insurance,true);assert.equal(response.total,75);}
    }
    console.log('PASS', name, 'bicycle and e-bike contact/privacy, motorcycle exclusion, and unchanged car coverage/signature');
  }finally{w.close();}
}
pageNames.forEach(testPage);
