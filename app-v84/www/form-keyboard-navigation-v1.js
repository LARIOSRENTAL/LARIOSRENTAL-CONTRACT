(function(){
'use strict';
if(window.__LR_FORM_KEYBOARD_NAV_V2__)return;
window.__LR_FORM_KEYBOARD_NAV_V2__=true;
const selector='input:not([type="hidden"]):not([disabled]):not([tabindex="-1"]),select:not([disabled]):not([tabindex="-1"]),textarea:not([disabled]):not([tabindex="-1"]),button:not([disabled]):not([tabindex="-1"]),a[href]:not([tabindex="-1"]),[tabindex]:not([tabindex="-1"])';
function visible(el){
 if(!el||!el.isConnected||el.disabled||el.hidden||el.getAttribute('aria-hidden')==='true'||el.closest('[hidden],.hidden,[aria-hidden="true"]'))return false;
 const s=getComputedStyle(el);
 return s.display!=='none'&&s.visibility!=='hidden'&&el.getClientRects().length>0;
}
function scopeFor(el){
 return el.closest('#reservationForm,form,[role="dialog"],dialog,[aria-modal="true"]')
  ||el.closest('section:not(.hidden)')
  ||document.querySelector('main')
  ||document.body;
}
function navigate(e){
 if(e.isComposing||e.keyCode===229||e.ctrlKey||e.metaKey||e.altKey)return;
 const key=e.key==='Tab'||e.keyCode===9?'Tab':e.key;
 if(key!=='Tab'&&key!=='Enter')return;
 const eventTarget=e.target instanceof Element?e.target:null;
 const selectorTarget='input,select,textarea,button,a[href],[tabindex]:not([tabindex="-1"])';
 const el=eventTarget?.closest(selectorTarget)||document.activeElement?.closest?.(selectorTarget);
 if(!el)return;
 if(key==='Enter'&&(!['INPUT','SELECT','TEXTAREA'].includes(el.tagName)||el.tagName==='TEXTAREA'))return;
 const blocked=e.defaultPrevented;
 const scope=scopeFor(el);
 if(!scope)return;
 const controls=Array.from(scope.querySelectorAll(selector)).filter(visible);
 const index=controls.indexOf(el);
 if(index<0)return;
 const step=key==='Tab'&&e.shiftKey?-1:1;
 let next=controls[index+step];
 if(!next&&key==='Tab'&&blocked&&controls.length)next=controls[step<0?controls.length-1:0];
 if(next){
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
  next.focus();
 }else if(key==='Enter'){
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
 }
}
document.addEventListener('keydown',navigate,true);
})();
