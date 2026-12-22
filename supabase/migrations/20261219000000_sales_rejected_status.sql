-- Add a first-class rejected state for sales awaiting administrative review.
-- This migration is additive to the sales ledger and does not alter existing rows.
alter table public.sales_orders
  drop constraint if exists sales_orders_status_check;
alter table public.sales_orders
  add constraint sales_orders_status_check
  check (status in ('recorded','pending_confirmation','confirmed','completed','rejected','cancelled','refunded')) not valid;
alter table public.sales_orders validate constraint sales_orders_status_check;

alter table public.sales_order_audit_log
  drop constraint if exists sales_order_audit_log_action_check;
alter table public.sales_order_audit_log
  add constraint sales_order_audit_log_action_check
  check (action in ('created','updated','confirmed','completed','rejected','cancelled','refunded','reviewed')) not valid;
alter table public.sales_order_audit_log validate constraint sales_order_audit_log_action_check;

create or replace function public.review_logged_sale(p_order uuid,p_action text,p_reason text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  original public.sales_orders;
  target text;
  reason text:=nullif(btrim(p_reason),'');
begin
  if actor is null or not coalesce(private.is_platform_admin(),false) then
    raise exception 'غير مصرح' using errcode='42501';
  end if;
  if p_action='confirmed' then return public.confirm_logged_sale(p_order); end if;
  target:=case p_action
    when 'completed' then 'completed'
    when 'rejected' then 'rejected'
    when 'cancelled' then 'cancelled'
    when 'refunded' then 'refunded'
  end;
  if target is null or (target in ('rejected','cancelled','refunded') and (reason is null or length(reason)>300)) then
    raise exception 'اكتبي سببًا واضحًا من ١ إلى ٣٠٠ حرف' using errcode='22023';
  end if;
  select * into original from public.sales_orders where id=p_order for update;
  if not found then raise exception 'عملية البيع غير موجودة'; end if;
  if original.status=target then return jsonb_build_object('id',p_order,'status',target,'replayed',true); end if;
  if not (
    (target='completed' and original.status='confirmed')
    or (target='rejected' and original.status in ('recorded','pending_confirmation'))
    or (target='cancelled' and original.status in ('recorded','pending_confirmation','confirmed'))
    or (target='refunded' and original.status='completed')
  ) then
    raise exception 'لا يمكن الانتقال من حالة العملية الحالية' using errcode='22023';
  end if;
  update public.sales_orders set status=target,updated_at=now() where id=p_order;
  insert into public.sales_order_audit_log(order_id,actor_user_id,action,old_status,new_status,details)
    values(p_order,actor,p_action,original.status,target,jsonb_build_object('reason',reason));
  return jsonb_build_object('id',p_order,'status',target,'replayed',false);
end; $$;
revoke all on function public.review_logged_sale(uuid,text,text) from public,anon,authenticated;
grant execute on function public.review_logged_sale(uuid,text,text) to authenticated;

-- Keep compatibility dashboard RPCs aligned with the hardened SECURITY DEFINER policy.
ALTER FUNCTION public.admin_sales_dashboard(timestamptz, timestamptz) SET search_path = '';
ALTER FUNCTION public.admin_sales_dashboard_v2(timestamptz, timestamptz, integer, integer) SET search_path = '';

-- Route retained dashboard RPCs to the canonical sales_orders reporting source.
CREATE OR REPLACE FUNCTION public.admin_sales_dashboard(p_from timestamptz DEFAULT NULL, p_to timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE report jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.is_platform_admin(),false) THEN
    RAISE EXCEPTION 'not authorized' USING errcode='42501';
  END IF;
  report := public.admin_sales_reports(p_from,p_to,NULL,NULL,NULL,NULL,50,0,false);
  RETURN jsonb_build_object(
    'summary', jsonb_build_object('by_currency',report->'by_currency','total_count',report->'total_count'),
    'latest',coalesce(report->'rows','[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_sales_dashboard_v2(
  p_from timestamptz DEFAULT NULL, p_to timestamptz DEFAULT NULL,
  p_limit integer DEFAULT 1000, p_offset integer DEFAULT 0
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.is_platform_admin(),false) THEN
    RAISE EXCEPTION 'not authorized' USING errcode='42501';
  END IF;
  RETURN public.admin_sales_reports(p_from,p_to,NULL,NULL,NULL,NULL,p_limit,p_offset,false);
END;
$$;
