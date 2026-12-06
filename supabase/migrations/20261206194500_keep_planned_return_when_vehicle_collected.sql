CREATE OR REPLACE FUNCTION public.app_mark_contract_returned_with_fuel_v2(p_contract_id uuid, p_deposit_confirmed boolean, p_fuel_charge numeric, p_payment_confirmed boolean, p_return_date date, p_return_time time without time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'larios_import', 'pg_temp'
AS $function$
DECLARE
 c public.contracts%rowtype;
 v_effective timestamptz;
 v_local timestamp;
 v_return_date date;
 v_return_time time;
 v_source text;
 v_result jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.contracts WHERE id=p_contract_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Contract not found' USING errcode='P0002'; END IF;
 v_source:=nullif(c.app_payload->>'return_source_message','');
 IF v_source IS NOT NULL THEN
   SELECT sent_at INTO v_effective FROM larios_import.whatsapp_inbox WHERE source_id=v_source ORDER BY sent_at DESC LIMIT 1;
   IF v_effective IS NULL THEN
     v_effective:=nullif(c.app_payload->>'return_effective_at','')::timestamptz;
   END IF;
 END IF;
 IF v_effective IS NOT NULL THEN
   v_local:=timezone('Europe/Madrid',v_effective);
   v_return_date:=v_local::date;
   v_return_time:=v_local::time;
 ELSE
   v_return_date:=p_return_date;
   v_return_time:=p_return_time;
   IF v_return_date IS NULL OR v_return_time IS NULL THEN
     RAISE EXCEPTION 'Selecciona la fecha y hora reales de la devolución';
   END IF;
   v_effective:=(v_return_date+v_return_time) AT TIME ZONE 'Europe/Madrid';
 END IF;
 v_result:=public.app_mark_contract_returned_with_fuel(p_contract_id,p_deposit_confirmed,p_fuel_charge,p_payment_confirmed);
 UPDATE public.contracts
 SET app_payload=coalesce(app_payload,'{}'::jsonb)||jsonb_build_object(
       'return_actual_date',v_return_date,'return_actual_time',to_char(v_return_time,'HH24:MI'),
       'return_effective_at',v_effective,
       'return_time_source',CASE WHEN v_source IS NOT NULL THEN 'whatsapp' ELSE 'manual' END
     ),
     updated_at=now()
 WHERE id=p_contract_id;
 RETURN public.app_contract_record(p_contract_id);
END;
$function$
