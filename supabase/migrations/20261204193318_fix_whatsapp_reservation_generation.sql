-- Reservations and signed contracts are different lifecycle stages. A complete
-- WhatsApp booking must create a draft reservation even when contract generation
-- is intentionally deferred until handover/signature.

create or replace function larios_import.whatsapp_has_valid_time_expression(p_raw text)
returns boolean
language plpgsql
immutable
set search_path to 'pg_catalog'
as $function$
declare v text := lower(trim(coalesce(p_raw,'')));
begin
  if v = '' then return false; end if;
  if larios_import.whatsapp_relative_minutes(v) is not null then return true; end if;
  if v ~ '(^|[^0-9])([01]?[0-9]|2[0-3])[:.;h,][0-5][0-9]([^0-9]|$)' then return true; end if;
  if v ~ '(^|[^0-9])([01]?[0-9]|2[0-3])[[:space:]]*h([^a-z0-9]|$)' then return true; end if;
  if v ~ '^([01]?[0-9]|2[0-3])[[:space:]]+[0-5][0-9]([^0-9]|$)' then return true; end if;
  if v ~ '^[0-3]?[0-9][/.-][01]?[0-9]([/.-][0-9]{2,4})?[[:space:]]+([01]?[0-9]|2[0-3])[[:space:]]+[0-5][0-9]([^0-9]|$)' then return true; end if;
  if v ~ '^([01]?[0-9]|2[0-3])[0-5][0-9][1-9][[:space:]]*(bicis?|bicicletas?|e-?bikes?)([^a-z]|$)' then return true; end if;
  return false;
end
$function$;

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
begin
  if jsonb_typeof(v) <> 'object' or coalesce(v->>'kind','') <> 'booking_candidate' then
    return new;
  end if;

  -- Spanish WhatsApp shorthand: "14,45" means 14:45. Earlier parsers
  -- also interpreted the minute component as 45 vehicles; correct both fields.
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

  -- Toyota Aygo is the public tariff/web reference model for group A.
  if upper(translate(coalesce(new.raw_text,''),'ÁÉÍÓÚÜÑáéíóúüñ','AEIOUUNaeiouun'))
       ~ '(^|[^A-Z0-9])TOYOTA[[:space:]]+AYGO([^A-Z0-9]|$)' then
    v := jsonb_set(v, '{vehicle_group}', to_jsonb('A'::text), true);
    v := jsonb_set(v, '{vehicle_model_hint}', to_jsonb('TOYOTA AYGO'::text), true);
    v := jsonb_set(v, '{vehicle_quantity}', '1'::jsonb, true);
  end if;

  -- Preserve room as a reference and the named guest as customer data.
  m := regexp_match(coalesce(new.raw_text,''), '(?i)hab(?:itaci[oó]n)?[[:space:].#:-]*([0-9]{1,5})');
  if m is not null then
    v_reference := 'HABITACIÓN ' || m[1];
    v := jsonb_set(v, '{customer_reference_hint}', to_jsonb(v_reference), true);
  end if;
  m := regexp_match(coalesce(new.raw_text,''), '(?i)sr\.?[[:space:]]+([[:alpha:]ÁÉÍÓÚÜÑáéíóúüñ -]{4,})([[:space:]]*$|[[:space:]]*\n)');
  if m is not null then
    v := jsonb_set(v, '{customer_name_hint}', to_jsonb(upper(btrim(m[1]))), true);
  end if;

  -- Remove only deficiencies that this finalizer has actually resolved.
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

drop trigger if exists zzzzzzzzzzzzz_finalize_whatsapp_reservation_candidate on larios_import.whatsapp_inbox;
create trigger zzzzzzzzzzzzz_finalize_whatsapp_reservation_candidate
before insert or update of raw_text, candidate, sent_at on larios_import.whatsapp_inbox
for each row execute function larios_import.finalize_whatsapp_reservation_candidate();

comment on function larios_import.finalize_whatsapp_reservation_candidate()
is 'Final safety pass for draft reservation parsing: comma times, Toyota Aygo group A, room references and guest names.';
