(function(){
'use strict';
let dlg, search, message, output, restoreFocus, seq=0, controller;
const $=id=>document.getElementById(id);
const isAdmin=()=>window.LariosAccess?.isAdmin?.()===true && $('login')?.classList.contains('hidden')===true;
const clean=v=>String(v??'').trim();
const uuid=v=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(clean(v));
function node(tag,text){const el=document.createElement(tag);if(text!=null)el.textContent=text;return el}
function withParams(table,values){return table+'?'+new URLSearchParams(values).toString()}
async function get(table,values,signal){
 if(!isAdmin()||typeof api!=='function')throw new Error('No disponible');
 const data=await api(withParams(table,values),{signal});
 if(!Array.isArray(data))throw new Error('No disponible');
 return data;
}
function replaceRequest(){controller?.abort();controller=new AbortController();return {ticket:++seq,signal:controller.signal}}
function valid(r){return r.ticket===seq&&!r.signal.aborted&&isAdmin()&&!dlg?.hidden}
function status(s){message.textContent=s}
function closable(){return !!dlg&&!dlg.hidden}
function close(){if(!closable())return;controller?.abort();++seq;dlg.hidden=true;search.value='';output.replaceChildren();status('');
 if(restoreFocus?.isConnected)restoreFocus.focus();restoreFocus=null}
function ensure(){
 if(dlg)return;
 const style=node('style',`
 #lrCustomersDialog[hidden]{display:none!important}
 #lrCustomersDialog{position:fixed;inset:0;z-index:18000;display:grid;place-items:center;background:rgba(15,23,42,.66);padding:12px}
 #lrCustomersDialog .lrcard{box-sizing:border-box;background:#fff;color:#0f172a;width:min(760px,100%);max-height:90vh;overflow:auto;border-radius:12px;padding:20px;box-shadow:0 12px 40px #0f172a44}
 #lrCustomersDialog .lrhead,#lrCustomersDialog form{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
 #lrCustomersDialog .lrhead h2{flex:1;margin:0;font-size:20px}
 #lrCustomersDialog form{margin-top:12px}
 #lrCustomersDialog input{flex:1;min-width:170px;width:auto;font-size:16px;margin:0}
 #lrCustomersDialog button{cursor:pointer;white-space:normal}
 #lrCustomersDialog .lrresult{display:block;width:100%;text-align:left;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px;margin-bottom:8px;color:#0f172a}
 #lrCustomersDialog .lrresult span{display:block;color:#475569;margin-top:3px}
 #lrCustomersDialog .lrfields{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px}
 #lrCustomersDialog dl{margin:0 0 14px}
 #lrCustomersDialog dt{font-size:.83rem;color:#475569}
 #lrCustomersDialog dd{margin:0;overflow-wrap:anywhere}
 #lrCustomersDialog li{margin:0 0 8px}`);
 document.head.append(style);
 dlg=node('div');dlg.id='lrCustomersDialog';dlg.hidden=true;dlg.setAttribute('role','dialog');dlg.setAttribute('aria-modal','true');dlg.setAttribute('aria-labelledby','lrCustomersHeading');
 const card=node('div');card.className='lrcard';const head=node('header');head.className='lrhead';
 const heading=node('h2','Clientes');heading.id='lrCustomersHeading';
 const done=node('button','Cerrar');done.type='button';done.className='secondary';done.onclick=close;
 head.append(heading,done);
 const form=node('form'); search=node('input');search.id='lrCustomersSearch';search.type='search';search.placeholder='Nombre, teléfono o correo';search.setAttribute('aria-label','Nombre, teléfono o correo');search.autocomplete='off';search.maxLength=100;
 const submit=node('button','Buscar');submit.type='submit';submit.className='primary';form.append(search,submit);
 form.onsubmit=e=>{e.preventDefault();void runSearch()};
 message=node('p','');message.setAttribute('role','status');output=node('div');output.id='lrCustomersOutput';
 card.append(head,form,message,output);dlg.append(card);document.body.append(dlg);
 dlg.addEventListener('keydown',e=>{
   if(e.key==='Escape'){e.preventDefault();close();return}
   if(e.key==='Tab'){
    const items=[...dlg.querySelectorAll('button:not([disabled]),input:not([disabled])')];
    if(!items.length)return;
    const dest=e.shiftKey?items.at(-1):items[0];
    if(document.activeElement===(e.shiftKey?items[0]:items.at(-1))){e.preventDefault();dest.focus()}
   }
 });
 dlg.addEventListener('click',e=>{if(e.target===dlg)close()});
 const login=$('login');
 if(login)new MutationObserver(()=>{if(!isAdmin())close()}).observe(login,{attributes:true,attributeFilter:['class']});
 window.addEventListener('larios:access-ready',()=>{if(!isAdmin())close()});
}
function maskedPhone(s){s=clean(s).replace(/\D/g,'');return s?'Tel. …'+s.slice(-4):''}
function maskedEmail(s){s=clean(s);const at=s.indexOf('@');return at>0?s.charAt(0)+'…'+s.slice(at):''}
function filtered(raw){
 const q=clean(raw).normalize('NFC').replace(/\s+/g,' ');
 if(q.length<3||q.length>100||!/^[\p{L}\p{M}\p{N} .@'+\-]+$/u.test(q))return null;
 const digits=q.replace(/\D/g,'');
 if(/^[+\d .-]+$/.test(q))return digits.length>=4?{phone:'ilike.*'+digits+'*'}:null;
 if(q.includes('@'))return {email:'ilike.*'+q+'*'};
 return {full_name:'ilike.*'+q+'*'};
}
async function runSearch(){
 if(!isAdmin()){close();return}
 const args=filtered(search.value), r=replaceRequest();output.replaceChildren();
 if(!args){status('Escribe al menos 3 letras, un correo o 4 cifras del teléfono.');return}
 status('Buscando…');
 try{
  const rows=await get('customers',{select:'id,full_name,phone,email',...args,limit:'20',order:'full_name.asc.nullslast,updated_at.desc'},r.signal);
  if(!valid(r))return;
  status(rows.length>=20?'Se muestran 20 resultados. Añade más datos para acotar.':rows.length?rows.length+' resultado(s).':'No se encontraron clientes.');
  for(const row of rows){
   if(!uuid(row.id))continue;
   const b=node('button');b.type='button';b.className='lrresult';
   b.append(node('strong',clean(row.full_name)||'Sin nombre'),node('span',[maskedPhone(row.phone),maskedEmail(row.email)].filter(Boolean).join(' · ')||'Sin contacto guardado'));
   b.onclick=()=>void loadCard(row.id);
   output.append(b);
  }
 }catch(_){if(valid(r))status('No se pudo buscar. Comprueba tu conexión e inténtalo otra vez.')}
}
const statusNames={draft:'Borrador',confirmed:'Confirmado',delivered:'Entregado',returned:'Devuelto',collected:'Recogido',cancelled:'Cancelado',canceled:'Cancelado'};
function localDate(s){const m=clean(s).match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?m[3]+'/'+m[2]+'/'+m[1]:clean(s)}
function fieldList(pairs){
 const dl=node('dl');dl.className='lrfields';
 for(const [label,value] of pairs){const box=node('div');box.append(node('dt',label),node('dd',clean(value)||'—'));dl.append(box)}
 return dl;
}
async function loadCard(id){
 if(!uuid(id)||!isAdmin())return;
 const r=replaceRequest();output.replaceChildren();status('Abriendo ficha…');
 try{
  const [customers,history,drivers]=await Promise.all([
   get('customers',{select:'id,full_name,phone,email,document_number,nationality,birth_date,address,city,postal_code,country',id:'eq.'+id,limit:'1'},r.signal),
   get('contracts',{select:'contract_number,status,category,delivery_date,return_date',customer_id:'eq.'+id,limit:'10',order:'delivery_date.desc.nullslast,contract_number.desc'},r.signal),
   get('drivers',{select:'full_name,licence_number,licence_country,issue_date,expiry_date',customer_id:'eq.'+id,is_main_driver:'eq.true',limit:'25',order:'updated_at.desc'},r.signal)
  ]);
  if(!valid(r))return;
  const row=customers[0];if(!row||row.id!==id){status('No se encontró la ficha.');return}
  status('');
  output.append(node('h3',row.full_name||'Cliente sin nombre'),fieldList([
    ['Teléfono',row.phone],['Correo',row.email],['Documento',row.document_number],
    ['Nacionalidad',row.nationality],['Nacimiento',localDate(row.birth_date)],
    ['Domicilio',[row.address,[row.postal_code,row.city].filter(Boolean).join(' '),row.country].filter(Boolean).join(', ')]
  ]));
  const canonical=s=>clean(s).normalize('NFC').toLocaleLowerCase('es').replace(/\s+/g,' ');
  const d=clean(row.full_name)?drivers.filter(v=>canonical(v.full_name)===canonical(row.full_name)&&clean(v.licence_number)):[];
  const info=new Set(d.map(x=>JSON.stringify([clean(x.licence_number),clean(x.licence_country),clean(x.issue_date),clean(x.expiry_date)])));
  if(d.length&&drivers.length<25&&info.size===1){const p=d[0];output.append(node('h4','Permiso de conducir'),fieldList([['N.º permiso',p.licence_number],['País de expedición',p.licence_country],['Expedición',localDate(p.issue_date)],['Caducidad',localDate(p.expiry_date)]]))}
  else if(info.size>1)output.append(node('p','Hay varios permisos guardados. Comprueba el documento original antes de usarlo.'));
  const ul=node('ul');
  for(const line of history){const id=clean(line.contract_number);ul.append(node('li',[(id?/^(?:LR-)?\d+$/.test(id)?'LR-'+id.replace(/^LR-/,'').padStart(6,'0'):id:'') ,clean(line.category),localDate(line.delivery_date),statusNames[line.status]||''].filter(Boolean).join(' · ')))}
  output.append(node('h4','Últimos alquileres'));output.append(history.length?ul:node('p','Sin alquileres vinculados a esta ficha.'));
 }catch(_){if(valid(r))status('No se pudo abrir la ficha. Inténtalo otra vez.')}
}
function open(){
 if(!isAdmin())return;
 ensure();if(!closable())restoreFocus=document.activeElement;
 dlg.hidden=false;search.focus();
 if(!output.children.length)status('Busca por nombre, teléfono o correo.');
}
window.LariosCustomerDirectory={open,close};
})();
