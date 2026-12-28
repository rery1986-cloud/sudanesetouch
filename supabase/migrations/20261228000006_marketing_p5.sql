-- Sudanese Touch completion P5 (2026-12-28) — REVIEWED, NOT applied to production.
-- Applied to TEST project fdizivsvvvszvaqswfpj only; production application
-- requires رؤي's explicit approval.
--
-- Marketing completion. Existing ads management verified present and left
-- untouched (public.advertisements + admin_list_ads / mod_list_ads /
-- set_ad_status / mod_set_ad_status). New, additive:
--
-- (a) Campaign coupons — public.campaign_coupons (code, percent|fixed
--     discount, validity window, total + per-user usage limits, minimum
--     order, optional store/category restriction, currency, active flag)
--     and public.campaign_coupon_redemptions (usage tracking).
--     This is SEPARATE from the existing per-booking discount_codes flow,
--     which is unchanged. RPCs:
--       admin_list_campaign_coupons()          staff (admin | manage_ads)
--       admin_upsert_campaign_coupon(...)      super admin only (money)
--       admin_set_campaign_coupon_active(...)  super admin only
--       admin_delete_campaign_coupon(...)      super admin only, and only
--                                              while never redeemed
--       validate_campaign_coupon(code, amount, currency, store, category)
--                                              any signed-in user; pure
--                                              check, consumes nothing
--       redeem_campaign_coupon(code, amount, currency, store, category,
--                              order_ref)      signed-in user; row-locked,
--                                              re-validates, records usage,
--                                              idempotent per order_ref
--     HONEST LIMIT: coupons are NOT wired into checkout yet — no money
--     flow changes in this migration. validate/redeem are ready for the
--     checkout integration, which needs its own approval + tests before
--     a coupon can change what a customer pays.
--
-- (b) In-platform broadcast — public.platform_announcements (title, body,
--     audience all|customers|merchants|providers, draft|sent,
--     recipient_count) delivered ONLY through the existing in-app
--     notification pattern (public.merchant_notifications, kind
--     'admin_notice'). No WhatsApp, no SMS, no paid service.
--       admin_list_announcements()             staff (admin | manage_ads)
--       admin_create_announcement(title, body, audience, send?)
--                                              super admin only
--       admin_send_announcement(id)            super admin only (drafts)
--     Women-privacy, fail-closed: announcements are never public — the
--     table has RLS on with no direct grants and the list RPC is
--     staff-only, so no audience (including women providers) is ever
--     exposed or listed publicly. Delivery is a private in-app notice in
--     each recipient's own account; recipient identities are not returned
--     by any RPC (counts only). Staff accounts are excluded from every
--     audience. The compose UI warns never to name women providers.
--
-- All tables RLS-on with no direct anon/authenticated grants; access is
-- RPC-only with server-side permission checks. No contact data anywhere.

begin;

-- ------------------------------------------------------------ coupons
create table if not exists public.campaign_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(btrim(code)) and char_length(code) between 3 and 40),
  title text,
  discount_type text not null check (discount_type in ('percent', 'fixed')),
  discount_value numeric not null check (discount_value > 0),
  currency text,
  min_order_amount numeric not null default 0 check (min_order_amount >= 0),
  store_id uuid references public.merchants(id) on delete set null,
  category text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  usage_limit integer check (usage_limit is null or usage_limit > 0),
  per_user_limit integer not null default 1 check (per_user_limit > 0),
  used_count integer not null default 0 check (used_count >= 0),
  is_active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (discount_type <> 'percent' or discount_value <= 100),
  check (ends_at is null or ends_at > starts_at)
);
alter table public.campaign_coupons enable row level security;
revoke all on table public.campaign_coupons from public, anon, authenticated;

create table if not exists public.campaign_coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.campaign_coupons(id) on delete restrict,
  user_id uuid not null,
  order_ref text,
  amount_before numeric not null check (amount_before >= 0),
  discount_amount numeric not null check (discount_amount >= 0),
  currency text,
  store_id uuid,
  category text,
  created_at timestamptz not null default now()
);
create unique index if not exists campaign_coupon_redemptions_order_uq
  on public.campaign_coupon_redemptions (coupon_id, order_ref)
  where order_ref is not null;
create index if not exists campaign_coupon_redemptions_user_idx
  on public.campaign_coupon_redemptions (coupon_id, user_id);
