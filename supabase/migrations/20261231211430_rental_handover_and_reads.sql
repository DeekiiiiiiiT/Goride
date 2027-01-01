-- Fleet rental, part 3: hand over, take back, change car on the road, what the screens read, the one door, and the nightly job.
-- Plan: docs/plans/fleet-rental.md (sections 6, 7.1 to 7.5 and 9).

-- ── Hand over and take back, saved step by step ─────────────────────────────────────────────────
create or replace function fleet.rental_six_photos(p_handover uuid) returns integer
language sql stable set search_path to '' as $$
  select count(*)::integer from fleet.rental_photos where handover_id = p_handover and side in ('front', 'back', 'left', 'right', 'inside', 'dashboard')
$$;

-- The car this rental has now: the last hand-over out that has no return.
create or replace function fleet.rental_out_now(p_rental uuid) returns fleet.rental_handovers
language sql stable set search_path to '' as $$
  select h.* from fleet.rental_handovers h
  where h.rental_id = p_rental and h.kind = 'out' and h.done_at is not null and h.undone_at is null
    and not exists (select 1 from fleet.rental_handovers b where b.rental_id = h.rental_id and b.vehicle_id = h.vehicle_id and b.kind = 'in' and b.done_at is not null and b.undone_at is null)
  order by h.at desc limit 1
$$;

