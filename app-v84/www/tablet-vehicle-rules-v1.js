(function(){
'use strict';
function $(id){return document.getElementById(id)}
function normalize(v){return String(v||'').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z0-9]/g,'')}
function modeFor(value){
  var g=normalize(value);
  if(/^(?:GRUPO|GROUP)?(?:BICI|BICICLETA|BICICLETAS|BICINORMAL|BICICLETAELECTRICA|BICIELECTRICA|BIKE|BICYCLE|EBIKE|ELECTRICBIKE|C11|B1|B2)$/.test(g))return 'bike';
  if(/^(?:GRUPO|GROUP|G)?(?:MOTO|MOTOCICLETA|SCOOTER|CICLOMOTOR|MOTORCYCLE|MOTORBIKE|VESPA|M1$|M2$|(?:50|125)(?:CC)?$)/.test(g))return 'motorcycle';
  if(/^(?:COCHE|COCHES|CAR|CARS|TURISMO|(?:GRUPO|GROUP|G)?[ABCDFGHIJKLQ])$/.test(g))return 'car';
  return '';
}
function vehicleMode(snapshot){
  var types=[snapshot.vehicle_type,snapshot.assigned_vehicle_group,snapshot.vehicle_group,snapshot.category].map(modeFor);
  return types.indexOf('motorcycle')!==-1?'motorcycle':types.indexOf('bike')!==-1?'bike':types.indexOf('car')!==-1?'car':'';
}
function allowsFull(snapshot){return vehicleMode(snapshot)==='car'}
function standardFranchise(snapshot){return vehicleMode(snapshot)==='motorcycle'?400:Number(snapshot.franchise||0)}
function needsAddress(snapshot){return vehicleMode(snapshot)!=='bike'}
function setAddress(snapshot){
  var needed=needsAddress(snapshot),box=$('lrCustomerAddress');
  if(needed){
    $('customer_address').value=snapshot.customer_address||'';
    window.LariosAddress.setParts(snapshot.customer_address_parts||{street:snapshot.customer_address||'',number:'',city:'',postal_code:''});
  }
  if(box){box.hidden=!needed;box.disabled=!needed;box.style.display=needed?'':'none'}
}
function hasContact(snapshot){
  if(!$('phone').value.trim()||!$('email').value.trim())return false;
  if(!needsAddress(snapshot))return true;
  var p=window.LariosAddress.read();return !!(p.street_number&&p.city_postal)
}
function contactMessage(snapshot){return needsAddress(snapshot)?'Completa teléfono, email y domicilio. / Complete phone, email and address.':'Completa teléfono y email. / Complete phone and email.'}
function reviewAddress(snapshot,row){
  if(!needsAddress(snapshot))return '';
  var p=window.LariosAddress.read();
  return row('Calle y número · Street and number',p.street_number)+row('Ciudad / código postal · City / postal code',p.city_postal);
}
function contactPayload(snapshot){
  var reply={customer_phone:$('phone').value,customer_email:$('email').value};
  // Omit both keys, rather than send blanks that the server might persist.
  if(needsAddress(snapshot)){
    reply.customer_address=$('customer_address').value;
    reply.customer_address_parts=window.LariosAddress.read();
  }
  return reply;
}
function setInsuranceOptions(snapshot){
  var allowed=allowsFull(snapshot),full=$('fullBox'),instructions=$('chooseInsuranceHint');
  if(full){full.hidden=!allowed;full.style.display=allowed?'':'none';if(full.tagName==='BUTTON')full.disabled=!allowed;}
  if(instructions)instructions.hidden=!allowed;
}
window.LariosTabletVehicleRules={vehicleMode:vehicleMode,allowsFull:allowsFull,standardFranchise:standardFranchise,setAddress:setAddress,hasContact:hasContact,contactMessage:contactMessage,reviewAddress:reviewAddress,contactPayload:contactPayload,setInsuranceOptions:setInsuranceOptions};
})();
