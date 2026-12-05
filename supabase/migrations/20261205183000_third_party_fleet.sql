alter table public.vehicles
  add column ownership_type text not null default 'owned' check (ownership_type in ('owned','third_party')),
  add column third_party_active_since timestamptz,
  add column third_party_archived_at timestamptz;
create index vehicles_third_party_sweep_idx on public.vehicles (id)
  where ownership_type='third_party' and status='available' and third_party_archived_at is null;

create schema if not exists larios_fleet;
revoke all on schema larios_fleet from public, anon, authenticated;

-- Existing owners keep their former semantics; only administrators declare ownership.
create function larios_fleet.vehicle_ownership_guard() returns trigger
language plpgsql set search_path='' as $f$
begin
  if tg_op='INSERT' then
    if current_user in ('authenticated','anon') and (
        (new.ownership_type='third_party' and public.app_current_role() is distinct from 'admin') or
        new.third_party_archived_at is not null or new.third_party_active_since is not null) then
      raise exception 'Solo un administrador puede dar de alta un vehículo de terceros' using errcode='42501';
    end if;
    if new.ownership_type='third_party' then
      new.third_party_active_since:=coalesce(new.third_party_active_since,now());
    end if;
    return new;
  end if;
  if current_user in ('authenticated','anon') and
     (new.third_party_archived_at is distinct from old.third_party_archived_at or
      new.third_party_active_since is distinct from old.third_party_active_since or
      (new.ownership_type is distinct from old.ownership_type and public.app_current_role() is distinct from 'admin') or
      (old.third_party_archived_at is not null and
         (new.ownership_type is distinct from old.ownership_type or new.status is distinct from old.status))) then
    raise exception 'Para volver a utilizarlo, pulsa Reactivar en flota' using errcode='42501';
  end if;
  if new.ownership_type='third_party' and old.ownership_type is distinct from 'third_party' then
    new.third_party_active_since:=now();
  elsif new.ownership_type='owned' then
    new.third_party_active_since:=null;
    new.third_party_archived_at:=null;
  end if;
  -- Status recalculation for a historical rental must not silently unarchive it.
  if new.third_party_archived_at is not null and new.status='available' then new.status:='retired'; end if;
  return new;
end $f$;
create trigger zz_guard_third_party_ownership before insert or update on public.vehicles
for each row execute function larios_fleet.vehicle_ownership_guard();

-- Return-effective timestamps come from the office or the originating WhatsApp.
-- Do not read updated_at; edits after return cannot make a vehicle look newly rented.
create function larios_fleet.recorded_return(p_raw text) returns timestamptz
language plpgsql stable set search_path='' as $f$
begin
  if p_raw is null or p_raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?(Z|[+-][0-9]{2}(:?[0-9]{2})?)$'
    then return null; end if;
  return p_raw::timestamptz;
exception when datetime_field_overflow or invalid_datetime_format then return null;
end $f$;

create function larios_fleet.expire_third_party_vehicles(p_now timestamptz default now()) returns integer
language plpgsql set search_path='' as $f$
declare
  v record; matches record; archived integer:=0;
  cutoff timestamptz:=p_now-interval '240 hours';
  today_madrid date:=(p_now at time zone 'Europe/Madrid')::date;
  touched integer;