create or replace function fleet.rental_do_step(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals; h fleet.rental_handovers; v_kind text := p_data ->> 'kind'; v_car text; f jsonb; v_side text;
begin
  -- A step doesn't change the rental, so it never makes another screen's copy old.
  r := fleet.rental_open(p_org, p_data - 'version');
  if v_kind is null or v_kind not in ('out', 'in') then perform fleet.rental_stop('needed', 'Hand over or take back?'); end if;
  v_car := coalesce(nullif(p_data ->> 'vehicleId', ''), r.vehicle_id);
  if v_kind = 'in' or v_car <> r.vehicle_id then perform fleet.rental_need(r, 'out'); else perform fleet.rental_need(r, 'booked'); end if;
  if v_kind = 'in' and v_car <> r.vehicle_id then perform fleet.rental_stop('wrong', 'This rental doesn''t have that car.'); end if;
  if v_car <> r.vehicle_id then perform fleet.rental_lock_car(p_org, v_car); end if;
  select * into h from fleet.rental_handovers x where x.rental_id = r.id and x.vehicle_id = v_car and x.kind = v_kind and x.undone_at is null;
  if h.done_at is not null then perform fleet.rental_stop('done_already', 'That is already finished.'); end if;
  if h.id is null then
    insert into fleet.rental_handovers (organization_id, rental_id, vehicle_id, kind, created_by) values (p_org, r.id, v_car, v_kind, p_user) returning * into h;
    perform fleet.rental_event(p_org, r.id, case when v_kind = 'out' then 'hand_over_started' else 'take_back_started' end, p_user);
  end if;
  if (p_data ->> 'km')::numeric < 0 or (p_data ->> 'km')::numeric > 2000000 then perform fleet.rental_stop('wrong', 'Check the km.', '{"field":"km"}'); end if;
  if (p_data ->> 'fuelEighths')::numeric not between 0 and 8 then perform fleet.rental_stop('wrong', 'Check the fuel.', '{"field":"fuelEighths"}'); end if;
  -- What this step replaces or leaves out goes on the list to delete.
  perform fleet.rental_drop_files(p_org, jsonb_build_array(case when p_data ? 'marks' then h.marks end, case when p_data ? 'signatures' then h.signatures end, case when p_data ? 'draft' then h.draft end));
  update fleet.rental_handovers set
    step = greatest(1, least(7, coalesce((p_data ->> 'step')::integer, step))),
    draft = case when p_data ? 'draft' then coalesce(p_data -> 'draft', '{}'::jsonb) else draft end,
    km = case when p_data ? 'km' then (p_data ->> 'km')::integer else km end,
    fuel_eighths = case when p_data ? 'fuelEighths' then (p_data ->> 'fuelEighths')::integer else fuel_eighths end,
    marks = case when p_data ? 'marks' then coalesce(p_data -> 'marks', '[]'::jsonb) else marks end,
    signatures = case when p_data ? 'signatures' then coalesce(p_data -> 'signatures', '[]'::jsonb) else signatures end
  where id = h.id returning * into h;
  for f in select * from jsonb_array_elements(coalesce(p_data -> 'photos', '[]'::jsonb)) loop
    v_side := f ->> 'side';
    if v_side in ('front', 'back', 'left', 'right', 'inside', 'dashboard') then
      perform fleet.rental_drop_files(p_org, (select jsonb_agg(jsonb_build_object('file', q.file)) from fleet.rental_photos q where q.handover_id = h.id and q.side = v_side));
      delete from fleet.rental_photos where handover_id = h.id and side = v_side;
    end if;
    if nullif(f ->> 'file', '') is not null then
      insert into fleet.rental_photos (organization_id, rental_id, handover_id, side, file, created_by) values (p_org, r.id, h.id, v_side, f ->> 'file', p_user);
    end if;
  end loop;
  return jsonb_build_object('id', r.id, 'handoverId', h.id, 'step', h.step, 'photos', fleet.rental_six_photos(h.id));
end $$;

-- What the renter signs: the facts of this rental, then the company's own wording with its gaps filled. Kept as one text when the
-- car is handed over, so a later change to the rental never changes what was signed.
create or replace function fleet.rental_agreement(p_r fleet.rentals) returns jsonb
language sql stable set search_path to '' as $$
  with s as (select * from fleet.rental_settings where organization_id = p_r.organization_id),
  n as (select * from fleet.renters where id = p_r.renter_id),
  v as (select btrim(concat_ws(' ', x.make, x.model, x.year)) || ', ' || coalesce(x.license_plate, '') as car from fleet.vehicles x where x.id = p_r.vehicle_id),
  w as (select to_char(p_r.start_at at time zone 'America/Jamaica', 'FMDy FMDD Mon YYYY, FMHH12:MI AM') as a, to_char(p_r.due_at at time zone 'America/Jamaica', 'FMDy FMDD Mon YYYY, FMHH12:MI AM') as b,
    fleet.rental_money_text(p_r.hire_minor) || ' for ' || p_r.days || case when p_r.days = 1 then ' day' else ' days' end as price),
  f as (select * from (values
    (1, 'Rental', 'R-' || p_r.number),
    (2, 'Company', (select concat_ws(', ', coalesce(s.company_name, o.name), s.company_phone) from public.organizations o left join s on true where o.id = p_r.organization_id)),
    (3, 'Renter', (select n.name || ', licence ending ' || coalesce(n.licence_last3, '') from n)),
    (4, 'Other drivers', (select string_agg(x.name, ', ' order by x.name) from fleet.rental_drivers d join fleet.renters x on x.id = d.renter_id where d.rental_id = p_r.id and not d.main)),
    (5, 'Car', (select v.car from v)),
    (6, 'Out', (select w.a from w)),
    (7, 'Back by', (select w.b from w)),
    (8, 'Price', (select w.price from w)),
    (9, 'Deposit', fleet.rental_money_text(p_r.deposit_due_minor)),
    (10, 'Km', case when p_r.km_per_day is null then 'Unlimited' else p_r.km_per_day || ' km a day, then ' || fleet.rental_money_text(p_r.extra_km_minor) || ' a km' end),
    (11, 'Late return', fleet.rental_money_text(p_r.day_minor) || ' a day after ' || p_r.free_minutes || ' minutes')) x(n, label, value) where value is not null),
  t as (select replace(replace(replace(replace(replace(coalesce((select agreement_text from s), ''),
    '{Renter name}', (select name from n)), '{Car}', (select car from v)), '{Dates}', (select a || ' to ' || b from w)), '{Price}', (select price from w)), '{Deposit}', fleet.rental_money_text(p_r.deposit_due_minor)) as wording)
  select jsonb_build_object('ready', btrim(t.wording) <> '', 'version', (select agreement_version from s), 'facts', (select jsonb_agg(jsonb_build_object('label', f.label, 'value', f.value) order by f.n) from f), 'wording', t.wording,
    'text', (select string_agg(f.label || ': ' || f.value, E'\n' order by f.n) from f) || E'\n\n' || t.wording) from t
$$;

create or replace function fleet.rental_do_hand_over(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data); s fleet.rental_settings := fleet.rental_settings_of(p_org); h fleet.rental_handovers; v_checks jsonb; v_during tstzrange; m record; p jsonb;
  v_reason text := fleet.rental_text(p_data, 'overrideReason', 'Reason'); v_who text; v_way jsonb; v_signed text;
begin
  perform fleet.rental_need(r, 'booked');
  if fleet.rental_day_of(now()) < fleet.rental_day_of(r.start_at) then perform fleet.rental_stop('early', 'The pickup is on ' || to_char(r.start_at at time zone 'America/Jamaica', 'FMDD Mon') || '. Change the dates first to hand it over now.'); end if;
  if now() >= r.due_at then perform fleet.rental_stop('late', 'The return time has already passed. Change the dates first.'); end if;
  select * into h from fleet.rental_handovers x where x.rental_id = r.id and x.vehicle_id = r.vehicle_id and x.kind = 'out' and x.undone_at is null for update;
  if not found or fleet.rental_six_photos(h.id) < 6 then perform fleet.rental_stop('photos', 'All six photos are needed.'); end if;
  if h.km is null or h.fuel_eighths is null then perform fleet.rental_stop('km', 'Km and fuel are needed.'); end if;
  -- Money taken at the counter is saved in the same step as the hand-over.
  for p in select * from jsonb_array_elements(coalesce(p_data -> 'payments', '[]'::jsonb)) loop
    if not ('rentals.money' = any (p_perms)) then perform fleet.rental_stop('not_allowed', 'You can''t take money.'); end if;
    perform fleet.rental_do_pay(p_org, p_user, p_perms, p || jsonb_build_object('id', r.id));
  end loop;
  select * into r from fleet.rentals where id = r.id;
  select * into m from fleet.rental_money_one(r);
  v_checks := fleet.rental_checks(p_org, r.vehicle_id, fleet.rental_people(r.id), now(), r.due_at, true, r.id);
  if btrim(s.agreement_text) = '' then
    v_checks := v_checks || jsonb_build_object('code', 'agreement', 'about', 'papers', 'level', 'stop', 'title', 'No agreement wording yet', 'say', 'Add it in Rental settings.');
  end if;
  select string_agg(n.name, ', ') into v_who from fleet.rental_drivers d join fleet.renters n on n.id = d.renter_id where d.rental_id = r.id
    and not exists (select 1 from jsonb_array_elements(h.signatures) g where g ->> 'renterId' = d.renter_id::text and nullif(g ->> 'file', '') is not null);
  if v_who is not null then v_checks := v_checks || jsonb_build_object('code', 'signed', 'about', 'papers', 'level', 'stop', 'title', 'Not signed yet', 'say', v_who || ' still has to sign.'); end if;
  if m.deposit_held < r.deposit_due_minor then
    v_checks := v_checks || jsonb_build_object('code', 'deposit', 'about', 'money', 'level', 'stop', 'passable', true, 'title', 'Deposit is less than set',
      'say', fleet.rental_money_text(m.deposit_held) || ' of ' || fleet.rental_money_text(r.deposit_due_minor) || ' taken.');
  end if;
  perform fleet.rental_refuse_stops(v_checks, p_perms, v_reason);
  v_signed := fleet.rental_agreement(r) ->> 'text';
  -- The wording or the rental changed after they signed: they have to read and sign it again.
  if exists (select 1 from jsonb_array_elements(h.signatures) g where g ->> 'textMark' is distinct from md5(v_signed)) then perform fleet.rental_stop('sign_again', 'The agreement changed after it was signed. Read it and sign again.'); end if;
  v_during := tstzrange(least(now(), r.start_at), r.due_at + make_interval(hours => s.gap_hours));
  v_way := fleet.rental_in_the_way(r.vehicle_id, v_during, r.id);
  if v_way is not null then perform fleet.rental_stop('taken', 'The car isn''t free. ' || (v_way ->> 'say') || '.', jsonb_build_object('inTheWay', v_way)); end if;
  begin
    update fleet.rental_holds set during = v_during where rental_id = r.id and released_at is null;
  exception when exclusion_violation then perform fleet.rental_taken(p_org, r.vehicle_id, v_during, r.id);
  end;
  perform fleet.rental_drop_files(p_org, h.draft);
  update fleet.rental_handovers set at = now(), done_at = now(), done_by = p_user, step = 7, override_reason = v_reason, agreement_text = v_signed, agreement_version = s.agreement_version,
    agreement_mark = encode(extensions.digest(convert_to(v_signed || h.signatures::text || r.id::text, 'UTF8'), 'sha256'), 'hex'), draft = '{}'::jsonb where id = h.id;
  update fleet.rentals set status = 'out', out_at = now() where id = r.id;
  perform fleet.rental_event(p_org, r.id, 'handed_over', p_user, h.km || ' km, fuel ' || h.fuel_eighths || '/8' || coalesce('. Allowed: ' || v_reason, ''));
  return jsonb_build_object('id', r.id, 'handoverId', h.id, 'vehicleId', r.vehicle_id, 'km', h.km, 'at', now(), 'version', fleet.rental_touch(r.id),
    'warnings', (select coalesce(jsonb_agg(c), '[]'::jsonb) from jsonb_array_elements(v_checks) c where c ->> 'level' = 'warn'));
end $$;

create or replace function fleet.rental_do_undo_hand_over(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data); s fleet.rental_settings := fleet.rental_settings_of(p_org); h fleet.rental_handovers; v_reason text := fleet.rental_text(p_data, 'reason', 'Reason', 300, true);
begin
  perform fleet.rental_need(r, 'out');
  h := fleet.rental_out_now(r.id);
  if (select count(*) from fleet.rental_handovers x where x.rental_id = r.id and x.done_at is not null and x.undone_at is null) > 1 then perform fleet.rental_stop('wrong', 'The car was changed on this rental, so the hand-over can''t be undone.'); end if;
  if h.done_at < now() - interval '1 hour' then perform fleet.rental_stop('wrong', 'A hand-over can be undone for 1 hour. Take the car back instead.'); end if;
  if exists (select 1 from fleet.rental_payments p where p.rental_id = r.id and p.created_at >= h.done_at and p.undoes is null and not exists (select 1 from fleet.rental_payments u where u.undoes = p.id)) then
    perform fleet.rental_stop('money', 'Money was taken with this hand-over. Undo the payment first.');
  end if;
  if r.days_posted > 0 then perform fleet.rental_stop('wrong', 'A day of this rental is already counted. Take the car back instead.'); end if;
  update fleet.rental_handovers set undone_at = now(), undone_by = p_user, undone_reason = v_reason where id = h.id;
  update fleet.rentals set status = 'booked', out_at = null where id = r.id;
  update fleet.rental_holds set during = tstzrange(r.start_at, r.due_at + make_interval(hours => s.gap_hours)) where rental_id = r.id and released_at is null;
  perform fleet.rental_event(p_org, r.id, 'hand_over_undone', p_user, v_reason);
  return jsonb_build_object('id', r.id, 'handoverId', h.id, 'vehicleId', h.vehicle_id, 'version', fleet.rental_touch(r.id));
end $$;

-- What is owed for lateness, km and fuel, each with its sum shown. Used by the screen and again when the car is taken back.
create or replace function fleet.rental_back_sums(p_r fleet.rentals, p_at timestamptz, p_km integer, p_fuel integer) returns jsonb
language plpgsql stable set search_path to '' as $$
declare h fleet.rental_handovers := fleet.rental_out_now(p_r.id); s fleet.rental_settings; t fleet.rental_car_terms; v_late integer; v_km bigint; v_free bigint; v_over bigint; v_short integer; v_list jsonb := '[]'::jsonb; v_minor bigint;
begin
  select * into s from fleet.rental_settings where organization_id = p_r.organization_id;
  select * into t from fleet.rental_car_terms where vehicle_id = h.vehicle_id;
  v_late := greatest(0, ceil((extract(epoch from (p_at - p_r.due_at)) - p_r.free_minutes * 60) / 86400.0))::integer;
  v_list := v_list || jsonb_build_object('kind', 'late', 'amountMinor', v_late * p_r.day_minor,
    'sum', case when v_late = 0 then 'On time' else v_late || case when v_late = 1 then ' day' else ' days' end || ' x ' || fleet.rental_money_text(p_r.day_minor) end);
  if p_km is not null and h.km is not null then
    -- Each car's own km, added up, against the km for the whole rental.
    select coalesce(sum(b.km - o.km), 0) into v_km from fleet.rental_handovers o join fleet.rental_handovers b on b.rental_id = o.rental_id and b.vehicle_id = o.vehicle_id and b.kind = 'in' and b.done_at is not null and b.undone_at is null
      where o.rental_id = p_r.id and o.kind = 'out' and o.done_at is not null and o.undone_at is null;
    v_km := v_km + p_km - h.km;
    if p_r.km_per_day is null then
      v_list := v_list || jsonb_build_object('kind', 'km', 'amountMinor', 0, 'sum', 'Unlimited km', 'km', v_km);
    else
      v_free := p_r.km_per_day::bigint * (p_r.days + v_late);
      v_over := greatest(0, v_km - v_free);
      v_list := v_list || jsonb_build_object('kind', 'km', 'amountMinor', v_over * p_r.extra_km_minor, 'km', v_km,
        'sum', case when v_over = 0 then v_km || ' km used of ' || v_free || ' km' else v_over || ' km over ' || v_free || ' km x ' || fleet.rental_money_text(p_r.extra_km_minor) end);
    end if;
  end if;
  if p_fuel is not null and h.fuel_eighths is not null then
    v_short := greatest(0, h.fuel_eighths - p_fuel);
    if v_short = 0 then v_list := v_list || jsonb_build_object('kind', 'fuel', 'amountMinor', 0, 'sum', 'Same fuel or more');
    elsif t.tank_litres is null or s.fuel_litre_minor is null then
      v_list := v_list || jsonb_build_object('kind', 'fuel', 'amountMinor', 0, 'missing', true, 'sum', v_short || '/8 missing. Add the ' || case when t.tank_litres is null then 'tank size in Prices' else 'fuel price in Rental settings' end || ' to work it out.');
    else
      v_minor := round(v_short / 8.0 * t.tank_litres * s.fuel_litre_minor)::bigint;
      v_list := v_list || jsonb_build_object('kind', 'fuel', 'amountMinor', v_minor, 'sum', v_short || '/8 of ' || trim_scale(t.tank_litres) || ' L x ' || fleet.rental_money_text(s.fuel_litre_minor));
    end if;
  end if;
  return jsonb_build_object('daysLate', v_late, 'charges', v_list, 'kmADay', case when p_km is not null then round((p_km - h.km) / greatest(1, extract(epoch from (p_at - h.at)) / 86400.0)) end);
end $$;

create or replace function fleet.rental_do_take_back(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data); o fleet.rental_handovers := fleet.rental_out_now(r.id); h fleet.rental_handovers; v_at timestamptz := now(); v_why text; v_next text := p_data ->> 'nextUse'; v_sums jsonb; c jsonb; a jsonb; v_minor bigint; v_id uuid; f jsonb; v_money boolean := 'rentals.money' = any (p_perms);
begin
  perform fleet.rental_need(r, 'out');
  select * into h from fleet.rental_handovers x where x.rental_id = r.id and x.vehicle_id = r.vehicle_id and x.kind = 'in' and x.undone_at is null for update;
  if not found or fleet.rental_six_photos(h.id) < 6 then perform fleet.rental_stop('photos', 'All six photos are needed.'); end if;
  if h.km is null or h.fuel_eighths is null then perform fleet.rental_stop('km', 'Km and fuel are needed.'); end if;
  if h.km < o.km then perform fleet.rental_stop('km_less', 'It went out with ' || o.km || ' km. The km now can''t be less.', '{"field":"km"}'); end if;
  if v_next is null or v_next not in ('ready', 'clean', 'shop') then perform fleet.rental_stop('needed', 'Where does the car go next?', '{"field":"nextUse"}'); end if;
  if nullif(p_data ->> 'at', '') is not null then
    v_at := fleet.rental_time(p_data, 'at', 'Return time');
    if v_at > now() + interval '1 minute' then perform fleet.rental_stop('wrong', 'The return can''t be after now.', '{"field":"at"}'); end if;
    if v_at <= o.at then perform fleet.rental_stop('wrong', 'The return has to be after the hand-over.', '{"field":"at"}'); end if;
    v_at := least(v_at, now());
    if v_at < now() - interval '15 minutes' then v_why := fleet.rental_text(p_data, 'timeReason', 'A reason for the earlier time', 300, true); end if;
  end if;
  v_sums := fleet.rental_back_sums(r, v_at, h.km, h.fuel_eighths);
  if (v_sums ->> 'kmADay')::numeric > 1500 and not coalesce((p_data ->> 'kmIsRight')::boolean, false) then
    perform fleet.rental_stop('km_high', (h.km - o.km) || ' km is more than 1,500 a day. Is this right?', '{"field":"km"}');
  end if;
  perform fleet.rental_drop_files(p_org, h.draft);
  update fleet.rental_handovers set at = v_at, done_at = now(), done_by = p_user, step = 7, next_use = v_next, time_reason = v_why, draft = '{}'::jsonb where id = h.id;
  update fleet.rentals set status = 'returned', back_at = v_at where id = r.id returning * into r;
  update fleet.rental_holds set released_at = now() where rental_id = r.id and released_at is null;
  perform fleet.rental_event(p_org, r.id, 'taken_back', p_user, h.km || ' km, fuel ' || h.fuel_eighths || '/8' || coalesce('. ' || v_why, ''));
  -- Late, km and fuel: the worked-out sum, unless someone with the right lowers it and says why.
  for c in select * from jsonb_array_elements(v_sums -> 'charges') loop
    v_minor := (c ->> 'amountMinor')::bigint;
    a := p_data -> 'changed' -> (c ->> 'kind');
    if a is not null and jsonb_typeof(a) = 'object' and (a ->> 'amountMinor')::bigint is distinct from v_minor then
      if not v_money then perform fleet.rental_stop('not_allowed', 'You can''t change a charge.'); end if;
      if (a ->> 'amountMinor')::bigint < 0 or (a ->> 'amountMinor')::bigint > v_minor then perform fleet.rental_stop('wrong', 'This charge can be lowered, not raised.', jsonb_build_object('field', c ->> 'kind')); end if;
      perform fleet.rental_text(a, 'reason', 'A reason for changing the charge', 300, true);
      perform fleet.rental_event(p_org, r.id, 'charge_lowered', p_user, fleet.rental_charge_name(c ->> 'kind') || ' from ' || fleet.rental_money_text(v_minor) || ' to ' || fleet.rental_money_text((a ->> 'amountMinor')::bigint) || '. ' || (a ->> 'reason'));
      v_minor := (a ->> 'amountMinor')::bigint;
    end if;
    if v_minor > 0 then perform fleet.rental_add_charge(r, c ->> 'kind', v_minor, p_user, jsonb_build_object('sum', c ->> 'sum', 'reason', a ->> 'reason')); end if;
  end loop;
  for c in select * from jsonb_array_elements(coalesce(p_data -> 'damage', '[]'::jsonb)) loop
    v_minor := coalesce(fleet.rental_minor(c, 'amountMinor', 'Damage cost'), 0);
    if v_minor > 0 and not v_money then perform fleet.rental_stop('not_allowed', 'Mark the damage as "Cost to come". Someone who handles money enters the cost.'); end if;
    if v_minor = 0 and not coalesce((c ->> 'costToCome')::boolean, false) then perform fleet.rental_stop('needed', 'Type the damage cost, or pick "Cost to come".'); end if;
    if jsonb_array_length(coalesce(c -> 'files', '[]'::jsonb)) = 0 then perform fleet.rental_stop('photos', 'Every damage needs a photo.'); end if;
    v_id := fleet.rental_add_charge(r, 'damage', v_minor, p_user, jsonb_build_object('note', left(c ->> 'note', 300), 'place', left(c ->> 'place', 80)));
    for f in select * from jsonb_array_elements(c -> 'files') loop
      insert into fleet.rental_photos (organization_id, rental_id, handover_id, charge_id, side, file, created_by) values (p_org, r.id, h.id, v_id, 'damage', f #>> '{}', p_user);
    end loop;
  end loop;
  -- Every day left of the agreed price, dated the return day.
  perform fleet.rental_count_days(r.id, fleet.rental_day_of(v_at), true, p_user);
  return jsonb_build_object('id', r.id, 'handoverId', h.id, 'vehicleId', r.vehicle_id, 'km', h.km, 'at', v_at, 'nextUse', v_next, 'version', fleet.rental_touch(r.id));
end $$;

-- Changing the car on the road: the first comes in and the second goes out in one step.
create or replace function fleet.rental_do_swap_car(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals; s fleet.rental_settings := fleet.rental_settings_of(p_org); t fleet.rental_car_terms; o fleet.rental_handovers; hi fleet.rental_handovers; ho fleet.rental_handovers; v_new text := p_data ->> 'vehicleId'; v_old text; v_way jsonb; v_during tstzrange; v_checks jsonb; v_fuel jsonb;
  v_reason text := fleet.rental_text(p_data, 'reason', 'Reason', 300, true);
begin
  select x.vehicle_id into v_old from fleet.rentals x where x.id = (p_data ->> 'id')::uuid and x.organization_id = p_org;
  perform 1 from fleet.vehicles v where v.id in (v_old, v_new) and v.organization_id = p_org::text order by v.id for update;
  r := fleet.rental_open(p_org, p_data);
  perform fleet.rental_need(r, 'out');
  if v_new = r.vehicle_id then perform fleet.rental_stop('wrong', 'Pick another car.'); end if;
  perform fleet.rental_lock_car(p_org, v_new);
  select * into t from fleet.rental_car_terms where vehicle_id = v_new and organization_id = p_org and offered;
  if not found then perform fleet.rental_stop('not_offered', 'This car isn''t offered for rent.'); end if;
  if exists (select 1 from fleet.rental_handovers x where x.rental_id = r.id and x.vehicle_id = v_new and x.done_at is not null and x.undone_at is null) then perform fleet.rental_stop('wrong', 'This renter already had that car on this rental. Pick another.'); end if;
  if now() >= r.due_at then perform fleet.rental_stop('late', 'The return time has already passed. Change the dates first.'); end if;
  o := fleet.rental_out_now(r.id);
  select * into hi from fleet.rental_handovers x where x.rental_id = r.id and x.vehicle_id = r.vehicle_id and x.kind = 'in' and x.undone_at is null for update;
  select * into ho from fleet.rental_handovers x where x.rental_id = r.id and x.vehicle_id = v_new and x.kind = 'out' and x.undone_at is null for update;
  if hi.id is null or ho.id is null or fleet.rental_six_photos(hi.id) < 6 or fleet.rental_six_photos(ho.id) < 6 then perform fleet.rental_stop('photos', 'All six photos of both cars are needed.'); end if;
  if hi.km is null or hi.fuel_eighths is null or ho.km is null or ho.fuel_eighths is null then perform fleet.rental_stop('km', 'Km and fuel of both cars are needed.'); end if;
  if hi.km < o.km then perform fleet.rental_stop('km_less', 'The first car went out with ' || o.km || ' km. The km now can''t be less.', '{"field":"km"}'); end if;
  v_during := tstzrange(now(), r.due_at + make_interval(hours => s.gap_hours));
  v_way := fleet.rental_in_the_way(v_new, v_during, r.id);
  if v_way is not null then perform fleet.rental_stop('taken', 'That car isn''t free. ' || (v_way ->> 'say') || '.', jsonb_build_object('inTheWay', v_way)); end if;
  v_checks := fleet.rental_checks(p_org, v_new, fleet.rental_people(r.id), now(), r.due_at, true, r.id);
  -- The renter already has a car, so only what is wrong with the new car, or their licence, stops this.
  select coalesce(jsonb_agg(c), '[]'::jsonb) into v_checks from jsonb_array_elements(v_checks) c where c ->> 'about' = 'car' or c ->> 'code' in ('licence', 'blocked');
  perform fleet.rental_refuse_stops(v_checks, p_perms, null);
  -- Fuel is counted for each car apart, so the first car's is settled now.
  select c into v_fuel from jsonb_array_elements(fleet.rental_back_sums(r, now(), hi.km, hi.fuel_eighths) -> 'charges') c where c ->> 'kind' = 'fuel';
  if (v_fuel ->> 'amountMinor')::bigint > 0 then perform fleet.rental_add_charge(r, 'fuel', (v_fuel ->> 'amountMinor')::bigint, p_user, jsonb_build_object('sum', v_fuel ->> 'sum', 'note', 'First car')); end if;
  -- Days up to yesterday belong to the first car, even when last night's count was missed.
  perform fleet.rental_count_days(r.id, fleet.rental_day_of(now()) - 1, false, p_user);
  perform fleet.rental_drop_files(p_org, jsonb_build_array(hi.draft, ho.draft));
  update fleet.rental_handovers set at = now(), done_at = now(), done_by = p_user, step = 7, next_use = coalesce(nullif(p_data ->> 'nextUse', ''), 'shop'), draft = '{}'::jsonb where id = hi.id;
  update fleet.rental_handovers set at = now(), done_at = now(), done_by = p_user, step = 7, draft = '{}'::jsonb where id = ho.id;
  update fleet.rental_holds set released_at = now() where rental_id = r.id and released_at is null;
  begin
    insert into fleet.rental_holds (organization_id, vehicle_id, kind, rental_id, during, created_by) values (p_org, v_new, 'rental', r.id, v_during, p_user);
  exception when exclusion_violation then perform fleet.rental_taken(p_org, v_new, v_during, r.id);
  end;
  update fleet.rentals set vehicle_id = v_new where id = r.id;
  perform fleet.rental_event(p_org, r.id, 'car_changed', p_user, v_reason, jsonb_build_object('vehicleId', v_old, 'km', hi.km), jsonb_build_object('vehicleId', v_new, 'km', ho.km));
  return jsonb_build_object('id', r.id, 'version', fleet.rental_touch(r.id), 'at', now(), 'in', jsonb_build_object('vehicleId', v_old, 'km', hi.km, 'handoverId', hi.id), 'out', jsonb_build_object('vehicleId', v_new, 'km', ho.km, 'handoverId', ho.id));
end $$;

create or replace function fleet.rental_do_note(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data);
begin
  update fleet.rentals set note = fleet.rental_text(p_data, 'note', 'Note', 1000), pickup_place = fleet.rental_text(p_data, 'pickupPlace', 'Pickup place', 160) where id = r.id;
  perform fleet.rental_event(p_org, r.id, 'note_changed', p_user);
  return jsonb_build_object('id', r.id, 'version', fleet.rental_touch(r.id));
end $$;

-- Written when someone opens a full licence number or photo.
create or replace function fleet.rental_do_licence_seen(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare n fleet.renters;
begin
  select * into n from fleet.renters where id = (p_data ->> 'id')::uuid and organization_id = p_org;
  if not found then perform fleet.rental_stop('not_found', 'That renter wasn''t found.'); end if;
  perform fleet.rental_event(p_org, null, 'licence_seen', p_user, null, null, null, n.id);
  -- Never kept with the command: the answer goes straight to the server, which decodes it.
  return jsonb_build_object('id', n.id);
end $$;

-- ── The one door for every action ───────────────────────────────────────────────────────────────
create or replace function fleet.rental_action_right(p_action text) returns text
language sql immutable set search_path to '' as $$
  select case
    when p_action in ('book', 'change_dates', 'change_car', 'swap_car', 'cancel', 'no_show', 'off_road', 'off_road_end', 'car_ready', 'step', 'hand_over', 'take_back', 'renter_save', 'renter_block', 'renter_remove', 'note') then 'rentals.manage'
    when p_action in ('pay', 'undo_payment', 'refund', 'deposit_use', 'charge', 'undo_charge', 'enter_cost', 'settle', 'close', 'bank_match', 'bank_unmatch', 'toll_pick', 'toll_not_renter') then 'rentals.money'
    when p_action in ('write_off', 'undo_hand_over', 'renter_allow') then 'rentals.override'
    when p_action in ('prices_save', 'prices_copy', 'settings_save') then 'rentals.settings'
    when p_action = 'licence_seen' then 'rentals.licence'
  end
$$;

create or replace function public.svc_rental_command(p_org uuid, p_user uuid, p_command uuid, p_action text, p_data jsonb, p_perms text[]) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_right text := fleet.rental_action_right(p_action); v jsonb; c fleet.rental_commands; n integer;
begin
  if p_org is null or p_command is null then raise exception 'RENTAL:wrong' using detail = 'Something is missing. Try again.'; end if;
  if v_right is null then perform fleet.rental_stop('wrong', 'That action isn''t known.'); end if;
  if not (v_right = any (coalesce(p_perms, '{}'))) then perform fleet.rental_stop('not_allowed', 'You don''t have permission to do that.'); end if;
  insert into fleet.rental_commands (organization_id, command_id, action, created_by) values (p_org, p_command, p_action, p_user) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then
    select * into c from fleet.rental_commands where organization_id = p_org and command_id = p_command;
    if c.action <> p_action then perform fleet.rental_stop('wrong', 'Something went wrong. Try again.'); end if;
    return coalesce(c.result, '{}'::jsonb) || '{"repeat": true}'::jsonb;
  end if;
  execute format('select fleet.%I($1, $2, $3, $4)', 'rental_do_' || p_action) into v using p_org, p_user, p_perms, coalesce(p_data, '{}'::jsonb);
  update fleet.rental_commands set result = v where organization_id = p_org and command_id = p_command;
  return v;
end $$;

-- ── What the screens read ───────────────────────────────────────────────────────────────────────
create or replace function fleet.rental_car_json(p_vehicle text) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('id', v.id, 'plate', coalesce(v.license_plate, v.payload_json ->> 'licensePlate'), 'name', btrim(concat_ws(' ', v.make, v.model)), 'year', v.year,
    'image', coalesce((select p.r2_key from public.vehicle_picture p where p.id = v.picture_id and p.status = 'ready' and p.deleted_at is null), v.payload_json ->> 'image', v.payload_json ->> 'imageUrl'), 'pictureId', v.picture_id, 'color', v.color, 'driver', nullif(btrim(coalesce(v.current_driver_id, '')), '') is not null,
    'odometer', v.payload_json -> 'currentOdometer', 'lines', to_jsonb(v.service_lines))
  from fleet.vehicles v where v.id = p_vehicle
$$;

create or replace function fleet.rental_is_overdue(p_r fleet.rentals) returns boolean
language sql stable set search_path to '' as $$ select p_r.status = 'out' and now() > p_r.due_at + make_interval(mins => p_r.free_minutes) $$;

create or replace function fleet.rental_row_json(p_r fleet.rentals) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('id', p_r.id, 'number', p_r.number, 'status', p_r.status, 'overdue', fleet.rental_is_overdue(p_r), 'startAt', p_r.start_at, 'dueAt', p_r.due_at, 'outAt', p_r.out_at, 'backAt', p_r.back_at,
    'days', p_r.days, 'hireMinor', p_r.hire_minor, 'version', p_r.version, 'renter', (select jsonb_build_object('id', n.id, 'name', n.name, 'phone', n.phone, 'blocked', n.blocked_at is not null) from fleet.renters n where n.id = p_r.renter_id),
    'car', fleet.rental_car_json(p_r.vehicle_id),
    'started', (select h.kind from fleet.rental_handovers h where h.rental_id = p_r.id and h.done_at is null and h.undone_at is null and p_r.status in ('booked', 'out') and h.vehicle_id = p_r.vehicle_id limit 1),
    'clash', case when p_r.status = 'booked' then (select case when h.kind = 'shop' then 'shop' else 'off_road' end from fleet.rental_holds h where h.vehicle_id = p_r.vehicle_id and h.released_at is null and h.clash and h.during && tstzrange(p_r.start_at, p_r.due_at) limit 1) end,
    'carNotBack', p_r.status = 'booked' and (fleet.rental_overdue_on(p_r.vehicle_id, p_r.id)).id is not null)
$$;

-- Where a toll was: the plaza's own name, else what the paper said.
create or replace function fleet.rental_toll_place(p_t toll.charges) returns text
language sql stable set search_path to '' as $$
  select coalesce((select z.name from fleet.toll_plazas z where z.id::text = p_t.plaza_id), p_t.evidence ->> 'plaza_name', p_t.evidence ->> 'plaza', 'Toll')
$$;

create or replace function fleet.rental_to_check_count(p_org uuid) returns integer
language sql stable set search_path to '' as $$
  select ((select count(*) from fleet.rental_toll_answers a where a.organization_id = p_org and a.answer = 'waiting')
    + (select coalesce(sum(costs_to_come), 0) from fleet.rental_money(p_org, coalesce((select array_agg(x.id) from fleet.rentals x where x.organization_id = p_org and x.status = 'returned'), '{}'::uuid[])))
    + (select count(*) from fleet.rentals r where r.organization_id = p_org and r.status = 'booked' and ((fleet.rental_overdue_on(r.vehicle_id, r.id)).id is not null
        or exists (select 1 from fleet.rental_holds h where h.vehicle_id = r.vehicle_id and h.released_at is null and h.clash and h.during && tstzrange(r.start_at, r.due_at)))))::integer
$$;

create or replace function fleet.rental_read_counts(p_org uuid, p_data jsonb) returns jsonb
language sql stable set search_path to '' as $$
  with r as (select x.* from fleet.rentals x where x.organization_id = p_org and x.status in ('booked', 'out', 'returned', 'cancelled', 'no_show')),
  m as (select * from fleet.rental_money(p_org, coalesce((select array_agg(id) from r), '{}'::uuid[])))
  select jsonb_build_object(
    'goingOut', (select count(*) from r where status = 'booked' and fleet.rental_day_of(start_at) = fleet.rental_day_of(now())),
    'dueBack', (select count(*) from r where status = 'out' and fleet.rental_day_of(due_at) = fleet.rental_day_of(now())),
    'overdue', (select count(*) from r where fleet.rental_is_overdue(r)),
    'out', (select count(*) from r where status = 'out'), 'booked', (select count(*) from r where status = 'booked'), 'returned', (select count(*) from r where status = 'returned'),
    'owedMinor', (select coalesce(sum(greatest(0, m.owed)), 0) from m join r on r.id = m.rental_id where r.status in ('out', 'returned')),
    'owing', (select count(*) from m join r on r.id = m.rental_id where r.status in ('out', 'returned') and m.owed > 0),
    'depositsMinor', (select coalesce(sum(m.deposit_held), 0) from m),
    'toSettle', (select count(*) from r join m on m.rental_id = r.id where r.status in ('cancelled', 'no_show') and (m.owed <> 0 or m.deposit_held <> 0)),
    'all', (select count(*) from fleet.rentals x where x.organization_id = p_org), 'closed', (select count(*) from fleet.rentals x where x.organization_id = p_org and x.status = 'closed'),
    'cancelled', (select count(*) from r where status = 'cancelled'), 'noShow', (select count(*) from r where status = 'no_show'),
    'toCheck', fleet.rental_to_check_count(p_org))
$$;

create or replace function fleet.rental_read_calendar(p_org uuid, p_data jsonb) returns jsonb
language plpgsql stable set search_path to '' as $$
declare v_from date := coalesce(fleet.rental_date(p_data, 'from', 'From'), fleet.rental_day_of(now())); v_to date := coalesce(fleet.rental_date(p_data, 'to', 'To'), fleet.rental_day_of(now()) + 13); v_range tstzrange;
begin
  if v_to < v_from or v_to - v_from > 61 then perform fleet.rental_stop('wrong', 'Pick up to 62 days.'); end if;
  v_range := tstzrange(v_from::timestamp at time zone 'America/Jamaica', (v_to + 1)::timestamp at time zone 'America/Jamaica');
  return jsonb_build_object('from', v_from, 'to', v_to, 'today', fleet.rental_day_of(now()), 'now', now(), 'counts', fleet.rental_read_counts(p_org, '{}'),
    'carsOwned', (select count(*) from fleet.vehicles v where v.organization_id = p_org::text),
    'cars', (select coalesce(jsonb_agg(x.j order by x.driver, x.plate), '[]'::jsonb) from (
      select nullif(btrim(coalesce(v.current_driver_id, '')), '') is not null as driver, v.license_plate as plate,
        fleet.rental_car_json(v.id) || jsonb_build_object('dayMinor', t.day_minor, 'offered', t.offered,
          'nextUse', (select h.next_use from fleet.rental_handovers h where h.vehicle_id = v.id and h.kind = 'in' and h.done_at is not null and h.undone_at is null order by h.at desc limit 1),
          'bars', (select coalesce(jsonb_agg(b.j order by b.s), '[]'::jsonb) from (
            select lower(h.during) as s, jsonb_build_object('holdId', h.id, 'kind', h.kind, 'from', lower(h.during), 'until', case when h.kind = 'rental' then r.due_at else upper(h.during) end, 'heldUntil', upper(h.during),
              'clash', h.clash, 'reason', h.reason, 'workOrderId', h.work_order_id, 'rental', case when r.id is not null then fleet.rental_row_json(r) - 'car' end) as j
            from fleet.rental_holds h left join fleet.rentals r on r.id = h.rental_id
            where h.vehicle_id = v.id and h.released_at is null and (h.during && v_range or (r.id is not null and fleet.rental_is_overdue(r)))
            union all
            select r.out_at, jsonb_build_object('kind', 'rental', 'from', r.out_at, 'until', r.back_at, 'heldUntil', r.back_at, 'clash', false, 'rental', fleet.rental_row_json(r) - 'car')
            from fleet.rentals r where r.vehicle_id = v.id and r.status in ('returned', 'closed') and r.back_at is not null and r.out_at < r.back_at and tstzrange(r.out_at, r.back_at) && v_range) b)) as j
      from fleet.rental_car_terms t join fleet.vehicles v on v.id = t.vehicle_id
      where t.organization_id = p_org and (t.offered or exists (select 1 from fleet.rental_holds h where h.vehicle_id = v.id and h.released_at is null))) x));
end $$;

create or replace function fleet.rental_read_bookings(p_org uuid, p_data jsonb) returns jsonb
language plpgsql stable set search_path to '' as $$
declare v_status text[] := array(select jsonb_array_elements_text(coalesce(p_data -> 'status', '[]'::jsonb))); v_q text := lower(btrim(coalesce(p_data ->> 'q', ''))); v_like text; v_digits text; v_before integer := (p_data ->> 'before')::integer; v_when text := p_data ->> 'when'; v_limit integer := least(5000, greatest(1, coalesce((p_data ->> 'limit')::integer, 25))); v jsonb; v_n integer;
begin
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_digits := regexp_replace(v_q, '\D', '', 'g');
  with x as (
    select r.*, m.owed, m.deposit_held, m.paid from fleet.rentals r
    join fleet.renters n on n.id = r.renter_id join fleet.vehicles v on v.id = r.vehicle_id
    join fleet.rental_money(p_org) m on m.rental_id = r.id
    where r.organization_id = p_org and (v_before is null or r.number < v_before)
      and (cardinality(v_status) = 0 or r.status = any (v_status) or ('overdue' = any (v_status) and fleet.rental_is_overdue(r))
        or ('owed' = any (v_status) and m.owed > 0 and r.status in ('out', 'returned')) or ('to_settle' = any (v_status) and r.status in ('cancelled', 'no_show') and (m.owed <> 0 or m.deposit_held <> 0)))
      and (v_when is null or (v_when = 'going_out' and r.status = 'booked' and fleet.rental_day_of(r.start_at) = fleet.rental_day_of(now())) or (v_when = 'due_back' and r.status = 'out' and fleet.rental_day_of(r.due_at) = fleet.rental_day_of(now())))
      and (nullif(p_data ->> 'vehicleId', '') is null or r.vehicle_id = p_data ->> 'vehicleId') and (nullif(p_data ->> 'renterId', '') is null or r.renter_id = (p_data ->> 'renterId')::uuid)
      and (v_q = '' or lower(n.name) like v_like or lower(coalesce(v.license_plate, '')) like v_like or lower('r-' || r.number) like v_like or (length(v_digits) >= 3 and regexp_replace(coalesce(n.phone, ''), '\D', '', 'g') like '%' || v_digits || '%'))
    order by r.number desc limit v_limit + 1)
  select count(*), coalesce(jsonb_agg(fleet.rental_row_json(r) || jsonb_build_object('owedMinor', case when x.status in ('cancelled', 'no_show') then x.owed else x.owed end, 'depositHeldMinor', x.deposit_held, 'paidMinor', x.paid) order by x.number desc) filter (where x.number in (select y.number from x y order by y.number desc limit v_limit)), '[]'::jsonb)
    into v_n, v from x join fleet.rentals r on r.id = x.id;
  return jsonb_build_object('rows', v, 'more', v_n > v_limit);
end $$;

create or replace function fleet.rental_handover_json(p_h fleet.rental_handovers) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('id', p_h.id, 'kind', p_h.kind, 'step', p_h.step, 'draft', p_h.draft, 'at', p_h.at, 'km', p_h.km, 'fuelEighths', p_h.fuel_eighths, 'marks', p_h.marks, 'nextUse', p_h.next_use, 'doneAt', p_h.done_at, 'doneBy', p_h.done_by,
    'undoneAt', p_h.undone_at, 'undoneReason', p_h.undone_reason, 'agreementVersion', p_h.agreement_version, 'signed', p_h.agreement_mark is not null, 'signatures', p_h.signatures, 'overrideReason', p_h.override_reason, 'timeReason', p_h.time_reason, 'car', fleet.rental_car_json(p_h.vehicle_id),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'side', p.side, 'file', p.file) order by p.created_at), '[]'::jsonb) from fleet.rental_photos p where p.handover_id = p_h.id))
