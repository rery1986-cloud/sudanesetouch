-- Allow the product status 'sold' (merchant button "تم البيع") and keep sold products visible to the public. Changes no data.
-- Run as one migration, exactly as written.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.products'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%status%' LOOP
    EXECUTE format('ALTER TABLE public.products DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE public.products ADD CONSTRAINT products_status_check CHECK (status IN ('draft','published','archived','sold'));
END $$;

DROP POLICY IF EXISTS products_public_select ON public.products;
CREATE POLICY products_public_select ON public.products FOR SELECT TO anon, authenticated
  USING (
    (status IN ('published','sold') AND EXISTS (SELECT 1 FROM public.merchants m WHERE m.id = merchant_id AND m.verification_status = 'approved' AND m.is_available))
    OR EXISTS (SELECT 1 FROM public.merchants m WHERE m.id = merchant_id AND m.user_id = (SELECT auth.uid()))
    OR private.is_platform_admin()
  );
