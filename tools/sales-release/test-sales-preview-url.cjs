'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const ALLOWED_PREVIEW_HOST = 'sudanesetouch-git-sales-management-rery1986-2759.vercel.app';

function isAllowedPreviewUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === ALLOWED_PREVIEW_HOST &&
      (url.port === '' || url.port === '443') && url.username === '' && url.password === '';
  } catch {
    return false;
  }
}

test('accepts an immutable Vercel Preview URL', () => {
  assert.equal(isAllowedPreviewUrl('https://sudanesetouch-l4wsbir93-rery1986-2759.vercel.app'), true);
});

test('accepts the sales-management Vercel branch alias', () => {
  assert.equal(isAllowedPreviewUrl('https://sudanesetouch-git-sales-management-rery1986-2759.vercel.app'), true);
});

test('rejects the production Vercel hostname', () => {
  assert.equal(isAllowedPreviewUrl('https://sudanesetouch.vercel.app'), false);
});

test('rejects the production custom domain', () => {
  assert.equal(isAllowedPreviewUrl('https://sudanesetouch.com'), false);
});

test('rejects unrelated external domains and suffix spoofing', () => {
  assert.equal(isAllowedPreviewUrl('https://example.com'), false);\n  assert.equal(isAllowedPreviewUrl('https://sudanesetouch-l4wsbir93-rery1986-2759.vercel.app'), false);\n  assert.equal(isAllowedPreviewUrl('https://sudanesetouch-git-other-branch-rery1986-2759.vercel.app'), false);
  assert.equal(isAllowedPreviewUrl('https://sudanesetouch-preview.vercel.app.evil.example'), false);
});

test('rejects non-HTTPS URLs and credential-bearing URLs', () => {
  assert.equal(isAllowedPreviewUrl('http://sudanesetouch-preview.vercel.app'), false);
  assert.equal(isAllowedPreviewUrl('https://user:pass@sudanesetouch-preview.vercel.app'), false);
});
