-- Referral stats RPCs called by the frontend but never created in production
-- (diagnosed 2026-12-31: merchant referral stats never load because
-- public.my_referral_stats / public.admin_referral_leaderboard do not exist,
-- and profiles RLS only lets a user read their own row, so the frontend
-- cannot count referred profiles itself).
-- NOT applied to production yet: needs the owner's explicit approval.
-- "confirmed" = the referred profile was approved (approval_status='approved').

CREATE OR REPLACE FUNCTION public.my_referral_stats()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'total', count(*),
    'confirmed', count(*) FILTER (WHERE approval_status = 'approved')
  )
  FROM public.profiles
  WHERE referred_by = (SELECT auth.uid());
$$;

REVOKE ALL ON FUNCTION public.my_referral_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_referral_stats() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_referral_leaderboard()
RETURNS TABLE (name text, kind text, city text, total bigint, confirmed bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'not authorized';
  END IF;
  RETURN QUERY
  SELECT p.full_name, p.account_type, p.city,
         count(r.id), count(r.id) FILTER (WHERE r.approval_status = 'approved')
  FROM public.profiles p
  JOIN public.profiles r ON r.referred_by = p.id
  GROUP BY p.id, p.full_name, p.account_type, p.city
  ORDER BY count(r.id) DESC
  LIMIT 50;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_referral_leaderboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_referral_leaderboard() TO authenticated;
