\set ON_ERROR_STOP on
set role legal_document_approver;
select private.approve_legal_document('terms','test-v1');
select private.approve_legal_document('privacy','test-v1');
select private.approve_legal_document('returns','test-v1');
select private.approve_legal_document('aup','test-v1');
select private.approve_legal_document('complaints','test-v1');
select private.approve_legal_document('merchant','test-v1');
select private.approve_legal_document('provider','test-v1');
reset role;