$$;

create or replace function fleet.rental_renter_json(p_n fleet.renters) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('id', p_n.id, 'name', p_n.name, 'phone', p_n.phone, 'email', p_n.email, 'address', p_n.address, 'birthDate', p_n.birth_date, 'licenceCountry', p_n.licence_country, 'issuedBy', p_n.issued_by, 'licenceLast3', p_n.licence_last3,
    'licenceClass', p_n.licence_class, 'licenceExpiry', p_n.licence_expiry, 'firstIssued', p_n.first_issued, 'emergencyName', p_n.emergency_name, 'emergencyPhone', p_n.emergency_phone, 'notes', p_n.notes, 'blockedAt', p_n.blocked_at, 'blockedReason', p_n.blocked_reason,
    'removedAt', p_n.details_removed_at, 'hasLicencePhotos', p_n.licence_front_file is not null, 'hasPassport', p_n.passport_code is not null or p_n.passport_file is not null, 'version', p_n.version, 'createdAt', p_n.created_at)
$$;

create or replace function fleet.rental_read_rental(p_org uuid, p_data jsonb) returns jsonb
language plpgsql stable set search_path to '' as $$
declare r fleet.rentals; m record; s fleet.rental_settings;
begin
  begin select * into r from fleet.rentals where id = (p_data ->> 'id')::uuid and organization_id = p_org; exception when invalid_text_representation then null; end;
  if r.id is null then perform fleet.rental_stop('not_found', 'That rental wasn''t found.'); end if;
  select * into m from fleet.rental_money(p_org, array[r.id]);
  select * into s from fleet.rental_settings where organization_id = p_org;
  return fleet.rental_row_json(r) || jsonb_build_object(
    'mix', r.mix, 'dayMinor', r.day_minor, 'weekMinor', r.week_minor, 'monthMinor', r.month_minor, 'depositDueMinor', r.deposit_due_minor, 'cancelFeeMinor', r.cancel_fee_minor, 'noShowFeeMinor', r.no_show_fee_minor, 'freeMinutes', r.free_minutes,
    'kmPerDay', r.km_per_day, 'extraKmMinor', r.extra_km_minor, 'pickupPlace', r.pickup_place, 'note', r.note, 'pastReason', r.past_reason, 'overrideReason', r.override_reason, 'endReason', r.end_reason, 'closedAt', r.closed_at, 'daysUsed', r.days_posted, 'hireCounts', r.hire_counts,
    'money', jsonb_build_object('hireMinor', m.hire, 'extrasMinor', m.extras, 'discountsMinor', m.discounts, 'paidMinor', m.paid, 'refundedMinor', m.refunded, 'depositInMinor', m.deposit_in, 'depositUsedMinor', m.deposit_used, 'depositOutMinor', m.deposit_out, 'writtenOffMinor', m.written_off, 'owedMinor', m.owed, 'depositHeldMinor', m.deposit_held, 'costsToCome', m.costs_to_come),
    'tollsUntil', case when r.back_at is not null then fleet.rental_day_of(r.back_at) + coalesce(s.keep_deposit_days, 7) end,
    'drivers', (select jsonb_agg(fleet.rental_renter_json(n) || jsonb_build_object('main', d.main) order by d.main desc, n.name) from fleet.rental_drivers d join fleet.renters n on n.id = d.renter_id where d.rental_id = r.id),
    'handovers', (select coalesce(jsonb_agg(fleet.rental_handover_json(h) order by h.created_at), '[]'::jsonb) from fleet.rental_handovers h where h.rental_id = r.id),
    'lastMarks', (select h.marks from fleet.rental_handovers h where h.vehicle_id = r.vehicle_id and h.done_at is not null and h.undone_at is null order by h.at desc limit 1),
    'charges', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'amountMinor', c.amount_minor, 'pending', c.pending, 'settlesId', c.settles_id, 'sum', c.sum_shown, 'note', c.note, 'reason', c.reason, 'place', c.place, 'ticketNumber', c.ticket_number, 'happenedAt', c.happened_at, 'tollChargeId', c.toll_charge_id,
      'undoes', c.undoes, 'undone', exists (select 1 from fleet.rental_charges u where u.undoes = c.id), 'settled', exists (select 1 from fleet.rental_charges u where u.settles_id = c.id and not exists (select 1 from fleet.rental_charges y where y.undoes = u.id)), 'at', c.created_at, 'by', c.created_by,
      'toll', (select jsonb_build_object('place', fleet.rental_toll_place(t), 'at', t.occurred_at, 'precision', t.time_precision) from toll.charges t where t.id = c.toll_charge_id),
      'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'side', p.side, 'file', p.file)), '[]'::jsonb) from fleet.rental_photos p where p.charge_id = c.id)) order by c.created_at), '[]'::jsonb) from fleet.rental_charges c where c.rental_id = r.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'receipt', p.receipt, 'kind', p.kind, 'amountMinor', p.amount_minor, 'method', p.method, 'paidOn', p.paid_on, 'reference', p.reference, 'cardLast4', p.card_last4, 'approvalCode', p.approval_code, 'file', p.file, 'reason', p.reason, 'undoes', p.undoes,
      'undone', exists (select 1 from fleet.rental_payments u where u.undoes = p.id), 'banked', exists (select 1 from fleet.rental_banking_payments b where b.payment_id = p.id and b.undone_at is null), 'at', p.created_at, 'by', p.created_by) order by p.created_at), '[]'::jsonb) from fleet.rental_payments p where p.rental_id = r.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'what', e.what, 'detail', e.detail, 'at', e.at, 'by', e.by, 'before', e.before, 'after', e.after) order by e.id desc), '[]'::jsonb) from (select * from fleet.rental_events z where z.rental_id = r.id order by z.id desc limit 200) e),
    'agreement', case when s.agreement_text is not null then jsonb_build_object('ready', btrim(s.agreement_text) <> '', 'version', s.agreement_version) end,
    'canUndoHandOver', r.status = 'out' and r.days_posted = 0 and (fleet.rental_out_now(r.id)).done_at > now() - interval '1 hour',
    'nextBooking', (select jsonb_build_object('id', b.id, 'number', b.number, 'startAt', b.start_at) from fleet.rentals b where b.vehicle_id = r.vehicle_id and b.id <> r.id and b.status = 'booked' and b.start_at > r.start_at order by b.start_at limit 1));
