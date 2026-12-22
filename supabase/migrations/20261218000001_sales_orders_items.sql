-- Normalized sales order layer. Additive and intentionally not applied in this task.
create sequence if not exists public.sales_order_number_seq start 100000;

create table if not exists public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  sale_number bigint not null unique default nextval('public.sales_order_number_seq'),
  idempotency_key text not null unique,
  sale_type text not null check (sale_type in ('product','service')),
  source text not null default 'whatsapp' check (source in ('whatsapp','manual','future_checkout')),
  status text not null default 'recorded' check (status in ('recorded','pending_confirmation','confirmed','completed','cancelled','refunded')),
  merchant_id uuid references public.merchants(id) on delete restrict,
  provider_id uuid references public.service_providers(id) on delete restrict,
  booking_id uuid references public.bookings(id) on delete restrict,
  customer_id uuid references public.customers(id) on delete set null,
  currency text not null default 'SAR' check (char_length(currency) between 3 and 8),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  sale_at timestamptz not null default now(),
  notes text,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((sale_type = 'product' and merchant_id is not null and provider_id is null) or (sale_type = 'service' and provider_id is not null and merchant_id is null))
);

create table if not exists public.sales_order_audit_log (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  actor_user_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  action text not null check (action in ('created','updated','confirmed','completed','cancelled','refunded','reviewed')),
  old_status text,
  new_status text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists sales_order_audit_order_idx on public.sales_order_audit_log(order_id, created_at desc);

create table if not exists public.sales_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  line_no integer not null check (line_no > 0),
  product_id uuid references public.products(id) on delete restrict,
  offer_id uuid references public.service_offers(id) on delete restrict,
  description text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  line_total numeric(12,2) generated always as (quantity * unit_price) stored,
  currency text not null default 'SAR' check (char_length(currency) between 3 and 8),
  created_at timestamptz not null default now(),
  unique (order_id, line_no),
  check ((product_id is not null and offer_id is null) or (product_id is null and offer_id is not null))
);
create index if not exists sales_orders_date_idx on public.sales_orders (sale_at desc);
create index if not exists sales_orders_merchant_idx on public.sales_orders (merchant_id, sale_at desc);
create index if not exists sales_orders_provider_idx on public.sales_orders (provider_id, sale_at desc);
create index if not exists sales_orders_status_idx on public.sales_orders (status, sale_at desc);
create index if not exists sales_order_items_order_idx on public.sales_order_items (order_id, line_no);

alter table public.sales_orders enable row level security;
alter table public.sales_order_items enable row level security;
alter table public.sales_order_audit_log enable row level security;

-- No client may write directly to the ledger, even between migration steps.
-- Writes are exposed only through narrowly scoped, authorization-checking RPCs.
revoke all on public.sales_orders, public.sales_order_items, public.sales_order_audit_log from public, anon, authenticated;
grant select on public.sales_orders, public.sales_order_items, public.sales_order_audit_log to authenticated;

create policy sales_orders_admin_all on public.sales_orders for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
create policy sales_orders_owner_select on public.sales_orders for select to authenticated using (
  (merchant_id is not null and exists (select 1 from public.merchants m where m.id = sales_orders.merchant_id and m.user_id = auth.uid()))
  or (provider_id is not null and exists (select 1 from public.service_providers p where p.id = sales_orders.provider_id and p.user_id = auth.uid()))
);
create policy sales_order_audit_admin_select on public.sales_order_audit_log for select to authenticated using (private.is_platform_admin());
create policy sales_order_items_admin_all on public.sales_order_items for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
create policy sales_order_items_owner_select on public.sales_order_items for select to authenticated using (exists (select 1 from public.sales_orders o where o.id = sales_order_items.order_id and ((o.merchant_id is not null and exists (select 1 from public.merchants m where m.id = o.merchant_id and m.user_id = auth.uid())) or (o.provider_id is not null and exists (select 1 from public.service_providers p where p.id = o.provider_id and p.user_id = auth.uid())))));
