-- Run against an isolated Supabase/Postgres test database after applying migrations.
-- All fixture writes are rolled back; never run against production.
BEGIN;

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  'f0000000-0000-4000-8000-000000000079', 'authenticated', 'authenticated',
  'test-referrer-g79@example.invalid', 'test-only', now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"account_type":"merchant","role":"merchant","full_name":"TEST Merchant G79"}'::jsonb,
  now(), now()
);

INSERT INTO auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
(
  'f0000000-0000-4000-8000-000000000080', 'authenticated', 'authenticated',
  'test-invitee-one-g79@example.invalid', 'test-only', now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"account_type":"client","role":"client","full_name":"TEST Invitee One","registration_source":"referral","referred_by":"f0000000-0000-4000-8000-000000000079"}'::jsonb,
  now(), now()
),
(
  'f0000000-0000-4000-8000-000000000081', 'authenticated', 'authenticated',
  'test-invitee-two-g79@example.invalid', 'test-only', now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"account_type":"client","role":"client","full_name":"TEST Invitee Two","registration_source":"referral","referred_by":"f0000000-0000-4000-8000-000000000079"}'::jsonb,
  now(), now()
);

INSERT INTO public.merchant_referral_discount_tiers (min_referrals, discount_percent, is_active)
VALUES (1, 5, true), (2, 10, true)
ON CONFLICT (min_referrals) DO UPDATE SET discount_percent = EXCLUDED.discount_percent, is_active = true;

DO $$
DECLARE n integer; pct numeric;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.merchants
    WHERE user_id = 'f0000000-0000-4000-8000-000000000079'
  ) THEN RAISE EXCEPTION 'TEST merchant profile was not provisioned'; END IF;

  SELECT count(*)::integer INTO n
  FROM public.merchant_referrals r
  JOIN public.profiles p ON p.id = r.referred_user_id
  WHERE r.merchant_user_id = 'f0000000-0000-4000-8000-000000000079'
    AND p.profile_completed AND p.account_status = 'active';
  IF n <> 2 THEN RAISE EXCEPTION 'Expected 2 completed referrals, got %', n; END IF;

  SELECT d.referral_count, d.discount_percent INTO n, pct
  FROM private.merchant_referral_discount('f0000000-0000-4000-8000-000000000079') d;
  IF n <> 2 OR pct <> 10 THEN
    RAISE EXCEPTION 'Expected referral discount 2 / 10%%, got % / %', n, pct;
  END IF;

  IF round(549 * (1 - pct / 100), 2) <> 494.10 THEN
    RAISE EXCEPTION 'Expected annual price 494.10 after 10%% discount';
  END IF;
END;
$$;

ROLLBACK;
