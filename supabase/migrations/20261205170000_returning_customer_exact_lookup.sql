-- A read-only, reservation-bound returning-customer lookup. Authentication and
-- table RLS are both preserved. Never return payment, consent or signature data.
create or replace function public.app_find_returning_customer(
  p_contract_id uuid, p_phone text default null, p_email text default null, p_name text default null
) returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $returning_customer$
declare
  phone_in text := nullif(btrim(p_phone), '');
  phone_key text;
  email_key text := nullif(lower(btrim(p_email)), '');
  name_key text := nullif(btrim(regexp_replace(
     translate(lower(p_name),'áàäâãåéèëêíìïîóòöôõúùüûñçýÿ','aaaaaaeeeeiiiiooooouuuuncyy'),
     '[[:space:]]+', ' ', 'g')), '');
  v_hits integer;
  v_matches integer;
  v_customer_id uuid;
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.app_current_role(),'') not in ('employee','admin') then
    raise exception 'Se requiere una cuenta de la oficina' using errcode = '42501';
  end if;
  if p_contract_id is null or not exists (
    select 1 from public.contracts r where r.id=p_contract_id and r.status='draft'
  ) then return '{"status":"none"}'::jsonb; end if;
  if length(phone_in)>36 or length(email_key)>254 or length(name_key)>160 then
    return '{"status":"none"}'::jsonb;
  end if;

  if phone_in is not null then
    if phone_in !~ '^([+]|00)?[0-9][0-9[:space:]().-]*$' then return '{"status":"none"}'::jsonb; end if;
    phone_key:=regexp_replace(phone_in,'[^0-9]','','g');
    if left(phone_in,2)='00' then phone_key:=substr(phone_key,3); end if;
    if length(phone_key)=9 and phone_in !~ '^([+]|00)' then phone_key:='34'||phone_key;
    elsif phone_in !~ '^([+]|00)' or phone_key !~ '^[1-9][0-9]{7,14}$' then
      return '{"status":"none"}'::jsonb;
    end if;
  end if;
  if email_key is not null and email_key !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    return '{"status":"none"}'::jsonb;
  end if;
  if name_key ~ '^(pendiente( larios rental)?|integracion integracion|larios rental)$' then name_key:=null; end if;
  if name_key is not null and (name_key !~ '[[:alpha:]]+[[:space:]]+[[:alpha:]]+' or length(name_key)<4) then
    return '{"status":"none"}'::jsonb;
  end if;
  if coalesce(phone_key,email_key,name_key) is null then return '{"status":"none"}'::jsonb; end if;

  with normalized as materialized (
    select c.id, c.updated_at, f.nk, lower(nullif(btrim(c.email),'')) as ek,
       case
         when btrim(c.phone) ~ '^([+]|00)?[0-9][0-9[:space:]().-]*$' and btrim(c.phone) !~ '^([+]|00)' and length(f.pd)=9
           then '34'||f.pd
         when btrim(c.phone) ~ '^00[0-9][0-9[:space:]().-]*$' and substr(f.pd,3) ~ '^[1-9][0-9]{7,14}$'
           then substr(f.pd,3)
         when btrim(c.phone) ~ '^[+][0-9][0-9[:space:]().-]*$' and f.pd ~ '^[1-9][0-9]{7,14}$'
           then f.pd
       end as pk,
       -- Historical imports may contain duplicate rows of the SAME identity.
       -- Only collapse matching full name plus a substantive, same document and
       -- matching birth date and nationality/type; else distinct by UUID.
       case when c.birth_date is not null and length(f.dk)>=5 and f.dk !~ '^([0-9])\1+$'
              and f.dk not in ('PENDIENTE','DESCONOCIDO','INVALIDO','SINNUMERO','DEFAULT')
            then 'v:'||jsonb_build_array(f.dk,f.nk,c.birth_date,lower(coalesce(c.document_type,'')), lower(coalesce(c.nationality,'')))::text
            else 'u:'||c.id::text end as identity
      from public.customers c
      cross join lateral (select
        btrim(regexp_replace(translate(lower(c.full_name),'áàäâãåéèëêíìïîóòöôõúùüûñçýÿ','aaaaaaeeeeiiiiooooouuuuncyy'),'[[:space:]]+', ' ', 'g')) as nk,
        regexp_replace(coalesce(c.phone,''),'[^0-9]','','g') as pd,
        regexp_replace(upper(coalesce(c.document_number,'')),'[^A-Z0-9]','','g') as dk
      ) f
     where f.nk not in ('pendiente','pendiente larios rental','integracion integracion','larios rental')
       and f.nk ~ '[[:alpha:]]+[[:space:]]+[[:alpha:]]+'
       and exists (
         select 1 from public.contracts prior
         where prior.customer_id=c.id and prior.id<>p_contract_id
           and prior.status in ('confirmed','delivered','returned','collected')
           and coalesce(prior.delivery_date, (prior.created_at at time zone 'Europe/Madrid')::date)
                   <= (now() at time zone 'Europe/Madrid')::date
       )
  ), hits as (
    select * from normalized where pk=phone_key or ek=email_key or nk=name_key
  ), matches as (
    select * from hits where (phone_key is null or pk=phone_key)
                         and (email_key is null or ek=email_key)
                         and (name_key is null or nk=name_key)
  )
  select (select count(*) from hits),
         (select count(distinct identity) from matches),
         (select id from matches order by updated_at desc nulls last,id limit 1)
    into v_hits,v_matches,v_customer_id;

  if v_matches=0 then
    return jsonb_build_object('status',case when v_hits>0 then 'conflict' else 'none' end);
  elsif v_matches<>1 then
    return '{"status":"ambiguous"}'::jsonb;
  end if;

  select jsonb_strip_nulls(jsonb_build_object(
    'customer_id',c.id, 'customer_name',nullif(btrim(c.full_name),''),
    'customer_document',nullif(btrim(c.document_number),''),
    'customer_phone',nullif(btrim(c.phone),''),
    'customer_email',nullif(btrim(c.email),''),
    'customer_nationality',nullif(btrim(c.nationality),''),
    'customer_birth_date',c.birth_date,'customer_address',nullif(btrim(c.address),''),
    'customer_address_parts',case
      when jsonb_typeof(prior.app_payload->'customer_address_parts')='object'
           and nullif(btrim(c.address),'')=nullif(btrim(prior.app_payload->>'customer_address'),'')
      then jsonb_strip_nulls(jsonb_build_object(
        'street',prior.app_payload->'customer_address_parts'->>'street',
        'number',prior.app_payload->'customer_address_parts'->>'number',
        'city',prior.app_payload->'customer_address_parts'->>'city',
        'postal_code',prior.app_payload->'customer_address_parts'->>'postal_code',
        'street_number',prior.app_payload->'customer_address_parts'->>'street_number',
        'city_postal',prior.app_payload->'customer_address_parts'->>'city_postal'))
      when nullif(btrim(c.city),'') is not null or nullif(btrim(c.postal_code),'') is not null
      then jsonb_strip_nulls(jsonb_build_object('street_number',nullif(btrim(c.address),''),
          'city',nullif(btrim(c.city),''),'postal_code',nullif(btrim(c.postal_code),'')))
    end,
    -- Do not autofill an expired licence that could be mistaken for valid.
    'driving_license',case when d.expiry_date >= (now() at time zone 'Europe/Madrid')::date then nullif(btrim(d.licence_number),'') end,
    'license_issued_by',case when d.expiry_date >= (now() at time zone 'Europe/Madrid')::date then nullif(btrim(d.licence_country),'') end,
    'license_issue',case when d.expiry_date >= (now() at time zone 'Europe/Madrid')::date then d.issue_date end,
    'license_expiry',case when d.expiry_date >= (now() at time zone 'Europe/Madrid')::date then d.expiry_date end,
    'expired_license',case when d.expiry_date < (now() at time zone 'Europe/Madrid')::date then true end
  )) into v_result
  from public.customers c
  join lateral (
    select r.main_driver_id,r.app_payload from public.contracts r
     where r.customer_id=c.id and r.id<>p_contract_id
       and r.status in ('confirmed','delivered','returned','collected')
       and coalesce(r.delivery_date,(r.created_at at time zone 'Europe/Madrid')::date)
           <= (now() at time zone 'Europe/Madrid')::date
     order by r.delivery_date desc nulls last,r.created_at desc nulls last,r.id
     limit 1
  ) prior on true
  left join public.drivers d on d.id=prior.main_driver_id and d.customer_id=c.id
         and d.is_main_driver is true
         and btrim(regexp_replace(translate(lower(d.full_name),'áàäâãåéèëêíìïîóòöôõúùüûñçýÿ','aaaaaaeeeeiiiiooooouuuuncyy'),'[[:space:]]+', ' ', 'g')) =
             btrim(regexp_replace(translate(lower(c.full_name),'áàäâãåéèëêíìïîóòöôõúùüûñçýÿ','aaaaaaeeeeiiiiooooouuuuncyy'),'[[:space:]]+', ' ', 'g'))
  where c.id=v_customer_id;

  if v_result is null then return '{"status":"none"}'::jsonb; end if;
  return jsonb_build_object('status','match','customer',v_result);
end;
$returning_customer$;

revoke all on function public.app_find_returning_customer(uuid,text,text,text) from public,anon;
grant execute on function public.app_find_returning_customer(uuid,text,text,text) to authenticated;
