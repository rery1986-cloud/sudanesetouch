# Shared legal document source — Phase 1

## Canonical source

`assets/js/legal-documents.js` is the single source imported by:
- Browser renderer: `assets/js/legal-text.js`
- Consent Edge Function: `supabase/functions/legal-consent/index.ts`
- Consent role-policy tests: `supabase/functions/legal-consent/index_test.ts`

The source contains seven documents: `terms`, `privacy`, `returns`, `aup`, `complaints`, `merchant`, and `provider`. Each has its existing independent version and Arabic title, introduction, and section/point content. The English summaries that existed in `terms.html` and `privacy.html` were moved unchanged into `ENGLISH_SUMMARIES`; no English translations were present for the other five documents in the inspected files.

## Canonical bytes and fingerprint

`canonicalDocumentContent(type)` serializes a fixed-property-order JSON object containing:
1. `introduction`
2. `english_summary` (string for terms/privacy, null for the other documents)
3. `sections` (section titles and ordered points)

The JSON string is encoded as UTF-8 with `TextEncoder`; the Edge Function computes SHA-256 using Web Crypto `crypto.subtle.digest("SHA-256", bytes)`. Page layout, logo, navigation, page update label, and footer are excluded. The browser no longer calculates or submits a trusted hash.

## Status and legal review

All seven documents retain `document_status: "draft"` and the existing Arabic note `مسودة تنتظر المراجعة القانونية`. No legal text was substantively rewritten or approved.

## Differences retained and documented

- `terms.html` and `privacy.html` previously contained English summary blocks outside the document renderer. Their exact summary wording is now stored in `ENGLISH_SUMMARIES` and rendered from the shared source; the duplicated page blocks were removed.
- Both public HTML pages still display the existing page-level update label `6 ديسمبر 2026`. This is page metadata, not part of the canonical legal document and not a legal approval date. The document version strings remain the existing `2026-12-09-*-v1` values. The date/version distinction is intentionally not silently reconciled.
- The existing HTML pages show brand/navigation chrome outside the signed content. Those elements are intentionally not included in the fingerprint.

## Phase 1 boundary and known blocker

The currently inspected `terms_acceptances` schema does not contain `document_hash` or `document_title`, and this phase is prohibited from changing schema, grants, or RLS. Therefore the Edge Function computes and returns the authoritative hashes, but it fails closed for consent persistence with `CONSENT_SCHEMA_NOT_READY` (HTTP 409). It does not write incomplete or misleading acceptance rows. Existing rows cannot be proven to match the current canonical bytes. A later, separately approved schema phase is required before successful persisted consent can be claimed.

The Edge Function reads `profiles.role`; the browser does not supply a role. The shared role policy requires base documents for `client`, adds the merchant/provider agreement for those roles, and returns no ordinary consent documents for `admin` and `moderator`.

## Test status

Deno tests were expanded to cover the shared catalog, unique versions, stable canonical serialization, UTF-8 SHA-256 sensitivity, shared role policy, and admin/moderator exemption. They were not run in the available environment because Deno and Supabase CLI are unavailable. Do not treat this phase as validated for production.
