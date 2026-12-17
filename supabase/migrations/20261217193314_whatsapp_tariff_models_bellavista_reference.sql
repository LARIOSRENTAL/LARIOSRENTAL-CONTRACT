-- The tariff model is authoritative for the selected group. Keep this mapping in
-- the database because both automatic WhatsApp imports and manual pastes pass
-- through the inbox normalisation triggers.
create or replace function larios_import.whatsapp_tariff_model(p_raw text)
returns jsonb
language plpgsql
immutable
set search_path to 'pg_catalog'
as $function$
declare
  v text := upper(translate(coalesce(p_raw,''),
    'ÁÉÍÓÚÜÑáéíóúüñ','AEIOUUNaeiouun'));
begin
  if v ~ '(^|[^A-Z0-9])AYGO([^A-Z0-9]|$)' then return jsonb_build_object('group','A','model','TOYOTA AYGO'); end if;
  if v ~ '(^|[^A-Z0-9])PICANTO([^A-Z0-9]|$)' then return jsonb_build_object('group','B','model','KIA PICANTO'); end if;
  if v ~ '(^|[^A-Z0-9])((PEUGEOT[[:space:]]+)?208|IBIZA)([^A-Z0-9]|$)' then
    return jsonb_build_object('group','C','model',case when v ~ '208' then 'PEUGEOT 208' else 'SEAT IBIZA' end);
  end if;
  if v ~ '(^|[^A-Z0-9])LEON([^A-Z0-9]|$)' then return jsonb_build_object('group','D','model','SEAT LEON'); end if;
  if v ~ '(^|[^A-Z0-9])SCALA([^A-Z0-9]|$)' then return jsonb_build_object('group','F','model','SKODA SCALA'); end if;
  if v ~ '(^|[^A-Z0-9])PASSAT([^A-Z0-9]|$)' then return jsonb_build_object('group','G','model','VOLKSWAGEN PASSAT'); end if;
  if v ~ '(^|[^A-Z0-9])QASHQAI([^A-Z0-9]|$)' then return jsonb_build_object('group','G','model','NISSAN QASHQAI'); end if;
  if v ~ '(^|[^A-Z0-9])VIVARO([^A-Z0-9]|$)' then return jsonb_build_object('group','H','model','OPEL VIVARO'); end if;
  if v ~ '(^|[^A-Z0-9])TOURAN([^A-Z0-9]|$)' then return jsonb_build_object('group','I','model','VOLKSWAGEN TOURAN'); end if;
  if v ~ '(^|[^A-Z0-9])JOGGER([^A-Z0-9]|$)' then return jsonb_build_object('group','I','model','DACIA JOGGER'); end if;
  if v ~ '(^|[^A-Z0-9])CLIO([^A-Z0-9]|$)' then return jsonb_build_object('group','J','model','RENAULT CLIO AUT.'); end if;
  if v ~ '(^|[^A-Z0-9])FABIA([^A-Z0-9]|$)' then return jsonb_build_object('group','J','model','SKODA FABIA'); end if;
  if v ~ '(^|[^A-Z0-9])C4([^A-Z0-9]|$)' then return jsonb_build_object('group','K','model','CITROEN C4 AUT.'); end if;
  if v ~ '(^|[^A-Z0-9])(MINI[[:space:]]+COOPER([[:space:]]+CABRIO)?|COOPER[[:space:]]+CABRIO)([^A-Z0-9]|$)' then
    return jsonb_build_object('group','L','model','MINI COOPER CABRIO');
  end if;
  if v ~ '(^|[^A-Z0-9])CLA[[:space:]-]*220([^A-Z0-9]|$)' then return jsonb_build_object('group','Q','model','MERCEDES-BENZ CLA 220'); end if;
  if v ~ '(^|[^A-Z0-9])YAMAHA[[:space:]]+NEOS([[:space:]]+50[[:space:]]*CC)?([^A-Z0-9]|$)' then
    return jsonb_build_object('group','50cc','model','YAMAHA NEOS 50CC');
  end if;
  if v ~ '(^|[^A-Z0-9])(PEUGEOT[[:space:]]+)?TWEET([[:space:]]+125[[:space:]]*CC)?([^A-Z0-9]|$)' then
    return jsonb_build_object('group','125cc','model','PEUGEOT TWEET 125CC');
  end if;
  if v ~ '(^|[^A-Z0-9])E[[:space:]-]?BIKE([^A-Z0-9]|$)' then return jsonb_build_object('group','E-BIKE','model','E-BIKE'); end if;
  if v ~ '(^|[^A-Z0-9])BICICLETA([^A-Z0-9]|$)' then return jsonb_build_object('group','BICICLETA','model','BICICLETA'); end if;
  return '{}'::jsonb;
