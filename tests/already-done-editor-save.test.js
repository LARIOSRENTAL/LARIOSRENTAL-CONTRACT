const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const www = path.join(__dirname, '../app-v84/www');
const reservations = fs.readFileSync(path.join(www, 'reservations.js'), 'utf8');
const workflow = fs.readFileSync(path.join(www, 'workflow-improvements-v1.js'), 'utf8');
const capture = reservations.slice(reservations.indexOf('let alreadyDoneBaseline='), reservations.indexOf('function emitReservationOpened('));
const buttonFlow = workflow.slice(workflow.indexOf('async function markDone('), workflow.indexOf('function validateContractReady('));

function setup(opts = {}) {
  const calls = [], errors = [];
  let button;
  const form = { dataset: { contractStatus: 'draft' } };
  const editor = { classList: { contains: () => false }, querySelectorAll: () => [save] };
  const actions = {};
  const save = { textContent: 'Guardar reserva', closest: () => actions, insertAdjacentElement: (_, b) => {b.isConnected = true; button = b;} };
  const fields = { id: 'mock', status: 'draft', vehicle_plate: '', vehicle_model: '', fuel_out: '7/8', customer_phone: '', total: '78', terms_accepted: false, card_expiry: '' };
  const fresh = { id: 'mock', status: opts.status || 'draft', customer_phone: '+34000000000', payment_status: 'pending', pending_payment_amount: 15, return_payment_due: 7, total: '88', renthub_booking_code: 'WEB-DEMO', app_payload: { unrelated: true } };
  const window = { LariosCurrentContractId:'mock', LariosAccess: {isAdmin: () => !opts.employee}, LariosWebBooking: {preservePayload: x => {calls.push(['price']); return x;}}, LariosReservations: {close: () => calls.push(['close'])} };
  const cx = vm.createContext({window, $: id => ({reservation: editor, reservationForm: form, lrAlreadyDoneEditor: button})[id],
    document: {createElement:()=>({dataset:{},isConnected:false,setAttribute(){},removeAttribute(){},remove(){this.isConnected=false;button=undefined;}}),querySelectorAll:()=>[]},
    payload: () => ({...fields}), alert: x => errors.push(x), sessionStorage:{removeItem(){}},
    rpc: async (method, args) => {
      calls.push([method, args]);
      if(method==='app_contract_record'){if(opts.wait)await opts.wait; return fresh;}
      if(opts.failure)throw Error('dato no válido');
      return {id:'mock',status:'confirmed'};
    },setTimeout(){}});
  vm.runInContext('let record=null,recordId="";'+capture+buttonFlow+
    ';window.LariosReservations.snapshotAlreadyDoneChanges=snapshotAlreadyDoneChanges; rememberAlreadyDoneForm("mock"); reconcileEditorActions();',cx);
  return {calls,errors,window,fields,click:()=>button?.onclick(),button:()=>button};
}

(async () => {
  const ok=setup();
  Object.assign(ok.fields,{vehicle_plate:'1234ABC',vehicle_model:'Moto 125',fuel_out:'4/8',customer_phone:'+34100000000',card_expiry:'01/29'});
  await ok.click();
  const p=ok.calls[1][1].p_payload;
  assert.equal(p.vehicle_plate,'1234ABC');assert.equal(p.vehicle_model,'Moto 125');assert.equal(p.fuel_out,'4/8');assert.equal(p.customer_phone,'+34100000000');
  assert.equal(p.status,'confirmed');assert.equal(p.contract_already_done,true);assert.equal(p.id,'mock');
  assert.equal(p.payment_status,'pending');assert.equal(p.pending_payment_amount,15);assert.equal(p.return_payment_due,7);
  assert.equal(p.total,'88');assert.equal(p.renthub_booking_code,'WEB-DEMO');assert.equal(p.card_expiry,undefined);
  assert.deepEqual(ok.calls.map(x=>x[0]),['app_contract_record','app_save_contract','close']);
  const skip=setup();await skip.click();assert.equal(skip.calls[1][1].p_payload.customer_phone,'+34000000000');assert.equal(skip.calls[1][1].p_payload.fuel_out,undefined);
  const no=setup({failure:true});no.fields.vehicle_plate='1111ABC';await no.click();assert.equal(no.calls.some(x=>x[0]==='close'),false);assert.equal(no.fields.vehicle_plate,'1111ABC');assert.equal(no.button().disabled,false);assert.match(no.errors[0],/dato no válido/);
  const old=setup({status:'cancelled'});await old.click();assert.deepEqual(old.calls.map(x=>x[0]),['app_contract_record']);
  const employee=setup({employee:true});assert.equal(employee.button(),undefined);assert.equal(employee.calls.length,0);
  let resolve;const held=new Promise(r=>resolve=r);const race=setup({wait:held});race.fields.vehicle_plate='2222ABC';const first=race.click();await race.click();race.fields.vehicle_plate='3333ABC';resolve();await first;assert.equal(race.calls[1][1].p_payload.vehicle_plate,'2222ABC');assert.equal(race.calls.filter(x=>x[0]==='app_save_contract').length,1);
  let unblock;const pause=new Promise(r=>unblock=r);const moved=setup({wait:pause});const started=moved.click();moved.window.LariosCurrentContractId='another';unblock();await started;assert.deepEqual(moved.calls.map(x=>x[0]),['app_contract_record']);
  const stale=setup();delete stale.window.LariosReservations.snapshotAlreadyDoneChanges;await stale.click();assert.equal(stale.calls.length,0);
  console.log('Contrato ya realizado: edición, tarjeta, cobro, error, rol y carreras verificados.');
})().catch(err=>{console.error(err);process.exitCode=1;});
