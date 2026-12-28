-- Sudanese Touch admin redesign phase 2 (2026-12-28) — anonymous visitor
-- sessions, approved by رؤي with the mockup design.
-- Privacy by construction: random session id only. NO name, phone, email,
-- city, IP address, or account link is stored. Only: entry/last-seen time,
-- pages/items opened (labels), device class, coarse source, registered
-- yes/no. Rows auto-delete after 90 days (daily pg_cron). Reading is
-- super-admin only (private.is_platform_admin); moderators get nothing.
-- Tables have RLS on with no policies and no grants: direct access denied
-- for anon/authenticated; all access goes through the RPCs below.

begin;

create table if not exists public.visitor_sessions (
  session_id uuid primary key,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  device text not null default 'unknown'
    check (device in ('iphone','android','desktop','tablet','unknown')),
  source text not null default 'direct'
    check (source in ('direct','whatsapp','search','social','other')),
  is_registered boolean not null default false,
  entry_page text not null default 'home',
  last_page text not null default 'home',
  page_count integer not null default 0 check (page_count >= 0)
);
create index if not exists visitor_sessions_started_idx
  on public.visitor_sessions (started_at desc);
create index if not exists visitor_sessions_last_seen_idx
  on public.visitor_sessions (last_seen_at desc);

create table if not exists public.visitor_events (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.visitor_sessions(session_id) on delete cascade,
  page text not null,
  label text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists visitor_events_session_idx
  on public.visitor_events (session_id, created_at);
create index if not exists visitor_events_created_idx
  on public.visitor_events (created_at desc);

alter table public.visitor_sessions enable row level security;
alter table public.visitor_events enable row level security;
revoke all on public.visitor_sessions from public, anon, authenticated;
revoke all on public.visitor_events from public, anon, authenticated;

-- Record one page/item open (or a heartbeat when p_page='__heartbeat').
create or replace function public.log_visitor_event(
  p_session uuid,
  p_page text,
  p_label text default '',
  p_device text default 'unknown',
  p_source text default 'direct',
  p_registered boolean default false
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_page text := left(coalesce(nullif(btrim(p_page), ''), 'home'), 40);
  v_label text := left(coalesce(btrim(p_label), ''), 120);
  v_device text := case when p_device in ('iphone','android','desktop','tablet') then p_device else 'unknown' end;
  v_source text := case when p_source in ('whatsapp','search','social','other') then p_source else 'direct' end;
  v_count integer;
begin
  if p_session is null then return; end if;
  if v_page !~ '^[a-z_]{1,40}$' then v_page := 'other'; end if;
  insert into public.visitor_sessions as s
    (session_id, device, source, is_registered, entry_page, last_page, page_count)
  values (p_session, v_device, v_source, coalesce(p_registered, false),
          case when v_page = '__heartbeat' then 'home' else v_page end,
          case when v_page = '__heartbeat' then 'home' else v_page end,
          case when v_page = '__heartbeat' then 0 else 1 end)
  on conflict (session_id) do update set
    last_seen_at = now(),
    is_registered = s.is_registered or coalesce(p_registered, false),
    last_page = case when v_page = '__heartbeat' then s.last_page else v_page end,
    page_count = s.page_count + case when v_page = '__heartbeat' then 0 else 1 end
  returning page_count into v_count;
  if v_page <> '__heartbeat' and coalesce(v_count, 0) <= 500 then
    insert into public.visitor_events (session_id, page, label)
    values (p_session, v_page, v_label);
  end if;
end;
$function$;
revoke all on function public.log_visitor_event(uuid, text, text, text, text, boolean) from public;
grant execute on function public.log_visitor_event(uuid, text, text, text, text, boolean) to anon, authenticated;

-- Super-admin read: summary + daily series + latest sessions with journey.
create or replace function public.admin_visitors(
  p_days integer default 1,
  p_filter text default 'all'
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_days integer := least(greatest(coalesce(p_days, 1), 1), 90);
  v_filter text := case when p_filter in ('registered','anon') then p_filter else 'all' end;
  v_since timestamptz := date_trunc('day', now()) - ((v_days - 1) || ' days')::interval;
  v_result jsonb;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  with sess as (
    select * from public.visitor_sessions
    where started_at >= v_since
      and (v_filter = 'all'
        or (v_filter = 'registered' and is_registered)
        or (v_filter = 'anon' and not is_registered))
  )
  select jsonb_build_object(
    'days', v_days,
    'filter', v_filter,
    'summary', jsonb_build_object(
      'sessions', (select count(*) from sess),
      'anon_sessions', (select count(*) from sess where not is_registered),
      'registered_sessions', (select count(*) from sess where is_registered),
      'online_now', (select count(*) from public.visitor_sessions
                     where last_seen_at > now() - interval '5 minutes'),
      'avg_duration_sec', coalesce((select round(avg(extract(epoch from (last_seen_at - started_at))))
                                    from sess where last_seen_at > started_at), 0),
      'avg_pages', coalesce((select round(avg(page_count)::numeric, 1) from sess), 0),
      'bounce_pct', coalesce((select round(100.0 * count(*) filter (where page_count <= 1)
                                            / nullif(count(*), 0)) from sess), 0)
    ),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'sessions', coalesce(c.n, 0)) order by d.day)
      from (select (date_trunc('day', now()) - (g || ' days')::interval)::date as day
            from generate_series(v_days - 1, 0, -1) g) d
      left join (select started_at::date as day, count(*) n from sess group by 1) c
        on c.day = d.day
    ), '[]'::jsonb),
    'top_pages', coalesce((
      select jsonb_agg(jsonb_build_object('label', t.label, 'page', t.page, 'n', t.n) order by t.n desc)
      from (select page, coalesce(nullif(label, ''), page) as label, count(*) n
            from public.visitor_events e join sess s on s.session_id = e.session_id
            group by page, coalesce(nullif(label, ''), page)
            order by n desc limit 8) t
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(row_to_json(x)::jsonb order by x.started_at desc)
      from (
        select s.session_id, s.started_at, s.last_seen_at, s.device, s.source,
               s.is_registered, s.entry_page, s.last_page, s.page_count,
               coalesce((select jsonb_agg(jsonb_build_object(
                            'page', e.page, 'label', e.label, 'at', e.created_at)
                          order by e.created_at)
                         from (select * from public.visitor_events
                               where session_id = s.session_id
                               order by created_at limit 60) e), '[]'::jsonb) as events
        from sess s order by s.started_at desc limit 100
      ) x
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$;
revoke all on function public.admin_visitors(integer, text) from public, anon;
grant execute on function public.admin_visitors(integer, text) to authenticated;

-- Dashboard extras for the mockup cards (super-admin only, real numbers).
create or replace function public.admin_dashboard_extras()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_today timestamptz := date_trunc('day', now());
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'visitors_today', (select count(*) from public.visitor_sessions where started_at >= v_today),
    'anon_today', (select count(*) from public.visitor_sessions
                   where started_at >= v_today and not is_registered),
    'online_now', (select count(*) from public.visitor_sessions
                   where last_seen_at > now() - interval '5 minutes'),
    'avg_duration_sec', coalesce((select round(avg(extract(epoch from (last_seen_at - started_at))))
                                  from public.visitor_sessions
                                  where started_at >= v_today and last_seen_at > started_at), 0),
    'orders_today', (select count(*) from public.sales_orders where created_at >= v_today),
    'orders_need_followup', (select count(*) from public.sales_orders
                             where status = 'pending_confirmation'),
    'visits_7d', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'sessions', coalesce(c.n, 0)) order by d.day)
      from (select (date_trunc('day', now()) - (g || ' days')::interval)::date as day
            from generate_series(6, 0, -1) g) d
      left join (select started_at::date as day, count(*) n
                 from public.visitor_sessions
                 where started_at >= date_trunc('day', now()) - interval '6 days'
                 group by 1) c on c.day = d.day
    ), '[]'::jsonb),
    'top_today', coalesce((
      select jsonb_agg(jsonb_build_object('label', t.label, 'n', t.n) order by t.n desc)
      from (select coalesce(nullif(label, ''), page) as label, count(*) n
            from public.visitor_events where created_at >= v_today
            group by coalesce(nullif(label, ''), page)
            order by n desc limit 5) t
    ), '[]'::jsonb),
    'latest_orders', coalesce((
      select jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc)
      from (select o.sale_number, o.status, o.currency, o.total_amount, o.created_at,
                   coalesce(m.business_name, 'مقدم خدمة') as store_name
            from public.sales_orders o
            left join public.merchants m on m.id = o.merchant_id
            order by o.created_at desc limit 5) x
    ), '[]'::jsonb)
  );
end;
$function$;
revoke all on function public.admin_dashboard_extras() from public, anon;
grant execute on function public.admin_dashboard_extras() to authenticated;

-- 90-day retention, daily.
create or replace function private.cleanup_visitor_data()
returns void
language sql
security definer
set search_path to ''
as $function$
  delete from public.visitor_sessions where started_at < now() - interval '90 days';
$function$;
revoke all on function private.cleanup_visitor_data() from public, anon, authenticated;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'visitor-data-cleanup-90d') then
      perform cron.unschedule('visitor-data-cleanup-90d');
    end if;
    perform cron.schedule('visitor-data-cleanup-90d', '17 3 * * *',
      'select private.cleanup_visitor_data()');
  end if;
end
$cron$;

commit;