begin
  if p_now is null then return 0; end if;
  for v in select id,registration,created_at,third_party_active_since from public.vehicles
    where ownership_type='third_party' and third_party_archived_at is null and status='available'
      and greatest(created_at,third_party_active_since)<cutoff
    order by id for update skip locked
  loop
    -- A currently open contract or an assigned future draft always wins. Also
    -- protect plate-only assignments and multi-unit rows without a vehicle_id.
    select coalesce(bool_or(
        c.status in ('confirmed','delivered','rented') or
        (c.status='draft' and (c.delivery_date is null or c.delivery_date>=today_madrid or c.return_date>=today_madrid))
      ),false) as has_open,
      max(greatest(
        coalesce(larios_fleet.recorded_return(c.app_payload->>'return_effective_at'),
         (c.return_date+coalesce(c.return_time,time '23:59:59')) at time zone 'Europe/Madrid'),
        (c.delivery_date+coalesce(c.delivery_time,time '23:59:59')) at time zone 'Europe/Madrid'
      )) filter (where c.status in ('returned','collected')) as last_rental,
      coalesce(bool_or(c.status in ('returned','collected') and c.delivery_date is null and c.return_date is null
          and larios_fleet.recorded_return(c.app_payload->>'return_effective_at') is null),false) as unknown_history
    into matches from public.contracts c
    where c.vehicle_id=v.id or exists (
      select 1 from regexp_split_to_table(coalesce(c.app_payload->>'vehicle_plate',''),'[,;|/]') p(plate)
      where regexp_replace(upper(p.plate),'[^A-Z0-9]','','g')<>''
        and regexp_replace(upper(p.plate),'[^A-Z0-9]','','g') =
            regexp_replace(upper(coalesce(v.registration,'')),'[^A-Z0-9]','','g')
    );
    if not matches.has_open and not matches.unknown_history and
       greatest(v.created_at,v.third_party_active_since,matches.last_rental)<cutoff then
      update public.vehicles set status='retired',retired_at=p_now,retired_by=null,third_party_archived_at=p_now
        where id=v.id and status='available' and ownership_type='third_party' and third_party_archived_at is null;
      get diagnostics touched=row_count;
      archived:=archived+touched;
    end if;
  end loop;
  return archived;
end $f$;

create function public.app_reactivate_third_party_vehicle(p_vehicle_id uuid) returns boolean
language plpgsql security definer set search_path='' as $f$
begin
  if auth.uid() is null or public.app_current_role() is distinct from 'admin' then
    raise exception 'Solo un administrador puede reactivar vehículos' using errcode='42501';
  end if;
  update public.vehicles set third_party_archived_at=null,third_party_active_since=now(),
    status='available',retired_at=null,retired_by=null
    where id=p_vehicle_id and status='retired' and ownership_type='third_party' and third_party_archived_at is not null;
  return found;
end $f$;
revoke all on function public.app_reactivate_third_party_vehicle(uuid) from public, anon;
grant execute on function public.app_reactivate_third_party_vehicle(uuid) to authenticated;
revoke all on function larios_fleet.expire_third_party_vehicles(timestamptz) from public, anon, authenticated;

-- Synchronize new assignments with the scheduler. Ignore existing history;
-- old contracts and messages may still be inspected or closed normally.
create function larios_fleet.guard_archived_third_party_assignment() returns trigger
language plpgsql set search_path='' as $f$
declare x record;
begin
  if new.status not in ('draft','confirmed','delivered','rented') then return new; end if;
  if tg_op='UPDATE' and new.vehicle_id is not distinct from old.vehicle_id
     and new.app_payload->>'vehicle_plate' is not distinct from old.app_payload->>'vehicle_plate'
     and (old.status in ('confirmed','delivered','rented') or
       (old.status='draft' and new.status='draft' and new.delivery_date is not distinct from old.delivery_date
          and new.return_date is not distinct from old.return_date)) then return new; end if;
  for x in select v.third_party_archived_at
    from public.vehicles v where v.ownership_type='third_party' and
      (v.id=new.vehicle_id or exists(
        select 1 from regexp_split_to_table(coalesce(new.app_payload->>'vehicle_plate',''),'[,;|/]') p(plate)
        where regexp_replace(upper(p.plate),'[^A-Z0-9]','','g')<>''
          and regexp_replace(upper(p.plate),'[^A-Z0-9]','','g')=regexp_replace(upper(coalesce(v.registration,'')),'[^A-Z0-9]','','g')))
    order by v.id for share of v
  loop
    if x.third_party_archived_at is not null then
      raise exception 'Este vehículo de terceros está archivado. Reactívalo en Vehículos antes de asignarlo.' using errcode='23514';
    end if;
  end loop;
  return new;
end $f$;
create trigger zzzz_guard_archived_third_party_assignment before insert or update of vehicle_id,status,app_payload,delivery_date,return_date on public.contracts
for each row execute function larios_fleet.guard_archived_third_party_assignment();
