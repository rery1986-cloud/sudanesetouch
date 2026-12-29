-- Sudanese Touch — المرتجعات (2026-12-29). ملف جديد، لا يمسّ أي جدول أو دالة قائمة.
-- يعتمد على: public.sales_orders (customer_user_id, merchant_id, currency, total_amount,
-- sale_at, sale_number, status, fulfillment_status) و public.sales_order_items.
-- الحماية: كل قراءة وكتابة عبر دوال security definer تتحقق من الدور على الخادم،
-- والجدولان مغلقان تماماً أمام anon/authenticated (RLS + revoke).
-- لا تُحرَّك أموال من المنصة: الاسترداد يُسجَّل يدوياً برقم مرجعي.
-- إصلاحات مراجعة قبل التنفيذ (موثقة في تقرير التنفيذ):
--  1) نوع إشعار التاجر 'order_update' لأن قيد merchant_notifications لا يقبل 'return_request'.
--  2) التحقق خادمياً أن روابط الصور من مجلد العميل نفسه في bucket media (منع روابط خارجية/javascript:).
--  3) جدولة returns_auto_escalate عبر pg_cron (تعمل بجلسة postgres فقط أو المديرة الرئيسية).

begin;

-- ============ 1) الجداول ============

create table if not exists public.return_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  merchant_id uuid references public.merchants(id) on delete set null,
  customer_user_id uuid references auth.users(id) on delete set null,
  currency text not null default 'SAR',
  amount numeric(12,2) not null default 0 check (amount >= 0),
  reason_code text not null check (reason_code in ('size','damaged','wrong_item','not_as_described','not_received','other')),
  reason_note text,
  photo_urls text[] not null default '{}',
  status text not null default 'requested' check (status in (
    'requested','merchant_approved','merchant_rejected',
    'admin_approved','admin_rejected','refunded','closed','cancelled')),
  merchant_note text,
  admin_note text,
  refund_method text,
  refund_reference text,
  refunded_at timestamptz,
  escalated_at timestamptz,
  requested_at timestamptz not null default now(),
  merchant_decided_at timestamptz,
  admin_decided_at timestamptz,
  closed_at timestamptz,
  updated_at timestamptz not null default now(),
  check (char_length(coalesce(reason_note,'')) <= 600),
  check (char_length(coalesce(merchant_note,'')) <= 600),
  check (char_length(coalesce(admin_note,'')) <= 600),
  check (coalesce(array_length(photo_urls, 1), 0) <= 3)
);
create index if not exists return_requests_order_idx on public.return_requests (order_id);
create index if not exists return_requests_merchant_idx on public.return_requests (merchant_id, status, requested_at desc);
create index if not exists return_requests_customer_idx on public.return_requests (customer_user_id, requested_at desc);
create unique index if not exists return_requests_one_open_idx on public.return_requests (order_id)
  where status in ('requested','merchant_approved','admin_approved','refunded');

create table if not exists public.return_events (
  id bigint generated always as identity primary key,
  return_id uuid not null references public.return_requests(id) on delete cascade,
  action text not null,
  from_status text,
  to_status text,
  note text,
  actor_user_id uuid,
  actor_role text,
  created_at timestamptz not null default now()
);
create index if not exists return_events_return_idx on public.return_events (return_id, created_at);

alter table public.return_requests enable row level security;
alter table public.return_events enable row level security;
revoke all on table public.return_requests from public, anon, authenticated;
revoke all on table public.return_events from public, anon, authenticated;

-- ============ 2) أدوات داخلية ============

create or replace function private.return_log(
  p_return uuid, p_action text, p_from text, p_to text, p_note text,
  p_actor uuid, p_role text)
returns void language sql security definer set search_path = '' as $$
  insert into public.return_events (return_id, action, from_status, to_status, note, actor_user_id, actor_role)
  values (p_return, p_action, p_from, p_to, nullif(btrim(coalesce(p_note,'')), ''), p_actor, p_role);
$$;
revoke all on function private.return_log(uuid,text,text,text,text,uuid,text) from public, anon, authenticated;

-- ============ 3) العميل ============

