-- Sudanese Touch commerce readiness, phases 0-3 (approved by owner رؤي
-- 2026-12-28, after the security-scan warning was shown to her).
-- Phase 0: merchant country/shipping/COD/bank/tax fields, product stock/weight,
--          anomalous-price flags, tightened revenues grants.
-- Phase 1: server cart, customer addresses, multi-merchant checkout split into
--          one sales_orders row per merchant+currency (COD / WhatsApp /
--          bank transfer), payment + fulfillment status on the order.
-- Phase 2: numbered invoices + credit notes, manual shipments/tracking,
--          merchant ledger (sale/commission/COD collected), admin overview.
-- Phase 3: dormant gateway readiness only -- payments/payment_events tables
--          and a service-role-only apply function. The owner is not yet
--          officially registered, so NO gateway is linked and
--          checkout_create rejects payment_method='gateway'. The existing
--          WhatsApp merchant-contact system stays and is developed in
--          parallel; nothing here removes it.
-- Additive and idempotent-ish (if not exists / drop policy if exists /
-- create or replace). Writes go through SECURITY DEFINER RPCs with
-- search_path=''; anon gets nothing. Notification kinds reuse
-- new_order/order_update (merchant) and new_order/order_escalation (admin)
-- so the existing push webhook keeps working unchanged.
-- Builds on 20261218000001..20261219000000 and 20261228000001.

