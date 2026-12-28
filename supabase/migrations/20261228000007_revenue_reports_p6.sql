-- Sudanese Touch completion P6 (2026-12-28) — REVIEWED, NOT applied to production.
-- Applied to TEST project fdizivsvvvszvaqswfpj only; production application
-- requires رؤي's explicit approval.
--
-- Revenue/settlements ledger at 0% + scheduled in-platform reports + CSV
-- export source. Honest limits, by design:
--   * Commission stays 0%: every settlement snapshots commission_rate = 0
--     (enforced by CHECK) until رؤي decides a rate. No business-model change.
--   * A confirmed/completed order is merchant attestation («إقرار/تسجيل لا
--     تحصيل»): balances and settlements RECORD amounts, they never collect
--     or move money. There is NO payment execution anywhere in this file;
--     'paid_manual' only records that the admin paid the merchant outside
--     the platform, with a mandatory manual reference.
--   * WhatsApp contact is not a sale and is never counted here; only
--     sales_orders in status confirmed/completed count toward balances.
--   * Reports are stored in-platform only (report_runs). No email, no
--     WhatsApp, no paid service. private.generate_due_reports() is
--     cron-ready; scheduling it (pg_cron) is a separate approved step and
--     is NOT created by this migration.
--   * Totals are always separated by currency; amounts in different
--     currencies are never summed together (no in-platform conversion).
--
-- All tables RLS-on with no direct anon/authenticated grants; access is
-- RPC-only, super-admin only (money + reports), server-side checked.
-- No contact data anywhere; women-privacy untouched (no provider listing).

begin;

-- ------------------------------------------------------------ settlements
create table if not exists public.merchant_settlements (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete restrict,
  currency text not null check (currency ~ '^[A-Z]{3,8}$'),
  period_start timestamptz not null,
  period_end timestamptz not null,
  orders_count integer not null default 0 check (orders_count >= 0),
  gross_amount numeric(14,2) not null default 0 check (gross_amount >= 0),
  -- Snapshot at creation. P6 pins it to 0 (commission decision pending);
  -- raising it later needs its own approved migration + رؤي's rate decision.
  commission_rate_snapshot numeric(5,2) not null default 0
    check (commission_rate_snapshot = 0),
  commission_amount numeric(14,2) not null default 0 check (commission_amount = 0),
  net_amount numeric(14,2) not null default 0 check (net_amount >= 0),
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'paid_manual', 'cancelled')),
  note text,
  paid_manual_reference text,
  created_by uuid,
  approved_by uuid,
  approved_at timestamptz,
  paid_manual_by uuid,
  paid_manual_at timestamptz,
  cancelled_by uuid,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_end > period_start),
  check (net_amount = gross_amount - commission_amount),
  check (status <> 'paid_manual'
         or nullif(btrim(coalesce(paid_manual_reference, '')), '') is not null)
);
create unique index if not exists merchant_settlements_period_uq
  on public.merchant_settlements (merchant_id, currency, period_start, period_end)
  where status <> 'cancelled';
create index if not exists merchant_settlements_merchant_idx
  on public.merchant_settlements (merchant_id, currency, created_at desc);
alter table public.merchant_settlements enable row level security;
revoke all on table public.merchant_settlements from public, anon, authenticated;

-- Orders included in a settlement. unique(order_id) is the hard backstop
-- against settling the same order twice; cancelling a settlement releases
-- its items (the audit row keeps the released order ids).
create table if not exists public.merchant_settlement_items (
  settlement_id uuid not null references public.merchant_settlements(id) on delete restrict,
  order_id uuid not null unique references public.sales_orders(id) on delete restrict,
  amount numeric(14,2) not null check (amount >= 0),
  currency text not null,
  created_at timestamptz not null default now(),
  primary key (settlement_id, order_id)
);
alter table public.merchant_settlement_items enable row level security;
revoke all on table public.merchant_settlement_items from public, anon, authenticated;

