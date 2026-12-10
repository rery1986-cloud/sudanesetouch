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
  -- Historical rows are immutable even when the SQL session has table-owner
  -- privileges; attempts to rewrite or delete one must raise SQLSTATE 55000.
  BEGIN
    UPDATE public.terms_acceptances
       SET version = 'forged-legacy-version'
     WHERE id = '00000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'legacy acceptance UPDATE unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;
  BEGIN
    DELETE FROM public.terms_acceptances
     WHERE id = '00000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'legacy acceptance DELETE unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;
  IF NOT EXISTS (
    SELECT 1 FROM public.terms_acceptances
    WHERE id = '00000000-0000-4000-8000-000000000001'
      AND version = 'legacy-v1-1'
      AND document_title IS NULL AND document_hash IS NULL
  ) THEN
    RAISE EXCEPTION 'legacy acceptance changed after blocked mutation attempts';
  END IF;
END $$;
SELECT 'PASS — all 50 synthetic legacy acceptances retain NULL document_title/document_hash' AS result;
