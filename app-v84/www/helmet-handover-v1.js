/* Helmet handover count is operational; it never creates a paid extra. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const inputId='lrHelmetHandoverCount';
let active=null, value='', dirty=false, scheduled=false;
function category(){
  const g=String($('vehicle_group')?.value||'').trim().toUpperCase().replace(/^GRUPO\s+/,'').replace(/[\s_-]/g,'');
  return ['50CC','125CC'].includes(g)?'moto':['BICICLETA','BICI','EBIKE','BICICLETAELECTRICA'].includes(g)?'bike':'';
}
function count(v){
  const s=typeof v==='string'||typeof v==='number'?String(v).trim():'';
  return /^\d{1,2}$/.test(s)?Number(s):null;
}
function fromMessage(v){
  const s=String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const matches=[...s.matchAll(/\b(\d{1,2}|un|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+cascos?\b|\bcascos?\s*[x×:]\s*(\d{1,2})\b/g)];
  const numbers=[];
  const words={un:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10};
  for(const m of matches){
    if(/\b(?:sin|no)\s*(?:\w+\s+)?$/.test(s.slice(Math.max(0,m.index-30),m.index)))continue;
    const token=m[1]||m[2], n=Object.hasOwn(words,token)?words[token]:count(token);
    if(n!==null)numbers.push(n);
  }
  return numbers.length&&numbers.every(n=>n===numbers[0])?numbers[0]:null;
}
function stored(record){
  const p={...(record?.app_payload||{}),...(record||{})};
  if(Object.hasOwn(p,'helmet_count'))return count(p.helmet_count);
  const old=fromMessage(p.accessories_notes);
  if(old!==null)return old;
  const items=Array.isArray(p.extras_detail)?p.extras_detail:[];
  const helmets=items.find(x=>x?.key==='helmet'||/^cascos?$/i.test(String(x?.label||'')));
  if(helmets&&count(helmets.qty)!==null)return count(helmets.qty);
  return fromMessage(p.whatsapp_message);
}
function ownsForm(){return Boolean(active&&String(active.id)===String(window.LariosCurrentContractId||''));}
function sync(){
  const kind=category(), table=document.querySelector('#reservationForm .extrasTable');
  let label=$('lrHelmetHandoverField'), i=$(inputId);
  if(!table||!kind||!ownsForm()){
    if(label){label.hidden=true;label.style.display='none';if(i){i.disabled=true;i.required=false;i.removeAttribute('aria-invalid')}}
    return null;
  }
  if(!label||label.nextElementSibling!==table){
    label?.remove();
    label=document.createElement('label');
    label.id='lrHelmetHandoverField';
    label.style.cssText='display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 12px;';
    const title=document.createElement('span');
    title.textContent='Cascos entregados';
    i=document.createElement('input');
    i.id=inputId;i.type='number';i.inputMode='numeric';i.min='0';i.max='99';i.step='1';
    i.style.cssText='width:90px;max-width:100%;';
    i.addEventListener('input',()=>{
      value=i.value;dirty=true;i.removeAttribute('aria-invalid');
    });
    label.append(title,i);table.before(label);
  }
  label.hidden=false;
  // Explicit display prevents existing form layout rules from overriding hidden.
  label.style.display='flex';
  i.disabled=false;i.required=kind==='moto';i.placeholder=kind==='moto'?'Obligatorio':'Opcional';
  if(i.value!==value)i.value=value;
  return i;
}
function schedule(){
  if(scheduled)return;scheduled=true;
  queueMicrotask(()=>{scheduled=false;sync()});
}
function opened(e){
  const record=e.detail?.record;
  if(!record?.id)return;
  if(!active||String(active.id)!==String(record.id)){dirty=false;value=''}
  active=record;
  if(!dirty){const n=stored(record);value=n===null?'':String(n)}
  sync();
}
function problem(){
  if(category()!=='moto'||!ownsForm())return '';
  const i=sync();
  if(i&&count(i.value)!==null)return '';
  if(i){i.setAttribute('aria-invalid','true');i.focus()}
  return 'Indica el número de cascos entregados. Si el cliente trae los suyos, escribe 0.';
}
function withFields(p){
  if(!category()||!ownsForm())return p;
  const n=count(sync()?.value??value);
  if(n===null&&!dirty&&stored(active)===null&&!Object.hasOwn(active,'helmet_count')&&!Object.hasOwn(active.app_payload||{},'helmet_count'))return p;
  // Keep the paid extras table and all numeric totals untouched.
  const source=p.accessories_notes||'';
  const base=source.split(',').map(x=>x.trim()).filter(x=>x&&!/^cascos?\s*(?:x|×|:)\s*\d+$/i.test(x));
  if(n!==null)base.push('Casco x'+n);
  const out={...p,helmet_count:n,accessories_notes:base.join(', ')};
  const prior={...(active.app_payload||{}),...active};
  // The PDF save has no reference input in its payload. Keep the existing
  // operational reference when it saves the count; normal edits retain theirs.
  if(!Object.hasOwn(out,'reservation_detail')&&prior.reservation_detail)out.reservation_detail=prior.reservation_detail;
  if(!Object.hasOwn(out,'customer_reference_hint')&&prior.customer_reference_hint)out.customer_reference_hint=prior.customer_reference_hint;
  return out;
}
function boot(){
  const section=$('reservation');
  if(section)new MutationObserver(()=>{
    if(section.classList.contains('hidden')){active=null;value='';dirty=false;}
    schedule();
  }).observe(section,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
  document.addEventListener('change',e=>{if(e.target?.id==='vehicle_group')schedule()});
  schedule();
}
document.addEventListener('larios:reservation-opened',opened);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
window.LariosHelmetTracking={problem,withFields};
})();