create table if not exists public.merchant_settlement_audit (
  id bigint generated always as identity primary key,
  settlement_id uuid not null references public.merchant_settlements(id) on delete restrict,
  actor_user_id uuid,
  action text not null check (action in ('created', 'approved', 'paid_manual', 'cancelled')),
  from_status text,
  to_status text not null,
  note text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists merchant_settlement_audit_idx
  on public.merchant_settlement_audit (settlement_id, created_at);
alter table public.merchant_settlement_audit enable row level security;
revoke all on table public.merchant_settlement_audit from public, anon, authenticated;

-- Merchant balances per merchant+currency from confirmed/completed orders
-- only (merchant attestation, «إقرار/تسجيل لا تحصيل»). Settlement sums are
-- for settlements fully inside the requested period (all, if unbounded).
create or replace function public.admin_merchant_balances(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_from timestamptz := coalesce(p_from, '-infinity'::timestamptz);
  v_to timestamptz := coalesce(p_to, 'infinity'::timestamptz);
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_from is not null and p_to is not null and p_to <= p_from then
    raise exception 'period end must be after period start';
  end if;
  return jsonb_build_object(
    'honesty', 'إقرار/تسجيل لا تحصيل: المبالغ من طلبات أكّدها التجار، وليست أموالاً محصّلة أو محوّلة عبر المنصة. العمولة 0٪.',
    'commission_rate', 0,
    'rows', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.store_name, x.currency)
        from (
          select k.merchant_id,
                 coalesce(m.business_name, m.display_name, 'متجر') as store_name,
                 k.currency,
                 coalesce(o.orders_count, 0) as orders_count,
                 coalesce(o.gross_amount, 0) as gross_amount,
                 0 as commission_rate_snapshot,
                 0 as commission_amount,
                 coalesce(o.gross_amount, 0) as net_amount,
                 coalesce(s.draft_amount, 0) as draft_amount,
                 coalesce(s.approved_amount, 0) as approved_amount,
                 coalesce(s.paid_manual_amount, 0) as paid_manual_amount,
                 coalesce(o.gross_amount, 0)
                   - coalesce(s.approved_amount, 0)
                   - coalesce(s.paid_manual_amount, 0) as outstanding_amount
            from (
              select merchant_id, currency from public.sales_orders
               where merchant_id is not null
                 and status in ('confirmed', 'completed')
                 and sale_at >= v_from and sale_at < v_to
              union
              select merchant_id, currency from public.merchant_settlements
               where status <> 'cancelled'
                 and period_start >= v_from and period_end <= v_to
            ) k
            join public.merchants m on m.id = k.merchant_id
            left join (
              select merchant_id, currency, count(*) as orders_count,
                     sum(total_amount) as gross_amount
                from public.sales_orders
               where merchant_id is not null
                 and status in ('confirmed', 'completed')
                 and sale_at >= v_from and sale_at < v_to
               group by merchant_id, currency
            ) o on o.merchant_id = k.merchant_id and o.currency = k.currency
            left join (
              select merchant_id, currency,
                     sum(net_amount) filter (where status = 'draft') as draft_amount,
                     sum(net_amount) filter (where status = 'approved') as approved_amount,
                     sum(net_amount) filter (where status = 'paid_manual') as paid_manual_amount
                from public.merchant_settlements
               where status <> 'cancelled'
                 and period_start >= v_from and period_end <= v_to
               group by merchant_id, currency
            ) s on s.merchant_id = k.merchant_id and s.currency = k.currency
        ) x
    ), '[]'::jsonb));