-- =====================================================================
-- PHASE 0a. Merchant commerce fields
-- =====================================================================
alter table public.merchants
  add column if not exists country_code text,
  add column if not exists country_name text,
  add column if not exists tax_number text,
  add column if not exists commercial_registration text,
  add column if not exists bank_name text,
  add column if not exists bank_iban text,
  add column if not exists bank_account_name text,
  add column if not exists shipping_flat_fee numeric(12,2) not null default 0,
  add column if not exists shipping_free_over numeric(12,2),
  add column if not exists shipping_zones jsonb not null default '[]'::jsonb,
  add column if not exists cod_enabled boolean not null default true,
  add column if not exists cod_fee numeric(12,2) not null default 0,
  add column if not exists pickup_enabled boolean not null default false,
  add column if not exists preparation_days integer not null default 1,
  add column if not exists return_policy text,
  add column if not exists commission_rate numeric(5,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'merchants_shipping_flat_fee_check') then
    alter table public.merchants add constraint merchants_shipping_flat_fee_check check (shipping_flat_fee >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'merchants_shipping_free_over_check') then
    alter table public.merchants add constraint merchants_shipping_free_over_check
      check (shipping_free_over is null or shipping_free_over >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'merchants_cod_fee_check') then
    alter table public.merchants add constraint merchants_cod_fee_check check (cod_fee >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'merchants_preparation_days_check') then
    alter table public.merchants add constraint merchants_preparation_days_check
      check (preparation_days between 0 and 365);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'merchants_commission_rate_check') then
    alter table public.merchants add constraint merchants_commission_rate_check
      check (commission_rate is null or commission_rate between 0 and 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'merchants_country_code_check') then
    alter table public.merchants add constraint merchants_country_code_check
      check (country_code is null or country_code ~ '^[A-Z]{2}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'merchants_shipping_zones_check') then
    alter table public.merchants add constraint merchants_shipping_zones_check
      check (jsonb_typeof(shipping_zones) = 'array');
  end if;
end $$;

-- Backfill country from the free-text city (live distribution 2026-12-28).
-- Only where country_code is still null; a merchant can correct it later
-- via update_merchant_commerce_settings.
update public.merchants m
   set country_code = mapped.code,
       country_name = coalesce(m.country_name, mapped.name)
  from (values
    ('جدة','SA','السعودية'), ('الرياض','SA','السعودية'),
    ('المدينة المنورة','SA','السعودية'), ('مكة','SA','السعودية'),
    ('مكة المكرمة','SA','السعودية'), ('الدمام','SA','السعودية'),
    ('حائل','SA','السعودية'), ('خميس مشيط','SA','السعودية'),
    ('ينبع','SA','السعودية'), ('أبها','SA','السعودية'),
    ('المملكة العربية السعوديه جدة','SA','السعودية'),
    ('المملكة العربية السعودية جدة','SA','السعودية'),
    ('القاهرة','EG','مصر'), ('الجيزة','EG','مصر'), ('أسوان','EG','مصر'),
    ('الخرطوم','SD','السودان'), ('أم درمان','SD','السودان'),
    ('عجمان','AE','الإمارات'),
    ('الدوحة','QA','قطر'),
    ('مسقط','OM','عُمان'),
    ('شيفيلد','GB','المملكة المتحدة')
  ) as mapped(city, code, name)
 where m.country_code is null
   and btrim(coalesce(m.city, '')) = mapped.city;

-- =====================================================================
-- PHASE 0b. Product stock / weight / anomalous-price flag
-- =====================================================================
alter table public.products
  add column if not exists stock_quantity integer,
  add column if not exists weight_grams integer,
  add column if not exists price_flag_reason text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_stock_quantity_check') then
    alter table public.products add constraint products_stock_quantity_check
      check (stock_quantity is null or stock_quantity >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'products_weight_grams_check') then
    alter table public.products add constraint products_weight_grams_check
      check (weight_grams is null or weight_grams > 0);
  end if;
end $$;

-- Flag only; prices are never changed by this migration. Live audit found
-- USD prices from 10,000 to 80,000 (likely wrong-unit entries) that must be
-- reviewed before they can become real checkout amounts.
update public.products
   set price_flag_reason = 'سعر دولار مرتفع يحتاج مراجعة'
 where currency = 'USD' and price >= 10000 and price_flag_reason is null;

-- =====================================================================
-- PHASE 0c. Tighten revenues grants (RLS already on; policies unchanged:
-- admin all + provider select). anon loses everything, including the
-- truncate-ish grants found in the live audit.
-- =====================================================================
revoke all on public.revenues from anon, authenticated;
grant select, insert, update, delete on public.revenues to authenticated;
grant select, insert, update, delete on public.revenues to service_role;

-- =====================================================================
-- ORDERS. Payment / fulfillment / totals breakdown on sales_orders.
-- status keeps its existing meaning (pending_confirmation/confirmed/...).
-- =====================================================================
alter table public.sales_orders
  add column if not exists checkout_group_id uuid,
  add column if not exists payment_method text,
  add column if not exists payment_status text not null default 'unpaid',
  add column if not exists fulfillment_status text not null default 'unfulfilled',
  add column if not exists subtotal_amount numeric(12,2),
  add column if not exists shipping_amount numeric(12,2) not null default 0,
  add column if not exists cod_fee_amount numeric(12,2) not null default 0,
  add column if not exists discount_amount numeric(12,2) not null default 0,
  add column if not exists tax_amount numeric(12,2) not null default 0,
  add column if not exists delivery_method text,
  add column if not exists shipping_address jsonb,
  add column if not exists commission_rate numeric(5,2) not null default 0,
  add column if not exists commission_amount numeric(12,2) not null default 0,
  add column if not exists merchant_net_amount numeric(12,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sales_orders_payment_method_check') then
    alter table public.sales_orders add constraint sales_orders_payment_method_check
      check (payment_method is null or payment_method in ('cod','whatsapp','bank_transfer','gateway','manual'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sales_orders_payment_status_check') then
    alter table public.sales_orders add constraint sales_orders_payment_status_check
      check (payment_status in ('unpaid','pending_payment','paid','partially_refunded','refunded','failed'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sales_orders_fulfillment_status_check') then
    alter table public.sales_orders add constraint sales_orders_fulfillment_status_check
      check (fulfillment_status in ('unfulfilled','preparing','shipped','out_for_delivery','delivered','returned'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sales_orders_delivery_method_check') then
    alter table public.sales_orders add constraint sales_orders_delivery_method_check
      check (delivery_method is null or delivery_method in ('delivery','pickup','whatsapp'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sales_orders_commission_rate_check') then
    alter table public.sales_orders add constraint sales_orders_commission_rate_check
      check (commission_rate between 0 and 100);
  end if;
end $$;

update public.sales_orders
   set subtotal_amount = total_amount
 where subtotal_amount is null;
update public.sales_orders
   set merchant_net_amount = total_amount
 where merchant_net_amount is null;

create index if not exists sales_orders_checkout_group_idx
  on public.sales_orders (checkout_group_id) where checkout_group_id is not null;
create index if not exists sales_orders_payment_status_idx
  on public.sales_orders (payment_status, sale_at desc);
create index if not exists sales_orders_fulfillment_status_idx
  on public.sales_orders (fulfillment_status, sale_at desc);

-- Audit actions: previous set plus shipped/delivered/paid/invoiced/returned
-- ('updated' was already there).
alter table public.sales_order_audit_log
  drop constraint if exists sales_order_audit_log_action_check;
alter table public.sales_order_audit_log
  add constraint sales_order_audit_log_action_check
  check (action in ('created','updated','confirmed','completed','rejected','cancelled',
                    'refunded','reviewed','shipped','delivered','paid','invoiced','returned')) not valid;
alter table public.sales_order_audit_log validate constraint sales_order_audit_log_action_check;

-- =====================================================================
-- TABLES (phases 1-3). RLS on everywhere, anon revoked. authenticated
-- reads only its own rows via policy; writes are RPC-only, except
-- customer_addresses (own CRUD) and platform_settings (admin RPC write).
-- payment_events has NO authenticated access at all (service_role only).
-- =====================================================================

create table if not exists public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.platform_settings(key, value) values
  ('commission_rate', '0'::jsonb),
  ('cod_fee_default', '0'::jsonb),
  ('gateway_enabled', 'false'::jsonb)
on conflict (key) do nothing;

create table if not exists public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null default 'العنوان',
  full_name text not null,
  phone text not null,
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  country_name text,
  city text not null,
  district text,
  address_line text not null,
  national_address text,
  notes text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customer_addresses_user_idx
  on public.customer_addresses (user_id, is_default desc, updated_at desc);

create table if not exists public.cart_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity integer not null check (quantity between 1 and 99),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

-- One checkout attempt; its orders are the sales_orders rows pointing at it.
-- idempotency_key is stored actor-scoped ('checkout:<actor>:<key>').
create table if not exists public.checkout_groups (
  id uuid primary key default gen_random_uuid(),
  customer_user_id uuid references auth.users(id) on delete set null,
  idempotency_key text not null unique,
  submission_digest text,
  created_at timestamptz not null default now()
);
-- sales_orders.checkout_group_id was added above without the FK because
-- this table did not exist yet.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sales_orders_checkout_group_fk') then
    alter table public.sales_orders
      add constraint sales_orders_checkout_group_fk
      foreign key (checkout_group_id) references public.checkout_groups(id) on delete set null;
  end if;
end $$;

create sequence if not exists public.invoice_number_seq start 100001;

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  doc_type text not null check (doc_type in ('invoice','credit_note')),
  invoice_number bigint not null unique default nextval('public.invoice_number_seq'),
  original_invoice_id uuid references public.invoices(id) on delete restrict,
  merchant_id uuid references public.merchants(id) on delete set null,
  customer_user_id uuid references auth.users(id) on delete set null,
  currency text not null,
  subtotal numeric(12,2) not null default 0,
  shipping_amount numeric(12,2) not null default 0,
  cod_fee_amount numeric(12,2) not null default 0,
  discount_amount numeric(12,2) not null default 0,
  tax_amount numeric(12,2) not null default 0,
  tax_rate numeric(5,2) not null default 0,
  total_amount numeric(12,2) not null default 0,
  snapshot jsonb not null default '{}'::jsonb,
  issued_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
create unique index if not exists invoices_one_invoice_per_order
  on public.invoices (order_id) where doc_type = 'invoice';
create unique index if not exists invoices_one_credit_note_per_order
  on public.invoices (order_id) where doc_type = 'credit_note';

create table if not exists public.shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.sales_orders(id) on delete restrict,
  merchant_id uuid references public.merchants(id) on delete set null,
  carrier text,
  tracking_number text,
  status text not null default 'preparing'
    check (status in ('preparing','shipped','out_for_delivery','delivered','returned')),
  shipping_fee numeric(12,2) not null default 0,
  cod_amount numeric(12,2) not null default 0,
  cod_collected boolean not null default false,
  shipped_at timestamptz,
  delivered_at timestamptz,
  return_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  kind text not null check (kind in ('payment','refund')),
  method text not null check (method in ('cod','whatsapp','bank_transfer','gateway','manual')),
  provider text,
  provider_reference text,
  amount numeric(12,2) not null check (amount >= 0),
  currency text not null,
  status text not null default 'pending'
    check (status in ('pending','paid','failed','refunded','rejected')),
  receipt_path text,
  idempotency_key text unique,
  parent_payment_id uuid references public.payments(id) on delete set null,
  raw jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payments_order_idx on public.payments (order_id, created_at desc);
create unique index if not exists payments_provider_reference_once
  on public.payments (provider, provider_reference)
  where provider is not null and provider_reference is not null;

-- Raw gateway webhook events, stored as received before processing.
-- Column set matches the payment-webhook edge function insert exactly:
-- (provider, event_type, reference, order_id, amount, currency, status,
--  signature_valid) plus payload/processed and id/created_at defaults.
-- The unique (provider, reference) index makes a duplicate delivery fail
-- with 409 at insert time, which the webhook treats as already-seen.
create table if not exists public.payment_events (
  id bigint generated always as identity primary key,
  provider text not null,
  event_type text,
  reference text,
  order_id uuid references public.sales_orders(id) on delete set null,
  amount numeric(12,2),
  currency text,
  status text,
  signature_valid boolean,
  payload jsonb not null default '{}'::jsonb,
  processed boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists payment_events_provider_reference_once
  on public.payment_events (provider, reference) where reference is not null;
create index if not exists payment_events_unprocessed_idx
  on public.payment_events (created_at) where not processed;

-- Merchant money ledger. amount is signed (commission/refund/payout are
-- negative). One entry of each type per order, enforced by the partial
-- unique index; payout/adjustment rows may have order_id null.
create table if not exists public.merchant_ledger (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid references public.merchants(id) on delete set null,
  order_id uuid references public.sales_orders(id) on delete set null,
  entry_type text not null
    check (entry_type in ('sale','commission','shipping','cod_collected','refund','payout','adjustment')),
  amount numeric(12,2) not null,
  currency text not null,
  note text,
  created_at timestamptz not null default now()
);
create unique index if not exists merchant_ledger_one_entry_per_order_type
  on public.merchant_ledger (order_id, entry_type) where order_id is not null;
create index if not exists merchant_ledger_merchant_idx
  on public.merchant_ledger (merchant_id, created_at desc);

-- RLS + grants ---------------------------------------------------------
alter table public.platform_settings enable row level security;
alter table public.customer_addresses enable row level security;
alter table public.cart_items enable row level security;
alter table public.checkout_groups enable row level security;
alter table public.invoices enable row level security;
alter table public.shipments enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
alter table public.merchant_ledger enable row level security;

revoke all on public.platform_settings, public.customer_addresses,
  public.cart_items, public.checkout_groups, public.invoices,
  public.shipments, public.payments, public.payment_events,
  public.merchant_ledger from public, anon;
revoke all on public.payment_events from authenticated;
grant select on public.platform_settings, public.cart_items,
  public.checkout_groups, public.invoices, public.shipments,
  public.payments, public.merchant_ledger to authenticated;
grant select, insert, update, delete on public.customer_addresses to authenticated;
grant select, insert, update, delete on public.platform_settings,
  public.customer_addresses, public.cart_items, public.checkout_groups,
  public.invoices, public.shipments, public.payments,
  public.payment_events, public.merchant_ledger to service_role;
grant usage, select on sequence public.invoice_number_seq to service_role;

drop policy if exists platform_settings_select on public.platform_settings;
create policy platform_settings_select on public.platform_settings
  for select to authenticated using (true);

drop policy if exists customer_addresses_own_all on public.customer_addresses;
create policy customer_addresses_own_all on public.customer_addresses
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists cart_items_own_select on public.cart_items;
create policy cart_items_own_select on public.cart_items
  for select to authenticated using (user_id = auth.uid());

drop policy if exists checkout_groups_own_select on public.checkout_groups;
create policy checkout_groups_own_select on public.checkout_groups
  for select to authenticated
  using (customer_user_id = auth.uid() or private.is_platform_admin());

drop policy if exists invoices_party_select on public.invoices;
create policy invoices_party_select on public.invoices
  for select to authenticated using (
    private.is_platform_admin()
    or customer_user_id = auth.uid()
    or exists (select 1 from public.merchants m
                where m.id = invoices.merchant_id and m.user_id = auth.uid()));

drop policy if exists shipments_party_select on public.shipments;
create policy shipments_party_select on public.shipments
  for select to authenticated using (
    private.is_platform_admin()
    or exists (select 1 from public.sales_orders o
                where o.id = shipments.order_id and o.customer_user_id = auth.uid())
    or exists (select 1 from public.merchants m
                where m.id = shipments.merchant_id and m.user_id = auth.uid()));

drop policy if exists payments_party_select on public.payments;
create policy payments_party_select on public.payments
  for select to authenticated using (
    private.is_platform_admin()
    or exists (select 1 from public.sales_orders o
                where o.id = payments.order_id and o.customer_user_id = auth.uid())
    or exists (select 1 from public.sales_orders o
                 join public.merchants m on m.id = o.merchant_id
                where o.id = payments.order_id and m.user_id = auth.uid()));

drop policy if exists merchant_ledger_owner_select on public.merchant_ledger;
create policy merchant_ledger_owner_select on public.merchant_ledger
  for select to authenticated using (
    private.is_platform_admin()
    or exists (select 1 from public.merchants m
                where m.id = merchant_ledger.merchant_id and m.user_id = auth.uid()));
-- payment_events: deliberately no policy and no authenticated grant.

-- =====================================================================
-- PRIVATE HELPERS (no execute for public/anon/authenticated)
-- =====================================================================

create or replace function private.platform_commission_rate()
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::numeric from public.platform_settings
                    where key = 'commission_rate'), 0);
$$;
revoke all on function private.platform_commission_rate() from public, anon, authenticated;

-- Validate + merge [{product_id, quantity}] into a normalized jsonb array.
create or replace function private.normalize_checkout_items(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 50 then
    raise exception 'السلة فارغة أو غير صالحة' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
     where jsonb_typeof(e) <> 'object'
        or coalesce(e ->> 'product_id', '') !~
           '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        or coalesce(e ->> 'quantity', '') !~ '^[0-9]+$'
        or (case when coalesce(e ->> 'quantity', '') ~ '^[0-9]{1,9}$'
                 then (e ->> 'quantity')::integer not between 1 and 99
                 else true end)
  ) then
    raise exception 'بيانات منتجات السلة غير صالحة' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('product_id', pid, 'quantity', qty) order by pid)
    into result
    from (select (e ->> 'product_id')::uuid as pid,
                 sum((e ->> 'quantity')::integer) as qty
            from jsonb_array_elements(p_items) e
           group by 1) merged;
  if exists (select 1 from jsonb_array_elements(result) e
              where (e ->> 'quantity')::integer > 99) then
    raise exception 'الكمية القصوى لكل منتج ٩٩' using errcode = '22023';
  end if;
  return result;
end; $$;
revoke all on function private.normalize_checkout_items(jsonb) from public, anon, authenticated;

-- Resolve normalized items against live product/merchant rows, enforcing
-- published + approved + available, not-own-store, stock, pickup and COD
-- availability. Prices always come from the product row, never the client.
-- p_lock=true locks product rows (ordered by id) for checkout_create.
create or replace function private.validated_checkout_lines(
  p_norm jsonb, p_actor uuid, p_delivery_method text, p_payment_method text, p_lock boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  lines jsonb;
  wanted integer := jsonb_array_length(p_norm);
begin
  if p_lock then
    perform p.id from public.products p
     where p.id in (select (e ->> 'product_id')::uuid from jsonb_array_elements(p_norm) e)
     order by p.id for update;
  end if;
  select coalesce(jsonb_agg(line order by line ->> 'merchant_id', line ->> 'currency',
                            line ->> 'product_id'), '[]'::jsonb)
    into lines
    from (
      select jsonb_build_object(
        'product_id', p.id, 'name', p.name, 'price', p.price,
        'currency', p.currency, 'quantity', (e ->> 'quantity')::integer,
        'line_total', round(p.price * (e ->> 'quantity')::integer, 2),
        'image_url', p.image_url, 'stock_quantity', p.stock_quantity,
        'merchant_id', m.id, 'store_name', m.business_name,
        'merchant_user_id', m.user_id,
        'shipping_flat_fee', m.shipping_flat_fee,
        'shipping_free_over', m.shipping_free_over,
        'cod_fee', m.cod_fee, 'cod_enabled', m.cod_enabled,
        'pickup_enabled', m.pickup_enabled,
        'merchant_commission_rate', m.commission_rate,
        'bank_name', m.bank_name, 'bank_iban', m.bank_iban,
        'bank_account_name', m.bank_account_name) as line
        from jsonb_array_elements(p_norm) e
        join public.products p on p.id = (e ->> 'product_id')::uuid
        join public.merchants m on m.id = p.merchant_id
       where p.status = 'published'
         and m.verification_status = 'approved' and m.is_available
    ) resolved;
  if jsonb_array_length(lines) <> wanted then
    raise exception 'بعض المنتجات غير متاحة للطلب الآن' using errcode = '42501';
  end if;
  if exists (select 1 from jsonb_array_elements(lines) l
              where coalesce(l ->> 'currency', '') !~ '^[A-Z]{3}$'
                 or (l ->> 'price')::numeric < 0
                 or (l ->> 'line_total')::numeric > 9999999999.99) then
    raise exception 'سعر أحد المنتجات غير صالح للطلب' using errcode = '42501';
  end if;
  if exists (select 1 from jsonb_array_elements(lines) l
              where (l ->> 'merchant_user_id')::uuid = p_actor) then
    raise exception 'لا يمكنك طلب منتج من متجرك' using errcode = '42501';
  end if;
  if exists (select 1 from jsonb_array_elements(lines) l
              where l ->> 'stock_quantity' is not null
                and (l ->> 'stock_quantity')::integer < (l ->> 'quantity')::integer) then
    raise exception 'الكمية المطلوبة غير متوفرة في المخزون' using errcode = '22023';
  end if;
  if p_delivery_method = 'pickup' and exists (
       select 1 from jsonb_array_elements(lines) l
        where not coalesce((l ->> 'pickup_enabled')::boolean, false)) then
    raise exception 'الاستلام من المتجر غير متاح عند أحد المتاجر' using errcode = '22023';
  end if;
  if p_payment_method = 'cod' and exists (
       select 1 from jsonb_array_elements(lines) l
        where not coalesce((l ->> 'cod_enabled')::boolean, false)) then
    raise exception 'الدفع عند الاستلام غير متاح عند أحد المتاجر' using errcode = '22023';
  end if;
  return lines;
end; $$;
revoke all on function private.validated_checkout_lines(jsonb,uuid,text,text,boolean)
  from public, anon, authenticated;

-- Ledger entries for a paid order. Definition: 'sale' = order total
-- (subtotal + shipping + COD fee - discount + tax), 'commission' is the
-- negative platform commission, 'cod_collected' = total cash taken at the
-- door (COD only). Unique (order_id, entry_type) makes replays no-ops.
create or replace function private.record_paid_ledger(p_order uuid, p_cod boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.sales_orders;
begin
  select * into o from public.sales_orders where id = p_order;
  if not found or o.merchant_id is null then return; end if;
  insert into public.merchant_ledger(merchant_id, order_id, entry_type, amount, currency, note)
  values (o.merchant_id, o.id, 'sale', o.total_amount, o.currency,
          'بيع طلب #' || o.sale_number)
  on conflict (order_id, entry_type) where order_id is not null do nothing;
  if coalesce(o.commission_amount, 0) > 0 then
    insert into public.merchant_ledger(merchant_id, order_id, entry_type, amount, currency, note)
    values (o.merchant_id, o.id, 'commission', -o.commission_amount, o.currency,
            'عمولة منصة طلب #' || o.sale_number)
    on conflict (order_id, entry_type) where order_id is not null do nothing;
  end if;
  if p_cod then
    insert into public.merchant_ledger(merchant_id, order_id, entry_type, amount, currency, note)
    values (o.merchant_id, o.id, 'cod_collected', o.total_amount, o.currency,
            'تحصيل عند الاستلام طلب #' || o.sale_number)
    on conflict (order_id, entry_type) where order_id is not null do nothing;
  end if;
end; $$;
revoke all on function private.record_paid_ledger(uuid,boolean) from public, anon, authenticated;

-- Restore decremented stock (checkout orders only; caller checks that).
create or replace function private.restore_order_stock(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.products p
     set stock_quantity = p.stock_quantity + i.quantity
    from public.sales_order_items i
   where i.order_id = p_order and i.product_id = p.id
     and p.stock_quantity is not null;
end; $$;
revoke all on function private.restore_order_stock(uuid) from public, anon, authenticated;

-- Issue the (single) invoice for an order; returns its id. Snapshot is
-- frozen at issue time. Tax rate is 0 until registration/VAT decisions.
create or replace function private.issue_invoice(p_order uuid, p_actor uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  o public.sales_orders;
  existing uuid;
  new_id uuid;
  snap jsonb;
  audit_actor uuid;
begin
  select id into existing from public.invoices
   where order_id = p_order and doc_type = 'invoice';
  if existing is not null then return existing; end if;
  select * into o from public.sales_orders where id = p_order;
  if not found then raise exception 'الطلب غير موجود' using errcode = '42501'; end if;

  select jsonb_build_object(
    'sale_number', o.sale_number,
    'store', (select jsonb_build_object(
        'merchant_id', m.id, 'business_name', m.business_name,
        'country_code', m.country_code, 'country_name', m.country_name,
        'city', m.city, 'district', m.district,
        'tax_number', m.tax_number,
        'commercial_registration', m.commercial_registration)
      from public.merchants m where m.id = o.merchant_id),
    'customer', jsonb_build_object(
        'user_id', o.customer_user_id,
        'full_name', (select nullif(btrim(full_name), '') from public.profiles
                       where id = o.customer_user_id),
        'phone', (select phone from public.profiles where id = o.customer_user_id),
        'shipping_address', o.shipping_address),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'description', i.description, 'quantity', i.quantity,
        'unit_price', i.unit_price, 'line_total', i.line_total,
        'currency', i.currency) order by i.line_no)
      from public.sales_order_items i where i.order_id = o.id), '[]'::jsonb),
    'payment_method', o.payment_method,
    'delivery_method', o.delivery_method)
  into snap;

  insert into public.invoices(order_id, doc_type, merchant_id, customer_user_id,
      currency, subtotal, shipping_amount, cod_fee_amount, discount_amount,
      tax_amount, tax_rate, total_amount, snapshot, created_by)
  values (o.id, 'invoice', o.merchant_id, o.customer_user_id, o.currency,
      coalesce(o.subtotal_amount, o.total_amount), o.shipping_amount,
      o.cod_fee_amount, o.discount_amount, o.tax_amount, 0, o.total_amount,
      snap, p_actor)
  on conflict (order_id) where doc_type = 'invoice' do nothing
  returning id into new_id;
  if new_id is null then
    select id into new_id from public.invoices
     where order_id = p_order and doc_type = 'invoice';
    return new_id;
  end if;
  audit_actor := coalesce(p_actor, o.customer_user_id, o.created_by);
  if audit_actor is not null then
    insert into public.sales_order_audit_log(order_id, actor_user_id, action,
        old_status, new_status, details)
    values (o.id, audit_actor, 'invoiced', o.status, o.status,
      jsonb_build_object('doc_type', 'invoice',
        'invoice_number', (select invoice_number from public.invoices where id = new_id)));
  end if;
  return new_id;
end; $$;
revoke all on function private.issue_invoice(uuid,uuid) from public, anon, authenticated;

-- Credit note mirroring the invoice with negative amounts (so invoice +
-- credit note sum to zero). No invoice -> returns null, creates nothing.
create or replace function private.credit_note_for(p_order uuid, p_actor uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  existing uuid;
  new_id uuid;
  audit_actor uuid;
begin
  select id into existing from public.invoices
   where order_id = p_order and doc_type = 'credit_note';
  if existing is not null then return existing; end if;
  select * into inv from public.invoices
   where order_id = p_order and doc_type = 'invoice';
  if not found then return null; end if;
  insert into public.invoices(order_id, doc_type, original_invoice_id,
      merchant_id, customer_user_id, currency, subtotal, shipping_amount,
      cod_fee_amount, discount_amount, tax_amount, tax_rate, total_amount,
      snapshot, created_by)
  values (inv.order_id, 'credit_note', inv.id, inv.merchant_id,
      inv.customer_user_id, inv.currency, -inv.subtotal, -inv.shipping_amount,
      -inv.cod_fee_amount, -inv.discount_amount, -inv.tax_amount,
      inv.tax_rate, -inv.total_amount,
      jsonb_build_object('credit_for_invoice_number', inv.invoice_number,
                         'original_snapshot', inv.snapshot),
      p_actor)
  on conflict (order_id) where doc_type = 'credit_note' do nothing
  returning id into new_id;
  if new_id is null then
    select id into new_id from public.invoices
     where order_id = p_order and doc_type = 'credit_note';
    return new_id;
  end if;
  audit_actor := coalesce(p_actor, inv.customer_user_id);
  if audit_actor is not null then
    insert into public.sales_order_audit_log(order_id, actor_user_id, action,
        details)
    values (p_order, audit_actor, 'invoiced',
      jsonb_build_object('doc_type', 'credit_note',
        'invoice_number', (select invoice_number from public.invoices where id = new_id),
        'credit_for_invoice_number', inv.invoice_number));
  end if;
  return new_id;
end; $$;
revoke all on function private.credit_note_for(uuid,uuid) from public, anon, authenticated;

-- Shared delivery bookkeeping for merchant_shipment_action('delivered')
-- and customer_confirm_delivery: shipment row, fulfillment, COD capture
-- (payment row + ledger), invoice, audit. Authorization is the caller's.
create or replace function private.apply_delivery(p_order uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.sales_orders;
  was_paid boolean;
begin
  select * into o from public.sales_orders where id = p_order for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = '42501'; end if;
  was_paid := o.payment_status = 'paid';

  insert into public.shipments(order_id, merchant_id, status, shipping_fee,
      cod_amount, cod_collected, delivered_at)
  values (o.id, o.merchant_id, 'delivered', o.shipping_amount,
      case when o.payment_method = 'cod' then o.total_amount else 0 end,
      o.payment_method = 'cod', now())
  on conflict (order_id) do update
     set status = 'delivered',
         shipping_fee = excluded.shipping_fee,
         cod_amount = excluded.cod_amount,
         cod_collected = shipments.cod_collected or excluded.cod_collected,
         delivered_at = coalesce(shipments.delivered_at, now()),
         updated_at = now();

  update public.sales_orders
     set fulfillment_status = 'delivered',
         status = case when status in ('pending_confirmation','confirmed')
                       then 'completed' else status end,
         payment_status = case when payment_method = 'cod' then 'paid'
                               else payment_status end,
         updated_at = now()
   where id = o.id
   returning * into o;

  if o.payment_method = 'cod' then
    insert into public.payments(order_id, kind, method, amount, currency,
        status, idempotency_key, created_by)
    values (o.id, 'payment', 'cod', o.total_amount, o.currency, 'paid',
        'cod:' || o.id::text, p_actor)
    on conflict (idempotency_key) do update
       set status = 'paid', amount = excluded.amount, updated_at = now();
    perform private.record_paid_ledger(o.id, true);
    if not was_paid then
      insert into public.sales_order_audit_log(order_id, actor_user_id, action,
          old_status, new_status, details)
      values (o.id, p_actor, 'paid', o.status, o.status,
        jsonb_build_object('method', 'cod', 'amount', o.total_amount,
                           'currency', o.currency));
    end if;
  elsif o.payment_status = 'paid' then
    perform private.record_paid_ledger(o.id, false);
  end if;

  perform private.issue_invoice(o.id, p_actor);
  insert into public.sales_order_audit_log(order_id, actor_user_id, action,
      old_status, new_status, details)
  values (o.id, p_actor, 'delivered', o.status, o.status,
    jsonb_build_object('payment_status', o.payment_status));
  return jsonb_build_object('id', o.id, 'sale_number', o.sale_number,
    'status', o.status, 'fulfillment_status', o.fulfillment_status,
    'payment_status', o.payment_status);
end; $$;
revoke all on function private.apply_delivery(uuid,uuid) from public, anon, authenticated;

-- =====================================================================
-- ADDRESSES
-- =====================================================================
create or replace function public.my_addresses()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); result jsonb;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(a)
      order by a.is_default desc, a.updated_at desc), '[]'::jsonb))
    into result
    from public.customer_addresses a where a.user_id = actor;
  return result;
end; $$;
revoke all on function public.my_addresses() from public, anon, authenticated;
grant execute on function public.my_addresses() to authenticated;

create or replace function public.save_address(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  addr_id uuid;
  v_label text := coalesce(nullif(btrim(coalesce(p ->> 'label', '')), ''), 'العنوان');
  v_name text := nullif(btrim(coalesce(p ->> 'full_name', '')), '');
  v_phone text := nullif(btrim(coalesce(p ->> 'phone', '')), '');
  v_country_code text := nullif(upper(btrim(coalesce(p ->> 'country_code', ''))), '');
  v_country_name text := nullif(btrim(coalesce(p ->> 'country_name', '')), '');
  v_city text := nullif(btrim(coalesce(p ->> 'city', '')), '');
  v_district text := nullif(btrim(coalesce(p ->> 'district', '')), '');
  v_line text := nullif(btrim(coalesce(p ->> 'address_line', '')), '');
  v_national text := nullif(btrim(coalesce(p ->> 'national_address', '')), '');
  v_notes text := nullif(btrim(coalesce(p ->> 'notes', '')), '');
  v_default boolean := coalesce((p ->> 'is_default')::boolean, false);
  saved public.customer_addresses;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if p is null or jsonb_typeof(p) <> 'object'
     or v_name is null or length(v_name) not between 2 and 100
     or v_phone is null or length(v_phone) not between 5 and 30
     or v_phone !~ '^[+0-9][0-9 ()-]*$'
     or v_city is null or length(v_city) > 100
     or v_line is null or length(v_line) not between 3 and 300
     or length(v_label) > 50
     or (v_country_code is not null and v_country_code !~ '^[A-Z]{2}$')
     or length(coalesce(v_country_name, '')) > 100
     or length(coalesce(v_district, '')) > 100
     or length(coalesce(v_national, '')) > 100
     or length(coalesce(v_notes, '')) > 300 then
    raise exception 'بيانات العنوان غير صالحة' using errcode = '22023';
  end if;
  if nullif(p ->> 'id', '') is not null then
    if (p ->> 'id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'بيانات العنوان غير صالحة' using errcode = '22023';
    end if;
    addr_id := (p ->> 'id')::uuid;
  end if;
  -- First address becomes the default automatically.
  if not exists (select 1 from public.customer_addresses where user_id = actor) then
    v_default := true;
  end if;
  if addr_id is null then
    insert into public.customer_addresses(user_id, label, full_name, phone,
        country_code, country_name, city, district, address_line,
        national_address, notes, is_default)
    values (actor, v_label, v_name, v_phone, v_country_code, v_country_name,
        v_city, v_district, v_line, v_national, v_notes, v_default)
    returning * into saved;
  else
    update public.customer_addresses
       set label = v_label, full_name = v_name, phone = v_phone,
           country_code = v_country_code, country_name = v_country_name,
           city = v_city, district = v_district, address_line = v_line,
           national_address = v_national, notes = v_notes,
           is_default = v_default, updated_at = now()
     where id = addr_id and user_id = actor
     returning * into saved;
    if not found then raise exception 'العنوان غير موجود' using errcode = '42501'; end if;
  end if;
  if saved.is_default then
    update public.customer_addresses set is_default = false, updated_at = now()
     where user_id = actor and id <> saved.id and is_default;
  end if;
  return to_jsonb(saved);
end; $$;
revoke all on function public.save_address(jsonb) from public, anon, authenticated;
grant execute on function public.save_address(jsonb) to authenticated;

create or replace function public.delete_address(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); was_default boolean;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  delete from public.customer_addresses
   where id = p_id and user_id = actor
   returning is_default into was_default;
  if not found then raise exception 'العنوان غير موجود' using errcode = '42501'; end if;
  if was_default then
    update public.customer_addresses set is_default = true, updated_at = now()
     where id = (select id from public.customer_addresses
                  where user_id = actor order by updated_at desc limit 1);
  end if;
  return jsonb_build_object('id', p_id, 'deleted', true);
end; $$;
revoke all on function public.delete_address(uuid) from public, anon, authenticated;
grant execute on function public.delete_address(uuid) to authenticated;

-- =====================================================================
-- CART (server-side, per signed-in customer)
-- =====================================================================
create or replace function public.cart_get()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); result jsonb;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  with rows_ as (
    select c.product_id, p.name, p.price, p.currency, c.quantity,
           p.merchant_id, m.business_name as store_name, p.image_url,
           p.stock_quantity, p.status as product_status,
           round(p.price * c.quantity, 2) as line_total, c.updated_at
      from public.cart_items c
      join public.products p on p.id = c.product_id
      join public.merchants m on m.id = p.merchant_id
     where c.user_id = actor
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(r) - 'updated_at'
                        order by r.store_name, r.name) from rows_ r), '[]'::jsonb),
    'totals_by_currency', coalesce((select jsonb_agg(jsonb_build_object(
                        'currency', t.currency, 'total', t.total, 'items', t.items)
                        order by t.currency)
                      from (select currency, sum(line_total) as total,
                                   sum(quantity) as items
                              from rows_ group by currency) t), '[]'::jsonb))
  into result;
  return result;
end; $$;
revoke all on function public.cart_get() from public, anon, authenticated;
grant execute on function public.cart_get() to authenticated;

create or replace function public.cart_add(p_product uuid, p_quantity integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  prod record;
  current_qty integer;
begin
  if actor is null or p_product is null
     or p_quantity is null or p_quantity not between 1 and 99 then
    raise exception 'بيانات السلة غير صالحة' using errcode = '22023';
  end if;
  select p.id, p.merchant_id, p.stock_quantity, m.user_id as merchant_user_id
    into prod
    from public.products p
    join public.merchants m on m.id = p.merchant_id
   where p.id = p_product and p.status = 'published'
     and m.verification_status = 'approved' and m.is_available;
  if not found then
    raise exception 'المنتج غير متاح للطلب الآن' using errcode = '42501';
  end if;
  if prod.merchant_user_id = actor then
    raise exception 'لا يمكنك طلب منتج من متجرك' using errcode = '42501';
  end if;
  select quantity into current_qty from public.cart_items
   where user_id = actor and product_id = p_product;
  if prod.stock_quantity is not null
     and coalesce(current_qty, 0) + p_quantity > prod.stock_quantity then
    raise exception 'الكمية المطلوبة غير متوفرة في المخزون' using errcode = '22023';
  end if;
  insert into public.cart_items(user_id, product_id, quantity)
  values (actor, p_product, p_quantity)
  on conflict (user_id, product_id) do update
     set quantity = least(99, public.cart_items.quantity + excluded.quantity),
         updated_at = now();
  return public.cart_get();
end; $$;
revoke all on function public.cart_add(uuid,integer) from public, anon, authenticated;
grant execute on function public.cart_add(uuid,integer) to authenticated;

create or replace function public.cart_set(p_product uuid, p_quantity integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); stock integer;
begin
  if actor is null or p_product is null
     or p_quantity is null or p_quantity not between 0 and 99 then
    raise exception 'بيانات السلة غير صالحة' using errcode = '22023';
  end if;
  if p_quantity = 0 then
    delete from public.cart_items where user_id = actor and product_id = p_product;
    return public.cart_get();
  end if;
  select p.stock_quantity into stock
    from public.products p
    join public.merchants m on m.id = p.merchant_id
   where p.id = p_product and p.status = 'published'
     and m.verification_status = 'approved' and m.is_available
     and m.user_id <> actor;
  if not found then
    raise exception 'المنتج غير متاح للطلب الآن' using errcode = '42501';
  end if;
  if stock is not null and p_quantity > stock then
    raise exception 'الكمية المطلوبة غير متوفرة في المخزون' using errcode = '22023';
  end if;
  insert into public.cart_items(user_id, product_id, quantity)
  values (actor, p_product, p_quantity)
  on conflict (user_id, product_id) do update
     set quantity = excluded.quantity, updated_at = now();
  return public.cart_get();
end; $$;
revoke all on function public.cart_set(uuid,integer) from public, anon, authenticated;
grant execute on function public.cart_set(uuid,integer) to authenticated;

create or replace function public.cart_clear()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  delete from public.cart_items where user_id = actor;
  return public.cart_get();
end; $$;
revoke all on function public.cart_clear() from public, anon, authenticated;
grant execute on function public.cart_clear() to authenticated;

-- =====================================================================
-- CHECKOUT QUOTE + CREATE
-- One order per merchant+currency; totals are always server-computed.
-- cod_fee_amount in the quote is the merchant's COD fee (the client shows
-- it only when COD is chosen; checkout_create charges it only for COD).
-- =====================================================================
create or replace function public.checkout_quote(
  p_items jsonb, p_address_id uuid, p_delivery_method text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  delivery text := coalesce(nullif(btrim(coalesce(p_delivery_method, '')), ''), 'delivery');
  lines jsonb;
  result jsonb;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if delivery not in ('delivery','pickup','whatsapp') then
    raise exception 'طريقة التوصيل غير صالحة' using errcode = '22023';
  end if;
  if p_address_id is not null and not exists (
       select 1 from public.customer_addresses
        where id = p_address_id and user_id = actor) then
    raise exception 'العنوان غير موجود' using errcode = '42501';
  end if;
  lines := private.validated_checkout_lines(
    private.normalize_checkout_items(p_items), actor, delivery, null, false);

  with unpacked as (
    select (l ->> 'merchant_id')::uuid as merchant_id,
           l ->> 'store_name' as store_name,
           l ->> 'currency' as currency,
           (l ->> 'line_total')::numeric as line_total,
           (l ->> 'shipping_flat_fee')::numeric as shipping_flat_fee,
           (l ->> 'shipping_free_over')::numeric as shipping_free_over,
           (l ->> 'cod_fee')::numeric as cod_fee,
           coalesce((l ->> 'cod_enabled')::boolean, false) as cod_enabled,
           coalesce((l ->> 'pickup_enabled')::boolean, false) as pickup_enabled,
           jsonb_build_object(
             'product_id', l -> 'product_id', 'name', l -> 'name',
             'price', l -> 'price', 'currency', l -> 'currency',
             'quantity', l -> 'quantity', 'line_total', l -> 'line_total',
             'image_url', l -> 'image_url',
             'stock_quantity', l -> 'stock_quantity') as item
      from jsonb_array_elements(lines) l
  ), grouped as (
    select merchant_id, max(store_name) as store_name, currency,
           sum(line_total) as subtotal,
           case when delivery = 'pickup' then 0
                when max(shipping_free_over) is not null
                     and sum(line_total) >= max(shipping_free_over) then 0
                else max(shipping_flat_fee) end as shipping_amount,
           max(cod_fee) as cod_fee_amount,
           bool_and(cod_enabled) as cod_enabled,
           bool_and(pickup_enabled) as pickup_enabled,
           jsonb_agg(item order by item ->> 'name') as items
      from unpacked group by merchant_id, currency
  ), priced as (
    select *, subtotal + shipping_amount + cod_fee_amount as total from grouped
  )
  select jsonb_build_object(
    'delivery_method', delivery,
    'groups', coalesce((select jsonb_agg(jsonb_build_object(
        'merchant_id', merchant_id, 'store_name', store_name,
        'currency', currency, 'subtotal', subtotal,
        'shipping_amount', shipping_amount, 'cod_fee_amount', cod_fee_amount,
        'cod_enabled', cod_enabled, 'pickup_enabled', pickup_enabled,
        'total', total, 'items', items) order by store_name, currency)
      from priced), '[]'::jsonb),
    'totals_by_currency', coalesce((select jsonb_agg(jsonb_build_object(
        'currency', currency, 'total', total) order by currency)
      from (select currency, sum(total) as total from priced group by currency) t),
      '[]'::jsonb))
  into result;
  return result;
end; $$;
revoke all on function public.checkout_quote(jsonb,uuid,text) from public, anon, authenticated;
grant execute on function public.checkout_quote(jsonb,uuid,text) to authenticated;

create or replace function public.checkout_create(
  p_key uuid, p_items jsonb, p_address_id uuid,
  p_payment_method text, p_delivery_method text, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  delivery text := coalesce(nullif(btrim(coalesce(p_delivery_method, '')), ''), 'delivery');
  clean_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  norm jsonb;
  lines jsonb;
  scoped_key text;
  digest text;
  grp record;
  existing_group public.checkout_groups;
  new_group_id uuid;
  addr public.customer_addresses;
  addr_snapshot jsonb;
  client_name text;
  platform_rate numeric;
  orders_out jsonb := '[]'::jsonb;
  new_order public.sales_orders;
  grp_subtotal numeric;
  grp_shipping numeric;
  grp_cod_fee numeric;
  grp_total numeric;
  grp_rate numeric;
  grp_commission numeric;
  grp_payment_status text;
begin
  if actor is null or p_key is null then
    raise exception 'غير مصرح' using errcode = '42501';
  end if;
  if p_payment_method = 'gateway' then
    raise exception 'الدفع الإلكتروني غير مفعّل بعد' using errcode = '22023';
  end if;
  if p_payment_method is null
     or p_payment_method not in ('cod','whatsapp','bank_transfer') then
    raise exception 'طريقة الدفع غير صالحة' using errcode = '22023';
  end if;
  if delivery not in ('delivery','pickup','whatsapp') then
    raise exception 'طريقة التوصيل غير صالحة' using errcode = '22023';
  end if;
  if clean_notes is not null and length(clean_notes) > 500 then
    raise exception 'الملاحظات طويلة جدًا' using errcode = '22023';
  end if;
  if delivery = 'delivery' and p_address_id is null then
    raise exception 'أضيفي عنوان التوصيل أولًا' using errcode = '22023';
  end if;
  if p_address_id is not null then
    select * into addr from public.customer_addresses
     where id = p_address_id and user_id = actor;
    if not found then raise exception 'العنوان غير موجود' using errcode = '42501'; end if;
    addr_snapshot := to_jsonb(addr);
  end if;

  norm := private.normalize_checkout_items(p_items);
  scoped_key := 'checkout:' || actor::text || ':' || p_key::text;
  digest := encode(sha256(convert_to(jsonb_build_object(
      'items', norm, 'address_id', p_address_id,
      'payment_method', p_payment_method, 'delivery_method', delivery,
      'notes', clean_notes)::text, 'UTF8')), 'hex');

  -- Idempotent replay: same actor + key returns the existing orders even
  -- if the products have since become unavailable.
  select * into existing_group from public.checkout_groups
   where idempotency_key = scoped_key;
  if found then
    if existing_group.submission_digest is distinct from digest then
      raise exception 'بيانات الإعادة مختلفة' using errcode = '22023';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', o.id, 'sale_number', o.sale_number, 'merchant_id', o.merchant_id,
        'store_name', m.business_name, 'currency', o.currency,
        'subtotal', o.subtotal_amount, 'shipping_amount', o.shipping_amount,
        'cod_fee_amount', o.cod_fee_amount, 'total_amount', o.total_amount,
        'payment_method', o.payment_method, 'payment_status', o.payment_status,
        'fulfillment_status', o.fulfillment_status, 'status', o.status,
        'bank_name', case when o.payment_method = 'bank_transfer' then m.bank_name end,
        'bank_iban', case when o.payment_method = 'bank_transfer' then m.bank_iban end,
        'bank_account_name', case when o.payment_method = 'bank_transfer'
                                  then m.bank_account_name end)
        order by o.sale_number), '[]'::jsonb)
      into orders_out
      from public.sales_orders o
      left join public.merchants m on m.id = o.merchant_id
     where o.checkout_group_id = existing_group.id;
    return jsonb_build_object('checkout_group_id', existing_group.id,
      'orders', orders_out, 'replayed', true);
  end if;

  lines := private.validated_checkout_lines(norm, actor, delivery, p_payment_method, true);

  insert into public.checkout_groups(customer_user_id, idempotency_key, submission_digest)
  values (actor, scoped_key, digest)
  on conflict (idempotency_key) do nothing
  returning id into new_group_id;
  if new_group_id is null then
    -- Lost a concurrent race with the same key: replay the winner.
    select * into strict existing_group from public.checkout_groups
     where idempotency_key = scoped_key;
    if existing_group.submission_digest is distinct from digest then
      raise exception 'بيانات الإعادة مختلفة' using errcode = '22023';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', o.id, 'sale_number', o.sale_number, 'merchant_id', o.merchant_id,
        'store_name', m.business_name, 'currency', o.currency,
        'subtotal', o.subtotal_amount, 'shipping_amount', o.shipping_amount,
        'cod_fee_amount', o.cod_fee_amount, 'total_amount', o.total_amount,
        'payment_method', o.payment_method, 'payment_status', o.payment_status,
        'fulfillment_status', o.fulfillment_status, 'status', o.status,
        'bank_name', case when o.payment_method = 'bank_transfer' then m.bank_name end,
        'bank_iban', case when o.payment_method = 'bank_transfer' then m.bank_iban end,
        'bank_account_name', case when o.payment_method = 'bank_transfer'
                                  then m.bank_account_name end)
        order by o.sale_number), '[]'::jsonb)
      into orders_out
      from public.sales_orders o
      left join public.merchants m on m.id = o.merchant_id
     where o.checkout_group_id = existing_group.id;
    return jsonb_build_object('checkout_group_id', existing_group.id,
      'orders', orders_out, 'replayed', true);
  end if;

  platform_rate := private.platform_commission_rate();
  select coalesce(nullif(btrim(full_name), ''), 'زبونة') into client_name
    from public.profiles where id = actor;
  grp_payment_status := case when p_payment_method = 'bank_transfer'
                             then 'pending_payment' else 'unpaid' end;

  for grp in
    select (l ->> 'merchant_id')::uuid as merchant_id,
           max(l ->> 'store_name') as store_name,
           max(l ->> 'merchant_user_id')::uuid as merchant_user_id,
           l ->> 'currency' as currency,
           sum((l ->> 'line_total')::numeric) as subtotal,
           max((l ->> 'shipping_flat_fee')::numeric) as shipping_flat_fee,
           max((l ->> 'shipping_free_over')::numeric) as shipping_free_over,
           max((l ->> 'cod_fee')::numeric) as cod_fee,
           max((l ->> 'merchant_commission_rate')::numeric) as merchant_rate,
           max(l ->> 'bank_name') as bank_name,
           max(l ->> 'bank_iban') as bank_iban,
           max(l ->> 'bank_account_name') as bank_account_name,
           jsonb_agg(l) as group_lines
      from jsonb_array_elements(lines) l
     group by (l ->> 'merchant_id')::uuid, l ->> 'currency'
     order by max(l ->> 'store_name'), l ->> 'currency'
  loop
    grp_subtotal := grp.subtotal;
    grp_shipping := case when delivery = 'pickup' then 0
                         when grp.shipping_free_over is not null
                              and grp_subtotal >= grp.shipping_free_over then 0
                         else grp.shipping_flat_fee end;
    grp_cod_fee := case when p_payment_method = 'cod' then grp.cod_fee else 0 end;
    grp_total := grp_subtotal + grp_shipping + grp_cod_fee;
    grp_rate := coalesce(grp.merchant_rate, platform_rate, 0);
    grp_commission := round(grp_subtotal * grp_rate / 100, 2);

    insert into public.sales_orders(
        idempotency_key, submission_digest, sale_type, source, status,
        merchant_id, customer_user_id, currency, total_amount, notes,
        created_by, checkout_group_id, payment_method, payment_status,
        fulfillment_status, subtotal_amount, shipping_amount, cod_fee_amount,
        discount_amount, tax_amount, delivery_method, shipping_address,
        commission_rate, commission_amount, merchant_net_amount)
    values (
        scoped_key || ':' || grp.merchant_id::text || ':' || grp.currency,
        digest, 'product', 'future_checkout', 'pending_confirmation',
        grp.merchant_id, actor, grp.currency, grp_total, clean_notes,
        actor, new_group_id, p_payment_method, grp_payment_status,
        'unfulfilled', grp_subtotal, grp_shipping, grp_cod_fee,
        0, 0, delivery, addr_snapshot,
        grp_rate, grp_commission, grp_total - grp_commission)
    returning * into new_order;

    insert into public.sales_order_items(order_id, line_no, product_id,
        description, quantity, unit_price, currency)
    select new_order.id,
           row_number() over (order by l ->> 'name', l ->> 'product_id'),
           (l ->> 'product_id')::uuid, l ->> 'name',
           (l ->> 'quantity')::integer, (l ->> 'price')::numeric, grp.currency
      from jsonb_array_elements(grp.group_lines) l;

    -- Decrement tracked stock (rows already locked by validated lines).
    update public.products p
       set stock_quantity = p.stock_quantity - (l ->> 'quantity')::integer
      from jsonb_array_elements(grp.group_lines) l
     where p.id = (l ->> 'product_id')::uuid
       and p.stock_quantity is not null;

    insert into public.sales_order_audit_log(order_id, actor_user_id, action,
        new_status, details)
    values (new_order.id, actor, 'created', new_order.status,
      jsonb_build_object('sale_number', new_order.sale_number,
        'source', 'future_checkout', 'checkout_group_id', new_group_id,
        'payment_method', p_payment_method, 'delivery_method', delivery));

    -- Notifications must never block the order itself (same rule as
    -- bookings/purchase orders); kinds reuse the push webhook set.
    begin
      insert into public.merchant_notifications(merchant_user_id, kind, title,
          body, ref_order_id)
      values (grp.merchant_user_id, 'new_order',
        'طلب شراء جديد #' || new_order.sale_number,
        coalesce(client_name, 'زبونة') || ' أكملت طلبًا من السلة — الإجمالي '
          || new_order.total_amount || ' ' || new_order.currency
          || '. أكّدي الطلب من «مبيعاتي».',
        new_order.id)
      on conflict do nothing;
    exception when others then null;
    end;
    begin
      insert into public.admin_notifications(kind, title, body, ref_user_id, ref_order_id)
      values ('new_order',
        'طلب شراء جديد #' || new_order.sale_number,
        'طلب سلة من متجر ' || coalesce(grp.store_name, '') || ' — '
          || new_order.total_amount || ' ' || new_order.currency,
        grp.merchant_user_id, new_order.id)
      on conflict do nothing;
    exception when others then null;
    end;

    orders_out := orders_out || jsonb_build_object(
      'id', new_order.id, 'sale_number', new_order.sale_number,
      'merchant_id', grp.merchant_id, 'store_name', grp.store_name,
      'currency', grp.currency, 'subtotal', grp_subtotal,
      'shipping_amount', grp_shipping, 'cod_fee_amount', grp_cod_fee,
      'total_amount', grp_total, 'payment_method', p_payment_method,
      'payment_status', grp_payment_status,
      'fulfillment_status', 'unfulfilled', 'status', 'pending_confirmation',
      'bank_name', case when p_payment_method = 'bank_transfer' then grp.bank_name end,
      'bank_iban', case when p_payment_method = 'bank_transfer' then grp.bank_iban end,
      'bank_account_name', case when p_payment_method = 'bank_transfer'
                                then grp.bank_account_name end);
  end loop;

  delete from public.cart_items
   where user_id = actor
     and product_id in (select (e ->> 'product_id')::uuid
                          from jsonb_array_elements(norm) e);

  return jsonb_build_object('checkout_group_id', new_group_id,
    'orders', orders_out, 'replayed', false);
