import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendUploadTokenUrl,
  canAccessPrivateUpload,
  isPublicUploadEntityType,
  isValidUploadFilename,
} from './uploadAccess';

test('isValidUploadFilename blocks traversal and allows only strict UUID-like extensions', () => {
  assert.equal(isValidUploadFilename('123e4567-e89b-12d3-a456-426614174000.png'), true);
  assert.equal(isValidUploadFilename('abc-123.pdf'), true);
  assert.equal(isValidUploadFilename('../etc/passwd'), false);
  assert.equal(isValidUploadFilename('file.svg'), false);
  assert.equal(isValidUploadFilename('foo/bar.png'), false);
});

test('isPublicUploadEntityType separates public catalog uploads from private KYC/ticket proofs', () => {
  assert.equal(isPublicUploadEntityType('PRODUCT'), true);
  assert.equal(isPublicUploadEntityType('STORE'), true);
  assert.equal(isPublicUploadEntityType('AVATAR'), true);
  assert.equal(isPublicUploadEntityType('GENERAL'), true);
  assert.equal(isPublicUploadEntityType('MERCHANT_KYC'), false);
  assert.equal(isPublicUploadEntityType('DRIVER_KYC'), false);
  assert.equal(isPublicUploadEntityType('DRIVER'), false);
  assert.equal(isPublicUploadEntityType('TICKET'), false);
  assert.equal(isPublicUploadEntityType('DELIVERY_PROOF'), false);
});

test('canAccessPrivateUpload enforces owner, admin, or authorized order participant RBAC', () => {
  assert.equal(canAccessPrivateUpload({ roleCode: 'ADMIN', userId: 1, ownerUserId: 99 }), true);
  assert.equal(canAccessPrivateUpload({ roleCode: 'SUPER_ADMIN', userId: 2, ownerUserId: 99 }), true);
  assert.equal(canAccessPrivateUpload({ roleCode: 'DRIVER', userId: 50, ownerUserId: 50 }), true);
  assert.equal(canAccessPrivateUpload({ roleCode: 'CUSTOMER', userId: 12, ownerUserId: 99, orderParticipantAllowed: true }), true);
  assert.equal(canAccessPrivateUpload({ roleCode: 'CUSTOMER', userId: 12, ownerUserId: 99, orderParticipantAllowed: false }), false);
  assert.equal(canAccessPrivateUpload({}), false);
});

test('appendUploadTokenUrl attaches bearer query token only to upload and document endpoints', () => {
  assert.equal(
    appendUploadTokenUrl('/api/uploads/abc-123.png', 'tok-1'),
    '/api/uploads/abc-123.png?token=tok-1',
  );
  assert.equal(
    appendUploadTokenUrl('/api/documents/44/content', 'tok 2'),
    '/api/documents/44/content?token=tok%202',
  );
  assert.equal(
    appendUploadTokenUrl('/api/uploads/abc-123.png?token=already', 'tok-1'),
    '/api/uploads/abc-123.png?token=already',
  );
  assert.equal(appendUploadTokenUrl('https://example.com/photo.jpg', 'tok-1'), 'https://example.com/photo.jpg');
  assert.equal(appendUploadTokenUrl('/api/uploads/abc-123.png', null), '/api/uploads/abc-123.png');
});
