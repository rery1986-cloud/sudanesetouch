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

test('accepts only the sales-management branch alias', () => {
  assert.equal(isAllowedPreviewUrl('https://sudanesetouch-git-sales-management-rery1986-2759.vercel.app'), true);
});

test('rejects immutable deployment URLs and other branch aliases', () => {
  assert.equal(isAllowedPreviewUrl('https://sudanesetouch-l4wsbir93-rery1986-2759.vercel.app'), false);
  assert.equal(isAllowedPreviewUrl('https://sudanesetouch-git-other-branch-rery1986-2759.vercel.app'), false);
});

test('rejects production hostnames', () => {
  assert.equal(isAllowedPreviewUrl('https://sudanesetouch.vercel.app'), false);
  assert.equal(isAllowedPreviewUrl('https://sudanesetouch.com'), false);
});

test('rejects unrelated domains and suffix spoofing', () => {
  assert.equal(isAllowedPreviewUrl('https://example.com'), false);
  assert.equal(isAllowedPreviewUrl('https://sudanesetouch-preview.vercel.app.evil.example'), false);
});

test('rejects non-HTTPS URLs and credential-bearing URLs', () => {
  assert.equal(isAllowedPreviewUrl('http://sudanesetouch-git-sales-management-rery1986-2759.vercel.app'), false);
  assert.equal(isAllowedPreviewUrl('https://user:pass@sudanesetouch-git-sales-management-rery1986-2759.vercel.app'), false);
});
