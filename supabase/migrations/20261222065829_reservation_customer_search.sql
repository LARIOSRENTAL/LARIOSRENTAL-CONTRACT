-- Search the customer directory from an office draft, returning masked suggestions
-- and only loading personal details for an exact match or an explicit selection.
create function public.app_search_reservation_customers(
  p_contract_id uuid, p_field text default null, p_query text default null,
  p_customer_id uuid default null
) returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $customer_search$
declare
  input text := btrim(coalesce(p_query,''));
  search_key text;
  exact_key text;
  exact_count integer;
  v_customer_id uuid := p_customer_id;
  suggestions jsonb;
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.app_current_role(),'') not in ('employee','admin') then
    raise exception 'Se requiere una cuenta de la oficina' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.contracts r where r.id=p_contract_id and r.status='draft'
  ) then return '{"status":"none"}'::jsonb; end if;

  if v_customer_id is null then
    if length(input)>160 then return '{"status":"none"}'::jsonb; end if;
    case p_field
      when 'name' then
        search_key := regexp_replace(
          translate(lower(normalize(input,nfc)),'áàäâãåéèëêíìïîóòöôõúùüûñçýÿ','aaaaaaeeeeiiiiooooouuuuncyy'),
          '[[:space:]]+', ' ', 'g');
        if length(search_key)<3 or search_key !~ '[[:alpha:]]' then return '{"status":"none"}'::jsonb; end if;
      when 'phone' then
        if input !~ '^([+]|00)?[0-9][0-9[:space:]().-]*$' then return '{"status":"none"}'::jsonb; end if;
        search_key := regexp_replace(input,'[^0-9]','','g');
        if left(input,2)='00' then search_key:=substr(search_key,3); end if;
        if length(search_key) not between 4 and 15 then return '{"status":"none"}'::jsonb; end if;
        exact_key := case
          when input !~ '^([+]|00)' and length(search_key)=9 then '34'||search_key
          when input !~ '^([+]|00)' and length(search_key)<10 then null
          when search_key ~ '^[1-9][0-9]{7,14}$' then search_key end;
      when 'document' then
        search_key := regexp_replace(upper(normalize(input,nfkc)),'[^A-Z0-9]','','g');
        if length(search_key)<4 then return '{"status":"none"}'::jsonb; end if;
        if length(search_key)>=5 and search_key !~ '^([0-9])\1+$'
           and search_key not in ('PENDIENTE','DESCONOCIDO','INVALIDO','SINNUMERO','DEFAULT') then
          exact_key := search_key;
        end if;
      when 'email' then
        search_key := lower(input);
        if length(search_key)<3 then return '{"status":"none"}'::jsonb; end if;
        if search_key ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then exact_key:=search_key; end if;
      else return '{"status":"none"}'::jsonb;
    end case;

    with normalized as (
      select c.id, c.full_name, c.email, c.birth_date, c.document_type, c.nationality, c.updated_at,
        btrim(regexp_replace(
          translate(lower(normalize(c.full_name,nfc)),'áàäâãåéèëêíìïîóòöôõúùüûñçýÿ','aaaaaaeeeeiiiiooooouuuuncyy'),
          '[[:space:]]+', ' ', 'g')) as name_key,
        regexp_replace(upper(normalize(coalesce(c.document_number,''),nfkc)),'[^A-Z0-9]','','g') as doc_key,
        regexp_replace(btrim(c.phone),'[^0-9]','','g') as phone_digits,
        btrim(c.phone) as phone
      from public.customers c
    ), keys as (
      select *,
        case
          when phone !~ '^([+]|00)?[0-9][0-9[:space:]().-]*$' then null
          when left(phone,2)='00' then substr(phone_digits,3)
          when left(phone,1)<>'+' and length(phone_digits)=9 then '34'||phone_digits
          when left(phone,1)='+' or length(phone_digits)>=10 then phone_digits
        end as phone_key,
        lower(btrim(email)) as email_key,
        case when birth_date is not null and length(doc_key)>=5 and doc_key !~ '^([0-9])\1+$'
              and doc_key not in ('PENDIENTE','DESCONOCIDO','INVALIDO','SINNUMERO','DEFAULT')
             then 'v:'||jsonb_build_array(doc_key,name_key,birth_date,lower(coalesce(document_type,'')),lower(coalesce(nationality,'')))::text
             else 'u:'||id::text end as identity
      from normalized
      where name_key ~ '[[:alpha:]]' and name_key not in ('pendiente','pendiente larios rental','integracion integracion','larios rental')
    ), matches as (
      select *, coalesce(exact_key=case p_field when 'document' then doc_key when 'phone' then phone_key
                         when 'email' then email_key end,false) as exact
      from keys
      where case p_field
        when 'name' then not exists (
          select 1 from regexp_split_to_table(search_key,' ') as part where strpos(name_key,part)=0
        )
        when 'phone' then phone_key=exact_key or strpos(phone_key,search_key)>0
        when 'document' then strpos(doc_key,search_key)>0
        when 'email' then strpos(email_key,search_key)>0
      end
    ), unique_matches as materialized (
      select distinct on (identity) * from matches order by identity,exact desc,updated_at desc nulls last,id
    ), first_matches as (
      select * from unique_matches order by exact desc,name_key,id limit 8
    )
    select (select count(*) from unique_matches where exact),
      (select id from first_matches where exact limit 1),
      (select jsonb_agg(jsonb_build_object(
        'id', id, 'name', btrim(full_name), 'phone_tail', nullif(right(phone_digits,4),''),
        'document_tail', nullif(right(doc_key,4),''),
        'masked_email', case when strpos(email_key,'@')>1
                           then left(email_key,1)||'…'||substr(email_key,strpos(email_key,'@')) end
      ) order by exact desc,name_key,id) from first_matches)
    into exact_count,v_customer_id,suggestions;

    if exact_count<>1 then
      if suggestions is null then return '{"status":"none"}'::jsonb; end if;
      return jsonb_build_object('status','suggestions','customers',suggestions);
    end if;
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
  left join lateral (
    select r.main_driver_id,r.app_payload from public.contracts r
     where r.customer_id=c.id and r.id<>p_contract_id
       and r.status in ('confirmed','delivered','returned','collected')
       and coalesce(r.delivery_date,(r.created_at at time zone 'Europe/Madrid')::date)
           <= (now() at time zone 'Europe/Madrid')::date
     order by r.delivery_date desc nulls last,r.created_at desc nulls last,r.id
     limit 1
  ) prior on true
  left join lateral (
    select d.licence_number,d.licence_country,d.issue_date,d.expiry_date
    from public.drivers d
    where d.customer_id=c.id and d.is_main_driver is true
      and btrim(regexp_replace(
        translate(lower(normalize(d.full_name,nfc)),'áàäâãåéèëêíìïîóòöôõúùüûñçýÿ','aaaaaaeeeeiiiiooooouuuuncyy'),
        '[[:space:]]+', ' ', 'g')) =
          btrim(regexp_replace(
        translate(lower(normalize(c.full_name,nfc)),'áàäâãåéèëêíìïîóòöôõúùüûñçýÿ','aaaaaaeeeeiiiiooooouuuuncyy'),
        '[[:space:]]+', ' ', 'g'))
    order by (d.id=prior.main_driver_id) desc nulls last,d.updated_at desc nulls last,d.id
    limit 1
  ) d on true
  where c.id=v_customer_id
    and c.full_name ~ '[[:alpha:]]'
    and lower(regexp_replace(btrim(c.full_name),'[[:space:]]+', ' ', 'g'))
        not in ('pendiente','pendiente larios rental','integracion integracion','larios rental');

  if v_result is null then return '{"status":"none"}'::jsonb; end if;
  return jsonb_build_object('status','match','customer',v_result,'customers',coalesce(suggestions,'[]'::jsonb));

end;
$customer_search$;

revoke all on function public.app_search_reservation_customers(uuid,text,text,uuid) from public,anon;
grant execute on function public.app_search_reservation_customers(uuid,text,text,uuid) to authenticated;