end $$;

create or replace function fleet.rental_read_agreement(p_org uuid, p_data jsonb) returns jsonb
language plpgsql stable set search_path to '' as $$
declare r fleet.rentals; v jsonb;
begin
  begin select * into r from fleet.rentals where id = (p_data ->> 'id')::uuid and organization_id = p_org; exception when invalid_text_representation then null; end;
  if r.id is null then perform fleet.rental_stop('not_found', 'That rental wasn''t found.'); end if;
  v := fleet.rental_agreement(r);
  return v || jsonb_build_object('textMark', md5(v ->> 'text'));
end $$;

create or replace function fleet.rental_read_free(p_org uuid, p_data jsonb) returns jsonb
language plpgsql stable set search_path to '' as $$
declare v_start timestamptz := fleet.rental_time(p_data, 'startAt', 'Pickup time'); v_due timestamptz := fleet.rental_time(p_data, 'dueAt', 'Return time'); s fleet.rental_settings; v_days integer; v_not uuid := nullif(p_data ->> 'rentalId', '')::uuid; v_during tstzrange;
begin
  if v_due <= v_start then perform fleet.rental_stop('wrong', 'The return has to be after the pickup.', '{"field":"dueAt"}'); end if;
  select * into s from fleet.rental_settings where organization_id = p_org;
  v_days := fleet.rental_days_between(v_start, v_due, coalesce((select r.free_minutes from fleet.rentals r where r.id = v_not and r.organization_id = p_org), s.free_minutes, 60));
  v_during := tstzrange(v_start, v_due + make_interval(hours => coalesce(s.gap_hours, 2)));
  return jsonb_build_object('days', v_days, 'cancelFeeMinor', coalesce(s.cancel_fee_minor, 0), 'noShowFeeMinor', coalesce(s.no_show_fee_minor, 0), 'cars', (
    select coalesce(jsonb_agg(fleet.rental_car_json(t.vehicle_id) || jsonb_build_object('quote', fleet.rental_quote(t.day_minor, t.week_minor, t.month_minor, v_days), 'dayMinor', t.day_minor, 'weekMinor', t.week_minor, 'monthMinor', t.month_minor, 'depositMinor', t.deposit_minor, 'kmPerDay', t.km_per_day, 'extraKmMinor', t.extra_km_minor,
      'inTheWay', fleet.rental_in_the_way(t.vehicle_id, v_during, v_not), 'checks', fleet.rental_checks(p_org, t.vehicle_id, '{}'::uuid[], v_start, v_due, false, v_not)) order by (fleet.rental_quote(t.day_minor, t.week_minor, t.month_minor, v_days) ->> 'total')::bigint), '[]'::jsonb)
    from fleet.rental_car_terms t where t.organization_id = p_org and t.offered));
