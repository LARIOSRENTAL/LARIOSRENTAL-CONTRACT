const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const src=fs.readFileSync(require('node:path').join(__dirname,'../www/pricing-autocalc-v2.js'),'utf8');
const expected={A:[94,169,239,301,353,395,428,56],B:[104,187,265,333,390,437,473,62],C:[119,214,303,381,446,499,541,71],D:[138,248,352,442,518,579,628,83],F:[164,295,418,525,615,689,746,98],G:[224,375,507,637,746,836,905,119],H:[260,492,705,860,1000,1138,1262,175],I:[239,430,609,765,896,1004,1087,143],J:[175,315,446,560,656,735,796,105],K:[210,350,478,595,698,785,850,112],L:[252,477,684,834,970,1104,1224,170],Q:[322,574,815,1032,1212,1386,1542,218]};
let assertions=0;
const eq=(a,b)=>{assert.equal(a,b);assertions++};
const input=(value='')=>({value,checked:false,dataset:{},classList:{contains:()=>false}});
const el={reservation:input(),tariff94:input(),rental_price:input('78.00'),pickup_date:input('2026-12-24'),vehicle_group:input('A'),rental_days:input('1'),agency:input('PARTICULAR')};
const window={LariosCurrentContractId:'a',LariosCurrentContract:{id:'a',status:'draft',price_source:'base_tariff'}};
let partnerCalls=[],pendingResolvers={};
const doc={readyState:'loading',getElementById:id=>el[id]||null,addEventListener:()=>{}};
const context={window,document:doc,cfg:{supabaseUrl:'https://test.invalid',supabasePublishableKey:'fixture'},token:'fixture',setTimeout,clearTimeout,console:{warn:()=>{}},fetch:async(url,opt)=>{
 if(url.includes('rpc/app_christmas_94_partner')){let key=JSON.parse(opt.body).p_agency;partnerCalls.push(key);return new Promise(resolve=>{pendingResolvers[key]=()=>resolve({ok:true,json:async()=>key==='HOTEL_ELIGIBLE'})})}
 return {ok:true,json:async()=>[]};
}};
vm.runInNewContext(src,context);const api=window.LariosChristmas94,fn=api.__test;
for(const [g,r] of Object.entries(expected)){
 for(let d=1;d<=7;d++)eq(api.price(g,d),r[d-1]);
 eq(api.price(g,8),r[6]+r[7]);eq(api.price('Grupo '+g,10),r[6]+3*r[7]);
}
for(const g of ['50cc','125cc','BICICLETA','E-BIKE'])eq(api.price(g,1),null);
for(const [date,flag] of [['2026-12-23',false],['2026-12-24',true],['2027-01-04',true],['2027-01-05',false]])eq(fn.holidayWindow(date),flag);
eq(fn.holidaySelection({status:'draft'},'A','2026-12-24',true),true);
eq(fn.holidaySelection({status:'draft'},'A','2026-12-24',false),false);
eq(fn.holidaySelection({status:'draft',count_from_rule:true,pricing_start_date:'2026-12-24',pickup_date:'2026-12-23'},'A','2026-12-23',true),true);
eq(fn.holidaySelection({status:'draft',source:'renthub_web_email'},'A','2026-12-24',true),null);
eq(fn.holidaySelection({status:'draft',price_source:'explicit',verified_quote_discounted_price:205.29},'A','2026-12-24',true),null);
eq(fn.holidaySelection({status:'draft',price_source:'group_b_tariff'},'A','2026-12-24',true),null);
eq(fn.holidaySelection({status:'draft',payment_status:'paid'},'A','2026-12-24',true),null);
eq(fn.holidaySelection({status:'confirmed'},'A','2026-12-24',true),null);
eq(fn.holidaySelection({status:'draft',rental_price_manual:true},'A','2026-12-24',true),null);
eq(fn.holidaySelection({status:'draft',created_at:'2026-11-25T09:00:00Z',price_source:'base_tariff',rental_price:99},'C','2027-01-02',true),null);
eq(fn.holidaySelection({status:'draft',created_at:'2026-12-24T11:00:00Z',price_source:'base_tariff',rental_price:78},'A','2026-12-24',true),true);
eq(fn.holidaySelection({status:'draft',price_source:'explicit',hotel_christmas_94:{}},'A','2026-12-24',true),true);
(async()=>{
 eq(api.manage(),true);eq(el.tariff94.checked,true);eq(el.rental_price.value,'94.00');
 el.pickup_date.value='2027-01-05';eq(api.manage(),true);eq(el.tariff94.checked,false);
 function open(id,agency,record={}){window.LariosCurrentContractId=id;window.LariosCurrentContract={id,status:'draft',...record};el.agency.value=agency;el.pickup_date.value='2026-12-24';el.tariff94.checked=false;el.rental_price.value='78.00';}
 open('b','HOTEL_ELIGIBLE');eq(api.manage(),true);eq(el.tariff94.checked,false);
 // Ordering: while partner lookup is in flight, open another record.
 open('c','HOTEL_EXCLUDED');eq(api.manage(),true);
 pendingResolvers.HOTEL_ELIGIBLE();await new Promise(r=>setTimeout(r,5));eq(el.tariff94.checked,false);
 pendingResolvers['HOTEL_EXCLUDED']();await new Promise(r=>setTimeout(r,5));eq(el.tariff94.checked,false);eq(el.rental_price.value,'78.00');
 open('d','HOTEL_ELIGIBLE');eq(api.manage(),true);eq(el.tariff94.checked,true);eq(el.rental_price.value,'94.00');
 open('e','PARTICULAR',{price_source:'explicit',verified_quote_discounted_price:205.29});el.rental_price.value='216.10';eq(api.manage(),true);eq(el.tariff94.checked,false);eq(el.rental_price.value,'216.10');
 console.log('Passed '+assertions+' checks, including rate table, boundaries, protected prices, stored billing date, and stale partner responses.');
})().catch(err=>{console.error(err);process.exit(1)});
