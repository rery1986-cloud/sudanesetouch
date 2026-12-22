\set ON_ERROR_STOP on
BEGIN;
-- All test activity is synthetic and rolled back at the end.
DO $$ BEGIN
  IF to_regprocedure('public.record_sales_order(text,text,text,text,uuid,uuid,uuid,uuid,text,timestamptz,text,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'Unused legacy direct order RPC must not be installed';
  END IF;
  IF has_function_privilege('anon','public.record_merchant_sale(uuid,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous users must not capture sales';
  END IF;
  IF NOT has_function_privilege('authenticated','public.record_merchant_sale(uuid,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated merchants must be able to capture sales';
  END IF;
  IF has_table_privilege('authenticated','public.sales_orders','INSERT')
     OR has_table_privilege('authenticated','public.sales_orders','UPDATE')
     OR has_table_privilege('authenticated','public.sales_orders','DELETE')
     OR has_table_privilege('authenticated','public.sales_order_items','INSERT')
     OR has_table_privilege('authenticated','public.sales_order_items','UPDATE')
     OR has_table_privilege('authenticated','public.sales_order_items','DELETE')
     OR has_table_privilege('authenticated','public.sales_order_audit_log','INSERT')
     OR has_table_privilege('authenticated','public.sales_order_audit_log','UPDATE')
     OR has_table_privilege('authenticated','public.sales_order_audit_log','DELETE') THEN
    RAISE EXCEPTION 'Authenticated clients must not write directly to sales ledger tables';
  END IF;
  IF NOT has_table_privilege('authenticated','public.sales_orders','SELECT')
     OR NOT has_table_privilege('authenticated','public.sales_order_items','SELECT') THEN
    RAISE EXCEPTION 'Authenticated role must retain RLS-filtered ledger reads';
  END IF;
END $;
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
  IF NOT EXISTS (SELECT 1 FROM public.sales_orders WHERE id=sale_id AND status='pending_confirmation' AND source='whatsapp') THEN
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

  history := public.merchant_sales_history(20,0);
  IF (history->>'total_count')::integer <> 1 THEN RAISE EXCEPTION 'Merchant history should contain exactly its own sale'; END IF;
END $$;

DO $$ DECLARE n integer; BEGIN
  SELECT count(*) INTO n FROM public.sales_orders;
  IF n <> 1 THEN RAISE EXCEPTION 'Merchant 1 should see exactly one order, saw %', n; END IF;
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
END $moderator$;

SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',true);
DO $$
DECLARE
  oid uuid;
  confirmation jsonb;
  report jsonb;
  catalog jsonb;
  products_catalog jsonb;
BEGIN
  SELECT id INTO oid FROM public.sales_orders LIMIT 1;
  report := public.admin_sales_reports(NULL,NULL,NULL,NULL,'SAR',NULL,25,0,false);
  IF (report->>'total_count')::integer <> 1 THEN RAISE EXCEPTION 'Pending sale should remain visible in the review queue'; END IF;
  IF (report->'by_currency'->0->>'operations')::integer <> 0 OR (report->'by_currency'->0->>'gross_sales')::numeric <> 0 THEN
    RAISE EXCEPTION 'Pending sale was incorrectly counted as confirmed revenue';
  END IF;
  confirmation := public.confirm_logged_sale(oid);
  IF NOT coalesce((confirmation->>'confirmed')::boolean,false) THEN RAISE EXCEPTION 'Admin confirmation failed'; END IF;
  report := public.admin_sales_reports(NULL,NULL,NULL,NULL,'SAR',NULL,25,0,false);
  IF (report->>'total_count')::integer <> 1 THEN RAISE EXCEPTION 'Admin report did not include confirmed sale'; END IF;
  IF (report->'by_currency'->0->>'gross_sales')::numeric <> 35 THEN RAISE EXCEPTION 'Admin report gross sales mismatch'; END IF;
  catalog := public.admin_sales_catalog('stores',NULL,NULL,'SAR',NULL,'units',20,0);
  IF (catalog->>'total_count')::integer <> 2 OR (catalog->'rows'->0->>'units')::integer <> 5 THEN
    RAISE EXCEPTION 'Admin catalog did not rank the selling store first';
  END IF;
  products_catalog := public.admin_sales_catalog('products',NULL,NULL,'SAR',NULL,'units',20,0);
  IF (products_catalog->>'total_count')::integer <> 3
     OR (SELECT coalesce(sum((x->>'units')::bigint),0) FROM jsonb_array_elements(products_catalog->'rows') x) <> 5 THEN
    RAISE EXCEPTION 'Admin product catalog did not include products and recorded units';
  END IF;
END $$;

RESET ROLE;
ROLLBACK;
\echo 'PASS: multiline capture, total, idempotency, altered-payload rejection, cross-merchant rejection, confirmation, RLS isolation, merchant history, admin reports and catalog.'