create or replace function public.return_request_create(
  p_order uuid, p_reason text, p_note text default null, p_photos text[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_o public.sales_orders;
  v_reason text := lower(btrim(coalesce(p_reason, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_photos text[] := coalesce(p_photos, '{}');
  v_id uuid;
  v_merchant_user uuid;
  v_url text;
begin
  if v_actor is null then raise exception 'يجب تسجيل الدخول' using errcode = '42501'; end if;
  if v_reason not in ('size','damaged','wrong_item','not_as_described','not_received','other') then
    raise exception 'سبب الإرجاع غير معروف' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 600 then
    raise exception 'الملاحظة طويلة جداً' using errcode = '22023';
  end if;
  if coalesce(array_length(v_photos, 1), 0) > 3 then
    raise exception 'أقصى عدد للصور ٣' using errcode = '22023';
  end if;
  -- الصور فقط من مجلد العميل نفسه في تخزين المنصة (لا روابط خارجية ولا javascript:)
  foreach v_url in array v_photos loop
    if v_url !~ ('^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/media/'
                  || v_actor::text || '/returns/[0-9a-f-]{36}/[A-Za-z0-9._-]+$') then
      raise exception 'رابط صورة غير مقبول' using errcode = '22023';
    end if;
  end loop;

  select * into v_o from public.sales_orders
   where id = p_order and customer_user_id = v_actor for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = '42501'; end if;
  if v_o.status not in ('confirmed','completed') then
    raise exception 'لا يمكن طلب إرجاع لهذا الطلب في حالته الحالية' using errcode = '22023';
  end if;
  if v_o.sale_at < now() - interval '7 days' then
    raise exception 'انتهت مدة الإرجاع (٧ أيام من الشراء)' using errcode = '22023';
  end if;
  if exists (select 1 from public.return_requests r
              where r.order_id = p_order
                and r.status in ('requested','merchant_approved','admin_approved','refunded')) then
    raise exception 'يوجد طلب إرجاع مفتوح لهذا الطلب' using errcode = '23505';
  end if;

  insert into public.return_requests
    (order_id, merchant_id, customer_user_id, currency, amount, reason_code, reason_note, photo_urls)
  values (p_order, v_o.merchant_id, v_actor, v_o.currency, v_o.total_amount, v_reason, v_note, v_photos)
  returning id into v_id;

  perform private.return_log(v_id, 'requested', null, 'requested', v_note, v_actor, 'customer');

  select m.user_id into v_merchant_user from public.merchants m where m.id = v_o.merchant_id;
  if v_merchant_user is not null then
    insert into public.merchant_notifications (merchant_user_id, kind, title, body)
    values (v_merchant_user, 'order_update', 'طلب إرجاع جديد',
      'وصل طلب إرجاع على الطلب #' || coalesce(v_o.sale_number::text, '') || '. راجعيه من لوحة المتجر.');
  end if;

  return jsonb_build_object('id', v_id, 'status', 'requested');
end; $$;

create or replace function public.my_returns()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := (select auth.uid()); r jsonb;
begin
  if v_actor is null then raise exception 'يجب تسجيل الدخول' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(x order by x.requested_at desc), '[]'::jsonb) into r from (
    select rr.id, rr.status, rr.reason_code, rr.reason_note, rr.amount, rr.currency,
           rr.requested_at, rr.merchant_note, rr.admin_note, rr.refunded_at,
           o.sale_number, m.business_name as store_name
      from public.return_requests rr
      join public.sales_orders o on o.id = rr.order_id
      left join public.merchants m on m.id = rr.merchant_id
     where rr.customer_user_id = v_actor
     order by rr.requested_at desc limit 50
  ) x;
  return r;
end; $$;

create or replace function public.return_cancel(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_r public.return_requests;
begin
  if v_actor is null then raise exception 'يجب تسجيل الدخول' using errcode = '42501'; end if;
  select * into v_r from public.return_requests
   where id = p_id and customer_user_id = v_actor for update;
  if not found then raise exception 'الطلب غير موجود' using errcode = '42501'; end if;
  if v_r.status <> 'requested' then
    raise exception 'لا يمكن الإلغاء بعد أن بدأ التاجر المراجعة' using errcode = '22023';
  end if;
  update public.return_requests
     set status = 'cancelled', closed_at = now(), updated_at = now()
   where id = p_id;
  perform private.return_log(p_id, 'cancelled_by_customer', v_r.status, 'cancelled', null, v_actor, 'customer');
  return jsonb_build_object('id', p_id, 'status', 'cancelled');
end; $$;

-- ============ 4) التاجر ============

create or replace function public.merchant_list_returns(p_status text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := (select auth.uid()); v_m uuid; r jsonb;
begin
  if v_actor is null then raise exception 'يجب تسجيل الدخول' using errcode = '42501'; end if;
  select m.id into v_m from public.merchants m where m.user_id = v_actor;
  if v_m is null then raise exception 'ليس حساب تاجر' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(x order by x.requested_at desc), '[]'::jsonb) into r from (
    select rr.id, rr.status, rr.reason_code, rr.reason_note, rr.photo_urls,
           rr.amount, rr.currency, rr.requested_at, rr.merchant_note, rr.admin_note,
           rr.refund_reference, o.sale_number
      from public.return_requests rr
      join public.sales_orders o on o.id = rr.order_id
     where rr.merchant_id = v_m
       and (p_status is null or rr.status = p_status)
     order by rr.requested_at desc limit 100
  ) x;
  return r;
end; $$;

create or replace function public.merchant_decide_return(p_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_m uuid;
  v_r public.return_requests;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_new text;
begin
  if v_actor is null then raise exception 'يجب تسجيل الدخول' using errcode = '42501'; end if;
  select m.id into v_m from public.merchants m where m.user_id = v_actor;
  if v_m is null then raise exception 'ليس حساب تاجر' using errcode = '42501'; end if;
  if v_note is not null and char_length(v_note) > 600 then
    raise exception 'الملاحظة طويلة جداً' using errcode = '22023';
  end if;
  select * into v_r from public.return_requests
   where id = p_id and merchant_id = v_m for update;
  if not found then raise exception 'طلب الإرجاع غير موجود' using errcode = '42501'; end if;
  if v_r.status <> 'requested' then
    raise exception 'تمت مراجعة هذا الطلب مسبقاً' using errcode = '22023';
  end if;
  if p_approve is null then raise exception 'القرار مطلوب' using errcode = '22023'; end if;
  if p_approve is false and v_note is null then
    raise exception 'سبب الرفض مطلوب' using errcode = '22023';
  end if;
  v_new := case when p_approve then 'merchant_approved' else 'merchant_rejected' end;
  update public.return_requests
     set status = v_new, merchant_note = v_note, merchant_decided_at = now(), updated_at = now()
   where id = p_id;
  perform private.return_log(p_id, case when p_approve then 'merchant_approved' else 'merchant_rejected' end,
    v_r.status, v_new, v_note, v_actor, 'merchant');
  return jsonb_build_object('id', p_id, 'status', v_new);
end; $$;

-- ============ 5) الإدارة ============

create or replace function public.admin_list_returns(
  p_status text default null, p_search text default null, p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_search text := nullif(btrim(coalesce(p_search, '')), ''); r jsonb;
begin
  if not private.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(x order by x.requested_at desc), '[]'::jsonb) into r from (
    select rr.id, rr.status, rr.reason_code, rr.reason_note, rr.photo_urls,
           rr.amount, rr.currency, rr.requested_at, rr.merchant_decided_at,
           rr.admin_decided_at, rr.refunded_at, rr.refund_reference, rr.escalated_at,
           rr.merchant_note, rr.admin_note,
           o.sale_number, o.status as order_status,
           m.business_name as store_name,
           p.full_name as customer_name,
           (rr.status = 'requested' and rr.requested_at < now() - interval '3 days') as is_overdue
      from public.return_requests rr
      join public.sales_orders o on o.id = rr.order_id
      left join public.merchants m on m.id = rr.merchant_id
      left join public.profiles p on p.id = rr.customer_user_id
     where (p_status is null or rr.status = p_status)
       and (v_search is null
            or o.sale_number::text ilike '%' || v_search || '%'
            or coalesce(m.business_name,'') ilike '%' || v_search || '%'
            or coalesce(p.full_name,'') ilike '%' || v_search || '%')
     order by rr.requested_at desc
     limit greatest(1, least(coalesce(p_limit, 200), 500))
  ) x;
  return r;
end; $$;

create or replace function public.admin_return_detail(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; e jsonb; it jsonb;
begin
  if not private.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
      'id', rr.id, 'status', rr.status, 'reason_code', rr.reason_code, 'reason_note', rr.reason_note,
      'photo_urls', rr.photo_urls, 'amount', rr.amount, 'currency', rr.currency,
      'requested_at', rr.requested_at, 'merchant_note', rr.merchant_note, 'admin_note', rr.admin_note,
      'refund_method', rr.refund_method, 'refund_reference', rr.refund_reference,
      'refunded_at', rr.refunded_at, 'escalated_at', rr.escalated_at,
      'sale_number', o.sale_number, 'order_status', o.status, 'sale_at', o.sale_at,
      'store_name', m.business_name, 'customer_name', p.full_name)
    into r
    from public.return_requests rr
    join public.sales_orders o on o.id = rr.order_id
    left join public.merchants m on m.id = rr.merchant_id
    left join public.profiles p on p.id = rr.customer_user_id
   where rr.id = p_id;
  if r is null then raise exception 'طلب الإرجاع غير موجود' using errcode = '42501'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'action', ev.action, 'from_status', ev.from_status, 'to_status', ev.to_status,
      'note', ev.note, 'actor_role', ev.actor_role, 'created_at', ev.created_at) order by ev.created_at), '[]'::jsonb)
    into e from public.return_events ev where ev.return_id = p_id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'description', i.description, 'quantity', i.quantity,
      'unit_price', i.unit_price, 'line_total', i.line_total)), '[]'::jsonb)
    into it
    from public.sales_order_items i
   where i.order_id = (select order_id from public.return_requests where id = p_id);

  return jsonb_build_object('return', r, 'events', e, 'items', it);
