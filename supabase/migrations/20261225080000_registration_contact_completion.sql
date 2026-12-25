-- Require durable private contact details for new public accounts only.
-- Existing accounts retain their current access state; no historical rows are backfilled.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS registration_contact_required boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  requested_type text;
  source_value text;
  user_name text;
  user_phone text;
  user_city text;
  user_district text;
  user_specialty text;
  user_country_code text;
  user_country_name text;
  contact_complete boolean;
  referrer uuid;
BEGIN
  requested_type := lower(coalesce(
    nullif(NEW.raw_user_meta_data ->> 'account_type', ''),
    CASE lower(coalesce(NEW.raw_user_meta_data ->> 'role', ''))
      WHEN 'provider' THEN 'service_provider'
      WHEN 'merchant' THEN 'merchant'
      ELSE 'client'
    END));
  IF requested_type NOT IN ('client', 'service_provider', 'merchant') THEN
    requested_type := 'client';
  END IF;

  source_value := lower(coalesce(NEW.raw_user_meta_data ->> 'registration_source', 'direct'));
  IF source_value NOT IN ('direct','admin_invite','provider_invite','customer_invite','referral') THEN
    source_value := 'direct';
  END IF;

  user_name := nullif(btrim(coalesce(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', '')), '');
  user_phone := nullif(btrim(coalesce(NEW.raw_user_meta_data ->> 'phone', NEW.raw_user_meta_data ->> 'phone_private', '')), '');
  user_city := nullif(btrim(coalesce(NEW.raw_user_meta_data ->> 'city', '')), '');
  user_district := nullif(btrim(coalesce(NEW.raw_user_meta_data ->> 'district', '')), '');
  user_specialty := nullif(btrim(coalesce(NEW.raw_user_meta_data ->> 'specialty', '')), '');
  user_country_code := nullif(upper(btrim(coalesce(NEW.raw_user_meta_data ->> 'country_code', ''))), '');
  user_country_name := nullif(btrim(coalesce(NEW.raw_user_meta_data ->> 'country_name', '')), '');

  contact_complete :=
    source_value = 'admin_invite'
    OR (
      coalesce(user_phone ~ '^\+[1-9][0-9]{7,14}

  referrer := CASE
    WHEN coalesce(NEW.raw_user_meta_data ->> 'referred_by','') ~* '^[0-9a-f-]{36}$'
      THEN (NEW.raw_user_meta_data ->> 'referred_by')::uuid
    ELSE NULL
  END;

  INSERT INTO public.profiles
    (id, email, full_name, account_type, phone, phone_private, city, district, specialty,
     approval_status, account_status, registration_source, referred_by, country_code, country_name,
     profile_completed, registration_contact_required, last_login_at)
  VALUES
    (NEW.id, lower(NEW.email), user_name, requested_type, NULL, user_phone, user_city, user_district,
     user_specialty,
     CASE WHEN requested_type IN ('service_provider','merchant') THEN 'pending' ELSE 'approved' END,
     CASE WHEN user_name IS NULL THEN 'incomplete' ELSE 'active' END,
     source_value, referrer, user_country_code, user_country_name,
     contact_complete, NOT contact_complete, NEW.last_sign_in_at)
  ON CONFLICT (id) DO UPDATE SET
    email = coalesce(EXCLUDED.email, public.profiles.email),
    full_name = coalesce(EXCLUDED.full_name, public.profiles.full_name),
    account_type = EXCLUDED.account_type,
    phone_private = coalesce(EXCLUDED.phone_private, public.profiles.phone_private),
    city = coalesce(EXCLUDED.city, public.profiles.city),
    district = coalesce(EXCLUDED.district, public.profiles.district),
    specialty = coalesce(EXCLUDED.specialty, public.profiles.specialty),
    country_code = coalesce(EXCLUDED.country_code, public.profiles.country_code),
    country_name = coalesce(EXCLUDED.country_name, public.profiles.country_name),
    registration_source = CASE WHEN public.profiles.registration_source = 'direct' THEN EXCLUDED.registration_source ELSE public.profiles.registration_source END,
    referred_by = coalesce(public.profiles.referred_by, EXCLUDED.referred_by),
    approval_status = EXCLUDED.approval_status,
    account_status = CASE WHEN public.profiles.account_status = 'suspended' THEN 'suspended' ELSE EXCLUDED.account_status END,
    profile_completed = public.profiles.profile_completed OR EXCLUDED.profile_completed,
    registration_contact_required = CASE WHEN EXCLUDED.profile_completed THEN false ELSE public.profiles.registration_contact_required END,
    last_login_at = coalesce(EXCLUDED.last_login_at, public.profiles.last_login_at),
    updated_at = now();

  IF requested_type = 'client' THEN
    INSERT INTO public.customers (user_id) VALUES (NEW.id) ON CONFLICT (user_id) DO NOTHING;
  ELSIF requested_type = 'service_provider' THEN
    INSERT INTO public.service_providers
      (user_id, display_name, bio, service_categories, city, district, verification_status)
    VALUES
      (NEW.id, coalesce(user_name, split_part(coalesce(NEW.email, 'مقدم خدمة'), '@', 1)),
       nullif(NEW.raw_user_meta_data ->> 'service_description',''),
       CASE WHEN user_specialty IS NULL THEN '{}'::text[] ELSE ARRAY[user_specialty] END,
       user_city, user_district, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET
      display_name = coalesce(EXCLUDED.display_name, public.service_providers.display_name),
      bio = coalesce(EXCLUDED.bio, public.service_providers.bio),
      service_categories = CASE WHEN cardinality(EXCLUDED.service_categories) > 0 THEN EXCLUDED.service_categories ELSE public.service_providers.service_categories END,
      city = coalesce(EXCLUDED.city, public.service_providers.city),
      district = coalesce(EXCLUDED.district, public.service_providers.district);
  ELSIF requested_type = 'merchant' THEN
    INSERT INTO public.merchants
      (user_id, display_name, business_name, description, city, district, verification_status)
    VALUES
      (NEW.id, coalesce(user_name, split_part(coalesce(NEW.email, 'تاجر'), '@', 1)),
       user_name, nullif(NEW.raw_user_meta_data ->> 'business_description',''),
       user_city, user_district, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET
      display_name = coalesce(EXCLUDED.display_name, public.merchants.display_name),
      business_name = coalesce(EXCLUDED.business_name, public.merchants.business_name),
      description = coalesce(EXCLUDED.description, public.merchants.description),
      city = coalesce(EXCLUDED.city, public.merchants.city),
      district = coalesce(EXCLUDED.district, public.merchants.district);
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_my_registration(
  p_phone text,
  p_country_code text,
  p_country_name text,
  p_city text,
  p_account_type text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  actor uuid := (SELECT auth.uid());
  normalized_phone text;
  country_code_value text := upper(btrim(coalesce(p_country_code, '')));
  country_name_value text := btrim(coalesce(p_country_name, ''));
  city_value text := btrim(coalesce(p_city, ''));
  profile_row public.profiles%ROWTYPE;
  type_value text;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'authentication required' USING errcode = '42501'; END IF;

  normalized_phone := translate(
    btrim(coalesce(p_phone, '')),
    '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
    '01234567890123456789'
  );
  normalized_phone := regexp_replace(normalized_phone, '[[:space:]().-]', '', 'g');
  IF left(normalized_phone, 2) = '00' THEN
    normalized_phone := '+' || substr(normalized_phone, 3);
  END IF;

  IF normalized_phone !~ '^\+[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'invalid international mobile number';
  END IF;
  IF country_code_value !~ '^[A-Z]{2}$' OR country_name_value = '' THEN
    RAISE EXCEPTION 'country is required';
  END IF;
  IF city_value = '' OR lower(city_value) = 'كل المدن' THEN
    RAISE EXCEPTION 'city is required';
  END IF;

  SELECT * INTO profile_row FROM public.profiles WHERE id = actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'profile not found'; END IF;
  IF NOT profile_row.registration_contact_required THEN
    RAISE EXCEPTION 'registration already completed';
  END IF;
  IF profile_row.role IN ('admin','moderator')
     OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = actor)
     OR EXISTS (SELECT 1 FROM public.admin_accounts WHERE user_id = actor) THEN
    RAISE EXCEPTION 'privileged accounts cannot use public registration completion';
  END IF;

  type_value := coalesce(nullif(lower(btrim(p_account_type)), ''),
    CASE profile_row.account_type WHEN 'service_provider' THEN 'provider' ELSE profile_row.account_type END);
  IF type_value NOT IN ('client','provider','merchant') THEN
    RAISE EXCEPTION 'invalid account type';
  END IF;

  UPDATE public.profiles
     SET phone_private = normalized_phone,
         country_code = country_code_value,
         country_name = country_name_value,
         city = city_value,
         account_type = CASE WHEN type_value = 'provider' THEN 'service_provider' ELSE type_value END,
         role = type_value,
         approval_status = CASE WHEN type_value IN ('provider','merchant') THEN 'pending' ELSE 'approved' END,
         profile_completed = true,
         registration_contact_required = false,
         updated_at = now()
   WHERE id = actor;

  IF type_value = 'client' THEN
    INSERT INTO public.customers (user_id) VALUES (actor) ON CONFLICT (user_id) DO NOTHING;
  ELSIF type_value = 'provider' THEN
    INSERT INTO public.service_providers
      (user_id, display_name, service_categories, city, verification_status)
    VALUES (actor, coalesce(nullif(profile_row.full_name,''), 'مقدم خدمة'), '{}'::text[], city_value, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET city = EXCLUDED.city;
  ELSIF type_value = 'merchant' THEN
    INSERT INTO public.merchants
      (user_id, display_name, city, verification_status)
    VALUES (actor, coalesce(nullif(profile_row.full_name,''), 'تاجر'), city_value, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET city = EXCLUDED.city;
  END IF;

  RETURN jsonb_build_object('completed', true, 'account_type', type_value);
END;
$function$;

REVOKE ALL ON FUNCTION public.complete_my_registration(text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_my_registration(text,text,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_private_contact()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT coalesce(p.phone_private, p.phone)
    FROM public.profiles p
   WHERE p.id = (SELECT auth.uid());
$function$;
REVOKE ALL ON FUNCTION public.get_my_private_contact() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_private_contact() TO authenticated;

-- Keep the existing staff/profile row scope but remove direct phone_private access
-- for every authenticated client, including regional staff. Authorized admin RPCs
-- continue to return the number after their existing platform-admin checks.
DO $grant_profile_columns$
DECLARE
  readable_columns text;
BEGIN
  EXECUTE 'REVOKE SELECT ON public.profiles FROM authenticated';
  EXECUTE 'REVOKE SELECT (phone, phone_private) ON public.profiles FROM authenticated';
  SELECT string_agg(format('%I', a.attname), ', ' ORDER BY a.attnum)
    INTO readable_columns
    FROM pg_attribute a
   WHERE a.attrelid = 'public.profiles'::regclass
     AND a.attnum > 0
     AND NOT a.attisdropped
     AND a.attname NOT IN ('phone', 'phone_private');
  IF readable_columns IS NOT NULL THEN
    EXECUTE 'GRANT SELECT (' || readable_columns || ') ON public.profiles TO authenticated';
  END IF;
END;
$grant_profile_columns$;

-- A registration phone is never a provider/store contact number. Keep the
-- existing business contact fields untouched and retain their independent controls.
CREATE OR REPLACE FUNCTION public.my_chat_names()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  result jsonb;
  actor uuid := (SELECT auth.uid());
BEGIN
  IF actor IS NULL THEN RETURN '[]'::jsonb; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO result
  FROM (
    SELECT c.id,
      CASE WHEN c.customer_user_id = actor
           THEN coalesce(nullif(btrim(sp.display_name), ''), nullif(btrim(pp.full_name), ''))
           ELSE CASE WHEN EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = c.customer_user_id)
                     THEN 'الإدارة' ELSE nullif(btrim(cp.full_name), '') END END AS other_name,
      CASE WHEN c.customer_user_id = actor
           THEN nullif(btrim(coalesce(sp.city, pp.city)), '')
           ELSE CASE WHEN EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = c.customer_user_id)
                     THEN NULL ELSE nullif(btrim(cp.city), '') END END AS other_city,
      CASE WHEN c.customer_user_id = actor
           THEN nullif(btrim(coalesce(sp.district, pp.district)), '')
           ELSE CASE WHEN EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = c.customer_user_id)
                     THEN NULL ELSE nullif(btrim(cp.district), '') END END AS other_district,
      CASE WHEN c.customer_user_id = actor THEN sp.avatar_url ELSE NULL END AS other_avatar,
      CASE WHEN EXISTS (
        SELECT 1 FROM public.bookings b
        JOIN public.customers cu ON cu.id = b.customer_id
        WHERE b.provider_id = c.provider_id
          AND cu.user_id = c.customer_user_id
          AND b.status IN ('confirmed','in_progress','completed')
      )
      THEN CASE WHEN c.customer_user_id = actor THEN sp.contact_phone ELSE NULL END
      ELSE NULL END AS other_phone
    FROM public.conversations c
    LEFT JOIN public.profiles cp ON cp.id = c.customer_user_id
    LEFT JOIN public.profiles pp ON pp.id = c.provider_user_id
    LEFT JOIN public.service_providers sp ON sp.id = c.provider_id
    WHERE c.kind = 'direct' AND actor IN (c.customer_user_id, c.provider_user_id)
    ORDER BY c.last_message_at DESC
    LIMIT 100
  ) t;
  RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.my_chat_names() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_chat_names() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_convert_client_to_merchant(
  p_user_id uuid,
  p_business_name text,
  p_city text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  business_name_value text;
  merchant_id_value uuid;
  account_type_value text;
  role_value text;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  business_name_value := left(btrim(coalesce(p_business_name, '')), 100);
  IF business_name_value = '' THEN RAISE EXCEPTION 'name required'; END IF;

  SELECT p.account_type, p.role INTO account_type_value, role_value
    FROM public.profiles p WHERE p.id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'user not found'; END IF;
  IF account_type_value IS DISTINCT FROM 'client' OR role_value IS DISTINCT FROM 'client' THEN
    RAISE EXCEPTION 'only a client account can be converted';
  END IF;
  IF EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'admin account';
  END IF;

  UPDATE public.profiles
     SET account_type = 'merchant', role = 'merchant', approval_status = 'pending', updated_at = now()
   WHERE id = p_user_id;

  SELECT m.id INTO merchant_id_value FROM public.merchants m WHERE m.user_id = p_user_id;
  IF merchant_id_value IS NULL THEN
    INSERT INTO public.merchants (user_id, display_name, business_name, city, verification_status, is_available)
    VALUES (p_user_id, business_name_value, business_name_value,
      nullif(left(btrim(coalesce(p_city, '')), 80), ''), 'approved', true)
    RETURNING id INTO merchant_id_value;
  ELSE
    UPDATE public.merchants
       SET business_name = business_name_value,
           city = nullif(left(btrim(coalesce(p_city, '')), 80), ''),
           verification_status = 'approved',
           is_available = true
     WHERE id = merchant_id_value;
  END IF;
  RETURN merchant_id_value;
END;
$function$;
, false)
      AND coalesce(user_country_code ~ '^[A-Z]{2}

  referrer := CASE
    WHEN coalesce(NEW.raw_user_meta_data ->> 'referred_by','') ~* '^[0-9a-f-]{36}$'
      THEN (NEW.raw_user_meta_data ->> 'referred_by')::uuid
    ELSE NULL
  END;

  INSERT INTO public.profiles
    (id, email, full_name, account_type, phone, phone_private, city, district, specialty,
     approval_status, account_status, registration_source, referred_by, country_code, country_name,
     profile_completed, registration_contact_required, last_login_at)
  VALUES
    (NEW.id, lower(NEW.email), user_name, requested_type, NULL, user_phone, user_city, user_district,
     user_specialty,
     CASE WHEN requested_type IN ('service_provider','merchant') THEN 'pending' ELSE 'approved' END,
     CASE WHEN user_name IS NULL THEN 'incomplete' ELSE 'active' END,
     source_value, referrer, user_country_code, user_country_name,
     contact_complete, NOT contact_complete, NEW.last_sign_in_at)
  ON CONFLICT (id) DO UPDATE SET
    email = coalesce(EXCLUDED.email, public.profiles.email),
    full_name = coalesce(EXCLUDED.full_name, public.profiles.full_name),
    account_type = EXCLUDED.account_type,
    phone_private = coalesce(EXCLUDED.phone_private, public.profiles.phone_private),
    city = coalesce(EXCLUDED.city, public.profiles.city),
    district = coalesce(EXCLUDED.district, public.profiles.district),
    specialty = coalesce(EXCLUDED.specialty, public.profiles.specialty),
    country_code = coalesce(EXCLUDED.country_code, public.profiles.country_code),
    country_name = coalesce(EXCLUDED.country_name, public.profiles.country_name),
    registration_source = CASE WHEN public.profiles.registration_source = 'direct' THEN EXCLUDED.registration_source ELSE public.profiles.registration_source END,
    referred_by = coalesce(public.profiles.referred_by, EXCLUDED.referred_by),
    approval_status = EXCLUDED.approval_status,
    account_status = CASE WHEN public.profiles.account_status = 'suspended' THEN 'suspended' ELSE EXCLUDED.account_status END,
    profile_completed = public.profiles.profile_completed OR EXCLUDED.profile_completed,
    registration_contact_required = CASE WHEN EXCLUDED.profile_completed THEN false ELSE public.profiles.registration_contact_required END,
    last_login_at = coalesce(EXCLUDED.last_login_at, public.profiles.last_login_at),
    updated_at = now();

  IF requested_type = 'client' THEN
    INSERT INTO public.customers (user_id) VALUES (NEW.id) ON CONFLICT (user_id) DO NOTHING;
  ELSIF requested_type = 'service_provider' THEN
    INSERT INTO public.service_providers
      (user_id, display_name, bio, service_categories, city, district, verification_status)
    VALUES
      (NEW.id, coalesce(user_name, split_part(coalesce(NEW.email, 'مقدم خدمة'), '@', 1)),
       nullif(NEW.raw_user_meta_data ->> 'service_description',''),
       CASE WHEN user_specialty IS NULL THEN '{}'::text[] ELSE ARRAY[user_specialty] END,
       user_city, user_district, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET
      display_name = coalesce(EXCLUDED.display_name, public.service_providers.display_name),
      bio = coalesce(EXCLUDED.bio, public.service_providers.bio),
      service_categories = CASE WHEN cardinality(EXCLUDED.service_categories) > 0 THEN EXCLUDED.service_categories ELSE public.service_providers.service_categories END,
      city = coalesce(EXCLUDED.city, public.service_providers.city),
      district = coalesce(EXCLUDED.district, public.service_providers.district);
  ELSIF requested_type = 'merchant' THEN
    INSERT INTO public.merchants
      (user_id, display_name, business_name, description, city, district, verification_status)
    VALUES
      (NEW.id, coalesce(user_name, split_part(coalesce(NEW.email, 'تاجر'), '@', 1)),
       user_name, nullif(NEW.raw_user_meta_data ->> 'business_description',''),
       user_city, user_district, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET
      display_name = coalesce(EXCLUDED.display_name, public.merchants.display_name),
      business_name = coalesce(EXCLUDED.business_name, public.merchants.business_name),
      description = coalesce(EXCLUDED.description, public.merchants.description),
      city = coalesce(EXCLUDED.city, public.merchants.city),
      district = coalesce(EXCLUDED.district, public.merchants.district);
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_my_registration(
  p_phone text,
  p_country_code text,
  p_country_name text,
  p_city text,
  p_account_type text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  actor uuid := (SELECT auth.uid());
  normalized_phone text;
  country_code_value text := upper(btrim(coalesce(p_country_code, '')));
  country_name_value text := btrim(coalesce(p_country_name, ''));
  city_value text := btrim(coalesce(p_city, ''));
  profile_row public.profiles%ROWTYPE;
  type_value text;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'authentication required' USING errcode = '42501'; END IF;

  normalized_phone := translate(
    btrim(coalesce(p_phone, '')),
    '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
    '01234567890123456789'
  );
  normalized_phone := regexp_replace(normalized_phone, '[[:space:]().-]', '', 'g');
  IF left(normalized_phone, 2) = '00' THEN
    normalized_phone := '+' || substr(normalized_phone, 3);
  END IF;

  IF normalized_phone !~ '^\+[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'invalid international mobile number';
  END IF;
  IF country_code_value !~ '^[A-Z]{2}$' OR country_name_value = '' THEN
    RAISE EXCEPTION 'country is required';
  END IF;
  IF city_value = '' OR lower(city_value) = 'كل المدن' THEN
    RAISE EXCEPTION 'city is required';
  END IF;

  SELECT * INTO profile_row FROM public.profiles WHERE id = actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'profile not found'; END IF;
  IF NOT profile_row.registration_contact_required THEN
    RAISE EXCEPTION 'registration already completed';
  END IF;
  IF profile_row.role IN ('admin','moderator')
     OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = actor)
     OR EXISTS (SELECT 1 FROM public.admin_accounts WHERE user_id = actor) THEN
    RAISE EXCEPTION 'privileged accounts cannot use public registration completion';
  END IF;

  type_value := coalesce(nullif(lower(btrim(p_account_type)), ''),
    CASE profile_row.account_type WHEN 'service_provider' THEN 'provider' ELSE profile_row.account_type END);
  IF type_value NOT IN ('client','provider','merchant') THEN
    RAISE EXCEPTION 'invalid account type';
  END IF;

  UPDATE public.profiles
     SET phone_private = normalized_phone,
         country_code = country_code_value,
         country_name = country_name_value,
         city = city_value,
         account_type = CASE WHEN type_value = 'provider' THEN 'service_provider' ELSE type_value END,
         role = type_value,
         approval_status = CASE WHEN type_value IN ('provider','merchant') THEN 'pending' ELSE 'approved' END,
         profile_completed = true,
         registration_contact_required = false,
         updated_at = now()
   WHERE id = actor;

  IF type_value = 'client' THEN
    INSERT INTO public.customers (user_id) VALUES (actor) ON CONFLICT (user_id) DO NOTHING;
  ELSIF type_value = 'provider' THEN
    INSERT INTO public.service_providers
      (user_id, display_name, service_categories, city, verification_status)
    VALUES (actor, coalesce(nullif(profile_row.full_name,''), 'مقدم خدمة'), '{}'::text[], city_value, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET city = EXCLUDED.city;
  ELSIF type_value = 'merchant' THEN
    INSERT INTO public.merchants
      (user_id, display_name, city, verification_status)
    VALUES (actor, coalesce(nullif(profile_row.full_name,''), 'تاجر'), city_value, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET city = EXCLUDED.city;
  END IF;

  RETURN jsonb_build_object('completed', true, 'account_type', type_value);
END;
$function$;

REVOKE ALL ON FUNCTION public.complete_my_registration(text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_my_registration(text,text,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_private_contact()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT coalesce(p.phone_private, p.phone)
    FROM public.profiles p
   WHERE p.id = (SELECT auth.uid());
$function$;
REVOKE ALL ON FUNCTION public.get_my_private_contact() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_private_contact() TO authenticated;

-- Keep the existing staff/profile row scope but remove direct phone_private access
-- for every authenticated client, including regional staff. Authorized admin RPCs
-- continue to return the number after their existing platform-admin checks.
DO $grant_profile_columns$
DECLARE
  readable_columns text;
BEGIN
  EXECUTE 'REVOKE SELECT ON public.profiles FROM authenticated';
  EXECUTE 'REVOKE SELECT (phone, phone_private) ON public.profiles FROM authenticated';
  SELECT string_agg(format('%I', a.attname), ', ' ORDER BY a.attnum)
    INTO readable_columns
    FROM pg_attribute a
   WHERE a.attrelid = 'public.profiles'::regclass
     AND a.attnum > 0
     AND NOT a.attisdropped
     AND a.attname NOT IN ('phone', 'phone_private');
  IF readable_columns IS NOT NULL THEN
    EXECUTE 'GRANT SELECT (' || readable_columns || ') ON public.profiles TO authenticated';
  END IF;
END;
$grant_profile_columns$;

-- A registration phone is never a provider/store contact number. Keep the
-- existing business contact fields untouched and retain their independent controls.
CREATE OR REPLACE FUNCTION public.my_chat_names()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  result jsonb;
  actor uuid := (SELECT auth.uid());
BEGIN
  IF actor IS NULL THEN RETURN '[]'::jsonb; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO result
  FROM (
    SELECT c.id,
      CASE WHEN c.customer_user_id = actor
           THEN coalesce(nullif(btrim(sp.display_name), ''), nullif(btrim(pp.full_name), ''))
           ELSE CASE WHEN EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = c.customer_user_id)
                     THEN 'الإدارة' ELSE nullif(btrim(cp.full_name), '') END END AS other_name,
      CASE WHEN c.customer_user_id = actor
           THEN nullif(btrim(coalesce(sp.city, pp.city)), '')
           ELSE CASE WHEN EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = c.customer_user_id)
                     THEN NULL ELSE nullif(btrim(cp.city), '') END END AS other_city,
      CASE WHEN c.customer_user_id = actor
           THEN nullif(btrim(coalesce(sp.district, pp.district)), '')
           ELSE CASE WHEN EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = c.customer_user_id)
                     THEN NULL ELSE nullif(btrim(cp.district), '') END END AS other_district,
      CASE WHEN c.customer_user_id = actor THEN sp.avatar_url ELSE NULL END AS other_avatar,
      CASE WHEN EXISTS (
        SELECT 1 FROM public.bookings b
        JOIN public.customers cu ON cu.id = b.customer_id
        WHERE b.provider_id = c.provider_id
          AND cu.user_id = c.customer_user_id
          AND b.status IN ('confirmed','in_progress','completed')
      )
      THEN CASE WHEN c.customer_user_id = actor THEN sp.contact_phone ELSE NULL END
      ELSE NULL END AS other_phone
    FROM public.conversations c
    LEFT JOIN public.profiles cp ON cp.id = c.customer_user_id
    LEFT JOIN public.profiles pp ON pp.id = c.provider_user_id
    LEFT JOIN public.service_providers sp ON sp.id = c.provider_id
    WHERE c.kind = 'direct' AND actor IN (c.customer_user_id, c.provider_user_id)
    ORDER BY c.last_message_at DESC
    LIMIT 100
  ) t;
  RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.my_chat_names() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_chat_names() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_convert_client_to_merchant(
  p_user_id uuid,
  p_business_name text,
  p_city text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  business_name_value text;
  merchant_id_value uuid;
  account_type_value text;
  role_value text;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  business_name_value := left(btrim(coalesce(p_business_name, '')), 100);
  IF business_name_value = '' THEN RAISE EXCEPTION 'name required'; END IF;

  SELECT p.account_type, p.role INTO account_type_value, role_value
    FROM public.profiles p WHERE p.id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'user not found'; END IF;
  IF account_type_value IS DISTINCT FROM 'client' OR role_value IS DISTINCT FROM 'client' THEN
    RAISE EXCEPTION 'only a client account can be converted';
  END IF;
  IF EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'admin account';
  END IF;

  UPDATE public.profiles
     SET account_type = 'merchant', role = 'merchant', approval_status = 'pending', updated_at = now()
   WHERE id = p_user_id;

  SELECT m.id INTO merchant_id_value FROM public.merchants m WHERE m.user_id = p_user_id;
  IF merchant_id_value IS NULL THEN
    INSERT INTO public.merchants (user_id, display_name, business_name, city, verification_status, is_available)
    VALUES (p_user_id, business_name_value, business_name_value,
      nullif(left(btrim(coalesce(p_city, '')), 80), ''), 'approved', true)
    RETURNING id INTO merchant_id_value;
  ELSE
    UPDATE public.merchants
       SET business_name = business_name_value,
           city = nullif(left(btrim(coalesce(p_city, '')), 80), ''),
           verification_status = 'approved',
           is_available = true
     WHERE id = merchant_id_value;
  END IF;
  RETURN merchant_id_value;
END;
$function$;
, false)
      AND user_country_name IS NOT NULL
      AND user_city IS NOT NULL
      AND lower(user_city) <> 'كل المدن'
    );

  referrer := CASE
    WHEN coalesce(NEW.raw_user_meta_data ->> 'referred_by','') ~* '^[0-9a-f-]{36}$'
      THEN (NEW.raw_user_meta_data ->> 'referred_by')::uuid
    ELSE NULL
  END;

  INSERT INTO public.profiles
    (id, email, full_name, account_type, phone, phone_private, city, district, specialty,
     approval_status, account_status, registration_source, referred_by, country_code, country_name,
     profile_completed, registration_contact_required, last_login_at)
  VALUES
    (NEW.id, lower(NEW.email), user_name, requested_type, NULL, user_phone, user_city, user_district,
     user_specialty,
     CASE WHEN requested_type IN ('service_provider','merchant') THEN 'pending' ELSE 'approved' END,
     CASE WHEN user_name IS NULL THEN 'incomplete' ELSE 'active' END,
     source_value, referrer, user_country_code, user_country_name,
     contact_complete, NOT contact_complete, NEW.last_sign_in_at)
  ON CONFLICT (id) DO UPDATE SET
    email = coalesce(EXCLUDED.email, public.profiles.email),
    full_name = coalesce(EXCLUDED.full_name, public.profiles.full_name),
    account_type = EXCLUDED.account_type,
    phone_private = coalesce(EXCLUDED.phone_private, public.profiles.phone_private),
    city = coalesce(EXCLUDED.city, public.profiles.city),
    district = coalesce(EXCLUDED.district, public.profiles.district),
    specialty = coalesce(EXCLUDED.specialty, public.profiles.specialty),
    country_code = coalesce(EXCLUDED.country_code, public.profiles.country_code),
    country_name = coalesce(EXCLUDED.country_name, public.profiles.country_name),
    registration_source = CASE WHEN public.profiles.registration_source = 'direct' THEN EXCLUDED.registration_source ELSE public.profiles.registration_source END,
    referred_by = coalesce(public.profiles.referred_by, EXCLUDED.referred_by),
    approval_status = EXCLUDED.approval_status,
    account_status = CASE WHEN public.profiles.account_status = 'suspended' THEN 'suspended' ELSE EXCLUDED.account_status END,
    profile_completed = public.profiles.profile_completed OR EXCLUDED.profile_completed,
    registration_contact_required = CASE WHEN EXCLUDED.profile_completed THEN false ELSE public.profiles.registration_contact_required END,
    last_login_at = coalesce(EXCLUDED.last_login_at, public.profiles.last_login_at),
    updated_at = now();

  IF requested_type = 'client' THEN
    INSERT INTO public.customers (user_id) VALUES (NEW.id) ON CONFLICT (user_id) DO NOTHING;
  ELSIF requested_type = 'service_provider' THEN
    INSERT INTO public.service_providers
      (user_id, display_name, bio, service_categories, city, district, verification_status)
    VALUES
      (NEW.id, coalesce(user_name, split_part(coalesce(NEW.email, 'مقدم خدمة'), '@', 1)),
       nullif(NEW.raw_user_meta_data ->> 'service_description',''),
       CASE WHEN user_specialty IS NULL THEN '{}'::text[] ELSE ARRAY[user_specialty] END,
       user_city, user_district, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET
      display_name = coalesce(EXCLUDED.display_name, public.service_providers.display_name),
      bio = coalesce(EXCLUDED.bio, public.service_providers.bio),
      service_categories = CASE WHEN cardinality(EXCLUDED.service_categories) > 0 THEN EXCLUDED.service_categories ELSE public.service_providers.service_categories END,
      city = coalesce(EXCLUDED.city, public.service_providers.city),
      district = coalesce(EXCLUDED.district, public.service_providers.district);
  ELSIF requested_type = 'merchant' THEN
    INSERT INTO public.merchants
      (user_id, display_name, business_name, description, city, district, verification_status)
    VALUES
      (NEW.id, coalesce(user_name, split_part(coalesce(NEW.email, 'تاجر'), '@', 1)),
       user_name, nullif(NEW.raw_user_meta_data ->> 'business_description',''),
       user_city, user_district, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET
      display_name = coalesce(EXCLUDED.display_name, public.merchants.display_name),
      business_name = coalesce(EXCLUDED.business_name, public.merchants.business_name),
      description = coalesce(EXCLUDED.description, public.merchants.description),
      city = coalesce(EXCLUDED.city, public.merchants.city),
      district = coalesce(EXCLUDED.district, public.merchants.district);
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_my_registration(
  p_phone text,
  p_country_code text,
  p_country_name text,
  p_city text,
  p_account_type text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  actor uuid := (SELECT auth.uid());
  normalized_phone text;
  country_code_value text := upper(btrim(coalesce(p_country_code, '')));
  country_name_value text := btrim(coalesce(p_country_name, ''));
  city_value text := btrim(coalesce(p_city, ''));
  profile_row public.profiles%ROWTYPE;
  type_value text;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'authentication required' USING errcode = '42501'; END IF;

  normalized_phone := translate(
    btrim(coalesce(p_phone, '')),
    '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
    '01234567890123456789'
  );
  normalized_phone := regexp_replace(normalized_phone, '[[:space:]().-]', '', 'g');
  IF left(normalized_phone, 2) = '00' THEN
    normalized_phone := '+' || substr(normalized_phone, 3);
  END IF;

  IF normalized_phone !~ '^\+[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'invalid international mobile number';
  END IF;
  IF country_code_value !~ '^[A-Z]{2}$' OR country_name_value = '' THEN
    RAISE EXCEPTION 'country is required';
  END IF;
  IF city_value = '' OR lower(city_value) = 'كل المدن' THEN
    RAISE EXCEPTION 'city is required';
  END IF;

  SELECT * INTO profile_row FROM public.profiles WHERE id = actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'profile not found'; END IF;
  IF NOT profile_row.registration_contact_required THEN
    RAISE EXCEPTION 'registration already completed';
  END IF;
  IF profile_row.role IN ('admin','moderator')
     OR EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = actor)
     OR EXISTS (SELECT 1 FROM public.admin_accounts WHERE user_id = actor) THEN
    RAISE EXCEPTION 'privileged accounts cannot use public registration completion';
  END IF;

  type_value := coalesce(nullif(lower(btrim(p_account_type)), ''),
    CASE profile_row.account_type WHEN 'service_provider' THEN 'provider' ELSE profile_row.account_type END);
  IF type_value NOT IN ('client','provider','merchant') THEN
    RAISE EXCEPTION 'invalid account type';
  END IF;

  UPDATE public.profiles
     SET phone_private = normalized_phone,
         country_code = country_code_value,
         country_name = country_name_value,
         city = city_value,
         account_type = CASE WHEN type_value = 'provider' THEN 'service_provider' ELSE type_value END,
         role = type_value,
         approval_status = CASE WHEN type_value IN ('provider','merchant') THEN 'pending' ELSE 'approved' END,
         profile_completed = true,
         registration_contact_required = false,
         updated_at = now()
   WHERE id = actor;

  IF type_value = 'client' THEN
    INSERT INTO public.customers (user_id) VALUES (actor) ON CONFLICT (user_id) DO NOTHING;
  ELSIF type_value = 'provider' THEN
    INSERT INTO public.service_providers
      (user_id, display_name, service_categories, city, verification_status)
    VALUES (actor, coalesce(nullif(profile_row.full_name,''), 'مقدم خدمة'), '{}'::text[], city_value, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET city = EXCLUDED.city;
  ELSIF type_value = 'merchant' THEN
    INSERT INTO public.merchants
      (user_id, display_name, city, verification_status)
    VALUES (actor, coalesce(nullif(profile_row.full_name,''), 'تاجر'), city_value, 'pending')
    ON CONFLICT (user_id) DO UPDATE SET city = EXCLUDED.city;
  END IF;

  RETURN jsonb_build_object('completed', true, 'account_type', type_value);
END;
$function$;

REVOKE ALL ON FUNCTION public.complete_my_registration(text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_my_registration(text,text,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_private_contact()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT coalesce(p.phone_private, p.phone)
    FROM public.profiles p
   WHERE p.id = (SELECT auth.uid());
$function$;
REVOKE ALL ON FUNCTION public.get_my_private_contact() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_private_contact() TO authenticated;

-- Keep the existing staff/profile row scope but remove direct phone_private access
-- for every authenticated client, including regional staff. Authorized admin RPCs
-- continue to return the number after their existing platform-admin checks.
DO $grant_profile_columns$
DECLARE
  readable_columns text;
BEGIN
  EXECUTE 'REVOKE SELECT ON public.profiles FROM authenticated';
  EXECUTE 'REVOKE SELECT (phone, phone_private) ON public.profiles FROM authenticated';
  SELECT string_agg(format('%I', a.attname), ', ' ORDER BY a.attnum)
    INTO readable_columns
    FROM pg_attribute a
   WHERE a.attrelid = 'public.profiles'::regclass
     AND a.attnum > 0
     AND NOT a.attisdropped
     AND a.attname NOT IN ('phone', 'phone_private');
  IF readable_columns IS NOT NULL THEN
    EXECUTE 'GRANT SELECT (' || readable_columns || ') ON public.profiles TO authenticated';
  END IF;
END;
$grant_profile_columns$;

-- A registration phone is never a provider/store contact number. Keep the
-- existing business contact fields untouched and retain their independent controls.
CREATE OR REPLACE FUNCTION public.my_chat_names()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  result jsonb;
  actor uuid := (SELECT auth.uid());
BEGIN
  IF actor IS NULL THEN RETURN '[]'::jsonb; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO result
  FROM (
    SELECT c.id,
      CASE WHEN c.customer_user_id = actor
           THEN coalesce(nullif(btrim(sp.display_name), ''), nullif(btrim(pp.full_name), ''))
           ELSE CASE WHEN EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = c.customer_user_id)
                     THEN 'الإدارة' ELSE nullif(btrim(cp.full_name), '') END END AS other_name,
      CASE WHEN c.customer_user_id = actor
           THEN nullif(btrim(coalesce(sp.city, pp.city)), '')
           ELSE CASE WHEN EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = c.customer_user_id)
                     THEN NULL ELSE nullif(btrim(cp.city), '') END END AS other_city,
      CASE WHEN c.customer_user_id = actor
           THEN nullif(btrim(coalesce(sp.district, pp.district)), '')
           ELSE CASE WHEN EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = c.customer_user_id)
                     THEN NULL ELSE nullif(btrim(cp.district), '') END END AS other_district,
      CASE WHEN c.customer_user_id = actor THEN sp.avatar_url ELSE NULL END AS other_avatar,
      CASE WHEN EXISTS (
        SELECT 1 FROM public.bookings b
        JOIN public.customers cu ON cu.id = b.customer_id
        WHERE b.provider_id = c.provider_id
          AND cu.user_id = c.customer_user_id
          AND b.status IN ('confirmed','in_progress','completed')
      )
      THEN CASE WHEN c.customer_user_id = actor THEN sp.contact_phone ELSE NULL END
      ELSE NULL END AS other_phone
    FROM public.conversations c
    LEFT JOIN public.profiles cp ON cp.id = c.customer_user_id
    LEFT JOIN public.profiles pp ON pp.id = c.provider_user_id
    LEFT JOIN public.service_providers sp ON sp.id = c.provider_id
    WHERE c.kind = 'direct' AND actor IN (c.customer_user_id, c.provider_user_id)
    ORDER BY c.last_message_at DESC
    LIMIT 100
  ) t;
  RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.my_chat_names() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_chat_names() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_convert_client_to_merchant(
  p_user_id uuid,
  p_business_name text,
  p_city text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  business_name_value text;
  merchant_id_value uuid;
  account_type_value text;
  role_value text;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  business_name_value := left(btrim(coalesce(p_business_name, '')), 100);
  IF business_name_value = '' THEN RAISE EXCEPTION 'name required'; END IF;

  SELECT p.account_type, p.role INTO account_type_value, role_value
    FROM public.profiles p WHERE p.id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'user not found'; END IF;
  IF account_type_value IS DISTINCT FROM 'client' OR role_value IS DISTINCT FROM 'client' THEN
    RAISE EXCEPTION 'only a client account can be converted';
  END IF;
  IF EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'admin account';
  END IF;

  UPDATE public.profiles
     SET account_type = 'merchant', role = 'merchant', approval_status = 'pending', updated_at = now()
   WHERE id = p_user_id;

  SELECT m.id INTO merchant_id_value FROM public.merchants m WHERE m.user_id = p_user_id;
  IF merchant_id_value IS NULL THEN
    INSERT INTO public.merchants (user_id, display_name, business_name, city, verification_status, is_available)
    VALUES (p_user_id, business_name_value, business_name_value,
      nullif(left(btrim(coalesce(p_city, '')), 80), ''), 'approved', true)
    RETURNING id INTO merchant_id_value;
  ELSE
    UPDATE public.merchants
       SET business_name = business_name_value,
           city = nullif(left(btrim(coalesce(p_city, '')), 80), ''),
           verification_status = 'approved',
           is_available = true
     WHERE id = merchant_id_value;
  END IF;
  RETURN merchant_id_value;
END;
$function$;
