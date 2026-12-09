(function(){
'use strict';
// Older launchers could request this module after index.html already ran it.
// Preserve the controller that owns the existing panel and its row listeners.
if(typeof window.LariosVehicleManager?.open==='function')return;
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let vehicles=[],archivedVehicles=[],contracts=[],installed=false,editing=null,loadFlight=null,archiveFlight=null,occupancyAvailable=false,previousOverflow='',archiveMode=false,savingVehicle=false;
let statusFilter='',typeFilter='',ownerFilter='',archiveSearch='';
let occupancy={rented:new Set(),unassigned:{bike:0,ebike:0}};

const headers=()=>({apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'});
async function request(path,opt={}){
  if(typeof api==='function')return api(path,opt);
  const r=await fetch(cfg.supabaseUrl+'/rest/v1/'+path,{...opt,headers:{...headers(),...(opt.headers||{})}});
  if(!r.ok)throw new Error(await r.text());
  return r.status===204||(r.status===201&&opt.headers?.Prefer==='return=minimal')?null:r.json();
}
const admin=()=>!!window.LariosAccess?.isAdmin?.();
const employee=()=>window.LariosAccess?.isEmployee?.()===true;
const canUpdatePhotos=()=>admin()||employee();
const plate=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const upper=v=>String(v||'').trim().toUpperCase();
const ownerType=v=>v?.ownership_type==='third_party'?'third_party':'owned';
const ownerLabel=v=>ownerType(v)==='third_party'?'De terceros':'Propio';
const vehicleFields='id,registration,make,model,fuel_type,color,category,current_km,status,ownership_type,third_party_archived_at';
const isArchivedThirdParty=v=>ownerType(v)==='third_party'&&v?.status==='retired'&&!!v?.third_party_archived_at;
function archiveDate(v){
  const d=new Date(v?.third_party_archived_at||'');
  return Number.isNaN(d.getTime())?'Sin fecha':new Intl.DateTimeFormat('es-ES',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Madrid'}).format(d);
}
function normalizeMakeModel(makeRaw,modelRaw){
  const make=upper(makeRaw);
  let model=upper(modelRaw);
  if(!make)return{make,model};
  while(model.startsWith(make+' '))model=model.slice(make.length).trim();
  return{make,model:model||upper(modelRaw)};
}
const activeContract=c=>!['draft','returned','collected','cancelled','canceled'].includes(String(c?.status||'draft').toLowerCase());

function vehicleType(v){
  const cat=upper(v.category),text=upper([v.make,v.model,v.registration].filter(Boolean).join(' '));
  if(cat==='E-BIKE'||/\bE[- ]?BIKE\b|\bEBIKE\b/.test(text))return'ebike';
  if(cat==='BICICLETA'||/\bBICI(?:CLETA)?S?\b|\bBIKES?\b/.test(text))return'bike';
  if(cat==='50CC'||/\b50\s*CC\b/.test(text))return'50cc';
  if(cat==='125CC'||/\b125\s*CC\b/.test(text))return'125cc';
  return'car';
}
function typeLabel(k){return({car:'Coche','50cc':'50cc','125cc':'125cc',bike:'Bicicleta',ebike:'E-bike'}[k]||'Vehículo')}
function contractType(c){
  const g=upper(c?.category||c?.vehicle_group).replace(/^GRUPO\s+/,'');
  if(g==='BICICLETA')return'bike';
  if(g==='E-BIKE'||g==='EBIKE')return'ebike';
  if(g==='50CC')return'50cc';
  if(g==='125CC')return'125cc';
  return'car';
}
function bikeNumbers(raw,max){
  const out=[];
  for(const n of (String(raw||'').match(/\d+/g)||[]).map(Number))if(n>=1&&n<=max&&!out.includes(n))out.push(n);
  return out;
}
function rebuildOccupancy(){
  const rented=new Set(),unassigned={bike:0,ebike:0};
  const fleetById=new Map(vehicles.map(v=>[v.id,v.registration]));
  for(const c of contracts.filter(activeContract)){
    const kind=contractType(c),raw=String(c.vehicle_plate||fleetById.get(c.vehicle_id)||''),qty=Math.max(1,Number(c.vehicle_quantity||c.quantity||1)||1);
    if(kind==='bike'){
      const nums=bikeNumbers(raw,22);nums.forEach(n=>rented.add('bike:'+n));
      if(nums.length<qty)unassigned.bike+=qty-nums.length;
    }else if(kind==='ebike'){
      const nums=bikeNumbers(raw,10);nums.forEach(n=>rented.add('ebike:'+n));
      if(nums.length<qty)unassigned.ebike+=qty-nums.length;
    }else if(raw){
      rented.add('reg:'+plate(raw));
    }
  }
  occupancy={rented,unassigned};
}
function stateOf(v){
  const recorded=String(v.status||'').toLowerCase();
  if(recorded==='maintenance')return 'maintenance';
  if(!occupancyAvailable)return recorded==='rented'?'rented':'available';
  const kind=vehicleType(v),r=String(v.registration||'');
  if(kind==='bike')return occupancy.rented.has('bike:'+Number(r))?'rented':'available';
  if(kind==='ebike'){
    const n=Number((r.match(/\d+/)||[])[0]||0);
    return occupancy.rented.has('ebike:'+n)?'rented':'available';
  }
  return occupancy.rented.has('reg:'+plate(r))?'rented':'available';
}

function load(){
  if(loadFlight)return loadFlight;
  loadFlight=(async()=>{
    // Availability needs only those five fields; never load customer/contracts history.
    const activeQuery=new URLSearchParams({
      select:'status,category,quantity,vehicle_id,vehicle_plate:app_payload->>vehicle_plate',
      status:'not.in.(draft,returned,collected,cancelled,canceled)',
    });
    const [fleet,active]=await Promise.all([
      request('vehicles?select='+vehicleFields+'&registration=not.is.null&status=not.in.(retired,sold)&order=registration'),
      request('contracts?'+activeQuery).then(rows=>({rows})).catch(()=>null),
    ]);
    if(!Array.isArray(fleet))throw new Error('No se pudo leer el listado.');
    vehicles=fleet.filter(v=>String(v.registration||'').trim()&&!['retired','sold'].includes(String(v.status||'').toLowerCase()))
      .sort((a,b)=>String(a.registration).localeCompare(String(b.registration),'es',{numeric:true,sensitivity:'base'}));
    occupancyAvailable=Array.isArray(active?.rows);
    contracts=occupancyAvailable?active.rows:[];
    rebuildOccupancy();
    if(!archiveMode)render();
    return vehicles;
  })().finally(()=>{loadFlight=null;});
  return loadFlight;
}

function vehicleForm(v={}){
  return `<form id="lrVehicleForm" class="lrVmForm">
    <input type="hidden" id="lrVmId" value="${esc(v.id||'')}">
    <div class="formGrid">
      <label>Matrícula *<input id="lrVmPlate" required autocomplete="off" autocapitalize="characters" value="${esc(v.registration||'')}"></label>
      <label>Marca *<input id="lrVmMake" required value="${esc(v.make||'')}"></label>
      <label>Modelo *<input id="lrVmModel" required value="${esc(v.model||'')}"></label>
      <label>Combustible<input id="lrVmFuel" value="${esc(v.fuel_type||'')}" placeholder="GASOLINA, DIESEL, HÍBRIDO, ELÉCTRICO…"></label>
      <label>Titularidad<select id="lrVmOwner" aria-describedby="lrVmOwnerHelp">
        <option value="owned"${ownerType(v)==='owned'?' selected':''}>Propio</option>
        <option value="third_party"${ownerType(v)==='third_party'?' selected':''}>De terceros (temporal)</option>
      </select></label>
    </div>
    <p id="lrVmOwnerHelp">Los de terceros pasan al archivo tras más de 10 días sin uso, si no tienen un alquiler en curso ni una reserva futura. Si aún no se han alquilado, el plazo empieza al registrarlos.</p>
    <div class="lrVmActions">
      <button type="button" class="secondary" onclick="LariosVehicleManager.cancelEdit()">Cancelar</button>
      <button type="submit" class="primary">${v.id?'Guardar vehículo':'Añadir vehículo'}</button>
    </div>
  </form>`;
}

function row(v){
  const state=stateOf(v),kind=vehicleType(v),stateText=state==='rented'?'ALQUILADO':state==='maintenance'?'MANTENIMIENTO':'DISPONIBLE';
  return `<article class="lrVmRow" data-id="${esc(v.id)}"><div class="lrVmMain"><div class="lrVmTopline"><b>${esc(v.registration||'Sin matrícula')}</b><span class="lrVmBadge lrVmType">${esc(typeLabel(kind))}</span><span class="lrVmBadge lrVmType">${ownerLabel(v)}</span><span class="lrVmBadge ${state==='rented'?'lrVmRented':state==='maintenance'?'lrVmMaintenance':'lrVmAvailable'}">${stateText}</span></div><span>${esc([v.make,v.model].filter(Boolean).join(' ')||'Sin modelo')}${v.fuel_type?' · '+esc(v.fuel_type):''}</span></div><div class="lrVmRowActions"><button type="button" data-lr-vm-action="card">Ficha y fotos</button>${admin()?'<button type="button" data-lr-vm-action="edit">Editar</button>':''}</div></article>`;
}
function filterButton(label,key,value,active){return `<button type="button" class="lrVmFilter ${active?'active':''}" onclick="LariosVehicleManager.setFilter('${key}','${value}')">${label}</button>`}
function selectedUnassigned(){
  if(typeFilter==='bike')return occupancy.unassigned.bike;
  if(typeFilter==='ebike')return occupancy.unassigned.ebike;
  if(!typeFilter)return occupancy.unassigned.bike+occupancy.unassigned.ebike;
  return 0;
}
function baseFiltered(){
  const q=($('lrVmSearch')?.value||'').trim().toLowerCase();
  return vehicles.filter(v=>{
    if(typeFilter&&vehicleType(v)!==typeFilter)return false;
    if(ownerFilter&&ownerType(v)!==ownerFilter)return false;
    if(q&&![v.registration,v.make,v.model,v.fuel_type,v.category].join(' ').toLowerCase().includes(q))return false;
    return true;
  });
}
function effectiveSummary(base){
  let rented=base.filter(v=>stateOf(v)==='rented').length,maintenance=base.filter(v=>stateOf(v)==='maintenance').length,available=base.filter(v=>stateOf(v)==='available').length;
  let extra=0;
  if(typeFilter==='bike')extra=occupancy.unassigned.bike;
  else if(typeFilter==='ebike')extra=occupancy.unassigned.ebike;
  else if(!typeFilter)extra=occupancy.unassigned.bike+occupancy.unassigned.ebike;
  if(ownerFilter)extra=0; // Unassigned rentals cannot be attributed to an owner type.
  extra=Math.min(extra,available);
  return{available:Math.max(0,available-extra),rented:rented+extra,maintenance,unassigned:extra,total:base.length};
}
function modelSummary(base){
  const groups=new Map();
  for(const v of base){
    const name=([v.make,v.model].filter(Boolean).join(' ')||typeLabel(vehicleType(v))).replace(/\s+/g,' ').trim();
    if(!groups.has(name))groups.set(name,{name,available:0,rented:0,maintenance:0,type:vehicleType(v)});
    const g=groups.get(name),s=stateOf(v);g[s]=(g[s]||0)+1;
  }
  for(const kind of ['bike','ebike']){
    const extra=kind==='bike'?occupancy.unassigned.bike:occupancy.unassigned.ebike;if(ownerFilter||!extra)continue;
    const candidates=[...groups.values()].filter(g=>g.type===kind);if(candidates.length===1){const g=candidates[0],move=Math.min(extra,g.available);g.available-=move;g.rented+=move;g.unassigned=move}
  }
  return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'es',{numeric:true})).map(g=>`<div class="lrVmModel"><b>${esc(g.name)}</b><span>${g.available} libres · ${g.rented} alquilados${g.maintenance?' · '+g.maintenance+' mantenimiento':''}${g.unassigned?' · '+g.unassigned+' sin unidad asignada':''}</span></div>`).join('');
}
function applyFilters(){
  const rows=$('lrVmRows');if(!rows)return;
  const base=baseFiltered(),summary=effectiveSummary(base);
  const list=base.filter(v=>!statusFilter||stateOf(v)===statusFilter);
  rows.innerHTML=list.map(row).join('')||'<div class="notice">No hay vehículos con estos filtros.</div>';
  const info=$('lrVmSummary');if(info)info.innerHTML=`<b>${summary.available} disponibles</b><span>${summary.rented} alquilados${summary.maintenance?' · '+summary.maintenance+' mantenimiento':''}</span>${summary.unassigned?`<small>Hay ${summary.unassigned} alquiler${summary.unassigned===1?'':'es'} de bicicleta/e-bike sin matrícula individual asignada. Se descuenta${summary.unassigned===1?'':'n'} del total libre, pero no se inventa qué unidad concreta está fuera.</small>`:''}`;
  const models=$('lrVmModels');if(models)models.innerHTML=modelSummary(base);
  document.querySelectorAll('.lrVmFilter').forEach(b=>b.classList.remove('active'));
  document.querySelectorAll(`[data-lr-filter-status="${statusFilter}"],[data-lr-filter-type="${typeFilter}"]`).forEach(b=>b.classList.add('active'));
  document.querySelectorAll('[data-lr-filter-owner]').forEach(b=>{
    const checked=b.dataset.lrFilterOwner===ownerFilter;b.classList.toggle('active',checked);b.setAttribute('aria-pressed',String(checked));
  });
}
function setFilter(key,value){
  if(key==='status')statusFilter=statusFilter===value?'':value;
  if(key==='type')typeFilter=typeFilter===value?'':value;
  if(key==='owner')ownerFilter=value==='owned'||value==='third_party'?value:'';
  renderFilterStates();applyFilters();
}
function renderFilterStates(){
  document.querySelectorAll('[data-lr-filter-status]').forEach(b=>b.classList.toggle('active',!!statusFilter&&b.dataset.lrFilterStatus===statusFilter));
  document.querySelectorAll('[data-lr-filter-type]').forEach(b=>b.classList.toggle('active',!!typeFilter&&b.dataset.lrFilterType===typeFilter));
}
function render(){
  const body=$('lrVehicleBody');if(!body)return;
  body.innerHTML=`${!occupancyAvailable?'<div class="notice">No se pudo comprobar la ocupación. Se muestra el estado registrado de cada vehículo.</div>':''}${admin()?'<button class="primary lrVmAdd" onclick="LariosVehicleManager.newVehicle()">+ Añadir vehículo</button>':'<div class="notice">'+(employee()?'Puedes actualizar las fotos. Solo los administradores pueden modificar los datos del vehículo.':'Consulta de vehículos. Solo los administradores pueden modificarlos.')+'</div>'}
  ${admin()?'<button type="button" class="secondary" data-lr-vm-action="archive">Terceros archivados</button>':''}
  <div id="lrVehicleEditor"></div>
  <div class="lrVmFilters"><div><span>Estado</span><button type="button" class="lrVmFilter" data-lr-filter-status="available" onclick="LariosVehicleManager.setFilter('status','available')">Disponibles</button><button type="button" class="lrVmFilter" data-lr-filter-status="rented" onclick="LariosVehicleManager.setFilter('status','rented')">Alquilados</button></div><div><span>Tipo</span><button type="button" class="lrVmFilter" data-lr-filter-type="car" onclick="LariosVehicleManager.setFilter('type','car')">Coches</button><button type="button" class="lrVmFilter" data-lr-filter-type="50cc" onclick="LariosVehicleManager.setFilter('type','50cc')">50cc</button><button type="button" class="lrVmFilter" data-lr-filter-type="125cc" onclick="LariosVehicleManager.setFilter('type','125cc')">125cc</button><button type="button" class="lrVmFilter" data-lr-filter-type="bike" onclick="LariosVehicleManager.setFilter('type','bike')">Bicicletas</button><button type="button" class="lrVmFilter" data-lr-filter-type="ebike" onclick="LariosVehicleManager.setFilter('type','ebike')">E-bike</button></div></div>
  <div class="lrVmFilters"><div><span>Titularidad</span>
    ${[['','Todos'],['owned','Propios'],['third_party','De terceros']].map(([value,label])=>`<button type="button" class="lrVmFilter" data-lr-filter-owner="${value}" onclick="LariosVehicleManager.setFilter('owner','${value}')">${label}</button>`).join('')}
  </div></div>
  <input id="lrVmSearch" placeholder="Buscar matrícula, marca o modelo" oninput="LariosVehicleManager.filter()">
  <div id="lrVmSummary" class="lrVmSummary"></div><div id="lrVmModels" class="lrVmModels"></div><div id="lrVmRows"></div>`;
  renderFilterStates();applyFilters();
}

function drawArchiveRows(){
  const root=$('lrVmArchiveRows');if(!root)return;
  const q=archiveSearch.trim().toLowerCase(),qPlate=plate(q);
  const list=archivedVehicles.filter(v=>!q||[v.registration,v.make,v.model].join(' ').toLowerCase().includes(q)
    ||(qPlate&&plate(v.registration).includes(qPlate)));
  root.innerHTML=list.map(v=>`<article class="lrVmRow" data-id="${esc(v.id)}">
    <div class="lrVmMain"><div class="lrVmTopline"><b>${esc(v.registration)}</b><span class="lrVmBadge lrVmType">De terceros · Archivado</span></div>
      <span>${esc([v.make,v.model].filter(Boolean).join(' '))} · Desde ${esc(archiveDate(v))}</span></div>
    <div class="lrVmRowActions"><button type="button" data-lr-vm-action="card">Ficha y fotos</button>
      ${admin()?'<button type="button" data-lr-vm-action="reactivate">Reactivar en flota</button>':''}</div>
  </article>`).join('')||'<div class="notice">No hay vehículos archivados que coincidan.</div>';
}
function renderArchive(){
  const body=$('lrVehicleBody');if(!body)return;
  body.innerHTML=`<button type="button" class="secondary" data-lr-vm-action="active">← Volver a flota activa</button>
    <h2>Terceros archivados</h2><p>No se ofrecen para nuevas reservas. Se conservan sus fichas, fotos e historial.</p>
    <label>Buscar vehículo archivado<input id="lrVmArchiveSearch" placeholder="Matrícula, marca o modelo"></label>
    <div id="lrVehicleEditor"></div><div id="lrVmArchiveRows"></div>`;
  const search=$('lrVmArchiveSearch');search.value=archiveSearch;
  search.addEventListener('input',()=>{archiveSearch=search.value;drawArchiveRows()});
  drawArchiveRows();
}
function loadArchive(){
  if(archiveFlight)return archiveFlight;
  const body=$('lrVehicleBody');
  if(body&&!$('lrVmArchiveRows'))body.innerHTML='<button type="button" class="secondary" data-lr-vm-action="active">← Volver a flota activa</button><p>Cargando terceros archivados…</p>';
  archiveFlight=request('vehicles?select='+vehicleFields+'&status=eq.retired&ownership_type=eq.third_party&third_party_archived_at=not.is.null&order=third_party_archived_at.desc')
    .then(rows=>{
      if(!Array.isArray(rows))throw new Error('No se pudo leer el archivo.');
      archivedVehicles=rows.filter(isArchivedThirdParty);
      if(archiveMode)renderArchive();
      return archivedVehicles;
    })
    .catch(e=>{
      if(archiveMode&&body){
        if(!$('lrVmArchiveRows'))renderArchive();
        const notice=document.createElement('p');notice.className='notice';notice.setAttribute('role','alert');
        notice.textContent='No se pudieron cargar los terceros archivados. Pulsa Actualizar para reintentar.';
        body.querySelector('[role="alert"]')?.remove();body.prepend(notice);
      }
      console.warn('Fleet archive unavailable',e);
      return null;
    }).finally(()=>{archiveFlight=null});
  return archiveFlight;
}
function showArchive(){
  archiveMode=true;editing=null;return loadArchive();
}
function showActive(){
  archiveMode=false;editing=null;return reload();
}

function reload(){
  if(archiveMode)return loadArchive();
  const body=$('lrVehicleBody');
  if(body&&!$('lrVmRows'))body.textContent='Cargando vehículos…';
  return load().catch(e=>{
    const notice=document.createElement('p');
    notice.className='notice';
    notice.setAttribute('role','alert');
    notice.textContent='No se pudieron cargar los vehículos. Pulsa Actualizar para reintentar.';
    if(body&&!archiveMode){body.querySelector('[role="alert"]')?.remove();body.prepend(notice);}
    console.warn('Fleet list unavailable',e);
    return null;
  });
}
function open(){
  install();const panel=$('lrVehiclePanel');
  if(!panel)return;
  if(panel.classList.contains('hidden')){previousOverflow=document.body.style.overflow;archiveMode=false;}
  panel.classList.remove('hidden');document.body.style.overflow='hidden';return reload();
}
function close(){
  const panel=$('lrVehiclePanel');
  if(panel&&!panel.classList.contains('hidden')){
    panel.classList.add('hidden');archiveMode=false;archivedVehicles=[];archiveSearch='';
    document.body.style.overflow=previousOverflow;
  }
}
function newVehicle(){if(!admin())return;editing=null;$('lrVehicleEditor').innerHTML=vehicleForm();bindForm();}
function edit(id){
  if(!admin())return;editing=vehicles.find(v=>v.id===id);const editor=$('lrVehicleEditor');
  if(!editing||!editor)return;
  editor.innerHTML=vehicleForm(editing);bindForm();editor.scrollIntoView?.({behavior:'smooth'});
}
function card(id){
  const vehicle=(archiveMode?archivedVehicles:vehicles).find(v=>v.id===id),editor=$('lrVehicleEditor');
  if(!vehicle||!editor)return;
  const archived=isArchivedThirdParty(vehicle);
  editing=null;
  editor.innerHTML=`<section class="lrVmForm" aria-label="Ficha del vehículo">
    <div class="lrVmTopline"><h2>Ficha del vehículo: ${esc(vehicle.registration)}</h2>
      <button type="button" class="secondary" data-lr-vm-close>Cerrar ficha</button></div>
    <dl><dt>Marca y modelo</dt><dd>${esc([vehicle.make,vehicle.model].filter(Boolean).join(' ')||'Sin datos')}</dd>
    <dt>Titularidad</dt><dd>${ownerLabel(vehicle)}</dd>
    ${archived?'<dt>Archivado</dt><dd>'+esc(archiveDate(vehicle))+'</dd>':''}
    <dt>Tipo o grupo</dt><dd>${esc([typeLabel(vehicleType(vehicle)),vehicle.category].filter(Boolean).join(' · '))}</dd>
    <dt>Combustible</dt><dd>${esc(vehicle.fuel_type||'Sin datos')}</dd>
    <dt>Color</dt><dd>${esc(vehicle.color||'Sin datos')}</dd>
    <dt>Kilometraje</dt><dd>${vehicle.current_km!=null&&Number.isFinite(Number(vehicle.current_km))?esc(new Intl.NumberFormat('es-ES').format(Number(vehicle.current_km))+' km'):'Sin datos'}</dd>
    </dl><section data-lr-vm-photos></section></section>`;
  editor.querySelector('[data-lr-vm-close]').addEventListener('click',cancelEdit);
  const section=editor.querySelector('[data-lr-vm-photos]');
  try{
    if(typeof window.LariosVehicleCornerPhotos?.mount!=='function')throw new Error('Photo module unavailable');
    window.LariosVehicleCornerPhotos.mount(section,vehicle,canUpdatePhotos()&&!archived);
  }catch(e){section.textContent='Las fotos no están disponibles en este momento.';console.warn('Fleet photos unavailable',e);}
  editor.scrollIntoView?.({behavior:'smooth'});
}
const photos=card;
function cancelEdit(){editing=null;const e=$('lrVehicleEditor');if(e)e.innerHTML='';}
function bindForm(){$('lrVehicleForm')?.addEventListener('submit',save);}

async function save(e){
  e.preventDefault();if(!admin()||savingVehicle)return;
  const id=$('lrVmId').value;
  const mm=normalizeMakeModel($('lrVmMake').value,$('lrVmModel').value);
  const p={registration:plate($('lrVmPlate').value),make:mm.make,model:mm.model,fuel_type:$('lrVmFuel').value.trim().toUpperCase()||null,
    ownership_type:$('lrVmOwner').value==='third_party'?'third_party':'owned'};
  if(!p.registration||!p.make||!p.model)return alert('Completa matrícula, marca y modelo.');
  const submit=e.currentTarget?.querySelector('button[type="submit"]');
  savingVehicle=true;if(submit)submit.disabled=true;
  const done=id?'Vehículo actualizado.':'Vehículo añadido.';
  try{
    try{
      if(id)await request('vehicles?id=eq.'+encodeURIComponent(id),{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({...p,updated_at:new Date().toISOString()})});
      else await request('vehicles',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(p)});
    }catch(err){
      const reason=String(err?.message||err||'');
      alert(/duplicate|unique|23505/i.test(reason)
        ?'Ya existe un vehículo con esa matrícula. Si es de terceros, búscalo también en «Terceros archivados».'
        :'No se pudo confirmar el guardado. Comprueba la matrícula en el listado antes de volver a intentarlo. '+reason);
      return;
    }
    cancelEdit();
    try{await load();refreshSelectors();}
    catch(_){alert(done+' No se pudo refrescar el listado. Pulsa «Actualizar».');return;}
    alert(done);
  }finally{savingVehicle=false;if(submit)submit.disabled=false;}
}
function refreshSelectors(){
  window.dispatchEvent(new Event('larios:vehicle-fleet-changed'));
  Promise.resolve(window.LariosVehicleCore?.refresh?.({applyMatch:false})).catch(()=>{});
}
const activating=new Set();
async function reactivate(id,button){
  if(!admin()||!archiveMode||activating.has(id))return;
  const vehicle=archivedVehicles.find(v=>v.id===id);
  if(!isArchivedThirdParty(vehicle))return;
  if(!confirm(`¿Reactivar ${vehicle.registration} en la flota? Volverá a estar disponible y se reiniciará su plazo de 10 días como vehículo de terceros.`))return;
  activating.add(id);if(button)button.disabled=true;
  try{
    const ok=await request('rpc/app_reactivate_third_party_vehicle',{method:'POST',body:JSON.stringify({p_vehicle_id:id})});
    if(ok!==true)throw new Error('El vehículo sigue archivado.');
    archivedVehicles=archivedVehicles.filter(v=>v.id!==id);
    if(archiveMode){cancelEdit();drawArchiveRows();}
    refreshSelectors();
    alert('Vehículo reactivado en la flota.');
    if(archiveMode)await loadArchive();else await reload();
  }catch(err){alert('No se pudo reactivar el vehículo. '+err.message);}
  finally{activating.delete(id);if(button)button.disabled=false;}
}
async function remove(id){
  if(!admin())return;const v=vehicles.find(x=>x.id===id);
  if(!confirm(`¿Eliminar ${v?.registration||'este vehículo'}? Solo será posible si no forma parte del historial de contratos.`))return;
  try{await request('vehicles?id=eq.'+encodeURIComponent(id),{method:'DELETE',headers:{Prefer:'return=minimal'}});await load();window.LariosVehicleCore?.refresh?.().catch(()=>{});alert('Vehículo eliminado.');}catch(e){alert('No se puede eliminar porque está vinculado a un contrato o movimiento.');}
}
function filter(){applyFilters()}

function install(){
  if(installed)return;installed=true;
  let p=document.getElementById('lrVehiclePanel');if(!p){p=document.createElement('section');p.id='lrVehiclePanel';p.className='lrVehiclePanel hidden';p.innerHTML='<div class="lrVmShell"><header><button onclick="LariosVehicleManager.close()">←</button><div><b>Panel de vehículos</b><span>Disponibilidad en tiempo real según contratos</span></div><button onclick="LariosVehicleManager.reload()">Actualizar</button></header><div id="lrVehicleBody"></div></div>';document.body.appendChild(p)}
  // Keep the legacy inline target so the header shortcut can still find it.
  document.addEventListener('click',e=>{
    const button=e.target?.closest?.('#home button.card');
    if(button?.getAttribute('onclick')==="openScreen('vehicles')"){
      e.preventDefault();e.stopImmediatePropagation();open();
    }
  },true);
  p.addEventListener('click',e=>{
    const b=e.target?.closest?.('button[data-lr-vm-action]');if(!b)return;
    const id=b.closest('.lrVmRow')?.dataset.id;
    if(b.dataset.lrVmAction==='card')card(id);
    if(b.dataset.lrVmAction==='edit')edit(id);
    if(b.dataset.lrVmAction==='archive')showArchive();
    if(b.dataset.lrVmAction==='active')showActive();
    if(b.dataset.lrVmAction==='reactivate')void reactivate(id,b);
  });
  const s=document.createElement('style');s.textContent='.lrVehiclePanel{position:fixed;inset:0;z-index:100012;background:#f4f6f8;overflow:auto;padding-top:env(safe-area-inset-top)}.lrVmShell{max-width:980px;min-height:100%;margin:auto;background:white;padding:16px}.lrVmShell>header{display:flex;gap:10px;align-items:center;border-bottom:1px solid #ddd;padding-bottom:12px}.lrVmShell>header div{display:grid;flex:1}.lrVmShell>header span,.lrVmRow span{font-size:12px;color:#6b7280}.lrVmShell button,.lrVmActions button,.lrVmRow button{padding:9px 11px;border:0;border-radius:9px;font-weight:800}.lrVmAdd{margin:14px 0}.lrVmForm{padding:14px;border:1px solid #bfdbfe;background:#eff6ff;border-radius:12px;margin-bottom:12px}.lrVmActions{display:flex;gap:8px;margin-top:8px}.lrVmFilters{display:grid;gap:10px;padding:12px;border:1px solid #e5e7eb;border-radius:12px;background:#f8fafc;margin:12px 0}.lrVmFilters>div{display:flex;gap:7px;align-items:center;flex-wrap:wrap}.lrVmFilters>div>span{font-size:11px;font-weight:900;text-transform:uppercase;color:#64748b;min-width:54px}.lrVmFilter{background:#fff;border:1px solid #cbd5e1!important;color:#334155}.lrVmFilter.active{background:#111827!important;color:#fff!important;border-color:#111827!important}.lrVmSummary{display:grid;gap:2px;padding:11px 12px;border-radius:10px;background:#eff6ff;color:#1e3a8a;margin:10px 0}.lrVmSummary span{font-size:12px}.lrVmSummary small{font-size:11px;line-height:1.35;color:#92400e;margin-top:4px}.lrVmModels{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:7px;margin:10px 0}.lrVmModel{display:grid;padding:8px 10px;border:1px solid #e5e7eb;border-radius:9px;background:#fff}.lrVmModel b{font-size:12px}.lrVmModel span{font-size:11px;color:#64748b}.lrVmRow{display:flex;gap:10px;align-items:center;padding:12px;border-bottom:1px solid #eee}.lrVmMain{display:grid;gap:3px;flex:1}.lrVmTopline{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.lrVmBadge{display:inline-block!important;padding:3px 6px;border-radius:999px;font-size:10px!important;font-weight:900}.lrVmType{background:#f1f5f9;color:#475569!important}.lrVmAvailable{background:#dcfce7;color:#166534!important}.lrVmRented{background:#fee2e2;color:#b91c1c!important}.lrVmMaintenance{background:#fef3c7;color:#92400e!important}.lrVmRow .danger{color:#b91c1c;background:#fee2e2}.lrVmRowActions{display:flex;gap:6px}@media(max-width:600px){.lrVmRow{align-items:stretch;flex-direction:column}.lrVmRowActions button{flex:1}.lrVmModels{grid-template-columns:1fr 1fr}.lrVmFilters>div>span{width:100%}}';document.head.appendChild(s);
}
window.LariosVehicleManager={open,close,reload,newVehicle,edit,card,photos,cancelEdit,remove,filter,setFilter,__test:{plate,vehicleType,stateOf,normalizeMakeModel,setVehicles:v=>vehicles=v}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else setTimeout(install,0);
})();
