import test from 'node:test';
import assert from 'node:assert/strict';
import { getMerchantMenuHealth, isSafeMediaScheme, resolveAbsoluteMediaUrl } from './catalogMedia';

test('resolveAbsoluteMediaUrl prefixes relative upload paths with API base URL', () => {
  assert.equal(
    resolveAbsoluteMediaUrl('/api/uploads/abc-123.jpg', 'https://mawasil-ultimate-enterprise-ecosystem.ai.studio/'),
    'https://mawasil-ultimate-enterprise-ecosystem.ai.studio/api/uploads/abc-123.jpg',
  );
  assert.equal(
    resolveAbsoluteMediaUrl('/assets/catalog/dish.jpg', 'http://localhost:3000'),
    'http://localhost:3000/assets/catalog/dish.jpg',
  );
});

test('resolveAbsoluteMediaUrl preserves absolute HTTPS URLs and rejects unsafe schemes', () => {
  assert.equal(
    resolveAbsoluteMediaUrl('https://cdn.example.com/meal.webp', 'https://api.example.com'),
    'https://cdn.example.com/meal.webp',
  );
  assert.equal(resolveAbsoluteMediaUrl('javascript:alert(1)', 'https://api.example.com'), '');
  assert.equal(resolveAbsoluteMediaUrl('data:text/html,hi', 'https://api.example.com'), '');
  assert.equal(resolveAbsoluteMediaUrl('//evil.com/x.png', 'https://api.example.com'), '');
  assert.equal(resolveAbsoluteMediaUrl('', 'https://api.example.com'), '');
});

test('isSafeMediaScheme validates only relative single-slash paths and http/https', () => {
  assert.equal(isSafeMediaScheme('/api/uploads/1.png'), true);
  assert.equal(isSafeMediaScheme('https://example.com/a.jpg'), true);
  assert.equal(isSafeMediaScheme('http://localhost:3000/a.jpg'), true);
  assert.equal(isSafeMediaScheme('//example.com/a.jpg'), false);
  assert.equal(isSafeMediaScheme('ftp://example.com/a.jpg'), false);
});

test('getMerchantMenuHealth accurately flags empty vs populated menus', () => {
  assert.deepEqual(getMerchantMenuHealth(0), {
    status: 'EMPTY',
    count: 0,
    labelAr: 'قائمة فارغة (0 وجبات)',
    labelEn: 'Empty menu (0 items)',
  });
  assert.equal(getMerchantMenuHealth(undefined).status, 'EMPTY');
  assert.equal(getMerchantMenuHealth(1).status, 'READY');
  assert.equal(getMerchantMenuHealth(1).labelAr, 'وجبة/منتج واحد');
  assert.equal(getMerchantMenuHealth(3).status, 'READY');
  assert.equal(getMerchantMenuHealth(3).labelEn, '3 items');
});
