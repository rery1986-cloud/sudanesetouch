-- Harden retained compatibility RPCs without changing their behavior.
-- SECURITY DEFINER bodies use fully-qualified object names; an empty search_path
-- prevents object shadowing by caller-controlled schemas.
ALTER FUNCTION public.admin_sales_dashboard(timestamptz, timestamptz)
  SET search_path = '';
ALTER FUNCTION public.admin_sales_dashboard_v2(timestamptz, timestamptz, integer, integer)
  SET search_path = '';
