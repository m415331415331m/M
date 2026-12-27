import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inArray, eq } from 'drizzle-orm';
import { createPool, db } from '../src/db/index.ts';
import {
  addresses,
  auditLogs,
  biometricCredentials,
  categories,
  commissions,
  coupons,
  customers,
  documents,
  driverAssignments,
  driverLocations,
  drivers,
  favorites,
  loginAttempts,
  merchants,
  notifications,
  orderItems,
  orderMessages,
  orders,
  payments,
  platformSettings,
  products,
  reviews,
  roles,
  sessions,
  settlements,
  statusHistory,
  stores,
  supportTickets,
  systemBackups,
  uploads,
  users,
  wallets,
  walletTransactions,
} from '../src/db/schema.ts';
import { hashPassword } from '../src/server/authTokens.ts';

const BASE_URL = 'http://localhost:3000';
const WS_URL = 'ws://localhost:3000/ws';

async function api<T>(
  routePath: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; data: T; text?: string }> {
  const headers: Record<string, string> = {};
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
    // non-json response (e.g. CSV)
  }
  return { status: res.status, data, text };
}

test('MAWASIL Enterprise Security, Yemen Config & Full End-to-End Lifecycle', async () => {
  const suffix = Date.now().toString(36);
  const createdUserIds: number[] = [];
  const createdMerchantIds: number[] = [];
  const createdStoreIds: number[] = [];
  const createdDriverIds: number[] = [];
  const createdOrderIds: number[] = [];
  const createdCustomerIds: number[] = [];
  const createdCouponCodes: string[] = [];
  const createdTicketIds: number[] = [];
  const createdDocIds: number[] = [];
  const createdBackupIds: number[] = [];
  const createdSettlementIds: number[] = [];
  const createdUploadFiles: string[] = [];

  let wsAdmin: WebSocket | null = null;
  let wsCustB: WebSocket | null = null;
  let wsGuest: WebSocket | null = null;
  let wsDrvPending: WebSocket | null = null;

  try {
    // 1. Health, Site Config (Yemen / YER) & Unauthenticated WS Rejection
    const health = await api<{ status: string; database: string }>('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.database, 'connected');

    const siteCfg = await api<{
      deliveryDefaults: { currencyCode: string; defaultCity: string; countryCode: string };
      appVersions?: {
        releasesPageUrl?: string;
        customerAndroid?: { packageId?: string; downloadUrl?: string };
        customerIos?: { bundleIdentifier?: string; downloadUrl?: string };
        driverAndroid?: { packageId?: string; downloadUrl?: string };
        driverIos?: { bundleIdentifier?: string; downloadUrl?: string };
        desktopWindows?: { packageId?: string; downloadUrl?: string };
      };
    }>('/api/public/site-config');
    assert.equal(siteCfg.status, 200);
    assert.equal(siteCfg.data.deliveryDefaults.currencyCode, 'YER');
    assert.equal(siteCfg.data.deliveryDefaults.countryCode, 'YE');
    assert.equal(siteCfg.data.appVersions?.customerAndroid?.packageId, 'com.wesal.customer');
    assert.equal(siteCfg.data.appVersions?.customerIos?.bundleIdentifier, 'com.wesal.customer');
    assert.equal(siteCfg.data.appVersions?.driverAndroid?.packageId, 'com.wesal.driver');
    assert.equal(siteCfg.data.appVersions?.driverIos?.bundleIdentifier, 'com.wesal.driver');
    assert.equal(siteCfg.data.appVersions?.desktopWindows?.packageId, 'com.wesal.desktop');
    for (const requiredUrl of [
      siteCfg.data.appVersions?.customerAndroid?.downloadUrl,
      siteCfg.data.appVersions?.driverAndroid?.downloadUrl,
      siteCfg.data.appVersions?.desktopWindows?.downloadUrl,
    ]) {
      assert.ok(
        requiredUrl?.startsWith('https://github.com/m415331415331m/M/releases/'),
        `Required release downloadUrl must point to official GitHub Releases: ${requiredUrl}`,
      );
    }
    for (const optionalUrl of [
      siteCfg.data.appVersions?.customerIos?.downloadUrl,
      siteCfg.data.appVersions?.driverIos?.downloadUrl,
    ]) {
      if (optionalUrl) {
        assert.ok(
          optionalUrl.startsWith('https://github.com/m415331415331m/M/releases/'),
          `Optional iOS downloadUrl must point to official GitHub Releases when present: ${optionalUrl}`,
        );
      }
    }

    // Public stores & active offers endpoints must return clean JSON arrays without dummy seed dependency
    const pubStoresRes = await api<{ stores: Array<{ id: number; slug: string; type: string; imageUrl?: string }> }>('/api/public/stores');
    assert.equal(pubStoresRes.status, 200);
    assert.ok(Array.isArray(pubStoresRes.data.stores), 'GET /api/public/stores must return a stores array');
    for (const st of pubStoresRes.data.stores) {
      assert.ok(Number(st.id) > 0 && Boolean(st.slug) && Boolean(st.type), 'Each public store must include id, slug, and type');
    }

    const pubOffersRes = await api<{ coupons: Array<{ code: string }> }>('/api/public/offers');
    assert.equal(pubOffersRes.status, 200);
    assert.ok(Array.isArray(pubOffersRes.data.coupons), 'GET /api/public/offers must return a coupons array');

    // Unknown API routes MUST return JSON 404, never SPA HTML
    const notFoundRes = await api<{ error?: string }>('/api/nonexistent-endpoint-test');
    assert.equal(notFoundRes.status, 404);
    assert.ok(notFoundRes.data.error, '404 API route must return structured JSON error');

    // Invalid/forged WebSocket token MUST be rejected with 4001
    const invalidTokenCloseCode = await new Promise<number>((resolve, reject) => {
      const sock = new WebSocket(`${WS_URL}?token=invalid-forged-token-test`);
      const timer = setTimeout(() => {
        sock.close();
        reject(new Error('Invalid token WS timeout'));
      }, 4000);
      sock.addEventListener('close', (ev) => {
        clearTimeout(timer);
        resolve(ev.code);
      });
      sock.addEventListener('error', () => {
        // close event fires next
      });
    });
    assert.equal(invalidTokenCloseCode, 4001, 'Invalid WS token must close with 4001');

    // Tokenless WebSocket connects strictly as read-only GUEST (public catalog/maintenance only)
    const guestConnected = await new Promise<{ userId: number; roleCode: string }>((resolve, reject) => {
      const sock = new WebSocket(WS_URL);
      const timer = setTimeout(() => {
        sock.close();
        reject(new Error('Guest WS connect timeout'));
      }, 4000);
      sock.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { event?: string; userId?: number; roleCode?: string };
          if (msg.event === 'connected') {
            clearTimeout(timer);
            sock.close();
            resolve({ userId: Number(msg.userId ?? -1), roleCode: String(msg.roleCode ?? '') });
          }
        } catch {
          // ignore
        }
      });
    });
    assert.equal(guestConnected.userId, 0);
    assert.equal(guestConnected.roleCode, 'GUEST');

    // 2. Create temporary E2E SUPER_ADMIN in DB for testing Admin & SysAdmin flows
    const [superAdminRole] = await db.select().from(roles).where(eq(roles.code, 'SUPER_ADMIN')).limit(1);
    assert.ok(superAdminRole, 'SUPER_ADMIN role must exist');
    const e2eAdminEmail = `e2e-sysadmin-${suffix}@mawasil.test`;
    const e2eAdminPass = `SysAdm1n!${suffix}`;
    const [e2eAdminUser] = await db
      .insert(users)
      .values({
        email: e2eAdminEmail,
        passwordHash: await hashPassword(e2eAdminPass),
        fullName: 'E2E SysAdmin',
        roleId: superAdminRole.id,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(e2eAdminUser.id);

    const adminLogin = await api<{ token: string; user: { roleCode: string } }>('/api/auth/login', {
      method: 'POST',
      body: { email: e2eAdminEmail, password: e2eAdminPass, expectedPortal: 'DESKTOP' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token;

    // Consolidated portal isolation checks on Super Admin (must return generic non-enumerating error)
    const forbiddenRoleWords = /admin|super_admin|driver|merchant|customer|مسؤول|إدارة|مندوب|سائق|تاجر|عميل/i;
    for (const portal of ['CUSTOMER_APP', 'DRIVER_APP', 'MOBILE'] as const) {
      const adminMobAttempt = await api<{ errorCode?: string; error?: string; errorAr?: string }>('/api/auth/login', {
        method: 'POST',
        body: { email: e2eAdminEmail, password: e2eAdminPass, expectedPortal: portal },
      });
      assert.equal(adminMobAttempt.status, 403, `Management role must be rejected by ${portal} login gate`);
      assert.equal(adminMobAttempt.data.errorCode, 'PORTAL_ROLE_MISMATCH');
      assert.equal(adminMobAttempt.data.errorAr, 'هذا الحساب ليس من نفس النوع المخصص لهذه البوابة.');
      assert.equal(forbiddenRoleWords.test(adminMobAttempt.data.errorAr || ''), false);
      assert.equal(forbiddenRoleWords.test(adminMobAttempt.data.error || ''), false);
    }

    assert.equal(
      (await api('/api/auth/login', { method: 'POST', body: { email: e2eAdminEmail, password: e2eAdminPass, expectedPortal: 'WEB' } })).status,
      403,
      'Management role must be rejected by Public Web login gate',
    );

    // Ops ADMIN must be blocked from SUPER_ADMIN-only /api/sysadmin/overview
    const [opsAdminRole] = await db.select().from(roles).where(eq(roles.code, 'ADMIN')).limit(1);
    assert.ok(opsAdminRole);
    const opsEmail = `e2e-ops-${suffix}@mawasil.test`;
    const opsPass = `OpsAdm1n!${suffix}`;
    const [opsUser] = await db
      .insert(users)
      .values({
        email: opsEmail,
        passwordHash: await hashPassword(opsPass),
        fullName: 'E2E Ops Admin',
        roleId: opsAdminRole.id,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(opsUser.id);
    const opsLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: opsEmail, password: opsPass, expectedPortal: 'DESKTOP' },
    });
    assert.equal(opsLogin.status, 200);
    assert.equal(
      (await api('/api/sysadmin/overview', { token: opsLogin.data.token })).status,
      403,
      'Operations ADMIN must NOT access SUPER_ADMIN system console',
    );

    // Connect authenticated Admin WS
    const adminWsEvents: Array<{ event: string; payload: Record<string, unknown> }> = [];
    wsAdmin = new WebSocket(`${WS_URL}?token=${encodeURIComponent(adminToken)}`);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Admin WS connect timeout')), 4000);
      wsAdmin!.addEventListener('open', () => {
        clearTimeout(t);
        resolve();
      });
      wsAdmin!.addEventListener('error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });
    wsAdmin.addEventListener('message', (ev) => {
      try {
        adminWsEvents.push(JSON.parse(String(ev.data)));
      } catch {
        // ignore
      }
    });

    // 3. Customer A & Customer B Registration (Sana'a addresses + session revocation test)
    const custAReg = await api<{ token: string; user: { id: number; roleCode: string } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `e2e-cust-a-${suffix}@mawasil.test`,
        password: 'Password123!',
        fullName: 'عميل صنعاء أ',
        phone: '+967770001111',
        role: 'CUSTOMER',
      },
    });
    assert.equal(custAReg.status, 201);
    createdUserIds.push(custAReg.data.user.id);
    let custAToken = custAReg.data.token;

    const custBReg = await api<{ token: string; user: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `e2e-cust-b-${suffix}@mawasil.test`,
        password: 'Password123!',
        fullName: 'عميل آخر ب',
        phone: '+967770002222',
        role: 'CUSTOMER',
      },
    });
    assert.equal(custBReg.status, 201);
    createdUserIds.push(custBReg.data.user.id);
    const custBToken = custBReg.data.token;

    // Customer B WS to verify isolation (must NOT receive Customer A order chat/GPS)
    const custBWsEvents: Array<{ event: string; payload: Record<string, unknown> }> = [];
    wsCustB = new WebSocket(`${WS_URL}?token=${encodeURIComponent(custBToken)}`);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CustB WS connect timeout')), 4000);
      wsCustB!.addEventListener('open', () => {
        clearTimeout(t);
        resolve();
      });
    });
    wsCustB.addEventListener('message', (ev) => {
      try {
        custBWsEvents.push(JSON.parse(String(ev.data)));
      } catch {
        // ignore
      }
    });

    const custRows = await db.select().from(customers).where(inArray(customers.userId, [custAReg.data.user.id, custBReg.data.user.id]));
    createdCustomerIds.push(...custRows.map((c) => c.id));

    const addrRes = await api<{ address: { id: number } }>('/api/customer/addresses', {
      method: 'POST',
      token: custAToken,
      body: {
        label: 'المنزل',
        city: 'صنعاء',
        district: 'حدة',
        street: 'شارع حدة',
        lat: 15.3547,
        lng: 44.2066,
        isDefault: true,
      },
    });
    assert.equal(addrRes.status, 201);
    const addressId = addrRes.data.address.id;

    // Update address via PATCH & test normalized phone login
    const addrPatch = await api<{ address: { id: number; label: string; building?: string } }>(`/api/customer/addresses/${addressId}`, {
      method: 'PATCH',
      token: custAToken,
      body: { label: 'المنزل المحدث', building: 'برج 4', isDefault: true },
    });
    assert.equal(addrPatch.status, 200);
    assert.equal(addrPatch.data.address.label, 'المنزل المحدث');

    const phoneLogin = await api<{ token: string; user: { id: number } }>('/api/auth/login', {
      method: 'POST',
      body: { identifier: '+967 770-001111', password: 'Password123!', expectedPortal: 'MOBILE' },
    });
    assert.equal(phoneLogin.status, 200, 'Normalized phone login must succeed');
    assert.equal(phoneLogin.data.user.id, custAReg.data.user.id);

    const localPhoneLogin = await api<{ token: string; user: { id: number } }>('/api/auth/login', {
      method: 'POST',
      body: { identifier: '770001111', password: 'Password123!', expectedPortal: 'MOBILE', rememberMe: true },
    });
    assert.equal(localPhoneLogin.status, 200, 'Local Yemen phone login without +967 prefix must succeed');
    assert.equal(localPhoneLogin.data.user.id, custAReg.data.user.id);

    // 3b. Biometric Auth full lifecycle (Register -> Status -> Login -> Password Reset -> Disable)
    const bioDeviceId = `e2e-bio-${suffix}`;
    const bioSecret = `secret-${suffix}-${Date.now()}`;
    const bioRegRes = await api<{ ok: boolean; enabled: boolean; deviceId: string }>('/api/auth/biometric/register', {
      method: 'POST',
      token: custAToken,
      body: { deviceId: bioDeviceId, deviceSecret: bioSecret, deviceLabel: 'E2E Android Pixel' },
    });
    assert.equal(bioRegRes.status, 200);
    assert.equal(bioRegRes.data.ok, true);
    assert.equal(bioRegRes.data.enabled, true);

    const bioStatusRes = await api<{ enabled: boolean; devices: Array<{ deviceId: string }> }>(
      '/api/auth/biometric/status',
      { token: custAToken },
    );
    assert.equal(bioStatusRes.status, 200);
    assert.equal(bioStatusRes.data.enabled, true);
    assert.equal(bioStatusRes.data.devices.some((c) => c.deviceId === bioDeviceId), true);

    const bioLoginRes = await api<{ token: string; user: { id: number } }>('/api/auth/biometric/login', {
      method: 'POST',
      body: { deviceId: bioDeviceId, deviceSecret: bioSecret, expectedPortal: 'CUSTOMER_APP' },
    });
    assert.equal(bioLoginRes.status, 200, 'Biometric quick sign-in in Customer App must succeed');
    assert.equal(bioLoginRes.data.user.id, custAReg.data.user.id);

    const bioWrongAppRes = await api<{ errorCode?: string; error?: string; errorAr?: string }>('/api/auth/biometric/login', {
      method: 'POST',
      body: { deviceId: bioDeviceId, deviceSecret: bioSecret, expectedPortal: 'DRIVER_APP' },
    });
    assert.equal(bioWrongAppRes.status, 403, 'Customer biometric credential must be rejected in Driver App');
    assert.equal(bioWrongAppRes.data.errorCode, 'PORTAL_ROLE_MISMATCH');
    assert.equal(bioWrongAppRes.data.errorAr, 'هذا الحساب ليس من نفس النوع المخصص لهذه البوابة.');

    const bioResetRes = await api<{ ok: boolean; token: string }>('/api/auth/biometric/reset-password', {
      method: 'POST',
      body: { deviceId: bioDeviceId, deviceSecret: bioSecret, newPassword: 'NewBioPassword123!' },
    });
    assert.equal(bioResetRes.status, 200, 'Biometric instant password reset must succeed');
    assert.ok(bioResetRes.data.token);
    custAToken = bioResetRes.data.token;

    assert.equal(
      (
        await api('/api/auth/login', {
          method: 'POST',
          body: { identifier: `e2e-cust-a-${suffix}@mawasil.test`, password: 'NewBioPassword123!', expectedPortal: 'MOBILE' },
        })
      ).status,
      200,
      'Updated password from biometric recovery must work immediately',
    );

    // Forgot Password endpoint should work with both email and Yemen phone, and acknowledge biometric device
    const forgotRes = await api<{ ok: boolean; hasBiometricDevice?: boolean }>(
      '/api/auth/forgot-password',
      {
        method: 'POST',
        body: { email: `e2e-cust-a-${suffix}@mawasil.test` },
      },
    );
    assert.equal(forgotRes.status, 200);
    assert.equal(forgotRes.data.ok, true);
    assert.equal(forgotRes.data.hasBiometricDevice, true);

    const forgotPhoneRes = await api<{ ok: boolean; hasBiometricDevice?: boolean }>(
      '/api/auth/forgot-password',
      {
        method: 'POST',
        body: { email: '770001111' },
      },
    );
    assert.equal(forgotPhoneRes.status, 200);
    assert.equal(forgotPhoneRes.data.hasBiometricDevice, true);

    const bioDisableRes = await api<{ ok: boolean }>('/api/auth/biometric/disable', {
      method: 'POST',
      token: custAToken,
      body: { deviceId: bioDeviceId },
    });
    assert.equal(bioDisableRes.status, 200);

    const bioAfterDisable = await api('/api/auth/biometric/login', {
      method: 'POST',
      body: { deviceId: bioDeviceId, deviceSecret: bioSecret, expectedPortal: 'MOBILE' },
    });
    assert.equal(bioAfterDisable.status, 401, 'Disabled biometric credential must fail login immediately');

    // Public dynamic GitHub releases endpoint & automatic download redirect check (Customer + Driver Android/iOS + Windows)
    const relMetaRes = await api<{
      appVersions?: {
        customerAndroid?: { downloadUrl?: string; available?: boolean };
        customerIos?: { downloadUrl?: string; available?: boolean };
        driverAndroid?: { downloadUrl?: string; available?: boolean };
        driverIos?: { downloadUrl?: string; available?: boolean };
        desktopWindows?: { downloadUrl?: string; available?: boolean };
      };
    }>('/api/public/releases/latest');
    assert.equal(relMetaRes.status, 200);
    assert.ok(relMetaRes.data.appVersions?.customerAndroid?.downloadUrl?.startsWith('https://github.com/'));
    assert.ok(relMetaRes.data.appVersions?.driverAndroid?.downloadUrl?.startsWith('https://github.com/'));
    if (relMetaRes.data.appVersions?.customerIos?.available !== false && relMetaRes.data.appVersions?.customerIos?.downloadUrl) {
      assert.ok(relMetaRes.data.appVersions.customerIos.downloadUrl.startsWith('https://github.com/'));
    }
    if (relMetaRes.data.appVersions?.driverIos?.available !== false && relMetaRes.data.appVersions?.driverIos?.downloadUrl) {
      assert.ok(relMetaRes.data.appVersions.driverIos.downloadUrl.startsWith('https://github.com/'));
    }

    const custAndRedirect = await fetch(`${BASE_URL}/api/downloads/customer/android/latest`, { redirect: 'manual' });
    assert.equal(custAndRedirect.status, 302);
    assert.match(custAndRedirect.headers.get('location') || '', /(WESAL|MAWASIL)-(Customer|Mobile)\.apk/);

    const custIosRedirect = await fetch(`${BASE_URL}/api/downloads/customer/ios/latest`, { redirect: 'manual' });
    if (relMetaRes.data.appVersions?.customerIos?.available !== false && relMetaRes.data.appVersions?.customerIos?.downloadUrl) {
      assert.equal(custIosRedirect.status, 302);
      assert.match(custIosRedirect.headers.get('location') || '', /(WESAL|MAWASIL)-Customer-iOS\.ipa/);
    } else {
      assert.equal(custIosRedirect.status, 404);
      const body = (await custIosRedirect.json()) as { available?: boolean };
      assert.equal(body.available, false);
    }

    const drvAndRedirect = await fetch(`${BASE_URL}/api/downloads/driver/android/latest`, { redirect: 'manual' });
    assert.equal(drvAndRedirect.status, 302);
    assert.match(drvAndRedirect.headers.get('location') || '', /(WESAL|MAWASIL)-Driver\.apk/);

    const drvIosRedirect = await fetch(`${BASE_URL}/api/downloads/driver/ios/latest`, { redirect: 'manual' });
    if (relMetaRes.data.appVersions?.driverIos?.available !== false && relMetaRes.data.appVersions?.driverIos?.downloadUrl) {
      assert.equal(drvIosRedirect.status, 302);
      assert.match(drvIosRedirect.headers.get('location') || '', /(WESAL|MAWASIL)-Driver-iOS\.ipa/);
    } else {
      assert.equal(drvIosRedirect.status, 404);
      const body = (await drvIosRedirect.json()) as { available?: boolean };
      assert.equal(body.available, false);
    }

    const androidRedirect = await fetch(`${BASE_URL}/api/downloads/android/latest`, { redirect: 'manual' });
    assert.equal(androidRedirect.status, 302, 'Legacy Android latest download endpoint must 302 redirect');
    assert.match(androidRedirect.headers.get('location') || '', /(WESAL|MAWASIL)-(Customer|Mobile)\.apk/);

    const iosRedirect = await fetch(`${BASE_URL}/api/downloads/ios/latest`, { redirect: 'manual' });
    if (relMetaRes.data.appVersions?.customerIos?.available !== false && relMetaRes.data.appVersions?.customerIos?.downloadUrl) {
      assert.equal(iosRedirect.status, 302, 'Legacy Apple iOS latest download endpoint must 302 redirect when IPA is attached');
      assert.match(iosRedirect.headers.get('location') || '', /(WESAL|MAWASIL)-Customer-iOS\.ipa/);
    } else {
      assert.equal(iosRedirect.status, 404);
    }

    const windowsRedirect = await fetch(`${BASE_URL}/api/downloads/windows/latest`, { redirect: 'manual' });
    assert.equal(windowsRedirect.status, 302, 'Direct Windows latest download endpoint must 302 redirect');
    assert.match(windowsRedirect.headers.get('location') || '', /(WESAL|MAWASIL)-Desktop-Setup\.exe/);

    // 4. Hardened Upload Validation + Merchant Onboarding + KYC + Approval
    const badUpload = await api('/api/uploads', {
      method: 'POST',
      token: custAToken,
      body: { filename: 'evil.sh', dataBase64: Buffer.from('#!/bin/sh\necho pwn').toString('base64') },
    });
    assert.equal(badUpload.status, 415, 'Non-image/PDF executable signature must fail with 415');

    // Valid 1x1 PNG header
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const merchReg = await api<{ token: string; user: { id: number }; merchant: { id: number }; store: { id: number; slug: string } }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: {
          email: `e2e-merch-${suffix}@mawasil.test`,
          password: 'Password123!',
          fullName: 'تاجر صنعاء',
          role: 'MERCHANT',
          storeNameAr: `مطعم صنعاء الاختباري ${suffix}`,
          storeNameEn: `Sanaa Test Kitchen ${suffix}`,
          storeType: 'restaurant',
          city: 'صنعاء',
          addressText: 'صنعاء - شارع الستين',
          lat: 15.3694,
          lng: 44.191,
        },
      },
    );
    assert.equal(merchReg.status, 201);
    createdUserIds.push(merchReg.data.user.id);
    createdMerchantIds.push(merchReg.data.merchant.id);
    createdStoreIds.push(merchReg.data.store.id);
    const merchToken = merchReg.data.token;

    // Customer & Merchant & Driver strict separated app isolation checks
    assert.equal(
      (await api('/api/auth/login', { method: 'POST', body: { email: `e2e-cust-a-${suffix}@mawasil.test`, password: 'NewBioPassword123!', expectedPortal: 'CUSTOMER_APP' } })).status,
      200,
    );
    const custInDrvApp = await api<{ errorCode?: string; errorAr?: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: `e2e-cust-a-${suffix}@mawasil.test`, password: 'NewBioPassword123!', expectedPortal: 'DRIVER_APP' },
    });
    assert.equal(custInDrvApp.status, 403, 'Customer MUST be rejected by separated Driver App');
    assert.equal(custInDrvApp.data.errorCode, 'PORTAL_ROLE_MISMATCH');
    assert.equal(custInDrvApp.data.errorAr, 'هذا الحساب ليس من نفس النوع المخصص لهذه البوابة.');
    assert.equal(
      (await api('/api/auth/login', { method: 'POST', body: { email: `e2e-cust-a-${suffix}@mawasil.test`, password: 'NewBioPassword123!', expectedPortal: 'WEB' } })).status,
      200,
    );
    assert.equal(
      (await api('/api/auth/login', { method: 'POST', body: { email: `e2e-cust-a-${suffix}@mawasil.test`, password: 'NewBioPassword123!', expectedPortal: 'DESKTOP' } })).status,
      403,
      'Customer must be rejected by Desktop Console',
    );
    assert.equal(
      (await api('/api/auth/login', { method: 'POST', body: { email: `e2e-merch-${suffix}@mawasil.test`, password: 'Password123!', expectedPortal: 'CUSTOMER_APP' } })).status,
      403,
      'Merchant must be rejected by Customer App',
    );
    assert.equal(
      (await api('/api/auth/login', { method: 'POST', body: { email: `e2e-merch-${suffix}@mawasil.test`, password: 'Password123!', expectedPortal: 'DRIVER_APP' } })).status,
      403,
      'Merchant must be rejected by Driver App',
    );
    assert.equal(
      (await api('/api/auth/login', { method: 'POST', body: { email: `e2e-merch-${suffix}@mawasil.test`, password: 'Password123!', expectedPortal: 'WEB' } })).status,
      403,
      'Merchant must be rejected by Public Web Storefront',
    );

    // Upload KYC image & attach to Merchant Documents
    const goodUpload = await api<{ fileUrl: string; upload: { filename: string } }>('/api/uploads', {
      method: 'POST',
      token: merchToken,
      body: { filename: 'cr.png', dataBase64: pngBase64, entityType: 'MERCHANT' },
    });
    assert.equal(goodUpload.status, 201);
    createdUploadFiles.push(goodUpload.data.upload.filename);

    const kycDoc = await api<{ document: { id: number } }>('/api/merchant/documents', {
      method: 'POST',
      token: merchToken,
      body: { docType: 'COMMERCIAL_REG', fileUrl: goodUpload.data.fileUrl },
    });
    assert.equal(kycDoc.status, 201);
    createdDocIds.push(kycDoc.data.document.id);

    // Admin requests info first, then approves KYC doc & Merchant
    const needsInfoDocRes = await api<{ document: { status: string; reviewNote: string } }>(
      `/api/admin/documents/${kycDoc.data.document.id}/review`,
      {
        method: 'POST',
        token: adminToken,
        body: { status: 'NEEDS_INFO', reviewNote: 'يرجى توضيح الختم التجاري' },
      },
    );
    assert.equal(needsInfoDocRes.status, 200);
    assert.equal(needsInfoDocRes.data.document.status, 'NEEDS_INFO');

    assert.equal(
      (await api(`/api/admin/documents/${kycDoc.data.document.id}/review`, {
        method: 'POST',
        token: adminToken,
        body: { status: 'APPROVED', reviewNote: 'وثيقة معتمدة' },
      })).status,
      200,
    );
    assert.equal(
      (await api(`/api/admin/merchants/${merchReg.data.merchant.id}/verify`, {
        method: 'POST',
        token: adminToken,
        body: { status: 'APPROVED' },
      })).status,
      200,
    );

    // Create Promo Coupon & Store Product (YER pricing)
    const testCouponCode = `YE${suffix}`.toUpperCase();
    createdCouponCodes.push(testCouponCode);
    assert.equal(
      (await api('/api/admin/coupons', {
        method: 'POST',
        token: adminToken,
        body: { code: testCouponCode, discountType: 'PERCENT', discountValue: 10, minOrderAmount: 1000, maxDiscount: 5000 },
      })).status,
      201,
    );

    const prodRes = await api<{ product: { id: number } }>('/api/merchant/products', {
      method: 'POST',
      token: merchToken,
      body: {
        storeId: merchReg.data.store.id,
        nameAr: 'سلتة يمنية اختبارية',
        nameEn: 'Test Yemeni Saltah',
        price: 3000,
        stockQty: 20,
      },
    });
    assert.equal(prodRes.status, 201);
    const productId = prodRes.data.product.id;

    // 5. Driver Onboarding + Offline Batch GPS Sync
    const drvReg = await api<{ token: string; user: { id: number }; driver: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `e2e-drv-${suffix}@mawasil.test`,
        password: 'Password123!',
        fullName: 'مندوب صنعاء',
        role: 'DRIVER',
        vehicleType: 'MOTORCYCLE',
        plateNumber: 'YE-999',
      },
    });
    assert.equal(drvReg.status, 201);
    createdUserIds.push(drvReg.data.user.id);
    createdDriverIds.push(drvReg.data.driver.id);
    const drvToken = drvReg.data.token;

    // Pending Driver gate: blocked from dispatch/availability before Admin approval
    assert.equal(
      (await api('/api/driver/availability', { method: 'POST', token: drvToken, body: { isOnline: true } })).status,
      403,
      'Pending KYC driver must NOT toggle online before approval',
    );
    assert.equal(
      (await api('/api/driver/offers', { token: drvToken })).status,
      403,
      'Pending KYC driver must NOT poll dispatch offers before approval',
    );
    assert.equal(
      (await api('/api/auth/login', { method: 'POST', body: { email: `e2e-drv-${suffix}@mawasil.test`, password: 'Password123!', expectedPortal: 'DRIVER_APP' } })).status,
      200,
    );
    const drvInCustApp = await api<{ errorCode?: string; errorAr?: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: `e2e-drv-${suffix}@mawasil.test`, password: 'Password123!', expectedPortal: 'CUSTOMER_APP' },
    });
    assert.equal(drvInCustApp.status, 403, 'Driver MUST be rejected by separated Customer App');
    assert.equal(drvInCustApp.data.errorCode, 'PORTAL_ROLE_MISMATCH');
    assert.equal(drvInCustApp.data.errorAr, 'هذا الحساب ليس من نفس النوع المخصص لهذه البوابة.');
    assert.equal(
      (await api('/api/auth/login', { method: 'POST', body: { email: `e2e-drv-${suffix}@mawasil.test`, password: 'Password123!', expectedPortal: 'DESKTOP' } })).status,
      403,
    );

    assert.equal(
      (await api(`/api/admin/drivers/${drvReg.data.driver.id}/verify`, {
        method: 'POST',
        token: adminToken,
        body: { status: 'APPROVED' },
      })).status,
      200,
    );
    assert.equal((await api('/api/driver/availability', { method: 'POST', token: drvToken, body: { isOnline: true } })).status, 200);
    assert.equal(
      (await api('/api/driver/location/batch', {
        method: 'POST',
        token: drvToken,
        body: { points: [{ lat: 15.368, lng: 44.192 }, { lat: 15.369, lng: 44.191 }] },
      })).status,
      200,
    );

    // 6. Credit Customer A Wallet + Place Idempotent WALLET Order
    assert.equal(
      (await api('/api/admin/wallets/credit', {
        method: 'POST',
        token: adminToken,
        body: { userId: custAReg.data.user.id, amount: 25000, note: 'E2E Topup' },
      })).status,
      200,
    );

    const idempKey = `e2e-key-${suffix}`;
    const order1 = await api<{ order: { id: number; orderNumber: string; discountAmount: string; deliveryOtpCode?: string } }>(
      '/api/customer/orders',
      {
        method: 'POST',
        token: custAToken,
        body: {
          storeId: merchReg.data.store.id,
          addressId,
          paymentMethod: 'WALLET',
          couponCode: testCouponCode,
          idempotencyKey: idempKey,
          items: [{ productId, quantity: 2 }], // 6000 YER -> 10% = 600 YER discount
        },
      },
    );
    assert.equal(order1.status, 201);
    const orderId = order1.data.order.id;
    createdOrderIds.push(orderId);
    assert.equal(Number(order1.data.order.discountAmount), 600);

    // Duplicate retry with identical idempotencyKey MUST return same order (deduplicated)
    const orderDup = await api<{ order: { id: number }; deduplicated?: boolean }>('/api/customer/orders', {
      method: 'POST',
      token: custAToken,
      body: {
        storeId: merchReg.data.store.id,
        addressId,
        paymentMethod: 'WALLET',
        idempotencyKey: idempKey,
        items: [{ productId, quantity: 2 }],
      },
    });
    assert.equal(orderDup.status, 200);
    assert.equal(orderDup.data.order.id, orderId);
    assert.equal(orderDup.data.deduplicated, true);

    // 7. Merchant KDS Queue + Finance CSV Export + Order Chat Room Isolation
    const kdsRes = await api<{ orders: Array<{ id: number }> }>('/api/merchant/kds', { token: merchToken });
    assert.equal(kdsRes.status, 200);
    assert.equal(kdsRes.data.orders.some((o) => o.id === orderId), true);

    assert.equal((await api(`/api/merchant/orders/${orderId}/accept`, { method: 'POST', token: merchToken, body: { prepMinutes: 15 } })).status, 200);
    assert.equal((await api(`/api/merchant/orders/${orderId}/preparing`, { method: 'POST', token: merchToken })).status, 200);
    assert.equal((await api(`/api/merchant/orders/${orderId}/ready`, { method: 'POST', token: merchToken })).status, 200);

    // Driver accepts offer
    const offersRes = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', { token: drvToken });
    const myOffer = offersRes.data.offers.find((o) => o.orderId === orderId);
    assert.ok(myOffer, 'Driver should receive offer');
    assert.equal((await api(`/api/driver/offers/${myOffer.id}/accept`, { method: 'POST', token: drvToken })).status, 200);

    // Storefront browsing, search & Customer Favorites ("Heart" / القلب) toggle flow
    const storesSearch = await api<{ stores: Array<{ id: number; slug: string }> }>(
      `/api/public/stores?q=${encodeURIComponent(suffix)}`,
    );
    assert.equal(storesSearch.status, 200);
    assert.ok(storesSearch.data.stores.some((s) => s.id === merchReg.data.store.id));

    const favAdd = await api<{ isFavorite: boolean }>(`/api/customer/favorites/${merchReg.data.store.id}`, {
      method: 'POST',
      token: custAToken,
    });
    assert.equal(favAdd.status, 200);
    assert.equal(favAdd.data.isFavorite, true);

    const favList = await api<{ favorites: Array<{ id: number }> }>('/api/customer/favorites', { token: custAToken });
    assert.equal(favList.status, 200);
    assert.equal(favList.data.favorites.some((s) => s.id === merchReg.data.store.id), true);

    const favRemove = await api<{ isFavorite: boolean }>(`/api/customer/favorites/${merchReg.data.store.id}`, {
      method: 'POST',
      token: custAToken,
    });
    assert.equal(favRemove.status, 200);
    assert.equal(favRemove.data.isFavorite, false);

    // Per-order chat isolation check: Customer B CANNOT access Customer A's order messages
    assert.equal((await api(`/api/orders/${orderId}/messages`, { token: custBToken })).status, 403);
    assert.equal(
      (await api(`/api/orders/${orderId}/messages`, {
        method: 'POST',
        token: custAToken,
        body: { message: 'مرحباً أيها المندوب' },
      })).status,
      201,
    );
    assert.equal(
      (await api(`/api/orders/${orderId}/messages`, {
        method: 'POST',
        token: drvToken,
        body: { message: 'أهلاً بك، أنا في طريقي لاستلام الطلب' },
      })).status,
      201,
    );
    const chatMsgs = await api<{ messages: Array<{ message: string }> }>(`/api/orders/${orderId}/messages`, {
      token: custAToken,
    });
    assert.equal(chatMsgs.status, 200);
    assert.equal(chatMsgs.data.messages.length >= 2, true);

    // Driver arrival at store milestone, pickup, arrival at customer milestone & delivery
    assert.equal(
      (await api(`/api/driver/orders/${orderId}/milestone`, {
        method: 'POST',
        token: drvToken,
        body: { milestone: 'ARRIVED_AT_STORE' },
      })).status,
      200,
    );
    assert.equal((await api(`/api/driver/orders/${orderId}/status`, { method: 'POST', token: drvToken, body: { status: 'PICKED_UP' } })).status, 200);
    assert.equal((await api(`/api/driver/orders/${orderId}/status`, { method: 'POST', token: drvToken, body: { status: 'ON_THE_WAY' } })).status, 200);
    assert.equal(
      (await api(`/api/driver/orders/${orderId}/milestone`, {
        method: 'POST',
        token: drvToken,
        body: { milestone: 'ARRIVED_AT_CUSTOMER' },
      })).status,
      200,
    );
    assert.equal(
      (await api(`/api/driver/orders/${orderId}/status`, {
        method: 'POST',
        token: drvToken,
        body: {
          status: 'DELIVERED',
          deliveryOtp: order1.data.order.deliveryOtpCode,
          proofOfDeliveryUrl: goodUpload.data.fileUrl,
        },
      })).status,
      200,
    );

    // Duplicate completion attempt must fail cleanly & never double-credit driver wallet
    const dupDeliver = await api(`/api/driver/orders/${orderId}/status`, {
      method: 'POST',
      token: drvToken,
      body: { status: 'DELIVERED', deliveryOtp: order1.data.order.deliveryOtpCode },
    });
    assert.equal(dupDeliver.status, 400);

    const drvEarnings = await api<{
      totalDeliveries: number;
      todayEarnings: number;
      weekEarnings: number;
      monthEarnings: number;
      avgDeliveryMinutes: number;
    }>('/api/driver/earnings', { token: drvToken });
    assert.equal(drvEarnings.status, 200);
    assert.equal(drvEarnings.data.totalDeliveries, 1);
    assert.ok(drvEarnings.data.todayEarnings > 0);
    assert.ok(drvEarnings.data.weekEarnings >= drvEarnings.data.todayEarnings);
    assert.ok(drvEarnings.data.monthEarnings >= drvEarnings.data.todayEarnings);
    assert.ok(drvEarnings.data.avgDeliveryMinutes >= 1);

    const drvWalletRows = await db.select().from(wallets).where(eq(wallets.userId, drvReg.data.user.id)).limit(1);
    assert.ok(drvWalletRows[0]);
    const earnTxs = await db
      .select()
      .from(walletTransactions)
      .where(eq(walletTransactions.walletId, drvWalletRows[0].id));
    assert.equal(earnTxs.filter((t) => t.type === 'EARNING' && t.referenceId === order1.data.order.orderNumber).length, 1);

    const merchCsv = await api('/api/merchant/finance?format=csv', { token: merchToken });
    assert.equal(merchCsv.status, 200);
    assert.ok(merchCsv.text?.includes('OrderNumber'));

    // Customer submits delivered order review + Merchant & Admin dashboards respond cleanly
    const reviewRes = await api<{ review: { id: number; merchantRating: number } }>(
      `/api/customer/orders/${orderId}/review`,
      {
        method: 'POST',
        token: custAToken,
        body: { merchantRating: 5, courierRating: 5, comment: 'توصيل سريع وممتاز' },
      },
    );
    assert.equal(reviewRes.status, 201);
    assert.equal(reviewRes.data.review.merchantRating, 5);

    const merchStoreRes = await api<{ store: { id: number } }>('/api/merchant/my-store', { token: merchToken });
    assert.equal(merchStoreRes.status, 200);
    assert.equal(merchStoreRes.data.store.id, merchReg.data.store.id);

    const opsDashRes = await api<{ summary: unknown; documents: unknown[] }>('/api/admin/dashboard', { token: adminToken });
    assert.equal(opsDashRes.status, 200);
    assert.ok(Array.isArray(opsDashRes.data.documents));

    // One-time exceptional product discount (20%) + immutable lock (409 on retry) + Reorder priceChanges diff
    const oneTimeDiscRes = await api<{ product: { price: string; oneTimeDiscountPercent: number; oneTimeDiscountLocked: boolean } }>(
      `/api/merchant/products/${productId}/one-time-discount`,
      {
        method: 'POST',
        token: merchToken,
        body: { discountPercent: 20 },
      },
    );
    assert.equal(oneTimeDiscRes.status, 200);
    assert.equal(oneTimeDiscRes.data.product.oneTimeDiscountLocked, true);
    assert.equal(oneTimeDiscRes.data.product.oneTimeDiscountPercent, 20);
    assert.equal(Number(oneTimeDiscRes.data.product.price), 2400);

    const oneTimeRetryRes = await api<{ errorCode?: string }>(`/api/merchant/products/${productId}/one-time-discount`, {
      method: 'POST',
      token: merchToken,
      body: { discountPercent: 10 },
    });
    assert.equal(oneTimeRetryRes.status, 409, 'Second one-time discount attempt on locked product must return 409 Conflict');
    assert.equal(oneTimeRetryRes.data.errorCode, 'ONE_TIME_DISCOUNT_ALREADY_LOCKED');

    const reorderDiffRes = await api<{
      hasWarnings?: boolean;
      priceChanges: Array<{ productId: number; previousUnitPrice: number; currentUnitPrice: number }>;
      cartItems: Array<{ quantity: number }>;
    }>(`/api/customer/orders/${orderId}/reorder`, {
      method: 'POST',
      token: custAToken,
    });
    assert.equal(reorderDiffRes.status, 200);
    assert.equal(reorderDiffRes.data.hasWarnings, true);
    assert.ok(reorderDiffRes.data.priceChanges.some((pc) => pc.productId === productId && pc.previousUnitPrice === 3000 && pc.currentUnitPrice === 2400));

    // Offer rejection reason logging test on a fresh READY order
    const offerRejectOrderRes = await api<{ order: { id: number } }>('/api/customer/orders', {
      method: 'POST',
      token: custAToken,
      body: {
        storeId: merchReg.data.store.id,
        addressId,
        paymentMethod: 'COD',
        items: [{ productId, quantity: 1 }],
      },
    });
    assert.equal(offerRejectOrderRes.status, 201);
    const rejOfferOrderId = offerRejectOrderRes.data.order.id;
    createdOrderIds.push(rejOfferOrderId);
    assert.equal((await api(`/api/merchant/orders/${rejOfferOrderId}/accept`, { method: 'POST', token: merchToken, body: { prepMinutes: 10 } })).status, 200);
    assert.equal((await api(`/api/merchant/orders/${rejOfferOrderId}/preparing`, { method: 'POST', token: merchToken })).status, 200);
    assert.equal((await api(`/api/merchant/orders/${rejOfferOrderId}/ready`, { method: 'POST', token: merchToken })).status, 200);
    const rejOffersRes = await api<{ offers: Array<{ id: number; orderId: number }> }>('/api/driver/offers', { token: drvToken });
    const offerToReject = rejOffersRes.data.offers.find((o) => o.orderId === rejOfferOrderId);
    assert.ok(offerToReject, 'Driver should receive offer for rejection test');
    const rejExec = await api<{ ok: boolean }>(`/api/driver/offers/${offerToReject.id}/reject`, {
      method: 'POST',
      token: drvToken,
      body: { reason: 'Traffic closure test' },
    });
    assert.equal(rejExec.status, 200);
    assert.equal(rejExec.data.ok, true);

    // Verify PUT /api/admin/settings and PUT /api/sysadmin/versions round-trip cleanly
    const curSettings = await api<{ settings?: Record<string, unknown> }>('/api/admin/settings', { token: adminToken });
    assert.equal(curSettings.status, 200);
    assert.equal(
      (await api('/api/admin/settings', {
        method: 'PUT',
        token: adminToken,
        body: curSettings.data.settings || { baseDeliveryFee: 500 },
      })).status,
      200,
    );
    if (siteCfg.data.appVersions) {
      assert.equal(
        (await api('/api/sysadmin/versions', {
          method: 'PUT',
          token: adminToken,
          body: siteCfg.data.appVersions,
        })).status,
        200,
      );
    }

    // 8. Authenticated Customer Support Ticket & Public Contact Inquiry -> Admin Ticket Reply
    const custTicket = await api<{ ticket: { id: number } }>('/api/support/tickets', {
      method: 'POST',
      token: custAToken,
      body: {
        subject: 'استفسار طلب',
        message: 'هل يمكن تعديل ملاحظة الطلب؟',
        priority: 'HIGH',
      },
    });
    assert.equal(custTicket.status, 201);
    createdTicketIds.push(custTicket.data.ticket.id);

    assert.equal(
      (await api(`/api/admin/tickets/${custTicket.data.ticket.id}/reply`, {
        method: 'POST',
        token: adminToken,
        body: { reply: 'تم تحديث الملاحظة وإبلاغ المندوب', status: 'RESOLVED' },
      })).status,
      200,
    );
    const myTickets = await api<{ tickets: Array<{ id: number; status: string; adminReply?: string }> }>(
      '/api/support/tickets',
      { token: custAToken },
    );
    assert.equal(myTickets.status, 200);
    assert.equal(
      myTickets.data.tickets.some(
        (tk) => tk.id === custTicket.data.ticket.id && tk.status === 'RESOLVED' && Boolean(tk.adminReply),
      ),
      true,
    );

    const pubContact = await api<{ ticket: { id: number } }>('/api/public/contact', {
      method: 'POST',
      body: {
        contactName: 'زائر اختبار',
        contactEmail: `visitor-${suffix}@mawasil.test`,
        subject: 'استفسار شراكة',
        message: 'نرغب في الانضمام من مدينة عدن',
      },
    });
    assert.equal(pubContact.status, 201);
    createdTicketIds.push(pubContact.data.ticket.id);

    assert.equal(
      (await api(`/api/admin/tickets/${pubContact.data.ticket.id}/reply`, {
        method: 'POST',
        token: adminToken,
        body: { reply: 'مرحباً بكم، تفضلوا بالتسجيل في بوابة التاجر', status: 'RESOLVED' },
      })).status,
      200,
    );

    // 9. System Admin Overview, Backup SHA-256 & Maintenance Mode 503 Guard
    const sysOv = await api<{ database: { connected: boolean }; server: { rssMb: number } }>('/api/sysadmin/overview', {
      token: adminToken,
    });
    assert.equal(sysOv.status, 200);
    assert.equal(sysOv.data.database.connected, true);

    const backupRes = await api<{ backup: { id: number; checksum: string }; snapshot: unknown }>('/api/sysadmin/backups/create', {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(backupRes.status, 201);
    createdBackupIds.push(backupRes.data.backup.id);

    const verifyBackup = await api<{ valid: boolean }>('/api/sysadmin/backups/verify', {
      method: 'POST',
      token: adminToken,
      body: { snapshot: backupRes.data.snapshot, expectedChecksum: backupRes.data.backup.checksum },
    });
    assert.equal(verifyBackup.status, 200);
    assert.equal(verifyBackup.data.valid, true);

    assert.equal(
      (await api('/api/sysadmin/maintenance', { method: 'POST', token: adminToken, body: { enabled: true } })).status,
      200,
    );
    const blockedCheckout = await api('/api/customer/orders', {
      method: 'POST',
      token: custAToken,
      body: { storeId: merchReg.data.store.id, items: [{ productId, quantity: 1 }] },
    });
    assert.equal(blockedCheckout.status, 503, 'Maintenance mode must return 503 on customer order creation');
    assert.equal(
      (await api('/api/sysadmin/maintenance', { method: 'POST', token: adminToken, body: { enabled: false } })).status,
      200,
    );

    // 9b. Verify PENDING WALLET order cancellation automatically restores Wallet balance & Product stock
    const walletBeforeCancel = await api<{ wallet: { balance: string } }>('/api/customer/wallet', { token: custAToken });
    const balBefore = Number(walletBeforeCancel.data.wallet.balance);
    const cancelOrderRes = await api<{ order: { id: number; totalAmount: string } }>('/api/customer/orders', {
      method: 'POST',
      token: custAToken,
      body: {
        storeId: merchReg.data.store.id,
        addressId,
        paymentMethod: 'WALLET',
        items: [{ productId, quantity: 1 }],
      },
    });
    assert.equal(cancelOrderRes.status, 201);
    createdOrderIds.push(cancelOrderRes.data.order.id);
    const cancelExec = await api<{ order: { status: string; paymentStatus: string } }>(
      `/api/customer/orders/${cancelOrderRes.data.order.id}/cancel`,
      { method: 'POST', token: custAToken },
    );
    assert.equal(cancelExec.status, 200);
    assert.equal(cancelExec.data.order.status, 'CANCELLED');
    assert.equal(cancelExec.data.order.paymentStatus, 'REFUNDED');
    const walletAfterCancel = await api<{ wallet: { balance: string } }>('/api/customer/wallet', { token: custAToken });
    assert.equal(Number(walletAfterCancel.data.wallet.balance), balBefore, 'Wallet balance must be fully reimbursed on PENDING cancel');

    // 9c. Verify Merchant REJECT on WALLET order automatically refunds Customer Wallet
    const rejectOrderRes = await api<{ order: { id: number } }>('/api/customer/orders', {
      method: 'POST',
      token: custAToken,
      body: {
        storeId: merchReg.data.store.id,
        addressId,
        paymentMethod: 'WALLET',
        items: [{ productId, quantity: 1 }],
      },
    });
    assert.equal(rejectOrderRes.status, 201);
    createdOrderIds.push(rejectOrderRes.data.order.id);
    const rejectExec = await api<{ order: { status: string; paymentStatus: string } }>(
      `/api/merchant/orders/${rejectOrderRes.data.order.id}/reject`,
      { method: 'POST', token: merchToken, body: { reason: 'Out of stock test' } },
    );
    assert.equal(rejectExec.status, 200);
    assert.equal(rejectExec.data.order.status, 'REJECTED');
    assert.equal(rejectExec.data.order.paymentStatus, 'REFUNDED');
    const walletAfterReject = await api<{ wallet: { balance: string } }>('/api/customer/wallet', { token: custAToken });
    assert.equal(Number(walletAfterReject.data.wallet.balance), balBefore, 'Wallet balance must be fully reimbursed on Merchant Reject');

    // 10. Session Revocation Test + WS Isolation Verification
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(adminWsEvents.some((e) => e.event === 'order:created' && e.payload.orderId === orderId));
    assert.equal(
      custBWsEvents.some((e) => e.event === 'order:message_created' && e.payload.orderId === orderId),
      false,
      'Customer B WS must NEVER receive Customer A order chat events',
    );

    const custSessions = await api<{ sessions: Array<{ id: number; revokedAt: string | null }> }>('/api/auth/sessions', {
      token: custBToken,
    });
    assert.equal(custSessions.status, 200);
    const activeSess = custSessions.data.sessions.find((s) => !s.revokedAt);
    assert.ok(activeSess);
    assert.equal(
      (await api(`/api/auth/sessions/${activeSess.id}/revoke`, { method: 'POST', token: custBToken })).status,
      200,
    );
    assert.equal((await api('/api/customer/orders', { token: custBToken })).status, 401, 'Revoked session must fail with 401 immediately');

    // 11. Loyalty Points, Atomic Notifications Read-All & Safe Account Deletion
    const loyaltyRes = await api<{ loyaltyPoints: number; tier: string; history: Array<{ orderId: number; pointsEarned: number }> }>(
      '/api/customer/loyalty',
      { token: custAToken },
    );
    assert.equal(loyaltyRes.status, 200);
    assert.equal(loyaltyRes.data.loyaltyPoints >= 10, true, 'Delivered order must accrue >=10 loyalty points');
    assert.ok(['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'].includes(loyaltyRes.data.tier));
    assert.equal(loyaltyRes.data.history.some((h) => h.orderId === orderId && h.pointsEarned === 10), true);

    const readAllRes = await api<{ ok: boolean; updatedCount: number }>('/api/notifications/read-all', {
      method: 'POST',
      token: drvToken,
    });
    assert.equal(readAllRes.status, 200);
    assert.equal(readAllRes.data.ok, true);

    const delMissingConfirm = await api('/api/auth/account', {
      method: 'DELETE',
      token: custAToken,
      body: {},
    });
    assert.equal(delMissingConfirm.status, 400, 'Account deletion without password or DELETE confirmation must fail with 400');

    const delWithActiveOrder = await api('/api/auth/account', {
      method: 'DELETE',
      token: custAToken,
      body: { confirmText: 'DELETE' },
    });
    assert.equal(delWithActiveOrder.status, 409, 'Account deletion MUST be blocked with 409 when customer has active orders');

    const custCReg = await api<{ token: string; user: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `e2e-cust-c-${suffix}@mawasil.test`,
        password: 'Password123!',
        fullName: 'عميل حذف اختباري',
        role: 'CUSTOMER',
      },
    });
    assert.equal(custCReg.status, 201);
    createdUserIds.push(custCReg.data.user.id);
    const [custCRow] = await db.select().from(customers).where(eq(customers.userId, custCReg.data.user.id)).limit(1);
    if (custCRow) createdCustomerIds.push(custCRow.id);

    const delOk = await api<{ ok: boolean; deletedAt: string }>('/api/auth/account', {
      method: 'DELETE',
      token: custCReg.data.token,
      body: { confirmText: 'DELETE' },
    });
    assert.equal(delOk.status, 200);
    assert.equal(delOk.data.ok, true);
    assert.equal((await api('/api/customer/orders', { token: custCReg.data.token })).status, 401, 'Deleted account token must fail with 401 immediately');
    const [deletedAudit] = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.actorUserId, custCReg.data.user.id));
    assert.ok(deletedAudit, 'Account deletion must leave an audit_logs entry');

    // 12. Keeta Features & Payout Settlement E2E (Tip Forwarding, Scheduled Slot, On-Time Guarantee Claim, Driver Daily Mission & Payout Approval)
    const tipQuote = await api<{
      promisedMinutes: number;
      pricing: { tipAmount: number; subtotal: number; deliveryFee: number; totalAmount: number; courierEarning: number };
    }>('/api/public/quote', {
      method: 'POST',
      body: {
        storeId: merchReg.data.store.id,
        deliveryLat: 15.3547,
        deliveryLng: 44.2066,
        tipAmount: 500,
        items: [{ productId, quantity: 1 }],
      },
    });
    assert.equal(tipQuote.status, 200);
    assert.ok(tipQuote.data.promisedMinutes >= 30);
    assert.equal(tipQuote.data.pricing.tipAmount, 500);
    assert.equal(
      tipQuote.data.pricing.totalAmount,
      tipQuote.data.pricing.subtotal + tipQuote.data.pricing.deliveryFee + 500,
    );

    const tipOrderRes = await api<{ order: { id: number; tipAmount?: number; scheduledSlot?: string } }>('/api/customer/orders', {
      method: 'POST',
      token: custAToken,
      body: {
        storeId: merchReg.data.store.id,
        addressId,
        paymentMethod: 'COD',
        tipAmount: 500,
        scheduledSlot: '30-45m',
        items: [{ productId, quantity: 1 }],
      },
    });
    assert.equal(tipOrderRes.status, 201);
    const tipOrderId = tipOrderRes.data.order.id;
    createdOrderIds.push(tipOrderId);

    // Backdate createdAt by 120 mins to test late On-Time Guarantee claim idempotency
    await db
      .update(orders)
      .set({ createdAt: new Date(Date.now() - 120 * 60000) })
      .where(eq(orders.id, tipOrderId));

    const detailWithGuarantee = await api<{
      order: {
        tipAmount?: number;
        scheduledSlot?: string;
        onTimeGuarantee: { isLate: boolean; guaranteeEligible: boolean; compensationAmount: number; claimed: boolean };
      };
    }>(`/api/customer/orders/${tipOrderId}`, { token: custAToken });
    assert.equal(detailWithGuarantee.status, 200);
    assert.equal(detailWithGuarantee.data.order.tipAmount, 500);
    assert.equal(detailWithGuarantee.data.order.scheduledSlot, '30-45m');
    assert.equal(detailWithGuarantee.data.order.onTimeGuarantee.isLate, true);
    assert.equal(detailWithGuarantee.data.order.onTimeGuarantee.guaranteeEligible, true);
    assert.equal(detailWithGuarantee.data.order.onTimeGuarantee.claimed, false);

    const claim1 = await api<{ status: string; claimId: number; compensationAmount: number }>(
      `/api/customer/orders/${tipOrderId}/guarantee-claim`,
      { method: 'POST', token: custAToken },
    );
    assert.equal(claim1.status, 201);
    assert.equal(claim1.data.status, 'PENDING');
    assert.ok(claim1.data.claimId > 0);
    assert.ok(claim1.data.compensationAmount > 0);
    createdTicketIds.push(claim1.data.claimId);

    const claim2 = await api<{ error?: string }>(
      `/api/customer/orders/${tipOrderId}/guarantee-claim`,
      { method: 'POST', token: custAToken },
    );
    assert.equal(claim2.status, 409, 'Duplicate guarantee claim must be blocked with 409');

    const drvEarn = await api<{
      todayDeliveries: number;
      dailyMission: { todayTrips: number; tiers: Array<{ targetTrips: number; bonusAmount: number }> };
    }>('/api/driver/earnings', { token: drvToken });
    assert.equal(drvEarn.status, 200);
    assert.ok(drvEarn.data.todayDeliveries >= 1);
    assert.equal(drvEarn.data.dailyMission.tiers.length, 3);

    const drvWalBefore = await api<{ wallet: { balance: string } }>('/api/driver/wallet', { token: drvToken });
    const drvBal = Number(drvWalBefore.data.wallet.balance);
    if (drvBal >= 100) {
      const payoutReq = await api<{ settlement: { id: number; status: string } }>('/api/driver/payout-request', {
        method: 'POST',
        token: drvToken,
        body: { amount: 100, method: 'BANK_TRANSFER', accountInfo: 'YE99TEST' },
      });
      assert.equal(payoutReq.status, 201);
      assert.equal(payoutReq.data.settlement.status, 'PENDING');
      createdSettlementIds.push(payoutReq.data.settlement.id);

      const payoutApprove = await api<{ settlement: { status: string } }>(
        `/api/admin/finance/settlements/${payoutReq.data.settlement.id}`,
        { method: 'PATCH', token: adminToken, body: { status: 'PAID' } },
      );
      assert.equal(payoutApprove.status, 200);
      assert.equal(payoutApprove.data.settlement.status, 'PAID');

      const drvWalAfter = await api<{ wallet: { balance: string } }>('/api/driver/wallet', { token: drvToken });
      assert.equal(Number(drvWalAfter.data.wallet.balance), Number((drvBal - 100).toFixed(2)));
    }

    // 13. Driver KYC Upload + Instant WS Unlock + Empty Store Replacement & Catalog Integrity + Phone Isolation
    const drvPendingReg = await api<{ token: string; user: { id: number }; driver: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: {
        email: `e2e-drv-kyc-${suffix}@mawasil.test`,
        password: 'Password123!',
        fullName: 'مندوب توثيق فوري',
        role: 'DRIVER',
        vehicleType: 'CAR',
        plateNumber: 'YE-777',
      },
    });
    assert.equal(drvPendingReg.status, 201);
    createdUserIds.push(drvPendingReg.data.user.id);
    createdDriverIds.push(drvPendingReg.data.driver.id);
    const drvPendingToken = drvPendingReg.data.token;

    const drvKycEvents: Array<{ event: string; payload: Record<string, unknown> }> = [];
    wsDrvPending = new WebSocket(`${WS_URL}?token=${encodeURIComponent(drvPendingToken)}`);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Pending Driver WS connect timeout')), 4000);
      wsDrvPending!.addEventListener('open', () => {
        clearTimeout(t);
        resolve();
      });
      wsDrvPending!.addEventListener('error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });
    wsDrvPending.addEventListener('message', (ev) => {
      try {
        drvKycEvents.push(JSON.parse(String(ev.data)));
      } catch {
        // ignore
      }
    });

    for (const docType of ['NATIONAL_ID', 'DRIVER_LICENSE', 'PERSONAL_PHOTO', 'VEHICLE_REG'] as const) {
      const drvUp = await api<{ fileUrl: string; upload: { filename: string } }>('/api/uploads', {
        method: 'POST',
        token: drvPendingToken,
        body: { filename: `${docType.toLowerCase()}.png`, dataBase64: pngBase64, entityType: 'DRIVER' },
      });
      assert.equal(drvUp.status, 201);
      createdUploadFiles.push(drvUp.data.upload.filename);

      const drvDocRes = await api<{ document: { id: number } }>('/api/driver/documents', {
        method: 'POST',
        token: drvPendingToken,
        body: { docType, fileUrl: drvUp.data.fileUrl },
      });
      assert.equal(drvDocRes.status, 201);
      createdDocIds.push(drvDocRes.data.document.id);
    }

    const adminDashForDrv = await api<{
      drivers: Array<{ id: number; documents?: Array<{ docType: string; fileUrl: string }> }>;
    }>('/api/admin/dashboard', { token: adminToken });
    assert.equal(adminDashForDrv.status, 200);
    const listedPendingDrv = adminDashForDrv.data.drivers.find((d) => d.id === drvPendingReg.data.driver.id);
    assert.ok(listedPendingDrv, 'New driver must appear in admin dashboard');
    assert.equal((listedPendingDrv.documents || []).length >= 4, true, 'All 4 driver KYC docs must be visible in admin dashboard');

    assert.equal(
      (await api(`/api/admin/drivers/${drvPendingReg.data.driver.id}/verify`, {
        method: 'POST',
        token: adminToken,
        body: { status: 'APPROVED', reviewNote: 'وثائق مكتملة' },
      })).status,
      200,
    );

    await new Promise((r) => setTimeout(r, 200));
    assert.ok(
      drvKycEvents.some((e) => e.event === 'kyc:updated' && e.payload.status === 'APPROVED'),
      'Driver app WS must receive immediate kyc:updated APPROVED event',
    );
    assert.ok(
      drvKycEvents.some((e) => e.event === 'user:updated'),
      'Driver app WS must receive user:updated unlock event',
    );
    assert.equal(
      (await api('/api/driver/availability', { method: 'POST', token: drvPendingToken, body: { isOnline: true } })).status,
      200,
      'Approved driver must immediately toggle online',
    );

    // Guest WebSocket for live catalog:updated + Empty Store Integrity Inspection & Safe Replacement
    const guestCatalogEvents: Array<{ event: string; payload: Record<string, unknown> }> = [];
    wsGuest = new WebSocket(WS_URL);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Guest catalog WS connect timeout')), 4000);
      wsGuest!.addEventListener('open', () => {
        clearTimeout(t);
        resolve();
      });
    });
    wsGuest.addEventListener('message', (ev) => {
      try {
        guestCatalogEvents.push(JSON.parse(String(ev.data)));
      } catch {
        // ignore
      }
    });

    const emptyMerchReg = await api<{ token: string; user: { id: number }; merchant: { id: number }; store: { id: number; slug: string } }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: {
          email: `e2e-empty-merch-${suffix}@mawasil.test`,
          password: 'Password123!',
          fullName: 'تاجر متجر فارغ',
          role: 'MERCHANT',
          storeNameAr: `متجر فارغ ${suffix}`,
          storeNameEn: `Empty Store ${suffix}`,
          storeType: 'restaurant',
          city: 'صنعاء',
        },
      },
    );
    assert.equal(emptyMerchReg.status, 201);
    createdUserIds.push(emptyMerchReg.data.user.id);
    createdMerchantIds.push(emptyMerchReg.data.merchant.id);
    createdStoreIds.push(emptyMerchReg.data.store.id);

    const integrityRes = await api<{
      store: { id: number };
      productsCount: number;
      safety: { safeToDeactivate: boolean };
    }>(`/api/admin/stores/${emptyMerchReg.data.store.id}/integrity`, { token: adminToken });
    assert.equal(integrityRes.status, 200);
    assert.equal(integrityRes.data.productsCount, 0);
    assert.equal(integrityRes.data.safety.safeToDeactivate, true);

    const replaceRes = await api<{
      ok: boolean;
      activeStore: { id: number; slug: string };
      productsUpserted: number;
      categoriesCreatedOrMatched: number;
    }>(
      `/api/admin/stores/${emptyMerchReg.data.store.id}/replace-with-catalog`,
      {
        method: 'POST',
        token: adminToken,
        body: {
          mode: 'FILL_TARGET_IN_PLACE',
          catalog: {
            store: {
              nameAr: `متجر معتمد ${suffix}`,
              nameEn: `Verified Store ${suffix}`,
              type: 'restaurant',
              city: 'صنعاء',
              deliveryFee: 500,
              prepTimeMins: 25,
            },
            categories: [{ nameAr: 'القائمة الرئيسية', nameEn: 'Main Menu', sortOrder: 1, isActive: true }],
            products: [
              { nameAr: 'وجبة تجريبية ١', nameEn: 'Verified Meal 1', price: 1400, imageUrl: '/assets/catalog/yemeni-cuisine.jpg', stockQty: 20, isAvailable: true, categoryNameAr: 'القائمة الرئيسية' },
              { nameAr: 'وجبة تجريبية ٢', nameEn: 'Verified Meal 2', price: 2400, imageUrl: '/assets/catalog/yemeni-cuisine.jpg', stockQty: 20, isAvailable: true, categoryNameAr: 'القائمة الرئيسية' },
            ],
          },
        },
      },
    );
    assert.equal(replaceRes.status, 200);
    assert.equal(replaceRes.data.ok, true);
    assert.equal(replaceRes.data.productsUpserted, 2);

    const pubReplacedStore = await api<{ store: { id: number }; products: Array<{ nameAr: string }> }>(
      `/api/public/stores/${encodeURIComponent(replaceRes.data.activeStore.slug)}`,
    );
    assert.equal(pubReplacedStore.status, 200);
    assert.equal(pubReplacedStore.data.products.length, 2);

    const manualRemediateRes = await api<{ ok: boolean; storesChecked: number }>('/api/admin/catalog/remediate', {
      method: 'POST',
      token: adminToken,
      body: { storeId: emptyMerchReg.data.store.id },
    });
    assert.equal(manualRemediateRes.status, 200);
    assert.equal(manualRemediateRes.data.ok, true);

    const globalSweepRes = await api<{
      ok: boolean;
      platformSweep?: { ranAt: string; catalogStoresChecked: number };
    }>('/api/admin/catalog/remediate', {
      method: 'POST',
      token: adminToken,
      body: {},
    });
    assert.equal(globalSweepRes.status, 200);
    assert.equal(globalSweepRes.data.ok, true);
    assert.ok(globalSweepRes.data.platformSweep?.ranAt);
    assert.ok((globalSweepRes.data.platformSweep?.catalogStoresChecked ?? 0) >= 1);

    await new Promise((r) => setTimeout(r, 200));
    assert.ok(
      guestCatalogEvents.some((e) => e.event === 'catalog:updated' && e.payload.storeId === emptyMerchReg.data.store.id),
      'Guest WS must receive catalog:updated broadcast after empty-store catalog replacement',
    );

    // Phone collision isolation test on registration (409) & legacy shared-phone forgot-password guard (409)
    const sharedPhone = `+967779${String(Date.now()).slice(-6)}`;
    const dupPhone1 = await api<{ user: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: { email: `e2e-phone1-${suffix}@mawasil.test`, password: 'Password123!', fullName: 'حساب هاتف ١', phone: sharedPhone, role: 'CUSTOMER' },
    });
    assert.equal(dupPhone1.status, 201);
    createdUserIds.push(dupPhone1.data.user.id);
    const dupCustRows = await db.select().from(customers).where(eq(customers.userId, dupPhone1.data.user.id));
    createdCustomerIds.push(...dupCustRows.map((c) => c.id));

    const dupPhoneRegBlocked = await api<{ errorCode?: string }>('/api/auth/register', {
      method: 'POST',
      body: { email: `e2e-phone2-${suffix}@mawasil.test`, password: 'Password123!', fullName: 'حساب هاتف ٢', phone: sharedPhone, role: 'CUSTOMER' },
    });
    assert.equal(dupPhoneRegBlocked.status, 409, 'New registration with duplicate phone must return 409');

    const [custRoleRow] = await db.select().from(roles).where(eq(roles.code, 'CUSTOMER')).limit(1);
    assert.ok(custRoleRow);
    const [legacyPhoneUser2] = await db
      .insert(users)
      .values({
        email: `e2e-phone2-${suffix}@mawasil.test`,
        passwordHash: await hashPassword('Password123!'),
        fullName: 'حساب إرث مشترك ٢',
        phone: sharedPhone,
        roleId: custRoleRow.id,
        preferredLang: 'ar',
        isActive: true,
      })
      .returning();
    createdUserIds.push(legacyPhoneUser2.id);

    const forgotAmbiguousRes = await api<{ error?: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: sharedPhone },
    });
    assert.equal(forgotAmbiguousRes.status, 409, 'Shared phone on forgot-password must require email with 409');

    // 14. Merchant ownership audit, duplicate-store guard, full category CRUD & price validation
    const merchEmail = `e2e-merch-${suffix}@mawasil.test`;
    const ownerAuditRes = await api<{
      merchant: { id: number };
      owner: { email: string } | null;
      stores: Array<{ id: number; productsCount: number }>;
      conflictFlags: string[];
    }>(`/api/admin/merchants/${merchReg.data.merchant.id}/ownership-audit`, { token: adminToken });
    assert.equal(ownerAuditRes.status, 200);
    assert.equal(ownerAuditRes.data.merchant.id, merchReg.data.merchant.id);
    assert.equal(ownerAuditRes.data.owner?.email, merchEmail);
    assert.ok(ownerAuditRes.data.stores.some((s) => s.id === merchReg.data.store.id));
    assert.ok(!ownerAuditRes.data.conflictFlags.includes('OWNER_MISSING'));

    const badLinkRes = await api('/api/admin/merchants/' + merchReg.data.merchant.id + '/link-owner', {
      method: 'POST',
      token: adminToken,
      body: { ownerEmail: sharedPhone, reason: 'Bad phone link attempt' },
    });
    assert.equal(badLinkRes.status, 400, 'Owner relink must reject phone-based linking');

    const mergeLinkBlocked = await api<{ errorCode?: string }>(
      `/api/admin/merchants/${emptyMerchReg.data.merchant.id}/link-owner`,
      {
        method: 'POST',
        token: adminToken,
        body: { ownerEmail: merchEmail, reason: 'Attempt to merge two merchants' },
      },
    );
    assert.equal(mergeLinkBlocked.status, 409, 'Owner relink must never merge two separate merchant accounts');
    assert.equal(mergeLinkBlocked.data.errorCode, 'USER_ALREADY_OWNS_MERCHANT');

    // Duplicate pending store blocked
    const pendingDupMerchEmail = `e2e-pend-dup-${suffix}@mawasil.test`;
    const pendingDupMerch = await api<{ token: string; user: { id: number }; merchant: { id: number }; store: { id: number } }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: {
          email: pendingDupMerchEmail,
          password: 'Password123!',
          fullName: 'تاجر بانتظار الاعتماد',
          phone: `+967778${String(Date.now()).slice(-6)}`,
          role: 'MERCHANT',
          storeNameAr: `مطعم اختبار مكرر ${suffix}`,
          city: 'صنعاء',
          addressText: 'حدة',
        },
      },
    );
    assert.equal(pendingDupMerch.status, 201);
    createdUserIds.push(pendingDupMerch.data.user.id);
    createdMerchantIds.push(pendingDupMerch.data.merchant.id);
    createdStoreIds.push(pendingDupMerch.data.store.id);
    const secondStoreBlocked = await api<{ errorCode?: string }>('/api/merchant/stores', {
      method: 'POST',
      token: pendingDupMerch.data.token,
      body: { nameAr: `فرع مكرر قبل الاعتماد ${suffix}`, city: 'عدن', addressText: 'كريتر' },
    });
    assert.equal(secondStoreBlocked.status, 409);
    assert.equal(secondStoreBlocked.data.errorCode, 'STORE_ALREADY_EXISTS_PENDING');

    // Category CRUD: duplicate 409, rename + hide/show PATCH, non-empty DELETE 409, empty DELETE 200
    const newCatRes = await api<{ category: { id: number; nameAr: string; isActive: boolean } }>('/api/merchant/categories', {
      method: 'POST',
      token: merchToken,
      body: { storeId: merchReg.data.store.id, nameAr: `مشروبات ${suffix}`, nameEn: `Drinks ${suffix}` },
    });
    assert.equal(newCatRes.status, 201);
    const tempCatId = newCatRes.data.category.id;

    const dupCatRes = await api<{ errorCode?: string }>('/api/merchant/categories', {
      method: 'POST',
      token: merchToken,
      body: { storeId: merchReg.data.store.id, nameAr: `مشروبات ${suffix}` },
    });
    assert.equal(dupCatRes.status, 409);
    assert.equal(dupCatRes.data.errorCode, 'CATEGORY_ALREADY_EXISTS');

    const patchCatRes = await api<{ category: { id: number; nameAr: string; isActive: boolean } }>(
      `/api/merchant/categories/${tempCatId}`,
      {
        method: 'PATCH',
        token: merchToken,
        body: { nameAr: `عصائر طازجة ${suffix}`, isActive: false },
      },
    );
    assert.equal(patchCatRes.status, 200);
    assert.equal(patchCatRes.data.category.isActive, false);
    assert.equal(patchCatRes.data.category.nameAr, `عصائر طازجة ${suffix}`);

    const myStoreCheck = await api<{ products: Array<{ id: number; categoryId: number }> }>('/api/merchant/my-store', {
      token: merchToken,
    });
    const nonEmptyCatId = myStoreCheck.data.products.find((p) => p.id === productId)?.categoryId;
    assert.ok(nonEmptyCatId, 'Expected product to belong to a category');
    const delNonEmptyCat = await api<{ errorCode?: string }>(`/api/merchant/categories/${nonEmptyCatId}`, {
      method: 'DELETE',
      token: merchToken,
    });
    assert.equal(delNonEmptyCat.status, 409);
    assert.equal(delNonEmptyCat.data.errorCode, 'CATEGORY_HAS_PRODUCTS');

    const delEmptyCat = await api<{ ok: boolean }>(`/api/merchant/categories/${tempCatId}`, {
      method: 'DELETE',
      token: merchToken,
    });
    assert.equal(delEmptyCat.status, 200);
    assert.equal(delEmptyCat.data.ok, true);

    const invalidPricePatch = await api('/api/merchant/products/' + productId, {
      method: 'PATCH',
      token: merchToken,
      body: { price: 0 },
    });
    assert.equal(invalidPricePatch.status, 400, 'Product update with non-positive price must return 400');
  } finally {
    wsAdmin?.close();
    wsCustB?.close();
    wsGuest?.close();
    wsDrvPending?.close();
    // Ensure maintenance mode is disabled & clear FK reference to ephemeral test admin user
    await db
      .insert(platformSettings)
      .values({ key: 'maintenance_mode', valueJson: { enabled: false }, updatedByUserId: null, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { valueJson: { enabled: false }, updatedByUserId: null, updatedAt: new Date() },
      })
      .catch(() => {});

    for (const fname of createdUploadFiles) {
      await fs.unlink(path.resolve(process.cwd(), 'uploads', fname)).catch(() => {});
    }
    if (createdSettlementIds.length > 0) await db.delete(settlements).where(inArray(settlements.id, createdSettlementIds));
    if (createdBackupIds.length > 0) await db.delete(systemBackups).where(inArray(systemBackups.id, createdBackupIds));
    if (createdDocIds.length > 0) await db.delete(documents).where(inArray(documents.id, createdDocIds));
    if (createdTicketIds.length > 0) await db.delete(supportTickets).where(inArray(supportTickets.id, createdTicketIds));
    if (createdCouponCodes.length > 0) await db.delete(coupons).where(inArray(coupons.code, createdCouponCodes));
    if (createdOrderIds.length > 0) {
      await db.delete(orderMessages).where(inArray(orderMessages.orderId, createdOrderIds));
      await db.delete(reviews).where(inArray(reviews.orderId, createdOrderIds));
      await db.delete(driverAssignments).where(inArray(driverAssignments.orderId, createdOrderIds));
      await db.delete(driverLocations).where(inArray(driverLocations.orderId, createdOrderIds));
      await db.delete(statusHistory).where(inArray(statusHistory.orderId, createdOrderIds));
      await db.delete(payments).where(inArray(payments.orderId, createdOrderIds));
      await db.delete(commissions).where(inArray(commissions.orderId, createdOrderIds));
      await db.delete(orderItems).where(inArray(orderItems.orderId, createdOrderIds));
      await db.delete(orders).where(inArray(orders.id, createdOrderIds));
    }
    if (createdDriverIds.length > 0) {
      await db.delete(driverLocations).where(inArray(driverLocations.driverId, createdDriverIds));
      await db.delete(drivers).where(inArray(drivers.id, createdDriverIds));
    }
    if (createdStoreIds.length > 0) {
      await db.delete(products).where(inArray(products.storeId, createdStoreIds));
      await db.delete(categories).where(inArray(categories.storeId, createdStoreIds));
      await db.delete(stores).where(inArray(stores.id, createdStoreIds));
    }
    if (createdMerchantIds.length > 0) await db.delete(merchants).where(inArray(merchants.id, createdMerchantIds));
    if (createdCustomerIds.length > 0) {
      await db.delete(favorites).where(inArray(favorites.customerId, createdCustomerIds));
      await db.delete(addresses).where(inArray(addresses.customerId, createdCustomerIds));
      await db.delete(customers).where(inArray(customers.id, createdCustomerIds));
    }
    if (createdUserIds.length > 0) {
      const userWallets = await db.select({ id: wallets.id }).from(wallets).where(inArray(wallets.userId, createdUserIds));
      if (userWallets.length > 0) {
        await db.delete(walletTransactions).where(inArray(walletTransactions.walletId, userWallets.map((w) => w.id)));
        await db.delete(wallets).where(inArray(wallets.userId, createdUserIds));
      }
      await db
        .update(platformSettings)
        .set({ updatedByUserId: null })
        .where(inArray(platformSettings.updatedByUserId, createdUserIds));
      await db
        .update(supportTickets)
        .set({ repliedByUserId: null })
        .where(inArray(supportTickets.repliedByUserId, createdUserIds));
      await db.delete(supportTickets).where(inArray(supportTickets.userId, createdUserIds));
      await db.delete(biometricCredentials).where(inArray(biometricCredentials.userId, createdUserIds));
      await db.delete(uploads).where(inArray(uploads.ownerUserId, createdUserIds));
      await db.delete(sessions).where(inArray(sessions.userId, createdUserIds));
      await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await db.delete(loginAttempts).where(inArray(loginAttempts.email, [
      `e2e-sysadmin-${suffix}@mawasil.test`,
      `e2e-ops-${suffix}@mawasil.test`,
      `e2e-merch-${suffix}@mawasil.test`,
      `e2e-drv-${suffix}@mawasil.test`,
      `e2e-cust-a-${suffix}@mawasil.test`,
      `e2e-cust-b-${suffix}@mawasil.test`,
    ])).catch(() => {});
    await createPool().end();
  }
});
