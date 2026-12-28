import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCoalescedRunner,
  filterCustomerMenuProducts,
  filterVisibleCustomerProducts,
  filterVisibleCustomerStores,
  isStoreDetailRemovedError,
  resolveStoreMenuViewState,
  shouldApplyCatalogResponse,
  syncOpenStoreStatus,
} from './liveCatalogSync';

test('filterVisibleCustomerStores excludes unapproved and inactive stores while keeping approved closed stores', () => {
  const result = filterVisibleCustomerStores([
    { id: 1, isOpen: true, verificationStatus: 'APPROVED' },
    { id: 2, isOpen: false, verificationStatus: 'APPROVED' },
    { id: 3, isOpen: true, verificationStatus: 'PENDING' },
    { id: 4, isOpen: true, merchantStatus: 'REJECTED' },
    { id: 5, isOpen: true, isActive: false, verificationStatus: 'APPROVED' },
    { id: 6, isOpen: true }, // public API omits verificationStatus after server-side approval filter
  ]);
  assert.deepEqual(
    result.map((s) => s.id),
    [1, 2, 6],
  );
});

test('filterVisibleCustomerProducts strictly hides unavailable, zero-stock, and unapproved items', () => {
  const result = filterVisibleCustomerProducts([
    { id: 10, isAvailable: true, stockQty: 5 },
    { id: 11, isAvailable: false, stockQty: 10 },
    { id: 12, isAvailable: true, stockQty: 0 },
    { id: 13, isAvailable: true, stockQty: -1 },
    { id: 14, isAvailable: true, stockQty: 3, isApproved: false },
    { id: 15, isAvailable: true, stockQty: 2, approvalStatus: 'PENDING' },
    { id: 16, isAvailable: true, stockQty: 4, approvalStatus: 'APPROVED' },
    { id: 17, isAvailable: true, stockQty: '8' },
  ]);
  assert.deepEqual(
    result.map((p) => p.id),
    [10, 16, 17],
  );
});

test('filterCustomerMenuProducts mirrors Website catalog parity by keeping out-of-stock/unavailable items visible while hiding unapproved ones', () => {
  const result = filterCustomerMenuProducts([
    { id: 10, isAvailable: true, stockQty: 5 },
    { id: 11, isAvailable: false, stockQty: 10 },
    { id: 12, isAvailable: true, stockQty: 0 },
    { id: 14, isAvailable: true, stockQty: 3, isApproved: false },
    { id: 15, isAvailable: true, stockQty: 2, approvalStatus: 'PENDING' },
    { id: 16, isAvailable: true, stockQty: 4, approvalStatus: 'APPROVED' },
  ]);
  assert.deepEqual(
    result.map((p) => p.id),
    [10, 11, 12, 16],
  );
});

test('syncOpenStoreStatus keeps open store detail status aligned with authoritative public store list', () => {
  const updated = syncOpenStoreStatus(
    { id: 42, isOpen: true, isTemporarilyClosed: false, nameAr: 'اختبار' },
    [{ id: 42, isOpen: false, isTemporarilyClosed: true }],
  );
  assert.equal(updated.isOpen, false);
  assert.equal(updated.isTemporarilyClosed, true);
  assert.equal(updated.nameAr, 'اختبار');
});

test('shouldApplyCatalogResponse blocks stale out-of-order responses', () => {
  assert.equal(shouldApplyCatalogResponse(5, 4), true);
  assert.equal(shouldApplyCatalogResponse(5, 5), true);
  assert.equal(shouldApplyCatalogResponse(3, 5), false);
});

test('isStoreDetailRemovedError recognizes 404/403 and unapproved store messages', () => {
  assert.equal(isStoreDetailRemovedError({ status: 404, message: 'Not found' }), true);
  assert.equal(isStoreDetailRemovedError({ status: 403, message: 'Forbidden' }), true);
  assert.equal(isStoreDetailRemovedError({ status: 500, message: 'Internal error' }), false);
  assert.equal(isStoreDetailRemovedError(new Error('المتجر غير موجود')), true);
  assert.equal(isStoreDetailRemovedError(new Error('Store not found')), true);
  assert.equal(isStoreDetailRemovedError(new Error('Network timeout')), false);
});

test('createCoalescedRunner merges bursts and triggers trailing refresh when events arrive mid-flight', async () => {
  let runs = 0;
  const firstRunGate: { release: () => void } = {
    release: () => {
      throw new Error('Expected first run to initialize release handler before release');
    },
  };

  const runner = createCoalescedRunner(
    async () => {
      runs += 1;
      if (runs === 1) {
        await new Promise<void>((resolve) => {
          firstRunGate.release = resolve;
        });
      }
    },
    30,
    120,
  );

  // Rapid burst before first execution collapses to 1 run
  runner.schedule();
  runner.schedule();
  runner.schedule();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(runs, 1);

  // Events arriving during in-flight execution must schedule a trailing refresh
  runner.schedule();
  runner.schedule();
  firstRunGate.release();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(runs, 2);

  runner.cancel();
});

test('resolveStoreMenuViewState never displays empty state before fetch finishes or when network fails', () => {
  assert.equal(
    resolveStoreMenuViewState({
      selectedStoreSlug: 'herfe-qvas',
      detailLoadedSlug: null,
      detailLoading: true,
      detailNetworkError: '',
      visibleProductsCount: 0,
      filteredProductsCount: 0,
    }),
    'loading',
  );
  assert.equal(
    resolveStoreMenuViewState({
      selectedStoreSlug: 'herfe-qvas',
      detailLoadedSlug: 'other-store',
      detailLoading: false,
      detailNetworkError: '',
      visibleProductsCount: 0,
      filteredProductsCount: 0,
    }),
    'loading',
  );
  assert.equal(
    resolveStoreMenuViewState({
      selectedStoreSlug: 'herfe-qvas',
      detailLoadedSlug: null,
      detailLoading: false,
      detailNetworkError: 'Network error',
      visibleProductsCount: 0,
      filteredProductsCount: 0,
    }),
    'error',
  );
  assert.equal(
    resolveStoreMenuViewState({
      selectedStoreSlug: 'herfe-qvas',
      detailLoadedSlug: 'herfe-qvas',
      detailLoading: false,
      detailNetworkError: '',
      visibleProductsCount: 0,
      filteredProductsCount: 0,
    }),
    'empty',
  );
  assert.equal(
    resolveStoreMenuViewState({
      selectedStoreSlug: 'herfe-qvas',
      detailLoadedSlug: 'herfe-qvas',
      detailLoading: false,
      detailNetworkError: '',
      visibleProductsCount: 3,
      filteredProductsCount: 0,
    }),
    'filtered_empty',
  );
  assert.equal(
    resolveStoreMenuViewState({
      selectedStoreSlug: 'herfe-qvas',
      detailLoadedSlug: 'herfe-qvas',
      detailLoading: false,
      detailNetworkError: '',
      visibleProductsCount: 3,
      filteredProductsCount: 2,
    }),
    'list',
  );
});
