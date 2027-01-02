-- دعوة مشرفة بالبريد (إصلاح مركز الإدارة، المرحلة 1 — 2027-01-02).
-- الواجهة تستدعي create_moderator_invitation / accept_moderator_invitation
-- منذ زمن، لكن الدالتين لم تُطبَّقا على الإنتاج قط (فحص 2027-01-02).
-- تُبنى الدالتان على جدول الدعوات الحي public.user_invitations (نفس جدول
-- الدعوات المفتوحة)، بلا جدول جديد وبلا تغيير أي بيانات قائمة:
--   * الإنشاء للإدارة العليا فقط (private.is_platform_admin خادمياً).
--   * صلاحية الدعوة 72 ساعة، لمرة واحدة، وإنشاء دعوة جديدة لنفس البريد
--     يُلغي أي دعوة بريدية سابقة لم تُستخدم.
--   * القبول لحساب مسجل بريده يطابق بريد الدعوة تماماً، ولا يقبل حساب
--     الإدارة ولا حساب تاجر/مقدم خدمة (نفس حراس الدعوة المفتوحة الحية).
--   * يُحفظ هاش الرمز فقط، وسجل التدقيق بلا بريد ولا رقم هاتف.

CREATE OR REPLACE FUNCTION public.create_moderator_invitation(
  p_email text, p_full_name text, p_phone_private text, p_country text,
  p_city text, p_region text, p_permissions jsonb, p_token_hash text
)
RETURNS TABLE (id uuid, expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  new_id uuid;
  new_exp timestamptz := now() + interval '72 hours';
  email_norm text := lower(trim(coalesce(p_email, '')));
  perms jsonb := coalesce(p_permissions, '[]'::jsonb);
BEGIN
  IF NOT coalesce((SELECT private.is_platform_admin()), false) THEN
    RAISE EXCEPTION 'not authorized' USING errcode = '42501';
  END IF;
  IF email_norm !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'invalid email';
  END IF;
  IF char_length(trim(coalesce(p_full_name, ''))) < 2
     OR char_length(trim(coalesce(p_full_name, ''))) > 80 THEN
    RAISE EXCEPTION 'full name is required';
  END IF;
  IF lower(trim(coalesce(p_token_hash, ''))) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid invitation';
  END IF;
  IF jsonb_typeof(perms) <> 'array' OR EXISTS (
       SELECT 1 FROM jsonb_array_elements_text(perms) x(v)
       WHERE x.v NOT IN ('manage_ads', 'manage_providers', 'manage_reports',
                         'manage_merchants', 'approve_registrations', 'manage_categories')) THEN
    RAISE EXCEPTION 'invalid permissions';
  END IF;

  -- دعوة بريدية واحدة فعّالة لكل بريد: الجديدة تلغي السابقة غير المستخدمة.
  UPDATE public.user_invitations
     SET revoked_at = now(), expires_at = now()
   WHERE lower(email) = email_norm
     AND metadata ->> 'email_invite' = 'true'
     AND status IN ('sent', 'opened')
     AND revoked_at IS NULL AND accepted_at IS NULL;

  INSERT INTO public.user_invitations
    (email, invited_role, invitation_type, token_hash, invited_by, invited_by_name, expires_at, metadata)
  VALUES
    (email_norm, 'moderator', 'moderator', lower(trim(p_token_hash)), auth.uid(),
     (SELECT coalesce(pr.full_name, pr.email) FROM public.profiles pr WHERE pr.id = auth.uid()),
     new_exp,
     jsonb_build_object(
       'email_invite', 'true',
       'full_name', trim(p_full_name),
       'phone_private', nullif(trim(coalesce(p_phone_private, '')), ''),
       'scope_country', nullif(trim(coalesce(p_country, '')), ''),
       'scope_city', nullif(trim(coalesce(p_city, '')), ''),
       'scope_region', nullif(trim(coalesce(p_region, '')), ''),
       'permissions', perms))
  RETURNING user_invitations.id INTO new_id;

  INSERT INTO public.admin_audit_log (actor_user_id, actor_email, action, details)
  VALUES (auth.uid(), (SELECT au.email FROM auth.users au WHERE au.id = auth.uid()),
          'invitation_created',
          jsonb_build_object('role', 'moderator', 'type', 'email_moderator', 'invitation_id', new_id));

  id := new_id; expires_at := new_exp;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_moderator_invitation(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  inv public.user_invitations%rowtype;
  caller_email text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING errcode = '42501';
  END IF;
  IF coalesce((SELECT private.is_platform_admin()), false) THEN
    RAISE EXCEPTION 'admin accounts cannot use this link';
  END IF;
  IF EXISTS (SELECT 1 FROM public.service_providers sp WHERE sp.user_id = auth.uid())
     OR EXISTS (SELECT 1 FROM public.merchants m WHERE m.user_id = auth.uid()) THEN
    RAISE EXCEPTION 'provider and merchant accounts cannot become moderators';
  END IF;

  SELECT lower(trim(au.email)) INTO caller_email FROM auth.users au WHERE au.id = auth.uid();
  IF caller_email IS NULL OR caller_email = '' THEN
    RAISE EXCEPTION 'authentication required' USING errcode = '42501';
  END IF;

  SELECT * INTO inv FROM public.user_invitations
   WHERE token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
     AND metadata ->> 'email_invite' = 'true'
     AND status IN ('sent', 'opened')
     AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invitation invalid, expired, or already used';
  END IF;
  IF lower(trim(inv.email)) <> caller_email THEN
    RAISE EXCEPTION 'invitation email mismatch';
  END IF;

  UPDATE public.user_invitations
     SET status = 'accepted', accepted_at = now(), accepted_user_id = auth.uid()
   WHERE id = inv.id;

  UPDATE public.profiles
     SET role = 'moderator', account_type = 'moderator', registration_source = 'admin_invite',
         full_name = coalesce(nullif(inv.metadata ->> 'full_name', ''), full_name),
         phone_private = coalesce(nullif(inv.metadata ->> 'phone_private', ''), phone_private),
         scope_country = inv.metadata ->> 'scope_country',
         scope_city = inv.metadata ->> 'scope_city',
         scope_region = inv.metadata ->> 'scope_region',
         country = inv.metadata ->> 'scope_country',
         city = coalesce(nullif(inv.metadata ->> 'scope_city', ''), city),
         region = inv.metadata ->> 'scope_region',
         permissions = coalesce(inv.metadata -> 'permissions', '[]'::jsonb),
         is_active = true, updated_at = now()
   WHERE id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'profile not found'; END IF;

  INSERT INTO public.admin_audit_log (actor_user_id, actor_email, action, details)
  VALUES (auth.uid(), (SELECT au.email FROM auth.users au WHERE au.id = auth.uid()),
          'invitation_accepted',
          jsonb_build_object('role', 'moderator', 'type', 'email_moderator', 'invitation_id', inv.id));

  RETURN jsonb_build_object('accepted', true, 'role', 'moderator');
END;
$$;

REVOKE ALL ON FUNCTION public.create_moderator_invitation(text, text, text, text, text, text, jsonb, text),
  public.accept_moderator_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_moderator_invitation(text, text, text, text, text, text, jsonb, text),
  public.accept_moderator_invitation(text) TO authenticated;
