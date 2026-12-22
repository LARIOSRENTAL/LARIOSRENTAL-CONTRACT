const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const { PGlite } = require(process.env.PGLITE_PATH || '@electric-sql/pglite');
const ddl=fs.readFileSync(path.resolve(__dirname,'../supabase/migrations/20261205170000_returning_customer_exact_lookup.sql'),'utf8');
const searchDdl=fs.readFileSync(path.resolve(__dirname,'../supabase/migrations/20261222065529_reservation_customer_search.sql'),'utf8');
const uuid=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const person=(id,full_name,document,phone,email,other={})=>({id:uuid(id),full_name,document_number:document,phone,email,...other});
(async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('app.fixture_uid',true),'')::uuid
  $$;
  create function public.app_current_role() returns text language sql stable as $$
    select current_setting('app.fixture_role', true)
  $$;
  grant usage on schema auth to authenticated;
  create table public.customers(id uuid primary key, full_name text,document_number text,document_type text,
    nationality text,birth_date date,address text,city text,postal_code text,phone text,email text,updated_at timestamptz);
  create table public.contracts(id uuid primary key,customer_id uuid,main_driver_id uuid,
    status text,delivery_date date,created_at timestamptz,app_payload jsonb);
  create table public.drivers(id uuid primary key,customer_id uuid,full_name text,is_main_driver boolean,
    licence_number text,licence_country text,issue_date date,expiry_date date,updated_at timestamptz default now());
  alter table public.customers enable row level security;
  alter table public.contracts enable row level security;
  alter table public.drivers enable row level security;
  grant select on public.customers,public.contracts,public.drivers to authenticated;
  create policy office on public.customers for select to authenticated using (public.app_current_role() in ('admin','employee'));
  create policy office on public.contracts for select to authenticated using (public.app_current_role() in ('admin','employee'));
  create policy office on public.drivers for select to authenticated using (public.app_current_role() in ('admin','employee'));
  `);
  const a=person(10,'José de Prueba','PROB123456','+34600123456','uno@example.invalid',{
   updated_at:'2025-02-01',document_type:'NIF',nationality:'España',birth_date:'1985-01-02',
   address:'Camino de Prueba 15, Modelo 29000',city:'Modelo',postal_code:'29000'});
  const same={...a,id:uuid(11),phone:'0034 600123456',updated_at:'2025-01-01'};
  const twin=person(20,'Jose de Prueba','TWIN765432','611234567','dos@example.invalid',{birth_date:'1986-01-02',nationality:'España'});
  const onlyDraft=person(30,'Solo Borrador','ONLY123456','622345678','draft@example.invalid');
  const shared=person(40,'Correo Compartido','SHAR123456','633456789','dos@example.invalid');
  const onlyFuture=person(50,'Futuro Cliente','FUTU123456','644567890','future@example.invalid');
  const onlyCancelled=person(60,'Cancelado Cliente','CANC123456','655678901','cancelled@example.invalid');
  const placeholder=person(70,'Pendiente Larios Rental','TEMP123456','666789012','placeholder@example.invalid');
  const sharedPhone=person(80,'Otro Teléfono','OTHE123456','0034 611234567','otro@example.invalid');
  const cols=['id','full_name','document_number','document_type','nationality','birth_date','address','city','postal_code','phone','email','updated_at'];
  for(const x of [a,same,twin,onlyDraft,shared,onlyFuture,onlyCancelled,placeholder,sharedPhone])
   await db.query('insert into public.customers('+cols.join(',')+') values('+cols.map((_,i)=>'$'+(i+1)).join(',')+')',cols.map(k=>x[k]??null));
  for(const [r,personId,status,offset,driver,payload] of [
   [100,30,'draft',2,null,{}],[101,10,'returned',-35,260,{customer_address:a.address,customer_address_parts:{street:'Camino de Prueba',number:'15',city:'Modelo',postal_code:'29000',card_number:'NOT RETURNED'}}],
   [102,11,'returned',-40,null,{}],[103,20,'delivered',-3,261,{}],[104,40,'confirmed',-1,null,{}],
   [105,50,'confirmed',30,null,{}],[106,60,'cancelled',-3,null,{}],[107,70,'returned',-1,null,{}]
  ])await db.query('insert into public.contracts values($1,$2,$3,$4,current_date+$5::integer, now() - interval \'90 days\', $6::jsonb)',
   [uuid(r),uuid(personId),driver?uuid(driver):null,status,offset,JSON.stringify(payload)]);
  await db.query("insert into public.drivers(id,customer_id,full_name,is_main_driver,licence_number,licence_country,issue_date,expiry_date) values($1,$2,'José de Prueba',true,'ACTUAL999','España',current_date-700,current_date+700),($3,$4,'Jose de Prueba',true,'EXPIRED777','España',current_date-900,current_date-1)",[uuid(260),uuid(10),uuid(261),uuid(20)]);
  await db.exec(ddl);
  await db.exec(searchDdl);
  await db.exec("set role authenticated; set app.fixture_uid='"+uuid(1)+"'; set app.fixture_role='employee';");
  const f=async (p=null,e=null,n=null,id=100)=>(await db.query('select public.app_find_returning_customer($1,$2,$3,$4) as result',
     [uuid(id),p,e,n])).rows[0].result;
  const byPhone=await f('600123456');
  assert.equal(byPhone.status,'match');
  assert.equal(byPhone.customer.customer_id,a.id,'reconcile identical document+birth+name, select latest');
  assert.equal(byPhone.customer.customer_address_parts.street,'Camino de Prueba');
  assert.equal(byPhone.customer.customer_address_parts.card_number,undefined);
  assert.equal(byPhone.customer.driving_license,'ACTUAL999');
  assert.equal((await f('0034 600 123 456')).customer.customer_id,a.id);
  assert.equal((await f(null,' UNO@EXAMPLE.INVALID ')).customer.customer_id,a.id);
  assert.equal((await f(null,null,'José de Prueba')).status,'ambiguous');
  assert.equal((await f('600123456',null,'José de Prueba')).customer.customer_id,a.id);
  assert.equal((await f(null,null,'Correo Compartido')).customer.customer_id,shared.id);
  assert.equal((await f('600123456','dos@example.invalid')).status,'conflict');
  assert.equal((await f('600123456',null,'Nombre Diferente')).status,'conflict');
  assert.equal((await f(null,'dos@example.invalid')).status,'ambiguous');
  const ex=await f('611234567','dos@example.invalid','José de Prueba');
  assert.equal(ex.customer.customer_id,twin.id);
  assert.equal(ex.customer.expired_license,true);
  assert.equal(ex.customer.driving_license,undefined);
  for(const email of ['draft@example.invalid','future@example.invalid','cancelled@example.invalid','placeholder@example.invalid'])
   assert.equal((await f(null,email)).status,'none');
  assert.equal((await f('600123456',null,null,101)).status,'none','generated contracts not targets');
  assert.equal((await f('600123456',null,null,99999)).status,'none','unknown drafts not targets');
  assert.equal((await f('60012')).status,'none','no lookup from short fragment');
  assert.equal((await f(null,null,'José')).status,'none','no lookup from partial name');
  const search=async (field,query,selected=null,contract=100)=>(await db.query(
   'select public.app_search_reservation_customers($1,$2,$3,$4) as result',
   [uuid(contract),field,query,selected])).rows[0].result;
  const byName=await search('name','de pru Jose\u0301');
  assert.equal(byName.status,'suggestions');
  assert.deepEqual(byName.customers.map(c=>c.id),[a.id,twin.id]);
  assert.equal(byName.customers[0].phone_tail,'3456');
  assert.equal(byName.customers[0].masked_email,'u…@example.invalid');
  assert.equal(byName.customers[0].customer_address,undefined);
  assert.equal((await search(null,null,a.id)).customer.driving_license,'ACTUAL999');
  assert.equal((await search(null,null,twin.id)).customer.expired_license,true);
  assert.equal((await search('document','prob-123 456')).customer.customer_id,a.id);
  assert.equal((await search('document','prob-123')).status,'suggestions');
  assert.equal((await search('phone','60012')).status,'suggestions');
  for(const phone of ['600123456','0034 600 123 456','34600123456']){
   assert.equal((await search('phone',phone)).customer.customer_id,a.id);
  }
  assert.equal((await search('phone','611234567')).status,'suggestions');
  assert.equal((await search('email','otro@example.invalid')).customer.customer_id,sharedPhone.id);
  assert.equal((await search(null,null,placeholder.id)).status,'none');
  assert.equal((await search('name','José',null,101)).status,'none');
  await db.exec("set app.fixture_role='visitor'");
  await assert.rejects(()=>f('600123456'),e=>e.code==='42501');
  await assert.rejects(()=>search('name','José'),e=>e.code==='42501');
  await db.exec("reset role; set role anon");
  await assert.rejects(()=>f('600123456'),e=>e.code==='42501');
  await assert.rejects(()=>search('name','José'),e=>e.code==='42501');
  console.log('PASS: PostgreSQL migration, employee RLS, exact phone/email/name/document, masked partial suggestions, explicit selection, safe normalization, duplicate identity, conflict, eligible history, and protected anonymous invocation.');
 }finally{await db.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
