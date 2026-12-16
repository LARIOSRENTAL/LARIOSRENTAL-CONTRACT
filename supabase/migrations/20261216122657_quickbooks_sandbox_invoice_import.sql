create table finance_internal.quickbooks_sandbox_invoices (
  realm_id text not null,
  invoice_id text not null,
  document_number text,
  transaction_date date not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  total_amount numeric not null,
  open_balance numeric not null,
  primary key (realm_id, invoice_id)
);

create table finance_internal.quickbooks_sandbox_invoice_runs (
  id uuid primary key default gen_random_uuid(),
  ticket_hash text unique not null,
  requested_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '2 minutes'),
  started_at timestamptz,
  completed_at timestamptz,
  status text not null default 'pending' check (status in ('pending','running','completed','failed')),
  result jsonb,
  error_code text
);

alter table finance_internal.quickbooks_sandbox_invoices enable row level security;
alter table finance_internal.quickbooks_sandbox_invoice_runs enable row level security;

revoke all on finance_internal.quickbooks_sandbox_invoices, finance_internal.quickbooks_sandbox_invoice_runs
  from public, anon, authenticated, service_role;
grant select, insert, update on finance_internal.quickbooks_sandbox_invoices to larios_quickbooks_sandbox;
grant select, update on finance_internal.quickbooks_sandbox_invoice_runs to larios_quickbooks_sandbox;
create policy sandbox_invoice_access on finance_internal.quickbooks_sandbox_invoices
  for all to larios_quickbooks_sandbox using (true) with check (true);
create policy sandbox_invoice_run_read on finance_internal.quickbooks_sandbox_invoice_runs
  for select to larios_quickbooks_sandbox using (true);
create policy sandbox_invoice_run_update on finance_internal.quickbooks_sandbox_invoice_runs
  for update to larios_quickbooks_sandbox using (true) with check (true);
