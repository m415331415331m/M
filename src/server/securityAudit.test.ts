import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { eq, inArray } from 'drizzle-orm';
import { createPool, db } from '../db/index.ts';
import {
  auditLogs,
  customers,
  roles,
  sessions,
  users,
  wallets,
} from '../db/schema.ts';
import { hashPassword } from './authTokens.ts';

const BASE_URL = 'http://localhost:3000';

async function api<T>(
  routePath: string,
  options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; data: T; headers: Headers }> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  const res = await fetch(`${BASE_URL}${routePath}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data = {} as T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    // ignore non-json
  }
  return { status: res.status, data, headers: res.headers };
}

test('Security hardening: RBAC boundaries, privilege escalation blocks, passwordHash redaction, session revocation & CORS', async () => {
  const suffix = Date.now().toString(36);
  const createdUserIds: number[] = [];

  try {
    // 1. CORS check: never reflects wildcard '*' for API routes; only explicit allowed origin
    const noOriginCors = await api('/api/public/stores');
    assert.equal(noOriginCors.status, 200);
    assert.notEqual(noOriginCors.headers.get('access-control-allow-origin'), '*');

    const localOriginCors = await api('/api/public/stores', {
      headers: { Origin: 'http://localhost:3000' },
    });
    assert.equal(localOriginCors.headers.get('access-control-allow-origin'), 'http://localhost:3000');

    const rogueOriginCors = await api('/api/public/stores', {
      headers: { Origin: 'https://evil-attacker.example.com' },
    });
    assert.equal(rogueOriginCors.headers.get('access-control-allow-origin'), null);

    // 2. Public registration MUST reject ADMIN / SUPER_ADMIN self-registration
    for (const forbiddenRole of ['ADMIN', 'SUPER_ADMIN']) {
      const regAttempt = await api<{ error?: string }>('/api/auth/register', {
        method: 'POST',
        body: {
          email: `escalate-${forbiddenRole}-${suffix}@wesal-test.ye`,
          password: 'Password#123',
          fullName: 'Privilege Attacker',
          role: forbiddenRole,
        },
      });
      assert.equal(regAttempt.status, 403, `Self-registration as ${forbiddenRole} must fail with 403`);
    }

    // 3. Create legitimate Customer, ADMIN, and SUPER_ADMIN actors for boundary checks
    const custReg = await api<{ token: string; user: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `sec-cust-${suffix}@wesal-test.ye`,
        password: 'CustomerPass#123',
        fullName: 'Sec Customer',
        role: 'CUSTOMER',
      },
    });
    assert.equal(custReg.status, 201);
    const custId = custReg.data.user.id;
    const custToken = custReg.data.token;
    createdUserIds.push(custId);

    const [adminRole] = await db.select().from(roles).where(eq(roles.code, 'ADMIN')).limit(1);
    const [superRole] = await db.select().from(roles).where(eq(roles.code, 'SUPER_ADMIN')).limit(1);
    assert.ok(adminRole && superRole);
    const pwHash = await hashPassword('WesalSecAdmin#99');

    const [adminUser] = await db
      .insert(users)
      .values({
        email: `sec-admin-${suffix}@wesal-test.ye`,
        passwordHash: pwHash,
        fullName: 'Sec Admin',
        roleId: adminRole.id,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(adminUser.id);

    const [superUser] = await db
      .insert(users)
      .values({
        email: `sec-super-${suffix}@wesal-test.ye`,
        passwordHash: pwHash,
        fullName: 'Sec Super Admin',
        roleId: superRole.id,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(superUser.id);

    const adminLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: adminUser.email, password: 'WesalSecAdmin#99' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token;

    // 4. Customer RBAC checks: blocked from admin, merchant, and sysadmin endpoints
    const custToAdmin = await api('/api/admin/users', { token: custToken });
    assert.equal(custToAdmin.status, 403);
    const custToMerchant = await api('/api/merchant/orders', { token: custToken });
    assert.equal(custToMerchant.status, 403);
    const custToSysAdmin = await api('/api/sysadmin/overview', { token: custToken });
    assert.equal(custToSysAdmin.status, 403);

    // 5. Regular ADMIN blocked from sysadmin & modifying/escalating SUPER_ADMIN
    const adminToSys = await api('/api/sysadmin/overview', { token: adminToken });
    assert.equal(adminToSys.status, 403);

    const escalateSelf = await api(`/api/admin/users/${custId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { roleCode: 'SUPER_ADMIN' },
    });
    assert.equal(escalateSelf.status, 403, 'Regular ADMIN must NOT promote any user to SUPER_ADMIN');

    const touchSuper = await api(`/api/admin/users/${superUser.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { isActive: false },
    });
    assert.equal(touchSuper.status, 403, 'Regular ADMIN must NOT modify SUPER_ADMIN account');

    const selfDeactivate = await api(`/api/admin/users/${adminUser.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { isActive: false },
    });
    assert.equal(selfDeactivate.status, 400, 'Admin must NOT self-deactivate active account');

    // 6. PATCH /api/admin/users/:id must NOT return passwordHash & MUST revoke active sessions when deactivated
    const suspendCust = await api<{ user: Record<string, unknown> }>(`/api/admin/users/${custId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { isActive: false },
    });
    assert.equal(suspendCust.status, 200);
    assert.equal('passwordHash' in suspendCust.data.user, false, 'PATCH /admin/users/:id must never return passwordHash');
    assert.equal(suspendCust.data.user.isActive, false);

    // Customer's existing bearer token MUST immediately fail on protected routes
    const revokedTokenCheck = await api('/api/customer/orders', { token: custToken });
    assert.equal(revokedTokenCheck.status, 401, 'Deactivated user session must be revoked immediately');
  } finally {
    if (createdUserIds.length > 0) {
      await db.delete(customers).where(inArray(customers.userId, createdUserIds));
      await db.delete(wallets).where(inArray(wallets.userId, createdUserIds));
      await db.delete(sessions).where(inArray(sessions.userId, createdUserIds));
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await createPool().end().catch(() => {});
  }
});
