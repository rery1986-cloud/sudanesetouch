-- Canonical manual capture for the sales_orders ledger; legacy sales_transactions remains for compatibility.
ALTER TABLE public.sales_orders ALTER COLUMN source SET DEFAULT 'manual';
create function public.record_merchant_sale(p_key uuid,p_items jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result_order public.sales_orders; payload jsonb; scoped_key text; digest text; line_count integer; hits integer; merchants integer; currencies integer; store_id uuid; ccy text; computed numeric; product_row record;
begin
  if actor is null or p_key is null or jsonb_typeof(p_items) is distinct from 'array' then raise exception 'بيانات البيع غير صالحة' using errcode='22023'; end if;
  line_count:=jsonb_array_length(p_items);
  if line_count not between 1 and 20 then raise exception 'عدد البنود غير صالح' using errcode='22023'; end if;
  if exists (select 1 from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric,unit_price numeric) where product_id is null or quantity is null or quantity<>trunc(quantity) or not (quantity between 1 and 9999) or unit_price is null or not (unit_price between 0 and 99999999.99) or unit_price<>trunc(unit_price,2)) then
    raise exception 'بيانات البنود غير صالحة' using errcode='22023';
  end if;
  select jsonb_agg(jsonb_build_array(x.product_id,x.quantity::int,x.unit_price::numeric(12,2)) order by x.product_id) into payload from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric,unit_price numeric);
  if (select count(distinct x.product_id) from jsonb_to_recordset(p_items) as x(product_id uuid))<>line_count then raise exception 'ادمجي الكميات للمنتج نفسه في بند واحد' using errcode='22023'; end if;
  scoped_key:='capture:'||actor::text||':'||p_key::text;
  digest:=encode(sha256(convert_to(case when line_count=1 then (payload->0)::text else payload::text end,'UTF8')),'hex');
  select * into result_order from public.sales_orders where idempotency_key=scoped_key and created_by=actor;
  if found then
    if result_order.submission_digest is distinct from digest then raise exception 'بيانات الإعادة مختلفة' using errcode='22023'; end if;
    return jsonb_build_object('id',result_order.id,'sale_number',result_order.sale_number,'total_amount',result_order.total_amount,'currency',result_order.currency,'replayed',true);
  end if;
  -- Keep the exact snapshot of names, currencies and ownership selected for this receipt.
  select count(*),count(distinct p.merchant_id),count(distinct p.currency),min(p.merchant_id::text)::uuid,min(p.currency),sum(x.quantity*x.unit_price),
    jsonb_agg(jsonb_build_object('product_id',p.id,'merchant_id',p.merchant_id,'description',p.name,'quantity',x.quantity::int,'unit_price',x.unit_price::numeric(12,2),'currency',p.currency) order by p.id)
  into hits,merchants,currencies,store_id,ccy,computed,payload
  from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric,unit_price numeric)
  join public.products p on p.id=x.product_id join public.merchants m on m.id=p.merchant_id
  where m.user_id=actor and p.status in ('published','sold') and p.currency~'^[A-Z]{3}$';
  if hits<>line_count then raise exception 'بعض المنتجات غير متاحة للتسجيل' using errcode='42501'; end if;
  if merchants<>1 or currencies<>1 or computed>9999999999.99 then raise exception 'البيعة لمنتجات متجر واحد وبعملة واحدة ومبلغ صالح' using errcode='22023'; end if;
  insert into public.sales_orders(idempotency_key,submission_digest,sale_type,source,status,merchant_id,currency,total_amount,created_by)
    values(scoped_key,digest,'product','manual','pending_confirmation',store_id,ccy,computed,actor)
    on conflict (idempotency_key) do nothing returning * into result_order;
  if not found then
    select * into strict result_order from public.sales_orders where idempotency_key=scoped_key and created_by=actor;
    if result_order.submission_digest is distinct from digest then raise exception 'بيانات الإعادة مختلفة' using errcode='22023'; end if;
    return jsonb_build_object('id',result_order.id,'sale_number',result_order.sale_number,'total_amount',result_order.total_amount,'currency',result_order.currency,'replayed',true);
  end if;
  insert into public.sales_order_items(order_id,line_no,product_id,description,quantity,unit_price,currency)
    select result_order.id,x.ord::int,(x.line->>'product_id')::uuid,x.line->>'description',(x.line->>'quantity')::int,(x.line->>'unit_price')::numeric,x.line->>'currency'
    from jsonb_array_elements(payload) with ordinality as x(line,ord);
  insert into public.sales_order_audit_log(order_id,actor_user_id,action,new_status,details)
    values(result_order.id,actor,'created',result_order.status,jsonb_build_object('sale_number',result_order.sale_number,'source','manual','items_count',line_count));
  return jsonb_build_object('id',result_order.id,'sale_number',result_order.sale_number,'total_amount',result_order.total_amount,'currency',result_order.currency,'replayed',false);
