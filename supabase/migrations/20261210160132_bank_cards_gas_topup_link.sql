-- Bank & Cards: a bank transfer to the gas card company (JAA) links to the gas card top-up
-- it paid for (fleet_fuel_topup), instead of becoming an expense. The fills are the spending.

alter table fleet.statement_lines drop constraint if exists statement_lines_link_type_check;
alter table fleet.statement_lines add constraint statement_lines_link_type_check
  check (link_type is null or link_type in ('expense_doc', 'fuel_entry', 'toll_topup', 'fuel_topup', 'deposit_week', 'transfer_line'));