end $$;

create or replace function fleet.rental_read_checks(p_org uuid, p_data jsonb) returns jsonb
language plpgsql stable set search_path to '' as $$
declare r fleet.rentals; v_people uuid[];
begin
  if nullif(p_data ->> 'rentalId', '') is not null then
    select * into r from fleet.rentals where id = (p_data ->> 'rentalId')::uuid and organization_id = p_org;
    if not found then perform fleet.rental_stop('not_found', 'That rental wasn''t found.'); end if;
    return jsonb_build_object('checks', fleet.rental_checks(p_org, coalesce(nullif(p_data ->> 'vehicleId', ''), r.vehicle_id), fleet.rental_people(r.id), now(), r.due_at, true, r.id),
      'papers', (select jsonb_build_object('fitness', fleet.rental_paper_day(v.payload_json, 'fitnessExpiry'), 'registration', fleet.rental_paper_day(v.payload_json, 'registrationExpiry'), 'insurance', fleet.rental_paper_day(v.payload_json, 'insuranceExpiry'), 'coversHire', t.insurance_covers_hire)
        from fleet.vehicles v left join fleet.rental_car_terms t on t.vehicle_id = v.id where v.id = coalesce(nullif(p_data ->> 'vehicleId', ''), r.vehicle_id) and v.organization_id = p_org::text));
  end if;
  select array_agg(e::uuid) into v_people from jsonb_array_elements_text(coalesce(p_data -> 'renterIds', '[]'::jsonb)) e;
  return jsonb_build_object('checks', fleet.rental_checks(p_org, nullif(p_data ->> 'vehicleId', ''), coalesce(v_people, '{}'), fleet.rental_time(p_data, 'startAt', 'Pickup time'), fleet.rental_time(p_data, 'dueAt', 'Return time'), false));