end
$function$;

-- Bellavista, Chinitas Bellavista and Javier Caparros are the same commission
-- partner. Prefer the existing Javier Caparros row, without inventing a second
-- collaborator or changing its configured percentage.
do $block$
declare
  v_collaborator_id uuid;
  v_alias text;
begin
  select c.id into v_collaborator_id
  from public.collaborators c
  where c.active and (
    public.lr_normalize_partner_name(c.name) in
      ('JAVIER CAPARROS','CHINITAS BELLAVISTA','CHINITAS BOUTIQUE BELLAVISTA','BELLAVISTA')
    or public.lr_normalize_partner_name(c.name) like '%JAVIER CAPARROS%'
    or public.lr_normalize_partner_name(c.name) like '%BELLAVISTA%'
  )
  order by case
    when public.lr_normalize_partner_name(c.name)='JAVIER CAPARROS' then 0
    when public.lr_normalize_partner_name(c.name) like '%JAVIER CAPARROS%' then 1
    when public.lr_normalize_partner_name(c.name) like '%CHINITAS%BELLAVISTA%' then 2
    else 3 end, c.name
  limit 1;

  if v_collaborator_id is not null then
    foreach v_alias in array array[
      'BELLAVISTA','CHINITAS BELLAVISTA','CHINITAS BOUTIQUE BELLAVISTA',
      'JAVIER CAPARROS','JAVIER CAPARRÓS'
    ] loop
      insert into public.collaborator_aliases(collaborator_id,alias,normalized_alias)
      values(v_collaborator_id,v_alias,public.lr_normalize_partner_name(v_alias))
      on conflict (normalized_alias) do update
      set collaborator_id=excluded.collaborator_id,alias=excluded.alias;
    end loop;
  end if;
end
$block$;

create or replace function larios_import.finalize_whatsapp_reservation_candidate()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'larios_import', 'public'
as $function$
declare
  v jsonb := coalesce(new.candidate, '{}'::jsonb);
  m text[];
  v_time time;
  v_pickup_date date;
  v_sent_local timestamp;
  v_reasons jsonb;
  v_reference text;
  v_model jsonb;
  v_partner_name text;
  v_norm text := upper(translate(coalesce(new.raw_text,''),
    'ÁÉÍÓÚÜÑáéíóúüñ','AEIOUUNaeiouun'));
  v_bellavista boolean;
