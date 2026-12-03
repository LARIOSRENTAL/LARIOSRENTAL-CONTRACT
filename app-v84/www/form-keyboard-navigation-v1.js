(function(){
'use strict';
if(window.__LR_FORM_KEYBOARD_NAV_V1__)return;
window.__LR_FORM_KEYBOARD_NAV_V1__=true;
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
 if(e.defaultPrevented||e.isComposing||e.keyCode===229||e.ctrlKey||e.metaKey||e.altKey)return;
 const el=e.target instanceof Element?e.target.closest('input,select,textarea'):null;
 if(!el)return;
 if(e.key==='Enter'&&el.tagName==='TEXTAREA')return;
 if(e.key!=='Tab'&&e.key!=='Enter')return;
 const scope=scopeFor(el);
 if(!scope)return;
 const controls=Array.from(scope.querySelectorAll(selector)).filter(visible);
 const index=controls.indexOf(el);
 if(index<0)return;
 const step=e.key==='Tab'&&e.shiftKey?-1:1;
 const next=controls[index+step];
 if(next){
  e.preventDefault();
  next.focus();
 }else if(e.key==='Enter'){
  // Enter advances like Tab and must never submit a form by accident.
  e.preventDefault();
 }
}
document.addEventListener('keydown',navigate,true);
})();
