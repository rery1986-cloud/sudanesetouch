\set ON_ERROR_STOP on
create schema if not exists auth;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create or replace function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.profiles(id uuid primary key, role text not null);
create table public.terms_acceptances(
 id uuid primary key default extensions.gen_random_uuid(),
 user_id uuid not null,
 doc_type text not null,
 version text not null,
 source text not null,
 accepted_at timestamptz not null default now(),
 constraint terms_acceptances_user_id_doc_type_version_key unique(user_id,doc_type,version),
 constraint terms_acceptances_doc_type_check check(doc_type in ('terms','privacy','merchant_terms')),
 constraint terms_acceptances_source_check check(source in ('signup','login_gate')),
 constraint terms_acceptances_version_check check(length(version) between 3 and 40)
);
alter table public.profiles enable row level security;
alter table public.terms_acceptances enable row level security;
create policy terms_acceptances_select_own on public.terms_acceptances for select to authenticated using(user_id=auth.uid());
create policy terms_acceptances_insert_own on public.terms_acceptances for insert to authenticated with check(user_id=auth.uid());
grant usage on schema public,auth,extensions to anon,authenticated,service_role;
grant execute on function auth.uid() to authenticated;
grant select on public.profiles,public.terms_acceptances to authenticated;
grant insert on public.terms_acceptances to authenticated;
insert into public.profiles(id,role) values
 ('11111111-1111-4111-8111-111111111111','client'),
 ('22222222-2222-4222-8222-222222222222','merchant');
insert into public.terms_acceptances(user_id,doc_type,version,source) values
 ('11111111-1111-4111-8111-111111111111','terms','old-v1','signup'),
 ('11111111-1111-4111-8111-111111111111','privacy','old-v1','signup'),
 ('11111111-1111-4111-8111-111111111111','merchant_terms','old-v1','signup');