end; $$;
revoke all on function public.checkout_create(uuid,jsonb,uuid,text,text,text)
  from public, anon, authenticated;
grant execute on function public.checkout_create(uuid,jsonb,uuid,text,text,text)
  to authenticated;

-- =====================================================================
-- MERCHANT COMMERCE SETTINGS (own store only; commission_rate is
-- platform-controlled and read-only here)
-- =====================================================================
create or replace function public.merchant_commerce_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); m public.merchants;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select * into m from public.merchants where user_id = actor limit 1;
  if not found then raise exception 'لا يوجد متجر لهذا الحساب' using errcode = '42501'; end if;
  return jsonb_build_object(
    'merchant_id', m.id, 'store_name', m.business_name, 'city', m.city,
    'country_code', m.country_code, 'country_name', m.country_name,
    'tax_number', m.tax_number,
    'commercial_registration', m.commercial_registration,
    'bank_name', m.bank_name, 'bank_iban', m.bank_iban,
    'bank_account_name', m.bank_account_name,
    'shipping_flat_fee', m.shipping_flat_fee,
    'shipping_free_over', m.shipping_free_over,
    'shipping_zones', m.shipping_zones,
    'cod_enabled', m.cod_enabled, 'cod_fee', m.cod_fee,
    'pickup_enabled', m.pickup_enabled,
    'preparation_days', m.preparation_days,
    'return_policy', m.return_policy,
    'commission_rate', coalesce(m.commission_rate, private.platform_commission_rate()));
