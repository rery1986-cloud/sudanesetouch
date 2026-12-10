\set ON_ERROR_STOP on
DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.terms_acceptances
  WHERE id::text LIKE '00000000-0000-4000-8000-%'
    AND document_title IS NULL
    AND document_hash IS NULL;
  IF v_count <> 50 THEN
    RAISE EXCEPTION 'expected all 50 synthetic legacy rows to retain NULL title/hash; found %', v_count;
  END IF;
  IF (SELECT count(*) FROM public.terms_acceptances
      WHERE id::text LIKE '00000000-0000-4000-8000-%') <> 50 THEN
    RAISE EXCEPTION 'legacy acceptance row count changed';
  END IF;
END $$;
SELECT 'PASS — all 50 synthetic legacy acceptances retain NULL document_title/document_hash' AS result;