end $$;

create or replace function fleet.rental_read_back_sums(p_org uuid, p_data jsonb) returns jsonb
language plpgsql stable set search_path to '' as $$
declare r fleet.rentals;
begin
  select * into r from fleet.rentals where id = (p_data ->> 'id')::uuid and organization_id = p_org;
  if not found then perform fleet.rental_stop('not_found', 'That rental wasn''t found.'); end if;
  return fleet.rental_back_sums(r, coalesce(nullif(p_data ->> 'at', '')::timestamptz, now()), (p_data ->> 'km')::integer, (p_data ->> 'fuelEighths')::integer);
end $$;

create or replace function fleet.rental_read_quote(p_org uuid, p_data jsonb) returns jsonb
language plpgsql stable set search_path to '' as $$
declare r fleet.rentals; v_days integer; q jsonb; v_start timestamptz; v_due timestamptz := fleet.rental_time(p_data, 'dueAt', 'Return time'); s fleet.rental_settings;
begin
  select * into r from fleet.rentals where id = (p_data ->> 'id')::uuid and organization_id = p_org;
  if not found then perform fleet.rental_stop('not_found', 'That rental wasn''t found.'); end if;
  select * into s from fleet.rental_settings where organization_id = p_org;
  v_start := coalesce(nullif(p_data ->> 'startAt', '')::timestamptz, r.start_at);
  if v_due <= v_start then perform fleet.rental_stop('wrong', 'The return has to be after the pickup.', '{"field":"dueAt"}'); end if;
  v_days := fleet.rental_days_between(v_start, v_due, r.free_minutes);
  q := fleet.rental_quote(r.day_minor, r.week_minor, r.month_minor, v_days);
  return jsonb_build_object('days', v_days, 'mix', q, 'totalMinor', greatest((q ->> 'total')::bigint, case when r.status = 'out' then r.hire_minor else 0 end), 'oldMinor', r.hire_minor, 'oldDays', r.days, 'inTheWay', fleet.rental_in_the_way(r.vehicle_id, tstzrange(v_start, v_due + make_interval(hours => s.gap_hours)), r.id));
end $$;

create or replace function fleet.rental_read_renters(p_org uuid, p_data jsonb) returns jsonb
language plpgsql stable set search_path to '' as $$
declare v_q text := lower(btrim(coalesce(p_data ->> 'q', ''))); v_like text; v_digits text; v_f text := p_data ->> 'filter'; v_skip integer := greatest(0, coalesce((p_data ->> 'skip')::integer, 0)); v jsonb; v_n integer;
begin
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_digits := regexp_replace(v_q, '\D', '', 'g');
  with mo as (select r.renter_id, sum(greatest(0, m.owed)) filter (where r.status in ('out', 'returned')) as owed, max(r.start_at) as last_at, count(*) as how_many from fleet.rentals r join fleet.rental_money(p_org) m on m.rental_id = r.id where r.organization_id = p_org group by r.renter_id),
  x as (select n as row, n.name, n.id, coalesce(mo.owed, 0) as owed, mo.last_at, coalesce(mo.how_many, 0) as rentals from fleet.renters n left join mo on mo.renter_id = n.id
    where n.organization_id = p_org and (n.details_removed_at is null or n.blocked_at is not null) and (v_f is null or (v_f = 'blocked' and n.blocked_at is not null) or (v_f = 'owes' and mo.owed > 0))
      and (v_q = '' or lower(n.name) like v_like or lower(coalesce(n.licence_last3, '')) = v_q or (length(v_digits) >= 3 and regexp_replace(coalesce(n.phone, ''), '\D', '', 'g') like '%' || v_digits || '%'))
    order by mo.last_at desc nulls last, n.created_at desc, n.id offset v_skip limit 26)
  select count(*), coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'phone', (x.row).phone, 'licenceLast3', (x.row).licence_last3, 'licenceExpiry', (x.row).licence_expiry, 'blocked', (x.row).blocked_at is not null, 'blockedReason', (x.row).blocked_reason, 'owedMinor', x.owed, 'lastAt', x.last_at, 'rentals', x.rentals) order by x.last_at desc nulls last, (x.row).created_at desc, x.id), '[]'::jsonb) into v_n, v from x;
  return jsonb_build_object('rows', case when v_n > 25 then v - 25 else v end, 'more', v_n > 25);