end;
$function$;
revoke all on function public.admin_merchant_balances(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_merchant_balances(timestamptz, timestamptz) to authenticated;

-- Create a draft settlement from eligible, not-yet-settled orders.
create or replace function public.admin_create_settlement(
  p_merchant_id uuid,
  p_currency text,
  p_period_start timestamptz,
  p_period_end timestamptz,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_currency text := upper(btrim(coalesce(p_currency, '')));
  v_id uuid;
  v_count integer;
  v_gross numeric;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_merchant_id is null
     or not exists (select 1 from public.merchants where id = p_merchant_id) then
    raise exception 'store not found';
  end if;
  if v_currency !~ '^[A-Z]{3,8}$' then
    raise exception 'invalid currency';
  end if;
  if p_period_start is null or p_period_end is null
     or p_period_end <= p_period_start then
    raise exception 'period end must be after period start';
  end if;
  if exists (
    select 1 from public.merchant_settlements
     where merchant_id = p_merchant_id and currency = v_currency
       and status <> 'cancelled'
       and period_start < p_period_end and period_end > p_period_start
  ) then
    raise exception 'overlapping settlement exists for this store and currency';
  end if;

  -- Lock eligible orders so a concurrent settlement cannot take them too.
  perform o.id
    from public.sales_orders o
   where o.merchant_id = p_merchant_id and o.currency = v_currency
     and o.status in ('confirmed', 'completed')
     and o.sale_at >= p_period_start and o.sale_at < p_period_end
     and not exists (select 1 from public.merchant_settlement_items i
                      where i.order_id = o.id)
   order by o.id
   for update;

  select count(*), coalesce(sum(o.total_amount), 0) into v_count, v_gross
    from public.sales_orders o
   where o.merchant_id = p_merchant_id and o.currency = v_currency
     and o.status in ('confirmed', 'completed')
     and o.sale_at >= p_period_start and o.sale_at < p_period_end
     and not exists (select 1 from public.merchant_settlement_items i
                      where i.order_id = o.id);
  if v_count = 0 then
    raise exception 'no unsettled confirmed orders in this period';
  end if;

  insert into public.merchant_settlements
    (merchant_id, currency, period_start, period_end, orders_count,
     gross_amount, commission_rate_snapshot, commission_amount, net_amount,
     note, created_by)
  values (p_merchant_id, v_currency, p_period_start, p_period_end, v_count,
          v_gross, 0, 0, v_gross,
          nullif(btrim(coalesce(p_note, '')), ''), v_actor)
  returning id into v_id;

  insert into public.merchant_settlement_items (settlement_id, order_id, amount, currency)
  select v_id, o.id, o.total_amount, o.currency
    from public.sales_orders o
   where o.merchant_id = p_merchant_id and o.currency = v_currency
     and o.status in ('confirmed', 'completed')
     and o.sale_at >= p_period_start and o.sale_at < p_period_end
     and not exists (select 1 from public.merchant_settlement_items i
                      where i.order_id = o.id);

  insert into public.merchant_settlement_audit
    (settlement_id, actor_user_id, action, from_status, to_status, note, details)
  values (v_id, v_actor, 'created', null, 'draft',
          nullif(btrim(coalesce(p_note, '')), ''),
          jsonb_build_object('orders_count', v_count, 'gross_amount', v_gross,
                             'commission_rate_snapshot', 0,
                             'honesty', 'إقرار/تسجيل لا تحصيل'));

  return jsonb_build_object('id', v_id, 'status', 'draft',
    'orders_count', v_count, 'gross_amount', v_gross,
    'commission_rate_snapshot', 0, 'commission_amount', 0,
    'net_amount', v_gross, 'currency', v_currency,
    'honesty', 'مسودة تسوية مسجّلة فقط — لا تحصيل ولا تحويل مال عبر المنصة.');
end;
$function$;
revoke all on function public.admin_create_settlement(uuid, text, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.admin_create_settlement(uuid, text, timestamptz, timestamptz, text) to authenticated;

create or replace function public.admin_list_settlements(
  p_status text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status is not null
     and p_status not in ('draft', 'approved', 'paid_manual', 'cancelled') then
    raise exception 'invalid settlement status';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x))
      from (
        select s.id, s.merchant_id,
               coalesce(m.business_name, m.display_name, 'متجر') as store_name,
               s.currency, s.period_start, s.period_end, s.orders_count,
               s.gross_amount, s.commission_rate_snapshot,
               s.commission_amount, s.net_amount, s.status, s.note,
               s.paid_manual_reference, s.approved_at, s.paid_manual_at,
               s.cancelled_at, s.created_at, s.updated_at,
               (select count(*) from public.merchant_settlement_items i
                 where i.settlement_id = s.id) as items_count,
               (select count(*) from public.merchant_settlement_audit a
                 where a.settlement_id = s.id) as audit_count
          from public.merchant_settlements s
          join public.merchants m on m.id = s.merchant_id
         where p_status is null or s.status = p_status
         order by s.created_at desc
         limit 500
      ) x
  ), '[]'::jsonb);
