(function(){
'use strict';
const $=id=>document.getElementById(id);
const val=id=>String($(id)?.value||'').trim();
const num=id=>Number(String($(id)?.value||'0').replace(',','.'))||0;
const chk=id=>!!$(id)?.checked;
const money=n=>Number(n||0).toFixed(2);
let editingId=null;
function currentContractId(){return window.LariosCurrentContractId||editingId||''}
function setContractId(id){editingId=id||null;if(id)window.LariosCurrentContractId=id}
const defs=[
 ['additional_driver','Conductor adicional',5,null],['child_seat','Sillita',6,40],['carplay','CarPlay',6,40],['gps','GPS',6,40],['booster','Elevador',5,25],['gloves','Guantes',5,25],['bike_seat','Sillita bici',5,25],['phone_holder','Soporte móvil',5,25]
];
function days(){return Math.max(1,Math.floor(num('rental_days')||1))}
function toIso(v,id=''){const shared=window.LariosDateValidationV2?.iso?.(String(v||'').trim(),id);if(shared)return shared;const s=String(v||'').trim();let m=s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})$/);if(!m)return s;let y=Number(m[3]);if(m[3].length===2){const current=new Date().getFullYear()%100;y=y<=current?2000+y:1900+y}return `${y}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`}
function validIsoDate(v){const m=String(v||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!m)return false;const y=Number(m[1]),mo=Number(m[2]),d=Number(m[3]),date=new Date(Date.UTC(y,mo-1,d));return date.getUTCFullYear()===y&&date.getUTCMonth()===mo-1&&date.getUTCDate()===d}
function validateTypedDates(){
 const fields=[['customer_birth_date','fecha de nacimiento del cliente'],['license_issue','fecha de expedición del permiso'],['license_expiry','fecha de caducidad del permiso'],['additional_birth_date','fecha de nacimiento del conductor adicional'],['additional_license_issue','fecha de expedición del conductor adicional'],['additional_license_expiry','fecha de caducidad del conductor adicional']];
 for(const [id,label] of fields){const raw=val(id);if(!raw)continue;const iso=toIso(raw,id);if(!validIsoDate(iso)){const el=$(id);if(el){el.focus();el.style.borderColor='#dc2626'}alert('Revisa la '+label+'. Debe estar completa en formato dd/mm/aaaa.');return false}if($(id))$(id).value=iso.split('-').reverse().join('/')}
 return true
}
function markRequired(id){
 const el=$(id);if(!el)return null;
 el.classList.add('lrRequiredError');el.dataset.lrRequiredError='1';el.setAttribute('aria-invalid','true');
 const wrap=el.closest('.lrConsentLine')||el.closest('label');if(wrap)wrap.classList.add('lrRequiredError');
 let style=$('lrRequiredFieldStyle');if(!style){style=document.createElement('style');style.id='lrRequiredFieldStyle';style.textContent='.lrRequiredError{outline:2px solid #dc2626!important;outline-offset:2px!important;background:#fef2f2!important;border-radius:8px}.lrConsentLine.lrRequiredError{padding:8px!important;color:#991b1b!important}';document.head.appendChild(style)}
 el.scrollIntoView?.({behavior:'auto',block:'center'});setTimeout(()=>el.focus?.({preventScroll:true}),50);
 return el
}
if(!document.documentElement.dataset.lrRequiredClear){document.documentElement.dataset.lrRequiredClear='1';['input','change'].forEach(type=>document.addEventListener(type,event=>{const el=event.target;if(!el?.dataset?.lrRequiredError)return;el.classList.remove('lrRequiredError');delete el.dataset.lrRequiredError;el.removeAttribute('aria-invalid');const wrap=el.closest('.lrConsentLine')||el.closest('label');wrap?.classList.remove('lrRequiredError')},true))}
function captureSignature(){
 const canvas=$('signatureCanvas');
 if(!canvas||!canvas.width||!canvas.height)return null;
 const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
 let ink=0;
 // Inspect pixels, not a cached "signed" flag: clearing or accepting an empty
 // fullscreen signature must not leave the contract eligible for generation.
 for(let i=0;i<pixels.length;i+=4){
  if(pixels[i+3]>16&&pixels[i]+pixels[i+1]+pixels[i+2]<720&&++ink>=8)return canvas.toDataURL('image/png');
 }
 return null;
}
function cardValue(){const saved=window.LariosSafeCardPersistence?.read?.(currentContractId());if(saved?.masked&&/^\d{4}$/.test(String(saved.last4||'')))return '•••• '+saved.last4;return saved?.card||val('card_number')}
function hasVerifiedStripeCard(){const saved=window.LariosSafeCardPersistence?.read?.(currentContractId()),last4=String(saved?.last4||window.LariosCurrentContract?.card_last4||'').replace(/\D/g,'').slice(-4),paid=String(window.LariosCurrentContract?.app_payload?.payment_status||'').toLowerCase()==='paid';return (saved?.masked===true||paid)&&/^\d{4}$/.test(last4)}
function cardExpiryValue(){const saved=window.LariosSafeCardPersistence?.read?.(currentContractId());return saved?.expiry||val('card_expiry')}
function phoneIsValid(raw){const s=String(raw||'').trim(),digits=s.replace(/\D/g,'');if(!s)return false;if(/^00\d+/.test(s)||/^\+\d+/.test(s))return digits.length>=8&&digits.length<=15;return digits.length===9}
function markFuelRequired(){const select=$('fuel_out');if(select)select.style.borderColor='#dc2626';const grid=select?.parentElement?.querySelector('.fuelGrid')||null;if(grid){grid.style.border='2px solid #dc2626';grid.style.borderRadius='8px';grid.style.padding='6px'}return select}
function clearFuelRequired(){const select=$('fuel_out');if(select)select.style.borderColor='';const grid=select?.nextElementSibling?.classList?.contains('fuelGrid')?select.nextElementSibling:null;if(grid){grid.style.border='';grid.style.borderRadius='';grid.style.padding=''}}
function prepareRequiredFields(){
 const helmets=window.LariosHelmetTracking?.problem();if(helmets){alert(helmets);return false}
 const documentField=$('customer_document'),licence=val('driving_license');
 if(documentField&&!val('customer_document')&&licence){documentField.value=licence;documentField.dispatchEvent(new Event('input',{bubbles:true}));documentField.dispatchEvent(new Event('change',{bubbles:true}))}
 if(!chk('terms_accepted')){markRequired('terms_accepted');alert('Debes aceptar los términos y condiciones para generar el contrato. / You must accept the terms and conditions to generate the contract.');return false}
 if(!chk('service_email_notice_acknowledged')){markRequired('service_email_notice_acknowledged');alert('Confirma que has recibido la información sobre los emails del alquiler. / Confirm that you have received the information about rental emails.');return false}
 if(!phoneIsValid(val('customer_phone'))){markRequired('customer_phone');alert('Revisa el teléfono. Sin prefijo solo se permiten teléfonos españoles de 9 dígitos. Si tiene más o menos de 9 dígitos, debe incluir prefijo internacional con + o 00.');return false}
 const group=val('vehicle_group').toUpperCase().replace(/^GRUPO\s+/,'').replace(/[_ ]/g,'-');
 if(['BICICLETA','E-BIKE'].includes(group)){if($('fuel_out')){$('fuel_out').value='';$('fuel_out').dataset.userSelected='0'}clearFuelRequired()}else if(!/^[0-8]\/8$/.test(val('fuel_out'))||$('fuel_out')?.dataset.userSelected!=='1'){markFuelRequired();alert('Debes marcar un nivel de combustible antes de generar el contrato.');return false}else clearFuelRequired();
 if(!val('payment_method')){markRequired('payment_method');alert('Selecciona la forma de pago. Es obligatoria para generar el contrato.');return false}
 if(!chk('cash_without_card')&&!hasVerifiedStripeCard()){
  if(cardValue().replace(/\D/g,'').length<12){markRequired('card_number');alert('Introduce los datos completos de la tarjeta o marca Efectivo sin tarjeta.');return false}
  if(!/^\s*\d{1,2}\/\d{2,4}\s*$/.test(cardExpiryValue())){markRequired('card_expiry');alert('Introduce la caducidad de la tarjeta o marca Efectivo sin tarjeta.');return false}
 }
 return true
}
function disp(v){const m=String(v||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?`${m[3]}/${m[2]}/${m[1]}`:String(v||'')}
function selectedExtras(){const out=[];for(const [k,label,daily,max] of defs){const box=$('v2_'+k)||$('fx_'+k)||$('extra_'+k);if(!box?.checked)continue;const qtyEl=$('v2_'+k+'_qty')||$('fx_'+k+'_qty')||$('extra_'+k+'_qty'),price=$('v2_'+k+'_price')||$('fx_'+k+'_price')||$('extra_'+k+'_price'),qty=Math.max(1,Number(String(qtyEl?.value||1).replace(',','.'))||1),automatic=Math.min(days()*daily,max==null?Infinity:max),unit=price&&String(price.value||'').trim()!==''?(price.dataset.manualPrice==='1'?Number(String(price.value).replace(',','.'))||0:automatic):automatic;out.push({key:k,label,qty,unit,total:qty*unit,daily,max,manual:price?.dataset.manualPrice==='1'})}for(const n of [1,2]){const label=val('v2_custom'+n+'_name')||val('fx_custom'+n+'_name')||val('extra_custom'+n+'_name');if(!label)continue;const qty=Math.max(1,Number(String(val('v2_custom'+n+'_qty')||val('fx_custom'+n+'_qty')||val('extra_custom'+n+'_qty')||1).replace(',','.'))||1),unit=Number(String(val('v2_custom'+n+'_price')||val('fx_custom'+n+'_price')||val('extra_custom'+n+'_price')||0).replace(',','.'))||0;out.push({key:'custom'+n,label,qty,unit,total:qty*unit,daily:0,max:null,manual:true})}return out}
function parking(){const g=val('vehicle_group').toUpperCase();if(['50CC','125CC','BICICLETA','E-BIKE'].includes(g))return 0;return /aeropuerto|airport|easy\s*parking/i.test(val('return_location'))?15:0}
function financials(){const rent=num('rental_price'),insurance=num('insurance_total'),young=chk('young_driver')?num('young_driver_amount'):0,extras=selectedExtras().reduce((s,x)=>s+x.total,0),park=parking(),discount=rent*Math.max(0,num('discount_percent'))/100,total=Math.max(0,rent-discount+insurance+young+extras+park);return{rent,insurance,young,extras,park,discount,total}}
function forceUi(){const f=financials();if(chk('full_insurance')&&$('franchise'))$('franchise').value='0.00';if($('contract_total'))$('contract_total').value=money(f.total);return f}
function paymentDisplayMethod(){const raw=val('payment_method');const stripePaid=/stripe/i.test(raw)||/^(checkout|terminal|tap_to_pay)$/i.test(String(window.LariosCurrentContract?.app_payload?.payment_channel||''));return stripePaid?'Tarjeta / Stripe':raw}
function captureFinancialSnapshot(){const f=forceUi(),selected=selectedExtras();return{...f,selected,rows:rows(selected),days:days(),discountPercent:num('discount_percent'),vatPercent:num('vat_percent')||21,paymentMethod:paymentDisplayMethod(),deposit:num('deposit'),franchise:chk('full_insurance')?0:num('franchise'),fullInsurance:chk('full_insurance'),youngDriver:chk('young_driver')}}
function restoreFinancialSnapshot(s){if(!s)return;if($('rental_price'))$('rental_price').value=money(s.rent);if($('insurance_total'))$('insurance_total').value=money(s.insurance);if($('young_driver_amount'))$('young_driver_amount').value=money(s.young);if($('contract_total'))$('contract_total').value=money(s.total);if($('franchise'))$('franchise').value=money(s.franchise)}
function contractNo(r){const raw=String(r?.contract_number||'').replace(/^LR-/i,'').replace(/\D/g,'');return 'LR-'+raw.padStart(6,'0')}
function payload(status,snapshot){const f=snapshot||captureFinancialSnapshot(),selected=f.selected||selectedExtras();const p={id:currentContractId(),status,customer_name:val('customer_name'),customer_document:val('customer_document'),customer_email:val('customer_email'),customer_phone:val('customer_phone'),customer_nationality:val('customer_nationality'),customer_address:val('customer_address'),...(window.LariosAddress?.payload?.()||{}),customer_birth_date:toIso(val('customer_birth_date')),driving_license:val('driving_license'),license_issued_by:val('license_issued_by'),license_issue:toIso(val('license_issue')),license_expiry:toIso(val('license_expiry')),additional_name:val('additional_name'),additional_driving_license:val('additional_driving_license'),additional_license_issued_by:val('additional_license_issued_by'),additional_birth_date:toIso(val('additional_birth_date')),additional_license_issue:toIso(val('additional_license_issue')),additional_license_expiry:toIso(val('additional_license_expiry')),vehicle_group:val('vehicle_group'),assigned_vehicle_group:val('assigned_vehicle_group'),vehicle_quantity:String(['BICICLETA','E-BIKE'].includes(val('vehicle_group').toUpperCase())?Math.max(1,num('vehicle_quantity')):1),vehicle_plate:val('vehicle_plate'),vehicle_model:val('vehicle_model'),vehicle_color:val('vehicle_color'),fuel_type:val('fuel_type'),fuel_out:val('fuel_out'),fuel_out_selected_at:/^[0-8]\/8$/.test(val('fuel_out'))&&$('fuel_out')?.dataset.userSelected==='1'?new Date().toISOString():null,pickup_date:val('pickup_date'),pickup_time:val('pickup_time'),pickup_location:val('pickup_location'),return_date:val('return_date'),return_time:val('return_time'),return_location:val('return_location'),rental_days:String(f.days||days()),tariff94:chk('tariff94'),tariff_name:$('tariff94')?.dataset.tariffName||'Tarifa Base',tariff_markup_percent:Number($('tariff94')?.dataset.markup||0),rental_price:money(f.rent),full_insurance:f.fullInsurance??chk('full_insurance'),insurance_total:money(f.insurance),young_driver:f.youngDriver??chk('young_driver'),young_driver_amount:money(f.young),discount_percent:money(f.discountPercent??num('discount_percent')),vat_percent:String(f.vatPercent||21),total:money(f.total),deposit:money(f.deposit??num('deposit')),payment_method:f.paymentMethod||val('payment_method'),franchise:money(f.franchise??(chk('full_insurance')?0:num('franchise'))),terms_accepted:chk('terms_accepted'),terms_accepted_at:chk('terms_accepted')?(window.LariosClientTablet?.acceptedAt?.()||window.LariosCurrentContract?.terms_accepted_at||new Date().toISOString()):null,service_email_notice_acknowledged:chk('service_email_notice_acknowledged'),billing_notes:val('billing_notes'),accessories_notes:selected.map(x=>`${x.label} x${x.qty}`).join(', '),extras_detail:selected,extras_total:money(selected.reduce((s,x)=>s+Number(x.total||0),0)),card_number:cardValue(),card_expiry:cardExpiryValue(),cash_without_card:chk('cash_without_card'),agency:val('agency')};return window.LariosHelmetTracking?.withFields(p)||p;}
function responseError(text,fallback){try{const d=JSON.parse(text);return d.message||d.error||d.details||fallback}catch(_){return text||fallback}}
async function rpc(p){const r=await fetch(cfg.supabaseUrl+'/rest/v1/rpc/app_save_contract',{method:'POST',headers:{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({p_payload:p})});if(!r.ok)throw new Error(responseError(await r.text(),'No se pudo guardar el contrato'));return r.json()}
async function rpcCall(name,args){const r=await fetch(cfg.supabaseUrl+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args)});if(!r.ok)throw new Error(await r.text());return r.json()}
// final-authority reloads this module: keep warm resources across both installations.
const pdfResources=window.LariosPdfResourcesV1||(window.LariosPdfResourcesV1={library:null,template:null});
const pdfFonts=pdfResources.fonts||(pdfResources.fonts=new Map());
function injectPdfScript(src,ready,label){if(ready())return Promise.resolve();return new Promise((ok,no)=>{const existing=[...document.scripts].find(s=>(s.src||'').includes(src));if(existing){existing.addEventListener('load',ok,{once:true});existing.addEventListener('error',()=>no(new Error('No se pudo cargar '+label)),{once:true});return}const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>no(new Error('No se pudo cargar '+label));document.head.appendChild(s)})}
function loadPdfLib(){if(pdfResources.library)return pdfResources.library;pdfResources.library=(async()=>{await Promise.all([injectPdfScript('vendor/pdf-lib.min.js',()=>!!window.PDFLib,'PDF-lib'),injectPdfScript('vendor/fontkit.umd.min.js',()=>!!window.fontkit,'el soporte de fuentes Unicode')])})().catch(e=>{pdfResources.library=null;throw e});return pdfResources.library}
function loadTemplateBytes(){if(pdfResources.template)return pdfResources.template;pdfResources.template=fetch(new URL('assets/contrato-larios-optimizado.pdf',location.href).href,{cache:'force-cache'}).then(r=>{if(!r.ok)throw new Error('No se pudo cargar la plantilla oficial');return r.arrayBuffer()}).catch(e=>{pdfResources.template=null;throw e});return pdfResources.template}
function revealPdfEncodingField(error){const m=String(error?.message||error||'').match(/0x([0-9a-f]{4,6})/i);if(!m)return;const cp=parseInt(m[1],16),char=String.fromCodePoint(cp),form=$('reservationForm'),fields=[...(form?.querySelectorAll('input,textarea,select')||[])],target=fields.find(e=>String(e.value||'').includes(char));if(!target)return;target.style.border='2px solid #dc2626';target.style.backgroundColor='#fef2f2';target.style.boxShadow='0 0 0 3px rgba(220,38,38,.18)';target.setAttribute('aria-invalid','true');target.scrollIntoView?.({block:'center',behavior:'smooth'});setTimeout(()=>{try{target.focus({preventScroll:true})}catch(_){target.focus()}},180)}
function preserveTermsViewport(){if(window.__lrTermsViewportV1)return;window.__lrTermsViewportV1=true;let top=null;const isTerms=e=>e?.id==='terms_accepted'||e?.closest?.('label')?.querySelector?.('#terms_accepted');document.addEventListener('pointerdown',e=>{if(isTerms(e.target))top=window.scrollY},true);document.addEventListener('change',e=>{if(!isTerms(e.target))return;const restore=top??window.scrollY;requestAnimationFrame(()=>{window.scrollTo({top:restore,behavior:'instant'});setTimeout(()=>window.scrollTo({top:restore,behavior:'instant'}),80);setTimeout(()=>{top=null},180)})},true)}
function fit(page,font,x,y,w,size,text,center=true){if(text===undefined||text===null||String(text)==='')return;let t=String(text),s=size;while(font.widthOfTextAtSize(t,s)>w&&s>5)s-=.25;const tw=font.widthOfTextAtSize(t,s);page.drawText(t,{x:center?x+(w-tw)/2:x,y,size:s,font,color:PDFLib.rgb(.03,.03,.03)})}
function rows(items){const all=items||selectedExtras(),driver=all.find(x=>x.key==='additional_driver'),others=all.filter(x=>x.key!=='additional_driver'),out=[];if(driver)out.push(driver);if(others.length===1)out.push(others[0]);else if(others.length>1)out.push({label:others.map(x=>x.label).join(' + '),qty:'',unit:'',total:others.reduce((s,x)=>s+x.total,0)});if(!driver){out.length=0;if(all.length===1)out.push(all[0]);else if(all.length>1){out.push(all[0]);const rest=all.slice(1);if(rest.length===1)out.push(rest[0]);else if(rest.length>1)out.push({label:rest.map(x=>x.label).join(' + '),qty:'',unit:'',total:rest.reduce((s,x)=>s+x.total,0)})}}return out.slice(0,2)}
function contractAddress(record){const p=record?.app_payload?.customer_address_parts||record?.customer_address_parts||{};const clean=v=>String(v??'').trim();const first=clean(document.getElementById('customer_address_line')?.value)||clean(p.street_number)||[p.street,p.number].map(clean).filter(Boolean).join(' ');const second=clean(document.getElementById('customer_address_city_postal')?.value)||clean(p.city_postal)||[p.city,p.postal_code].map(clean).filter(Boolean).join(' ');return [first,second].filter(Boolean).join(', ')||clean(document.getElementById('customer_address')?.value)||clean(record?.app_payload?.customer_address)}
function loadFontBytes(weight){
 if(!pdfFonts.has(weight)){
  const url=new URL('assets/NotoSans-'+weight+'.ttf',location.href);url.searchParams.set('v','20261112-font-fix');
  const promise=fetch(url.href,{cache:'force-cache'}).then(r=>{if(!r.ok)throw new Error('No se pudo cargar la fuente de caracteres Unicode del contrato');return r.arrayBuffer()}).catch(error=>{pdfFonts.delete(weight);throw error});
  pdfFonts.set(weight,promise);
 }
 return pdfFonts.get(weight);
}
function warmPdfResources(){return Promise.all([loadPdfLib(),loadTemplateBytes(),loadFontBytes('400'),loadFontBytes('700')])}
async function buildPdf(record,snapshot,signature,before,issued){const [,template,regularBytes,boldBytes]=await warmPdfResources();const doc=await PDFLib.PDFDocument.load(template.slice(0));doc.registerFontkit(window.fontkit);const p=doc.getPage(0),[font,bold]=await Promise.all([doc.embedFont(regularBytes.slice(0),{subset:true}),doc.embedFont(boldBytes.slice(0),{subset:true})]),f=snapshot||captureFinancialSnapshot();
fit(p,font,72,708,195,7.2,cardValue(),false);fit(p,font,286,703,34,7.2,cardExpiryValue(),true);
fit(p,font,72,680,280,8,val('customer_name'),false);fit(p,font,92,660,92,7.4,val('driving_license'),false);fit(p,font,252,660,58,7.4,disp(val('license_issue')),true);fit(p,font,92,638,92,7.4,val('license_issued_by'),false);fit(p,font,252,638,58,7.4,disp(val('license_expiry')),true);fit(p,font,92,616,92,7.4,val('customer_nationality'),false);fit(p,font,252,616,58,7.4,disp(val('customer_birth_date')),true);fit(p,font,92,596,92,7.4,val('customer_document'),false);fit(p,font,74,562,218,7,contractAddress(record),false);fit(p,font,94,544,90,7,val('customer_phone'),false);fit(p,font,74,522,158,7,val('customer_email'),false);
fit(p,font,96,483,112,7.0,val('additional_name'),true);fit(p,font,252,483,64,7.0,disp(val('additional_birth_date')),true);fit(p,font,96,460,112,7.0,val('additional_driving_license'),true);fit(p,font,252,460,64,7.0,disp(val('additional_license_issue')),true);fit(p,font,96,437,112,7.0,val('additional_license_issued_by'),true);fit(p,font,252,437,64,7.0,disp(val('additional_license_expiry')),true);
fit(p,font,355,703,88,7.4,val('vehicle_model'),false);fit(p,font,355,683,70,7.4,val('vehicle_plate'),false);fit(p,font,481,678,42,7.4,val('vehicle_color'),true);fit(p,font,347,634,68,7.2,disp(val('pickup_date')),true);fit(p,font,498,634,46,7.2,val('pickup_time'),true);fit(p,font,347,612,98,7,val('pickup_location'),false);fit(p,font,500,610,44,6.8,val('fuel_out'),true);fit(p,font,382,590,88,7,val('agency')||String(record?.app_payload?.agency||''),false);fit(p,font,347,548,68,7.2,disp(val('return_date')),true);fit(p,font,498,548,46,7.2,val('return_time'),true);fit(p,font,347,531,98,7,val('return_location'),false);fit(p,font,360,500,104,6.6,(f.selected||selectedExtras()).map(x=>x.label).join(', '),false);
fit(p,font,400,461,29,5.9,String(f.days||days()),true);fit(p,font,504,461,42,6,money(f.rent),true);
fit(p,font,400,436,29,5.9,f.fullInsurance?'SI':'NO',true);fit(p,font,504,436,42,6,money(f.insurance),true);
fit(p,font,400,414,29,5.9,f.youngDriver?'SI':'NO',true);fit(p,font,504,414,42,6,money(f.young),true);
const rr=f.rows||rows(f.selected),ys=[392,370];rr.forEach((x,i)=>{const y=ys[i];fit(p,font,336,y,61,5.6,x.label,true);fit(p,font,400,y,29,5.7,x.qty,true);fit(p,font,438,y,55,5.7,x.unit===''?'':money(x.unit),true);fit(p,font,504,y,42,5.7,money(x.total),true)});
fit(p,font,400,348,29,5.7,f.discountPercent?money(f.discountPercent)+'%':'',true);fit(p,font,400,326,29,5.7,money(f.vatPercent||21)+'%',true);
fit(p,bold,504,306,42,6.6,money(f.total),true);fit(p,bold,504,252,42,6.6,money(f.total),true);fit(p,bold,504,230,42,6.6,money(f.total),true);
fit(p,font,350,204,68,6.8,f.paymentMethod,true);fit(p,font,382,190,68,7.5,money(f.deposit),true);fit(p,font,498,190,48,7.5,money(f.franchise),true);
p.drawRectangle({x:476,y:698,width:80,height:20,color:PDFLib.rgb(1,1,1)});fit(p,bold,479,704,76,9.2,contractNo(record),true);
const fuelKind=String(val('fuel_type')||'').trim().toUpperCase();if(fuelKind.includes('GASOL'))p.drawText('X',{x:323,y:667,size:12,font:bold});if(fuelKind.includes('DIESEL'))p.drawText('X',{x:482,y:667,size:12,font:bold});
if(!signature)throw new Error('Falta la firma del arrendatario.');
try{const img=await doc.embedPng(signature);p.drawImage(img,{x:462,y:41,width:84,height:51})}catch(_){throw new Error('No se pudo incluir la firma en el PDF. Vuelve a firmar e inténtalo de nuevo.')}
const annex=window.LariosVehicleCornerPhotos;
if(record.pdf_path||before?.pdf_path){
 // Never replace an issued PDF when its historical annex cannot be checked.
 if(!issued||!annex)throw new Error('No se pudo comprobar el PDF emitido. Vuelve a abrir la reserva antes de regenerarlo.');
 await annex.appendToPdf(doc,font,bold,record,before,PDFLib,issued);
}else try{await annex?.appendToPdf(doc,font,bold,record,before,PDFLib)}catch(_){/* New-contract photos remain optional. */}
const bytes=await doc.save();return{blob:new Blob([bytes],{type:'application/pdf'}),name:contractNo(record)+'.pdf'}
}
async function store(record,blob){const path=record.id+'/'+contractNo(record)+'.pdf';const r=await fetch(cfg.supabaseUrl+'/storage/v1/object/contracts/'+path,{method:'POST',headers:{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':'application/pdf','x-upsert':'true'},body:blob});if(!r.ok)throw new Error('No se pudo guardar el PDF: '+await r.text());const linked=await rpcCall('app_set_contract_artifacts',{p_contract_id:record.id,p_pdf_path:path});if(!linked||linked.pdf_path!==path)throw new Error('El PDF se subió, pero Supabase no confirmó su vínculo a esta reserva. No se ha confirmado ni enviado el contrato.');return path}
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000)}
async function mail(record){const body=JSON.stringify({contract_id:record.id});const r=await fetch(cfg.supabaseUrl+'/functions/v1/send-contract',{method:'POST',headers:{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body,keepalive:true});const data=await r.json();if(!r.ok||data.ok===false)throw new Error(data.error||`Error correo ${r.status}`);if(data.sent!==true&&data.ok!==true)throw new Error('El servicio de correo no confirmó el envío')}
function progressNotice(message,error=false){const box=document.createElement('div');box.setAttribute('role',error?'alert':'status');box.style.cssText='position:fixed;bottom:calc(18px + env(safe-area-inset-bottom));left:16px;right:16px;z-index:100000;padding:14px 38px 14px 16px;border-radius:10px;background:'+(error?'#991b1b':'#12665f')+';color:white;box-shadow:0 3px 16px #0003;font:14px system-ui;';box.textContent=message;const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Cerrar aviso');close.style.cssText='position:absolute;right:8px;top:6px;background:none;border:0;color:white;font-size:24px;';close.onclick=()=>box.remove();box.appendChild(close);document.body.appendChild(box);if(!error)setTimeout(()=>box.remove(),8000);return box}
let generating=false;
async function finalize(){
 if(generating)return;
 const id=currentContractId();if(!id)return alert('No se ha podido identificar la reserva abierta. Vuelve a la agenda y ábrela de nuevo.');
 setContractId(id);if(!validateTypedDates()||!prepareRequiredFields())return;
 const snapshot=captureFinancialSnapshot();if(!snapshot.rent&&!snapshot.insurance&&!snapshot.young&&!snapshot.extras&&!snapshot.park)return alert('La liquidación está a 0. Revisa el grupo, la tarifa y los importes antes de generar el contrato.');
 if(window.LariosBusinessRules?.validateBeforeGenerate&&!window.LariosBusinessRules.validateBeforeGenerate())return;
 let signature;try{signature=captureSignature()}catch(_){return alert('No se pudo comprobar la firma. Vuelve a firmar antes de generar el contrato.')}
 if(!signature){const canvas=$('signatureCanvas');canvas?.scrollIntoView?.({block:'center',behavior:'smooth'});if(canvas)canvas.style.border='2px solid #dc2626';return alert('Falta la firma del arrendatario. Firma y pulsa Aceptar firma antes de generar el contrato.')}
 if($('signatureCanvas'))$('signatureCanvas').style.border='';
 restoreFinancialSnapshot(snapshot);
 const before=window.LariosCurrentContract?.id===id?window.LariosCurrentContract:null;
 const savedPayload=payload('draft',snapshot),hasEmail=!!savedPayload.customer_email;
 const b=[...document.querySelectorAll('button')].find(x=>/Generar contrato/i.test(x.textContent||'')),old=b?.textContent;
 generating=true;if(b){b.disabled=true;b.textContent='Guardando datos…'}
 const timing={},started=performance.now();let phase=started;
 const measured=name=>{const now=performance.now();timing[name]=Math.round(now-phase);phase=now};
 try{
  // Fetch only static assets while the server saves the draft; all writes remain ordered.
  void warmPdfResources().catch(()=>{});
  let issued;
  if(before?.pdf_path){
   if(!window.LariosVehicleCornerPhotos?.readIssuedAnnex)throw new Error('No se pudo comprobar el PDF emitido. Recarga la aplicación y vuelve a intentarlo.');
   if(b)b.textContent='Comprobando PDF anterior…';
   await loadPdfLib();
   issued=await window.LariosVehicleCornerPhotos.readIssuedAnnex(id,before.pdf_path,PDFLib);
   if(b)b.textContent='Guardando datos…';
  }
  const draft=await rpc(savedPayload);if(String(draft?.status||'')!=='draft')throw new Error('No se guardó el contrato como borrador. No se generó ni se envió ningún PDF. Vuelve a abrir la reserva y prueba de nuevo.');setContractId(draft.id||id);measured('saveDataMs');
  if(b)b.textContent='Creando PDF…';const pdf=await buildPdf(draft,snapshot,signature,before,issued);measured('buildPdfMs');
  if(b)b.textContent='Guardando PDF…';await store(draft,pdf.blob);measured('uploadAndLinkMs');
  await rpc({...savedPayload,id:draft.id||id,status:'confirmed'});measured('confirmMs');
  try{await rpcCall('app_set_contract_generator',{p_contract_id:draft.id||id})}catch(generatorError){console.warn('No se pudo registrar el usuario generador',generatorError)}measured('generatorAuditMs');
  window.LariosSafeCardPersistence?.clear?.(draft.id||id);
  const label=contractNo(draft);
  // Confirmation already enqueues email on the server. Start the idempotent fallback
  // before opening the PDF, but never make preview/download wait for Gmail.
  if(hasEmail){const emailStarted=performance.now();void mail(draft).then(()=>{
    timing.emailMs=Math.round(performance.now()-emailStarted);
    progressNotice(label+': correo enviado.');
  }).catch(e=>{
    timing.emailMs=Math.round(performance.now()-emailStarted);
    progressNotice(label+': contrato guardado. Correo sin confirmar; revisa el envío antes de reintentarlo. '+(e?.message||String(e)),true);
  })}
  timing.totalMs=Math.round(performance.now()-started);timing.pdfBytes=pdf.blob.size;
  if(window.LariosPdfAuthorityV3)window.LariosPdfAuthorityV3.lastTimings=timing;
  try{window.LariosReservations?.close?.()}catch(_){}
  setTimeout(()=>{try{typeof changeAgendaDate==='function'&&changeAgendaDate()}catch(_){}},120);
  progressNotice(label+': contrato generado y disponible en la aplicación. '+(hasEmail?'Envío del correo en curso.':'Sin email de cliente.'));
  download(pdf.blob,pdf.name);
 }catch(e){revealPdfEncodingField(e);alert('No se pudo generar el contrato: '+(e?.message||String(e)))}
 finally{generating=false;if(b){b.disabled=false;b.textContent=old}}
}
function applyVehicleFields(){const reservation=document.getElementById('reservation');if(reservation)reservation.style.display='';const g=String(document.getElementById('vehicle_group')?.value||'').toUpperCase().replace(/[\\s-]/g,'');if(!g)return;const bike=['BICICLETA','EBIKE'].includes(g),moto=['50CC','125CC'].includes(g);const allowed=bike?['phone_holder','bike_seat']:moto?['additional_driver','gloves','phone_holder']:['additional_driver','child_seat','carplay','gps','booster'];document.querySelectorAll('.extrasTable input[id^="v2_"]').forEach(e=>{const m=e.id.match(/^v2_(additional_driver|child_seat|carplay|gps|booster|gloves|bike_seat|phone_holder)(?:_|$)/);if(!m)return;const key=m[1],first=e.closest('label')||e,row=[first];let n=first;for(let i=0;i<3;i++){n=n.nextElementSibling;if(n)row.push(n)}const show=allowed.includes(key);row.forEach(x=>x.style.display=show?'':'none')});for(let n=1;n<=2;n++)['name','qty','price'].forEach(k=>{const e=document.getElementById('v2_custom'+n+'_'+k);if(e)e.style.display=bike||moto?'none':''});const field=(id,show)=>{const e=document.getElementById(id);if(!e)return;const w=e.closest('label')||e.closest('.formField,.field,.form-group')||e.parentElement;if(w)w.style.display=show?'':'none'};const renter=['customer_birth_date','driving_license','license_issued_by','license_issue','license_expiry','customer_address'];renter.forEach(id=>field(id,!bike));['additional_name','additional_driving_license','additional_birth_date','additional_license_issue','additional_license_expiry','additional_license_issued_by'].forEach(id=>field(id,!bike));field('full_insurance',!bike&&!moto);field('franchise',!bike&&!moto);document.querySelectorAll('canvas[id*="damage"],#damageCanvas,[data-damage],.damageDiagram,.vehicleDamage').forEach(e=>{let w=e.matches('.damageDiagram,.vehicleDamage')?e:e.closest('fieldset,.damageDiagram,.vehicleDamage,[data-damage-section],.damage-card');if(!w)w=e.parentElement;if(w&&w!==reservation&&w.id!=='reservationForm')w.style.display=bike?'none':''});const label=[...document.querySelectorAll('label,div,p,h2,h3,h4')].find(e=>e.children.length<2&&/seguro completo/i.test(e.textContent||''));if(label){const w=label.closest('.insuranceCard,.insurance-option,.insuranceOption,.card')||label.parentElement;if(w)w.style.display=(bike||moto)?'none':''}}function installVehicleFieldFilters(){const run=()=>applyVehicleFields();document.addEventListener('change',e=>{if(e.target?.id==='vehicle_group')setTimeout(run,100)});document.addEventListener('larios:reservation-opened',()=>setTimeout(run,300));const target=document.getElementById('reservation');if(target)new MutationObserver(run).observe(target,{childList:true,subtree:true});setInterval(()=>{if(target&&!target.classList.contains('hidden'))run()},1200);setTimeout(run,600)};
function vehicleStep(id){return document.getElementById(id)?.closest('.contractStep')||null}
function setVehicleFieldVisible(id,show){
 const e=document.getElementById(id);if(!e)return;
 // Bare inputs are direct children of .formGrid. Never hide that shared grid.
 let w=e.closest('label,.formField,.field,.form-group');
 if(!w||w.classList.contains('formGrid')||w.id==='reservationForm')w=e;
 w.style.display=show?'':'none';
}
function applyVehicleFields(){
 const reservation=document.getElementById('reservation');if(reservation)reservation.style.display='';
 const g=String(document.getElementById('vehicle_group')?.value||'').toUpperCase().replace(/[\s-]/g,'');if(!g)return;
 const bike=['BICICLETA','EBIKE'].includes(g),moto=['50CC','125CC'].includes(g),simpleVehicle=bike||moto;
 const allowed=bike?['phone_holder','bike_seat']:moto?['additional_driver','gloves','phone_holder']:['additional_driver','child_seat','carplay','gps','booster'];
 document.querySelectorAll('.extrasTable input[id^="v2_"]').forEach(e=>{const m=e.id.match(/^v2_(additional_driver|child_seat|carplay|gps|booster|gloves|bike_seat|phone_holder)(?:_|$)/);if(!m)return;const key=m[1],first=e.closest('label')||e,row=[first];let n=first;for(let i=0;i<3;i++){n=n.nextElementSibling;if(n)row.push(n)}const show=allowed.includes(key);row.forEach(x=>{if(x)x.style.display=show?'':'none'})});
 for(let n=1;n<=2;n++)['name','qty','price'].forEach(k=>{const e=document.getElementById('v2_custom'+n+'_'+k);if(e)e.style.display=simpleVehicle?'none':''});

 // Bicycles only need these five renter fields.
 ['customer_name','customer_document','customer_email','customer_phone','customer_nationality'].forEach(id=>setVehicleFieldVisible(id,true));
 ['customer_birth_date','driving_license','license_issued_by','license_issue','license_expiry','customer_address'].forEach(id=>setVehicleFieldVisible(id,!bike));
 const address=document.getElementById('lrCustomerAddress');if(address)address.style.display=bike?'none':'';
 const renterStep=vehicleStep('customer_name'),renterScanner=renterStep?.querySelector('.scanBar');if(renterScanner)renterScanner.style.display=bike?'none':'';
 const additionalStep=vehicleStep('additional_name');if(additionalStep)additionalStep.style.display=bike?'none':'';
 const additionalCollapse=document.getElementById('lrCollapse_driver');if(additionalCollapse)additionalCollapse.style.display=bike?'none':'';
 ['additional_name','additional_driving_license','additional_birth_date','additional_license_issue','additional_license_expiry','additional_license_issued_by'].forEach(id=>setVehicleFieldVisible(id,!bike));

 // Bicycles and scooters use standard insurance only.
 setVehicleFieldVisible('full_insurance',!simpleVehicle);setVehicleFieldVisible('insurance_total',!simpleVehicle);setVehicleFieldVisible('franchise',!simpleVehicle);
 const fullCard=document.getElementById('insuranceFull');if(fullCard)fullCard.style.display=simpleVehicle?'none':'';
 const fullBox=document.getElementById('full_insurance'),insuranceAmount=document.getElementById('insurance_total');
 if(simpleVehicle&&fullBox?.checked){fullBox.checked=false;fullBox.dispatchEvent(new Event('change',{bubbles:true}))}
 if(simpleVehicle&&insuranceAmount&&Number(String(insuranceAmount.value||'0').replace(',','.'))!==0)insuranceAmount.value='0.00';

 document.querySelectorAll('canvas[id*="damage"],#damageCanvas,[data-damage],.damageDiagram,.vehicleDamage').forEach(e=>{let w=e.matches('.damageDiagram,.vehicleDamage')?e:e.closest('fieldset,.damageDiagram,.vehicleDamage,[data-damage-section],.damage-card');if(!w)w=e.parentElement;if(w&&w!==reservation&&w.id!=='reservationForm')w.style.display=bike?'none':''});
}
function installVehicleFieldFilters(){
 let scheduled=false;const run=()=>{if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;applyVehicleFields()})};
 document.addEventListener('change',e=>{if(e.target?.id==='vehicle_group')run()});
 document.addEventListener('larios:reservation-opened',()=>{run();setTimeout(run,250);setTimeout(run,700)});
 const target=document.getElementById('reservation');if(target)new MutationObserver(records=>{if(records.some(r=>r.addedNodes.length))run()}).observe(target,{childList:true,subtree:true});
 setTimeout(run,300);
}
function install(){if(!window.LariosReservations)return;preserveTermsViewport();installVehicleFieldFilters();loadPdfLib().catch(()=>{});loadTemplateBytes().catch(()=>{});setContractId(window.LariosCurrentContractId||editingId);const currentSave=LariosReservations.save,desc=Object.getOwnPropertyDescriptor(LariosReservations,'save');let authoritativeSave=currentSave;if(!(desc&&desc.writable===false&&!desc.set)){const oldSave=currentSave.bind(LariosReservations);authoritativeSave=function(status){if(status==='confirmed')return finalize();return oldSave(status)};authoritativeSave.__lrPdfAuthority=true;LariosReservations.save=authoritativeSave}else if(currentSave?.__lrPdfAuthority!==true){console.warn('PDF authority: save está bloqueado por stability lock; se conserva el manejador existente.')}document.addEventListener('larios:reservation-opened',e=>{setContractId(e.detail?.id||'');if(e.detail?.id)void warmPdfResources().catch(()=>{})});window.LariosStripeBridge={saveDraft:()=>rpc(payload('draft')),currentPayload:()=>payload('draft'),payload:()=>payload('draft'),contractId:()=>currentContractId()};window.LariosPdfAuthorityV3={finalize,currentContractId,captureFinancialSnapshot,prepareRequiredFields,saveHandler:authoritativeSave};console.log('PDF authority v3 installed')}
(function waitForInstall(attempt=0){if(window.LariosReservations){install();return}if(attempt<120)setTimeout(()=>waitForInstall(attempt+1),100);else console.error('PDF authority: LariosReservations no apareció tras 12 segundos')})();
})();

