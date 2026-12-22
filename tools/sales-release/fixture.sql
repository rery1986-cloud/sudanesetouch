-- Minimal, synthetic Supabase-compatible prerequisite schema for the six sales migrations.
-- This is NOT a production schema dump and contains no real users or credentials.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

CREATE TABLE public.test_platform_admins (user_id uuid PRIMARY KEY REFERENCES auth.users(id));
CREATE OR REPLACE FUNCTION private.is_platform_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.test_platform_admins a WHERE a.user_id = auth.uid())
$$;

CREATE TABLE public.merchants (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id),
  business_name text NOT NULL,
  verification_status text NOT NULL DEFAULT 'approved',
  is_available boolean NOT NULL DEFAULT true
);
CREATE TABLE public.products (
  id uuid PRIMARY KEY,
  merchant_id uuid NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
  name text NOT NULL,
  currency text NOT NULL DEFAULT 'SAR',
  status text NOT NULL DEFAULT 'published'
);
CREATE TABLE public.service_providers (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users(id), display_name text NOT NULL DEFAULT 'Provider fixture');
CREATE TABLE public.service_offers (id uuid PRIMARY KEY, provider_id uuid NOT NULL REFERENCES public.service_providers(id));
CREATE TABLE public.bookings (id uuid PRIMARY KEY);
CREATE TABLE public.customers (id uuid PRIMARY KEY);

GRANT USAGE ON SCHEMA public, auth, private TO anon, authenticated;
GRANT SELECT ON public.merchants, public.products, public.service_providers, public.service_offers, public.bookings, public.customers TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
REVOKE ALL ON FUNCTION private.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_platform_admin() TO authenticated;

INSERT INTO auth.users(id) VALUES
 ('00000000-0000-0000-0000-0000000000a1'),
 ('00000000-0000-0000-0000-0000000000b1'),
 ('00000000-0000-0000-0000-0000000000b2'),
 ('00000000-0000-0000-0000-0000000000c1');
INSERT INTO public.test_platform_admins(user_id) VALUES ('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.merchants(id,user_id,business_name) VALUES
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1','متجر الاختبار الأول'),
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000b2','متجر الاختبار الثاني');
INSERT INTO public.products(id,merchant_id,name,currency,status) VALUES
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','منتج تجريبي أ','SAR','published'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','منتج تجريبي ب','SAR','published'),
 ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','منتج متجر آخر','SAR','published');
