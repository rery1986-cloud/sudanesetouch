-- Fix: restore separate products read policies for anon and signed-in users (anon cannot read merchants.user_id), and keep sold products visible. Changes no data.
-- Run as one migration, exactly as written.
DROP POLICY IF EXISTS products_public_select ON public.products;
DROP POLICY IF EXISTS products_anon_select ON public.products;
DROP POLICY IF EXISTS products_auth_select ON public.products;
CREATE POLICY products_anon_select ON public.products FOR SELECT TO anon
  USING (status IN ('published','sold') AND EXISTS (SELECT 1 FROM public.merchants m WHERE m.id = merchant_id AND m.verification_status = 'approved' AND m.is_available));
CREATE POLICY products_auth_select ON public.products FOR SELECT TO authenticated
  USING (
    (status IN ('published','sold') AND EXISTS (SELECT 1 FROM public.merchants m WHERE m.id = merchant_id AND m.verification_status = 'approved' AND m.is_available))
    OR EXISTS (SELECT 1 FROM public.merchants m WHERE m.id = merchant_id AND m.user_id = (SELECT auth.uid()))
    OR private.is_platform_admin()
  );
