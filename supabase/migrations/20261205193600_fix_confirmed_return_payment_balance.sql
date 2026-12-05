-- Keep the existing collection trigger and explicitly settle the pending balance in the same transaction.
DO $migration_check$
DECLARE v_current text := pg_get_functiondef('public.app_mark_contract_returned_with_fuel(uuid,boolean,numeric,boolean)'::regprocedure);
BEGIN
  IF v_current IS DISTINCT FROM $old_def$CREATE OR REPLACE FUNCTION public.app_mark_contract_returned_with_fuel(p_contract_id uuid, p_deposit_confirmed boolean, p_fuel_charge numeric, p_payment_confirmed boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c public.contracts%rowtype;
  v_active_preauth boolean:=false;
  v_group text;
  v_tank numeric;
  v_fuel_out integer;
  v_fuel_in integer;
  v_fuel_due numeric:=0;
  v_total_due numeric:=0;
  v_already_done boolean:=false;
  v_pending_waived numeric:=0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING errcode='42501'; END IF;
  IF public.app_current_role()<>'admin' THEN RAISE EXCEPTION 'Solo los administradores pueden marcar devoluciones' USING errcode='42501'; END IF;
  SELECT * INTO c FROM public.contracts WHERE id=p_contract_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contract not found' USING errcode='P0002'; END IF;
  IF c.status IN ('returned','collected') THEN RETURN public.app_contract_record(c.id); END IF;
  IF c.status NOT IN ('confirmed','active','signed') THEN RAISE EXCEPTION 'El contrato no está confirmado'; END IF;
  v_group:=upper(regexp_replace(coalesce(c.category,''),'^GRUPO[[:space:]]*','','i'));
  v_fuel_out:=public.lr_fuel_eighths(c.delivery_fuel);
  v_fuel_in:=public.lr_fuel_eighths(c.return_fuel);
  v_tank:=CASE WHEN v_group IN ('A','B','C','D','F','J','K') THEN 100 WHEN v_group IN ('G','I','L') THEN 120 WHEN v_group IN ('H','Q') THEN 140 WHEN v_group IN ('50CC','125CC','M1','M2') THEN 8 ELSE NULL END;
  IF v_fuel_out IS NOT NULL AND v_fuel_in IS NOT NULL AND v_tank IS NOT NULL AND v_fuel_in<v_fuel_out THEN
    v_fuel_due:=round((v_fuel_out-v_fuel_in)*v_tank/8,2);
  END IF;
  v_fuel_due:=greatest(v_fuel_due,coalesce(nullif(c.app_payload->>'return_fuel_charge_amount','')::numeric,0));
  v_total_due:=greatest(v_fuel_due,coalesce(nullif(c.app_payload->>'pending_payment_amount','')::numeric,0),coalesce(nullif(c.app_payload->>'return_payment_due','')::numeric,0));
  v_pending_waived:=coalesce(nullif(c.app_payload->>'pending_payment_amount','')::numeric,0);
  -- An explicit zero waives pending charges; a positive amount still needs payment confirmation.
  IF v_total_due>0 AND coalesce(p_fuel_charge,0)>0 AND NOT p_payment_confirmed THEN
    RAISE EXCEPTION 'Payment confirmation required: confirm the collected amount, including 0.00 if nothing was collected';
  END IF;
  IF p_fuel_charge IS NOT NULL AND (p_fuel_charge<0 OR p_fuel_charge>1000) THEN
    RAISE EXCEPTION 'El importe confirmado debe estar entre 0 y 1.000 €';
  END IF;
  v_already_done:=coalesce(c.app_payload->>'contract_already_done','false')='true';
  SELECT EXISTS(SELECT 1 FROM public.preauthorizations WHERE contract_id=c.id AND status IN ('creating','pending','authorized','canceling')) INTO v_active_preauth;
  IF v_active_preauth THEN RAISE EXCEPTION 'Active preauthorization must be settled before returning the vehicle'; END IF;
  IF c.deposit>0 AND NOT p_deposit_confirmed AND coalesce(c.app_payload->>'deposit_return_confirmed_at','')='' THEN
    RAISE EXCEPTION 'Deposit confirmation required';
  END IF;
  UPDATE public.contracts
  SET status='returned',
      app_payload=coalesce(app_payload,'{}'::jsonb)||jsonb_build_object(
        'return_effective_at',now(),
        'return_payment_status',CASE WHEN coalesce(p_fuel_charge,0)=0 THEN 'waived_by_operator' ELSE 'confirmed_by_operator' END,
        'return_payment_due',0,
        'return_payment_amount_calculated',v_total_due,
        'return_payment_amount_confirmed',p_fuel_charge,
        'return_payment_confirmed_at',CASE WHEN p_payment_confirmed OR coalesce(p_fuel_charge,0)=0 THEN now() ELSE null END,
        'return_finance_alert',null,
        'return_fuel_charge_confirmed',v_fuel_due>0,
        'return_fuel_paid_amount',CASE WHEN v_fuel_due>0 THEN coalesce(p_fuel_charge,0) ELSE 0 END,
        'return_fuel_paid_at',CASE WHEN v_fuel_due>0 AND coalesce(p_fuel_charge,0)>0 THEN now() ELSE null END,
        'return_fuel_charge_amount',v_fuel_due,
        'pending_payment_amount',CASE WHEN coalesce(p_fuel_charge,0)=0 THEN 0 ELSE v_pending_waived END,
        'pending_payment_amount_waived',CASE WHEN coalesce(p_fuel_charge,0)=0 THEN v_pending_waived ELSE 0 END,
        'pending_payment_waived_at',CASE WHEN coalesce(p_fuel_charge,0)=0 AND v_total_due>0 THEN now() ELSE null END,
        'deposit_return_confirmed_at',CASE WHEN c.deposit>0 AND p_deposit_confirmed THEN now() ELSE null END,
        'return_fuel_eighths',v_fuel_in,
        'renthub_return_sync_status','pending'
      )||CASE WHEN v_already_done THEN jsonb_build_object('payment_status','paid','pending_payment_amount',0) ELSE '{}'::jsonb END,
      updated_at=now()
  WHERE id=c.id;
  RETURN public.app_contract_record(c.id);
END;
$function$
$old_def$
     AND v_current IS DISTINCT FROM $new_def$CREATE OR REPLACE FUNCTION public.app_mark_contract_returned_with_fuel(p_contract_id uuid, p_deposit_confirmed boolean, p_fuel_charge numeric, p_payment_confirmed boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c public.contracts%rowtype;
  v_active_preauth boolean:=false;
  v_group text;
  v_tank numeric;
  v_fuel_out integer;
  v_fuel_in integer;
  v_fuel_due numeric:=0;
  v_total_due numeric:=0;
  v_already_done boolean:=false;
  v_pending_waived numeric:=0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING errcode='42501'; END IF;
  IF public.app_current_role()<>'admin' THEN RAISE EXCEPTION 'Solo los administradores pueden marcar devoluciones' USING errcode='42501'; END IF;
  SELECT * INTO c FROM public.contracts WHERE id=p_contract_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contract not found' USING errcode='P0002'; END IF;
  IF c.status IN ('returned','collected') THEN RETURN public.app_contract_record(c.id); END IF;
  IF c.status NOT IN ('confirmed','active','signed') THEN RAISE EXCEPTION 'El contrato no está confirmado'; END IF;
  v_group:=upper(regexp_replace(coalesce(c.category,''),'^GRUPO[[:space:]]*','','i'));
  v_fuel_out:=public.lr_fuel_eighths(c.delivery_fuel);
  v_fuel_in:=public.lr_fuel_eighths(c.return_fuel);
  v_tank:=CASE WHEN v_group IN ('A','B','C','D','F','J','K') THEN 100 WHEN v_group IN ('G','I','L') THEN 120 WHEN v_group IN ('H','Q') THEN 140 WHEN v_group IN ('50CC','125CC','M1','M2') THEN 8 ELSE NULL END;
  IF v_fuel_out IS NOT NULL AND v_fuel_in IS NOT NULL AND v_tank IS NOT NULL AND v_fuel_in<v_fuel_out THEN
    v_fuel_due:=round((v_fuel_out-v_fuel_in)*v_tank/8,2);
  END IF;
  v_fuel_due:=greatest(v_fuel_due,coalesce(nullif(c.app_payload->>'return_fuel_charge_amount','')::numeric,0));
  v_total_due:=greatest(v_fuel_due,coalesce(nullif(c.app_payload->>'pending_payment_amount','')::numeric,0),coalesce(nullif(c.app_payload->>'return_payment_due','')::numeric,0));
  v_pending_waived:=coalesce(nullif(c.app_payload->>'pending_payment_amount','')::numeric,0);
  -- Close an outstanding balance only after an explicit confirmation.
  IF v_total_due>0 AND (p_payment_confirmed IS NOT TRUE OR p_fuel_charge IS NULL) THEN
    RAISE EXCEPTION 'Confirma el importe cobrado o indica expresamente 0 € si no se ha cobrado nada';
  END IF;
  IF p_payment_confirmed IS TRUE AND p_fuel_charge>0 AND p_fuel_charge<v_total_due THEN
    RAISE EXCEPTION 'El importe registrado no cubre el saldo pendiente de % €. La devolución sigue abierta y no se ha registrado ningún cobro.', v_total_due;
  END IF;
  IF p_fuel_charge IS NOT NULL AND (p_fuel_charge<0 OR p_fuel_charge>1000) THEN
    RAISE EXCEPTION 'El importe confirmado debe estar entre 0 y 1.000 €';
  END IF;
  v_already_done:=coalesce(c.app_payload->>'contract_already_done','false')='true';
  SELECT EXISTS(SELECT 1 FROM public.preauthorizations WHERE contract_id=c.id AND status IN ('creating','pending','authorized','canceling')) INTO v_active_preauth;
  IF v_active_preauth THEN RAISE EXCEPTION 'Active preauthorization must be settled before returning the vehicle'; END IF;
  IF c.deposit>0 AND NOT p_deposit_confirmed AND coalesce(c.app_payload->>'deposit_return_confirmed_at','')='' THEN
    RAISE EXCEPTION 'Deposit confirmation required';
  END IF;
  UPDATE public.contracts
  SET status='returned',
      app_payload=coalesce(app_payload,'{}'::jsonb)||jsonb_build_object(
        'return_effective_at',now(),
        'return_payment_status',CASE WHEN coalesce(p_fuel_charge,0)=0 THEN 'waived_by_operator' ELSE 'confirmed_by_operator' END,
        'return_payment_due',0,
        'return_payment_amount_calculated',v_total_due,
        'return_payment_amount_confirmed',p_fuel_charge,
        'return_payment_confirmed_at',CASE WHEN p_payment_confirmed OR coalesce(p_fuel_charge,0)=0 THEN now() ELSE null END,
        'return_finance_alert',null,
        'return_fuel_charge_confirmed',v_fuel_due>0,
        'return_fuel_paid_amount',CASE WHEN v_fuel_due>0 THEN coalesce(p_fuel_charge,0) ELSE 0 END,
        'return_fuel_paid_at',CASE WHEN v_fuel_due>0 AND coalesce(p_fuel_charge,0)>0 THEN now() ELSE null END,
        'return_fuel_charge_amount',v_fuel_due,
        'pending_payment_amount',0,
        'pending_payment_amount_waived',CASE WHEN coalesce(p_fuel_charge,0)=0 THEN v_pending_waived ELSE 0 END,
        'pending_payment_waived_at',CASE WHEN coalesce(p_fuel_charge,0)=0 AND v_total_due>0 THEN now() ELSE null END,
        'deposit_return_confirmed_at',CASE WHEN c.deposit>0 AND p_deposit_confirmed THEN now() ELSE null END,
        'return_fuel_eighths',v_fuel_in,
        'renthub_return_sync_status','pending'
      )||CASE WHEN v_already_done THEN jsonb_build_object('payment_status','paid','pending_payment_amount',0) ELSE '{}'::jsonb END,
      updated_at=now()
  WHERE id=c.id;
  RETURN public.app_contract_record(c.id);
END;
$function$
$new_def$ THEN
    RAISE EXCEPTION 'The return payment function changed since review; no migration applied';
  END IF;
END $migration_check$;
CREATE OR REPLACE FUNCTION public.app_mark_contract_returned_with_fuel(p_contract_id uuid, p_deposit_confirmed boolean, p_fuel_charge numeric, p_payment_confirmed boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c public.contracts%rowtype;
  v_active_preauth boolean:=false;
  v_group text;
  v_tank numeric;
  v_fuel_out integer;
  v_fuel_in integer;
  v_fuel_due numeric:=0;
  v_total_due numeric:=0;
  v_already_done boolean:=false;
  v_pending_waived numeric:=0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING errcode='42501'; END IF;
  IF public.app_current_role()<>'admin' THEN RAISE EXCEPTION 'Solo los administradores pueden marcar devoluciones' USING errcode='42501'; END IF;
  SELECT * INTO c FROM public.contracts WHERE id=p_contract_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contract not found' USING errcode='P0002'; END IF;
  IF c.status IN ('returned','collected') THEN RETURN public.app_contract_record(c.id); END IF;
  IF c.status NOT IN ('confirmed','active','signed') THEN RAISE EXCEPTION 'El contrato no está confirmado'; END IF;
  v_group:=upper(regexp_replace(coalesce(c.category,''),'^GRUPO[[:space:]]*','','i'));
  v_fuel_out:=public.lr_fuel_eighths(c.delivery_fuel);
  v_fuel_in:=public.lr_fuel_eighths(c.return_fuel);
  v_tank:=CASE WHEN v_group IN ('A','B','C','D','F','J','K') THEN 100 WHEN v_group IN ('G','I','L') THEN 120 WHEN v_group IN ('H','Q') THEN 140 WHEN v_group IN ('50CC','125CC','M1','M2') THEN 8 ELSE NULL END;
  IF v_fuel_out IS NOT NULL AND v_fuel_in IS NOT NULL AND v_tank IS NOT NULL AND v_fuel_in<v_fuel_out THEN
    v_fuel_due:=round((v_fuel_out-v_fuel_in)*v_tank/8,2);
  END IF;
  v_fuel_due:=greatest(v_fuel_due,coalesce(nullif(c.app_payload->>'return_fuel_charge_amount','')::numeric,0));
  v_total_due:=greatest(v_fuel_due,coalesce(nullif(c.app_payload->>'pending_payment_amount','')::numeric,0),coalesce(nullif(c.app_payload->>'return_payment_due','')::numeric,0));
  v_pending_waived:=coalesce(nullif(c.app_payload->>'pending_payment_amount','')::numeric,0);
  -- Close an outstanding balance only after an explicit confirmation.
  IF v_total_due>0 AND (p_payment_confirmed IS NOT TRUE OR p_fuel_charge IS NULL) THEN
    RAISE EXCEPTION 'Confirma el importe cobrado o indica expresamente 0 € si no se ha cobrado nada';
  END IF;
  IF p_payment_confirmed IS TRUE AND p_fuel_charge>0 AND p_fuel_charge<v_total_due THEN
    RAISE EXCEPTION 'El importe registrado no cubre el saldo pendiente de % €. La devolución sigue abierta y no se ha registrado ningún cobro.', v_total_due;
  END IF;
  IF p_fuel_charge IS NOT NULL AND (p_fuel_charge<0 OR p_fuel_charge>1000) THEN
    RAISE EXCEPTION 'El importe confirmado debe estar entre 0 y 1.000 €';
  END IF;
  v_already_done:=coalesce(c.app_payload->>'contract_already_done','false')='true';
  SELECT EXISTS(SELECT 1 FROM public.preauthorizations WHERE contract_id=c.id AND status IN ('creating','pending','authorized','canceling')) INTO v_active_preauth;
  IF v_active_preauth THEN RAISE EXCEPTION 'Active preauthorization must be settled before returning the vehicle'; END IF;
  IF c.deposit>0 AND NOT p_deposit_confirmed AND coalesce(c.app_payload->>'deposit_return_confirmed_at','')='' THEN
    RAISE EXCEPTION 'Deposit confirmation required';
  END IF;
  UPDATE public.contracts
  SET status='returned',
      app_payload=coalesce(app_payload,'{}'::jsonb)||jsonb_build_object(
        'return_effective_at',now(),
        'return_payment_status',CASE WHEN coalesce(p_fuel_charge,0)=0 THEN 'waived_by_operator' ELSE 'confirmed_by_operator' END,
        'return_payment_due',0,
        'return_payment_amount_calculated',v_total_due,
        'return_payment_amount_confirmed',p_fuel_charge,
        'return_payment_confirmed_at',CASE WHEN p_payment_confirmed OR coalesce(p_fuel_charge,0)=0 THEN now() ELSE null END,
        'return_finance_alert',null,
        'return_fuel_charge_confirmed',v_fuel_due>0,
        'return_fuel_paid_amount',CASE WHEN v_fuel_due>0 THEN coalesce(p_fuel_charge,0) ELSE 0 END,
        'return_fuel_paid_at',CASE WHEN v_fuel_due>0 AND coalesce(p_fuel_charge,0)>0 THEN now() ELSE null END,
        'return_fuel_charge_amount',v_fuel_due,
        'pending_payment_amount',0,
        'pending_payment_amount_waived',CASE WHEN coalesce(p_fuel_charge,0)=0 THEN v_pending_waived ELSE 0 END,
        'pending_payment_waived_at',CASE WHEN coalesce(p_fuel_charge,0)=0 AND v_total_due>0 THEN now() ELSE null END,
        'deposit_return_confirmed_at',CASE WHEN c.deposit>0 AND p_deposit_confirmed THEN now() ELSE null END,
        'return_fuel_eighths',v_fuel_in,
        'renthub_return_sync_status','pending'
      )||CASE WHEN v_already_done THEN jsonb_build_object('payment_status','paid','pending_payment_amount',0) ELSE '{}'::jsonb END,
      updated_at=now()
  WHERE id=c.id;
  RETURN public.app_contract_record(c.id);
END;
$function$
;
