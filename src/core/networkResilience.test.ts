import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNetworkProfile,
  canRetryRequest,
  classifyNetworkQuality,
  computeRetryDelayMs,
  formatCacheAgeLabel,
  isRetryableHttpStatus,
  resolveRealtimeConnectionState,
  WS_FALLBACK_AFTER_MS,
  WS_POLLING_INTERVAL_MS,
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
  assert.equal(canRetryRequest('HEAD', false), true);
  assert.equal(canRetryRequest('POST', false), false);
  assert.equal(canRetryRequest('POST', true), true);
  for (const status of [408, 429, 502, 503, 504]) {
    assert.equal(isRetryableHttpStatus(status), true);
  }
  assert.equal(isRetryableHttpStatus(400), false);
  assert.equal(isRetryableHttpStatus(401), false);
  assert.equal(isRetryableHttpStatus(404), false);
  assert.equal(computeRetryDelayMs(0, 300, 0.25, 0), 300);
  assert.equal(computeRetryDelayMs(2, 300, 0.25, 1), 1500);
});

test('resolveRealtimeConnectionState switches to polling after 5s WS disconnect and returns to connected on open', () => {
  assert.equal(WS_FALLBACK_AFTER_MS, 5_000);
  assert.ok(WS_POLLING_INTERVAL_MS >= 10_000 && WS_POLLING_INTERVAL_MS <= 15_000);
  assert.equal(resolveRealtimeConnectionState({ online: true, wsOpen: true, disconnectedMs: 10_000 }), 'connected');
  assert.equal(resolveRealtimeConnectionState({ online: false, wsOpen: false, disconnectedMs: 2_000 }), 'offline');
  assert.equal(resolveRealtimeConnectionState({ online: true, wsOpen: false, disconnectedMs: 3_000 }), 'connecting');
  assert.equal(resolveRealtimeConnectionState({ online: true, wsOpen: false, disconnectedMs: 5_000 }), 'polling');
});

test('formatCacheAgeLabel produces clear Arabic and English timestamps', () => {
  const now = 1_000_000;
  assert.equal(formatCacheAgeLabel(now - 20_000, now, 'ar'), 'منذ لحظات');
  assert.equal(formatCacheAgeLabel(now - 5 * 60_000, now, 'ar'), 'منذ 5 دقيقة');
  assert.equal(formatCacheAgeLabel(now - 2 * 3_600_000, now, 'en'), '2h ago');
});
