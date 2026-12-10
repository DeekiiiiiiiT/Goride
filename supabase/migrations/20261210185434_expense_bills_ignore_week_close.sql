-- Business bills keep their real day, even when that week is closed.
--
-- fleet.finance_period_locks is written when Week Reconciliation seals a week (fuel, tolls,
-- driver earnings). Bills from Expense Hub and Bank & Cards never feed those numbers or driver
-- settlements; they only feed Business Finance totals. Blocking them pushed bank fees from a
-- monthly statement into the wrong week. So saving, paying and voiding a bill no longer checks
-- the week lock. Driver settlement and recon locks are unchanged.

CREATE OR REPLACE FUNCTION fleet.post_expense_bill(
  p_org text,
  p_bill_id text,
  p_coverage_id text,
  p_bill_date date,
  p_amount numeric,
  p_self_approved boolean
)
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1 FROM fleet.expense_bills
    WHERE id = p_bill_id AND organization_id = p_org
  ) THEN
    RETURN;
  END IF;
  INSERT INTO fleet.expense_bills (id, organization_id, coverage_id, bill_date, amount, self_approved)
  VALUES (p_bill_id, p_org, p_coverage_id, p_bill_date, p_amount, COALESCE(p_self_approved, false));
  INSERT INTO fleet.expense_bill_lines (id, bill_id, account, direction, amount)
  VALUES
    (p_bill_id || ':debit', p_bill_id, 'expense', 'debit', p_amount),
    (p_bill_id || ':credit', p_bill_id, 'accounts_payable', 'credit', p_amount);
END;
$function$;

CREATE OR REPLACE FUNCTION fleet.record_expense_payment(
  p_org text,
  p_payment_id text,
  p_bill_id text,
  p_amount numeric,
  p_payment_date date,
  p_idempotency_key text
)
RETURNS void
LANGUAGE plpgsql
AS $function$
DECLARE
  owed numeric;
  paid numeric;
BEGIN
  IF EXISTS (
    SELECT 1 FROM fleet.expense_bill_payments WHERE idempotency_key = p_idempotency_key
  ) THEN
    RETURN;
  END IF;
  SELECT amount INTO owed FROM fleet.expense_bills WHERE id = p_bill_id AND organization_id = p_org FOR UPDATE;
  IF owed IS NULL THEN
    RAISE EXCEPTION 'bill not found';
  END IF;
  SELECT COALESCE(SUM(amount), 0) INTO paid FROM fleet.expense_bill_payments WHERE bill_id = p_bill_id;
  IF p_amount > owed - paid + 0.001 THEN
    RAISE EXCEPTION 'overpay';
  END IF;
  INSERT INTO fleet.expense_bill_payments (id, organization_id, bill_id, amount, payment_date, idempotency_key)
  VALUES (p_payment_id, p_org, p_bill_id, p_amount, p_payment_date, p_idempotency_key);
END;
$function$;

CREATE OR REPLACE FUNCTION fleet.void_expense_bill(p_org text, p_bill_id text)
RETURNS void
LANGUAGE plpgsql
AS $function$
DECLARE
  v_bill_date date;
BEGIN
  SELECT b.bill_date INTO v_bill_date FROM fleet.expense_bills b
  WHERE b.id = p_bill_id AND b.organization_id = p_org FOR UPDATE;
  IF v_bill_date IS NULL THEN
    RAISE EXCEPTION 'bill not found';
  END IF;
  UPDATE fleet.expense_bills SET status = 'voided' WHERE id = p_bill_id;
END;
$function$;