end; $$;
revoke all on function public.merchant_commerce_settings() from public, anon, authenticated;
grant execute on function public.merchant_commerce_settings() to authenticated;

create or replace function public.update_merchant_commerce_settings(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  m public.merchants;
begin
  if actor is null or p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'بيانات الإعدادات غير صالحة' using errcode = '22023';
  end if;
  select * into m from public.merchants where user_id = actor limit 1;
  if not found then raise exception 'لا يوجد متجر لهذا الحساب' using errcode = '42501'; end if;

  -- Validate every supplied field before writing anything.
  if p ? 'country_code' and nullif(btrim(coalesce(p ->> 'country_code', '')), '') is not null
     and upper(btrim(p ->> 'country_code')) !~ '^[A-Z]{2}$' then
    raise exception 'رمز الدولة يجب أن يكون حرفين' using errcode = '22023';
  end if;
  if (p ? 'shipping_flat_fee' and (case when jsonb_typeof(p -> 'shipping_flat_fee') = 'number'
        then (p ->> 'shipping_flat_fee')::numeric not between 0 and 999999 else true end))
     or (p ? 'cod_fee' and (case when jsonb_typeof(p -> 'cod_fee') = 'number'
        then (p ->> 'cod_fee')::numeric not between 0 and 999999 else true end))
     or (p ? 'shipping_free_over' and p -> 'shipping_free_over' <> 'null'::jsonb
        and (case when jsonb_typeof(p -> 'shipping_free_over') = 'number'
             then (p ->> 'shipping_free_over')::numeric not between 0 and 9999999
             else true end))
     or (p ? 'preparation_days' and (case when coalesce(p ->> 'preparation_days', '') ~ '^[0-9]{1,9}$'
        then (p ->> 'preparation_days')::integer not between 0 and 30 else true end))
     or (p ? 'cod_enabled' and jsonb_typeof(p -> 'cod_enabled') <> 'boolean')
     or (p ? 'pickup_enabled' and jsonb_typeof(p -> 'pickup_enabled') <> 'boolean')
     or (p ? 'shipping_zones' and (jsonb_typeof(p -> 'shipping_zones') <> 'array'
        or jsonb_array_length(p -> 'shipping_zones') > 50))
     or length(coalesce(p ->> 'country_name', '')) > 100
     or length(coalesce(p ->> 'tax_number', '')) > 100
     or length(coalesce(p ->> 'commercial_registration', '')) > 100
     or length(coalesce(p ->> 'bank_name', '')) > 100
     or length(coalesce(p ->> 'bank_account_name', '')) > 100
     or length(coalesce(p ->> 'return_policy', '')) > 2000
     or (nullif(regexp_replace(coalesce(p ->> 'bank_iban', ''), '\s', '', 'g'), '') is not null
        and regexp_replace(p ->> 'bank_iban', '\s', '', 'g') !~ '^[A-Za-z0-9]{15,34}$') then
    raise exception 'بيانات الإعدادات غير صالحة' using errcode = '22023';
  end if;

  update public.merchants set
    country_code = case when p ? 'country_code'
      then nullif(upper(btrim(coalesce(p ->> 'country_code', ''))), '')
      else country_code end,
    country_name = case when p ? 'country_name'
      then nullif(btrim(coalesce(p ->> 'country_name', '')), '') else country_name end,
    tax_number = case when p ? 'tax_number'
      then nullif(btrim(coalesce(p ->> 'tax_number', '')), '') else tax_number end,
    commercial_registration = case when p ? 'commercial_registration'
      then nullif(btrim(coalesce(p ->> 'commercial_registration', '')), '')
      else commercial_registration end,
    bank_name = case when p ? 'bank_name'
      then nullif(btrim(coalesce(p ->> 'bank_name', '')), '') else bank_name end,
    bank_iban = case when p ? 'bank_iban'
      then nullif(upper(regexp_replace(coalesce(p ->> 'bank_iban', ''), '\s', '', 'g')), '')
      else bank_iban end,
    bank_account_name = case when p ? 'bank_account_name'
      then nullif(btrim(coalesce(p ->> 'bank_account_name', '')), '')
      else bank_account_name end,
    shipping_flat_fee = case when p ? 'shipping_flat_fee'
      then round((p ->> 'shipping_flat_fee')::numeric, 2) else shipping_flat_fee end,
    shipping_free_over = case when p ? 'shipping_free_over'
      then case when p -> 'shipping_free_over' = 'null'::jsonb then null
                else round((p ->> 'shipping_free_over')::numeric, 2) end
      else shipping_free_over end,
    shipping_zones = case when p ? 'shipping_zones'
      then p -> 'shipping_zones' else shipping_zones end,
    cod_enabled = case when p ? 'cod_enabled'
      then (p ->> 'cod_enabled')::boolean else cod_enabled end,
    cod_fee = case when p ? 'cod_fee'
      then round((p ->> 'cod_fee')::numeric, 2) else cod_fee end,
    pickup_enabled = case when p ? 'pickup_enabled'
      then (p ->> 'pickup_enabled')::boolean else pickup_enabled end,
    preparation_days = case when p ? 'preparation_days'
      then (p ->> 'preparation_days')::integer else preparation_days end,
    return_policy = case when p ? 'return_policy'
      then nullif(btrim(coalesce(p ->> 'return_policy', '')), '') else return_policy end
  where id = m.id;
  return public.merchant_commerce_settings();
end; $$;
revoke all on function public.update_merchant_commerce_settings(jsonb)
  from public, anon, authenticated;
grant execute on function public.update_merchant_commerce_settings(jsonb) to authenticated;

-- =====================================================================
-- SHIPMENTS / DELIVERY
-- =====================================================================
create or replace function public.merchant_shipment_action(
  p_order uuid, p_action text, p_carrier text default null,
  p_tracking text default null, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  o public.sales_orders;
  carrier text := nullif(btrim(coalesce(p_carrier, '')), '');
  tracking text := nullif(btrim(coalesce(p_tracking, '')), '');
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
  store_name text;
  result jsonb;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if p_action is null or p_action not in
       ('preparing','shipped','out_for_delivery','delivered','returned')
     or length(coalesce(carrier, '')) > 100
     or length(coalesce(tracking, '')) > 100
     or length(coalesce(reason, '')) > 300 then
    raise exception 'إجراء شحن غير صالح' using errcode = '22023';
  end if;
  select ord.* into o
    from public.sales_orders ord
    join public.merchants m on m.id = ord.merchant_id
   where ord.id = p_order and m.user_id = actor
   for update of ord;
  if not found then raise exception 'الطلب غير موجود' using errcode = '42501'; end if;
  if o.customer_user_id is null or o.customer_user_id = actor then
    raise exception 'هذا السجل يراجَع من الإدارة' using errcode = '42501';
  end if;
  if o.status in ('cancelled','rejected','refunded') then
    raise exception 'لا يمكن شحن طلب ملغي أو مرفوض' using errcode = '22023';
  end if;
  if o.fulfillment_status = 'returned' and p_action <> 'returned' then
    raise exception 'هذا الطلب مُرجَع' using errcode = '22023';
  end if;
  if o.fulfillment_status = 'delivered' and p_action = 'delivered' then
    return jsonb_build_object('id', o.id, 'sale_number', o.sale_number,
      'status', o.status, 'fulfillment_status', o.fulfillment_status,
      'payment_status', o.payment_status, 'replayed', true,
      'shipment', (select to_jsonb(s) from public.shipments s
                    where s.order_id = o.id));
  end if;

  if p_action = 'delivered' then
    -- Preserve carrier/tracking supplied with the delivery confirmation.
    insert into public.shipments(order_id, merchant_id, carrier, tracking_number, status)
    values (o.id, o.merchant_id, carrier, tracking, 'preparing')
    on conflict (order_id) do update
       set carrier = coalesce(excluded.carrier, shipments.carrier),
           tracking_number = coalesce(excluded.tracking_number, shipments.tracking_number),
           updated_at = now();
    result := private.apply_delivery(o.id, actor);
  else
    insert into public.shipments(order_id, merchant_id, carrier, tracking_number,
        status, shipping_fee, cod_amount, shipped_at, return_reason)
    values (o.id, o.merchant_id, carrier, tracking, p_action, o.shipping_amount,
        case when o.payment_method = 'cod' then o.total_amount else 0 end,
        case when p_action = 'shipped' then now() end,
        case when p_action = 'returned' then reason end)
    on conflict (order_id) do update
       set carrier = coalesce(excluded.carrier, shipments.carrier),
           tracking_number = coalesce(excluded.tracking_number, shipments.tracking_number),
           status = excluded.status,
           shipping_fee = excluded.shipping_fee,
           cod_amount = excluded.cod_amount,
           shipped_at = coalesce(shipments.shipped_at, excluded.shipped_at),
           return_reason = case when excluded.status = 'returned'
                                then coalesce(excluded.return_reason, shipments.return_reason)
                                else shipments.return_reason end,
           updated_at = now();
    update public.sales_orders
       set fulfillment_status = p_action, updated_at = now()
     where id = o.id returning * into o;
    insert into public.sales_order_audit_log(order_id, actor_user_id, action,
        old_status, new_status, details)
    values (o.id, actor,
        case p_action when 'shipped' then 'shipped'
                      when 'returned' then 'returned' else 'updated' end,
        o.status, o.status,
        jsonb_build_object('fulfillment_status', p_action,
          'carrier', carrier, 'tracking_number', tracking, 'reason', reason));
    result := jsonb_build_object('id', o.id, 'sale_number', o.sale_number,
      'status', o.status, 'fulfillment_status', o.fulfillment_status,
      'payment_status', o.payment_status);
  end if;

  select business_name into store_name from public.merchants where id = o.merchant_id;
  begin
    insert into public.merchant_notifications(merchant_user_id, kind, title, body, ref_order_id)
    values (o.customer_user_id, 'order_update',
      case p_action
        when 'preparing' then 'جارٍ تجهيز طلبك #'
        when 'shipped' then 'تم شحن طلبك #'
        when 'out_for_delivery' then 'طلبك خرج للتوصيل #'
        when 'delivered' then 'تم تسليم طلبك #'
        else 'تم إرجاع طلبك #' end || o.sale_number,
      'متجر ' || coalesce(store_name, '')
        || case when tracking is not null then ' — رقم التتبع: ' || tracking else '' end
        || case when reason is not null then '. السبب: ' || reason else '' end,
      o.id);
  exception when others then null;
  end;
  return result || jsonb_build_object('shipment', (
    select to_jsonb(s) from public.shipments s where s.order_id = o.id));
end; $$;
revoke all on function public.merchant_shipment_action(uuid,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.merchant_shipment_action(uuid,text,text,text,text)
  to authenticated;

create or replace function public.customer_confirm_delivery(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  o public.sales_orders;
  merchant_user uuid;
  result jsonb;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select * into o from public.sales_orders
   where id = p_order and customer_user_id = actor for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = '42501'; end if;
  if o.status in ('cancelled','rejected','refunded')
     or o.fulfillment_status = 'returned' then
    raise exception 'لا يمكن تأكيد استلام هذا الطلب' using errcode = '22023';
  end if;
  if o.fulfillment_status = 'delivered' then
    return jsonb_build_object('id', o.id, 'sale_number', o.sale_number,
      'status', o.status, 'fulfillment_status', o.fulfillment_status,
      'payment_status', o.payment_status, 'replayed', true);
  end if;
  result := private.apply_delivery(o.id, actor);
  select user_id into merchant_user from public.merchants where id = o.merchant_id;
  if merchant_user is not null then
    begin
      insert into public.merchant_notifications(merchant_user_id, kind, title, body, ref_order_id)
      values (merchant_user, 'order_update',
        'أكّدت الزبونة استلام الطلب #' || o.sale_number,
        'تم تسليم الطلب ' || o.total_amount || ' ' || o.currency || '.', o.id);
    exception when others then null;
    end;
  end if;
  return result || jsonb_build_object('replayed', false);
end; $$;
revoke all on function public.customer_confirm_delivery(uuid)
  from public, anon, authenticated;
grant execute on function public.customer_confirm_delivery(uuid) to authenticated;

-- =====================================================================
-- INVOICES (manual issue + read; auto-issue lives in merchant_order_action,
-- delivery, bank-payment verification and gateway apply)
-- =====================================================================
create or replace function public.issue_order_invoice(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  o public.sales_orders;
  inv_id uuid;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select * into o from public.sales_orders where id = p_order;
  if not found or not (coalesce(private.is_platform_admin(), false)
      or exists (select 1 from public.merchants m
                  where m.id = o.merchant_id and m.user_id = actor)) then
    raise exception 'الطلب غير موجود' using errcode = '42501';
  end if;
  if o.status in ('cancelled','rejected','refunded')
     and not exists (select 1 from public.invoices
                      where order_id = o.id and doc_type = 'invoice') then
    raise exception 'لا تُصدَر فاتورة لطلب ملغي' using errcode = '22023';
  end if;
  inv_id := private.issue_invoice(o.id, actor);
  return (select to_jsonb(i) from public.invoices i where i.id = inv_id);
end; $$;
revoke all on function public.issue_order_invoice(uuid) from public, anon, authenticated;
grant execute on function public.issue_order_invoice(uuid) to authenticated;

create or replace function public.get_order_invoice(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); o public.sales_orders; result jsonb;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select * into o from public.sales_orders where id = p_order;
  if not found or not (coalesce(private.is_platform_admin(), false)
      or o.customer_user_id = actor
      or exists (select 1 from public.merchants m
                  where m.id = o.merchant_id and m.user_id = actor)) then
    raise exception 'الطلب غير موجود' using errcode = '42501';
  end if;
  select jsonb_build_object(
      'invoice', (select to_jsonb(i) from public.invoices i
                   where i.order_id = o.id and i.doc_type = 'invoice'),
      'credit_note', (select to_jsonb(i) from public.invoices i
                       where i.order_id = o.id and i.doc_type = 'credit_note'))
    into result;
  if result -> 'invoice' = 'null'::jsonb
     and result -> 'credit_note' = 'null'::jsonb then
    return null;
  end if;
  return result;
end; $$;
revoke all on function public.get_order_invoice(uuid) from public, anon, authenticated;
grant execute on function public.get_order_invoice(uuid) to authenticated;

-- =====================================================================
-- merchant_order_action: identical to 20261228000001 (same transitions,
-- errors and customer notification) PLUS auto-invoice on
-- confirmed/completed, and on cancelled: credit note if an invoice exists
-- + stock restore for checkout orders (the only orders that decremented
-- stock). Manual records stay admin-reviewed only, as before.
-- =====================================================================
create or replace function public.merchant_order_action(p_order uuid, p_action text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  original public.sales_orders;
  target text;
  reason text := nullif(btrim(coalesce(p_reason,'')), '');
  store_name text;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  target := case p_action
    when 'confirmed' then 'confirmed'
    when 'completed' then 'completed'
    when 'cancelled' then 'cancelled'
  end;
  if target is null or (reason is not null and length(reason) > 300) then
    raise exception 'إجراء غير صالح' using errcode = '22023';
  end if;
  select o.* into original
    from public.sales_orders o
    join public.merchants m on m.id = o.merchant_id
   where o.id = p_order and m.user_id = actor
   for update of o;
  if not found then raise exception 'الطلب غير موجود' using errcode = '42501'; end if;
  if original.customer_user_id is null or original.customer_user_id = actor then
    raise exception 'هذا السجل يراجَع من الإدارة' using errcode = '42501';
  end if;
  if original.status = target then
    return jsonb_build_object('id', p_order, 'status', target, 'replayed', true);
  end if;
  if not ((target = 'confirmed' and original.status = 'pending_confirmation')
       or (target = 'completed' and original.status in ('pending_confirmation','confirmed'))
       or (target = 'cancelled' and original.status in ('pending_confirmation','confirmed'))) then
    raise exception 'لا يمكن تغيير حالة الطلب الحالية' using errcode = '22023';
  end if;
  update public.sales_orders set status = target, updated_at = now() where id = p_order;
  insert into public.sales_order_audit_log(order_id, actor_user_id, action, old_status, new_status, details)
    values (p_order, actor, p_action, original.status, target,
      jsonb_build_object('reason', reason, 'by', 'merchant'));
  if target in ('confirmed','completed') then
    perform private.issue_invoice(p_order, actor);
  elsif target = 'cancelled' then
    perform private.credit_note_for(p_order, actor);
    if original.checkout_group_id is not null then
      perform private.restore_order_stock(p_order);
    end if;
  end if;
  select business_name into store_name from public.merchants where id = original.merchant_id;
  begin
    insert into public.merchant_notifications(merchant_user_id, kind, title, body, ref_order_id)
    values (original.customer_user_id, 'order_update',
      case target when 'confirmed' then 'تم تأكيد طلبك #' when 'completed' then 'اكتمل طلبك #' else 'أُلغي طلبك #' end
        || original.sale_number,
      'متجر ' || coalesce(store_name, '') || ' — الإجمالي ' || original.total_amount || ' ' || original.currency
        || case when reason is not null then '. السبب: ' || reason else '' end,
      p_order);
  exception when others then null;
  end;
  return jsonb_build_object('id', p_order, 'status', target, 'replayed', false);
end; $$;
revoke all on function public.merchant_order_action(uuid,text,text) from public, anon, authenticated;
grant execute on function public.merchant_order_action(uuid,text,text) to authenticated;

-- =====================================================================
-- BANK TRANSFER: customer uploads receipt, merchant verifies.
-- =====================================================================
create or replace function public.submit_bank_receipt(p_order uuid, p_receipt_path text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  o public.sales_orders;
  path text := nullif(btrim(coalesce(p_receipt_path, '')), '');
  pay public.payments;
  merchant_user uuid;
  store_name text;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if path is null or length(path) > 500 or path like '%..%' then
    raise exception 'مسار الإيصال غير صالح' using errcode = '22023';
  end if;
  select * into o from public.sales_orders
   where id = p_order and customer_user_id = actor for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = '42501'; end if;
  if o.payment_method is distinct from 'bank_transfer' then
    raise exception 'هذا الطلب ليس تحويلًا بنكيًا' using errcode = '22023';
  end if;
  if o.status in ('cancelled','rejected','refunded') or o.payment_status = 'paid' then
    raise exception 'لا يمكن رفع إيصال لهذا الطلب' using errcode = '22023';
  end if;
  select * into pay from public.payments
   where order_id = o.id and kind = 'payment' and method = 'bank_transfer'
     and status in ('pending','rejected')
   order by created_at desc limit 1 for update;
  if found then
    update public.payments
       set receipt_path = path, status = 'pending',
           amount = o.total_amount, currency = o.currency, updated_at = now()
     where id = pay.id returning * into pay;
  else
    insert into public.payments(order_id, kind, method, amount, currency,
        status, receipt_path, idempotency_key, created_by)
    values (o.id, 'payment', 'bank_transfer', o.total_amount, o.currency,
        'pending', path, 'bank:' || o.id::text, actor)
    on conflict (idempotency_key) do update
       set receipt_path = excluded.receipt_path, status = 'pending',
           amount = excluded.amount, currency = excluded.currency,
           updated_at = now()
    returning * into pay;
  end if;
  update public.sales_orders
     set payment_status = 'pending_payment', updated_at = now() where id = o.id;
  insert into public.sales_order_audit_log(order_id, actor_user_id, action,
      old_status, new_status, details)
  values (o.id, actor, 'updated', o.status, o.status,
    jsonb_build_object('stage', 'bank_receipt_submitted', 'payment_id', pay.id));
  select m.user_id, m.business_name into merchant_user, store_name
    from public.merchants m where m.id = o.merchant_id;
  begin
    insert into public.merchant_notifications(merchant_user_id, kind, title, body, ref_order_id)
    values (merchant_user, 'order_update',
      'إيصال تحويل بنكي للطلب #' || o.sale_number,
      'رفعت الزبونة إيصال التحويل — راجعيه وأكّدي الدفع من «مبيعاتي».', o.id);
  exception when others then null;
  end;
  begin
    -- kind must stay in the push set; the unique index may already hold
    -- this order's new_order row, in which case this is a no-op.
    insert into public.admin_notifications(kind, title, body, ref_user_id, ref_order_id)
    values ('new_order',
      'إيصال تحويل بنكي للطلب #' || o.sale_number,
      'متجر ' || coalesce(store_name, '') || ' — ' || o.total_amount || ' ' || o.currency,
      merchant_user, o.id)
    on conflict do nothing;
  exception when others then null;
  end;
  return jsonb_build_object('payment_id', pay.id, 'order_id', o.id,
    'status', pay.status, 'payment_status', 'pending_payment');
end; $$;
revoke all on function public.submit_bank_receipt(uuid,text) from public, anon, authenticated;
grant execute on function public.submit_bank_receipt(uuid,text) to authenticated;

create or replace function public.merchant_verify_payment(p_order uuid, p_approve boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  o public.sales_orders;
  pay public.payments;
  store_name text;
begin
  if actor is null or p_approve is null then
    raise exception 'غير مصرح' using errcode = '42501';
  end if;
  select ord.* into o
    from public.sales_orders ord
    join public.merchants m on m.id = ord.merchant_id
   where ord.id = p_order and m.user_id = actor
   for update of ord;
  if not found then raise exception 'الطلب غير موجود' using errcode = '42501'; end if;
  if o.payment_method is distinct from 'bank_transfer' then
    raise exception 'هذا الطلب ليس تحويلًا بنكيًا' using errcode = '22023';
  end if;
  if p_approve and o.payment_status = 'paid' then
    return jsonb_build_object('id', o.id, 'payment_status', 'paid', 'replayed', true);
  end if;
  select * into pay from public.payments
   where order_id = o.id and kind = 'payment' and method = 'bank_transfer'
     and status = 'pending'
   order by created_at desc limit 1 for update;
  if not found then
    raise exception 'لا يوجد إيصال بانتظار المراجعة' using errcode = '22023';
  end if;
  select business_name into store_name from public.merchants where id = o.merchant_id;
  if p_approve then
    update public.payments set status = 'paid', updated_at = now() where id = pay.id;
    update public.sales_orders
       set payment_status = 'paid', updated_at = now() where id = o.id;
    insert into public.sales_order_audit_log(order_id, actor_user_id, action,
        old_status, new_status, details)
    values (o.id, actor, 'paid', o.status, o.status,
      jsonb_build_object('method', 'bank_transfer', 'payment_id', pay.id,
                         'amount', o.total_amount, 'currency', o.currency));
    perform private.record_paid_ledger(o.id, false);
    perform private.issue_invoice(o.id, actor);
  else
    update public.payments set status = 'rejected', updated_at = now() where id = pay.id;
    update public.sales_orders
       set payment_status = 'unpaid', updated_at = now() where id = o.id;
    insert into public.sales_order_audit_log(order_id, actor_user_id, action,
        old_status, new_status, details)
    values (o.id, actor, 'updated', o.status, o.status,
      jsonb_build_object('stage', 'bank_receipt_rejected', 'payment_id', pay.id));
  end if;
  if o.customer_user_id is not null then
    begin
      insert into public.merchant_notifications(merchant_user_id, kind, title, body, ref_order_id)
      values (o.customer_user_id, 'order_update',
        case when p_approve then 'تم تأكيد دفع طلبك #' else 'لم يُقبل إيصال طلبك #' end
          || o.sale_number,
        'متجر ' || coalesce(store_name, '') || ' — الإجمالي '
          || o.total_amount || ' ' || o.currency
          || case when p_approve then '.' else '. راجعي الإيصال وارفعيه من جديد.' end,
        o.id);
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('id', o.id, 'payment_id', pay.id,
    'payment_status', case when p_approve then 'paid' else 'unpaid' end,
    'replayed', false);
end; $$;
revoke all on function public.merchant_verify_payment(uuid,boolean)
  from public, anon, authenticated;
grant execute on function public.merchant_verify_payment(uuid,boolean) to authenticated;

-- =====================================================================
-- ORDER LISTINGS
-- =====================================================================
-- my_purchase_orders keeps its 20261228000001 signature and row shape,
-- with the new commerce fields added to each row.
create or replace function public.my_purchase_orders(p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); result jsonb;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  with f as (
    select o.id, o.sale_number, o.status, o.currency, o.total_amount, o.sale_at,
           o.payment_method, o.payment_status, o.fulfillment_status,
           o.subtotal_amount, o.shipping_amount, o.cod_fee_amount,
           o.delivery_method, o.checkout_group_id,
           m.business_name as store_name,
           (select i.invoice_number from public.invoices i
             where i.order_id = o.id and i.doc_type = 'invoice') as invoice_number,
           coalesce((select jsonb_agg(jsonb_build_object('description', i.description,
                        'quantity', i.quantity, 'unit_price', i.unit_price,
                        'line_total', i.line_total) order by i.line_no)
                     from public.sales_order_items i where i.order_id = o.id), '[]'::jsonb) as items
      from public.sales_orders o
      left join public.merchants m on m.id = o.merchant_id
     where o.customer_user_id = actor
  ), page as (
    select * from f order by sale_at desc, id desc
    limit greatest(1, least(coalesce(p_limit,20),100))
    offset greatest(0, coalesce(p_offset,0))
  )
  select jsonb_build_object('total_count', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by sale_at desc, id desc) from page), '[]'::jsonb))
  into result;
  return result;
end; $$;
revoke all on function public.my_purchase_orders(integer,integer) from public, anon, authenticated;
grant execute on function public.my_purchase_orders(integer,integer) to authenticated;

create or replace function public.my_commerce_orders(
  p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); result jsonb;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  with f as (
    select o.id, o.sale_number, o.status, o.source, o.currency, o.total_amount,
           o.sale_at, o.notes, o.checkout_group_id,
           o.payment_method, o.payment_status, o.fulfillment_status,
           o.subtotal_amount, o.shipping_amount, o.cod_fee_amount,
           o.discount_amount, o.tax_amount, o.delivery_method,
           o.shipping_address, m.business_name as store_name,
           case when o.payment_method = 'bank_transfer' then jsonb_build_object(
             'bank_name', m.bank_name, 'bank_iban', m.bank_iban,
             'bank_account_name', m.bank_account_name) end as bank_details,
           (select jsonb_build_object('carrier', s.carrier,
                      'tracking_number', s.tracking_number, 'status', s.status,
                      'shipped_at', s.shipped_at, 'delivered_at', s.delivered_at)
              from public.shipments s where s.order_id = o.id) as shipment,
           (select i.invoice_number from public.invoices i
             where i.order_id = o.id and i.doc_type = 'invoice') as invoice_number,
           coalesce((select jsonb_agg(jsonb_build_object(
                        'product_id', i.product_id, 'description', i.description,
                        'quantity', i.quantity, 'unit_price', i.unit_price,
                        'line_total', i.line_total) order by i.line_no)
                     from public.sales_order_items i where i.order_id = o.id),
                    '[]'::jsonb) as items
      from public.sales_orders o
      left join public.merchants m on m.id = o.merchant_id
     where o.customer_user_id = actor
  ), page as (
    select * from f order by sale_at desc, id desc
    limit greatest(1, least(coalesce(p_limit,20),100))
    offset greatest(0, coalesce(p_offset,0))
  )
  select jsonb_build_object('total_count', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by sale_at desc, id desc)
                        from page), '[]'::jsonb))
  into result;
  return result;
end; $$;
revoke all on function public.my_commerce_orders(integer,integer)
  from public, anon, authenticated;
grant execute on function public.my_commerce_orders(integer,integer) to authenticated;

create or replace function public.merchant_commerce_orders(
  p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); result jsonb;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  with f as (
    select o.id, o.sale_number, o.status, o.source, o.currency, o.total_amount,
           o.sale_at, o.notes, o.checkout_group_id, o.customer_user_id,
           o.payment_method, o.payment_status, o.fulfillment_status,
           o.subtotal_amount, o.shipping_amount, o.cod_fee_amount,
           o.discount_amount, o.tax_amount, o.delivery_method,
           o.shipping_address, o.commission_rate, o.commission_amount,
           o.merchant_net_amount,
           (select nullif(btrim(full_name), '') from public.profiles
             where id = o.customer_user_id) as customer_name,
           (select phone from public.profiles
             where id = o.customer_user_id) as customer_phone,
           (select jsonb_build_object('carrier', s.carrier,
                      'tracking_number', s.tracking_number, 'status', s.status,
                      'cod_amount', s.cod_amount, 'cod_collected', s.cod_collected,
                      'shipped_at', s.shipped_at, 'delivered_at', s.delivered_at,
                      'return_reason', s.return_reason)
              from public.shipments s where s.order_id = o.id) as shipment,
           (select i.invoice_number from public.invoices i
             where i.order_id = o.id and i.doc_type = 'invoice') as invoice_number,
           coalesce((select jsonb_agg(jsonb_build_object(
                        'product_id', i.product_id, 'description', i.description,
                        'quantity', i.quantity, 'unit_price', i.unit_price,
                        'line_total', i.line_total) order by i.line_no)
                     from public.sales_order_items i where i.order_id = o.id),
                    '[]'::jsonb) as items,
           (select jsonb_build_object('id', pay.id, 'status', pay.status,
                      'receipt_path', pay.receipt_path, 'amount', pay.amount)
              from public.payments pay
             where pay.order_id = o.id and pay.kind = 'payment'
               and pay.method = 'bank_transfer'
             order by pay.created_at desc limit 1) as bank_payment
      from public.sales_orders o
      join public.merchants m on m.id = o.merchant_id
     where m.user_id = actor and o.customer_user_id is not null
  ), page as (
    select * from f order by sale_at desc, id desc
    limit greatest(1, least(coalesce(p_limit,20),100))
    offset greatest(0, coalesce(p_offset,0))
  )
  select jsonb_build_object('total_count', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by sale_at desc, id desc)
                        from page), '[]'::jsonb))
  into result;
  return result;
