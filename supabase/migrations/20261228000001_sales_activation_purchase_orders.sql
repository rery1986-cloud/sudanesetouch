-- Sales activation (approved by owner 2026-12-28): purchase order saved on the
-- server BEFORE WhatsApp opens, mirroring the booking flow. Builds on the sales
-- ledger migrations 20261218000001..20261219000000 (applied live the same day).
-- Additive only: no booking, women-privacy, or existing sales-review behaviour
-- is changed. Manual merchant-recorded sales still require admin review;
-- only client-created orders can be confirmed/completed by the merchant.

-- 1. Client identity on the order (customers row is optional in this platform).
alter table public.sales_orders
  add column if not exists customer_user_id uuid references auth.users(id) on delete set null;
create index if not exists sales_orders_customer_user_idx
  on public.sales_orders (customer_user_id, sale_at desc);

-- Client can read her own orders/items (status visibility); writes stay RPC-only.
drop policy if exists sales_orders_customer_select on public.sales_orders;
create policy sales_orders_customer_select on public.sales_orders for select to authenticated
  using (customer_user_id = auth.uid());
drop policy if exists sales_order_items_customer_select on public.sales_order_items;
create policy sales_order_items_customer_select on public.sales_order_items for select to authenticated
  using (exists (select 1 from public.sales_orders o
                 where o.id = sales_order_items.order_id and o.customer_user_id = auth.uid()));

-- 2. Notification kinds + order reference for merchant/admin notifications.
alter table public.merchant_notifications
  add column if not exists ref_order_id uuid references public.sales_orders(id) on delete set null;
alter table public.admin_notifications
  add column if not exists ref_order_id uuid references public.sales_orders(id) on delete set null;
alter table public.merchant_notifications
  drop constraint if exists merchant_notifications_kind_check;
alter table public.merchant_notifications
  add constraint merchant_notifications_kind_check check (kind = any (array[
    'booking_update','product_rejected','welcome','new_booking','product_approved',
    'ad_status','admin_notice','store_status','product_sold','new_message',
    'new_order','order_update'
  ]));
create unique index if not exists merchant_notifications_new_order_once
  on public.merchant_notifications (ref_order_id) where kind = 'new_order' and ref_order_id is not null;
create unique index if not exists admin_notifications_order_once
  on public.admin_notifications (ref_order_id, kind)
  where kind in ('new_order','order_escalation') and ref_order_id is not null;

-- 3. Report rows gain is_client_order so the merchant UI can offer
--    confirm/complete only on client orders (never on her manual records).
drop function if exists private.sales_report_rows(uuid,timestamptz,timestamptz,text,text,text,text);
create function private.sales_report_rows(p_owner uuid,p_from timestamptz,p_to timestamptz,p_type text,p_status text,p_currency text,p_search text)
returns table(id uuid,sale_number bigint,sale_type text,source text,status text,currency text,total_amount numeric,sale_at timestamptz,store_name text,provider_name text,items jsonb,units bigint,is_client_order boolean)
language sql stable set search_path = '' as $$
  select o.id,o.sale_number,o.sale_type,o.source,o.status,o.currency,o.total_amount,o.sale_at,m.business_name,p.display_name,
    coalesce(item_data.lines,'[]'::jsonb),coalesce(item_data.units,0),
    (o.customer_user_id is not null)
  from public.sales_orders o
  left join public.merchants m on m.id=o.merchant_id
  left join public.service_providers p on p.id=o.provider_id
  left join lateral (
    select jsonb_agg(jsonb_build_object('description',i.description,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total) order by i.line_no) lines,sum(i.quantity) units,
           bool_or(strpos(lower(i.description),lower(btrim(p_search)))>0) searched
    from public.sales_order_items i where i.order_id=o.id
  ) item_data on true
  where (p_owner is null or (o.sale_type='product' and m.user_id=p_owner))
    and (p_from is null or o.sale_at>=p_from) and (p_to is null or o.sale_at<p_to)
    and (p_type is null or o.sale_type=p_type) and (p_status is null or o.status=p_status) and (p_currency is null or o.currency=p_currency)
    and (nullif(btrim(p_search),'') is null or strpos(lower(coalesce(m.business_name,'')||' '||coalesce(p.display_name,'')||' '||o.sale_number::text),lower(btrim(p_search)))>0 or item_data.searched);
$$;
revoke all on function private.sales_report_rows(uuid,timestamptz,timestamptz,text,text,text,text) from public,anon,authenticated;