begin
  if jsonb_typeof(v) <> 'object' or coalesce(v->>'kind','') <> 'booking_candidate' then
    return new;
  end if;

  m := regexp_match(coalesce(new.raw_text,''), '^[[:space:]]*([01]?[0-9]|2[0-3])[[:space:]]*,[[:space:]]*([0-5][0-9])([^0-9]|$)');
  if m is not null then
    v_time := make_time(m[1]::integer, m[2]::integer, 0);
    v := jsonb_set(v, '{pickup_time}', to_jsonb(to_char(v_time,'HH24:MI')), true);
    if coalesce((v->>'vehicle_quantity')::integer, 1) = m[2]::integer
       or coalesce((v->>'vehicle_quantity')::integer, 1) > 10 then
      v := jsonb_set(v, '{vehicle_quantity}', '1'::jsonb, true);
    end if;
    if nullif(v->>'pickup_date','') is null then
      v_sent_local := coalesce(new.sent_at at time zone 'Europe/Madrid', now() at time zone 'Europe/Madrid');
      v_pickup_date := v_sent_local::date;
      if v_time <= v_sent_local::time then v_pickup_date := v_pickup_date + 1; end if;
      v := jsonb_set(v, '{pickup_date}', to_jsonb(v_pickup_date::text), true);
    end if;
  end if;

  v_model := larios_import.whatsapp_tariff_model(new.raw_text);
  if nullif(v_model->>'group','') is not null then
    v := jsonb_set(v, '{vehicle_group}', to_jsonb(v_model->>'group'), true);
    v := jsonb_set(v, '{vehicle_model_hint}', to_jsonb(v_model->>'model'), true);
  end if;

  -- The room remains a reservation/contract reference. It is not part of the
  -- delivery location and it must survive contract generation.
  m := regexp_match(coalesce(new.raw_text,''), '(?i)hab(?:itaci[oó]n)?[[:space:].#:-]*([0-9]{1,5})');
  if m is not null then
    v_reference := 'HABITACIÓN ' || m[1];
    v := jsonb_set(v, '{customer_reference_hint}', to_jsonb(v_reference), true);
  end if;
  m := regexp_match(coalesce(new.raw_text,''), '(?i)sr\.?[[:space:]]+([[:alpha:]ÁÉÍÓÚÜÑáéíóúüñ -]{4,})([[:space:]]*$|[[:space:]]*\n)');
  if m is not null then
    v := jsonb_set(v, '{customer_name_hint}', to_jsonb(upper(btrim(m[1]))), true);
  end if;

  v_bellavista := v_norm ~ '(^|[^A-Z0-9])(BELLAVISTA|CHINITAS[[:space:]]+(BOUTIQUE[[:space:]]+)?BELLAVISTA|JAVIER[[:space:]]+CAPARROS)([^A-Z0-9]|$)';
  if v_bellavista then
    select c.name into v_partner_name
    from public.collaborator_aliases a
    join public.collaborators c on c.id=a.collaborator_id
    where c.active and a.normalized_alias in
      ('BELLAVISTA','CHINITAS BELLAVISTA','CHINITAS BOUTIQUE BELLAVISTA','JAVIER CAPARROS')
    order by case when public.lr_normalize_partner_name(c.name)='JAVIER CAPARROS' then 0 else 1 end
    limit 1;
    if v_partner_name is not null then
      v := jsonb_set(v, '{agency_hint}', to_jsonb(v_partner_name), true);
      v := jsonb_set(v, '{agency_resolution_source}', to_jsonb('bellavista_alias'::text), true);
      v := jsonb_set(v, '{commission_excluded}', 'false'::jsonb, true);
      v := v-'commission_exclusion_reason';
    end if;
    if nullif(v->>'pickup_location_hint','') is null
       or public.lr_normalize_partner_name(v->>'pickup_location_hint') in
          ('BELLAVISTA','CHINITAS BELLAVISTA','CHINITAS BOUTIQUE BELLAVISTA','JAVIER CAPARROS') then
      v := jsonb_set(v, '{pickup_location_hint}', to_jsonb('Bellavista'::text), true);
    end if;
    if nullif(v->>'return_location_hint','') is null
       or public.lr_normalize_partner_name(v->>'return_location_hint') in
          ('BELLAVISTA','CHINITAS BELLAVISTA','CHINITAS BOUTIQUE BELLAVISTA','JAVIER CAPARROS') then
      v := jsonb_set(v, '{return_location_hint}', to_jsonb(coalesce(nullif(v->>'pickup_location_hint',''),'Bellavista')), true);
    end if;
  end if;

  if jsonb_typeof(v->'review_reasons') = 'array' then
    select coalesce(jsonb_agg(to_jsonb(r.value) order by r.ordinality), '[]'::jsonb)
      into v_reasons
    from jsonb_array_elements_text(v->'review_reasons') with ordinality as r(value, ordinality)
    where not (
      (nullif(v->>'pickup_time','') is not null and translate(lower(r.value),'áéíóúüñ','aeiouun') like '%falta hora%')
      or (nullif(v->>'vehicle_group','') is not null and translate(lower(r.value),'áéíóúüñ','aeiouun') like '%falta grupo%')
      or (nullif(v->>'pickup_date','') is not null and translate(lower(r.value),'áéíóúüñ','aeiouun') like '%falta fecha%')
    );
    v := jsonb_set(v, '{review_reasons}', coalesce(v_reasons,'[]'::jsonb), true);
  end if;

  new.candidate := v;
  return new;
end
$function$;

comment on function larios_import.finalize_whatsapp_reservation_candidate()
is 'Final reservation pass: tariff-model groups, Bellavista collaborator/location, comma times and persistent room references.';

-- app_save_contract historically replaces app_payload. Protect a reference that
-- already belongs to the reservation when a later contract payload omits it.
create or replace function larios_import.preserve_contract_reference()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $function$
declare
  v_reference text := nullif(btrim(coalesce(old.app_payload->>'reservation_detail','')),'');
  v_customer_reference text := nullif(btrim(coalesce(old.app_payload->>'customer_reference_hint','')),'');
begin
  if v_reference is not null and nullif(btrim(coalesce(new.app_payload->>'reservation_detail','')),'') is null then
    new.app_payload := jsonb_set(coalesce(new.app_payload,'{}'::jsonb),'{reservation_detail}',to_jsonb(v_reference),true);
  end if;
  if v_customer_reference is not null and nullif(btrim(coalesce(new.app_payload->>'customer_reference_hint','')),'') is null then
    new.app_payload := jsonb_set(coalesce(new.app_payload,'{}'::jsonb),'{customer_reference_hint}',to_jsonb(v_customer_reference),true);
  end if;
  return new;
end
$function$;

drop trigger if exists preserve_contract_reference on public.contracts;
create trigger preserve_contract_reference
before update of app_payload on public.contracts
for each row execute function larios_import.preserve_contract_reference();