end; $$;
revoke all on function public.merchant_commerce_orders(integer,integer)
  from public, anon, authenticated;
grant execute on function public.merchant_commerce_orders(integer,integer) to authenticated;

-- =====================================================================
-- ADMIN
-- =====================================================================
create or replace function public.admin_commerce_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); result jsonb;
begin
  if actor is null or not coalesce(private.is_platform_admin(), false) then
    raise exception 'غير مصرح' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'orders_by_payment_status', coalesce((
      select jsonb_object_agg(payment_status, c) from (
        select payment_status, count(*) as c from public.sales_orders
         where customer_user_id is not null group by payment_status) s), '{}'::jsonb),
    'orders_by_fulfillment_status', coalesce((
      select jsonb_object_agg(fulfillment_status, c) from (
        select fulfillment_status, count(*) as c from public.sales_orders
         where customer_user_id is not null group by fulfillment_status) s), '{}'::jsonb),
    'late_shipments', jsonb_build_object(
      'count', (select count(*) from public.sales_orders
                 where customer_user_id is not null and status = 'confirmed'
                   and fulfillment_status in ('unfulfilled','preparing')
                   and sale_at < now() - interval '3 days'),
      'rows', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', o.id, 'sale_number', o.sale_number,
                    'store_name', m.business_name, 'total_amount', o.total_amount,
                    'currency', o.currency, 'sale_at', o.sale_at,
                    'fulfillment_status', o.fulfillment_status)
                    order by o.sale_at)
                  from (select * from public.sales_orders
                         where customer_user_id is not null and status = 'confirmed'
                           and fulfillment_status in ('unfulfilled','preparing')
                           and sale_at < now() - interval '3 days'
                         order by sale_at limit 50) o
                  left join public.merchants m on m.id = o.merchant_id),
                '[]'::jsonb)),
    'cod_uncollected', jsonb_build_object(
      'count', (select count(*) from public.sales_orders
                 where payment_method = 'cod' and payment_status <> 'paid'
                   and status not in ('cancelled','rejected','refunded')),
      'by_currency', coalesce((select jsonb_agg(jsonb_build_object(
                    'currency', currency, 'count', c, 'amount', amount)
                    order by currency)
                  from (select currency, count(*) as c, sum(total_amount) as amount
                          from public.sales_orders
                         where payment_method = 'cod' and payment_status <> 'paid'
                           and status not in ('cancelled','rejected','refunded')
                         group by currency) s), '[]'::jsonb)),
    'ledger_totals', coalesce((select jsonb_agg(jsonb_build_object(
                    'currency', currency, 'entry_type', entry_type,
                    'count', c, 'amount', amount) order by currency, entry_type)
                  from (select currency, entry_type, count(*) as c,
                               sum(amount) as amount
                          from public.merchant_ledger
                         group by currency, entry_type) s), '[]'::jsonb),
    'price_flags', coalesce((select jsonb_agg(jsonb_build_object(
                    'product_id', p.id, 'name', p.name,
                    'store_name', m.business_name, 'price', p.price,
                    'currency', p.currency, 'reason', p.price_flag_reason)
                    order by p.price desc)
                  from (select * from public.products
                         where price_flag_reason is not null
                         order by price desc limit 50) p
                  left join public.merchants m on m.id = p.merchant_id),
                '[]'::jsonb),
    'gateway_enabled', coalesce((select (value #>> '{}')::boolean
                    from public.platform_settings where key = 'gateway_enabled'), false),
    'commission_rate', private.platform_commission_rate())
  into result;
  return result;
