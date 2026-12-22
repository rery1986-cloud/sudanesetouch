-- Normalized sales order layer. Additive and intentionally not applied in this task.
create sequence if not exists public.sales_order_number_seq start 100000;

create table if not exists public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  sale_number bigint not null unique default nextval('public.sales_order_number_seq'),
  idempotency_key text not null unique,
  sale_type text not null check (sale_type in ('product','service')),
  source text not null default 'manual' check (source in ('whatsapp','manual','future_checkout')),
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
alter table public.sales_payment_transactions add column if not exists order_id uuid references public.sales_orders(id) on delete restrict;
alter table public.sales_shipments add column if not exists order_id uuid references public.sales_orders(id) on delete restrict;
revoke all on public.sales_orders, public.sales_order_items, public.sales_order_audit_log from anon;
grant select, insert, update on public.sales_orders, public.sales_order_items to authenticated;
grant select on public.sales_order_audit_log to authenticated;

create policy sales_orders_admin_all on public.sales_orders for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
create policy sales_orders_owner_select on public.sales_orders for select to authenticated using (
  (merchant_id is not null and exists (select 1 from public.merchants m where m.id = sales_orders.merchant_id and m.user_id = auth.uid()))
  or (provider_id is not null and exists (select 1 from public.service_providers p where p.id = sales_orders.provider_id and p.user_id = auth.uid()))
);
create policy sales_order_audit_admin_select on public.sales_order_audit_log for select to authenticated using (private.is_platform_admin());
create policy sales_order_items_admin_all on public.sales_order_items for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
create policy sales_order_items_owner_select on public.sales_order_items for select to authenticated using (exists (select 1 from public.sales_orders o where o.id = sales_order_items.order_id and ((o.merchant_id is not null and exists (select 1 from public.merchants m where m.id = o.merchant_id and m.user_id = auth.uid())) or (o.provider_id is not null and exists (select 1 from public.service_providers p where p.id = o.provider_id and p.user_id = auth.uid())))));

create or replace function public.record_sales_order(
  p_idempotency_key text,
  p_sale_type text,
  p_source text,
  p_status text,
  p_merchant_id uuid,
  p_provider_id uuid,
  p_booking_id uuid,
  p_customer_id uuid,
  p_currency text,
  p_sale_at timestamptz,
  p_notes text,
  p_items jsonb
) returns jsonb
language plpgsql security invoker set search_path = public
as $$
declare v_order public.sales_orders; v_item jsonb; v_line int := 0; v_total numeric(12,2) := 0; v_product uuid; v_offer uuid; v_qty int; v_price numeric(12,2); v_desc text; v_item_currency text;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if coalesce(p_source,'manual') <> 'manual' then raise exception 'manual capture only'; end if;
  if nullif(trim(p_idempotency_key), '') is null then raise exception 'idempotency key required'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'at least one sale item is required'; end if;
  select * into v_order from public.sales_orders where idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('id', v_order.id, 'sale_number', v_order.sale_number, 'total_amount', v_order.total_amount, 'replayed', true); end if;
  if p_sale_type = 'product' then
    if p_merchant_id is null or not exists (select 1 from public.merchants m where m.id = p_merchant_id and m.user_id = auth.uid()) then raise exception 'merchant ownership check failed'; end if;
  elsif p_sale_type = 'service' then
    if p_provider_id is null or not exists (select 1 from public.service_providers p where p.id = p_provider_id and p.user_id = auth.uid()) then raise exception 'provider ownership check failed'; end if;
  else raise exception 'invalid sale type'; end if;
  insert into public.sales_orders(idempotency_key,sale_type,source,status,merchant_id,provider_id,booking_id,customer_id,currency,sale_at,notes,created_by)
  values (p_idempotency_key,p_sale_type,coalesce(p_source,'manual'),coalesce(p_status,'recorded'),p_merchant_id,p_provider_id,p_booking_id,p_customer_id,coalesce(p_currency,'SAR'),coalesce(p_sale_at,now()),p_notes,auth.uid()) returning * into v_order;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_line := v_line + 1; v_product := nullif(v_item->>'product_id','')::uuid; v_offer := nullif(v_item->>'offer_id','')::uuid; v_qty := greatest(1, (v_item->>'quantity')::int); v_price := (v_item->>'unit_price')::numeric; v_desc := nullif(trim(v_item->>'description'),''); v_item_currency := coalesce(nullif(v_item->>'currency',''),p_currency,'SAR');
    if p_sale_type = 'product' and (v_product is null or v_offer is not null or not exists (select 1 from public.products x where x.id=v_product and x.merchant_id=p_merchant_id)) then raise exception 'product link or ownership check failed'; end if;
    if p_sale_type = 'service' and (v_offer is null or v_product is not null or not exists (select 1 from public.service_offers x where x.id=v_offer and x.provider_id=p_provider_id)) then raise exception 'service link or ownership check failed'; end if;
    if v_price is null or v_price < 0 then raise exception 'invalid unit price'; end if;
    insert into public.sales_order_items(order_id,line_no,product_id,offer_id,description,quantity,unit_price,currency) values (v_order.id,v_line,v_product,v_offer,coalesce(v_desc,case when v_product is not null then 'منتج' else 'خدمة' end),v_qty,v_price,v_item_currency);
    v_total := v_total + (v_qty * v_price);
  end loop;
  update public.sales_orders set total_amount=v_total, updated_at=now() where id=v_order.id;
  insert into public.sales_order_audit_log(order_id,actor_user_id,action,new_status,details) values (v_order.id,auth.uid(),'created',v_order.status,jsonb_build_object('sale_number',v_order.sale_number,'items_count',v_line,'total_amount',v_total));
  return jsonb_build_object('id',v_order.id,'sale_number',v_order.sale_number,'total_amount',v_total,'replayed',false);