end;
$function$;
revoke all on function public.admin_list_settlements(text) from public, anon;
grant execute on function public.admin_list_settlements(text) to authenticated;

-- draft -> approved -> paid_manual (manual reference mandatory; records an
-- off-platform payment, executes nothing) | draft/approved -> cancelled.
create or replace function public.admin_set_settlement_status(
  p_id uuid,
  p_status text,
  p_note text default null,
  p_paid_manual_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_s public.merchant_settlements%rowtype;
  v_released jsonb;
  v_from_status text;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status not in ('approved', 'paid_manual', 'cancelled') then
    raise exception 'invalid settlement status';
  end if;
  select * into v_s from public.merchant_settlements where id = p_id for update;
  if not found then raise exception 'settlement not found'; end if;
  v_from_status := v_s.status;

  if p_status = 'approved' and v_s.status <> 'draft' then
    raise exception 'only a draft settlement can be approved';
  end if;
  if p_status = 'paid_manual' and v_s.status <> 'approved' then
    raise exception 'only an approved settlement can be recorded as paid manually';
  end if;
  if p_status = 'paid_manual'
     and nullif(btrim(coalesce(p_paid_manual_reference, '')), '') is null then
    raise exception 'manual payment reference is required (تسجيل دفع يدوي خارج المنصة، لا تنفيذ دفع)';
  end if;
  if p_status = 'cancelled' and v_s.status not in ('draft', 'approved') then
    raise exception 'only a draft or approved settlement can be cancelled';
  end if;

  if p_status = 'cancelled' then
    select coalesce(jsonb_agg(order_id), '[]'::jsonb) into v_released
      from public.merchant_settlement_items where settlement_id = p_id;
    delete from public.merchant_settlement_items where settlement_id = p_id;
  end if;

  update public.merchant_settlements
     set status = p_status,
         note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), note),
         paid_manual_reference = case when p_status = 'paid_manual'
           then btrim(p_paid_manual_reference) else paid_manual_reference end,
         approved_by = case when p_status = 'approved' then v_actor else approved_by end,
         approved_at = case when p_status = 'approved' then now() else approved_at end,
         paid_manual_by = case when p_status = 'paid_manual' then v_actor else paid_manual_by end,
         paid_manual_at = case when p_status = 'paid_manual' then now() else paid_manual_at end,
         cancelled_by = case when p_status = 'cancelled' then v_actor else cancelled_by end,
         cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end,
         updated_at = now()
   where id = p_id
  returning * into v_s;

  insert into public.merchant_settlement_audit
    (settlement_id, actor_user_id, action, from_status, to_status, note, details)
  values (p_id, v_actor, p_status,
          v_from_status,
          p_status, nullif(btrim(coalesce(p_note, '')), ''),
          jsonb_build_object(
            'paid_manual_reference', v_s.paid_manual_reference,
            'released_order_ids', coalesce(v_released, '[]'::jsonb),
            'honesty', 'إقرار/تسجيل لا تحصيل — لا تنفيذ دفع عبر المنصة'));

  return jsonb_build_object('id', v_s.id, 'status', v_s.status,
    'net_amount', v_s.net_amount, 'currency', v_s.currency,
    'paid_manual_reference', v_s.paid_manual_reference,
    'honesty', case when p_status = 'paid_manual'
      then 'سُجّل دفع يدوي خارج المنصة بالمرجع المذكور — المنصة لم تنفّذ أي دفع.'
      else 'تسجيل إداري فقط — لا تحصيل ولا تحويل مال عبر المنصة.' end);
