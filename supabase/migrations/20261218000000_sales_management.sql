-- Sales management foundation. Additive only: no existing table or row is altered.
-- This migration is intentionally not applied by this task because no safe test database is available.

create table if not exists public.sales_transactions (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique default gen_random_uuid()::text,
  sale_type text not null check (sale_type in ('product','service')),
  source text not null default 'whatsapp' check (source in ('whatsapp','manual','future_checkout')),
  status text not null default 'recorded' check (status in ('recorded','pending_confirmation','confirmed','completed','cancelled','refunded')),
  merchant_id uuid references public.merchants(id) on delete restrict,
  provider_id uuid references public.service_providers(id) on delete restrict,
  product_id uuid references public.products(id) on delete restrict,
  offer_id uuid references public.service_offers(id) on delete restrict,
  booking_id uuid references public.bookings(id) on delete restrict,
  customer_id uuid references public.customers(id) on delete set null,
  quantity integer not null default 1 check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  total_amount numeric(12,2) generated always as (quantity * unit_price) stored,
  currency text not null default 'SAR' check (char_length(currency) between 3 and 8),
  sale_at timestamptz not null default now(),
  notes text,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (sale_type = 'product' and merchant_id is not null and product_id is not null and provider_id is null and offer_id is null and booking_id is null)
    or
    (sale_type = 'service' and provider_id is not null and offer_id is not null and merchant_id is null and product_id is null)
  )
);

create index if not exists sales_transactions_merchant_date_idx on public.sales_transactions (merchant_id, sale_at desc);
create index if not exists sales_transactions_provider_date_idx on public.sales_transactions (provider_id, sale_at desc);
create index if not exists sales_transactions_product_idx on public.sales_transactions (product_id, sale_at desc);
create index if not exists sales_transactions_status_date_idx on public.sales_transactions (status, sale_at desc);

create table if not exists public.sales_audit_log (
  id bigint generated always as identity primary key,
  transaction_id uuid not null references public.sales_transactions(id) on delete restrict,
  actor_user_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  action text not null check (action in ('created','updated','confirmed','completed','cancelled','refunded','reviewed')),
  old_status text,
  new_status text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists sales_audit_log_transaction_idx on public.sales_audit_log (transaction_id, created_at desc);

alter table public.sales_transactions enable row level security;
alter table public.sales_audit_log enable row level security;

grant select, insert, update on public.sales_transactions to authenticated;

drop policy if exists sales_transactions_admin_all on public.sales_transactions;
create policy sales_transactions_admin_all on public.sales_transactions for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
drop policy if exists sales_transactions_owner_select on public.sales_transactions;
create policy sales_transactions_owner_select on public.sales_transactions for select to authenticated using (
  (merchant_id is not null and exists (select 1 from public.merchants m where m.id = sales_transactions.merchant_id and m.user_id = auth.uid()))
  or (provider_id is not null and exists (select 1 from public.service_providers p where p.id = sales_transactions.provider_id and p.user_id = auth.uid()))
);
drop policy if exists sales_transactions_owner_insert on public.sales_transactions;
create policy sales_transactions_owner_insert on public.sales_transactions for insert to authenticated with check (
  (merchant_id is not null and exists (select 1 from public.merchants m where m.id = sales_transactions.merchant_id and m.user_id = auth.uid()))
  or (provider_id is not null and exists (select 1 from public.service_providers p where p.id = sales_transactions.provider_id and p.user_id = auth.uid()))
);
drop policy if exists sales_transactions_owner_update on public.sales_transactions;
create policy sales_transactions_owner_update on public.sales_transactions for update to authenticated using (
  (merchant_id is not null and exists (select 1 from public.merchants m where m.id = sales_transactions.merchant_id and m.user_id = auth.uid()))
  or (provider_id is not null and exists (select 1 from public.service_providers p where p.id = sales_transactions.provider_id and p.user_id = auth.uid()))
) with check (
  (merchant_id is not null and exists (select 1 from public.merchants m where m.id = sales_transactions.merchant_id and m.user_id = auth.uid()))
  or (provider_id is not null and exists (select 1 from public.service_providers p where p.id = sales_transactions.provider_id and p.user_id = auth.uid()))
);

create policy sales_audit_log_admin_select on public.sales_audit_log for select to authenticated using (private.is_platform_admin());

create or replace function public.admin_sales_dashboard(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb;
begin
  if not private.is_platform_admin() then raise exception 'not authorized'; end if;
  with filtered as (
    select * from public.sales_transactions s
    where (p_from is null or s.sale_at >= p_from)
      and (p_to is null or s.sale_at < p_to)
  ), summary as (
    select
      count(*) filter (where status in ('confirmed','completed')) as confirmed_operations,
      coalesce(sum(total_amount) filter (where status in ('confirmed','completed')),0) as gross_sales,
      coalesce(sum(quantity) filter (where status in ('confirmed','completed')),0) as units_sold,
      count(distinct merchant_id) filter (where status in ('confirmed','completed') and merchant_id is not null) as selling_stores,
      count(distinct product_id) filter (where status in ('confirmed','completed') and product_id is not null) as sold_products,
      count(*) filter (where sale_type = 'product' and status in ('confirmed','completed')) as product_sales,
      count(*) filter (where sale_type = 'service' and status in ('confirmed','completed')) as service_sales,
      count(*) filter (where status not in ('confirmed','completed','cancelled','refunded')) as pending_operations
    from filtered
  ), latest as (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.sale_at desc), '[]'::jsonb) rows
    from (select id, sale_type, source, status, merchant_id, provider_id, product_id, offer_id, quantity, unit_price, total_amount, currency, sale_at from filtered order by sale_at desc limit 50) x
  )
  select jsonb_build_object('summary', (select row_to_json(summary) from summary), 'latest', (select rows from latest)) into result;
  return result;
end;
$$;
revoke all on function public.admin_sales_dashboard(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_sales_dashboard(timestamptz, timestamptz) to authenticated;