end; $$;
revoke all on function public.record_merchant_sale(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.record_merchant_sale(uuid,jsonb) to authenticated;

-- Keep the earlier single-product client's receipt and retry semantics intact.
create or replace function public.record_merchant_product_sale(p_key uuid,p_product uuid,p_quantity integer,p_unit_price numeric)
returns jsonb language sql security invoker set search_path='' as $$
 select public.record_merchant_sale(p_key,jsonb_build_array(jsonb_build_object('product_id',p_product,'quantity',p_quantity,'unit_price',p_unit_price)));
$$;

create function public.admin_sales_catalog(p_kind text,p_from timestamptz default null,p_to timestamptz default null,p_currency text default null,p_search text default null,p_sort text default 'units',p_limit integer default 20,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(),false) then raise exception 'غير مصرح' using errcode='42501'; end if;
  if p_kind is null or p_kind not in ('stores','products') or coalesce(length(p_search),0)>120 or (p_from is not null and p_to is not null and p_from>=p_to) or coalesce(p_sort,'units') not in ('units','orders','lowest','zero','value') or (p_sort='value' and p_currency is null) then raise exception 'فلتر غير صالح' using errcode='22023'; end if;
  with qualifying as (
    select o.id,o.merchant_id,o.sale_at,o.currency,o.total_amount
    from public.sales_orders o where o.sale_type='product' and o.status in ('confirmed','completed') and o.merchant_id is not null
    and (p_from is null or o.sale_at>=p_from) and (p_to is null or o.sale_at<p_to) and (p_currency is null or o.currency=p_currency)
  ), per_order_items as (
    select o.id,coalesce(sum(i.quantity),0) units from qualifying o left join public.sales_order_items i on i.order_id=o.id group by o.id
  ), money_groups as (
    select o.merchant_id id,o.currency,count(*) orders,sum(i.units)::bigint units,sum(o.total_amount) gross,max(o.sale_at) last_sale
    from qualifying o join per_order_items i on i.id=o.id where p_kind='stores' group by o.merchant_id,o.currency
    union all
    select i.product_id,o.currency,count(distinct o.id),sum(i.quantity)::bigint,sum(i.line_total),max(o.sale_at)
    from qualifying o join public.sales_order_items i on i.order_id=o.id where p_kind='products' and i.product_id is not null group by i.product_id,o.currency
  ), totals as (
    select id,sum(orders) orders,sum(units) units,case when p_currency is not null then sum(gross) end currency_value,max(last_sale) last_sale,
      jsonb_agg(jsonb_build_object('currency',currency,'gross_sales',gross,'orders',orders,'units',units) order by currency) currencies
    from money_groups group by id
  ), catalog as (
    select m.id,m.business_name name,null::text store_name,m.verification_status::text,m.is_available,
      (select count(*) from public.products p where p.merchant_id=m.id) product_count
    from public.merchants m where p_kind='stores'
    union all
    select p.id,p.name,m.business_name,null::text,null::boolean,null::bigint from public.products p join public.merchants m on m.id=p.merchant_id
    where p_kind='products' and (p_currency is null or p.currency=p_currency or exists(select 1 from totals t where t.id=p.id))
  ), joined as (
    select c.*,coalesce(t.orders,0) orders,coalesce(t.units,0) units,coalesce(t.currencies,'[]'::jsonb) currencies,t.last_sale,coalesce(t.currency_value,0) currency_value
    from catalog c left join totals t on t.id=c.id
    where (nullif(btrim(p_search),'') is null or strpos(lower(coalesce(c.name,'')||' '||coalesce(c.store_name,'')),lower(btrim(p_search)))>0) and (p_sort is distinct from 'zero' or coalesce(t.orders,0)=0)
  ), paged as (
    select j.*,row_number() over (order by case when p_sort='value' then currency_value end desc nulls last,case when p_sort='lowest' then orders end asc nulls last,case when p_sort='orders' then orders end desc nulls last,units desc, name,id) ordinal
    from joined j order by ordinal limit greatest(1,least(coalesce(p_limit,20),100)) offset greatest(0,coalesce(p_offset,0))
  )
  select jsonb_build_object('total_count',(select count(*) from joined),'rows',coalesce((select jsonb_agg(to_jsonb(paged)-'ordinal'-'currency_value' order by ordinal) from paged),'[]'::jsonb)) into result;
  return result;
end; $$;
revoke all on function public.admin_sales_catalog(text,timestamptz,timestamptz,text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.admin_sales_catalog(text,timestamptz,timestamptz,text,text,text,integer,integer) to authenticated;
