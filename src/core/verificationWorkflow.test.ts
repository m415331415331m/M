import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDriverDocumentChecklist,
  canWsClientReceiveEvent,
  classifyDocumentPreview,
  filterDocumentsByTab,
  filterMerchantsByTab,
  groupDriverDocuments,
  groupMerchantDocuments,
  summarizeMerchantQueue,
} from './verificationWorkflow.ts';

test('filterMerchantsByTab removes newly approved merchant from PENDING queue immediately', () => {
  const initial = [
    { id: 10, nameAr: 'مطعم هرفي', verificationStatus: 'PENDING' },
    { id: 11, nameAr: 'مطعم سبأ', verificationStatus: 'APPROVED' },
    { id: 12, nameAr: 'مطعم تجريبي', verificationStatus: 'REJECTED' },
  ];

  assert.deepEqual(
    filterMerchantsByTab(initial, 'PENDING').map((m) => m.id),
    [10],
  );
  assert.deepEqual(summarizeMerchantQueue(initial), {
    pending: 1,
    approved: 1,
    rejected: 1,
    total: 3,
  });

  const afterApprove = initial.map((m) => (m.id === 10 ? { ...m, verificationStatus: 'APPROVED' } : m));
  assert.deepEqual(
    filterMerchantsByTab(afterApprove, 'PENDING').map((m) => m.id),
    [],
  );
  assert.deepEqual(
    filterMerchantsByTab(afterApprove, 'APPROVED').map((m) => m.id),
    [10, 11],
  );
});

test('filterDocumentsByTab and groupMerchantDocuments separate pending KYC docs cleanly', () => {
  const docs = [
    { id: 1, entityType: 'MERCHANT', entityId: 97, ownerUserId: 996, fileUrl: '/api/uploads/cr.png', status: 'PENDING' },
    { id: 2, entityType: 'MERCHANT', entityId: 97, ownerUserId: 996, fileUrl: '/api/uploads/id.pdf', status: 'APPROVED' },
    { id: 3, entityType: 'DRIVER', entityId: 5, ownerUserId: 88, fileUrl: '/api/uploads/dl.jpg', status: 'PENDING' },
  ];

  assert.deepEqual(
    filterDocumentsByTab(docs, 'PENDING').map((d) => d.id),
    [1, 3],
  );
  assert.deepEqual(
    filterDocumentsByTab(docs, 'REVIEWED').map((d) => d.id),
    [2],
  );
  assert.deepEqual(
    groupMerchantDocuments(docs, 97, 996).map((d) => d.id),
    [1, 2],
  );
});

test('classifyDocumentPreview identifies images, PDFs, and dead legacy seeded URLs', () => {
  assert.equal(classifyDocumentPreview('/api/uploads/abc-123.png'), 'image');
  assert.equal(classifyDocumentPreview('/api/uploads/abc-123.pdf'), 'pdf');
  assert.equal(classifyDocumentPreview('https://docs.mawasil.sa/verified/cr-1010554433.pdf'), 'generated');
  assert.equal(classifyDocumentPreview('https://example.com/license', 'application/pdf'), 'pdf');
});

test('GUEST WebSocket clients only receive public catalog/maintenance events and never private events', () => {
  const guestCtx = { userId: 0, roleCode: 'GUEST', storeIds: [], driverId: null };
  const adminCtx = { userId: 1, roleCode: 'SUPER_ADMIN', storeIds: [], driverId: null };
  const customerCtx = { userId: 42, roleCode: 'CUSTOMER', storeIds: [], driverId: null };

  assert.equal(canWsClientReceiveEvent(guestCtx, 'catalog:updated', { merchantId: 97 }, { publicEvent: true }), true);
  assert.equal(canWsClientReceiveEvent(guestCtx, 'maintenance:updated', { enabled: false }, { publicEvent: true }), true);
  assert.equal(canWsClientReceiveEvent(guestCtx, 'order:created', { orderId: 55, storeId: 97 }, { storeId: 97 }), false);
  assert.equal(canWsClientReceiveEvent(guestCtx, 'notification:created', { userId: 42 }, { userIds: [42] }), false);
  assert.equal(canWsClientReceiveEvent(guestCtx, 'kyc:updated', { entityId: 97 }, { userIds: [996] }), false);

  assert.equal(canWsClientReceiveEvent(adminCtx, 'kyc:updated', { entityId: 97 }, { userIds: [996] }), true);
  assert.equal(canWsClientReceiveEvent(customerCtx, 'notification:created', {}, { userIds: [42] }), true);
  assert.equal(canWsClientReceiveEvent(customerCtx, 'notification:created', {}, { userIds: [99] }), false);
});