end; $$;

create or replace function public.admin_decide_return(p_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_r public.return_requests;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_new text;
begin
  if not private.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_approve is null then raise exception 'القرار مطلوب' using errcode = '22023'; end if;
  if p_approve is false and v_note is null then raise exception 'سبب الرفض مطلوب' using errcode = '22023'; end if;
  if v_note is not null and char_length(v_note) > 600 then raise exception 'الملاحظة طويلة جداً' using errcode = '22023'; end if;
  select * into v_r from public.return_requests where id = p_id for update;
  if not found then raise exception 'طلب الإرجاع غير موجود' using errcode = '42501'; end if;
  if v_r.status in ('refunded','closed','cancelled','admin_rejected') then
    raise exception 'الطلب مغلق' using errcode = '22023';
  end if;
  v_new := case when p_approve then 'admin_approved' else 'admin_rejected' end;
  update public.return_requests
     set status = v_new, admin_note = v_note, admin_decided_at = now(), updated_at = now(),
         closed_at = case when p_approve then closed_at else now() end
   where id = p_id;
  perform private.return_log(p_id, case when p_approve then 'admin_approved' else 'admin_rejected' end,
    v_r.status, v_new, v_note, v_actor, 'admin');
  return jsonb_build_object('id', p_id, 'status', v_new);
end; $$;

create or replace function public.admin_escalate_return(p_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_r public.return_requests;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not private.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_r from public.return_requests where id = p_id for update;
  if not found then raise exception 'طلب الإرجاع غير موجود' using errcode = '42501'; end if;
  if v_r.status not in ('requested','merchant_approved','merchant_rejected') then
    raise exception 'لا يمكن التحويل في هذه الحالة' using errcode = '22023';
  end if;
  update public.return_requests set escalated_at = now(), updated_at = now() where id = p_id;
  perform private.return_log(p_id, 'escalated_to_admin', v_r.status, v_r.status, v_note, v_actor, 'admin');
  return jsonb_build_object('id', p_id, 'status', v_r.status);
end; $$;

create or replace function public.admin_record_refund(
  p_id uuid, p_method text, p_reference text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_r public.return_requests;
  v_method text := nullif(btrim(coalesce(p_method, '')), '');
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not private.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_method is null then raise exception 'طريقة الاسترداد مطلوبة' using errcode = '22023'; end if;
  select * into v_r from public.return_requests where id = p_id for update;
  if not found then raise exception 'طلب الإرجاع غير موجود' using errcode = '42501'; end if;
  if v_r.status not in ('merchant_approved','admin_approved') then
    raise exception 'لا يمكن تسجيل استرداد قبل موافقة التاجر أو الإدارة' using errcode = '22023';
  end if;
  update public.return_requests
     set status = 'refunded', refund_method = v_method, refund_reference = v_ref,
         refunded_at = now(), closed_at = now(), updated_at = now()
   where id = p_id;
  perform private.return_log(p_id, 'refund_recorded', v_r.status, 'refunded',
    coalesce(v_note, '') || case when v_ref is not null then ' · مرجع: ' || v_ref else '' end, v_actor, 'admin');
  return jsonb_build_object('id', p_id, 'status', 'refunded');
end; $$;

create or replace function public.returns_auto_escalate()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_n integer := 0;
begin
  -- المديرة الرئيسية يدوياً، أو مهمة pg_cron المجدولة (جلسة postgres فقط؛
  -- جلسات PostgREST تكون authenticator فلا يستطيع أي مستخدم مسجل تجاوز هذا).
  if not (private.is_platform_admin() or session_user = 'postgres') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  with upd as (
    update public.return_requests
       set escalated_at = now(), updated_at = now()
     where status = 'requested'
       and escalated_at is null
       and requested_at < now() - interval '3 days'
    returning id
  ), logs as (
    insert into public.return_events (return_id, action, from_status, to_status, note, actor_role)
    select id, 'auto_escalated', 'requested', 'requested', 'تحويل تلقائي بعد سكوت التاجر ٣ أيام', 'system' from upd
    returning 1
  )
  select count(*) into v_n from logs;
  return jsonb_build_object('escalated', v_n);
end; $$;

-- ============ 6) الصلاحيات ============

revoke all on function public.return_request_create(uuid,text,text,text[]) from public, anon;
revoke all on function public.my_returns() from public, anon;
revoke all on function public.return_cancel(uuid) from public, anon;
revoke all on function public.merchant_list_returns(text) from public, anon;
revoke all on function public.merchant_decide_return(uuid,boolean,text) from public, anon;
revoke all on function public.admin_list_returns(text,text,integer) from public, anon;
revoke all on function public.admin_return_detail(uuid) from public, anon;
revoke all on function public.admin_decide_return(uuid,boolean,text) from public, anon;
revoke all on function public.admin_escalate_return(uuid,text) from public, anon;
revoke all on function public.admin_record_refund(uuid,text,text,text) from public, anon;
revoke all on function public.returns_auto_escalate() from public, anon;

grant execute on function public.return_request_create(uuid,text,text,text[]) to authenticated;
grant execute on function public.my_returns() to authenticated;
grant execute on function public.return_cancel(uuid) to authenticated;
grant execute on function public.merchant_list_returns(text) to authenticated;
grant execute on function public.merchant_decide_return(uuid,boolean,text) to authenticated;
grant execute on function public.admin_list_returns(text,text,integer) to authenticated;
grant execute on function public.admin_return_detail(uuid) to authenticated;
grant execute on function public.admin_decide_return(uuid,boolean,text) to authenticated;
grant execute on function public.admin_escalate_return(uuid,text) to authenticated;
grant execute on function public.admin_record_refund(uuid,text,text,text) to authenticated;
grant execute on function public.returns_auto_escalate() to authenticated;

-- تحويل تلقائي كل ساعة لطلبات سكت عنها التاجر ٣ أيام
select cron.schedule('returns-auto-escalate', '7 * * * *',
  'select public.returns_auto_escalate()');

commit;