alter table public.campaign_coupon_redemptions enable row level security;
revoke all on table public.campaign_coupon_redemptions from public, anon, authenticated;

-- Shared validation core. Returns a jsonb verdict; never raises for a
-- merely-invalid coupon (reason codes are stable for the UI), raises only
-- for a missing sign-in. p_lock locks the coupon row (redeem path).
create or replace function private.campaign_coupon_verdict(
  p_code text,
  p_amount numeric,
  p_currency text,
  p_store_id uuid,
  p_category text,
  p_lock boolean
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_c public.campaign_coupons%rowtype;
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_discount numeric;
  v_user_used integer;
begin
  if v_uid is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_amount is null or p_amount < 0 then
    return jsonb_build_object('valid', false, 'reason', 'invalid_amount');
  end if;
  if p_lock then
    select * into v_c from public.campaign_coupons where code = v_code for update;
  else
    select * into v_c from public.campaign_coupons where code = v_code;
  end if;
  if not found then
    return jsonb_build_object('valid', false, 'reason', 'not_found');
  end if;
  if not v_c.is_active then
    return jsonb_build_object('valid', false, 'reason', 'inactive', 'code', v_c.code);
  end if;
  if now() < v_c.starts_at then
    return jsonb_build_object('valid', false, 'reason', 'not_started', 'code', v_c.code,
                              'starts_at', v_c.starts_at);
  end if;
  if v_c.ends_at is not null and now() > v_c.ends_at then
    return jsonb_build_object('valid', false, 'reason', 'expired', 'code', v_c.code,
                              'ends_at', v_c.ends_at);
  end if;
  if v_c.usage_limit is not null and v_c.used_count >= v_c.usage_limit then
    return jsonb_build_object('valid', false, 'reason', 'usage_limit_reached', 'code', v_c.code);
  end if;
  select count(*) into v_user_used
    from public.campaign_coupon_redemptions
   where coupon_id = v_c.id and user_id = v_uid;
  if v_user_used >= v_c.per_user_limit then
    return jsonb_build_object('valid', false, 'reason', 'per_user_limit_reached', 'code', v_c.code);
  end if;
  if p_amount < v_c.min_order_amount then
    return jsonb_build_object('valid', false, 'reason', 'below_min_order', 'code', v_c.code,
                              'min_order_amount', v_c.min_order_amount);
  end if;
  if v_c.store_id is not null and p_store_id is distinct from v_c.store_id then
    return jsonb_build_object('valid', false, 'reason', 'store_mismatch', 'code', v_c.code);
  end if;
  if nullif(btrim(coalesce(v_c.category, '')), '') is not null
     and lower(btrim(coalesce(p_category, ''))) <> lower(btrim(v_c.category)) then
    return jsonb_build_object('valid', false, 'reason', 'category_mismatch', 'code', v_c.code);
  end if;
  if nullif(btrim(coalesce(v_c.currency, '')), '') is not null
     and upper(btrim(coalesce(p_currency, ''))) <> upper(btrim(v_c.currency)) then
    return jsonb_build_object('valid', false, 'reason', 'currency_mismatch', 'code', v_c.code,
                              'currency', v_c.currency);
  end if;

  v_discount := case v_c.discount_type
    when 'percent' then round(p_amount * v_c.discount_value / 100.0, 2)
    else least(v_c.discount_value, p_amount) end;

  return jsonb_build_object(
    'valid', true, 'reason', 'ok', 'coupon_id', v_c.id, 'code', v_c.code,
    'title', v_c.title, 'discount_type', v_c.discount_type,
    'discount_value', v_c.discount_value,
    'discount_amount', v_discount,
    'final_amount', greatest(p_amount - v_discount, 0),
    'currency', coalesce(v_c.currency, p_currency),
    'ends_at', v_c.ends_at);
end;
$function$;
revoke all on function private.campaign_coupon_verdict(text, numeric, text, uuid, text, boolean)
  from public, anon, authenticated;

create or replace function public.validate_campaign_coupon(
  p_code text,
  p_amount numeric,
  p_currency text default null,
  p_store_id uuid default null,
  p_category text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  return private.campaign_coupon_verdict(p_code, p_amount, p_currency,
                                         p_store_id, p_category, false);
end;
$function$;
-- CLOSED until checkout wiring is approved (PR53 review condition): no client role may call this.
revoke all on function public.validate_campaign_coupon(text, numeric, text, uuid, text) from public, anon, authenticated;

create or replace function public.redeem_campaign_coupon(
  p_code text,
  p_amount numeric,
  p_currency text default null,
  p_store_id uuid default null,
  p_category text default null,
  p_order_ref text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_ref text := nullif(btrim(coalesce(p_order_ref, '')), '');
  v_verdict jsonb;
  v_existing public.campaign_coupon_redemptions%rowtype;
  v_redemption_id uuid;
begin
  if v_uid is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- Idempotent replay for the same order: return the recorded redemption.
  if v_ref is not null then
    select r.* into v_existing
      from public.campaign_coupon_redemptions r
      join public.campaign_coupons c on c.id = r.coupon_id
     where c.code = upper(btrim(coalesce(p_code, ''))) and r.order_ref = v_ref;
    if found then
      if v_existing.user_id is distinct from v_uid then
        raise exception 'order_ref already redeemed by another user';
      end if;
      return jsonb_build_object('valid', true, 'reason', 'already_redeemed',
        'redemption_id', v_existing.id, 'coupon_id', v_existing.coupon_id,
        'discount_amount', v_existing.discount_amount,
        'final_amount', greatest(v_existing.amount_before - v_existing.discount_amount, 0));
    end if;
  end if;

  v_verdict := private.campaign_coupon_verdict(p_code, p_amount, p_currency,
                                               p_store_id, p_category, true);
  if not coalesce((v_verdict->>'valid')::boolean, false) then
    return v_verdict;
  end if;

  insert into public.campaign_coupon_redemptions
    (coupon_id, user_id, order_ref, amount_before, discount_amount,
     currency, store_id, category)
  values ((v_verdict->>'coupon_id')::uuid, v_uid, v_ref, p_amount,
          (v_verdict->>'discount_amount')::numeric,
          coalesce(p_currency, v_verdict->>'currency'), p_store_id, p_category)
  returning id into v_redemption_id;

  update public.campaign_coupons
     set used_count = used_count + 1, updated_at = now()
   where id = (v_verdict->>'coupon_id')::uuid;

  return v_verdict || jsonb_build_object('redemption_id', v_redemption_id,
                                         'reason', 'redeemed');
end;
$function$;
-- CLOSED until checkout wiring is approved (PR53 review condition): no client role may call this.
revoke all on function public.redeem_campaign_coupon(text, numeric, text, uuid, text, text) from public, anon, authenticated;

-- ------------------------------------------------------------ coupon admin
create or replace function public.admin_list_campaign_coupons()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not (private.is_platform_admin() or private.mod_has_perm('manage_ads')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x))
      from (
        select c.id, c.code, c.title, c.discount_type, c.discount_value,
               c.currency, c.min_order_amount, c.store_id,
               m.display_name as store_name, c.category,
               c.starts_at, c.ends_at, c.usage_limit, c.per_user_limit,
               c.used_count,
               (select count(*) from public.campaign_coupon_redemptions r
                 where r.coupon_id = c.id) as redemptions,
               (select coalesce(sum(r.discount_amount), 0)
                  from public.campaign_coupon_redemptions r
                 where r.coupon_id = c.id) as total_discount_given,
               c.is_active, c.created_at, c.updated_at,
               case when not c.is_active then 'inactive'
                    when now() < c.starts_at then 'scheduled'
                    when c.ends_at is not null and now() > c.ends_at then 'expired'
                    when c.usage_limit is not null and c.used_count >= c.usage_limit
                      then 'exhausted'
                    else 'active' end as state
          from public.campaign_coupons c
          left join public.merchants m on m.id = c.store_id
         order by c.created_at desc
         limit 500
      ) x
  ), '[]'::jsonb);
