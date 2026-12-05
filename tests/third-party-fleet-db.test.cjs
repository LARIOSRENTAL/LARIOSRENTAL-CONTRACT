const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require(process.env.PGLITE_PATH||'@electric-sql/pglite');
const f=path.join(__dirname,'../supabase/migrations/20261205183000_third_party_fleet.sql');
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
(async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
   create role anon; create role authenticated;
   create schema auth;
   create function auth.uid() returns uuid language sql as $$select nullif(current_setting('app.fixture_actor',true),'')::uuid$$;
   create function public.app_current_role() returns text language sql as $$select current_setting('app.fixture_role',true)$$;
   create table public.vehicles (id uuid primary key, registration text, status text default 'available',
      created_at timestamptz not null default now(), retired_at timestamptz, retired_by uuid);
   create table public.contracts (id uuid primary key,vehicle_id uuid references public.vehicles(id),status text,
      delivery_date date, delivery_time time, return_date date, return_time time, app_payload jsonb);
   grant select,insert,update on public.vehicles,public.contracts to authenticated;`);
 await db.exec(fs.readFileSync(f,'utf8'));
 const now='2026-12-05T16:00:00Z';
 for(let i=1;i<=12;i++){
  const aged=i===2?'2026-11-25T16:00:00Z':i===10?'2026-12-01T10:00:00Z':'2026-11-01T10:00:00Z';
  await db.query('insert into public.vehicles(id,ownership_type,registration,status,created_at,third_party_active_since) values($1,$2,$3,$4,$5,$5)',
    [id(i),i===1?'owned':'third_party','FICT'+i,i===11?'rented':i===12?'sold':'available',aged]);
 }
 const rental=async (n,vehicle,status,d,r,plate,returned)=>db.query(
   'insert into public.contracts values($1,$2,$3,$4,time \'10:00\',$5,time \'10:00\',$6)',
   [id(n),vehicle?id(vehicle):null,status,d,r,JSON.stringify({vehicle_plate:plate,return_effective_at:returned})]);
 await rental(51,3,'returned','2026-11-25','2026-11-26',undefined,'2026-11-29T13:00:00Z');
 await rental(52,4,'returned','2026-11-10','2026-11-11',undefined,'2026-11-11T13:00:00Z');
 await rental(53,5,'confirmed','2026-11-11','2026-11-12'); // stale but never marked returned
 await rental(54,6,'draft','2026-12-08','2026-12-10');
 await rental(55,null,'draft','2026-12-08','2026-12-10','OTHER, FI CT-7');
 await rental(56,8,'cancelled','2026-12-10','2026-12-12'); // cancelled cannot keep it in fleet
 await rental(57,9,'returned',null,null,undefined,'not-known'); // cannot establish inactivity safely
 await rental(58,8,'draft','2026-11-05','2026-11-06'); // stale draft doesn't block expiry
 const count=(await db.query('select larios_fleet.expire_third_party_vehicles($1) n',[now])).rows[0].n;
 assert.equal(count,2);
 const x=(await db.query('select registration,status,third_party_archived_at from public.vehicles order by id')).rows;
 for(let i=0;i<x.length;i++){
  assert.equal(!!x[i].third_party_archived_at,[4,8].includes(i+1),'case '+(i+1));
  assert.equal(x[i].status,[4,8].includes(i+1)?'retired':i===10?'rented':i===11?'sold':'available');
 }
 assert.equal((await db.query('select count(*)::int n from public.contracts')).rows[0].n,8,'history kept');
 await assert.rejects(()=>rental(59,4,'draft','2026-12-06','2026-12-07'),e=>e.code==='23514');
 await assert.rejects(()=>rental(60,null,'draft','2026-12-06','2026-12-07','FICT 4'),e=>e.code==='23514');
 await assert.rejects(()=>db.query("update public.contracts set delivery_date=date '2026-12-06' where id=$1",[id(58)]),e=>e.code==='23514');
 await db.query("update public.contracts set app_payload='{\"note\":\"historical update\"}' where id=$1",[id(52)]);
 await db.exec("set role authenticated; set app.fixture_actor='"+id(100)+"'; set app.fixture_role='employee';");
 await assert.rejects(()=>db.query('select public.app_reactivate_third_party_vehicle($1)',[id(4)]),e=>e.code==='42501');
 await assert.rejects(()=>db.query("update public.vehicles set ownership_type='third_party' where id=$1",[id(1)]),e=>e.code==='42501');
 await db.exec("set app.fixture_role='admin'");
 assert.equal((await db.query('select public.app_reactivate_third_party_vehicle($1) ok',[id(4)])).rows[0].ok,true);
 assert.equal((await db.query('select public.app_reactivate_third_party_vehicle($1) ok',[id(12)])).rows[0].ok,false);
 await rental(61,4,'draft','2026-12-06','2026-12-07');
 const r=(await db.query('select status,third_party_archived_at from public.vehicles where id=$1',[id(4)])).rows[0];
 assert.equal(r.status,'available');assert.equal(r.third_party_archived_at,null);
 console.log('PASS expiry threshold, last return clock, future and open rentals, plate-only links, history, roles and manual reuse');
 }finally{await db.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