-- 4. Create a purchase order (client -> merchant) before WhatsApp.
--    Price/currency are snapshotted server-side from the product row; the
--    client never supplies the price. Idempotent per (client, key).
create function public.create_purchase_order(p_key uuid, p_product uuid, p_quantity integer, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  prod record;
  result_order public.sales_orders;
  scoped_key text;
  digest text;
  clean_notes text := nullif(btrim(coalesce(p_notes,'')), '');
  client_name text;
begin
  if actor is null or p_key is null or p_product is null
     or p_quantity is null or p_quantity not between 1 and 99
     or (clean_notes is not null and length(clean_notes) > 500) then
    raise exception 'بيانات الطلب غير صالحة' using errcode = '22023';
  end if;
  scoped_key := 'order:' || actor::text || ':' || p_key::text;
  digest := encode(sha256(convert_to(jsonb_build_array(p_product, p_quantity, clean_notes)::text, 'UTF8')), 'hex');
  select * into result_order from public.sales_orders
   where idempotency_key = scoped_key and created_by = actor;
  if found then
    if result_order.submission_digest is distinct from digest then
      raise exception 'بيانات الإعادة مختلفة' using errcode = '22023';
    end if;
    return jsonb_build_object('id', result_order.id, 'sale_number', result_order.sale_number,
      'total_amount', result_order.total_amount, 'currency', result_order.currency,
      'status', result_order.status, 'replayed', true);
  end if;

  select p.id, p.merchant_id, p.name, p.price, p.currency,
         m.user_id as merchant_user_id, m.business_name
    into prod
    from public.products p
    join public.merchants m on m.id = p.merchant_id
   where p.id = p_product and p.status = 'published'
     and m.verification_status = 'approved' and m.is_available;
  if not found or prod.currency !~ '^[A-Z]{3}$' or prod.price is null or prod.price < 0
     or p_quantity * prod.price > 9999999999.99 then
    raise exception 'المنتج غير متاح للطلب الآن' using errcode = '42501';
  end if;
  if prod.merchant_user_id = actor then
    raise exception 'لا يمكنك طلب منتج من متجرك' using errcode = '42501';
  end if;

  insert into public.sales_orders(idempotency_key, submission_digest, sale_type, source, status,
      merchant_id, customer_user_id, currency, total_amount, notes, created_by)
    values (scoped_key, digest, 'product', 'whatsapp', 'pending_confirmation',
      prod.merchant_id, actor, prod.currency, p_quantity * prod.price, clean_notes, actor)
    on conflict (idempotency_key) do nothing
    returning * into result_order;
  if not found then
    select * into strict result_order from public.sales_orders
     where idempotency_key = scoped_key and created_by = actor;
    if result_order.submission_digest is distinct from digest then
      raise exception 'بيانات الإعادة مختلفة' using errcode = '22023';
    end if;
    return jsonb_build_object('id', result_order.id, 'sale_number', result_order.sale_number,
      'total_amount', result_order.total_amount, 'currency', result_order.currency,
      'status', result_order.status, 'replayed', true);
  end if;

  insert into public.sales_order_items(order_id, line_no, product_id, description, quantity, unit_price, currency)
    values (result_order.id, 1, prod.id, prod.name, p_quantity, prod.price, prod.currency);
  insert into public.sales_order_audit_log(order_id, actor_user_id, action, new_status, details)
    values (result_order.id, actor, 'created', result_order.status,
      jsonb_build_object('sale_number', result_order.sale_number, 'source', 'whatsapp', 'client_order', true));

  select coalesce(nullif(btrim(full_name), ''), 'زبونة') into client_name
    from public.profiles where id = actor;

  -- Notifications must never block the order itself (same rule as bookings).
  begin
    insert into public.merchant_notifications(merchant_user_id, kind, title, body, ref_product_id, ref_order_id)
    values (prod.merchant_user_id, 'new_order',
      'طلب شراء جديد #' || result_order.sale_number,
      coalesce(client_name, 'زبونة') || ' طلبت: ' || prod.name || ' × ' || p_quantity
        || ' — الإجمالي ' || result_order.total_amount || ' ' || result_order.currency
        || '. أكّدي الطلب من «مبيعاتي» بعد التواصل عبر واتساب.',
      prod.id, result_order.id)
    on conflict do nothing;
  exception when others then null;
  end;
  begin
    insert into public.admin_notifications(kind, title, body, ref_user_id, ref_order_id)
    values ('new_order',
      'طلب شراء جديد #' || result_order.sale_number,
      prod.name || ' × ' || p_quantity || ' من متجر ' || coalesce(prod.business_name, '')
        || ' — ' || result_order.total_amount || ' ' || result_order.currency,
      prod.merchant_user_id, result_order.id)
    on conflict do nothing;
  exception when others then null;
  end;

  return jsonb_build_object('id', result_order.id, 'sale_number', result_order.sale_number,
    'total_amount', result_order.total_amount, 'currency', result_order.currency,
    'status', result_order.status, 'product_name', prod.name, 'quantity', p_quantity,
    'unit_price', prod.price, 'store_name', prod.business_name, 'replayed', false);
end; $$;
revoke all on function public.create_purchase_order(uuid,uuid,integer,text) from public, anon, authenticated;
grant execute on function public.create_purchase_order(uuid,uuid,integer,text) to authenticated;

-- 5. Merchant confirms / completes / cancels a CLIENT order.
--    Manual records (customer_user_id is null) stay admin-reviewed only.
create function public.merchant_order_action(p_order uuid, p_action text, p_reason text default null)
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

-- 6. Client's own purchase orders with status.
create function public.my_purchase_orders(p_limit integer default 20, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); result jsonb;
begin
  if actor is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  with f as (
    select o.id, o.sale_number, o.status, o.currency, o.total_amount, o.sale_at,
           m.business_name as store_name,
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

-- 7. Pending-order reminder (2h, merchant) + escalation (6h, admin), mirroring
--    booking reminders. Idempotent via audit-log stage markers / unique index.
create function private.sales_order_pending_reminders()
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select o.id, o.sale_number, o.total_amount, o.currency, m.user_id as merchant_user_id,
           m.business_name
      from public.sales_orders o
      join public.merchants m on m.id = o.merchant_id
     where o.status = 'pending_confirmation' and o.customer_user_id is not null
       and o.sale_at < now() - interval '2 hours'
       and not exists (select 1 from public.sales_order_audit_log a
                        where a.order_id = o.id and a.details ->> 'stage' = 'reminder_2h')
  loop
    begin
      insert into public.merchant_notifications(merchant_user_id, kind, title, body, ref_order_id)
      values (r.merchant_user_id, 'order_update',
        'تذكير بطلب شراء معلق #' || r.sale_number,
        'طلب بقيمة ' || r.total_amount || ' ' || r.currency
          || ' ما زال بانتظار تأكيدك من «مبيعاتي».', r.id);
    exception when others then null;
    end;
    insert into public.sales_order_audit_log(order_id, actor_user_id, action, old_status, new_status, details)
    values (r.id, r.merchant_user_id, 'updated', 'pending_confirmation', 'pending_confirmation',
      jsonb_build_object('stage', 'reminder_2h'));
  end loop;

  for r in
    select o.id, o.sale_number, o.total_amount, o.currency, m.user_id as merchant_user_id,
           m.business_name
      from public.sales_orders o
      join public.merchants m on m.id = o.merchant_id
     where o.status = 'pending_confirmation' and o.customer_user_id is not null
       and o.sale_at < now() - interval '6 hours'
  loop
    begin
      insert into public.admin_notifications(kind, title, body, ref_user_id, ref_order_id)
      values ('order_escalation',
        'طلب شراء معلق منذ 6 ساعات #' || r.sale_number,
        'متجر ' || coalesce(r.business_name,'') || ' لم يؤكد طلبًا بقيمة '
          || r.total_amount || ' ' || r.currency || '.',
        r.merchant_user_id, r.id)
      on conflict do nothing;
    exception when others then null;
    end;
  end loop;
end; $$;
revoke all on function private.sales_order_pending_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sales-order-pending-reminders', '*/15 * * * *',
      'select private.sales_order_pending_reminders()');
  end if;
end $$;

-- 8. Extend the live push webhook to order kinds (same secret/endpoint/rules;
--    push failure must never block a notification insert).
create or replace function private.push_notification_webhook()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  secret text;
  target uuid;
begin
  begin
    select decrypted_secret into secret
    from vault.decrypted_secrets where name = 'push_webhook_secret' limit 1;
    if secret is null or secret = '' then
      return new;
    end if;
    if tg_table_name = 'merchant_notifications' then
      if new.kind not in ('new_booking', 'booking_update', 'new_order', 'order_update') then
        return new;
      end if;
      perform net.http_post(
        url := 'https://gjoybqpjmiobsoskzlgf.supabase.co/functions/v1/send-push',
        body := jsonb_build_object('record', jsonb_build_object(
          'merchant_user_id', new.merchant_user_id,
          'title', new.title,
          'body', coalesce(new.body, ''),
          'url', 'https://www.sudanesetouch.com/dashboard'
        )),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-push-secret', secret
        ),
        timeout_milliseconds := 5000
      );
    elsif tg_table_name = 'admin_notifications' then
      if new.kind not in ('new_booking', 'booking_escalation', 'new_order', 'order_escalation') then
        return new;
      end if;
      for target in
        select p.id from public.profiles p
        where p.role = 'admin' or p.account_type = 'admin'
      loop
        perform net.http_post(
          url := 'https://gjoybqpjmiobsoskzlgf.supabase.co/functions/v1/send-push',
          body := jsonb_build_object('record', jsonb_build_object(
            'user_id', target,
            'title', new.title,
            'body', coalesce(new.body, ''),
            'url', 'https://www.sudanesetouch.com/dashboard'
          )),
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-push-secret', secret
          ),
          timeout_milliseconds := 5000
        );
      end loop;
    end if;
  exception when others then
    null;
  end;
  return new;
end; $$;