end;
$function$;
revoke all on function public.admin_set_settlement_status(uuid, text, text, text) from public, anon;
grant execute on function public.admin_set_settlement_status(uuid, text, text, text) to authenticated;

create or replace function public.admin_settlement_audit(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x))
      from (
        select a.id, a.action, a.from_status, a.to_status, a.note,
               a.details, a.created_at, p.full_name as actor_name
          from public.merchant_settlement_audit a
          left join public.profiles p on p.id = a.actor_user_id
         where a.settlement_id = p_id
         order by a.created_at, a.id
      ) x
  ), '[]'::jsonb);
end;
$function$;
revoke all on function public.admin_settlement_audit(uuid) from public, anon;
grant execute on function public.admin_settlement_audit(uuid) to authenticated;

-- ------------------------------------------------------------ reports
create table if not exists public.report_definitions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  cadence text not null check (cadence in ('daily', 'weekly')),
  report_type text not null default 'sales_summary'
    check (report_type in ('sales_summary')),
  -- {store_id?, currency?, status?} — validated in the upsert RPC.
  filters jsonb not null default '{}'::jsonb
    check (jsonb_typeof(filters) = 'object'),
  is_active boolean not null default true,
  next_run_at timestamptz,
  last_run_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.report_definitions enable row level security;
revoke all on table public.report_definitions from public, anon, authenticated;

create table if not exists public.report_runs (
  id uuid primary key default gen_random_uuid(),
  definition_id uuid references public.report_definitions(id) on delete set null,
  report_type text not null default 'sales_summary',
  period_start timestamptz not null,
  period_end timestamptz not null,
  status text not null default 'generated'
    check (status in ('generated', 'failed')),
  trigger_source text not null default 'manual'
    check (trigger_source in ('manual', 'cron')),
  summary jsonb not null default '{}'::jsonb,
  error_message text,
  generated_by uuid,
  generated_at timestamptz not null default now(),
  check (period_end > period_start)
);
create index if not exists report_runs_generated_idx
  on public.report_runs (generated_at desc);
alter table public.report_runs enable row level security;
revoke all on table public.report_runs from public, anon, authenticated;

-- Shared summary core. Totals separated by currency, never summed across.
-- p_status null = all statuses; the UI defaults to confirmed.
create or replace function private.sales_summary(
  p_from timestamptz,
  p_to timestamptz,
  p_store_id uuid,
  p_currency text,
  p_status text
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_currency text := nullif(upper(btrim(coalesce(p_currency, ''))), '');
begin
  return jsonb_build_object(
    'honesty', 'إقرار/تسجيل لا تحصيل: «مؤكد» إقرار تاجر، وتواصل واتساب ليس بيعاً. الإجماليات منفصلة بكل عملة ولا تُجمع عبر العملات.',
    'period_start', p_from,
    'period_end', p_to,
    'filters', jsonb_build_object('store_id', p_store_id,
                                  'currency', v_currency,
                                  'status', p_status),
    'totals_by_currency', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.currency)
        from (
          select o.currency,
                 count(*) as orders_count,
                 sum(o.total_amount) as gross_amount,
                 sum(coalesce(o.commission_amount, 0)) as commission_amount,
                 sum(coalesce(o.merchant_net_amount,
                              o.total_amount - coalesce(o.commission_amount, 0)))
                   as net_amount,
                 (select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb)
                    from (select o2.status, count(*) as n
                            from public.sales_orders o2
                           where o2.currency = o.currency
                             and o2.sale_at >= p_from and o2.sale_at < p_to
                             and (p_store_id is null or o2.merchant_id = p_store_id)
                             and (p_status is null or o2.status = p_status)
                           group by o2.status) s) as by_status
            from public.sales_orders o
           where o.sale_at >= p_from and o.sale_at < p_to
             and (p_store_id is null or o.merchant_id = p_store_id)
             and (v_currency is null or o.currency = v_currency)
             and (p_status is null or o.status = p_status)
           group by o.currency
        ) t
    ), '[]'::jsonb));
