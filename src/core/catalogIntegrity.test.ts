import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateEmptyStoreRemovalSafety,
  planStoreCatalogRemediation,
  validateVerifiedStoreCatalogPayload,
} from './catalogIntegrity.ts';

const VALID_ASSETS = new Set([
  '/assets/catalog/yemeni-cuisine.jpg',
  '/assets/catalog/grocery-market.jpg',
  '/assets/catalog/pharmacy-care.jpg',
  '/assets/catalog/coffee-retail.jpg',
]);

test('planStoreCatalogRemediation detects missing default category, mismatched merchantId, and broken local asset paths', () => {
  const plan = planStoreCatalogRemediation({
    store: {
      id: 97,
      merchantId: 97,
      type: 'restaurant',
      isOpen: false,
      isTemporarilyClosed: false,
      imageUrl: '/assets/missing-store-banner.jpg',
    },
    merchant: {
      id: 97,
      verificationStatus: 'APPROVED',
      isOpen: false,
    },
    categories: [],
    products: [
      {
        id: 112,
        merchantId: 53,
        storeId: 97,
        categoryId: 999,
        imageUrl: '/assets/broken-dish.jpg',
        isAvailable: true,
        stockQty: 20,
      },
      {
        id: 113,
        merchantId: 97,
        storeId: 97,
        categoryId: 999,
        imageUrl: '/assets/catalog/yemeni-cuisine.jpg',
        isAvailable: true,
        stockQty: 39,
      },
    ],
    existingLocalAssets: VALID_ASSETS,
  });

  assert.equal(plan.hasAnyIssue, true);
  assert.equal(plan.needsDefaultCategory, true);
  assert.deepEqual(plan.productsToAlignMerchant, [112]);
  assert.equal(plan.productsToReassignCategory.length, 2);
  assert.equal(plan.productsToReassignCategory[0].targetCategoryId, 'NEW_DEFAULT');
  assert.deepEqual(plan.productsWithBrokenLocalAsset, [
    {
      productId: 112,
      currentUrl: '/assets/broken-dish.jpg',
      fallbackUrl: '/assets/catalog/yemeni-cuisine.jpg',
    },
  ]);
  assert.equal(plan.storeBrokenLocalAssetFallback, '/assets/catalog/yemeni-cuisine.jpg');
  assert.equal(plan.activateMerchantOpenFlag, true);
  assert.equal(plan.activateStoreOpenFlag, true);
});

test('planStoreCatalogRemediation preserves valid assets and healthy approved stores cleanly', () => {
  const plan = planStoreCatalogRemediation({
    store: {
      id: 97,
      merchantId: 97,
      type: 'restaurant',
      isOpen: true,
      isTemporarilyClosed: false,
      imageUrl: '/api/uploads/real-store.jpg',
    },
    merchant: {
      id: 97,
      verificationStatus: 'APPROVED',
      isOpen: true,
    },
    categories: [{ id: 99, merchantId: 97, storeId: 97, isActive: true }],
    products: [
      {
        id: 112,
        merchantId: 97,
        storeId: 97,
        categoryId: 99,
        imageUrl: '/assets/catalog/yemeni-cuisine.jpg',
        isAvailable: true,
        stockQty: 20,
      },
    ],
    existingLocalAssets: VALID_ASSETS,
  });

  assert.equal(plan.hasAnyIssue, false);
  assert.equal(plan.needsDefaultCategory, false);
  assert.equal(plan.productsWithBrokenLocalAsset.length, 0);
});

test('evaluateEmptyStoreRemovalSafety blocks deletion when any order, payment, review, or document exists', () => {
  const clean = evaluateEmptyStoreRemovalSafety({
    ordersCount: 0,
    paymentsCount: 0,
    commissionsCount: 0,
    settlementsCount: 0,
    reviewsCount: 0,
    documentsCount: 0,
    cartsCount: 0,
  });
  assert.equal(clean.safeToDelete, true);
  assert.equal(clean.safeToDeactivate, true);
  assert.deepEqual(clean.blockers, []);

  const hasReview = evaluateEmptyStoreRemovalSafety({
    ordersCount: 0,
    paymentsCount: 0,
    commissionsCount: 0,
    settlementsCount: 0,
    reviewsCount: 1,
    documentsCount: 0,
    cartsCount: 0,
  });
  assert.equal(hasReview.safeToDelete, false);
  assert.equal(hasReview.safeToDeactivate, true);
  assert.deepEqual(hasReview.blockers, ['reviews:1']);

  const hasOrder = evaluateEmptyStoreRemovalSafety({
    ordersCount: 2,
    paymentsCount: 2,
    commissionsCount: 2,
    settlementsCount: 0,
    reviewsCount: 0,
    documentsCount: 1,
    cartsCount: 0,
  });
  assert.equal(hasOrder.safeToDelete, false);
  assert.equal(hasOrder.safeToDeactivate, false);
  assert.ok(hasOrder.blockers.includes('orders:2'));
});

test('validateVerifiedStoreCatalogPayload validates verified Herfe catalog and rejects empty menus', () => {
  const rejected = validateVerifiedStoreCatalogPayload({
    store: { nameAr: 'هرفي', nameEn: 'Harfe' },
    categories: [],
    products: [],
  });
  assert.equal(rejected.valid, false);

  const ok = validateVerifiedStoreCatalogPayload({
    store: {
      nameAr: 'هرفي',
      nameEn: 'Harfe',
      slug: 'harfe-6ra8',
      type: 'restaurant',
    },
    categories: [{ nameAr: 'وجبات هرفي', nameEn: 'Herfe Meals' }],
    products: [
      { nameAr: 'برست', nameEn: 'Broasted', price: 1400, stockQty: 20, imageUrl: '/assets/catalog/yemeni-cuisine.jpg' },
      { nameAr: 'بيتزا', nameEn: 'Pizza', price: 2400, stockQty: 39, imageUrl: '/assets/catalog/yemeni-cuisine.jpg' },
      { nameAr: 'فهيتا', nameEn: 'Fajita', price: 1600, stockQty: 40, imageUrl: '/assets/catalog/yemeni-cuisine.jpg' },
    ],
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.payload?.products.length, 3);
  assert.equal(ok.payload?.store.slug, 'harfe-6ra8');
});
