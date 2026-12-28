-- Sudanese Touch completion P2 (2026-12-28) — REVIEWED, NOT applied to production.
-- Applied to TEST project fdizivsvvvszvaqswfpj only; production application
-- requires رؤي's explicit approval.
--
-- (a) admin_set_user_active: server-side suspend/activate with audit row in
--     the existing public.admin_audit_log (actor, action, target, reason in
--     details, created_at). Super admin always; a moderator only with the
--     manage_reports permission (abuse/complaints handling) and never on an
--     admin/moderator account. Nobody can suspend themselves or a super
--     admin. Reason is required for suspend, optional for activate.
-- (b) admin_list_all_products: super-admin read of ALL products with
--     search/status/store/category filters + pagination. No contact data.
-- (c) Product review decision log: admin_review_product now records
--     decided_by (reviewer) in the existing public.product_moderation_log;
--     admin_list_product_review_log reads it back (reviewer name resolved).
-- Additive: admin_list_users gains is_active + role so the UI can show the
-- honest account state. No women's-privacy or WhatsApp change.

begin;

-- ---------------------------------------------------------------- (a) suspend
create or replace function public.admin_set_user_active(
  p_user_id uuid,
  p_active boolean,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := private.is_platform_admin();
  v_is_mod boolean := private.mod_has_perm('manage_reports');
  v_target public.profiles%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_actor_email text;
begin
  if v_actor is null or not (v_is_admin or v_is_mod) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_user_id is null or p_active is null then
    raise exception 'user and active flag required';
  end if;
  if p_user_id = v_actor then
    raise exception 'cannot change your own account state';
  end if;
  if not p_active and v_reason is null then
    raise exception 'reason required to suspend an account';
  end if;
  if v_reason is not null and char_length(v_reason) > 600 then
    raise exception 'reason too long';
  end if;

  select * into v_target from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'user not found';
  end if;

  -- A super admin can never be suspended through this RPC.
  if exists (select 1 from public.admin_accounts a
             where a.user_id = p_user_id and a.role = 'super_admin' and a.is_active) then
    raise exception 'cannot suspend a super admin';
  end if;
  -- Moderators may only act on regular accounts, never staff.
  if not v_is_admin and (v_target.role in ('admin', 'moderator')
                         or v_target.account_type = 'moderator') then
    raise exception 'moderators cannot change staff accounts';
  end if;

  if coalesce(v_target.is_active, true) = p_active then
    raise exception 'account is already %', case when p_active then 'active' else 'suspended' end;
  end if;

  update public.profiles
     set is_active = p_active,
         account_status = case
           when not p_active and account_status = 'active' then 'suspended'
           when p_active and account_status = 'suspended' then 'active'
           else account_status end,
         updated_at = now()
   where id = p_user_id;

  select email into v_actor_email from public.profiles where id = v_actor;
  insert into public.admin_audit_log (actor_user_id, actor_email, action, target_user_id, details)
  values (v_actor, v_actor_email,
          case when p_active then 'user_activated' else 'user_suspended' end,
          p_user_id,
          jsonb_build_object(
            'reason', v_reason,
            'actor_role', case when v_is_admin then 'super_admin' else 'moderator' end,
            'previous_is_active', coalesce(v_target.is_active, true),
            'new_is_active', p_active,
            'target_account_type', v_target.account_type));

  return jsonb_build_object('user_id', p_user_id, 'is_active', p_active);
end;
$function$;

revoke all on function public.admin_set_user_active(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_user_active(uuid, boolean, text) to authenticated;

-- ------------------------------------------------- (b) all-products admin list
create or replace function public.admin_list_all_products(
  p_search text default null,
  p_status text default null,
  p_store text default null,
  p_category text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_store text := nullif(btrim(coalesce(p_store, '')), '');
  v_total bigint;
  v_rows jsonb;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status is not null and p_status not in
     ('draft', 'published', 'archived', 'sold', 'pending_review', 'rejected') then
    raise exception 'bad status filter';
  end if;

  with filtered as (
    select p.id, p.name, p.description, p.category, p.price, p.currency,
           p.image_url, p.status, p.audience, p.stock_quantity,
           p.created_at, p.updated_at, p.merchant_id,
           coalesce(m.business_name, m.display_name, 'متجر') as store,
           (select count(*) from public.product_moderation_log l
             where l.product_id = p.id and l.decision = 'rejected') as times_rejected
      from public.products p
      join public.merchants m on m.id = p.merchant_id
     where (p_status is null or p.status = p_status)
       and (nullif(btrim(coalesce(p_category, '')), '') is null
            or p.category = btrim(p_category))
       and (v_store is null
            or m.id::text = v_store
            or coalesce(m.business_name, m.display_name, '') ilike '%' || v_store || '%')
       and (v_search is null
            or p.name ilike '%' || v_search || '%'
            or coalesce(p.description, '') ilike '%' || v_search || '%'
            or coalesce(m.business_name, m.display_name, '') ilike '%' || v_search || '%')
  )
  select count(*) into v_total from filtered;

  with filtered as (
    select p.id, p.name, p.description, p.category, p.price, p.currency,
           p.image_url, p.status, p.audience, p.stock_quantity,
           p.created_at, p.updated_at, p.merchant_id,
           coalesce(m.business_name, m.display_name, 'متجر') as store,
           (select count(*) from public.product_moderation_log l
             where l.product_id = p.id and l.decision = 'rejected') as times_rejected
      from public.products p
      join public.merchants m on m.id = p.merchant_id
     where (p_status is null or p.status = p_status)
       and (nullif(btrim(coalesce(p_category, '')), '') is null
            or p.category = btrim(p_category))
       and (v_store is null
            or m.id::text = v_store
            or coalesce(m.business_name, m.display_name, '') ilike '%' || v_store || '%')
       and (v_search is null
            or p.name ilike '%' || v_search || '%'
            or coalesce(p.description, '') ilike '%' || v_search || '%'
            or coalesce(m.business_name, m.display_name, '') ilike '%' || v_search || '%')
  )
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_rows
    from (select * from filtered order by created_at desc
          limit v_limit offset v_offset) t;

  return jsonb_build_object('rows', v_rows, 'total', v_total,
                            'limit', v_limit, 'offset', v_offset);
end;
$function$;

revoke all on function public.admin_list_all_products(text, text, text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_all_products(text, text, text, text, integer, integer) to authenticated;

-- ------------------------------------------- (c) review log: record reviewer
-- Same body as the live function, plus decided_by = auth.uid() in the log row.
create or replace function public.admin_review_product(
  p_product_id uuid, p_decision text, p_reason text default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare v_uid uuid; v_name text; v_title text; v_body text;
begin
  if not private.is_platform_admin() then raise exception 'not allowed'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'bad decision'; end if;
  if p_decision = 'rejected' and coalesce(btrim(p_reason), '') = '' and coalesce(btrim(p_note), '') = '' then raise exception 'reason required'; end if;
  select m.user_id, p.name into v_uid, v_name from public.products p join public.merchants m on m.id = p.merchant_id
    where p.id = p_product_id and p.status = 'pending_review';
  if v_uid is null then raise exception 'product not pending'; end if;
  update public.products set status = case when p_decision = 'approved' then 'published' else 'rejected' end where id = p_product_id;
  insert into public.product_moderation_log (product_id, merchant_user_id, decision, reason, note, decided_by)
    values (p_product_id, v_uid, p_decision, nullif(btrim(p_reason), ''), nullif(btrim(p_note), ''), (select auth.uid()));
  if p_decision = 'approved' then
    v_title := 'تمت الموافقة على منتجك'; v_body := v_name;
  else
    v_title := 'منتجك يحتاج تعديلاً'; v_body := v_name || ': ' || coalesce(nullif(btrim(p_reason), ''), '') || case when coalesce(btrim(p_note), '') <> '' then ' - ' || btrim(p_note) else '' end;
  end if;
  insert into public.merchant_notifications (merchant_user_id, kind, title, body, ref_product_id)
    values (v_uid, case when p_decision = 'approved' then 'product_approved' else 'product_rejected' end, v_title, v_body, p_product_id);
end $function$;

revoke all on function public.admin_review_product(uuid, text, text, text) from public, anon;
grant execute on function public.admin_review_product(uuid, text, text, text) to authenticated;

create or replace function public.admin_list_product_review_log(
  p_limit integer default 50,
  p_offset integer default 0,
  p_product_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_total bigint;
  v_rows jsonb;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select count(*) into v_total
    from public.product_moderation_log l
   where p_product_id is null or l.product_id = p_product_id;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_rows
    from (
      select l.id, l.product_id, p.name as product_name, l.decision,
             l.reason, l.note, l.created_at,
             l.decided_by, rp.full_name as reviewer_name,
             coalesce(m.business_name, m.display_name) as store
        from public.product_moderation_log l
        left join public.products p on p.id = l.product_id
        left join public.merchants m on m.id = p.merchant_id
        left join public.profiles rp on rp.id = l.decided_by
       where p_product_id is null or l.product_id = p_product_id
       order by l.created_at desc
       limit v_limit offset v_offset
    ) t;
  return jsonb_build_object('rows', v_rows, 'total', v_total,
                            'limit', v_limit, 'offset', v_offset);
end;
$function$;

revoke all on function public.admin_list_product_review_log(integer, integer, uuid) from public, anon;
grant execute on function public.admin_list_product_review_log(integer, integer, uuid) to authenticated;

-- ------------------------------------- additive: honest account state in lists
-- Same body as the live function, plus p.is_active and p.role in the output.
create or replace function public.admin_list_users(p_type text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
DECLARE r jsonb;
BEGIN
  IF NOT private.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO r FROM (
    SELECT p.id, p.email, p.full_name, p.account_type, p.role, p.is_active,
           coalesce(p.phone_private, p.phone) AS phone, p.city, p.district, p.country_name, p.specialty,
           p.approval_status, p.account_status, p.registration_source, p.created_at, p.last_login_at,
           u.last_sign_in_at,
           sp.id AS provider_id, sp.verification_status AS provider_status, sp.average_rating AS rating,
           m.id AS merchant_id,
           coalesce(m.business_name, m.display_name) AS merchant_name, m.verification_status AS merchant_status,
           (SELECT count(*) FROM public.bookings b JOIN public.customers c ON c.id = b.customer_id WHERE c.user_id = p.id) AS bookings_as_client,
           (SELECT count(*) FROM public.bookings b WHERE b.provider_id = sp.id) AS bookings_as_provider
    FROM public.profiles p
    LEFT JOIN auth.users u ON u.id = p.id
    LEFT JOIN public.service_providers sp ON sp.user_id = p.id
    LEFT JOIN public.merchants m ON m.user_id = p.id
    WHERE p_type IS NULL OR p.account_type = p_type
    ORDER BY p.created_at DESC LIMIT 1000
  ) t;
  RETURN r;
END;
$function$;

revoke all on function public.admin_list_users(text) from public, anon;
grant execute on function public.admin_list_users(text) to authenticated;

commit;