end;
$function$;
revoke all on function private.sales_summary(timestamptz, timestamptz, uuid, text, text)
  from public, anon, authenticated;

-- CSV export source: filtered rows + accurate totals separated by currency.
create or replace function public.admin_sales_export(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_store_id uuid default null,
  p_currency text default null,
  p_status text default null,
  p_limit integer default 5000
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_from timestamptz := coalesce(p_from, now() - interval '30 days');
  v_to timestamptz := coalesce(p_to, now());
  v_limit integer := least(greatest(coalesce(p_limit, 5000), 1), 5000);
  v_total integer;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_to <= v_from then
    raise exception 'period end must be after period start';
  end if;
  if p_status is not null and p_status not in
     ('recorded', 'pending_confirmation', 'confirmed', 'completed',
      'cancelled', 'refunded') then
    raise exception 'invalid order status filter';
  end if;
  if nullif(btrim(coalesce(p_currency, '')), '') is not null
     and upper(btrim(p_currency)) !~ '^[A-Z]{3,8}$' then
    raise exception 'invalid currency';
  end if;

  select count(*) into v_total
    from public.sales_orders o
   where o.sale_at >= v_from and o.sale_at < v_to
     and (p_store_id is null or o.merchant_id = p_store_id)
     and (nullif(btrim(coalesce(p_currency, '')), '') is null
          or o.currency = upper(btrim(p_currency)))
     and (p_status is null or o.status = p_status);

  return jsonb_build_object(
    'summary', private.sales_summary(v_from, v_to, p_store_id, p_currency, p_status),
    'row_count', v_total,
    'returned_count', least(v_total, v_limit),
    'truncated', v_total > v_limit,
    'rows', coalesce((
      select jsonb_agg(to_jsonb(x))
        from (
          select o.sale_number, o.sale_at, o.merchant_id,
                 coalesce(m.business_name, m.display_name) as store_name,
                 o.status, o.payment_status, o.payment_method,
                 o.currency, o.total_amount,
                 coalesce(o.commission_rate, 0) as commission_rate_snapshot,
                 coalesce(o.commission_amount, 0) as commission_amount,
                 coalesce(o.merchant_net_amount,
                          o.total_amount - coalesce(o.commission_amount, 0))
                   as merchant_net_amount
            from public.sales_orders o
            left join public.merchants m on m.id = o.merchant_id
           where o.sale_at >= v_from and o.sale_at < v_to
             and (p_store_id is null or o.merchant_id = p_store_id)
             and (nullif(btrim(coalesce(p_currency, '')), '') is null
                  or o.currency = upper(btrim(p_currency)))
             and (p_status is null or o.status = p_status)
           order by o.sale_at, o.sale_number
           limit v_limit
        ) x
    ), '[]'::jsonb));
end;
$function$;
revoke all on function public.admin_sales_export(timestamptz, timestamptz, uuid, text, text, integer) from public, anon;
grant execute on function public.admin_sales_export(timestamptz, timestamptz, uuid, text, text, integer) to authenticated;

create or replace function public.admin_upsert_report_definition(
  p_id uuid,
  p_name text,
  p_cadence text,
  p_store_id uuid default null,
  p_currency text default null,
  p_status text default 'confirmed',
  p_is_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_currency text := nullif(upper(btrim(coalesce(p_currency, ''))), '');
  v_filters jsonb;
  v_row public.report_definitions%rowtype;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 3
     or char_length(btrim(coalesce(p_name, ''))) > 120 then
    raise exception 'report name must be 3-120 chars';
  end if;
  if p_cadence not in ('daily', 'weekly') then
    raise exception 'cadence must be daily or weekly';
  end if;
  if p_status is not null and p_status not in
     ('recorded', 'pending_confirmation', 'confirmed', 'completed',
      'cancelled', 'refunded') then
    raise exception 'invalid order status filter';
  end if;
  if v_currency is not null and v_currency !~ '^[A-Z]{3,8}$' then
    raise exception 'invalid currency';
  end if;
  if p_store_id is not null
     and not exists (select 1 from public.merchants where id = p_store_id) then
    raise exception 'store not found';
  end if;
  v_filters := jsonb_strip_nulls(jsonb_build_object(
    'store_id', p_store_id, 'currency', v_currency, 'status', p_status));

  if p_id is null then
    insert into public.report_definitions
      (name, cadence, filters, is_active, next_run_at, created_by)
    values (btrim(p_name), p_cadence, v_filters, coalesce(p_is_active, true),
            now() + case p_cadence when 'daily' then interval '1 day'
                                   else interval '7 days' end,
            v_actor)
    returning * into v_row;
  else
    update public.report_definitions
       set name = btrim(p_name), cadence = p_cadence, filters = v_filters,
           is_active = coalesce(p_is_active, is_active),
           next_run_at = case when coalesce(p_is_active, is_active)
                                and next_run_at is null
                              then now() + case p_cadence
                                     when 'daily' then interval '1 day'
                                     else interval '7 days' end
                              else next_run_at end,
           updated_at = now()
     where id = p_id
    returning * into v_row;
    if not found then raise exception 'report definition not found'; end if;
  end if;
  return jsonb_build_object('id', v_row.id, 'name', v_row.name,
    'cadence', v_row.cadence, 'filters', v_row.filters,
    'is_active', v_row.is_active, 'next_run_at', v_row.next_run_at,
    'honesty', 'التقرير يُحفظ داخل المنصة فقط — لا بريد ولا واتساب ولا خدمة مدفوعة.');
end;
$function$;
revoke all on function public.admin_upsert_report_definition(uuid, text, text, uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_upsert_report_definition(uuid, text, text, uuid, text, text, boolean) to authenticated;

create or replace function public.admin_list_report_definitions()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x))
      from (
        select d.id, d.name, d.cadence, d.report_type, d.filters,
               coalesce(m.business_name, m.display_name) as store_name,
               d.is_active, d.next_run_at, d.last_run_at,
               d.created_at, d.updated_at,
               (select count(*) from public.report_runs r
                 where r.definition_id = d.id) as runs_count
          from public.report_definitions d
          left join public.merchants m
            on m.id = nullif(d.filters->>'store_id', '')::uuid
         order by d.created_at desc
         limit 200
      ) x
  ), '[]'::jsonb);