end $$;

create or replace function fleet.rental_read_renter(p_org uuid, p_data jsonb) returns jsonb
language plpgsql stable set search_path to '' as $$
declare n fleet.renters;
begin
  begin select * into n from fleet.renters where id = (p_data ->> 'id')::uuid and organization_id = p_org; exception when invalid_text_representation then null; end;
  if n.id is null then perform fleet.rental_stop('not_found', 'That renter wasn''t found.'); end if;
  return fleet.rental_renter_json(n) || jsonb_build_object(
    'rentals', (select coalesce(jsonb_agg(fleet.rental_row_json(r) || jsonb_build_object('owedMinor', m.owed) order by r.start_at desc), '[]'::jsonb) from fleet.rentals r join fleet.rental_money(p_org) m on m.rental_id = r.id where r.organization_id = p_org and exists (select 1 from fleet.rental_drivers d where d.rental_id = r.id and d.renter_id = n.id)),
    'owedMinor', (select coalesce(sum(greatest(0, m.owed)), 0) from fleet.rentals r join fleet.rental_money(p_org) m on m.rental_id = r.id where r.organization_id = p_org and r.renter_id = n.id and r.status in ('out', 'returned')),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('what', e.what, 'detail', e.detail, 'at', e.at, 'by', e.by) order by e.id desc), '[]'::jsonb) from (select * from fleet.rental_events z where z.renter_id = n.id order by z.id desc limit 100) e));
end $$;

create or replace function fleet.rental_read_prices(p_org uuid, p_data jsonb) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('cars', coalesce(jsonb_agg(fleet.rental_car_json(v.id) || jsonb_build_object('saved', t.vehicle_id is not null, 'offered', coalesce(t.offered, false), 'dayMinor', t.day_minor, 'weekMinor', t.week_minor, 'monthMinor', t.month_minor, 'depositMinor', coalesce(t.deposit_minor, 0),
    'kmPerDay', t.km_per_day, 'extraKmMinor', coalesce(t.extra_km_minor, 0), 'tankLitres', t.tank_litres, 'insuranceCoversHire', coalesce(t.insurance_covers_hire, false), 'insuranceFile', t.insurance_file) order by coalesce(t.offered, false) desc, v.license_plate), '[]'::jsonb))
  from fleet.vehicles v left join fleet.rental_car_terms t on t.vehicle_id = v.id and t.organization_id = p_org
  where v.organization_id = p_org::text and (nullif(p_data ->> 'vehicleId', '') is null or v.id = p_data ->> 'vehicleId')
$$;

create or replace function fleet.rental_read_price_example(p_org uuid, p_data jsonb) returns jsonb
language sql immutable set search_path to '' as $$
  select coalesce(jsonb_agg(fleet.rental_quote((p_data ->> 'dayMinor')::bigint, nullif((p_data ->> 'weekMinor')::bigint, 0), nullif((p_data ->> 'monthMinor')::bigint, 0), d) || jsonb_build_object('forDays', d) order by d), '[]'::jsonb) from unnest(array[3, 10, 28]) d where (p_data ->> 'dayMinor')::bigint > 0
$$;

create or replace function fleet.rental_read_settings(p_org uuid, p_data jsonb) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('freeMinutes', coalesce(s.free_minutes, 60), 'gapHours', coalesce(s.gap_hours, 2), 'missedHours', coalesce(s.missed_hours, 24), 'minAge', coalesce(s.min_age, 21), 'keepDepositDays', coalesce(s.keep_deposit_days, 7), 'fuelLitreMinor', s.fuel_litre_minor,
    'cancelFeeMinor', coalesce(s.cancel_fee_minor, 0), 'noShowFeeMinor', coalesce(s.no_show_fee_minor, 0), 'agreementText', coalesce(s.agreement_text, ''), 'agreementVersion', coalesce(s.agreement_version, 0), 'companyName', coalesce(s.company_name, o.name), 'companyPhone', s.company_phone, 'gctRegistered', coalesce(s.gct_registered, false), 'version', coalesce(s.version, 1), 'saved', s.organization_id is not null)
  from public.organizations o left join fleet.rental_settings s on s.organization_id = o.id where o.id = p_org
$$;

create or replace function fleet.rental_read_to_check(p_org uuid, p_data jsonb) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object(
    'tolls', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'place', fleet.rental_toll_place(t), 'at', t.occurred_at, 'precision', t.time_precision, 'amountMinor', t.amount_minor, 'why', a.why, 'car', fleet.rental_car_json(t.vehicle_id),
        'choices', (select coalesce(jsonb_agg(fleet.rental_row_json(r) order by r.start_at desc), '[]'::jsonb) from fleet.rentals r where r.organization_id = p_org and exists (select 1 from fleet.rental_handovers h where h.rental_id = r.id and h.vehicle_id = t.vehicle_id and h.kind = 'out' and h.done_at is not null and h.undone_at is null
          and fleet.rental_day_of(h.at) <= fleet.rental_day_of(t.occurred_at) and not exists (select 1 from fleet.rental_handovers b where b.rental_id = r.id and b.vehicle_id = h.vehicle_id and b.kind = 'in' and b.done_at is not null and b.undone_at is null and fleet.rental_day_of(b.at) < fleet.rental_day_of(t.occurred_at)))) ) order by t.occurred_at), '[]'::jsonb)
      from fleet.rental_toll_answers a join toll.charges t on t.id = a.toll_charge_id where a.organization_id = p_org and a.answer = 'waiting'),
    'costs', (select coalesce(jsonb_agg(jsonb_build_object('chargeId', c.id, 'place', c.place, 'note', c.note, 'at', c.created_at, 'rental', fleet.rental_row_json(r), 'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'file', p.file)), '[]'::jsonb) from fleet.rental_photos p where p.charge_id = c.id)) order by c.created_at), '[]'::jsonb)
      from fleet.rental_charges c join fleet.rentals r on r.id = c.rental_id where c.organization_id = p_org and c.pending and c.undoes is null and not exists (select 1 from fleet.rental_charges u where u.undoes = c.id)
        and not exists (select 1 from fleet.rental_charges z where z.settles_id = c.id and not exists (select 1 from fleet.rental_charges y where y.undoes = z.id))),
    'clashes', (select coalesce(jsonb_agg(x.j order by x.s), '[]'::jsonb) from (select r.start_at as s, fleet.rental_row_json(r) as j from fleet.rentals r where r.organization_id = p_org and r.status = 'booked') x where x.j ->> 'clash' is not null or (x.j ->> 'carNotBack')::boolean))
$$;

create or replace function fleet.rental_read_car(p_org uuid, p_data jsonb) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('car', fleet.rental_car_json(v.id), 'saved', t.vehicle_id is not null, 'offered', coalesce(t.offered, false), 'dayMinor', t.day_minor, 'weekMinor', t.week_minor, 'monthMinor', t.month_minor,
    'now', (select fleet.rental_row_json(r) from fleet.rentals r where r.vehicle_id = v.id and r.status = 'out' limit 1), 'next', (select fleet.rental_row_json(r) from fleet.rentals r where r.vehicle_id = v.id and r.status = 'booked' order by r.start_at limit 1),
    'nextUse', (select h.next_use from fleet.rental_handovers h where h.vehicle_id = v.id and h.kind = 'in' and h.done_at is not null and h.undone_at is null order by h.at desc limit 1),
    'holds', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'kind', h.kind, 'from', lower(h.during), 'until', upper(h.during), 'reason', h.reason, 'clash', h.clash) order by lower(h.during)), '[]'::jsonb) from fleet.rental_holds h where h.vehicle_id = v.id and h.released_at is null and h.kind <> 'rental'),
    'history', (select coalesce(jsonb_agg(fleet.rental_row_json(r) order by r.start_at desc), '[]'::jsonb) from (select distinct z.* from fleet.rentals z where z.organization_id = p_org and (z.vehicle_id = v.id or exists (select 1 from fleet.rental_handovers h where h.rental_id = z.id and h.vehicle_id = v.id and h.done_at is not null)) limit 100) y join fleet.rentals r on r.id = y.id),
    'incomeMinor', (select coalesce(sum(d.amount_minor), 0) from fleet.rental_days d where d.organization_id = p_org and d.vehicle_id = v.id))
  from fleet.vehicles v left join fleet.rental_car_terms t on t.vehicle_id = v.id where v.id = p_data ->> 'vehicleId' and v.organization_id = p_org::text
$$;

create or replace function fleet.rental_read_bank_choices(p_org uuid, p_data jsonb) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('payments', coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'receipt', p.receipt, 'kind', p.kind, 'amountMinor', case when p.kind in ('payment', 'deposit_in') then p.amount_minor else -p.amount_minor end, 'method', p.method, 'paidOn', p.paid_on, 'reference', p.reference, 'rentalId', r.id, 'number', r.number, 'renter', n.name) order by p.paid_on desc, p.created_at desc), '[]'::jsonb))
  from (select x.* from fleet.rental_payments x where x.organization_id = p_org and x.kind in ('payment', 'deposit_in', 'refund', 'deposit_out') and x.undoes is null and not exists (select 1 from fleet.rental_payments u where u.undoes = x.id)
    and not exists (select 1 from fleet.rental_banking_payments b where b.payment_id = x.id and b.undone_at is null) and x.paid_on <= coalesce((p_data ->> 'postedOn')::date, current_date) + 3 order by x.paid_on desc, x.created_at desc limit 200) p
  join fleet.rentals r on r.id = p.rental_id join fleet.renters n on n.id = r.renter_id