end; $$;
revoke all on function public.admin_commerce_overview() from public, anon, authenticated;
grant execute on function public.admin_commerce_overview() to authenticated;

create or replace function public.admin_set_platform_setting(p_key text, p_value jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not coalesce(private.is_platform_admin(), false) then
    raise exception 'غير مصرح' using errcode = '42501';
  end if;
  if p_key = 'commission_rate' then
    if p_value is null or jsonb_typeof(p_value) <> 'number'
       or (case when jsonb_typeof(p_value) = 'number'
                then (p_value #>> '{}')::numeric not between 0 and 100
                else true end) then
      raise exception 'نسبة العمولة يجب أن تكون بين ٠ و١٠٠' using errcode = '22023';
    end if;
  elsif p_key = 'gateway_enabled' then
    if p_value is null or jsonb_typeof(p_value) <> 'boolean' then
      raise exception 'قيمة إعداد البوابة غير صالحة' using errcode = '22023';
    end if;
  else
    raise exception 'إعداد غير معروف' using errcode = '22023';
  end if;
  insert into public.platform_settings(key, value, updated_at)
  values (p_key, p_value, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return jsonb_build_object('key', p_key, 'value', p_value);
end; $$;
revoke all on function public.admin_set_platform_setting(text,jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_set_platform_setting(text,jsonb) to authenticated;

-- =====================================================================
-- PHASE 3 (dormant): gateway webhook support. service_role ONLY -- the
-- payment-webhook edge function inserts the raw event into payment_events
-- (duplicate (provider, reference) -> 409) and then calls
-- apply_gateway_payment with the service key. No gateway is linked until
-- official registration; checkout_create still rejects 'gateway'.
-- =====================================================================
grant usage on schema private to service_role;

create or replace function private.record_payment_event(
  p_provider text, p_event_type text, p_reference text, p_order_id uuid,
  p_amount numeric, p_currency text, p_status text,
  p_signature_valid boolean, p_payload jsonb default '{}'::jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare event_id bigint;
begin
  insert into public.payment_events(provider, event_type, reference, order_id,
      amount, currency, status, signature_valid, payload)
  values (p_provider, p_event_type, p_reference, p_order_id, p_amount,
      p_currency, p_status, p_signature_valid, coalesce(p_payload, '{}'::jsonb))
  on conflict (provider, reference) where reference is not null do nothing
  returning id into event_id;
  if event_id is null then
    select id into event_id from public.payment_events
     where provider = p_provider and reference = p_reference;
  end if;
  return event_id;
end; $$;
revoke all on function private.record_payment_event(text,text,text,uuid,numeric,text,text,boolean,jsonb)
  from public, anon, authenticated;
grant execute on function private.record_payment_event(text,text,text,uuid,numeric,text,text,boolean,jsonb)
  to service_role;

create or replace function public.apply_gateway_payment(
  p_provider text, p_reference text, p_order_id uuid,
  p_amount numeric, p_currency text, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.sales_orders;
  existing public.payments;
  pay_id uuid;
  merchant_user uuid;
  audit_actor uuid;
begin
  if nullif(btrim(coalesce(p_provider, '')), '') is null
     or nullif(btrim(coalesce(p_reference, '')), '') is null
     or p_order_id is null or p_amount is null or p_amount < 0
     or coalesce(p_currency, '') !~ '^[A-Z]{3}$'
     or p_status is null
     or p_status not in ('paid','refunded','failed','pending') then
    raise exception 'بيانات إشعار الدفع غير صالحة' using errcode = '22023';
  end if;
  -- Idempotent on the provider reference.
  select * into existing from public.payments
   where provider = p_provider and provider_reference = p_reference;
  if found then
    update public.payment_events set processed = true
     where provider = p_provider and reference = p_reference;
    return jsonb_build_object('payment_id', existing.id,
      'order_id', existing.order_id, 'status', existing.status,
      'replayed', true);
  end if;
  select * into o from public.sales_orders where id = p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = '42501'; end if;
  if p_currency <> o.currency then
    raise exception 'عملة إشعار الدفع لا تطابق الطلب' using errcode = '22023';
  end if;
  if p_status = 'paid' and p_amount <> o.total_amount then
    raise exception 'مبلغ إشعار الدفع لا يطابق إجمالي الطلب' using errcode = '22023';
  end if;
  if p_status = 'refunded' and (p_amount <= 0 or p_amount > o.total_amount) then
    raise exception 'مبلغ الاسترداد غير صالح' using errcode = '22023';
  end if;

  insert into public.payments(order_id, kind, method, provider,
      provider_reference, amount, currency, status, idempotency_key)
  values (o.id,
      case when p_status = 'refunded' then 'refund' else 'payment' end,
      'gateway', p_provider, p_reference, p_amount, p_currency,
      case p_status when 'paid' then 'paid' when 'refunded' then 'refunded'
                    when 'failed' then 'failed' else 'pending' end,
      'gateway:' || p_provider || ':' || p_reference)
  returning id into pay_id;

  select user_id into merchant_user from public.merchants where id = o.merchant_id;
  audit_actor := coalesce(o.customer_user_id, merchant_user, o.created_by);

  if p_status = 'paid' then
    update public.sales_orders
       set payment_method = 'gateway', payment_status = 'paid', updated_at = now()
     where id = o.id;
    if audit_actor is not null then
      insert into public.sales_order_audit_log(order_id, actor_user_id, action,
          old_status, new_status, details)
      values (o.id, audit_actor, 'paid', o.status, o.status,
        jsonb_build_object('method', 'gateway', 'provider', p_provider,
          'reference', p_reference, 'amount', p_amount, 'currency', p_currency));
    end if;
    perform private.record_paid_ledger(o.id, false);
    perform private.issue_invoice(o.id, merchant_user);
  elsif p_status = 'refunded' then
    update public.sales_orders
       set payment_status = case when p_amount >= o.total_amount
                                 then 'refunded' else 'partially_refunded' end,
           updated_at = now()
     where id = o.id;
    if audit_actor is not null then
      insert into public.sales_order_audit_log(order_id, actor_user_id, action,
          old_status, new_status, details)
      values (o.id, audit_actor, 'refunded', o.status, o.status,
        jsonb_build_object('method', 'gateway', 'provider', p_provider,
          'reference', p_reference, 'amount', p_amount, 'currency', p_currency));
    end if;
    if exists (select 1 from public.merchant_ledger
                where order_id = o.id and entry_type = 'sale') then
      insert into public.merchant_ledger(merchant_id, order_id, entry_type,
          amount, currency, note)
      values (o.merchant_id, o.id, 'adjustment', -p_amount, o.currency,
          'استرداد بوابة طلب #' || o.sale_number)
      on conflict (order_id, entry_type) where order_id is not null do nothing;
    end if;
    perform private.credit_note_for(o.id, merchant_user);
  elsif p_status = 'failed' and o.payment_status <> 'paid' then
    update public.sales_orders
       set payment_status = 'failed', updated_at = now() where id = o.id;
  end if;

  update public.payment_events set processed = true
   where provider = p_provider and reference = p_reference;

  if p_status in ('paid','refunded') then
    if merchant_user is not null then
      begin
        insert into public.merchant_notifications(merchant_user_id, kind, title, body, ref_order_id)
        values (merchant_user, 'order_update',
          case when p_status = 'paid' then 'تم دفع الطلب #' else 'تم استرداد الطلب #' end
            || o.sale_number,
          p_amount || ' ' || p_currency || ' عبر بوابة الدفع.', o.id);
      exception when others then null;
      end;
    end if;
    if o.customer_user_id is not null then
      begin
        insert into public.merchant_notifications(merchant_user_id, kind, title, body, ref_order_id)
        values (o.customer_user_id, 'order_update',
          case when p_status = 'paid' then 'تم تأكيد دفع طلبك #' else 'تم استرداد طلبك #' end
            || o.sale_number,
          p_amount || ' ' || p_currency || '.', o.id);
      exception when others then null;
      end;
    end if;
  end if;

  return jsonb_build_object('payment_id', pay_id, 'order_id', o.id,
    'status', p_status, 'replayed', false);
end; $$;
revoke all on function public.apply_gateway_payment(text,text,uuid,numeric,text,text)
  from public, anon, authenticated;
grant execute on function public.apply_gateway_payment(text,text,uuid,numeric,text,text)
  to service_role;
