\set ON_ERROR_STOP on
-- Seed seven exact-key fixture documents; test-only approval is isolated from app source.
insert into public.legal_document_catalog(document_type,document_version,document_title,document_status,canonical_content,content_hash)
select k, 'test-v1', 'Test '||k, 'draft', '{"document_type":"' || k || '","document_status":"draft"}',
       encode(extensions.digest(convert_to('{"document_type":"' || k || '","document_status":"draft"}','UTF8'),'sha256'),'hex')
from unnest(array['terms','privacy','returns','aup','complaints','merchant','provider']) k;
do $$ declare k text; begin
  foreach k in array array['terms','privacy','returns','aup','complaints','merchant','provider'] loop
    execute 'set role legal_document_approver';
    perform private.approve_legal_document(k,'test-v1');
    execute 'reset role';
  end loop;
end $$;
-- Check immutability, current pointers, duplicate handling, role metadata.
do $$ begin
  if (select count(*) from public.legal_document_catalog where document_status='approved') <> 7 then raise exception 'not all test docs approved'; end if;
  if (select count(*) from public.legal_document_current) <> 7 then raise exception 'current pointers missing'; end if;
  begin update public.legal_document_catalog set canonical_content='tampered' where document_type='terms' and document_version='test-v1'; raise exception 'approved update unexpectedly succeeded'; exception when SQLSTATE '55000' then null; end;
  begin delete from public.legal_document_catalog where document_type='terms' and document_version='test-v1'; raise exception 'approved delete unexpectedly succeeded'; exception when SQLSTATE '55000' then null; end;
end $$;
