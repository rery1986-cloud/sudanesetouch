-- Isolated candidate. No existing booking/payments workflows are modified.
create function private.sales_report_rows(p_owner uuid,p_from timestamptz,p_to timestamptz,p_type text,p_status text,p_currency text,p_search text)
returns table(id uuid,sale_number bigint,sale_type text,source text,status text,currency text,total_amount numeric,sale_at timestamptz,store_name text,provider_name text,items jsonb,units bigint)
language sql stable set search_path = '' as $$
  select o.id,o.sale_number,o.sale_type,o.source,o.status,o.currency,o.total_amount,o.sale_at,m.business_name,p.display_name,
    coalesce(item_data.lines,'[]'::jsonb),coalesce(item_data.units,0)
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

create function public.merchant_sales_history(p_limit integer default 20,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result jsonb;
begin
  if actor is null or not exists(select 1 from public.merchants m where m.user_id=actor) then raise exception 'غير مصرح' using errcode='42501'; end if;
  with f as (select * from private.sales_report_rows(actor,null,null,'product',null,null,null)),
  page as (select * from f order by sale_at desc,id desc limit greatest(1,least(coalesce(p_limit,20),100)) offset greatest(0,coalesce(p_offset,0)))
  select jsonb_build_object('total_count',(select count(*) from f),'rows',coalesce((select jsonb_agg(to_jsonb(page) order by sale_at desc,id desc) from page),'[]'::jsonb)) into result;
  return result;
end; $$;
revoke all on function public.merchant_sales_history(integer,integer) from public,anon,authenticated;
grant execute on function public.merchant_sales_history(integer,integer) to authenticated;

create function public.review_logged_sale(p_order uuid,p_action text,p_reason text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); original public.sales_orders; target text; reason text:=nullif(btrim(p_reason),'');
begin
  if actor is null or not coalesce(private.is_platform_admin(),false) then raise exception 'غير مصرح' using errcode='42501'; end if;
  if p_action='confirmed' then return public.confirm_logged_sale(p_order); end if;
  target:=case p_action when 'completed' then 'completed' when 'cancelled' then 'cancelled' when 'refunded' then 'refunded' end;
  if target is null or (target in ('cancelled','refunded') and (reason is null or length(reason)>300)) then raise exception 'اكتبي سببًا واضحًا، من ١ إلى ٣٠٠ حرف' using errcode='22023'; end if;
  select * into original from public.sales_orders where id=p_order for update;
  if not found then raise exception 'عملية البيع غير موجودة'; end if;
  if original.status=target then return jsonb_build_object('id',p_order,'status',target,'replayed',true); end if;
  if not ((target='completed' and original.status='confirmed') or (target='cancelled' and original.status in ('recorded','pending_confirmation','confirmed')) or (target='refunded' and original.status='completed')) then raise exception 'لا يمكن الانتقال من حالة العملية الحالية' using errcode='22023'; end if;
  update public.sales_orders set status=target,updated_at=now() where id=p_order;
  insert into public.sales_order_audit_log(order_id,actor_user_id,action,old_status,new_status,details)
    values(p_order,actor,p_action,original.status,target,case when reason is null then '{}'::jsonb else jsonb_build_object('reason',reason) end);
  return jsonb_build_object('id',p_order,'status',target,'replayed',false);
end; $$;
revoke all on function public.review_logged_sale(uuid,text,text) from public,anon,authenticated;
grant execute on function public.review_logged_sale(uuid,text,text) to authenticated;

create function public.admin_sales_reports(p_from timestamptz default null,p_to timestamptz default null,p_type text default null,p_status text default null,p_currency text default null,p_search text default null,p_limit integer default 25,p_offset integer default 0,p_export boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result jsonb; total bigint; export_max constant integer:=1500;
begin
  if actor is null or not coalesce(private.is_platform_admin(),false) then raise exception 'غير مصرح' using errcode='42501'; end if;
  if coalesce(length(p_search),0)>120 or (p_from is not null and p_to is not null and p_from>=p_to) then raise exception 'فلتر غير صالح' using errcode='22023'; end if;
  if p_export then
    select count(*) into total from (select 1 from private.sales_report_rows(null,p_from,p_to,p_type,p_status,p_currency,p_search) limit export_max+1) sample;
    if total>export_max then return jsonb_build_object('too_many',true,'limit',export_max); end if;
  end if;
  with f as materialized (select * from private.sales_report_rows(null,p_from,p_to,p_type,p_status,p_currency,p_search)),
  summary as (
    select currency,count(*) filter(where status in ('confirmed','completed')) operations,
    coalesce(sum(total_amount) filter(where status in ('confirmed','completed')),0) gross_sales,
    coalesce(sum(units) filter(where status in ('confirmed','completed')),0) units,
    count(*) filter(where status='cancelled') cancelled,count(*) filter(where status='refunded') refunded,
    coalesce(sum(total_amount) filter(where status='refunded'),0) recorded_refund_total
    from f group by currency
  ), page as (
    select * from f order by sale_at desc,id desc
    limit case when p_export then export_max else greatest(1,least(coalesce(p_limit,25),100)) end
    offset case when p_export then 0 else greatest(0,coalesce(p_offset,0)) end
  )
  select jsonb_build_object('by_currency',coalesce((select jsonb_agg(to_jsonb(summary) order by currency) from summary),'[]'::jsonb),'rows',coalesce((select jsonb_agg(to_jsonb(page) order by sale_at desc,id desc) from page),'[]'::jsonb),'total_count',(select count(*) from f),'limit',export_max) into result;
  return result;
end; $$;
revoke all on function public.admin_sales_reports(timestamptz,timestamptz,text,text,text,text,integer,integer,boolean) from public,anon,authenticated;
grant execute on function public.admin_sales_reports(timestamptz,timestamptz,text,text,text,text,integer,integer,boolean) to authenticated;
