(function(){
'use strict';
const $=id=>document.getElementById(id);
let pricing=null, loading=null, boundRental=null;
const nonCars=['50CC','125CC','BICICLETA','E-BIKE'];
const money=n=>Number(n||0).toFixed(2);
const n=id=>Number(String($(id)?.value||'0').replace(',','.'))||0;
const v=id=>String($(id)?.value||'').trim();
const checked=id=>!!$(id)?.checked;
// Printed Christmas 2026/27 tariff. The same 96 values are validated in the
// database; use the printed extra-day amount, not a decimal multiplier.
const christmas94=Object.freeze({
 A:[94,169,239,301,353,395,428,56], B:[104,187,265,333,390,437,473,62],
 C:[119,214,303,381,446,499,541,71], D:[138,248,352,442,518,579,628,83],
 F:[164,295,418,525,615,689,746,98], G:[224,375,507,637,746,836,905,119],
 H:[260,492,705,860,1000,1138,1262,175], I:[239,430,609,765,896,1004,1087,143],
 J:[175,315,446,560,656,735,796,105], K:[210,350,478,595,698,785,850,112],
 L:[252,477,684,834,970,1104,1224,170], Q:[322,574,815,1032,1212,1386,1542,218]
});
const holidayStart='2026-12-24',holidayEnd='2027-01-04';
function holidayRate(group,days){
 const table=christmas94[String(group||'').trim().toUpperCase().replace(/^GRUPO\s+/,'')];
 if(!table)return null;days=Math.max(1,Math.floor(Number(days)||1));
 return days<=7?table[days-1]:table[6]+(days-7)*table[7];
}
const truth=x=>x===true||String(x).toLowerCase()==='true'||String(x)==='1';
function recordData(record){return {...(record?.app_payload||{}),...(record||{})}}
function protectedTariff(record){
 const r=recordData(record),source=String(r.source||'').toLowerCase(),priceSource=String(r.price_source||'').toLowerCase();
 // Do not retroactively change old agreed bookings on merely opening them.
 const bookedBeforeRule=Date.parse(r.created_at||'')<Date.parse('2026-12-23T13:26:00Z')&&Number(r.rental_price||r.rental_total||r.total)>0&&!r.hotel_christmas_94&&!truth(r.tariff94);
 return bookedBeforeRule||!!(r.status&&r.status!=='draft')||truth(r.renthub_created_from_web)||['renthub_web_email','renthub_website','web_booking'].includes(source)||
  ['paid','pagado'].includes(String(r.payment_status||'').toLowerCase())||truth(r.rental_price_manual)||
  !!r.verified_quote_discounted_price||/^group_[a-z]_tariff$/.test(priceSource)||
  (priceSource==='explicit'&&!r.hotel_christmas_94);
}
function holidayDate(record,pickup){
 const r=recordData(record);
 const original=String(r.pickup_date||r.delivery_date||'').slice(0,10);
 return truth(r.count_from_rule)&&/^\d{4}-\d{2}-\d{2}$/.test(String(r.pricing_start_date||''))&&(!original||pickup===original)?r.pricing_start_date:pickup;
}
function holidayWindow(date){return /^\d{4}-\d{2}-\d{2}$/.test(date)&&date>=holidayStart&&date<=holidayEnd}
function holidaySelection(record,group,date,eligible){
 if(protectedTariff(record))return null;
 return holidayWindow(holidayDate(record,date))&&holidayRate(group,1)!==null&&eligible===true;
}
// Partner membership remains in the authenticated database, never in the
// public web bundle. Ignore outdated lookups if the editor changed meanwhile.
const holidayPartners=new Map(),holidayPending=new Map();
let holidayEditor={id:null,record:null,manual:false,auto:false,priceTouched:false,pricingChanged:false,lastKey:''};
function getPartner(agency){
 const key=String(agency||'PARTICULAR').trim().toUpperCase()||'PARTICULAR';
 if(key==='PARTICULAR')return Promise.resolve(true);
 if(holidayPartners.has(key))return Promise.resolve(holidayPartners.get(key));
 if(!holidayPending.has(key)){
  const request=fetch(cfg.supabaseUrl+'/rest/v1/rpc/app_christmas_94_partner',{method:'POST',headers:headers(),body:JSON.stringify({p_agency:key})})
   .then(async r=>{if(!r.ok)throw Error('No se pudo comprobar la tarifa del colaborador');const value=await r.json();if(typeof value!=='boolean')throw Error('Respuesta de tarifa no válida');holidayPartners.set(key,value);return value})
   .finally(()=>holidayPending.delete(key));
  holidayPending.set(key,request);
 }
 return holidayPending.get(key);
}
function currentHolidayKey(){return [String(window.LariosCurrentContractId||''),v('pickup_date'),groupCode(),v('agency')||'PARTICULAR'].join('|')}
function applyHolidayDefault(){
 const box=$('tariff94'),rp=$('rental_price'),section=$('reservation');
 if(!box||!rp||!section||section.classList.contains('hidden'))return false;
 const record=window.LariosCurrentContract||holidayEditor.record||{},data=recordData(record),id=String(window.LariosCurrentContractId||data.id||'');
 if(id!==holidayEditor.id){holidayEditor={id,record,manual:false,auto:false,priceTouched:false,pricingChanged:false,lastKey:''}}
 const state=holidayEditor,key=currentHolidayKey(),date=holidayDate(record,v('pickup_date')),group=groupCode();
 // A stored or deliberately agreed price is authoritative on opening, not
 // an automatic price proposal. Never change its tariff or clear its flags.
 if(protectedTariff(record)||state.manual||state.priceTouched)return true;
 const inWindow=holidayWindow(date)&&holidayRate(group,1)!==null;
 if(!inWindow&&!state.auto)return false;
 const finish=eligible=>{
  if(state!==holidayEditor||key!==currentHolidayKey()||state.manual||state.priceTouched||protectedTariff(window.LariosCurrentContract||record))return;
  const next=holidaySelection(record,group,v('pickup_date'),eligible)===true;
  // Respect a stored manual selection for excluded partners; only clear a
  // checkbox that this editor itself previously auto-selected.
  if(!next&&!state.auto&&box.checked)return;
  if(!next&&!state.auto){state.lastKey=key;return}
  const changed=state.lastKey!==key||box.checked!==next||box.dataset.tariffName!==(next?'Tarifa Navidad 94':'Tarifa Base');
  if(!changed)return;
  box.dataset.tariffApplying='1';box.checked=next;
  delete box.dataset.tariffManual;
  box.dataset.tariffName=next?'Tarifa Navidad 94':'Tarifa Base';
  box.dataset.markup=next?'20':'0';
  delete box.dataset.tariffApplying;
  state.auto=next;state.lastKey=key;
  Object.assign(rp.dataset,{manualPrice:'0',editingPrice:'0',priceReady:'1'});
  if(next)rp.value=money(holidayRate(group,n('rental_days')));
  recalcReady(false);
 };
 if(!inWindow){finish(false);return true}
 const agency=v('agency')||'PARTICULAR',normalized=agency.toUpperCase();
 if(normalized==='PARTICULAR')finish(true);
 else if(holidayPartners.has(normalized))finish(holidayPartners.get(normalized));
 else getPartner(agency).then(finish).catch(e=>console.warn('tarifa Navidad:',e));
 return true;
}
function startHolidayEditor(e){
 const record=e?.detail?.record||window.LariosCurrentContract||{},id=String(record.id||window.LariosCurrentContractId||'');
 holidayEditor={id,record,manual:false,auto:false,priceTouched:false,pricingChanged:false,lastKey:''};
 // Run after the synchronous hydration listeners, including scanner.hydrate.
 setTimeout(()=>{
  const box=$('tariff94'),data=recordData(record);
  if(box&&String(window.LariosCurrentContractId||'')===id&&!holidayEditor.manual){
   box.dataset.tariffName=box.checked?(data.tariff_name||'Tarifa 94'):'Tarifa Base';
   box.dataset.markup=box.checked?String(Number(data.tariff_markup_percent)||20):'0';
  }
  applyHolidayDefault();
 },0);
}
function holidayInput(e){
 if(!e.isTrusted)return;
 const id=e.target?.id||'';
 if(id==='tariff94'){holidayEditor.manual=true;holidayEditor.pricingChanged=true;e.target.dataset.tariffName=e.target.checked?'Tarifa 94':'Tarifa Base';e.target.dataset.markup=e.target.checked?'20':'0';return}
 if(id==='rental_price'){holidayEditor.priceTouched=true;holidayEditor.pricingChanged=true;return}
 if(['vehicle_group','vehicle_quantity','rental_days','pickup_date','pickup_time','return_date','return_time','return_location','full_insurance','insurance_total','young_driver','young_driver_amount','discount_percent'].includes(id)||/^(v2_|fx_|extra_)/.test(id))holidayEditor.pricingChanged=true;
 if(['pickup_date','vehicle_group','agency'].includes(id)){
  holidayEditor.manual=false;holidayEditor.lastKey='';
  setTimeout(applyHolidayDefault,0);
 }
}
window.LariosChristmas94={price:holidayRate,manage:applyHolidayDefault,
 __test:{holidayDate,holidayWindow,holidaySelection,protectedTariff}};

function headers(){return{apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'}}
async function loadPricing(force=false){if(pricing&&!force)return pricing;if(loading)return loading;loading=(async()=>{const r=await fetch(cfg.supabaseUrl+'/rest/v1/pricing?select=*&active=eq.true&order=category',{headers:headers()});if(!r.ok)throw new Error(await r.text());pricing=await r.json();return pricing})().finally(()=>loading=null);return loading}
function groupCode(){return v('vehicle_group').toUpperCase().replace(/^GRUPO\s+/,'').replace(/[_ ]/g,'-')}
function categoryKey(){const g=groupCode();if(g==='50CC')return'50cc';if(g==='125CC')return'125cc';return nonCars.includes(g)?g:(g?'Grupo '+g:'')}
function insuranceMode(){
  const rules=window.LariosTabletVehicleRules;
  return rules?.vehicleMode({vehicle_group:v('vehicle_group'),assigned_vehicle_group:v('assigned_vehicle_group'),vehicle_type:window.LariosCurrentContract?.vehicle_type,category:window.LariosCurrentContract?.category})||
    (nonCars.includes(groupCode())?(groupCode().endsWith('CC')?'motorcycle':'bike'):/^[ABCDFGHIJKLQ]$/.test(groupCode())?'car':'');
}
function insuranceAllowed(){return insuranceMode()==='car'}
function standardExcess(row,qty){
  const mode=insuranceMode(),assigned=v('assigned_vehicle_group').toUpperCase().replace(/^GRUPO\s+/,'').replace(/[^A-Z0-9]/g,'');
  if(mode==='motorcycle')return 400;
  if(mode==='bike'){
    const bikeKey=['EBIKE','C11','B2','BICIELECTRICA','BICICLETAELECTRICA'].includes(assigned)||(!assigned&&groupCode()==='E-BIKE')?'E-BIKE':'BICICLETA';
    const bikeRow=(pricing||[]).find(x=>x.category===bikeKey);
    return Number(bikeRow?.franchise??row?.franchise??0)*qty;
  }
  return Number(row?.franchise||0)*qty;
}
function restrictInsuranceCard(){
  const full=$('insuranceFull'),visible=insuranceAllowed();
  if(full){full.hidden=!visible;full.style.display=visible?'':'none';full.disabled=!visible||!!$('full_insurance')?.disabled}
}
function rowForGroup(){const k=categoryKey().toUpperCase();return (pricing||[]).find(x=>String(x.category||'').toUpperCase()===k)||null}
function baseRental(row,days){if(!row)return 0;if(row.pricing_type==='daily_tiers'){const daily=days<=3?row.tier_1_3_daily:days<=7?row.tier_4_7_daily:row.tier_8_plus_daily;return Number(daily||0)*days}if(days<=7)return Number(row['day_'+days]||0);return Number(row.day_7||0)+Number(row.extra_day||0)*(days-7)}
function extrasTotal(days){
  let total=0;
  const defs={child_seat:[6,40],carplay:[6,40],gps:[6,40],booster:[5,25],gloves:[5,25],bike_seat:[5,25],phone_holder:[5,25],helmet:[5,25]};
  Object.entries(defs).forEach(([k,[daily,max]])=>{
    const box=$('v2_'+k)||$('fx_'+k)||$('extra_'+k);
    if(!box?.checked){const output=$('v2_'+k+'_total')||$('fx_'+k+'_total');if(output&&output.textContent!=='0.00 €')output.textContent='0.00 €';return;}
    const qtyEl=$('v2_'+k+'_qty')||$('fx_'+k+'_qty')||$('extra_'+k+'_qty');
    const qty=Math.max(1,Number(qtyEl?.value||1)||1);
    const priceEl=$('v2_'+k+'_price')||$('fx_'+k+'_price')||$('extra_'+k+'_price');
    const automatic=Math.min(days*daily,max);
    if(priceEl&&priceEl.dataset.manualPrice!=='1'&&priceEl.dataset.editingPrice!=='1')priceEl.value=money(automatic);
    const unit=priceEl&&priceEl.dataset.manualPrice==='1'?(Number(String(priceEl.value||'0').replace(',','.'))||0):automatic;
    total+=qty*unit;
    const output=$('v2_'+k+'_total')||$('fx_'+k+'_total');if(output&&output.textContent!==money(qty*unit)+' €')output.textContent=money(qty*unit)+' €';
  });
  if(!checked('v2_additional_driver')&&$('v2_additional_driver_total')&&$('v2_additional_driver_total').textContent!=='0.00 €')$('v2_additional_driver_total').textContent='0.00 €';
  if(checked('v2_additional_driver')){
    const qty=Math.max(1,n('v2_additional_driver_qty')||1),p=$('v2_additional_driver_price');
    const unit=p&&p.dataset.manualPrice==='1'?(Number(String(p.value||'0').replace(',','.'))||0):days*5;
    if(p&&p.dataset.manualPrice!=='1'&&p.dataset.editingPrice!=='1')p.value=money(unit);
    total+=qty*unit;
    if($('v2_additional_driver_total')&&$('v2_additional_driver_total').textContent!==money(qty*unit)+' €')$('v2_additional_driver_total').textContent=money(qty*unit)+' €';
  }
  for(const i of [1,2]){
    if(v('v2_custom'+i+'_name'))total+=Math.max(1,n('v2_custom'+i+'_qty')||1)*n('v2_custom'+i+'_price');
  }
  return total;
}
function youngDriverTotal(days){
  window.LariosBusinessRules?.applyYoungRule?.(days);
  const box=$('young_driver'),amount=$('young_driver_amount');
  if(!box?.checked){
    if(amount&&amount.dataset.manualPrice!=='1'){amount.value='0.00';amount.dataset.autoYoung='0'}
    return 0;
  }
  const automatic=days===1?15:days*10;
  if(!amount)return automatic;
  const current=n('young_driver_amount');
  const autoControlled=amount.dataset.manualPrice!=='1'&&amount.dataset.editingPrice!=='1';
  if(autoControlled){
    amount.value=money(automatic);
    amount.dataset.autoYoung='1';
    amount.dataset.manualPrice='0';
    amount.dataset.priceReady='1';
    return automatic;
  }
  return current;
}
function syncAdditional(){
 const box=$('v2_additional_driver');if(!box)return;
 const filled=['additional_name','additional_driving_license','additional_birth_date','additional_license_issue','additional_license_expiry','additional_license_issued_by'].some(id=>v(id));
 if(filled){box.checked=true;box.dataset.autoAdditional='1'}
 else if(box.dataset.autoAdditional==='1'){box.checked=false;box.dataset.autoAdditional='0'}
}
function insuranceCards(row,days,qty){
 const checkbox=$('full_insurance');if(!checkbox)return;
 let panel=$('insuranceChoiceEditor');
 if(!panel){
  const style=document.createElement('style');style.textContent='.lrInsuranceChoice{grid-column:1/-1;margin:12px 0}.lrInsuranceCards{display:grid;grid-template-columns:1fr 1fr;gap:12px}.lrInsuranceCard{display:flex;flex-direction:column;gap:6px;text-align:left;padding:18px;border:2px solid #d1d5db;border-radius:16px;background:white;color:#17212b;font:inherit;cursor:pointer}.lrInsuranceCard strong{font-size:20px}.lrInsuranceCard small{font-size:14px;color:#536471}.lrInsuranceCard .lrExcess{font-size:30px;font-weight:800}.lrInsuranceCard[aria-pressed=true]{border-color:#158b98;background:#eefafb;box-shadow:0 0 0 1px #158b98}.lrInsuranceCard:disabled{opacity:.6;cursor:default}.lrInsuranceChoice p{font-size:14px;margin:10px 0}@media(max-width:540px){.lrInsuranceCards{grid-template-columns:1fr}}';document.head.appendChild(style);
  panel=document.createElement('div');panel.id='insuranceChoiceEditor';panel.className='lrInsuranceChoice';
  panel.innerHTML='<p>Seleccione el seguro para este contrato / Select insurance for this rental</p><div class="lrInsuranceCards"><button type="button" class="lrInsuranceCard" id="insuranceStandard"><strong>Seguro estándar</strong><small>Standard insurance</small><span>Franquicia / Excess</span><span class="lrExcess" id="insuranceStandardExcess"></span><small>Incluido / Included</small><small>Pulse para seleccionar / Tap to select</small></button><button type="button" class="lrInsuranceCard" id="insuranceFull"><strong>Seguro completo</strong><small>Full insurance</small><span>Franquicia / Excess</span><span class="lrExcess">0 €</span><span id="insuranceFullCost"></span><small>Pulse para seleccionar / Tap to select</small></button></div><p id="insuranceChoiceStatus" role="status"></p>';
  const label=checkbox.closest('.toggleLine')||checkbox.closest('label')||checkbox;label.parentNode.insertBefore(panel,label);label.style.display='none';
  for(const [id,full] of [['insuranceStandard',false],['insuranceFull',true]])$(id).onclick=()=>{if(checkbox.disabled||(full&&!insuranceAllowed()))return;checkbox.checked=full;checkbox.dispatchEvent(new Event('change',{bubbles:true}));recalc(false)};
 }
 restrictInsuranceCard();
 const eligible=insuranceAllowed(),fullSelected=eligible&&checkbox.checked,franchise=standardExcess(row,qty);
 const euro=value=>Number(value||0).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
 const text=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value};
 text('insuranceStandardExcess',euro(franchise));
 const cost=fullSelected?n('insurance_total'):(Number(row.insurance_first_day||0)+Math.max(0,days-1)*Number(row.insurance_extra_day||0))*qty;
 text('insuranceFullCost','Coste / Cost: '+euro(cost));
 for(const [id,full] of [['insuranceStandard',false],['insuranceFull',true]]){const selected=String(fullSelected===full);if($(id).getAttribute('aria-pressed')!==selected)$(id).setAttribute('aria-pressed',selected);$(id).disabled=checkbox.disabled||(full&&!eligible)}
 text('insuranceChoiceStatus',fullSelected?'Seleccionado: Seguro completo · franquicia 0 € / Selected: Full insurance · 0 € excess':'Seleccionado: Seguro estándar · franquicia '+euro(franchise)+' / Selected: Standard insurance · '+euro(franchise)+' excess');
}

function preserveVerifiedQuote(){
 const rec=recordData(window.LariosCurrentContract),base=Number(rec.verified_quote_original_price),quoted=Number(rec.verified_quote_discounted_price);
 if(holidayEditor.pricingChanged||holidayEditor.priceTouched||holidayEditor.manual||!(base>0&&quoted>0)||String(rec.id||'')!==String(window.LariosCurrentContractId||''))return false;
 const rp=$('rental_price'),total=$('contract_total');if(!rp||!total)return false;
 rp.value=money(base);rp.dataset.manualPrice='1';rp.dataset.priceReady='1';total.value=money(Number(rec.total)||quoted);
 const box=$('priceBreakdown');if(box){const html=`<div class="priceLine"><span>Precio web acordado</span><b>${money(base)} €</b></div><div class="priceLine"><span>Descuento</span><b>-${money(base-quoted)} €</b></div><div class="priceLine priceTotal"><span>Total</span><b>${total.value} €</b></div>`;if(box.innerHTML!==html)box.innerHTML=html}
 return true;
}
function recalc(forceAuto=false){restrictInsuranceCard();if(!pricing||!$('rental_price'))return;const row=rowForGroup();if(!row)return;const days=Math.max(1,Math.floor(n('rental_days')||1));const qty=['BICICLETA','E-BIKE'].includes(groupCode())?Math.max(1,n('vehicle_quantity')||1):1;if(window.LariosWebBooking?.preservePrice()||(!forceAuto&&preserveVerifiedQuote())){if($('insuranceChoiceEditor')||['bike','motorcycle'].includes(insuranceMode()))insuranceCards(row,days,qty);return;}const coverageAllowed=insuranceAllowed();if(!coverageAllowed&&$('full_insurance')&&['bike','motorcycle'].includes(insuranceMode())&&($('reservationForm')?.dataset.contractStatus||'draft')==='draft')$('full_insurance').checked=false;let autoRental=baseRental(row,days)*qty;if(checked('tariff94')){const name=String($('tariff94')?.dataset.tariffName||'');const exact=(!name||/94|navidad/i.test(name))?holidayRate(groupCode(),days):null;autoRental=exact===null?autoRental*(1+Number($('tariff94')?.dataset.markup||row.season_94_markup||20)/100):exact;}let autoInsurance=0;if(coverageAllowed&&checked('full_insurance'))autoInsurance=(Number(row.insurance_first_day||0)+Math.max(0,days-1)*Number(row.insurance_extra_day||0))*qty;const rp=$('rental_price'),ip=$('insurance_total');if(forceAuto||((rp.dataset.manualPrice!=='1')&&(rp.dataset.editingPrice!=='1')))rp.value=money(autoRental);if(ip&&(forceAuto||((ip.dataset.manualPrice!=='1')&&(ip.dataset.editingPrice!=='1'))))ip.value=money(autoInsurance);const rental=n('rental_price'),insurance=n('insurance_total');syncAdditional();const young=youngDriverTotal(days);const extras=extrasTotal(days);const parking=!nonCars.includes(groupCode())&&/(aeropuerto|airport|easy\s*parking)/i.test(v('return_location'))?15:0;const discount=rental*Math.max(0,n('discount_percent'))/100;const total=Math.max(0,rental-discount+insurance+young+extras+parking);if($('franchise'))$('franchise').value=money(coverageAllowed&&checked('full_insurance')?0:standardExcess(row,qty));if($('contract_total'))$('contract_total').value=money(total);insuranceCards(row,days,qty);const box=$('priceBreakdown');if(box){const html=`<div class="priceLine"><span>Alquiler</span><b>${money(rental)} €</b></div><div class="priceLine"><span>Seguro</span><b>${money(insurance)} €</b></div><div class="priceLine"><span>Conductor &lt;25</span><b>${money(young)} €</b></div><div class="priceLine"><span>Extras</span><b>${money(extras)} €</b></div><div class="priceLine"><span>Easy Parking</span><b>${money(parking)} €</b></div><div class="priceLine"><span>Descuento</span><b>-${money(discount)} €</b></div><div class="priceLine priceTotal"><span>Total</span><b>${money(total)} €</b></div>`;if(box.innerHTML!==html)box.innerHTML=html}}
async function recalcReady(forceAuto=false){try{if(pricing){recalc(forceAuto);return}await loadPricing();recalc(forceAuto);if(!forceAuto)setTimeout(()=>recalc(false),120)}catch(e){console.warn('pricing-autocalc:',e)}}
function manualMoney(id){const e=$(id);if(!e||e.dataset.manualMoneyV2==='1')return;e.dataset.manualMoneyV2='1';e.inputMode='decimal';e.addEventListener('focus',()=>{e.dataset.editingPrice='1'});e.addEventListener('input',()=>{const typed=e.value;e.dataset.manualPrice='1';e.dataset.editingPrice='1';setTimeout(()=>{if(e.dataset.editingPrice==='1'){e.value=typed;recalcReady(false)}},0)},true);e.addEventListener('blur',()=>{e.dataset.editingPrice='0';const raw=String(e.value).trim();e.value=raw===''?'0.00':money(Number(raw.replace(',','.'))||0);e.dataset.manualPrice='1';recalcReady(false)})}
function bind(){
 const form=$('reservationForm'),rental=$('rental_price');if(!form||!rental)return;
 const fresh=rental!==boundRental;boundRental=rental;let added=false;
 ['rental_price','insurance_total','young_driver_amount'].forEach(manualMoney);
 form.querySelectorAll('[id^="v2_"][id$="_price"]').forEach(e=>manualMoney(e.id));
 const ids=['vehicle_group','assigned_vehicle_group','vehicle_quantity','rental_days','pickup_date','pickup_time','return_date','return_time','tariff94','full_insurance','young_driver','young_driver_amount','customer_birth_date','discount_percent','return_location','additional_name','additional_driving_license','additional_birth_date','additional_license_issue','additional_license_expiry','additional_license_issued_by'];
 ids.forEach(id=>{const e=$(id);if(!e||e.dataset.autoPriceV2==='1')return;e.dataset.autoPriceV2='1';added=true;
 const fn=()=>{
  const resetRental=['vehicle_group','vehicle_quantity','rental_days','pickup_date','pickup_time','return_date','return_time','tariff94'].includes(id);
  const resetInsurance=resetRental||id==='full_insurance';
  if(resetRental&&$('rental_price'))Object.assign($('rental_price').dataset,{manualPrice:'0',editingPrice:'0'});
  if(resetInsurance&&$('insurance_total'))Object.assign($('insurance_total').dataset,{manualPrice:'0',editingPrice:'0'});
  if(['vehicle_group','rental_days','customer_birth_date','pickup_date'].includes(id)&&$('young_driver_amount'))Object.assign($('young_driver_amount').dataset,{manualPrice:'0',editingPrice:'0',priceReady:'1'});
  recalc(false);recalcReady(false);
 };e.addEventListener('change',fn);if(!['text','email','tel','search','url'].includes(String(e.type||'').toLowerCase())&&e.tagName!=='TEXTAREA')e.addEventListener('input',fn)});
 form.querySelectorAll('[id^="v2_"],[id^="fx_"]').forEach(e=>{if(!/^(INPUT|SELECT)$/.test(e.tagName)||e.dataset.autoPriceV2==='1')return;e.dataset.autoPriceV2='1';added=true;const fn=()=>{recalc(false);recalcReady(false)};e.addEventListener('change',fn);e.addEventListener('input',fn)});
 if(fresh||added)recalcReady(false);
}
function editorBusy(){return window.LariosTypingPerformance?.active?.()===true}
function onReservationVisibility(){const s=$('reservation');if(s&&!s.classList.contains('hidden')&&!editorBusy())setTimeout(()=>{if(!editorBusy()){bind();recalcReady(false)}},20)}
function start(){document.addEventListener('larios:reservation-opened',startHolidayEditor);document.addEventListener('change',holidayInput,true);document.addEventListener('input',holidayInput,true);document.addEventListener('larios:reservation-opened',onReservationVisibility);document.addEventListener('larios:typing-idle',onReservationVisibility);const s=$('reservation'),form=$('reservationForm');if(s)new MutationObserver(onReservationVisibility).observe(s,{attributes:true,attributeFilter:['class']});let formTimer=0;if(form)new MutationObserver(()=>{if(editorBusy()||formTimer)return;formTimer=setTimeout(()=>{formTimer=0;if(!editorBusy()&&!s?.classList.contains('hidden')){bind();recalcReady(false)}},80)}).observe(form,{childList:true,subtree:true});onReservationVisibility();if(token)setTimeout(()=>loadPricing().catch(()=>{}),100)}window.LariosAutoPricing={recalculate:recalcReady,sync:()=>recalc(false),reload:()=>loadPricing(true).then(()=>recalc(false))};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
