\set ON_ERROR_STOP on
BEGIN;
-- All test activity is synthetic and rolled back at the end.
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

-- Verify row-level isolation under the authenticated role, not as the database owner.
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

-- Only the synthetic platform admin can confirm and report.
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',true);
DO $$
DECLARE
  oid uuid := '00000000-0000-0000-0000-000000000000';
  confirmation jsonb;
  report jsonb;
  catalog jsonb;
BEGIN
  SELECT id INTO oid FROM public.sales_orders LIMIT 1;
  confirmation := public.confirm_logged_sale(oid);
  IF NOT coalesce((confirmation->>'confirmed')::boolean,false) THEN RAISE EXCEPTION 'Admin confirmation failed'; END IF;
  report := public.admin_sales_reports(NULL,NULL,NULL,NULL,'SAR',NULL,25,0,false);
  IF (report->>'total_count')::integer <> 1 THEN RAISE EXCEPTION 'Admin report did not include confirmed sale'; END IF;
  IF (report->'by_currency'->0->>'gross_sales')::numeric <> 35 THEN RAISE EXCEPTION 'Admin report gross sales mismatch'; END IF;
  catalog := public.admin_sales_catalog('stores',NULL,NULL,'SAR',NULL,'units',20,0);
  IF (catalog->>'total_count')::integer <> 1 THEN RAISE EXCEPTION 'Catalog should contain only the store with confirmed sales'; END IF;
END $$;

RESET ROLE;
ROLLBACK;
\echo 'PASS: multiline capture, total, idempotency, altered-payload rejection, cross-merchant rejection, confirmation, RLS isolation, merchant history, admin reports and catalog.'
