CREATE OR REPLACE FUNCTION public.lr_guard_return_with_pending_payment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_old_due numeric := 0;
  v_new_due numeric := 0;
  v_explicitly_resolved boolean := false;
BEGIN
  IF NEW.status IN ('returned', 'collected')
     AND OLD.status NOT IN ('returned', 'collected') THEN
    v_old_due := greatest(
      0,
      coalesce(nullif(OLD.app_payload->>'return_payment_due', '')::numeric, 0),
      coalesce(nullif(OLD.app_payload->>'pending_payment_amount', '')::numeric, 0)
    );
    v_new_due := greatest(
      0,
      coalesce(nullif(NEW.app_payload->>'return_payment_due', '')::numeric, 0),
      coalesce(nullif(NEW.app_payload->>'pending_payment_amount', '')::numeric, 0)
    );
    v_explicitly_resolved :=
      v_new_due = 0
      AND NEW.app_payload->>'return_payment_status' IN ('confirmed_by_operator', 'waived_by_operator')
      AND nullif(NEW.app_payload->>'return_payment_confirmed_at', '') IS NOT NULL;

    IF (v_old_due > 0 OR v_new_due > 0) AND NOT v_explicitly_resolved THEN
      RAISE EXCEPTION 'No se puede cerrar la devolución: hay un pago pendiente. Confirma el cobro o registra una exención explícita.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS lr_guard_return_with_pending_payment ON public.contracts;
CREATE TRIGGER lr_guard_return_with_pending_payment
BEFORE UPDATE OF status, app_payload ON public.contracts
FOR EACH ROW
EXECUTE FUNCTION public.lr_guard_return_with_pending_payment();