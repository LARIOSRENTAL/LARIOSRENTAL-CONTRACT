(function(){
'use strict';
const $=id=>document.getElementById(id);let record=null,recordId='',resumeTimer=null,cashDirty=false;
function headers(){return{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'}}
async function rpc(name,body){const r=await fetch(cfg.supabaseUrl+'/rest/v1/rpc/'+name,{method:'POST',headers:headers(),body:JSON.stringify(body||{})}),d=await r.json().catch(()=>null);if(!r.ok)throw Error(d?.message||d?.error||'No se pudo guardar');return d}
async function loadRecord(id){if(!id)return null;if(recordId===id&&record)return record;record=await rpc('app_contract_record',{p_contract_id:id});recordId=id;return record}
function ensureCashBox(){
  let box=$('cash_without_card');
  if(!box){
    const anchor=$('card_expiry')?.closest('label')||$('card_number')?.closest('label');
    if(!anchor)return;
    const l=document.createElement('label');
    l.id='lrCashNoCardLabel';
    l.className='wide lrCashNoCard';
    l.setAttribute('for','cash_without_card');
    l.innerHTML='<input id="cash_without_card" type="checkbox" autocomplete="off"> <span><b>Efectivo sin tarjeta</b><small>Marca esta casilla cuando el cliente paga en efectivo y no se guardarán datos de tarjeta.</small></span>';
    anchor.parentElement?.insertBefore(l,anchor.nextSibling);
    box=$('cash_without_card');
  }
  if(!box)return;
  const label=$('lrCashNoCardLabel')||box.closest('label');
  box.disabled=false;
  box.removeAttribute('disabled');
  box.readOnly=false;
  box.style.pointerEvents='auto';
  box.style.touchAction='manipulation';
  box.style.position='relative';
  box.style.zIndex='3';
  if(label){
    label.style.pointerEvents='auto';
    label.style.touchAction='manipulation';
    label.style.cursor='pointer';
    label.style.position='relative';
    label.style.zIndex='2';
  }
  if(box.dataset.lrCashBound!=='1'){
    box.dataset.lrCashBound='1';
    const changed=()=>{
      cashDirty=true;
      if(box.checked){
        const cn=$('card_number'),ce=$('card_expiry');
        if(cn)cn.value='';
        if(ce)ce.value='';
      }
    };
    box.addEventListener('change',changed);
    box.addEventListener('input',changed);
  }
  if(label&&label.dataset.lrCashBound!=='1'){
    label.dataset.lrCashBound='1';
    let touchMoved=false;
    label.addEventListener('touchstart',()=>{touchMoved=false},{passive:true});
    label.addEventListener('touchmove',()=>{touchMoved=true},{passive:true});
    label.addEventListener('touchend',e=>{
      if(touchMoved||e.target===box)return;
      e.preventDefault();
      box.checked=!box.checked;
      box.dispatchEvent(new Event('change',{bubbles:true}));
    },{passive:false});
    label.addEventListener('click',e=>{
      if(e.target===box||e.pointerType==='touch')return;
      e.preventDefault();
      box.checked=!box.checked;
      box.dispatchEvent(new Event('change',{bubbles:true}));
    });
  }
}
async function hydrate(){ensureCashBox();const id=window.LariosCurrentContractId||'';if(!id)return;try{const r=await loadRecord(id);if(id!==window.LariosCurrentContractId)return;if($('cash_without_card')&&!cashDirty)$('cash_without_card').checked=r?.cash_without_card===true||String(r?.cash_without_card)==='true';if($('agency')&&!$('agency').value&&r?.agency)$('agency').value=r.agency}catch(e){console.warn('Workflow hydrate',e)}}
function currentStatus(){return recordId===window.LariosCurrentContractId&&record?.status?record.status:'draft'}
async function saveOpenReservation(){
 const id=window.LariosCurrentContractId||'';if(!id)throw Error('No hay una reserva abierta.');
 const prior=await loadRecord(id),bridge=window.LariosStripeBridge;
 const incoming=bridge?.payload?bridge.payload():{};
 const p={...(prior||{}),...(incoming||{})};p.id=id;p.status=prior?.status||'draft';
 const required=['pickup_date','pickup_time','return_date','return_time'];
 for(const key of ['pickup_date','pickup_time','return_date','return_time','pickup_location','return_location','rental_days','vehicle_group','agency','customer_name','reservation_detail','whatsapp_message','renthub_id']){
  if((p[key]===undefined||p[key]===null||p[key]==='')&&prior?.[key]!==undefined&&prior[key]!==null&&prior[key]!=='')p[key]=prior[key];
 }
 for(const key of required){const el=$(key);if(el&&String(el.value||'').trim())p[key]=el.value.trim();}
 if(required.some(key=>!p[key]))throw Error('Faltan fechas u horas: no se ha modificado el contrato.');
 p.payment_method=$('payment_method')?.value||p.payment_method||'';
 p.cash_without_card=!!$('cash_without_card')?.checked||/efectivo|cash/i.test(String(p.payment_method||''));
 p.agency=$('agency')?.value||p.agency||'';
 const saved=await rpc('app_save_contract',{p_payload:window.LariosWebBooking?.preservePayload(p)||p});
 if(!saved?.id)throw Error('El servidor no confirmó el guardado.');
 record=saved;recordId=saved.id;cashDirty=false;window.LariosCurrentContractId=recordId;sessionStorage.setItem('lr_resume_contract',recordId);return saved;
}
async function resumeContract(id){
  if(!id)return;
  sessionStorage.setItem('lr_resume_contract',id);
  clearTimeout(resumeTimer);
  let tries=0;
  const run=async()=>{
    tries++;
    if(!window.LariosReservations?.edit){
      if(tries<12)resumeTimer=setTimeout(run,250);
      else sessionStorage.removeItem('lr_resume_contract');
      return;
    }
    try{
      await window.LariosReservations.edit(id);
      const section=$('reservation');
      if(section&&!section.classList.contains('hidden')&&sessionStorage.getItem('lr_force_resume_contract')!==id)sessionStorage.removeItem('lr_resume_contract');
      setTimeout(hydrate,120);
    }catch(e){
      console.warn('Reabrir reserva',e);
      sessionStorage.removeItem('lr_resume_contract');
    }
  };
  run();
}
async function markDone(id){
 if(window.LariosAccess?.isAdmin?.()!==true)return alert('Solo los administradores pueden marcar un contrato como ya realizado.');
 const target=id||window.LariosCurrentContractId||'';
 if(!target)return alert('No hay una reserva abierta.');
 const button=$('lrAlreadyDoneEditor');if(button?.disabled)return;const originalLabel=button?.textContent||'Contrato ya realizado';if(button){button.disabled=true;button.textContent='Guardando contrato…';button.setAttribute('aria-busy','true');}
 try{
  // Capture before the await so a refresh cannot replace what the operator typed.
  const snapshot=window.LariosReservations?.snapshotAlreadyDoneChanges;
  if(typeof snapshot!=='function')throw Error('Actualiza la aplicación y vuelve a intentarlo.');
  const changes=snapshot(target);
  const fresh=await rpc('app_contract_record',{p_contract_id:target});
  if(!fresh?.id||String(fresh.id)!==String(target))throw Error('No se encontró la reserva.');
  if(fresh.status!=='draft')throw Error('La reserva ya no está en borrador. Actualiza la agenda.');
  if(String(window.LariosCurrentContractId||'')!==String(target))throw Error('La reserva abierta ha cambiado.');
  // The backend writes the edited fields and the state in the same transaction.
  // Leave the stored payment state, amount already paid and any pending charges intact.
  const p={...fresh,...changes,id:target,status:'confirmed',contract_already_done:true,contract_done_source:'manual_or_renthub'};
  const priceEdited=Object.prototype.hasOwnProperty.call(changes,'rental_price')||Object.prototype.hasOwnProperty.call(changes,'total');
  const outgoing=priceEdited?(window.LariosWebBooking?.preservePayload(p)||p):p;
  const confirmed=await rpc('app_save_contract',{p_payload:outgoing});
  if(!confirmed?.id||confirmed.status!=='confirmed')throw Error('No se pudo confirmar el contrato como ya realizado.');
  if(String(window.LariosCurrentContractId||'')!==String(target)){
    await window.LariosReservations?.loadAgenda?.();
    return;
  }
  record=null;recordId='';sessionStorage.removeItem('lr_resume_contract');sessionStorage.removeItem('lr_force_resume_contract');
  $('lrAlreadyDoneEditor')?.remove();
  await window.LariosReservations?.close?.();
  const activeDate=$('agendaDate')?.value||confirmed.pickup_date||'';
  if($('agendaDate')&&!$('agendaDate').value&&activeDate)$('agendaDate').value=activeDate;
  decorateAgenda();
 }catch(e){alert('No se pudo marcar el contrato como realizado: '+e.message)}
 finally{if(button?.isConnected){button.disabled=false;button.textContent=originalLabel;button.removeAttribute('aria-busy')}}
}
function decorateAgenda(){const snap=window.LariosReservations?.getAgendaSnapshot?.();if(!snap)return;const admin=window.LariosAccess?.isAdmin?.()===true,cols=document.querySelectorAll('#agenda .agendaCol'),cards=cols[0]?.querySelectorAll('.agendaItem.rich')||[];(snap.deliveries||[]).forEach((x,i)=>{const c=cards[i];if(!c)return;const done=x.status!=='draft'||x.contract_already_done===true;c.classList.toggle('lrContractDone',done);c.querySelector('.lrAlreadyDone')?.remove();const edit=[...c.querySelectorAll('button')].find(b=>/Editar reserva/i.test(b.textContent||''));if(edit)edit.style.display=''})}
let agendaTimer=0;function scheduleAgenda(){if(!agendaTimer)agendaTimer=setTimeout(()=>{agendaTimer=0;decorateAgenda()},0)}
function reconcileEditorActions(){
  const section=$('reservation');if(!section||section.classList.contains('hidden'))return;
  const all=[...section.querySelectorAll('button')];
  const save=all.find(b=>/Guardar reserva|Guardar cambios/i.test(String(b.textContent||'').trim()));
  const gens=all.filter(b=>/^(Re)?Generar contrato/i.test(String(b.textContent||'').trim()));
  if(gens.length>1){
    const keep=gens.find(b=>b.classList.contains('primary'))||gens[gens.length-1];
    gens.forEach(b=>{if(b!==keep)b.remove()});
  }
  const generate=(gens.find(b=>b.isConnected&&b.classList.contains('primary'))||gens.find(b=>b.isConnected)||[...section.querySelectorAll('button')].find(b=>/^(Re)?Generar contrato/i.test(String(b.textContent||'').trim())));
  const actions=save?.closest('.finalActions,.actions')||generate?.closest('.finalActions,.actions')||save?.parentElement||generate?.parentElement;
  if(!actions)return;

  const current=window.LariosCurrentContractId||'';
  const admin=window.LariosAccess?.isAdmin?.()===true;
  let b=$('lrAlreadyDoneEditor');
  if(!admin||!current){b?.remove();return}

  const form=$('reservationForm');
  const status=form?.dataset.contractStatus||'draft';
  if(status!=='draft'){b?.remove();return}

  if(!b){
    b=document.createElement('button');
    b.id='lrAlreadyDoneEditor';
    b.type='button';
    b.className='lrAlreadyDoneEditor';
    b.textContent='Contrato ya realizado';
    b.dataset.adminOnly='true';
    b.onclick=()=>markDone(window.LariosCurrentContractId);
  }
  if(!b.isConnected){
    if(save)save.insertAdjacentElement('afterend',b);
    else actions.insertBefore(b,generate||actions.firstChild);
  }
}
function ensureAlreadyDoneEditorButton(){reconcileEditorActions()}
function validateContractReady(){if(!String($('customer_name')?.value||'').trim())return'Falta el nombre del cliente.';const noCard=!!$('cash_without_card')?.checked||/efectivo|cash/i.test(String($('payment_method')?.value||''));if(!noCard&&(!String($('card_number')?.value||'').trim()||!String($('card_expiry')?.value||'').trim()))return'Indica los datos de tarjeta o marca Efectivo sin tarjeta.';const g=String($('vehicle_group')?.value||'').toUpperCase().replace(/^GRUPO\s+/,'');if(['50CC','125CC'].includes(g)&&!$('deposit_cash_selected')?.checked&&!$('preauth_selected')?.checked)return'Para generar el contrato de una moto debes seleccionar Depósito efectivo o Preautorización.';return''}
function forcePaymentResume(){const id=sessionStorage.getItem('lr_force_resume_contract')||'';if(!id)return;const section=$('reservation');if(section&&!section.classList.contains('hidden')&&window.LariosCurrentContractId===id)return;resumeContract(id)}
function boot(){ensureCashBox();const section=$('reservation');let editorTimer=0;const scheduleEditor=()=>{if(window.LariosTypingPerformance?.active?.()||editorTimer)return;editorTimer=setTimeout(()=>{editorTimer=0;if(window.LariosTypingPerformance?.active?.())return;if(section&&!section.classList.contains('hidden')){hydrate();reconcileEditorActions()}else $('lrAlreadyDoneEditor')?.remove()},80)};if(section)new MutationObserver(scheduleEditor).observe(section,{attributes:true,attributeFilter:['class'],childList:true,subtree:true});document.addEventListener('larios:reservation-opened',scheduleEditor);document.addEventListener('larios:typing-idle',scheduleEditor);window.addEventListener('larios:access-ready',()=>{scheduleEditor();setTimeout(forcePaymentResume,80)});window.addEventListener('focus',()=>setTimeout(forcePaymentResume,80));document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(forcePaymentResume,80)});const agenda=$('agenda');if(agenda)new MutationObserver(scheduleAgenda).observe(agenda,{childList:true,subtree:true});scheduleAgenda();scheduleEditor();const q=new URLSearchParams(location.search),target=q.get('contract_id')||sessionStorage.getItem('lr_force_resume_contract')||sessionStorage.getItem('lr_resume_contract');if(target)setTimeout(()=>resumeContract(target),700);setInterval(forcePaymentResume,1200)}
const style=document.createElement('style');style.textContent='.lrCashNoCard{display:flex;gap:10px;align-items:flex-start;padding:14px 12px;border:1px solid #d1d5db;border-radius:10px;background:#f9fafb;position:relative;z-index:2;pointer-events:auto!important;touch-action:manipulation}.lrCashNoCard input{width:28px!important;height:28px!important;min-width:28px!important;margin-top:0;pointer-events:auto!important;touch-action:manipulation;accent-color:#166534}.lrCashNoCard span{display:grid;gap:2px}.lrCashNoCard small{color:#6b7280}.lrContractDone{background:#fee2e2!important;border-color:#ef4444!important}.lrContractDone:before{background:#dc2626!important;box-shadow:0 0 0 4px #fee2e2!important}.lrAlreadyDone{display:none!important}.lrAlreadyDoneEditor{color:#991b1b!important;border:1px solid #fecaca!important;background:#fff1f2!important}';document.head.appendChild(style);
window.LariosWorkflow={saveOpenReservation,resumeContract,currentStatus,hydrate,markDone,validateContractReady,version:'workflow-v1'};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
