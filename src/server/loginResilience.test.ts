import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { eq, inArray } from 'drizzle-orm';
import { createPool, db } from '../db/index.ts';
import { loginAttempts, roles, sessions, users } from '../db/schema.ts';
import { hashPassword } from './authTokens.ts';

const BASE_URL = 'http://localhost:3000';
const GENERIC_MISMATCH_AR = 'هذا الحساب ليس من نفس النوع المخصص لهذه البوابة.';
const GENERIC_MISMATCH_EN = 'This account is not of the type authorized for this portal.';
const FORBIDDEN_ROLE_WORDS = /admin|super_admin|driver|merchant|customer|مسؤول|إدارة|مندوب|سائق|تاجر|عميل/i;

async function loginPost(body: Record<string, unknown>) {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    error?: string;
    errorAr?: string;
    errorCode?: string;
  };
  return { status: res.status, data };
}

test('Login resilience: wrong-credential isolation, recovery on valid login, and uniform non-enumerating portal mismatch errors', async () => {
  const suffix = Date.now().toString(36);
  const password = `WesalLogin!${suffix}`;
  const pwHash = await hashPassword(password);
  const createdUserIds: number[] = [];
  const createdEmails: string[] = [];

  try {
    const roleRows = await db.select().from(roles);
    const byCode = new Map(roleRows.map((r) => [r.code, r.id]));

    const specs = [
      { key: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN', email: `lr-super-${suffix}@wesal-test.ye`, wrongPortals: ['WEB', 'CUSTOMER_APP', 'DRIVER_APP', 'MOBILE', 'MERCHANT'], rightPortal: 'SYSADMIN' },
      { key: 'ADMIN', roleCode: 'ADMIN', email: `lr-admin-${suffix}@wesal-test.ye`, wrongPortals: ['WEB', 'CUSTOMER_APP', 'DRIVER_APP', 'MOBILE', 'MERCHANT', 'SYSADMIN'], rightPortal: 'ADMIN' },
      { key: 'MERCHANT', roleCode: 'MERCHANT', email: `lr-merch-${suffix}@wesal-test.ye`, wrongPortals: ['WEB', 'CUSTOMER_APP', 'DRIVER_APP', 'MOBILE', 'ADMIN', 'SYSADMIN'], rightPortal: 'MERCHANT' },
      { key: 'DRIVER', roleCode: 'DRIVER', email: `lr-drv-${suffix}@wesal-test.ye`, wrongPortals: ['WEB', 'CUSTOMER_APP', 'MERCHANT', 'ADMIN', 'SYSADMIN', 'DESKTOP'], rightPortal: 'DRIVER_APP' },
      { key: 'CUSTOMER', roleCode: 'CUSTOMER', email: `lr-cust-${suffix}@wesal-test.ye`, wrongPortals: ['DRIVER_APP', 'MERCHANT', 'ADMIN', 'SYSADMIN', 'DESKTOP'], rightPortal: 'CUSTOMER_APP' },
    ];

    for (const s of specs) {
      const roleId = byCode.get(s.roleCode);
      assert.ok(roleId, `Role ${s.roleCode} must exist`);
      const [u] = await db
        .insert(users)
        .values({
          email: s.email,
          passwordHash: pwHash,
          fullName: `LR ${s.key}`,
          roleId,
          preferredLang: 'ar',
          isActive: true,
        })
        .returning();
      createdUserIds.push(u.id);
      createdEmails.push(s.email);
    }

    // 1. Insert a deliberately malformed passwordHash account to prove verifyPassword never crashes login
    const badHashEmail = `lr-badhash-${suffix}@wesal-test.ye`;
    const [badHashUser] = await db
      .insert(users)
      .values({
        email: badHashEmail,
        passwordHash: 'corrupted:not-valid-hex-zzzz',
        fullName: 'LR BadHash',
        roleId: byCode.get('CUSTOMER')!,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(badHashUser.id);
    createdEmails.push(badHashEmail);

    const badHashRes = await loginPost({ email: badHashEmail, password: 'any-password', expectedPortal: 'WEB' });
    assert.equal(badHashRes.status, 401, 'Malformed stored hash must return clean 401 without crashing');

    // 2. Repeated wrong passwords on Account A (16 consecutive attempts -> triggers per-account throttle on A only)
    const adminSpec = specs[1];
    const custSpec = specs[4];
    for (let i = 0; i < 15; i++) {
      const wrong = await loginPost({ email: adminSpec.email, password: `wrong-${i}`, expectedPortal: 'ADMIN' });
      assert.equal(wrong.status, 401, `Attempt ${i + 1} with wrong password must return 401`);
      assert.equal(FORBIDDEN_ROLE_WORDS.test(wrong.data.errorAr || ''), false);
      assert.equal(FORBIDDEN_ROLE_WORDS.test(wrong.data.error || ''), false);
    }
    const throttledA = await loginPost({ email: adminSpec.email, password: 'wrong-final', expectedPortal: 'ADMIN' });
    assert.equal(throttledA.status, 429, 'Account A must be rate-limited after 15 consecutive failures');

    // 3. Account B MUST still log in immediately with HTTP 200 from the exact same IP!
    const validB = await loginPost({ email: custSpec.email, password, expectedPortal: 'CUSTOMER_APP' });
    assert.equal(validB.status, 200, 'Failures on Account A must NEVER block Account B from signing in');
    assert.ok(validB.data.token);

    // 4. Account C (Driver): 3 wrong passwords on CUSTOMER_APP must return 401 (NOT 403 -> zero role leak before password check),
    //    then immediately succeed on DRIVER_APP with HTTP 200!
    const driverSpec = specs[3];
    for (let i = 0; i < 3; i++) {
      const wrongPortalWrongPass = await loginPost({
        email: driverSpec.email,
        password: `bad-pass-${i}`,
        expectedPortal: 'CUSTOMER_APP',
      });
      assert.equal(wrongPortalWrongPass.status, 401, 'Wrong password on wrong portal must return 401, never reveal role');
      assert.equal(FORBIDDEN_ROLE_WORDS.test(wrongPortalWrongPass.data.errorAr || ''), false);
    }
    const validDrvAfterFails = await loginPost({ email: driverSpec.email, password, expectedPortal: 'DRIVER_APP' });
    assert.equal(validDrvAfterFails.status, 200, 'Valid login after wrong attempts must succeed immediately');

    // Clear Account A's synthetic 15 failures so we can also verify A's valid login & mismatch responses
    await db.delete(loginAttempts).where(eq(loginAttempts.email, adminSpec.email));

    // 5. After 5 failures (under throttle cap), valid password on Account A MUST succeed immediately and reset failure streak
    for (let i = 0; i < 5; i++) {
      assert.equal((await loginPost({ email: adminSpec.email, password: `typo-${i}`, expectedPortal: 'ADMIN' })).status, 401);
    }
    const validAAfterTypos = await loginPost({ email: adminSpec.email, password, expectedPortal: 'ADMIN' });
    assert.equal(validAAfterTypos.status, 200, 'Valid login after multiple wrong attempts must succeed immediately');

    // 6. Wrong-portal logins across ALL 5 roles must ALL return identical generic 403 PORTAL_ROLE_MISMATCH with zero role words
    for (const s of specs) {
      for (const wp of s.wrongPortals) {
        const res = await loginPost({ email: s.email, password, expectedPortal: wp });
        assert.equal(res.status, 403, `${s.key} must be rejected on ${wp}`);
        assert.equal(res.data.errorCode, 'PORTAL_ROLE_MISMATCH', `${s.key} on ${wp} must use generic errorCode`);
        assert.equal(res.data.errorAr, GENERIC_MISMATCH_AR, `${s.key} on ${wp} must use generic Arabic message`);
        assert.equal(res.data.error, GENERIC_MISMATCH_EN, `${s.key} on ${wp} must use generic English message`);
        assert.equal(FORBIDDEN_ROLE_WORDS.test(res.data.errorAr || ''), false, `${s.key} on ${wp} leaked role word in errorAr`);
        assert.equal(FORBIDDEN_ROLE_WORDS.test(res.data.error || ''), false, `${s.key} on ${wp} leaked role word in error`);
      }

      // And right portal must still succeed!
      const ok = await loginPost({ email: s.email, password, expectedPortal: s.rightPortal });
      assert.equal(ok.status, 200, `${s.key} must still sign in cleanly on ${s.rightPortal}`);
      assert.ok(ok.data.token);
    }

    // 7. Server health remains green after all failed/throttled/mismatched attempts
    const health = await fetch(`${BASE_URL}/api/health`);
    assert.equal(health.status, 200);
  } finally {
    if (createdEmails.length > 0) {
      await db.delete(loginAttempts).where(inArray(loginAttempts.email, createdEmails));
    }
    if (createdUserIds.length > 0) {
      await db.delete(sessions).where(inArray(sessions.userId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await createPool().end().catch(() => {});
  }
});
