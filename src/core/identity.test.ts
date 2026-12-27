import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractPhoneDigitsVariants,
  isDuplicateStoreNameInCity,
  isValidPhoneInput,
  normalizeDigits,
  normalizeEntityName,
  normalizePhone,
} from './identity.ts';

test('normalizeDigits converts Arabic-Indic and Persian digits', () => {
  assert.equal(normalizeDigits('٠٧٧١٥٤٠٧٢٧'), '0771540727');
  assert.equal(normalizeDigits('+٩٦٧ ٧٧١-٥٤٠-٧٢٧'), '+967 771-540-727');
});

test('normalizePhone canonicalizes all Yemeni phone variants to +9677XXXXXXXX', () => {
  assert.equal(normalizePhone('771540727'), '+967771540727');
  assert.equal(normalizePhone('0771540727'), '+967771540727');
  assert.equal(normalizePhone('+967 771 540 727'), '+967771540727');
  assert.equal(normalizePhone('00967771540727'), '+967771540727');
  assert.equal(normalizePhone('٩٦٧٧٧١٥٤٠٧٢٧'), '+967771540727');
});

test('normalizePhone preserves international E.164 numbers and rejects invalid short inputs', () => {
  assert.equal(normalizePhone('+966501234567'), '+966501234567');
  assert.equal(normalizePhone('12345'), '');
  assert.equal(normalizePhone(''), '');
  assert.equal(isValidPhoneInput('771540727'), true);
  assert.equal(isValidPhoneInput('123'), false);
});

test('extractPhoneDigitsVariants produces consistent lookup variants across formats', () => {
  const v1 = extractPhoneDigitsVariants('0771540727');
  const v2 = extractPhoneDigitsVariants('+967 771-540-727');
  assert.equal(v1.canonical, '+967771540727');
  assert.equal(v2.canonical, '+967771540727');
  assert.equal(v1.localDigits, '771540727');
  assert.equal(v2.localDigits, '771540727');
  assert.ok(v1.variants.includes('771540727'));
  assert.ok(v1.variants.includes('+967771540727'));
  assert.ok(v1.variants.includes('0771540727'));
  assert.ok(v1.variants.includes('967771540727'));
});

test('isDuplicateStoreNameInCity catches duplicate Arabic/English store names in same city', () => {
  assert.equal(normalizeEntityName('مطعم هَرْفِي '), 'مطعم هرفي');
  const existing = [{ nameAr: 'هرفي', nameEn: 'Harfe', city: 'صنعاء' }];
  assert.equal(isDuplicateStoreNameInCity('هرفي', 'Herfe', 'صنعاء', existing), true);
  assert.equal(isDuplicateStoreNameInCity('هرفي جديد', 'Harfe', 'صنعاء', existing), true);
  // Same brand in another city is allowed (branch in Aden)
  assert.equal(isDuplicateStoreNameInCity('هرفي', 'Harfe', 'عدن', existing), false);
});
