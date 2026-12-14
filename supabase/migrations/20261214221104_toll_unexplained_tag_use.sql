-- Unexplained tag use (14 Dec 2026).
-- The toll website keeps no old transactions, so a week's tag usage file is often partial
-- or missing. The tag account balance still shows the money spent. When the statement
-- closing balance is lower than the app's records explain, the owner turns the gap into
-- one tag charge on a car for the week. It is then decided like any other charge
-- (driver pays / fleet absorbs) and sealed with the week.
--
-- New intent: add_unexplained_tag_use { command_id, week_key, vehicle_id, amount_minor, driver_id?, note? }
-- driver_id = who drove the car that week (the screen defaults it to the car's current driver).

CREATE OR REPLACE FUNCTION toll_write.intent_add_unexplained_tag_use(p_company uuid, p_decision uuid, p_cmd text, p_body jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_week    date;
  v_vehicle text := nullif(btrim(p_body ->> 'vehicle_id'), '');
  v_amount  bigint;
  v_driver  text := nullif(btrim(p_body ->> 'driver_id'), '');
  v_res     jsonb;
BEGIN
  BEGIN
    v_week := (p_body ->> 'week_key')::date;
    v_amount := (p_body ->> 'amount_minor')::bigint;
  EXCEPTION WHEN others THEN
    PERFORM toll_write.refuse('BAD_REQUEST', jsonb_build_object('need', jsonb_build_array('week_key', 'vehicle_id', 'amount_minor')));
  END;
  IF v_week IS NULL OR v_vehicle IS NULL OR v_amount IS NULL OR v_amount <= 0 THEN
    PERFORM toll_write.refuse('BAD_REQUEST', jsonb_build_object('need', jsonb_build_array('week_key', 'vehicle_id', 'amount_minor')));
  END IF;
  IF extract(isodow FROM v_week) <> 1 THEN
    PERFORM toll_write.refuse('BAD_REQUEST', jsonb_build_object('week_key', 'must be a Monday'));
  END IF;

  PERFORM 1 FROM fleet.vehicles v WHERE v.organization_id = p_company::text AND v.id = v_vehicle;
  IF NOT FOUND THEN
    PERFORM toll_write.refuse('NOT_FOUND', jsonb_build_object('vehicle_id', v_vehicle));
  END IF;
  IF v_driver IS NULL THEN
    SELECT nullif(v.current_driver_id, '') INTO v_driver
    FROM fleet.vehicles v WHERE v.organization_id = p_company::text AND v.id = v_vehicle;
  ELSIF NOT EXISTS (SELECT 1 FROM fleet.drivers d WHERE d.organization_id = p_company::text AND d.id = v_driver) THEN
    PERFORM toll_write.refuse('NOT_FOUND', jsonb_build_object('driver_id', v_driver));
  END IF;

  PERFORM toll_write.lock_weeks(p_company, ARRAY[v_week]);
  PERFORM toll_write.refuse_if_sealed(p_company, ARRAY[v_week]);

  -- Midday Wednesday of the week, date only: the crossing times are unknown.
  v_res := toll_system.import_charge_row(
    p_company, 'manual', 'tag',
    jsonb_build_object(
      'source_ref', 'unexplained_tag_use:' || v_week || ':' || v_vehicle || ':' || p_cmd,
      'occurred_at', ((v_week + 2)::timestamp + interval '12 hours') AT TIME ZONE 'America/Jamaica',
      'amount_minor', v_amount,
      'vehicle_id', v_vehicle,
      'driver_id', coalesce(v_driver, ''),
      'time_precision', 'date_only',
      'evidence', jsonb_build_object('kind', 'unexplained_tag_use', 'note', coalesce(p_body ->> 'note', ''))
    ),
    p_decision, p_cmd, 0);

  IF (v_res ->> 'id') IS NULL OR v_res ->> 'status' = 'rejected' THEN
    PERFORM toll_write.refuse('BAD_REQUEST', jsonb_build_object('charge', v_res));
  END IF;

  RETURN jsonb_build_object('decision_id', p_decision, 'charge_id', v_res ->> 'id', 'driver_id', v_driver,
    'weeks', toll_write.weeks_answer(p_company, toll_write.add_delta('{}'::jsonb, v_week,
               jsonb_build_object('unexplained_tag_minor', v_amount))));
END;
$$;

REVOKE ALL ON FUNCTION toll_write.intent_add_unexplained_tag_use(uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION toll_write.dispatch(p_company uuid, p_intent text, p_decision uuid, p_command_id text, p_body jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  RETURN CASE p_intent
    WHEN 'seal_week'     THEN toll_write.intent_seal_week(p_company, p_decision, p_command_id, p_body)
    WHEN 'reopen_week'   THEN toll_write.intent_reopen_week(p_company, p_decision, p_command_id, p_body)
    WHEN 'carry_forward' THEN toll_write.intent_carry_forward(p_company, p_decision, p_command_id, p_body)
    WHEN 'import_batch'  THEN toll_write.intent_import_batch(p_company, p_decision, p_command_id, p_body)
    WHEN 'link_payback'  THEN toll_write.intent_link_payback(p_company, p_decision, p_command_id, p_body)
    WHEN 'apply_suggestion' THEN toll_write.intent_apply_suggestion(p_company, p_decision, p_command_id, p_body)
    WHEN 'driver_pays'   THEN toll_write.do_bear(p_company, p_decision, p_command_id, p_body, 'driver')
    WHEN 'fleet_absorbs' THEN toll_write.do_bear(p_company, p_decision, p_command_id, p_body, 'fleet')
    WHEN 'leave_payback_unlinked' THEN toll_write.intent_leave_payback_unlinked(p_company, p_decision, p_command_id, p_body)
    WHEN 'undo_decision' THEN toll_write.intent_undo_decision(p_company, p_decision, p_command_id, p_body)
    WHEN 'verify_cash_receipt' THEN toll_write.do_receipt(p_company, p_decision, p_command_id, p_body, true)
    WHEN 'reject_cash_receipt' THEN toll_write.do_receipt(p_company, p_decision, p_command_id, p_body, false)
    WHEN 'confirm_duplicate' THEN toll_write.do_duplicate(p_company, p_decision, p_command_id, p_body, true)
    WHEN 'release_duplicate' THEN toll_write.do_duplicate(p_company, p_decision, p_command_id, p_body, false)
    WHEN 'reverse_payback' THEN toll_write.intent_reverse_payback(p_company, p_decision, p_command_id, p_body)
    WHEN 'correct_charge_amount' THEN toll_write.intent_correct_charge_amount(p_company, p_decision, p_command_id, p_body)
    WHEN 'correct_charge_week' THEN toll_write.intent_correct_charge_week(p_company, p_decision, p_command_id, p_body)
    WHEN 'open_dispute' THEN toll_write.intent_open_dispute(p_company, p_decision, p_command_id, p_body)
    WHEN 'mark_dispute_sent' THEN toll_write.intent_mark_dispute_sent(p_company, p_decision, p_command_id, p_body)
    WHEN 'settle_dispute' THEN toll_write.intent_settle_dispute(p_company, p_decision, p_command_id, p_body, false)
    WHEN 'close_dispute_lost' THEN toll_write.intent_close_dispute_lost(p_company, p_decision, p_command_id, p_body)
    WHEN 'change_toll_settings' THEN toll_write.intent_change_toll_settings(p_company, p_decision, p_command_id, p_body)
    WHEN 'approve_settings_seed' THEN toll_write.intent_approve_settings_seed(p_company, p_decision, p_command_id, p_body)
    WHEN 'request_approval' THEN toll_write.intent_request_approval(p_company, p_decision, p_command_id, p_body)
    WHEN 'approve_request' THEN toll_write.intent_approve_request(p_company, p_decision, p_command_id, p_body)
    WHEN 'reject_request' THEN toll_write.intent_reject_request(p_company, p_decision, p_command_id, p_body)
    WHEN 'withdraw_request' THEN toll_write.intent_withdraw_request(p_company, p_decision, p_command_id, p_body)
    WHEN 'add_unexplained_tag_use' THEN toll_write.intent_add_unexplained_tag_use(p_company, p_decision, p_command_id, p_body)
    ELSE NULL
  END;
END;
$function$;

CREATE OR REPLACE FUNCTION toll_write.command(p_intent text, p_body jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_company    uuid;
  v_user       uuid := auth.uid();
  v_command_id text := nullif(btrim(p_body ->> 'command_id'), '');
  v_permission text;
  v_decision   uuid;
  v_stored     jsonb;
  v_response   jsonb;
  v_text       text;
  v_self       boolean := false;
  v_reason     text := nullif(btrim(p_body ->> 'self_approval_reason'), '');
BEGIN
  v_company := toll_read.current_company();
  IF v_company IS NULL OR v_user IS NULL THEN
    PERFORM toll_write.refuse('NO_COMPANY');
  END IF;
  IF p_body ? 'organization_id' OR p_body ? 'organizationId' OR p_body ? 'company_id' THEN
    PERFORM toll_write.refuse('COMPANY_NOT_ACCEPTED');
  END IF;

  v_permission := CASE p_intent
    WHEN 'seal_week'   THEN 'toll.manage'
    WHEN 'reopen_week' THEN 'toll.manage'
    WHEN 'carry_forward' THEN 'toll.manage'
    WHEN 'link_payback' THEN 'toll.manage'   WHEN 'driver_pays' THEN 'toll.manage'
    WHEN 'fleet_absorbs' THEN 'toll.manage'  WHEN 'leave_payback_unlinked' THEN 'toll.manage'
    WHEN 'undo_decision' THEN 'toll.manage'  WHEN 'reverse_payback' THEN 'toll.manage'
    WHEN 'correct_charge_amount' THEN 'toll.manage' WHEN 'correct_charge_week' THEN 'toll.manage'
    WHEN 'confirm_duplicate' THEN 'toll.manage' WHEN 'release_duplicate' THEN 'toll.manage'
    WHEN 'verify_cash_receipt' THEN 'toll.manage' WHEN 'reject_cash_receipt' THEN 'toll.manage'
    WHEN 'apply_suggestion' THEN 'toll.manage' WHEN 'import_batch' THEN 'toll.manage'
    WHEN 'open_dispute' THEN 'toll.manage'
    WHEN 'mark_dispute_sent' THEN 'toll.manage'
    WHEN 'settle_dispute' THEN 'toll.manage'
    WHEN 'close_dispute_lost' THEN 'toll.manage'
    WHEN 'change_toll_settings' THEN 'toll.manage'
    WHEN 'approve_settings_seed' THEN 'toll.manage'
    WHEN 'request_approval' THEN 'toll.manage'
    WHEN 'approve_request' THEN 'toll.manage'
    WHEN 'reject_request' THEN 'toll.manage'
    WHEN 'withdraw_request' THEN 'toll.manage'
    WHEN 'add_unexplained_tag_use' THEN 'toll.manage'
    ELSE NULL
  END;
  IF v_permission IS NULL THEN
    PERFORM toll_write.refuse('UNKNOWN_INTENT', jsonb_build_object('intent', p_intent));
  END IF;

  IF NOT toll_system.user_can_manage_tolls(v_user, v_company) THEN
    PERFORM toll_write.refuse('FORBIDDEN', jsonb_build_object('permission', v_permission));
  END IF;

  IF v_command_id IS NULL THEN
    PERFORM toll_write.refuse('BAD_REQUEST', jsonb_build_object('need', jsonb_build_array('command_id')));
  END IF;

  PERFORM toll_write.run_approval_gate(v_company, p_intent, p_body, p_intent IN ('request_approval','approve_request','reject_request','withdraw_request'));

  IF p_intent NOT IN ('request_approval','approve_request','reject_request','withdraw_request')
     AND toll_write.approval_requires_four_eyes(v_company, p_intent, p_body) AND v_reason IS NOT NULL
     AND toll_system.manage_seat_count(v_company) = 1 THEN
    v_self := true;
  END IF;

  INSERT INTO toll.decisions (organization_id, command_id, intent, actor, actor_user_id, reason_code, note, targets,
                              self_approved, self_approval_reason)
  VALUES (v_company, v_command_id, p_intent, 'user', v_user, p_body ->> 'reason_code', p_body ->> 'note', p_body,
          v_self, CASE WHEN v_self THEN v_reason ELSE NULL END)
  ON CONFLICT (organization_id, command_id) DO NOTHING
  RETURNING id INTO v_decision;

  IF v_decision IS NULL THEN
    SELECT d.response, d.intent INTO v_stored, v_text
    FROM toll.decisions d WHERE d.organization_id = v_company AND d.command_id = v_command_id;
    IF v_text IS DISTINCT FROM p_intent THEN
      PERFORM toll_write.refuse('COMMAND_ID_REUSED', jsonb_build_object('command_id', v_command_id));
    END IF;
    RETURN coalesce(v_stored, '{}'::jsonb) || jsonb_build_object('replay', true);
  END IF;

  v_response := toll_write.dispatch(v_company, p_intent, v_decision, v_command_id, p_body);
  IF v_response IS NULL THEN
    PERFORM toll_write.refuse('INTENT_NOT_BUILT', jsonb_build_object('intent', p_intent));
  END IF;

  IF octet_length(v_response::text) > 65536 THEN
    v_response := jsonb_build_object('decision_id', v_decision, 'weeks', v_response -> 'weeks', 'truncated', true,
                                     'batch_hash', v_response -> 'batch_hash', 'counts', v_response -> 'counts');
    UPDATE toll.decisions SET response = v_response, response_truncated = true WHERE id = v_decision;
  ELSE
    UPDATE toll.decisions SET response = v_response WHERE id = v_decision;
  END IF;

  RETURN v_response;
END;
$function$;

-- Roam fuel card: is anything left on the card going into a week? (14 Dec 2026)
-- The database adds up; the edge function asks for the answer (Disk IO rule).
-- History starts at the month of the first Roam statement fill; top-ups before that were
-- never matched to imported fuel. Card fees count as spent; reversed top-ups do not count.
CREATE OR REPLACE FUNCTION public.fleet_roam_card_week_totals(p_org text, p_week date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_end      date := p_week + 6;
  v_first    date;
  v_start    date;
  v_spent    numeric := 0;
  v_sent     numeric := 0;
  v_in_week  boolean := false;
BEGIN
  IF extract(isodow FROM p_week) <> 1 THEN
    RAISE EXCEPTION 'week must be a Monday';
  END IF;

  SELECT min(f.date::date) INTO v_first
  FROM fleet.fuel_entries f
  WHERE f.organization_id = p_org
    AND f.payload_json -> 'metadata' ->> 'jaaImportId' IS NOT NULL
    AND f.date::date <= v_end;
  IF v_first IS NULL THEN
    RETURN jsonb_build_object('hasHistory', false);
  END IF;
  v_start := date_trunc('month', v_first)::date;

  SELECT coalesce(sum(abs(coalesce(f.amount, 0))), 0) INTO v_spent
  FROM fleet.fuel_entries f
  WHERE f.organization_id = p_org
    AND f.payload_json -> 'metadata' ->> 'jaaImportId' IS NOT NULL
    AND lower(coalesce(f.payload_json -> 'metadata' ->> 'jaaRowKind', '')) IN ('approved_fuel', 'fee', '')
    AND f.date::date >= v_start AND f.date::date < p_week;

  SELECT coalesce(sum(CASE WHEN t.d < p_week THEN t.amt ELSE 0 END), 0),
         coalesce(bool_or(t.d BETWEEN p_week AND v_end), false)
    INTO v_sent, v_in_week
  FROM (
    SELECT CASE WHEN (k.value ->> 'date') ~ '^\d{4}-\d{2}-\d{2}' THEN substr(k.value ->> 'date', 1, 10)::date END AS d,
           abs(coalesce(nullif(k.value ->> 'amount', '')::numeric, 0)) AS amt
    FROM public.kv_store_37f42386 k
    WHERE k.key LIKE 'fleet_fuel_topup:%'
      AND k.value ->> 'organizationId' = p_org
      AND (k.value -> 'reversed' IS NULL OR jsonb_typeof(k.value -> 'reversed') = 'null' OR k.value -> 'reversed' = 'false'::jsonb)
  ) t
  WHERE t.d >= v_start AND t.d <= v_end;

  RETURN jsonb_build_object('hasHistory', true, 'historyStart', v_start, 'sentMinor', round(v_sent * 100),
                            'spentMinor', round(v_spent * 100), 'topupInWeek', v_in_week);
END;
$$;

REVOKE ALL ON FUNCTION public.fleet_roam_card_week_totals(text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_roam_card_week_totals(text, date) TO service_role;