end;
$function$;
revoke all on function public.admin_list_report_definitions() from public, anon;
grant execute on function public.admin_list_report_definitions() to authenticated;

create or replace function public.admin_delete_report_definition(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare v_name text;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.report_definitions where id = p_id returning name into v_name;
  if v_name is null then raise exception 'report definition not found'; end if;
  return jsonb_build_object('id', p_id, 'name', v_name, 'deleted', true,
    'honesty', 'حُذف التعريف فقط؛ التقارير المولّدة سابقاً تبقى محفوظة داخل المنصة.');
end;
$function$;
revoke all on function public.admin_delete_report_definition(uuid) from public, anon;
grant execute on function public.admin_delete_report_definition(uuid) to authenticated;

-- Generate one stored report run (definition cadence window, or explicit
-- period). Stored in-platform only; nothing is sent anywhere.
create or replace function private.generate_report_run(
  p_definition_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_trigger text,
  p_actor uuid
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_d public.report_definitions%rowtype;
  v_from timestamptz := p_from;
  v_to timestamptz := coalesce(p_to, now());
  v_summary jsonb;
  v_id uuid;
begin
  if p_definition_id is not null then
    select * into v_d from public.report_definitions
     where id = p_definition_id for update;
    if not found then raise exception 'report definition not found'; end if;
    if v_from is null then
      v_from := v_to - case v_d.cadence when 'daily' then interval '1 day'
                                        else interval '7 days' end;
    end if;
  end if;
  if v_from is null then v_from := v_to - interval '1 day'; end if;
  if v_to <= v_from then
    raise exception 'period end must be after period start';
  end if;

  v_summary := private.sales_summary(
    v_from, v_to,
    nullif(v_d.filters->>'store_id', '')::uuid,
    v_d.filters->>'currency',
    v_d.filters->>'status');

  insert into public.report_runs
    (definition_id, period_start, period_end, status, trigger_source,
     summary, generated_by)
  values (p_definition_id, v_from, v_to, 'generated',
          coalesce(p_trigger, 'manual'), v_summary, p_actor)
  returning id into v_id;

  if p_definition_id is not null then
    update public.report_definitions
       set last_run_at = now(),
           next_run_at = now() + case cadence when 'daily' then interval '1 day'
                                              else interval '7 days' end,
           updated_at = now()
     where id = p_definition_id;
  end if;
  return v_id;
end;
$function$;
revoke all on function private.generate_report_run(uuid, timestamptz, timestamptz, text, uuid)
  from public, anon, authenticated;

create or replace function public.admin_generate_report(
  p_definition_id uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare v_id uuid;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_id := private.generate_report_run(p_definition_id, p_from, p_to,
                                      'manual', (select auth.uid()));
  return (select jsonb_build_object('id', r.id,
            'definition_id', r.definition_id,
            'period_start', r.period_start, 'period_end', r.period_end,
            'status', r.status, 'summary', r.summary,
            'generated_at', r.generated_at,
            'honesty', 'تقرير محفوظ داخل المنصة فقط — لم يُرسل بريد أو واتساب.')
            from public.report_runs r where r.id = v_id);
end;
$function$;
revoke all on function public.admin_generate_report(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_generate_report(uuid, timestamptz, timestamptz) to authenticated;

-- Cron-ready: generate every due active definition. NOT scheduled by this
-- migration; scheduling (pg_cron / external cron calling as service_role)
-- needs its own approval. Callable by service_role or via the admin wrapper.
create or replace function private.generate_due_reports()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_d record;
  v_generated integer := 0;
  v_failed integer := 0;
begin
  for v_d in
    select id from public.report_definitions
     where is_active and next_run_at is not null and next_run_at <= now()
     order by next_run_at
     limit 100
  loop
    begin
      perform private.generate_report_run(v_d.id, null, now(), 'cron', null);
      v_generated := v_generated + 1;
    exception when others then
      v_failed := v_failed + 1;
      insert into public.report_runs
        (definition_id, period_start, period_end, status, trigger_source,
         summary, error_message)
      values (v_d.id, now() - interval '1 day', now(), 'failed', 'cron',
              '{}'::jsonb, sqlerrm);
      update public.report_definitions
         set next_run_at = now() + interval '1 day', updated_at = now()
       where id = v_d.id;
    end;
  end loop;
  return jsonb_build_object('generated', v_generated, 'failed', v_failed,
    'honesty', 'تقارير محفوظة داخل المنصة فقط — لا بريد ولا واتساب ولا خدمة مدفوعة.');
end;
$function$;
revoke all on function private.generate_due_reports() from public, anon, authenticated;
grant execute on function private.generate_due_reports() to service_role;

create or replace function public.admin_run_due_reports()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return private.generate_due_reports();
end;
$function$;
revoke all on function public.admin_run_due_reports() from public, anon;
grant execute on function public.admin_run_due_reports() to authenticated;

create or replace function public.admin_list_report_runs(
  p_definition_id uuid default null,
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x))
      from (
        select r.id, r.definition_id, d.name as definition_name,
               d.cadence, r.period_start, r.period_end, r.status,
               r.trigger_source, r.summary, r.error_message,
               r.generated_at
          from public.report_runs r
          left join public.report_definitions d on d.id = r.definition_id
         where p_definition_id is null or r.definition_id = p_definition_id
         order by r.generated_at desc
         limit least(greatest(coalesce(p_limit, 50), 1), 200)
      ) x
  ), '[]'::jsonb);
end;
$function$;
revoke all on function public.admin_list_report_runs(uuid, integer) from public, anon;
grant execute on function public.admin_list_report_runs(uuid, integer) to authenticated;

commit;
