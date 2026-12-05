(function(){
'use strict';
const zone='Europe/Madrid';
const time=new Intl.DateTimeFormat('es-ES',{
 timeZone:zone,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
let observer=null,queued=false;
function label(raw){
 const m=typeof raw==='string'&&raw.match(/^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/);
 if(!m||Number(m[2])<1||Number(m[2])>12||Number(m[3])<1||
    Number(m[3])>new Date(Date.UTC(Number(m[1]),Number(m[2]),0)).getUTCDate())return null;
 const instant=new Date(raw);if(!Number.isFinite(instant.getTime()))return null;
 const p=Object.fromEntries(time.formatToParts(instant).map(x=>[x.type,x.value]));
 return {dateTime:instant.toISOString(),text:p.day+'/'+p.month+'/'+p.year+' a las '+p.hour+':'+p.minute};
}
function sync(){
 const agenda=document.getElementById('agenda'), snap=window.LariosReservations?.getAgendaSnapshot?.();
 if(!agenda||!Array.isArray(snap?.returns))return;
 const map=new Map();
 for(const x of snap.returns){
  if(!['returned','collected'].includes(x?.status)||!x.contract_number)continue;
  const number=String(x.contract_number).trim();
  if(map.has(number)){map.set(number,null);continue}
  map.set(number,x);
 }
 for(const card of agenda.querySelectorAll('.agendaItem.picked')){
  const number=card.querySelector('.agendaNumber'), x=map.get(number?.textContent?.trim());
  const old=card.querySelector('.lrActualCollection');
  if(!x){old?.remove();continue}
  const actual=label(x.return_effective_at??x.app_payload?.return_effective_at);
  const key=actual?.dateTime||'not-recorded';
  if(old?.dataset.effective===key)continue;
  const el=document.createElement('div');el.className='agendaMeta lrActualCollection';el.dataset.effective=key;
  if(!actual)el.textContent='Fecha y hora de recogida no registradas';
  else{
   const bold=document.createElement('strong');bold.textContent='Recogida registrada:';
   const stamped=document.createElement('time');stamped.dateTime=actual.dateTime;stamped.textContent=actual.text;
   el.append(bold,' ',stamped);
  }
  if(old)old.replaceWith(el);else number.after(el);
 }
}
function queue(){
 if(queued)return;queued=true;
 requestAnimationFrame(()=>{queued=false;sync()});
}
function start(){
 const agenda=document.getElementById('agenda');if(observer||!agenda)return;
 observer=new MutationObserver(queue);observer.observe(agenda,{childList:true,subtree:true});queue();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
