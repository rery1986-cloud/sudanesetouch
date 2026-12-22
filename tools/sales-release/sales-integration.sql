\set ON_ERROR_STOP on
BEGIN;
-- All test activity is synthetic and rolled back at the end.
DO $preflight$ BEGIN
  IF to_regprocedure('public.record_sales_order(text,text,text,text,uuid,uuid,uuid,uuid,text,timestamptz,text,jsonb)') IS NOT NULL
     AND has_function_privilege('authenticated','public.record_sales_order(text,text,text,text,uuid,uuid,uuid,uuid,text,timestamptz,text,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Legacy direct order RPC must not be executable by authenticated users';
  END IF;
  IF has_function_privilege('anon','public.record_merchant_sale(uuid,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous users must not capture sales';
  END IF;
  IF NOT has_function_privilege('authenticated','public.record_merchant_sale(uuid,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated merchants must be able to capture sales';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    JOIN pg_roles r ON r.oid=p.proowner
    WHERE n.nspname IN ('public','private') AND p.prosecdef
      AND (r.rolname <> 'postgres' OR NOT (coalesce(p.proconfig,'{}'::text[]) @> ARRAY['search_path=""']::text[]))
  ) THEN
    RAISE EXCEPTION 'A sales SECURITY DEFINER function has an unexpected owner or non-empty search_path';
  END IF;
  IF has_function_privilege('anon','public.confirm_logged_sale(uuid)','EXECUTE')
     OR has_function_privilege('anon','public.review_logged_sale(uuid,text,text)','EXECUTE')
     OR has_function_privilege('anon','public.admin_sales_dashboard(timestamptz,timestamptz)','EXECUTE')
     OR has_function_privilege('anon','public.admin_sales_dashboard_v2(timestamptz,timestamptz,integer,integer)','EXECUTE')
     OR has_function_privilege('anon','public.admin_sales_dashboard_v3(timestamptz,timestamptz,integer,integer)','EXECUTE')
     OR has_function_privilege('anon','public.admin_sales_reports(timestamptz,timestamptz,text,text,text,text,integer,integer,boolean)','EXECUTE')
     OR has_function_privilege('anon','public.admin_sales_catalog(text,timestamptz,timestamptz,text,text,text,integer,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous execution is granted on a privileged sales RPC';
  END IF;
  IF has_table_privilege('authenticated','public.sales_orders','INSERT')
     OR has_table_privilege('authenticated','public.sales_orders','UPDATE')
     OR has_table_privilege('authenticated','public.sales_order_items','INSERT')
     OR has_table_privilege('authenticated','public.sales_order_items','UPDATE')
     OR has_table_privilege('authenticated','public.sales_order_audit_log','INSERT')
     OR has_table_privilege('authenticated','public.sales_order_audit_log','UPDATE')
     OR has_table_privilege('authenticated','public.sales_order_audit_log','DELETE')
     OR has_table_privilege('authenticated','public.sales_orders','DELETE')
     OR has_table_privilege('authenticated','public.sales_order_items','DELETE')
     OR has_table_privilege('authenticated','public.sales_transactions','INSERT')
     OR has_table_privilege('authenticated','public.sales_transactions','UPDATE')
     OR has_table_privilege('authenticated','public.sales_transactions','DELETE')
     OR has_table_privilege('authenticated','public.sales_audit_log','INSERT')
     OR has_table_privilege('authenticated','public.sales_audit_log','UPDATE')
     OR has_table_privilege('authenticated','public.sales_audit_log','DELETE') THEN
    RAISE EXCEPTION 'Merchants retain direct table mutation privileges';
  END IF;
END $preflight$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',true);

DO $$
DECLARE
  k uuid := '30000000-0000-0000-0000-000000000001';
  sale jsonb;
  replay jsonb;
  history jsonb;
  rejected boolean := false;
  sale_id uuid;
BEGIN
  sale := public.record_merchant_sale(k, jsonb_build_array(
    jsonb_build_object('product_id','20000000-0000-0000-0000-000000000001','quantity',2,'unit_price',10),
    jsonb_build_object('product_id','20000000-0000-0000-0000-000000000002','quantity',3,'unit_price',5)
  ));
  IF coalesce((sale->>'replayed')::boolean,true) THEN RAISE EXCEPTION 'Expected first submission to be new'; END IF;
  IF (sale->>'total_amount')::numeric <> 35 THEN RAISE EXCEPTION 'Wrong total: %', sale->>'total_amount'; END IF;
  sale_id := (sale->>'id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.sales_orders WHERE id=sale_id AND status='pending_confirmation' AND source='manual') THEN
    RAISE EXCEPTION 'Captured merchant sale must remain pending confirmation';
  END IF;

  replay := public.record_merchant_sale(k, jsonb_build_array(
    jsonb_build_object('product_id','20000000-0000-0000-0000-000000000001','quantity',2,'unit_price',10),
    jsonb_build_object('product_id','20000000-0000-0000-0000-000000000002','quantity',3,'unit_price',5)
  ));
  IF NOT coalesce((replay->>'replayed')::boolean,false) OR (replay->>'id')::uuid <> sale_id THEN
    RAISE EXCEPTION 'Idempotent replay did not return the original sale';
  END IF;
  IF (SELECT count(*) FROM public.sales_orders WHERE id=sale_id) <> 1 THEN
    RAISE EXCEPTION 'Idempotency created duplicate order rows';
  END IF;
  IF (SELECT count(*) FROM public.sales_order_items WHERE order_id=sale_id) <> 2
     OR (SELECT sum(quantity) FROM public.sales_order_items WHERE order_id=sale_id) <> 5 THEN
    RAISE EXCEPTION 'Multiline item quantities were not persisted correctly';
  END IF;
  IF has_table_privilege('authenticated','public.sales_orders','UPDATE') THEN
    RAISE EXCEPTION 'Merchant can directly update sales order status';
  END IF;
  IF (SELECT column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='sales_orders' AND column_name='source') NOT LIKE '%manual%'
     OR (SELECT column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='sales_transactions' AND column_name='source') NOT LIKE '%manual%' THEN
    RAISE EXCEPTION 'New sales rows must default to manual source';
  END IF;
  rejected := false;
  BEGIN
    UPDATE public.sales_orders SET status='confirmed' WHERE id=sale_id;
  EXCEPTION WHEN insufficient_privilege THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Merchant directly changed order status'; END IF;
  rejected := false;
  BEGIN
    PERFORM public.confirm_logged_sale(sale_id);
  EXCEPTION WHEN SQLSTATE '42501' THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Merchant confirmed own sale'; END IF;
  rejected := false;
  BEGIN
    PERFORM public.review_logged_sale(sale_id,'confirmed',NULL);
  EXCEPTION WHEN SQLSTATE '42501' THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Merchant reviewed own sale'; END IF;
  IF EXISTS (SELECT 1 FROM public.sales_order_audit_log WHERE order_id=sale_id) THEN
    RAISE EXCEPTION 'Merchant must not read the administrator-only audit log';
  END IF;

  BEGIN
    PERFORM public.record_merchant_sale(k, jsonb_build_array(
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000001','quantity',2,'unit_price',11),
      jsonb_build_object('product_id','20000000-0000-0000-0000-000000000002','quantity',3,'unit_price',5)
    ));
  EXCEPTION WHEN SQLSTATE '22023' THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Changed payload reused an idempotency key'; END IF;

  rejected := false;
  BEGIN
    PERFORM public.record_merchant_sale('30000000-0000-0000-0000-000000000002',
      jsonb_build_array(jsonb_build_object('product_id','20000000-0000-0000-0000-000000000003','quantity',1,'unit_price',7)));
  EXCEPTION WHEN SQLSTATE '42501' THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Cross-merchant product sale was not rejected'; END IF;

  -- A second synthetic sale will be rejected by the administrator below.
  PERFORM public.record_merchant_sale('30000000-0000-0000-0000-000000000003',
    jsonb_build_array(jsonb_build_object('product_id','20000000-0000-0000-0000-000000000001','quantity',1,'unit_price',3)));
  history := public.merchant_sales_history(20,0);
  IF (history->>'total_count')::integer <> 2 THEN RAISE EXCEPTION 'Merchant history should contain exactly its own two sales'; END IF;
END $$;

DO $$ DECLARE n integer; BEGIN
  SELECT count(*) INTO n FROM public.sales_orders;
  IF n <> 2 THEN RAISE EXCEPTION 'Merchant 1 should see exactly its two orders, saw %', n; END IF;
END $$;

SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b2',true);
DO $$ DECLARE n integer; h jsonb; BEGIN
  SELECT count(*) INTO n FROM public.sales_orders;
  IF n <> 0 THEN RAISE EXCEPTION 'Merchant 2 leaked merchant 1 order'; END IF;
  h := public.merchant_sales_history(20,0);
  IF (h->>'total_count')::integer <> 0 THEN RAISE EXCEPTION 'Merchant 2 history leaked merchant 1 sale'; END IF;
END $$;

-- A synthetic regional-moderator identity is authenticated but is not a platform admin.
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',true);
DO $moderator$
DECLARE denied boolean := false;
BEGIN
  BEGIN
    PERFORM public.admin_sales_reports(NULL,NULL,NULL,NULL,NULL,NULL,25,0,false);
  EXCEPTION WHEN SQLSTATE '42501' THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Regional moderator must not access admin sales reports'; END IF;
  denied := false;
  BEGIN
    PERFORM public.admin_sales_catalog('stores',NULL,NULL,NULL,NULL,'units',20,0);
  EXCEPTION WHEN SQLSTATE '42501' THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Regional moderator must not access admin sales catalog'; END IF;
  denied := false;
  BEGIN
    PERFORM public.confirm_logged_sale('00000000-0000-0000-0000-000000000000');
  EXCEPTION WHEN SQLSTATE '42501' THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Regional moderator must not confirm sales'; END IF;
  denied := false;
  BEGIN
    PERFORM public.review_logged_sale('00000000-0000-0000-0000-000000000000','confirmed',NULL);
  EXCEPTION WHEN SQLSTATE '42501' THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Regional moderator must not review sales'; END IF;
  denied := false;
  BEGIN
    PERFORM public.admin_sales_dashboard(NULL,NULL);
  EXCEPTION WHEN SQLSTATE '42501' THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Regional moderator must not access the legacy dashboard RPC'; END IF;
  denied := false;
  BEGIN
    PERFORM public.admin_sales_dashboard_v2(NULL,NULL,25,0);
  EXCEPTION WHEN SQLSTATE '42501' THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Regional moderator must not access dashboard v2'; END IF;
  denied := false;
  BEGIN
    PERFORM public.admin_sales_dashboard_v3(NULL,NULL,25,0);
  EXCEPTION WHEN SQLSTATE '42501' THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Regional moderator must not access dashboard v3'; END IF;
END $moderator$;

-- A regional moderator / ordinary authenticated account must not access platform sales RPCs.
DO $ordinary$
DECLARE denied boolean := false;
BEGIN
  BEGIN
    PERFORM public.admin_sales_reports(NULL,NULL,NULL,NULL,NULL,NULL,25,0,false);
  EXCEPTION WHEN SQLSTATE '42501' THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Non-platform-admin accessed admin sales reports'; END IF;
  denied := false;
  BEGIN
    PERFORM public.admin_sales_catalog('stores',NULL,NULL,NULL,NULL,'units',20,0);
  EXCEPTION WHEN SQLSTATE '42501' THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Non-platform-admin accessed admin sales catalog'; END IF;
END $ordinary$;

SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',true);
DO $admin$
DECLARE
  oid uuid;
  confirmation jsonb;
  report jsonb;
  catalog jsonb;
  products_catalog jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.sales_order_audit_log a
    JOIN public.sales_orders o ON o.id=a.order_id
    WHERE o.created_by='00000000-0000-0000-0000-0000000000b1'
      AND a.details->>'source'='manual'
  ) THEN RAISE EXCEPTION 'Admin audit view did not preserve manual source'; END IF;
  SELECT id INTO oid FROM public.sales_orders LIMIT 1;
  report := public.admin_sales_reports(NULL,NULL,NULL,NULL,'SAR',NULL,25,0,false);
  IF (report->>'total_count')::integer <> 2 THEN RAISE EXCEPTION 'Both pending sales should be visible in the review queue'; END IF;
  IF (public.admin_sales_dashboard(NULL,NULL)->'summary'->>'total_count')::integer <> 2
     OR (public.admin_sales_dashboard_v2(NULL,NULL,25,0)->>'total_count')::integer <> 2
     OR (public.admin_sales_dashboard_v3(NULL,NULL,25,0)->>'total_count')::integer <> 2 THEN
    RAISE EXCEPTION 'All compatibility dashboards must read the canonical sales_orders ledger';
  END IF;
  IF (report->'by_currency'->0->>'operations')::integer <> 0 OR (report->'by_currency'->0->>'gross_sales')::numeric <> 0 THEN
    RAISE EXCEPTION 'Pending sales were incorrectly counted as confirmed revenue';
  END IF;
  IF NOT coalesce((public.review_logged_sale(oid,'confirmed',NULL)->>'confirmed')::boolean,false) THEN
    RAISE EXCEPTION 'Admin confirmation failed';
  END IF;
  IF (public.review_logged_sale((SELECT id FROM public.sales_orders WHERE idempotency_key='capture:00000000-0000-0000-0000-0000000000b1:30000000-0000-0000-0000-000000000003'),'rejected','synthetic test rejection')->>'status') <> 'rejected' THEN
    RAISE EXCEPTION 'Admin rejection failed';
  END IF;
  report := public.admin_sales_reports(NULL,NULL,NULL,NULL,'SAR',NULL,25,0,false);
  IF (report->>'total_count')::integer <> 2 THEN RAISE EXCEPTION 'Admin report did not include both sales'; END IF;
  IF (report->'by_currency'->0->>'operations')::integer <> 1 OR (report->'by_currency'->0->>'gross_sales')::numeric <> 35 THEN
    RAISE EXCEPTION 'Only the confirmed sale must count toward revenue';
  END IF;
  catalog := public.admin_sales_catalog('stores',NULL,NULL,'SAR',NULL,'units',20,0);
  IF (catalog->>'total_count')::integer <> 2 OR (catalog->'rows'->0->>'units')::integer <> 5 THEN
    RAISE EXCEPTION 'Admin catalog did not rank the selling store first';
  END IF;
  products_catalog := public.admin_sales_catalog('products',NULL,NULL,'SAR',NULL,'units',20,0);
  IF (products_catalog->>'total_count')::integer <> 3
     OR (SELECT coalesce(sum((x->>'units')::bigint),0) FROM jsonb_array_elements(products_catalog->'rows') x) <> 5 THEN
    RAISE EXCEPTION 'Admin product catalog did not include products and recorded units';
  END IF;
  products_catalog := public.admin_sales_catalog('products',NULL,NULL,'SAR',NULL,'zero',20,0);
  IF (products_catalog->>'total_count')::integer <> 1
     OR (products_catalog->'rows'->0->>'id') <> '20000000-0000-0000-0000-000000000003' THEN
    RAISE EXCEPTION 'Zero-sales product catalog must include the unsold product';
  END IF;
  IF EXISTS (SELECT 1 FROM public.sales_transactions) THEN
    RAISE EXCEPTION 'New ledger activity must not be duplicated into the legacy sales_transactions table';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('sales_transactions','sales_orders','sales_order_items','sales_order_audit_log') AND NOT c.relrowsecurity) THEN
    RAISE EXCEPTION 'Every sales ledger table must enforce RLS';
  END IF;
END $admin$;

RESET ROLE;
ROLLBACK;
\echo 'PASS: multiline capture, total, idempotency, altered-payload rejection, cross-merchant rejection, confirmation, RLS isolation, merchant history, admin reports and catalog.'
