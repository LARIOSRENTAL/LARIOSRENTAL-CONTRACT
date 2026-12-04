begin;

do $test$
declare
  v jsonb;
begin
  insert into larios_import.whatsapp_inbox(
    source_chat, source_id, sender, sent_at, raw_text, candidate, status
  ) values (
    'test@g.us', 'test-comma-time', 'test@lid', '2026-12-04 13:20:22+00',
    '14,45 ga city expert 1 dia cister',
    '{"kind":"booking_candidate","pickup_date":"2026-12-04","vehicle_group":"A","vehicle_quantity":45,"review_reasons":["falta hora explícita"]}'::jsonb,
    'pending'
  ) returning candidate into v;

  if v->>'pickup_time' <> '14:45'
     or v->>'vehicle_quantity' <> '1'
     or v->'review_reasons' <> '[]'::jsonb then
    raise exception 'Comma time finalization failed: %', v;
  end if;

  insert into larios_import.whatsapp_inbox(
    source_chat, source_id, sender, sent_at, raw_text, candidate, status
  ) values (
    'test@g.us', 'test-aygo-group', 'test@lid', '2026-12-04 18:21:01+00',
    E'hola necesitamos para mañana un Toyota Aygo, por 1 dia - Hab. 605 Sr. RONNY VICTOR JONSSON\nOnly you\n9:30',
    '{"kind":"booking_candidate","pickup_date":"2026-12-05","pickup_time":"09:30","vehicle_quantity":1,"review_reasons":["falta grupo explícito"]}'::jsonb,
    'pending'
  ) returning candidate into v;

  if v->>'vehicle_group' <> 'A'
     or v->>'vehicle_model_hint' <> 'TOYOTA AYGO'
     or v->>'customer_name_hint' <> 'RONNY VICTOR JONSSON'
     or v->>'customer_reference_hint' <> 'HABITACIÓN 605'
     or v->'review_reasons' <> '[]'::jsonb then
    raise exception 'Toyota Aygo finalization failed: %', v;
  end if;
end
$test$;

rollback;
