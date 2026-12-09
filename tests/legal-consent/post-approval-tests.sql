\set ON_ERROR_STOP on
do $$ declare old_content text; old_hash text; begin
 if (select count(*) from public.legal_document_current) <> 7 then raise exception 'current pointers missing'; end if;
 select canonical_content,content_hash into old_content,old_hash from public.legal_document_catalog where document_type='terms' and document_version='test-v1';
 begin update public.legal_document_catalog set canonical_content='tampered' where document_type='terms' and document_version='test-v1'; raise exception 'approved UPDATE succeeded'; exception when SQLSTATE '55000' then null; end;
 begin delete from public.legal_document_catalog where document_type='terms' and document_version='test-v1'; raise exception 'approved DELETE succeeded'; exception when SQLSTATE '55000' then null; end;
 begin perform private.approve_legal_document('terms','test-v1'); raise exception 'repeat approval succeeded'; exception when SQLSTATE 'P0002' then null; end;
 if (select canonical_content from public.legal_document_catalog where document_type='terms' and document_version='test-v1') <> old_content
 or (select content_hash from public.legal_document_catalog where document_type='terms' and document_version='test-v1') <> old_hash then raise exception 'approved version bytes/hash changed'; end if;
end $$;
