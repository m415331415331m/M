import test from 'node:test';
import assert from 'node:assert/strict';
import { isSafeMediaMimeType, isSafePublicFetchUrl, isSafeRedirectUrl } from './securityValidators.ts';
import { localizeCityName } from './i18n.ts';

test('isSafePublicFetchUrl allows public HTTPS/HTTP and blocks loopback, private, and metadata hosts', () => {
  assert.equal(isSafePublicFetchUrl('https://example.com/doc.pdf'), true);
  assert.equal(isSafePublicFetchUrl('https://storage.googleapis.com/bucket/id.jpg'), true);
  assert.equal(isSafePublicFetchUrl('http://127.0.0.1:3000/api/health'), false);
  assert.equal(isSafePublicFetchUrl('http://localhost:8080/internal'), false);
  assert.equal(isSafePublicFetchUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafePublicFetchUrl('http://metadata.google.internal/computeMetadata/v1/'), false);
  assert.equal(isSafePublicFetchUrl('http://10.0.0.5/secret'), false);
  assert.equal(isSafePublicFetchUrl('http://172.16.4.1/secret'), false);
  assert.equal(isSafePublicFetchUrl('http://192.168.1.10/router'), false);
  assert.equal(isSafePublicFetchUrl('http://[::1]:3000/'), false);
  assert.equal(isSafePublicFetchUrl('javascript:alert(1)'), false);
  assert.equal(isSafePublicFetchUrl('file:///etc/passwd'), false);
  assert.equal(isSafePublicFetchUrl('https://user:pass@example.com/a'), false);
});

test('isSafeRedirectUrl permits only HTTPS URLs (and localhost HTTP for dev)', () => {
  assert.equal(isSafeRedirectUrl('https://github.com/m415331415331m/M/releases/latest'), true);
  assert.equal(isSafeRedirectUrl('http://localhost:3000/downloads/app.apk'), true);
  assert.equal(isSafeRedirectUrl('http://evil.example.com/app.apk'), false);
  assert.equal(isSafeRedirectUrl('javascript:alert(1)'), false);
  assert.equal(isSafeRedirectUrl('data:text/html,<script>alert(1)</script>'), false);
});

test('isSafeMediaMimeType allows only safe image and PDF MIME types', () => {
  assert.equal(isSafeMediaMimeType('image/png'), true);
  assert.equal(isSafeMediaMimeType('image/jpeg; charset=utf-8'), true);
  assert.equal(isSafeMediaMimeType('application/pdf'), true);
  assert.equal(isSafeMediaMimeType('text/html'), false);
  assert.equal(isSafeMediaMimeType('image/svg+xml'), false);
  assert.equal(isSafeMediaMimeType('application/javascript'), false);
});

test('localizeCityName maps Arabic city names to clean English names without leaking Arabic', () => {
  assert.equal(localizeCityName('صنعاء', 'en'), "Sana'a");
  assert.equal(localizeCityName('عدن', 'en'), 'Aden');
  assert.equal(localizeCityName('تعز', 'en'), 'Taiz');
  assert.equal(localizeCityName('صنعاء', 'ar'), 'صنعاء');
  assert.equal(localizeCityName('London', 'en'), 'London');
});
