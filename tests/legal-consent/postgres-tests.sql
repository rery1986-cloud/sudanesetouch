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

-- A draft cannot be approved if any catalogue identity field disagrees with
-- the canonical JSON or if the stored SHA-256 does not match its exact bytes.
DO $identity_guard$
DECLARE
  v_type text;
  v_version text;
  v_title text;
  v_hash text;
BEGIN
  SELECT document_type, document_version, document_title, content_hash
    INTO v_type, v_version, v_title, v_hash
    FROM public.legal_document_catalog
   WHERE document_type = 'terms'
   LIMIT 1;

  UPDATE public.legal_document_catalog
     SET document_title = v_title || ' (tampered)'
   WHERE document_type = v_type AND document_version = v_version;
  BEGIN
    PERFORM legal_document_approver.approve_legal_document(v_type, v_version);
    RAISE EXCEPTION 'approval accepted a mismatched document title';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  UPDATE public.legal_document_catalog SET document_title = v_title
   WHERE document_type = v_type AND document_version = v_version;

  UPDATE public.legal_document_catalog
     SET document_version = v_version || '-tampered'
   WHERE document_type = v_type AND document_version = v_version;
  BEGIN
    PERFORM legal_document_approver.approve_legal_document(v_type, v_version || '-tampered');
    RAISE EXCEPTION 'approval accepted a mismatched document version';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  UPDATE public.legal_document_catalog SET document_version = v_version
   WHERE document_type = v_type AND document_version = v_version || '-tampered';

  UPDATE public.legal_document_catalog
     SET document_type = v_type || '-tampered'
   WHERE document_type = v_type AND document_version = v_version;
  BEGIN
    PERFORM legal_document_approver.approve_legal_document(v_type || '-tampered', v_version);
    RAISE EXCEPTION 'approval accepted a mismatched document type';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  UPDATE public.legal_document_catalog SET document_type = v_type
   WHERE document_type = v_type || '-tampered' AND document_version = v_version;

  UPDATE public.legal_document_catalog
     SET content_hash = repeat('0', 64)
   WHERE document_type = v_type AND document_version = v_version;
  BEGIN
    PERFORM legal_document_approver.approve_legal_document(v_type, v_version);
    RAISE EXCEPTION 'approval accepted an invalid SHA-256 fingerprint';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  UPDATE public.legal_document_catalog SET content_hash = v_hash
   WHERE document_type = v_type AND document_version = v_version;
END
$identity_guard$;


-- A legacy hashless row must not block one new verified acceptance for the
-- same user/document/version; verified duplicates must still be rejected.
begin;
insert into public.terms_acceptances(user_id,doc_type,version,source,accepted_at,document_title,document_hash)
values ('33333333-3333-4333-8333-333333333333','terms','legacy-reaccept-v1','login_gate',now(),null,null);
insert into public.terms_acceptances(user_id,doc_type,version,source,accepted_at,document_title,document_hash)
values ('33333333-3333-4333-8333-333333333333','terms','legacy-reaccept-v1','login_gate',now(),'شروط الاستخدام العامة',repeat('a',64));
do $legacy_reaccept$
begin
  if (select count(*) from public.terms_acceptances
       where user_id='33333333-3333-4333-8333-333333333333'
         and doc_type='terms' and version='legacy-reaccept-v1') <> 2 then
    raise exception 'legacy plus verified acceptance transition failed';
  end if;
  begin
    insert into public.terms_acceptances(user_id,doc_type,version,source,accepted_at,document_title,document_hash)
    values ('33333333-3333-4333-8333-333333333333','terms','legacy-reaccept-v1','login_gate',now(),'شروط الاستخدام العامة',repeat('b',64));
    raise exception 'duplicate verified acceptance unexpectedly succeeded';
  exception when unique_violation then
    null;
  end;
end
$legacy_reaccept$;
rollback;
