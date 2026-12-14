(function(){
'use strict';
if(window.LariosContractPanel)return;
const $=id=>document.getElementById(id);let installed=false,bulkRunning=false,contracts=[],logs=[],serverStatus={configured:false,activation_pending:true,cache:{resources:[]}},panelTotal=0,panelQuery='',panelFrom='',panelTo='',panelMode='contracts',pageSize=60,searchTimer=null,loadingPage=false,searchVersion=0;
function headers(){return{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'}}
async function sessionFetch(url,options={},retry=true){const r=await fetch(url,options);if(retry&&(r.status===401||r.status===403)&&typeof window.refreshSession==='function'&&await window.refreshSession())return sessionFetch(url,{...options,headers:{...(options.headers||{}),Authorization:'Bearer '+token}},false);return r}
async function rpc(name,body={}){const r=await sessionFetch(cfg.supabaseUrl+'/rest/v1/rpc/'+name,{method:'POST',headers:headers(),body:JSON.stringify(body||{})});if(!r.ok)throw new Error(await r.text());return r.json()}
async function rest(path){const r=await sessionFetch(cfg.supabaseUrl+'/rest/v1/'+path,{headers:headers()});if(!r.ok)throw new Error(await r.text());return r.json()}
async function edge(action,contractId){const body={action};if(contractId)body.contract_id=contractId;const r=await sessionFetch(cfg.supabaseUrl+'/functions/v1/renthub-transfer',{method:'POST',headers:headers(),body:JSON.stringify(body)});const data=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(data.message||data.error||'No se pudo consultar Renthub'),{data,status:r.status});return data}
async function bookingEdge(action,contractId){const r=await sessionFetch(cfg.supabaseUrl+'/functions/v1/renthub-booking',{method:'POST',headers:headers(),body:JSON.stringify({action,contract_id:contractId})});const data=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(data.message||data.error||'No se pudo crear la reserva en Renthub'),{data,status:r.status});return data}
async function stripeEdge(action,contractId){const r=await sessionFetch(cfg.supabaseUrl+'/functions/v1/stripe-checkout',{method:'POST',headers:headers(),body:JSON.stringify({action,contract_id:contractId})});const data=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(data.message||data.error||'No se pudo consultar la tarjeta'),{data,status:r.status});return data}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>Number(v||0).toLocaleString('es-ES',{style:'currency',currency:'EUR'});
const date=v=>{if(!v)return'—';const d=new Date(v);return Number.isNaN(d.getTime())?String(v):d.toLocaleString('es-ES',{dateStyle:'short',timeStyle:v.includes?.('T')?'short':undefined})};
const searchNorm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function localSearchMatch(c,q){
  const tokens=searchNorm(q).split(/\s+/).filter(Boolean);
  if(!tokens.length)return true;
  const hay=searchNorm([
    c.contract_number,c.customer_name,c.customer_phone,c.vehicle_plate,c.renthub_id,
    c.delivery_location,c.return_location,c.agency,c.vehicle_group
  ].join(' '));
  return tokens.every(t=>hay.includes(t));
}
function applyLocalSearch(){
  const rows=[...document.querySelectorAll('.lrCpRow')];
  rows.forEach((el,i)=>el.classList.toggle('hidden',!localSearchMatch(contracts[i],panelQuery)));
}
function newestFirst(rows){return[...(Array.isArray(rows)?rows:[])].sort((a,b)=>{const bt=Date.parse(b.created_at||'')||0,at=Date.parse(a.created_at||'')||0;if(bt!==at)return bt-at;return String(b.contract_number||'').localeCompare(String(a.contract_number||''),'es',{numeric:true})})}
function historical(c){const pickup=Date.parse(c?.pickup_at||'');return Number.isFinite(pickup)&&pickup<Date.now()}
function historicalUnsent(c){return historical(c)&&!c?.renthub_id}
function state(c){if(c.status==='cancelled')return['Cancelada','muted'];const s=c.renthub_sync_status||'pending';if(s==='managed_in_renthub')return['En curso en Renthub','ok'];if(s==='payment_pending')return['Reserva verificada · pago pendiente','wait'];if(s==='verified')return['Verificado','ok'];if(s==='sent_pending_verification')return['Pendiente de verificación','wait'];if(s==='failed'||s==='verification_failed')return['Error','bad'];if(c.status==='draft')return['Contrato sin generar','muted'];if(historicalUnsent(c))return['Histórico · no enviable','muted'];return[serverStatus.configured?'Pendiente de enviar':'Pendiente de activar','wait']}
function latest(c){return logs.find(x=>x.contract_id===c.id)||null}
function admin(){return !!window.LariosAccess?.isAdmin?.()}
function requireAdmin(action){return window.LariosAccess?.requireAdmin?.(action)??false}
function accessNotice(){return admin()?'<div class="lrCpAccess admin"><b>◆ Controles administrativos activos</b><span>Las transferencias y eliminaciones quedarán registradas.</span></div>':'<div class="lrCpAccess"><b>🔒 Consulta para empleados</b><span>Puedes revisar los contratos. Enviar, actualizar la caché o eliminar datos requiere un administrador.</span></div>'}
function summary(){const shown=contracts.length,verified=contracts.filter(c=>['verified','managed_in_renthub'].includes(c.renthub_sync_status)).length,errors=contracts.filter(c=>/failed/.test(c.renthub_sync_status||'')).length,pending=shown-verified-errors;return`<div class="lrCpSummary"><div><b>${panelTotal||shown}</b><span>Total contratos</span></div><div><b>${shown}</b><span>Cargados</span></div><div><b>${pending}</b><span>Pendientes visibles</span></div><div><b>${errors}</b><span>Errores visibles</span></div></div>`}
function isWeb(c){return c?.renthub_created_from_web===true||c?.source==='renthub_web_email'||c?.app_payload?.renthub_created_from_web===true}
function eligible(c){return !isWeb(c)&&c.status!=='draft'&&!!c.pdf_path&&!!c.renthub_id&&!['verified','managed_in_renthub'].includes(c.renthub_sync_status)&&!historicalUnsent(c)}
function bulkCard(){const count=contracts.filter(eligible).length,label=!admin()?'🔒 Enviar pendientes · Solo administrador':serverStatus.configured?`Enviar ${count} pendientes a Renthub`:'Enviar pendientes · pendiente de activar',enabled=admin()&&serverStatus.configured&&count&&!bulkRunning;return`<section class="lrCpBulk"><div><b>Envío manual por lotes</b><span>${count} contratos generados pendientes</span><small>Uno a uno, con verificación individual y sin borrado automático.</small></div><button id="lrCpBulkButton" data-admin-only="true" ${enabled?'':'disabled'} onclick="LariosContractPanel.sendPending()">${esc(label)}</button></section><div id="lrCpProgress" class="lrCpProgress hidden"></div>`}
function cacheCard(){const cache=serverStatus.cache||{},resources=cache.resources||[],last=resources.map(x=>x.cached_at).filter(Boolean).sort().at(-1);const label=!serverStatus.configured?'Sin cargar · pendiente de activar':resources.length?`${resources.length}/2 catálogos · ${date(last)}`:'Sin cargar',buttonLabel=admin()?'Actualizar caché':'🔒 Actualizar caché · Solo administrador';return`<section class="lrCpCache"><div><b>Caché Renthub</b><span>${esc(label)}</span><small>Solo parámetros y categorías. Sin datos personales.</small></div><button data-admin-only="true" ${admin()&&serverStatus.configured?'':'disabled'} onclick="LariosContractPanel.refreshCache()">${esc(buttonLabel)}</button></section>`}
function renderCardButtons(){document.querySelectorAll('.lrCpRow').forEach((article,index)=>{const c=contracts[index],isCard=/tarjeta|stripe/i.test(String(c?.payment_method||'')+' '+String(c?.payment_status||''));if(!isCard)return;const actions=article.querySelector('.lrCpActions');if(!actions||actions.querySelector('.carddata'))return;const button=document.createElement('button');button.className='carddata';button.dataset.adminOnly='true';button.disabled=!admin();button.textContent=admin()?'Consultar tarjeta':'🔒 Consultar tarjeta · Solo administrador';button.onclick=()=>card(c.id);actions.prepend(button)})}
function purgeExplanation(c){if(!serverStatus.configured)return'Renthub aún no está contratado y activado.';if(!serverStatus.document_upload_configured||c.renthub_document_uploaded!==true)return'Falta verificar el PDF dentro de Renthub.';if(!serverStatus.safe_delete_enabled)return'Falta habilitar el borrado seguro después de la prueba final.';return'Se volverán a verificar la reserva y el PDF antes del borrado.'}
function row(c){
  const [label,kind]=state(c);
  const log=latest(c);
  const linked=!!c.renthub_id;
  const managed=c.renthub_sync_status==='managed_in_renthub';const canSend=!isWeb(c)&&admin()&&serverStatus.configured&&linked&&c.status!=='draft'&&!['verified','managed_in_renthub'].includes(c.renthub_sync_status);
  const canPurge=admin()&&serverStatus.purge_configured&&linked&&c.renthub_sync_status==='verified';
  const canCancel=admin()&&String(c.status||'')==='draft';
  const canLifecycle=admin()&&!['draft','cancelled','returned','collected'].includes(String(c.status||''));
  const payment=c.payment_status==='paid'?'Pagado con Stripe':c.payment_status==='pending'?'Stripe pendiente':c.payment_method||'Sin indicar';
  const sendLabel=admin()?(c.renthub_sync_status==='payment_pending'?'Reintentar sincronización Renthub':(serverStatus.configured?'Mandar datos Renthub':'Pendiente de activar')):'🔒 Mandar datos Renthub · Solo administrador';
  const purgeLabel=!admin()?'🔒 Eliminar datos locales · Solo administrador':canPurge?'Eliminar datos locales':'Eliminar datos locales · no disponible todavía';
  const localState=managed
    ? `<div class="lrCpLocalState"><b>Reserva en curso en Renthub.</b><span>Se gestiona directamente allí y Larios Rental no enviará más cambios por API.</span></div>`
    : '';
  const special62931=String(c.contract_number||'').replace(/^LR-/i,'').replace(/^0+/,'')==='62931';
  const sendAction=!isWeb(c)&&c.status!=='draft'&&!!c.pdf_path
    ? `<button class="send" data-admin-only="true" ${admin()&&serverStatus.configured?'':'disabled'} onclick="LariosContractPanel.send('${c.id}')">${esc(sendLabel)}</button>`
    : '';
  const cancelAction=canCancel
    ? `<button class="danger" data-admin-only="true" onclick="LariosContractPanel.cancelReservation('${c.id}')">Cancelar reserva</button>`
    : '';
  const lifecycleAction=canLifecycle
    ? `<div class="lrCpLifecycleActions"><button data-admin-only="true" onclick="LariosLifecycle.extend('${c.id}')">Ampliar reserva</button><button data-admin-only="true" onclick="LariosLifecycle.changeVehicle('${c.id}')">Cambio de vehículo</button></div>`
    : '';
  const actions=isWeb(c)
    ? `<small>Reserva web existente en Renthub · precio y pagos conservados</small>${cancelAction}`
    : managed
    ? ''
    : linked&&c.renthub_sync_status==='verified'
    ? ''
    : sendAction+cancelAction;
  return `<article class="lrCpRow" data-search="${esc([c.contract_number,c.customer_name,c.customer_phone,c.vehicle_plate,c.renthub_id,c.delivery_location,c.return_location,c.agency,label,payment].join(' ').toLowerCase())}"><header><div><b>${esc(c.contract_number||'Contrato')}</b><span>${esc(c.customer_name||'Sin cliente')} · ${esc(c.vehicle_plate||c.vehicle_group||'Sin vehículo')}</span></div><em class="${kind}">${esc(label)}</em></header><div class="lrCpMeta"><span>Entrega: ${date(c.pickup_at)}</span><span>Devolución: ${date(c.return_at)}</span><span>Total: ${money(c.total)}</span><span>PDF: ${c.pdf_path?'Generado':'Pendiente'}</span><span>Pago: ${esc(payment)}</span></div>${linked?`<small>Renthub: ${esc(c.renthub_id)}${log?.verified_at?' · verificado '+date(log.verified_at):''}</small>`:''}${localState}${c.renthub_sync_error?`<p class="lrCpError">${esc(c.renthub_sync_error)}</p>`:''}<div class="lrCpActions">${lifecycleAction}${actions}</div></article>`;
}
function removeLegacyCancelButtons(){document.querySelectorAll('.lrCpActions button').forEach(b=>{if(/eliminar reserva cancelada/i.test(b.textContent||''))b.remove()})}
function render(){const body=$('lrContractPanelBody');if(!body||$('lrContractPanel')?.classList.contains('hidden'))return;const title=$('lrCpTitle'),subtitle=$('lrCpSubtitle');if(title)title.textContent=panelMode==='sync'?'Sincronización Renthub':'Panel contractual';if(subtitle)subtitle.textContent=panelMode==='sync'?'Envíos, errores y caché de Renthub':'Consulta y gestión de contratos';const active=document.activeElement,keepSearchFocus=active?.id==='lrCpSearch',selStart=keepSearchFocus?active.selectionStart:null,selEnd=keepSearchFocus?active.selectionEnd:null;const more=contracts.length<panelTotal&&!panelQuery&&!panelFrom&&!panelTo?`<button class="lrCpLoadMore" onclick="LariosContractPanel.loadMore()">Cargar 60 contratos más</button>`:'';const filters=`<div class="lrCpFilters"><input id="lrCpSearch" value="${esc(panelQuery)}" placeholder="Buscar contrato, cliente, teléfono, matrícula, lugar o colaborador" oninput="LariosContractPanel.search(this.value)"><select id="lrCpFilter" onchange="LariosContractPanel.filter()"><option value="">Todos</option><option value="pending">Pendientes</option><option value="verified">Verificados</option><option value="failed">Errores</option></select><label>Desde<input id="lrCpFrom" type="date" value="${esc(panelFrom)}" onchange="LariosContractPanel.setDates()"></label><label>Hasta<input id="lrCpTo" type="date" value="${esc(panelTo)}" onchange="LariosContractPanel.setDates()"></label></div>`;if(panelMode==='sync'){body.innerHTML=accessNotice()+summary()+bulkCard()+cacheCard()+filters+`<div id="lrCpRows">${contracts.map(row).join('')||'<div class="notice">No hay contratos.</div>'}</div>${more}`}else{body.innerHTML=accessNotice()+summary()+filters+`<div id="lrCpRows">${contracts.map(row).join('')||'<div class="notice">No hay contratos.</div>'}</div>${more}`}renderCardButtons();removeLegacyCancelButtons();decorateEditors();applyLocalSearch();if(keepSearchFocus){const input=$('lrCpSearch');if(input){input.focus({preventScroll:true});try{input.setSelectionRange(selStart,selEnd)}catch(_){}}}}
function cachePanelRows(){try{sessionStorage.setItem('lr_contract_panel_rows',JSON.stringify({at:Date.now(),rows:contracts.slice(0,pageSize),total:panelTotal}))}catch(_){}}
function restorePanelRows(){try{const x=JSON.parse(sessionStorage.getItem('lr_contract_panel_rows')||'null');if(x&&Array.isArray(x.rows)&&Date.now()-Number(x.at||0)<300000){contracts=x.rows.slice(0,pageSize);panelTotal=Number(x.total||contracts.length);render();return true}}catch(_){}return false}
async function refreshPanelBackground(){
  if(loadingPage)return;
  loadingPage=true;
  try{
    const data=await rpc('app_contract_panel_rows_page',{p_limit:pageSize,p_offset:0,p_query:panelQuery||null,p_from:panelFrom||null,p_to:panelTo||null});
    contracts=newestFirst(data?.rows||[]);
    panelTotal=Number(data?.total||contracts.length);
    if(!panelQuery)cachePanelRows();
    render();
  }catch(e){console.warn('No se pudo refrescar contratos',e);const body=$('lrContractPanelBody');if(body&&!$('lrContractPanel')?.classList.contains('hidden')&&!contracts.length)body.textContent='No se pudieron cargar los contratos. Pulsa Actualizar para reintentar.'}
  finally{loadingPage=false}
  Promise.allSettled([
    rest('renthub_sync_log?select=contract_id,success,error_message,external_reference,verified_at,created_at&order=created_at.desc&limit=80'),
    edge('status')
  ]).then(results=>{
    if(results[0].status==='fulfilled')logs=Array.isArray(results[0].value)?results[0].value:[];
    if(results[1].status==='fulfilled')serverStatus=results[1].value;
    render();
  });
}
async function loadMore(){
  if(loadingPage||contracts.length>=panelTotal||panelQuery)return;
  loadingPage=true;
  try{
    const data=await rpc('app_contract_panel_rows_page',{p_limit:pageSize,p_offset:contracts.length,p_query:null,p_from:panelFrom||null,p_to:panelTo||null});
    const extra=newestFirst(data?.rows||[]);
    const seen=new Set(contracts.map(x=>x.id));
    contracts=contracts.concat(extra.filter(x=>!seen.has(x.id)));
    panelTotal=Number(data?.total||panelTotal||contracts.length);
    render();
  }catch(e){console.warn('No se pudieron cargar más contratos',e)}
  finally{loadingPage=false}
}
function search(value){
  panelQuery=String(value||'');
  applyLocalSearch();
  const version=++searchVersion;
  const query=panelQuery,from=panelFrom,to=panelTo;
  clearTimeout(searchTimer);
  searchTimer=setTimeout(async()=>{
    try{
      const data=await rpc('app_contract_panel_rows_page',{p_limit:pageSize,p_offset:0,p_query:query||null,p_from:from||null,p_to:to||null});
      if(version!==searchVersion||query!==panelQuery||from!==panelFrom||to!==panelTo)return;
      contracts=newestFirst(data?.rows||[]);
      panelTotal=Number(data?.total||contracts.length);
      if(!query)cachePanelRows();
      render();
    }catch(e){console.warn('No se pudo buscar contratos',e)}
  },250);
}
function setDates(){panelFrom=$('lrCpFrom')?.value||'';panelTo=$('lrCpTo')?.value||'';refreshPanelBackground()}
async function load(){const body=$('lrContractPanelBody');const restored=!panelQuery&&!panelFrom&&!panelTo&&restorePanelRows();if(!restored&&body)body.innerHTML='<div class="notice">Cargando panel…</div>';await refreshPanelBackground()}
function open(mode='contracts'){
  if(!admin())return false;
  install();
  const panel=$('lrContractPanel');
  panelMode=mode==='sync'?'sync':'contracts';
  if(!panel.classList.contains('hidden')){render();return true}
  $('home')?.classList.add('hidden');
  $('list')?.classList.add('hidden');
  panel.classList.remove('hidden');
  void load();
  panel.scrollIntoView?.({block:'nearest'});
  return true;
}
function close(){
  const panel=$('lrContractPanel');
  if(!panel||panel.classList.contains('hidden'))return;
  panel.classList.add('hidden');
  if($('login')?.classList.contains('hidden')&&$('reservation')?.classList.contains('hidden'))$('home')?.classList.remove('hidden');
}
function filter(){const f=$('lrCpFilter')?.value||'';document.querySelectorAll('.lrCpRow').forEach((el,i)=>{const c=contracts[i],status=c?.renthub_sync_status||'pending',matchStatus=!f||(f==='pending'&&!['verified','failed','verification_failed'].includes(status))||(f==='verified'&&['verified','managed_in_renthub'].includes(status))||(f==='failed'&&/failed/.test(status));el.classList.toggle('hidden',!matchStatus)})}
async function create62931(id){if(!requireAdmin('crear LR-062931 en Renthub'))return;const c=contracts.find(x=>x.id===id);if(!c)return alert('No se encuentra el contrato.');if(String(c.contract_number||'').replace(/^LR-/i,'').replace(/^0+/,'')!=='62931')return alert('Esta acción solo está disponible para LR-062931.');if(c.renthub_id)return alert('Este contrato ya está enlazado con Renthub: '+c.renthub_id);if(!confirm('¿Crear ahora LR-062931 en Renthub con los datos actuales del contrato?'))return;try{const data=await bookingEdge('create',id);alert('LR-062931 creado en Renthub. Código: '+data.external_reference);await load()}catch(e){alert('No se pudo crear LR-062931 en Renthub: '+e.message);await load()}}
async function cancelReservation(id){if(!requireAdmin('cancelar una reserva'))return;let c=contracts.find(x=>x.id===id)||null;if(!c){try{c=await rpc('app_contract_record',{p_contract_id:id})}catch(e){console.warn('No se pudo cargar la reserva para cancelar',e)}}if(!c?.id)return alert('No se encuentra la reserva. Actualiza la agenda e inténtalo de nuevo.');const futureDraft=!!(c.renthub_id||c.renthub_contract_id)&&c.status==='draft'&&!c.pdf_path&&Date.parse(c.pickup_at||c.delivery_date||'')>Date.now();const msg=futureDraft?'Se cancelará esta reserva en Larios Rental y también su reserva homóloga en Renthub. ¿Continuar?':'Se cancelará esta reserva en Larios Rental. Renthub solo se cancela automáticamente cuando la entrega es futura y todavía no existe contrato generado. ¿Continuar?';if(!confirm(msg))return;try{const result=await edge('cancel',id);const local=contracts.find(x=>x.id===id);if(local){local.status='cancelled';if(result.renthub_cancelled)local.renthub_id='';local.renthub_sync_status=result.renthub_cancelled?'cancelled':local.renthub_sync_status;cachePanelRows();render()}alert(result.renthub_cancelled?'Reserva cancelada en Larios Rental y en Renthub ('+result.external_reference+').':'Reserva cancelada en Larios Rental. Renthub no se ha tocado porque la reserva no era futura o ya tenía contrato generado.');if(typeof window.changeAgendaDate==='function')window.changeAgendaDate();refreshPanelBackground()}catch(e){alert('No se ha cancelado la reserva. '+e.message)}}
async function send(id){if(!requireAdmin('enviar datos a Renthub'))return;const c=contracts.find(x=>x.id===id);if(c&&isWeb(c))return alert('Reserva web: se conserva íntegra en Renthub.');if(!c)return alert('No se encuentra el contrato.');if(!c.pdf_path)return alert('Este contrato no tiene PDF generado en Larios Rental. No se pueden mandar datos a Renthub desde este botón.');if(!confirm('Se enviarán a Renthub los datos completos del contrato '+c.contract_number+'. Si existe una reserva enlazada se sustituirá siguiendo el flujo de Renthub; si no existe se creará una nueva. ¿Continuar?'))return;try{const data=await edge('send',id);if(!data.verified)throw new Error('Renthub recibió los datos, pero no se pudo verificar la reserva.');alert('Datos enviados y verificados en Renthub. Código: '+data.external_reference);await load()}catch(e){alert('No se han eliminado datos locales. '+e.message);await refreshPanelBackground().catch(()=>{})}}
async function purge(id){if(!requireAdmin('eliminar la copia local'))return;if(!window.LariosRenthub)return alert('El módulo manual de Renthub no está disponible.');await LariosRenthub.purge(id);await load()}
async function card(id){if(!requireAdmin('consultar los datos enmascarados de la tarjeta'))return;try{const result=await stripeEdge('card_summary',id);if(!result.available)return alert('Este contrato no tiene una tarjeta tokenizada ni datos enmascarados disponibles.');const last4='•••• '+String(result.last4||'----'),brand=result.brand?String(result.brand).toUpperCase()+' · ':'';if(result.source==='stripe')return alert(`Tarjeta guardada de forma segura en Stripe\n\n${brand}${last4}\nCaducidad: ${String(result.exp_month).padStart(2,'0')}/${result.exp_year}\nEstado: autorizada para cargos posteriores justificados.`);alert(`Tarjeta de contrato anterior\n\n${last4}\nCaducidad: no almacenada\nEstado: no reutilizable. Debe registrarse mediante Stripe.`)}catch(e){alert('No se pudo consultar la tarjeta. '+e.message)}}
function progress(done,total,ok,failed,current){const el=$('lrCpProgress');if(!el)return;el.classList.remove('hidden');el.innerHTML=`<b>Enviando ${done}/${total}</b><span>${esc(current||'Preparando…')}</span><div><i style="width:${total?Math.round(done/total*100):0}%"></i></div><small>${ok} verificados · ${failed} con error</small>`}
async function sendPending(){if(!requireAdmin('enviar los contratos pendientes a Renthub'))return;if(bulkRunning)return;if(!serverStatus.configured)return alert('La API sigue pendiente de activar. No se ha enviado ningún contrato.');const pending=contracts.filter(eligible),drafts=contracts.filter(c=>c.status==='draft').length,withoutPdf=contracts.filter(c=>c.status!=='draft'&&!c.pdf_path&&c.renthub_sync_status!=='verified').length;if(!pending.length)return alert('No hay contratos generados pendientes de enviar.');const warning=`Se enviarán ${pending.length} contratos a Renthub, uno por uno.\n\nSe omitirán ${drafts} borradores y ${withoutPdf} contratos sin PDF. Cada contrato será verificado individualmente y no se eliminará ningún dato local.\n\n¿Continuar?`;if(!confirm(warning))return;bulkRunning=true;const button=$('lrCpBulkButton');if(button)button.disabled=true;let ok=0,failed=0;const errors=[];progress(0,pending.length,ok,failed,'Preparando primer contrato…');for(let i=0;i<pending.length;i++){const c=pending[i];progress(i,pending.length,ok,failed,`${c.contract_number} · ${c.customer_name||'Sin cliente'}`);try{const result=await edge('send',c.id);if(!result.verified)throw new Error('Renthub no confirmó la verificación');ok++}catch(e){failed++;errors.push(`${c.contract_number}: ${e.message}`)}progress(i+1,pending.length,ok,failed,`${c.contract_number} procesado`);if(i<pending.length-1)await new Promise(resolve=>setTimeout(resolve,400))}bulkRunning=false;await load();const detail=errors.length?'\n\nErrores:\n'+errors.slice(0,8).join('\n')+(errors.length>8?`\n… y ${errors.length-8} más`:''):'';alert(`Proceso finalizado.\n\nVerificados: ${ok}\nCon error: ${failed}\nOmitidos: ${drafts+withoutPdf}\n\nNo se ha eliminado ningún dato local.${detail}`)}
async function refreshCache(){if(!requireAdmin('actualizar la caché de Renthub'))return;if(!serverStatus.configured)return alert('La API sigue pendiente de activar. No se ha realizado ninguna conexión.');if(!confirm('¿Actualizar ahora los catálogos técnicos desde Renthub? No se enviarán contratos ni clientes.'))return;try{await edge('refresh_cache');await load();alert('Caché técnica actualizada.')}catch(e){alert('No se pudo actualizar la caché. '+e.message)}}
function install(){if(installed)return;installed=true;const panel=document.createElement('section');panel.id='lrContractPanel';panel.className='lrContractPanel hidden';panel.innerHTML='<div class="lrCpShell"><div class="lrCpHead"><button onclick="LariosContractPanel.close()">←</button><div><b id="lrCpTitle">Panel contractual</b><span id="lrCpSubtitle">Consulta y gestión de contratos</span></div><button onclick="LariosContractPanel.reload()">Actualizar</button></div><div id="lrContractPanelBody"></div></div>';$('list').after(panel);document.querySelectorAll("button.card[onclick=\"openScreen('contracts')\"]").forEach(b=>b.setAttribute('onclick',"LariosContractPanel.open('contracts')"));document.querySelectorAll("button.card[onclick=\"openScreen('renthub_sync_log')\"]").forEach(b=>b.setAttribute('onclick',"LariosContractPanel.open('sync')"));const style=document.createElement('style');style.textContent='.lrContractPanel{min-width:0;background:#fff}.lrCpShell{max-width:980px;min-width:0;margin:auto;background:#fff;padding:0}.lrCpHead{display:flex;align-items:center;gap:12px;padding-bottom:14px;border-bottom:1px solid #e5e7eb}.lrCpHead>div{display:grid;flex:1}.lrCpHead>div>b{font-size:21px}.lrCpHead>div>span{font-size:12px;color:#6b7280}.lrCpHead button,.lrCpCache button,.lrCpBulk button,.lrCpActions button{padding:10px 12px;border:0;border-radius:9px;font-weight:800}.lrCpAccess{display:grid;gap:3px;padding:12px;margin:14px 0 5px;border:1px solid #c4b5fd;background:#faf5ff;color:#5b21b6;border-radius:11px}.lrCpAccess.admin{background:#f5f3ff}.lrCpAccess span{font-size:12px}.lrCpSummary{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:15px 0}.lrCpSummary div{padding:12px;border:1px solid #e5e7eb;border-radius:12px;display:grid}.lrCpSummary b{font-size:22px}.lrCpSummary span,.lrCpCache span,.lrCpCache small,.lrCpBulk span,.lrCpBulk small{font-size:11px;color:#6b7280}.lrCpCache,.lrCpBulk{display:flex;gap:10px;align-items:center;padding:14px;border-radius:12px;margin:10px 0}.lrCpCache{border:1px solid #bfdbfe;background:#eff6ff}.lrCpBulk{border:1px solid #86efac;background:#f0fdf4}.lrCpCache>div,.lrCpBulk>div{display:grid;flex:1}.lrCpCache button{background:#1d4ed8;color:white}.lrCpBulk button{background:#166534;color:white}.lrCpCache button:disabled,.lrCpBulk button:disabled,.lrCpActions button:disabled{background:#ede9fe!important;color:#6d28d9!important}.lrCpProgress{display:grid;gap:6px;padding:12px;border:1px solid #86efac;border-radius:10px;color:#166534}.lrCpProgress span,.lrCpProgress small{font-size:12px}.lrCpProgress>div{height:8px;background:#e5e7eb;border-radius:10px;overflow:hidden}.lrCpProgress i{display:block;height:100%;background:#16a34a;transition:width .2s}.lrCpFilters{display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:8px;margin:14px 0}.lrCpFilters label{font-size:11px;color:#64748b}.lrCpFilters label input{margin-top:4px}.lrCpLoadMore{display:block;width:100%;margin:14px 0;padding:13px;border:1px solid #cbd5e1;border-radius:11px;background:#f8fafc;font-weight:800;color:#0f172a}.lrCpRow{padding:14px;border:1px solid #e5e7eb;border-radius:13px;margin:9px 0}.lrCpRow header{display:flex;justify-content:space-between;gap:8px}.lrCpRow header>div{display:grid}.lrCpRow header span,.lrCpRow small{font-size:12px;color:#6b7280}.lrCpRow em{font-style:normal;font-size:11px;font-weight:900;padding:6px 8px;border-radius:20px;height:max-content}.lrCpRow em.ok{background:#dcfce7;color:#166534}.lrCpRow em.wait{background:#fef3c7;color:#92400e}.lrCpRow em.bad{background:#fee2e2;color:#b91c1c}.lrCpRow em.muted{background:#e5e7eb;color:#4b5563}.lrCpMeta{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin:10px 0;font-size:12px}.lrCpActions{display:flex;justify-content:flex-end;margin-top:9px}.lrCpActions .send{background:#166534;color:#fff}.lrCpActions .danger{background:#fff;color:#b91c1c;border:1px solid #ef4444}.lrCpError{color:#b91c1c;font-size:12px}@media(max-width:600px){.lrCpSummary,.lrCpMeta{grid-template-columns:repeat(2,1fr)}.lrCpFilters{grid-template-columns:1fr}.lrCpCache,.lrCpBulk{align-items:stretch;flex-direction:column}.lrCpCache button,.lrCpBulk button{width:100%}.lrCpShell{padding:0}.lrCpRow header{flex-wrap:wrap}.lrCpRow header>div{min-width:0;overflow-wrap:anywhere}}';document.head.appendChild(style);window.addEventListener('larios:access-ready',()=>{if(!panel.classList.contains('hidden'))render()})}
const localStateStyle=document.createElement('style');localStateStyle.textContent='.lrCpLocalState{display:grid;gap:3px;margin-top:9px;padding:9px;border:1px solid #facc15;background:#fefce8;color:#713f12;border-radius:9px}.lrCpLocalState span{font-size:11px;line-height:1.4}';document.head.appendChild(localStateStyle);
function editContract(id){const c=contracts.find(x=>x.id===id);if(!c)return alert('No se encuentra el contrato. Actualiza el panel.');if(c.status!=='draft'&&!admin())return alert('Este contrato ya está generado. Solo los administradores pueden editarlo.');if(!window.LariosReservations?.edit)return alert('El editor de contratos no está disponible.');close();LariosReservations.edit(id)}
function decorateEditors(){document.querySelectorAll('.lrCpRow').forEach((row,index)=>{const c=contracts[index],actions=row.querySelector('.lrCpActions');if(!c||!actions||actions.querySelector('.lrCpEdit'))return;const button=document.createElement('button');button.className='lrCpEdit';button.textContent=c.status==='draft'?'Editar reserva':'Editar contrato';button.disabled=c.status!=='draft'&&!admin();if(button.disabled){button.dataset.adminOnly='true';button.title='Solo administrador'}button.onclick=()=>editContract(c.id);actions.prepend(button)})}
const cardStyle=document.createElement('style');cardStyle.textContent='.lrCpActions{gap:7px;flex-wrap:wrap}.lrCpLifecycleActions{display:flex;gap:7px;flex-wrap:wrap;width:100%;margin-bottom:2px}.lrCpLifecycleActions button{background:#fff;color:#166534;border:1px solid #d1d5db}.lrCpActions .carddata{background:#1d4ed8;color:#fff}.lrCpActions .lrCpEdit{background:#0f172a;color:#fff}.lrCpActions .carddata:disabled{background:#ede9fe;color:#6d28d9}';document.head.appendChild(cardStyle);
window.LariosContractPanel={open,close,reload:load,filter,search,setDates,loadMore,edit:editContract,create62931,cancelReservation,send,purge,card,sendPending,refreshCache,__test:{state,eligible,historical,newestFirst,setData:(c,s)=>{contracts=c;serverStatus=s}}};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
})();
