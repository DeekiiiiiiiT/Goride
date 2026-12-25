-- What one driver sees about the gas card they use (Roam Driver, Home). The rule for "left" stays in
-- public.fleet_gas_card_account; this only picks the one card and says when its limit was last read.
-- The fleet's whole balance never leaves here: a card with no limit of its own says so instead.
create function public.driver_gas_card(p_org text, p_card text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_code text := fleet.gas_card_code(p_card);
  v_card jsonb;
  v_left jsonb;
  v_seen timestamptz;
begin
  if coalesce(p_org, '') = '' or v_code = '' then return null; end if;
  if not exists (select 1 from fleet.gas_card_holder h
    where h.card_code = v_code and h.organization_id = p_org and h.to_at is null) then return null; end if;
  select c into v_card from jsonb_array_elements(coalesce(public.fleet_gas_card_account(p_org) -> 'cards', '[]'::jsonb)) c
  where c ->> 'cardCode' = v_code;
  if v_card is null then return null; end if;
  v_left := v_card -> 'left';
  select g.seen_at into v_seen from fleet.gas_card_limit g where g.card_code = v_code;
  return jsonb_build_object(
    'left', case when jsonb_typeof(v_left) = 'object' and (jsonb_typeof(v_left -> 'limit') = 'number' or (v_left ->> 'amount')::numeric <= 0)
      then v_left -> 'amount' end,
    'limit', v_left -> 'limit',
    'every', v_left -> 'every',
    'heldBy', v_left -> 'heldBy',
    'updatedAt', v_seen);
end $$;

revoke all on function public.driver_gas_card(text, text) from public, anon, authenticated;
grant execute on function public.driver_gas_card(text, text) to service_role;
