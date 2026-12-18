import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNetworkProfile,
  canRetryRequest,
  classifyNetworkQuality,
  computeRetryDelayMs,
  formatCacheAgeLabel,
  isRetryableHttpStatus,
} from './networkResilience';

test('classifyNetworkQuality detects offline, slow, fair, and fast connections accurately', () => {
  assert.equal(classifyNetworkQuality({ online: false, effectiveType: '4g' }), 'offline');
  assert.equal(classifyNetworkQuality({ online: true, effectiveType: '2g' }), 'slow');
  assert.equal(classifyNetworkQuality({ online: true, effectiveType: 'slow-2g' }), 'slow');
  assert.equal(classifyNetworkQuality({ online: true, saveData: true, effectiveType: '4g' }), 'slow');
  assert.equal(classifyNetworkQuality({ online: true, rttMs: 520 }), 'slow');
  assert.equal(classifyNetworkQuality({ online: true, downlinkMbps: 0.4 }), 'slow');
  assert.equal(classifyNetworkQuality({ online: true, effectiveType: '3g' }), 'fair');
  assert.equal(classifyNetworkQuality({ online: true, effectiveType: '4g', rttMs: 60, downlinkMbps: 12 }), 'fast');
});

test('buildNetworkProfile scales timeout and preferCacheFirst based on connection speed', () => {
  const slow = buildNetworkProfile({ online: true, effectiveType: '2g' });
  const fast = buildNetworkProfile({ online: true, effectiveType: '4g' });
  const offline = buildNetworkProfile({ online: false });
  assert.equal(slow.preferCacheFirst, true);
  assert.ok(slow.timeoutMs > fast.timeoutMs);
  assert.equal(fast.preferCacheFirst, false);
  assert.equal(offline.maxGetRetries, 0);
});

test('retry helpers allow only safe or idempotent requests on transient HTTP codes', () => {
  assert.equal(canRetryRequest('GET', false), true);
  assert.equal(canRetryRequest('POST', false), false);
  assert.equal(canRetryRequest('POST', true), true);
  assert.equal(isRetryableHttpStatus(429), true);
  assert.equal(isRetryableHttpStatus(503), true);
  assert.equal(isRetryableHttpStatus(400), false);
  assert.equal(isRetryableHttpStatus(401), false);
  assert.equal(computeRetryDelayMs(0, 300, 0.25, 0), 300);
  assert.equal(computeRetryDelayMs(2, 300, 0.25, 1), 1500);
});

test('formatCacheAgeLabel produces clear Arabic and English timestamps', () => {
  const now = 1_000_000;
  assert.equal(formatCacheAgeLabel(now - 20_000, now, 'ar'), 'منذ لحظات');
  assert.equal(formatCacheAgeLabel(now - 5 * 60_000, now, 'ar'), 'منذ 5 دقيقة');
  assert.equal(formatCacheAgeLabel(now - 2 * 3_600_000, now, 'en'), '2h ago');
});