test('Multi-store driver location broadcasts reach every active store merchant without leaking to others', () => {
  const merchantStoreA = { userId: 10, roleCode: 'MERCHANT', storeIds: [53], driverId: null };
  const merchantStoreB = { userId: 11, roleCode: 'MERCHANT', storeIds: [97], driverId: null };
  const merchantStoreC = { userId: 12, roleCode: 'MERCHANT', storeIds: [102], driverId: null };
  const driverCtx = { userId: 20, roleCode: 'DRIVER', storeIds: [], driverId: 7 };

  const scope = { driverId: 7, storeId: 53, storeIds: [53, 97], userIds: [30] };
  assert.equal(canWsClientReceiveEvent(merchantStoreA, 'driver:location_updated', { driverId: 7 }, scope), true);
  assert.equal(canWsClientReceiveEvent(merchantStoreB, 'driver:location_updated', { driverId: 7 }, scope), true);
  assert.equal(canWsClientReceiveEvent(merchantStoreC, 'driver:location_updated', { driverId: 7 }, scope), false);
  assert.equal(canWsClientReceiveEvent(driverCtx, 'driver:location_updated', { driverId: 7 }, scope), true);
});

test('groupDriverDocuments and buildDriverDocumentChecklist link applicant docs and surface missing required types', () => {
  const docs = [
    { id: 101, entityType: 'DRIVER', entityId: 55, ownerUserId: 200, docType: 'NATIONAL_ID', fileUrl: '/api/uploads/id.png', status: 'PENDING' },
    { id: 102, entityType: 'DRIVER_KYC', entityId: 999, ownerUserId: 200, docType: 'DRIVER_LICENSE', fileUrl: '/api/uploads/dl.pdf', status: 'PENDING' },
    { id: 103, entityType: 'DRIVER', entityId: 55, ownerUserId: 200, docType: 'EXTRA_CERT', fileUrl: '/api/uploads/cert.png', status: 'APPROVED' },
    { id: 104, entityType: 'DRIVER', entityId: 88, ownerUserId: 300, docType: 'PERSONAL_PHOTO', fileUrl: '/api/uploads/other.png', status: 'PENDING' },
    { id: 105, entityType: 'MERCHANT', entityId: 55, ownerUserId: 200, docType: 'CR', fileUrl: '/api/uploads/cr.png', status: 'PENDING' },
  ];

  const grouped = groupDriverDocuments(docs, 55, 200);
  assert.deepEqual(
    grouped.map((d) => d.id),
    [101, 102, 103],
  );

  const checklist = buildDriverDocumentChecklist(grouped);
  assert.equal(checklist.length, 5); // 4 standard + 1 extra
  const byCode = new Map(checklist.map((e) => [e.code, e]));
  assert.equal(byCode.get('NATIONAL_ID')?.uploaded, true);
  assert.equal(byCode.get('DRIVER_LICENSE')?.uploaded, true);
  assert.equal(byCode.get('PERSONAL_PHOTO')?.uploaded, false);
  assert.equal(byCode.get('VEHICLE_REG')?.uploaded, false);
  assert.equal(byCode.get('EXTRA_CERT')?.isStandard, false);
  assert.equal(byCode.get('EXTRA_CERT')?.uploaded, true);
});

