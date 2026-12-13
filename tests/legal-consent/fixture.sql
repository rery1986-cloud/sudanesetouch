\set ON_ERROR_STOP on
create schema if not exists auth;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated_login') then create role authenticated_login login password 'test-authenticated-password' in role authenticated; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  if not exists(select 1 from pg_roles where rolname='authenticator') then create role authenticator login password 'test-only-password' noinherit; end if;
end $$;
grant anon, authenticated, service_role to authenticator;
create or replace function auth.uid() returns uuid language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;

-- PostgREST v12 exposes the verified JWT as request.jwt.claims. The production
-- consent routines deliberately use Supabase's request.jwt.claim.sub GUC, so
-- this test-only pre-request hook maps the verified sub claim into that GUC.
create or replace function public.set_test_jwt_subject()
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_claims jsonb;
begin
  v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  perform set_config('request.jwt.claim.sub', coalesce(v_claims ->> 'sub', ''), true);
end
$$;
grant execute on function public.set_test_jwt_subject() to anon, authenticated, service_role;
create table public.profiles(id uuid primary key, role text not null);
create table public.terms_acceptances(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null, doc_type text not null, version text not null,
 source text not null, accepted_at timestamptz not null default now(),
 constraint terms_acceptances_user_id_doc_type_version_key unique(user_id,doc_type,version),
 constraint terms_acceptances_doc_type_check check(doc_type in ('terms','privacy','merchant_terms')),
 constraint terms_acceptances_source_check check(source in ('signup','login_gate')),
 constraint terms_acceptances_version_check check(length(version) between 3 and 40)
);
alter table public.profiles enable row level security;
alter table public.terms_acceptances enable row level security;
create policy terms_acceptances_select_own on public.terms_acceptances
 for select to authenticated using(user_id=auth.uid());
grant usage on schema public,auth,extensions to anon,authenticated,service_role;
grant execute on function auth.uid() to authenticated;
grant select on public.profiles,public.terms_acceptances to authenticated;
insert into public.profiles(id,role) values
 ('11111111-1111-4111-8111-111111111111','client'),
 ('22222222-2222-4222-8222-222222222222','merchant');
insert into public.terms_acceptances(id,user_id,doc_type,version,source,accepted_at)
select ('00000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid,
       case when i % 3 = 0 then '22222222-2222-4222-8222-222222222222' else '11111111-1111-4111-8111-111111111111' end::uuid,
       case when i % 3 = 0 then 'merchant_terms' when i % 3 = 1 then 'terms' else 'privacy' end,
       'legacy-v1-' || i::text, case when i % 2 = 0 then 'signup' else 'login_gate' end,
       timestamptz '2025-01-01 00:00:00+00' + i * interval '1 minute'
from generate_series(1,50) i;