end;
$$;
revoke all on function public.record_sales_order(text,text,text,text,uuid,uuid,uuid,uuid,text,timestamptz,text,jsonb) from public, anon;
grant execute on function public.record_sales_order(text,text,text,text,uuid,uuid,uuid,uuid,text,timestamptz,text,jsonb) to authenticated;

create or replace function public.admin_sales_dashboard_v2(p_from timestamptz default null, p_to timestamptz default null, p_limit integer default 1000, p_offset integer default 0)
returns jsonb language plpgsql security definer set search_path=public as $$
declare result jsonb;
begin
  if not private.is_platform_admin() then raise exception 'not authorized'; end if;
  with f as (select * from public.sales_orders o where (p_from is null or o.sale_at>=p_from) and (p_to is null or o.sale_at<p_to)), by_currency as (select currency, count(*) filter(where status in('confirmed','completed')) operations, coalesce(sum(total_amount) filter(where status in('confirmed','completed')),0) gross_sales from f group by currency), rows as (select coalesce(jsonb_agg(to_jsonb(x) order by x.sale_at desc),'[]'::jsonb) data from (select o.id,o.sale_number,o.sale_type,o.source,o.status,o.merchant_id,o.provider_id,o.booking_id,o.currency,o.total_amount,o.sale_at,(select count(*) from public.sales_order_items i where i.order_id=o.id) items_count from f o order by o.sale_at desc limit greatest(1,least(coalesce(p_limit,1000),5000)) offset greatest(0,coalesce(p_offset,0))) x)
  select jsonb_build_object('by_currency',coalesce((select jsonb_agg(to_jsonb(by_currency)) from by_currency),'[]'::jsonb),'rows',(select data from rows),'total_count',(select count(*) from f)) into result;
  return result;
end; $$;
revoke all on function public.admin_sales_dashboard_v2(timestamptz,timestamptz,integer,integer) from public, anon;
grant execute on function public.admin_sales_dashboard_v2(timestamptz,timestamptz,integer,integer) to authenticated;
