\set ON_ERROR_STOP on
do $$ begin
 if (select count(*) from public.legal_document_catalog where document_status='draft') <> 7 then raise exception 'expected seven draft documents'; end if;
 if (select count(*) from public.terms_acceptances) <> 50 then raise exception 'historical acceptance count changed'; end if;
 if not exists(select 1 from pg_roles where rolname='legal_consent_writer' and not rolcanlogin and not rolbypassrls and not rolsuper) then raise exception 'writer role attributes invalid'; end if;
 if not exists(select 1 from pg_roles where rolname='legal_document_approver' and not rolcanlogin and not rolbypassrls and not rolsuper) then raise exception 'approver role attributes invalid'; end if;
 if has_table_privilege('authenticated','public.terms_acceptances','INSERT') then raise exception 'authenticated direct INSERT granted'; end if;
 if has_table_privilege('authenticated','public.terms_acceptances','UPDATE') then raise exception 'authenticated direct UPDATE granted'; end if;
 if has_table_privilege('authenticated','public.terms_acceptances','DELETE') then raise exception 'authenticated direct DELETE granted'; end if;
 if pg_has_role('authenticated','legal_consent_writer','MEMBER') or pg_has_role('authenticated','legal_document_approver','MEMBER') then raise exception 'authenticated can assume internal role'; end if;
 if not (select relrowsecurity from pg_class where oid='public.terms_acceptances'::regclass) then raise exception 'acceptance RLS disabled'; end if;
 if (select count(*) from pg_policies where schemaname='public' and tablename='terms_acceptances') < 2 then raise exception 'expected owner and writer RLS policies'; end if;
 if has_table_privilege('anon','public.terms_acceptances','INSERT')
    or has_table_privilege('anon','public.terms_acceptances','UPDATE')
    or has_table_privilege('anon','public.terms_acceptances','DELETE')
    or has_table_privilege('authenticated','public.terms_acceptances','INSERT')
    or has_table_privilege('authenticated','public.terms_acceptances','UPDATE')
    or has_table_privilege('authenticated','public.terms_acceptances','DELETE')
    or has_table_privilege('service_role','public.terms_acceptances','INSERT')
    or has_table_privilege('service_role','public.terms_acceptances','UPDATE')
    or has_table_privilege('service_role','public.terms_acceptances','DELETE') then
   raise exception 'an API role retains direct mutation privileges on legal acceptances';
 end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.terms_acceptances'::regclass
               and tgname='legal_acceptances_immutable' and not tgisinternal) then
   raise exception 'append-only acceptance trigger is missing';
 end if;
end $$;
