import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canWsClientReceiveEvent,
  classifyDocumentPreview,
  filterDocumentsByTab,
  filterMerchantsByTab,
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