$$;

create or replace function public.svc_rental_read(p_org uuid, p_what text, p_data jsonb) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v jsonb;
begin
  if p_org is null or p_what not in ('counts', 'calendar', 'bookings', 'rental', 'free', 'checks', 'back_sums', 'quote', 'renters', 'renter', 'prices', 'price_example', 'settings', 'to_check', 'car', 'bank_choices', 'agreement') then
    raise exception 'RENTAL:wrong' using detail = 'That isn''t known.';
  end if;
  execute format('select fleet.%I($1, $2)', 'rental_read_' || p_what) into v using p_org, coalesce(p_data, '{}'::jsonb);
  return v;
end $$;

-- Cars about to be deleted. Gives back the ones that were ever booked or rented: those records stay, so nothing is changed.
-- When there are none, their prices and off-road marks go, or they would stop the delete.
create or replace function public.svc_rental_forget_cars(p_org uuid, p_vehicles text[]) returns text[]
language plpgsql security definer set search_path to '' as $$
declare v_kept text[];
begin
  perform 1 from fleet.vehicles v where v.id = any (p_vehicles) and v.organization_id = p_org::text order by v.id for update;
  select array_agg(distinct x) into v_kept from unnest(p_vehicles) x where exists (select 1 from fleet.rentals r where r.organization_id = p_org and r.vehicle_id = x)
    or exists (select 1 from fleet.rental_handovers h where h.organization_id = p_org and h.vehicle_id = x) or exists (select 1 from fleet.rental_holds h where h.organization_id = p_org and h.vehicle_id = x and h.kind = 'rental');
  if v_kept is not null then return v_kept; end if;
  perform fleet.rental_drop_files(p_org, (select jsonb_agg(jsonb_build_object('file', t.insurance_file)) from fleet.rental_car_terms t where t.vehicle_id = any (p_vehicles) and t.organization_id = p_org));
  delete from fleet.rental_holds h where h.vehicle_id = any (p_vehicles) and h.organization_id = p_org;
  delete from fleet.rental_car_terms t where t.vehicle_id = any (p_vehicles) and t.organization_id = p_org;
  return '{}';
end $$;

-- What only the server may see: the coded licence number, and where a file is kept. Never sent on as it is.
create or replace function public.svc_rental_private(p_org uuid, p_what text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if p_what = 'licence' then
    return (select jsonb_build_object('licenceCode', n.licence_code, 'passportCode', n.passport_code, 'front', n.licence_front_file, 'back', n.licence_back_file, 'passport', n.passport_file, 'country', n.licence_country) from fleet.renters n where n.id = p_id and n.organization_id = p_org);
  elsif p_what = 'agreement' then
    return (select jsonb_build_object('text', h.agreement_text, 'version', h.agreement_version, 'mark', h.agreement_mark, 'signatures', h.signatures, 'at', h.at, 'undoneAt', h.undone_at, 'rentalId', h.rental_id) from fleet.rental_handovers h where h.id = p_id and h.organization_id = p_org);
  end if;
  return null;
end $$;

-- ── Every night at 00:25 in Jamaica ─────────────────────────────────────────────────────────────
create or replace function fleet.rental_night_one(p_org uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare s fleet.rental_settings := fleet.rental_settings_of(p_org); r record; v_days integer := 0; v_missed integer := 0; v_jobs integer := 0; v_gone integer := 0; v_files integer := 0; x fleet.rentals; n fleet.renters; v_yesterday date := fleet.rental_day_of(now()) - 1;
begin
  -- Every action locks the car first and then the rental, so this does too, in one order. Otherwise the two could wait on each other for ever.
  perform 1 from fleet.vehicles v where v.id in (select q.vehicle_id from fleet.rentals q where q.organization_id = p_org and q.status in ('booked', 'out')) order by v.id for update;
  for r in select id from fleet.rentals where organization_id = p_org and status = 'out' order by id loop
    v_days := v_days + fleet.rental_count_days(r.id, v_yesterday, false);
  end loop;
  for r in select id, vehicle_id from fleet.rentals where organization_id = p_org and status = 'booked' and start_at + make_interval(hours => s.missed_hours) < now() order by id loop
    perform 1 from fleet.vehicles v where v.id = r.vehicle_id for update;
    select * into x from fleet.rentals where id = r.id for update;
    if x.status = 'booked' and x.start_at + make_interval(hours => s.missed_hours) < now() then
      perform fleet.rental_end_unused(x, 'no_show', 'Not picked up in time', null);
      v_missed := v_missed + 1;
    end if;
  end loop;
  for r in select h.work_order_id from fleet.rental_holds h where h.organization_id = p_org and h.kind = 'shop' and h.released_at is null loop
    perform fleet.rental_sync_shop_hold(r.work_order_id);
    v_jobs := v_jobs + 1;
  end loop;
  -- A clash that is over becomes an ordinary hold again.
  for r in select h.id, h.vehicle_id, h.during from fleet.rental_holds h where h.organization_id = p_org and h.kind = 'off_road' and h.clash and h.released_at is null loop
    begin update fleet.rental_holds set clash = false where id = r.id; exception when exclusion_violation then null; end;
  end loop;
  update fleet.rental_holds set released_at = now() where organization_id = p_org and kind = 'off_road' and released_at is null and upper(during) < now();
  -- Licence details whose time is over.
  for n in select y.* from fleet.renters y where y.organization_id = p_org and y.purge_on <= fleet.rental_day_of(now()) and y.blocked_at is null and (y.licence_code is not null or y.licence_mark is not null or y.licence_front_file is not null or y.passport_code is not null or y.passport_file is not null)
    and not exists (select 1 from fleet.rental_drivers d join fleet.rentals q on q.id = d.rental_id where d.renter_id = y.id and q.status in ('booked', 'out', 'returned')) loop
    perform fleet.rental_strip_renter(n, false, null);
    perform fleet.rental_event(p_org, null, 'licence_removed', null, 'Kept 12 months, then removed', null, null, n.id);
    v_gone := v_gone + 1;
  end loop;
  -- Marked do not rent: only the name, the fingerprint and the reason stay after the same time, for 7 years.
  for n in select y.* from fleet.renters y where y.organization_id = p_org and y.blocked_at is not null and y.purge_on <= fleet.rental_day_of(now()) and y.details_removed_at is null
    and not exists (select 1 from fleet.rental_drivers d join fleet.rentals q on q.id = d.rental_id where d.renter_id = y.id and q.status in ('booked', 'out', 'returned')) loop
    perform fleet.rental_strip_renter(n, true, null);
    v_gone := v_gone + 1;
  end loop;
  update fleet.renters set licence_mark = null, name = 'Removed renter', birth_date = null, blocked_reason = null where organization_id = p_org and details_removed_at is not null and coalesce(blocked_at, details_removed_at) < now() - interval '7 years' and name <> 'Removed renter';
  -- Agreements and hand-over photos after 7 years.
  with old as (select z.id from fleet.rentals z where z.organization_id = p_org and z.status = 'closed' and z.closed_at < now() - interval '7 years'),
  gone as (delete from fleet.rental_photos p using old where p.rental_id = old.id returning p.file)
  insert into fleet.rental_file_purges (file, organization_id) select file, p_org from gone on conflict do nothing;
  get diagnostics v_files = row_count;
  delete from fleet.rental_commands where organization_id = p_org and created_at < now() - interval '60 days';
  return jsonb_build_object('days', v_days, 'missed', v_missed, 'shopJobs', v_jobs, 'renters', v_gone, 'files', v_files);
end $$;

create table fleet.rental_night_runs (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  ran_at timestamptz not null default now(),
  result jsonb,
  error text
);
create index rental_night_runs_by_time on fleet.rental_night_runs (ran_at desc);
alter table fleet.rental_night_runs enable row level security;
revoke all on fleet.rental_night_runs from public, anon, authenticated;
grant select, insert, update, delete on fleet.rental_night_runs to service_role;

-- A procedure, so each company is saved and let go before the next one starts.
create or replace procedure fleet.rental_night() language plpgsql as $$
declare o uuid; v jsonb; v_error text; v_failed integer := 0; v_all integer := 0;
begin
  if not pg_catalog.pg_try_advisory_lock(pg_catalog.hashtext('rental-night')) then return; end if;
  for o in select s.organization_id from fleet.rental_settings s order by 1 loop
    v := null; v_error := null; v_all := v_all + 1;
    begin
      v := fleet.rental_night_one(o);
    exception when others then
      -- One company's trouble never stops the others. The error is kept here.
      v_failed := v_failed + 1;
      v_error := pg_catalog.left(sqlerrm, 500);
    end;
    insert into fleet.rental_night_runs (organization_id, result, error) values (o, v, v_error);
    commit;
  end loop;
  delete from fleet.rental_night_runs where ran_at < pg_catalog.now() - interval '90 days';
  commit;
  perform pg_catalog.pg_advisory_unlock(pg_catalog.hashtext('rental-night'));
  -- A failed run is what the hourly job check looks for: it raises the Sentry alert.
  if v_failed > 0 then raise exception 'Rental night job: % of % companies failed. See fleet.rental_night_runs.', v_failed, v_all; end if;
end $$;
revoke all on procedure fleet.rental_night() from public, anon, authenticated;

-- ── Nobody but the server ───────────────────────────────────────────────────────────────────────
revoke all on function public.svc_rental_command(uuid, uuid, uuid, text, jsonb, text[]) from public, anon, authenticated;
revoke all on function public.svc_rental_read(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.svc_rental_forget_cars(uuid, text[]) from public, anon, authenticated;
revoke all on function public.svc_rental_private(uuid, text, uuid) from public, anon, authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prokind = 'f' and ((n.nspname = 'fleet' and p.proname like 'rental\_%') or (n.nspname = 'public' and p.proname like 'svc\_rental\_%')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'rental-night';
    perform cron.schedule('rental-night', '25 5 * * *', 'call fleet.rental_night()');
  end if;
end $$;