end;
$function$;
revoke all on function public.admin_list_campaign_coupons() from public, anon;
grant execute on function public.admin_list_campaign_coupons() to authenticated;

create or replace function public.admin_upsert_campaign_coupon(
  p_id uuid,
  p_code text,
  p_title text,
  p_discount_type text,
  p_discount_value numeric,
  p_currency text default null,
  p_min_order_amount numeric default 0,
  p_store_id uuid default null,
  p_category text default null,
  p_starts_at timestamptz default null,
  p_ends_at timestamptz default null,
  p_usage_limit integer default null,
  p_per_user_limit integer default 1,
  p_is_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_row public.campaign_coupons%rowtype;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if char_length(v_code) < 3 or char_length(v_code) > 40
     or v_code !~ '^[A-Z0-9_-]+$' then
    raise exception 'coupon code must be 3-40 chars of A-Z 0-9 _ -';
  end if;
  if p_discount_type not in ('percent', 'fixed') then
    raise exception 'invalid discount type';
  end if;
  if p_discount_value is null or p_discount_value <= 0 then
    raise exception 'discount value must be positive';
  end if;
  if p_discount_type = 'percent' and p_discount_value > 100 then
    raise exception 'percent discount cannot exceed 100';
  end if;
  if p_discount_type = 'fixed'
     and nullif(btrim(coalesce(p_currency, '')), '') is null then
    raise exception 'fixed discount requires a currency';
  end if;
  if coalesce(p_min_order_amount, 0) < 0 then
    raise exception 'min order cannot be negative';
  end if;
  if p_usage_limit is not null and p_usage_limit <= 0 then
    raise exception 'usage limit must be positive';
  end if;
  if coalesce(p_per_user_limit, 1) <= 0 then
    raise exception 'per-user limit must be positive';
  end if;
  if p_ends_at is not null
     and p_ends_at <= coalesce(p_starts_at, now()) then
    raise exception 'ends_at must be after starts_at';
  end if;
  if p_store_id is not null
     and not exists (select 1 from public.merchants where id = p_store_id) then
    raise exception 'store not found';
  end if;
  if exists (select 1 from public.campaign_coupons
             where code = v_code and (p_id is null or id <> p_id)) then
    raise exception 'coupon code already exists';
  end if;

  if p_id is null then
    insert into public.campaign_coupons
      (code, title, discount_type, discount_value, currency,
       min_order_amount, store_id, category, starts_at, ends_at,
       usage_limit, per_user_limit, is_active, created_by)
    values (v_code, nullif(btrim(coalesce(p_title, '')), ''), p_discount_type,
            p_discount_value, nullif(upper(btrim(coalesce(p_currency, ''))), ''),
            coalesce(p_min_order_amount, 0), p_store_id,
            nullif(btrim(coalesce(p_category, '')), ''),
            coalesce(p_starts_at, now()), p_ends_at,
            p_usage_limit, coalesce(p_per_user_limit, 1),
            coalesce(p_is_active, true), v_actor)
    returning * into v_row;
  else
    update public.campaign_coupons
       set code = v_code,
           title = nullif(btrim(coalesce(p_title, '')), ''),
           discount_type = p_discount_type,
           discount_value = p_discount_value,
           currency = nullif(upper(btrim(coalesce(p_currency, ''))), ''),
           min_order_amount = coalesce(p_min_order_amount, 0),
           store_id = p_store_id,
           category = nullif(btrim(coalesce(p_category, '')), ''),
           starts_at = coalesce(p_starts_at, starts_at),
           ends_at = p_ends_at,
           usage_limit = p_usage_limit,
           per_user_limit = coalesce(p_per_user_limit, 1),
           is_active = coalesce(p_is_active, is_active),
           updated_at = now()
     where id = p_id
    returning * into v_row;
    if not found then raise exception 'coupon not found'; end if;
  end if;

  return jsonb_build_object('id', v_row.id, 'code', v_row.code,
                            'is_active', v_row.is_active,
                            'used_count', v_row.used_count);
end;
$function$;
revoke all on function public.admin_upsert_campaign_coupon(uuid, text, text, text, numeric, text, numeric, uuid, text, timestamptz, timestamptz, integer, integer, boolean) from public, anon;
grant execute on function public.admin_upsert_campaign_coupon(uuid, text, text, text, numeric, text, numeric, uuid, text, timestamptz, timestamptz, integer, integer, boolean) to authenticated;

create or replace function public.admin_set_campaign_coupon_active(
  p_id uuid,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare v_row public.campaign_coupons%rowtype;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.campaign_coupons
     set is_active = coalesce(p_active, is_active), updated_at = now()
   where id = p_id
  returning * into v_row;
  if not found then raise exception 'coupon not found'; end if;
  return jsonb_build_object('id', v_row.id, 'code', v_row.code,
                            'is_active', v_row.is_active);
end;
$function$;
revoke all on function public.admin_set_campaign_coupon_active(uuid, boolean) from public, anon;
grant execute on function public.admin_set_campaign_coupon_active(uuid, boolean) to authenticated;

create or replace function public.admin_delete_campaign_coupon(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare v_code text;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.campaign_coupon_redemptions where coupon_id = p_id) then
    raise exception 'coupon already redeemed; deactivate it instead of deleting';
  end if;
  delete from public.campaign_coupons where id = p_id returning code into v_code;
  if v_code is null then raise exception 'coupon not found'; end if;
  return jsonb_build_object('id', p_id, 'code', v_code, 'deleted', true);
end;
$function$;
revoke all on function public.admin_delete_campaign_coupon(uuid) from public, anon;
grant execute on function public.admin_delete_campaign_coupon(uuid) to authenticated;

-- ------------------------------------------------------------ announcements
create table if not exists public.platform_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  body text not null check (char_length(btrim(body)) between 3 and 2000),
  audience text not null check (audience in ('all', 'customers', 'merchants', 'providers')),
  status text not null default 'draft' check (status in ('draft', 'sent')),
  recipient_count integer not null default 0 check (recipient_count >= 0),
  created_by uuid,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.platform_announcements enable row level security;
revoke all on table public.platform_announcements from public, anon, authenticated;

-- Private in-app delivery only. Staff excluded from every audience;
-- recipient identities never leave this function (count only).
create or replace function private.deliver_announcement(p_id uuid)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_a public.platform_announcements%rowtype;
  v_count integer;
begin
  select * into v_a from public.platform_announcements where id = p_id for update;
  if not found then raise exception 'announcement not found'; end if;
  if v_a.status = 'sent' then
    raise exception 'announcement already sent';
  end if;

  insert into public.merchant_notifications (merchant_user_id, kind, title, body)
  select p.id, 'admin_notice', v_a.title, v_a.body
    from public.profiles p
   where p.is_active
     and coalesce(p.account_status, 'active') = 'active'
     and p.role not in ('admin', 'moderator')
     and coalesce(p.account_type, '') <> 'moderator'
     and case v_a.audience
           when 'all' then true
           when 'customers' then p.role = 'client'
           when 'merchants' then p.role = 'merchant'
           when 'providers' then p.role = 'provider'
           else false end;
  get diagnostics v_count = row_count;

  update public.platform_announcements
     set status = 'sent', recipient_count = v_count,
         sent_at = now(), updated_at = now()
   where id = p_id;
  return v_count;
end;
$function$;
revoke all on function private.deliver_announcement(uuid) from public, anon, authenticated;

create or replace function public.admin_create_announcement(
  p_title text,
  p_body text,
  p_audience text,
  p_send boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_id uuid;
  v_count integer := 0;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) < 3
     or char_length(btrim(coalesce(p_title, ''))) > 160 then
    raise exception 'title must be 3-160 chars';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) < 3
     or char_length(btrim(coalesce(p_body, ''))) > 2000 then
    raise exception 'body must be 3-2000 chars';
  end if;
  if p_audience not in ('all', 'customers', 'merchants', 'providers') then
    raise exception 'invalid audience';
  end if;

  insert into public.platform_announcements (title, body, audience, created_by)
  values (btrim(p_title), btrim(p_body), p_audience, v_actor)
  returning id into v_id;

  if coalesce(p_send, false) then
    v_count := private.deliver_announcement(v_id);
  end if;

  return jsonb_build_object('id', v_id, 'audience', p_audience,
    'status', case when coalesce(p_send, false) then 'sent' else 'draft' end,
    'recipient_count', v_count);
end;
$function$;
revoke all on function public.admin_create_announcement(text, text, text, boolean) from public, anon;
grant execute on function public.admin_create_announcement(text, text, text, boolean) to authenticated;

create or replace function public.admin_send_announcement(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare v_count integer;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_count := private.deliver_announcement(p_id);
  return jsonb_build_object('id', p_id, 'status', 'sent',
                            'recipient_count', v_count);
end;
$function$;
revoke all on function public.admin_send_announcement(uuid) from public, anon;
grant execute on function public.admin_send_announcement(uuid) to authenticated;

create or replace function public.admin_list_announcements()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not (private.is_platform_admin() or private.mod_has_perm('manage_ads')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x))
      from (
        select a.id, a.title, a.body, a.audience, a.status,
               a.recipient_count, a.sent_at, a.created_at,
               p.full_name as created_by_name
          from public.platform_announcements a
          left join public.profiles p on p.id = a.created_by
         order by a.created_at desc
         limit 200
      ) x
  ), '[]'::jsonb);
end;
$function$;
revoke all on function public.admin_list_announcements() from public, anon;
grant execute on function public.admin_list_announcements() to authenticated;

commit;
