-- Dominion Fuel revamp S2: fix a price report by its price per litre only (plan Rule 8, Rule 10).
-- Dominion never sees or changes a customer's amount or litres. Fix and approve used to take both;
-- staff now correct the one number the price engine publishes. The fill itself is never touched.

create or replace function places.price_engine_fix_price(
  p_source text,
  p_id uuid,
  p_price numeric,
  p_reviewer uuid,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path to 'places', 'public'
as $$
declare
  previous text;
  v_place text;
  v_grade text;
begin
  if p_source not in ('fleet', 'plug') then
    raise exception 'unknown price source %', p_source;
  end if;
  if p_price is null or p_price <= 0 then
    raise exception 'Enter the price per litre';
  end if;

  select c.status, r.place_id, r.grade
    into previous, v_place, v_grade
  from places.price_report_check c
  join places.price_report r on r.source = c.source and r.id = c.report_id
  where c.source = p_source and c.report_id = p_id;
  if previous is null then
    raise exception 'report not found';
  end if;
  if v_grade is null or v_grade = 'unknown' then
    raise exception 'Set the grade first';
  end if;
  if previous = 'waiting_place' then
    raise exception 'Verify the station first';
  end if;

  update places.price_report_check
  set status = 'approved',
      detail = coalesce(detail, '{}'::jsonb) || jsonb_build_object(
        'corrected', jsonb_build_object('price_per_litre', round(p_price, 4))
      ),
      review_note = nullif(btrim(coalesce(p_note, '')), ''),
      reviewed_by = p_reviewer,
      reviewed_at = now()
  where source = p_source and report_id = p_id;

  perform places.price_engine_publish(v_place, v_grade);
end;
$$;

revoke all on function places.price_engine_fix_price(text, uuid, numeric, uuid, text) from public, anon, authenticated;
grant execute on function places.price_engine_fix_price(text, uuid, numeric, uuid, text) to service_role;

notify pgrst, 'reload schema';
