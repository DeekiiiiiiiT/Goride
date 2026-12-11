-- Bank & Cards: a money-in line can link to a driver's logged payment (settlement "collect"),
-- or be cash the owner lodged (own money moving, counted as a transfer).
ALTER TABLE fleet.statement_lines DROP CONSTRAINT IF EXISTS statement_lines_link_type_check;
ALTER TABLE fleet.statement_lines ADD CONSTRAINT statement_lines_link_type_check CHECK (
  link_type IS NULL OR link_type = ANY (ARRAY[
    'expense_doc', 'fuel_entry', 'toll_topup', 'fuel_topup', 'deposit_week', 'transfer_line',
    'driver_payment', 'cash_lodged'
  ]::text[])
);
