(function(){
'use strict';
function installSessionFetch(){if(document.querySelector('script[data-session-fetch]')||window.LariosSessionFetch)return;const s=document.createElement('script');s.src='session-fetch-v1.js?v=session-retry1-20260915&ts='+Date.now();s.dataset.sessionFetch='1';document.body.appendChild(s)}
function installSignaturePersistence(){if(document.querySelector('script[data-signature-persistence]')||window.LariosSignaturePersistence)return;const s=document.createElement('script');s.src='signature-persistence-v1.js?v=signature-session1-20260915&ts='+Date.now();s.dataset.signaturePersistence='1';document.body.appendChild(s)}
function installRoleAccess(){if(document.querySelector('script[data-role-access],script[src*="role-access-v1.js"]'))return;const s=document.createElement('script');s.src='role-access-v1.js?v=editor-actions-fix-20260929';s.dataset.roleAccess='1';document.body.appendChild(s)}
function installAdminUsers(){if(document.querySelector('script[data-admin-users],script[src*="admin-users-v1.js"]'))return;const s=document.createElement('script');s.src='admin-users-v1.js?v=3';s.dataset.adminUsers='1';document.body.appendChild(s)}
function installUserProfile(){if(document.querySelector('script[data-user-profile],script[src*="user-profile-v1.js"]'))return;const s=document.createElement('script');s.src='user-profile-v1.js?v=1';s.dataset.userProfile='1';document.body.appendChild(s)}
function installPasswordAccess(){if(document.querySelector('script[data-password-access],script[src*="auth-access-v1.js"]'))return;const s=document.createElement('script');s.src='auth-access-v1.js?v=1';s.datasetPasswordAccess='1';s.dataset.passwordAccess='1';document.body.appendChild(s)}
function installReservationAdmin(){if(document.querySelector('script[data-reservation-admin],script[src*="reservation-admin-v1.js"]'))return;const s=document.createElement('script');s.src='reservation-admin-v1.js?v=readonly-edit-fix-20261003-1';s.dataset.reservationAdmin='1';document.body.appendChild(s)}
function installGeneratorAudit(){if(document.querySelector('script[data-generator-audit],script[src*="generator-audit-v1.js"]'))return;const s=document.createElement('script');s.src='generator-audit-v1.js?v=1';s.dataset.generatorAudit='1';document.body.appendChild(s)}
function installUiCleanup(){if(document.querySelector('script[data-ui-cleanup],script[src*="ui-cleanup-v2.js"]'))return;const s=document.createElement('script');s.src='ui-cleanup-v2.js?v=1-20260914';s.dataset.uiCleanup='1';document.body.appendChild(s)}
function installSmartDates(){if(document.querySelector('script[data-smart-dates],script[src*="smart-date-input-v1.js"]'))return;const s=document.createElement('script');s.src='smart-date-input-v1.js?v=20261102-date-autoformat-fix';s.dataset.smartDates='1';document.body.appendChild(s)}
function installVehicleRetire(){if(document.querySelector('script[data-vehicle-retire],script[src*="vehicle-retire-v1.js"]'))return;const s=document.createElement('script');s.src='vehicle-retire-v1.js?v=1-20260914';s.dataset.vehicleRetire='1';document.body.appendChild(s)}
function installVehicleSalesHistory(){if(document.querySelector('script[data-vehicle-sales-history],script[src*="vehicle-sales-history-v1.js"]'))return;const s=document.createElement('script');s.src='vehicle-sales-history-v1.js?v=2-20260914';s.dataset.vehicleSalesHistory='1';document.body.appendChild(s)}
function installVehiclePlateNormalize(){if(document.querySelector('script[data-vehicle-plate-normalize],script[src*="vehicle-plate-normalize-v1.js"]'))return;const s=document.createElement('script');s.src='vehicle-plate-normalize-v1.js?v=2-20260915';s.dataset.vehiclePlateNormalize='1';document.body.appendChild(s)}
function installUppercaseFields(){if(document.querySelector('script[data-uppercase-fields],script[src*="uppercase-fields-v1.js"]'))return;const s=document.createElement('script');s.src='uppercase-fields-v1.js?v=iphone-typing-20261028-2&ts='+Date.now();s.dataset.uppercaseFields='1';document.body.appendChild(s)}
function installMultiUnitVehicles(){if(document.querySelector('script[data-multi-unit-vehicles],script[src*="multi-unit-vehicle-v1.js"]'))return;const s=document.createElement('script');s.src='multi-unit-vehicle-v1.js?v=1-20260915';s.dataset.multiUnitVehicles='1';document.body.appendChild(s)}
function installGeneratedContractEdit(){if(document.querySelector('script[data-generated-contract-edit],script[src*="generated-contract-edit-v1.js"]'))return;const s=document.createElement('script');s.src='generated-contract-edit-v1.js?v=extras-regenerate-fix-20260928'+Date.now();s.dataset.generatedContractEdit='1';document.body.appendChild(s)}
function installSafeCardPersistence(){if(document.querySelector('script[data-safe-card-persistence],script[src*="card-persistence-safe-v1.js"]')||window.LariosSafeCardPersistence)return;const s=document.createElement('script');s.src='card-persistence-safe-v1.js?v=memory-only-20261022-1&ts='+Date.now();s.dataset.safeCardPersistence='1';document.body.appendChild(s)}
function installReturnWithoutPreauth(){if(document.querySelector('script[data-return-without-preauth],script[src*="return-without-preauth-v1.js"]')||window.LariosReturnWithoutPreauth)return;const s=document.createElement('script');s.src='return-without-preauth-v1.js?v=1-20260915&ts='+Date.now();s.dataset.returnWithoutPreauth='1';document.body.appendChild(s)}
function installReservationStabilityLock(){if(document.querySelector('script[data-reservation-stability-lock],script[src*="reservation-stability-lock-v1.js"]')||window.LariosReservationStabilityLock)return;const s=document.createElement('script');s.src='reservation-stability-lock-v1.js?v=1-20260918&ts='+Date.now();s.dataset.reservationStabilityLock='1';document.body.appendChild(s)}
function installOperationsPanels(){const modules=[['vehicle-manager-v1.js?v=fleet-cards-single-instance-20261205','vehicle-manager'],['pricing-manager-v1.js?v=iphone-typing-20261028-2&ts='+Date.now(),'pricing-manager'],['contract-download-v1.js?v=android-pdf-native-20261101-2&ts='+Date.now(),'contract-download'],['contract-panel-v1.js?v=direct-renthub-send-20261004-2','contract-panel'],['android-kiosk-v1.js?v=1&ts='+Date.now(),'android-kiosk']];modules.forEach(([src,key])=>{if(document.querySelector(`script[data-${key}]`))return;
  // index.html loads the fleet manager directly. Do not create a second
  // controller with the same panel IDs and a different vehicle cache.
  if(key==='vehicle-manager'&&(window.LariosVehicleManager||document.querySelector('script[src*="vehicle-manager-v1.js"]')))return;
  const s=document.createElement('script');s.src=src;s.setAttribute('data-'+key,'1');document.body.appendChild(s)})}
function installAuthoritativeFlow(){
  const loader=window.LariosPdfAuthorityLoader||(window.LariosPdfAuthorityLoader={});
  loader.ensure=function(){
    if(window.LariosPdfAuthorityV3?.finalize)return Promise.resolve(window.LariosPdfAuthorityV3);
    if(loader.promise)return loader.promise;
    loader.promise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=new URL('pdf-authority-v3.js?authority=14-syntax-fixed&ts='+Date.now(),document.baseURI).href;
      script.onload=()=>{let attempt=0;const wait=()=>{if(window.LariosPdfAuthorityV3?.finalize)return resolve(window.LariosPdfAuthorityV3);if(attempt++<120)return setTimeout(wait,100);reject(new Error('El módulo PDF no terminó de inicializar'))};wait()};
      script.onerror=()=>reject(new Error('No se pudo descargar el generador PDF'));
      document.head.appendChild(script);
    }).catch(error=>{loader.promise=null;throw error});
    return loader.promise;
  };
  loader.finalize=async function(){try{const api=await loader.ensure();return await api.finalize()}catch(error){alert('No se pudo iniciar el generador PDF: '+(error?.message||String(error)));throw error}};
  if(window.LariosReservations)setTimeout(()=>loader.ensure().then(()=>{document.querySelectorAll('script[data-stripe-checkout]').forEach(x=>x.remove());const stripe=document.createElement('script');stripe.src='stripe-checkout-v1.js?v=2&ts='+Date.now();stripe.dataset.stripeCheckout='1';document.body.appendChild(stripe)}).catch(error=>console.error('No se pudo precargar PDF authority',error)),0);
}
installSessionFetch();installSignaturePersistence();installRoleAccess();installAdminUsers();installUserProfile();installPasswordAccess();installReservationAdmin();installGeneratorAudit();installUiCleanup();installSmartDates();installVehicleSalesHistory();installVehiclePlateNormalize();installUppercaseFields();installMultiUnitVehicles();setTimeout(installOperationsPanels,50);setTimeout(installVehicleRetire,250);setTimeout(installAuthoritativeFlow,500);setTimeout(installGeneratedContractEdit,3600);setTimeout(installReturnWithoutPreauth,4200);
(function waitForPdfAuthority(attempt=0){
  if(window.LariosPdfAuthorityV3?.finalize&&window.LariosReservations?.save?.__lrPdfAuthority===true){
    installReservationStabilityLock();
    return;
  }
  if(attempt<80)setTimeout(()=>waitForPdfAuthority(attempt+1),100);
  else console.error('PDF authority did not become ready; save handler was not locked');
})();
})();
