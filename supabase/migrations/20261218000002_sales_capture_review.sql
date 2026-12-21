-- Candidate only. No production application or live schema verification.
alter table public.sales_orders add column if not exists submission_digest text;

-- The new capture/review operations are the only client write surface for this ledger.
revoke insert, update, delete on public.sales_orders, public.sales_order_items, public.sales_order_audit_log, public.sales_transactions from public, anon, authenticated;
revoke execute on function public.record_sales_order(text,text,text,text,uuid,uuid,uuid,uuid,text,timestamptz,text,jsonb) from public, anon, authenticated;

-- New rows use exactly one parent. Keep the old reference for legacy rows.
alter table public.sales_shipments alter column transaction_id drop not null;
alter table public.sales_shipments add constraint sales_shipments_one_parent check ((order_id is not null) <> (transaction_id is not null)) not valid;
alter table public.sales_payment_transactions add constraint sales_payment_transactions_one_parent check ((order_id is not null) <> (transaction_id is not null)) not valid;

create function public.record_merchant_product_sale(p_key uuid, p_product uuid, p_quantity integer, p_unit_price numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid(); product_row record; result_order public.sales_orders;
  amount numeric(12,2); scoped_key text; digest text;
begin
  if actor is null or p_key is null or p_product is null or p_quantity is null or p_quantity not between 1 and 9999
     or p_unit_price is null or not (p_unit_price between 0 and 99999999.99) or trunc(p_unit_price, 2) <> p_unit_price
     or p_quantity * p_unit_price > 9999999999.99 then
    raise exception 'بيانات البيع غير صالحة' using errcode = '22023';
  end if;
  scoped_key := 'capture:' || actor::text || ':' || p_key::text;
  digest := encode(sha256(convert_to(jsonb_build_array(p_product,p_quantity,p_unit_price::numeric(12,2))::text, 'UTF8')), 'hex');
  select * into result_order from public.sales_orders where idempotency_key=scoped_key and created_by=actor;
  if found then
    if result_order.submission_digest is distinct from digest then raise exception 'بيانات الإعادة مختلفة' using errcode='22023'; end if;
    return jsonb_build_object('id',result_order.id,'sale_number',result_order.sale_number,'total_amount',result_order.total_amount,'currency',result_order.currency,'replayed',true);
  end if;
  select p.merchant_id, p.name, p.currency into product_row
    from public.products p join public.merchants m on m.id=p.merchant_id
    where p.id=p_product and m.user_id=actor and p.status in ('published','sold');
  if not found or product_row.currency is null or product_row.currency !~ '^[A-Z]{3}$' then
    raise exception 'المنتج أو العملة غير متاحين للتسجيل' using errcode='42501';
  end if;
  amount := p_quantity * p_unit_price;
  insert into public.sales_orders(idempotency_key,submission_digest,sale_type,source,status,merchant_id,currency,total_amount,created_by)
    values(scoped_key,digest,'product','whatsapp','pending_confirmation',product_row.merchant_id,product_row.currency,amount,actor)
    on conflict (idempotency_key) do nothing returning * into result_order;
  if not found then
    select * into strict result_order from public.sales_orders where idempotency_key=scoped_key and created_by=actor;
    if result_order.submission_digest is distinct from digest then raise exception 'بيانات الإعادة مختلفة' using errcode='22023'; end if;
    return jsonb_build_object('id',result_order.id,'sale_number',result_order.sale_number,'total_amount',result_order.total_amount,'currency',result_order.currency,'replayed',true);
  end if;
  insert into public.sales_order_items(order_id,line_no,product_id,description,quantity,unit_price,currency)
    values(result_order.id,1,p_product,product_row.name,p_quantity,p_unit_price,product_row.currency);
  insert into public.sales_order_audit_log(order_id,actor_user_id,action,new_status,details)
    values(result_order.id,actor,'created',result_order.status,jsonb_build_object('sale_number',result_order.sale_number,'source','whatsapp'));
  return jsonb_build_object('id',result_order.id,'sale_number',result_order.sale_number,'total_amount',result_order.total_amount,'currency',result_order.currency,'replayed',false);
end; $$;
revoke all on function public.record_merchant_product_sale(uuid,uuid,integer,numeric) from public, anon, authenticated;
grant execute on function public.record_merchant_product_sale(uuid,uuid,integer,numeric) to authenticated;

create function public.confirm_logged_sale(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid:=auth.uid(); original public.sales_orders;
begin
  if actor is null or not coalesce(private.is_platform_admin(),false) then raise exception 'غير مصرح بالمراجعة' using errcode='42501'; end if;
  select * into original from public.sales_orders where id=p_order for update;
  if not found then raise exception 'عملية البيع غير موجودة'; end if;
  if original.status='confirmed' then return jsonb_build_object('id',p_order,'confirmed',true,'replayed',true); end if;
  if original.status not in ('recorded','pending_confirmation') or not exists (select 1 from public.sales_order_items where order_id=p_order) then raise exception 'لا يمكن تأكيد العملية في حالتها الحالية'; end if;
  update public.sales_orders set status='confirmed',updated_at=now() where id=p_order;
  insert into public.sales_order_audit_log(order_id,actor_user_id,action,old_status,new_status) values(p_order,actor,'confirmed',original.status,'confirmed');
  return jsonb_build_object('id',p_order,'confirmed',true,'replayed',false);
end; $$;
revoke all on function public.confirm_logged_sale(uuid) from public, anon, authenticated;
grant execute on function public.confirm_logged_sale(uuid) to authenticated;

create function public.admin_sales_dashboard_v3(p_from timestamptz default null,p_to timestamptz default null,p_limit integer default 25,p_offset integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(),false) then raise exception 'غير مصرح' using errcode='42501'; end if;
  with f as (select o.* from public.sales_orders o where (p_from is null or o.sale_at>=p_from) and (p_to is null or o.sale_at<p_to)),
  groups as (select currency, count(*) operations,sum(total_amount) gross_sales from f where status in ('confirmed','completed') group by currency),
  paged as (select * from f order by sale_at desc,id desc limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(0,coalesce(p_offset,0))),
  details as (select o.id,o.sale_number,o.sale_type,o.source,o.status,o.currency,o.total_amount,o.sale_at,m.business_name as store_name,
    coalesce((select jsonb_agg(jsonb_build_object('description',i.description,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total) order by i.line_no) from public.sales_order_items i where i.order_id=o.id),'[]'::jsonb) items
    from paged o left join public.merchants m on m.id=o.merchant_id)
  select jsonb_build_object('by_currency',coalesce((select jsonb_agg(to_jsonb(groups) order by currency) from groups),'[]'::jsonb),'rows',coalesce((select jsonb_agg(to_jsonb(details) order by sale_at desc,id desc) from details),'[]'::jsonb),'total_count',(select count(*) from f)) into result;
  return result;
end; $$;
revoke all on function public.admin_sales_dashboard_v3(timestamptz,timestamptz,integer,integer) from public, anon, authenticated;
grant execute on function public.admin_sales_dashboard_v3(timestamptz,timestamptz,integer,integer) to authenticated;
