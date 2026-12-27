import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  biometricCredentials,
  customers,
  documents,
  drivers,
  merchants,
  orderMessages,
  orders,
  otpVerifications,
  passwordResetTokens,
  pushTokens,
  roles,
  sessions,
  stores,
  storeStaff,
  supportTickets,
  uploads,
  users,
} from '../db/schema.ts';
import {
  requireAuth,
  requireRole,
  resolveAuthUserFromToken,
  type AuthRequest,
  type AuthenticatedUser,
} from '../middleware/auth.ts';
import {
  clearSessionCookie,
  extractCookieFromHeader,
  hashOneTimeToken,
  hashPassword,
  isExpectedPortalAllowed,
  PORTAL_ROLE_MISMATCH_RESPONSE,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from './authTokens.ts';
import { dispatchSmsOtp, dispatchSmtpEmail, isSmsConfigured, isSmtpConfigured } from './externalProviders.ts';
import {
  dispatchDomainNotification,
  resolveOrderPartyRecipients,
} from './notificationEngine.ts';
import { wsHub } from './wsHub.ts';
import { isSafeMediaMimeType, isSafePublicFetchUrl } from '../core/securityValidators.ts';
import { extractPhoneDigitsVariants, isValidPhoneInput, normalizePhone } from '../core/identity.ts';
import { canAccessPrivateUpload, isPublicUploadEntityType, isValidUploadFilename } from '../core/uploadAccess.ts';

const UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads');
let ensureUploadsPromise: Promise<void> | null = null;

export async function ensureUploadsSchema(): Promise<void> {
  if (!ensureUploadsPromise) {
    ensureUploadsPromise = (async () => {
      const check = await db.execute(
        sql.raw(
          `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'uploads' AND column_name = 'data_base64' LIMIT 1;`,
        ),
      );
      if ((check.rows?.length ?? 0) > 0) return;
      try {
        await db.execute(sql.raw(`ALTER TABLE uploads ADD COLUMN IF NOT EXISTS data_base64 text;`));
      } catch (err) {
        console.warn('Uploads DDL skipped (run schema update with admin user):', (err as Error)?.message || err);
      }
    })().catch((err) => {
      ensureUploadsPromise = null;
      throw err;
    });
  }
  return ensureUploadsPromise;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function resolveUploadBinary(filename: string): Promise<{
  data: Buffer;
  mimeType: string;
  originalName: string;
  ownerUserId: number | null;
  entityType: string;
  entityId: number | null;
} | null> {
  if (!isValidUploadFilename(filename)) return null;
  const targetPath = path.resolve(UPLOAD_ROOT, filename);
  if (!targetPath.startsWith(UPLOAD_ROOT + path.sep)) return null;

  const [record] = await db.select().from(uploads).where(eq(uploads.filename, filename)).limit(1);
  try {
    const diskData = await fs.readFile(targetPath);
    return {
      data: diskData,
      mimeType: record?.mimeType || 'application/octet-stream',
      originalName: record?.originalName || filename,
      ownerUserId: record?.ownerUserId ?? null,
      entityType: String(record?.entityType || 'GENERAL'),
      entityId: record?.entityId ?? null,
    };
  } catch {
    if (record?.dataBase64) {
      const recovered = Buffer.from(record.dataBase64, 'base64');
      if (recovered.length > 0) {
        await fs.mkdir(UPLOAD_ROOT, { recursive: true }).catch(() => {});
        await fs.writeFile(targetPath, recovered).catch(() => {});
        return {
          data: recovered,
          mimeType: record.mimeType || 'application/octet-stream',
          originalName: record.originalName || filename,
          ownerUserId: record.ownerUserId ?? null,
          entityType: String(record.entityType || 'GENERAL'),
          entityId: record.entityId ?? null,
        };
      }
    }
    return null;
  }
}

function detectSafeMimeFromBuffer(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length < 8) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: 'image/png', ext: 'png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  // PDF: %PDF
  if (buf.subarray(0, 4).toString('ascii') === '%PDF') {
    return { mime: 'application/pdf', ext: 'pdf' };
  }
  return null;
}

export async function canUserAccessOrder(user: AuthenticatedUser, order: typeof orders.$inferSelect): Promise<boolean> {
  if (user.roleCode === 'ADMIN' || user.roleCode === 'SUPER_ADMIN') return true;
  if (user.roleCode === 'CUSTOMER') {
    const [cust] = await db.select().from(customers).where(eq(customers.userId, user.id)).limit(1);
    return Boolean(cust && cust.id === order.customerId);
  }
  if (user.roleCode === 'DRIVER') {
    const [drv] = await db.select().from(drivers).where(eq(drivers.userId, user.id)).limit(1);
    return Boolean(drv && drv.id === order.driverId);
  }
  if (user.roleCode === 'MERCHANT' || user.roleCode === 'MERCHANT_STAFF') {
    if (!order.storeId) return false;
    const ownedMerchants = await db.select({ id: merchants.id }).from(merchants).where(eq(merchants.ownerUserId, user.id));
    if (ownedMerchants.some((m) => m.id === order.merchantId)) return true;
    const staffLinks = await db
      .select()
      .from(storeStaff)
      .where(and(eq(storeStaff.userId, user.id), eq(storeStaff.storeId, order.storeId), eq(storeStaff.isActive, true)))
      .limit(1);
    return Boolean(staffLinks[0]);
  }
  return false;
}

export function registerUploadsAndExtraAuthRoutes(router: express.Router) {
  // 1. User session list & revocation
  router.get('/auth/sessions', requireAuth, async (req: AuthRequest, res) => {
    const list = await db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, req.authUser!.id))
      .orderBy(desc(sessions.createdAt))
      .limit(30);
    res.json({ sessions: list, currentJti: req.authJti ?? null });
  });

  router.post('/auth/sessions/:id/revoke', requireAuth, async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }
    const [updated] = await db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.id, id), eq(sessions.userId, req.authUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    res.json({ session: updated });
  });

  // 1a. Self-service account deactivation & anonymization (safe GDPR/App-Store compliance)
  router.delete('/auth/account', requireAuth, async (req: AuthRequest, res) => {
    const authUser = req.authUser!;
    if (authUser.roleCode === 'SUPER_ADMIN') {
      res.status(403).json({
        error: 'Super Admin accounts cannot be self-deleted',
        errorAr: 'لا يمكن حذف حساب مدير النظام الأعلى ذاتياً.',
      });
      return;
    }

    const body = (req.body || {}) as { password?: string; confirmText?: string };
    const [dbUser] = await db.select().from(users).where(eq(users.id, authUser.id)).limit(1);
    if (!dbUser || !dbUser.isActive) {
      res.status(404).json({ error: 'Account not found', errorAr: 'الحساب غير موجود' });
      return;
    }

    const confirmedByWord = String(body.confirmText || '').trim().toUpperCase() === 'DELETE';
    const confirmedByPass = Boolean(body.password && dbUser.passwordHash && (await verifyPassword(body.password, dbUser.passwordHash)));
    if (!confirmedByWord && !confirmedByPass) {
      res.status(400).json({
        error: 'Please enter your current password or type DELETE to confirm account deletion',
        errorAr: 'يرجى إدخال كلمة المرور الحالية أو كتابة DELETE لتأكيد حذف الحساب.',
      });
      return;
    }

    const activeStatuses = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'COURIER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY'] as const;
    if (authUser.roleCode === 'CUSTOMER') {
      const [cust] = await db.select().from(customers).where(eq(customers.userId, authUser.id)).limit(1);
      if (cust) {
        const active = await db
          .select({ id: orders.id })
          .from(orders)
          .where(and(eq(orders.customerId, cust.id), inArray(orders.status, [...activeStatuses])))
          .limit(1);
        if (active[0]) {
          res.status(409).json({
            error: 'Cannot delete account while you have active orders',
            errorAr: 'لا يمكن حذف الحساب أثناء وجود طلبات جارية. انتظر حتى اكتمالها أو إلغائها.',
          });
          return;
        }
      }
    }
    if (authUser.roleCode === 'DRIVER') {
      const [drv] = await db.select().from(drivers).where(eq(drivers.userId, authUser.id)).limit(1);
      if (drv) {
        const active = await db
          .select({ id: orders.id })
          .from(orders)
          .where(and(eq(orders.driverId, drv.id), inArray(orders.status, [...activeStatuses])))
          .limit(1);
        if (active[0]) {
          res.status(409).json({
            error: 'Cannot delete account while you have active deliveries',
            errorAr: 'لا يمكن حذف الحساب أثناء وجود مهام توصيل جارية.',
          });
          return;
        }
        await db.update(drivers).set({ isOnline: false }).where(eq(drivers.id, drv.id));
      }
    }

    const now = new Date();
    const anonSuffix = `${authUser.id}-${Date.now().toString(36)}`;
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          isActive: false,
          fullName: 'حساب محذوف',
          email: `deleted-${anonSuffix}@deleted.wesal.local`,
          phone: null,
          passwordHash: await hashPassword(crypto.randomBytes(24).toString('hex')),
          updatedAt: now,
        })
        .where(eq(users.id, authUser.id));
      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(and(eq(sessions.userId, authUser.id), sql`${sessions.revokedAt} IS NULL`));
      await tx
        .update(biometricCredentials)
        .set({ isActive: false })
        .where(eq(biometricCredentials.userId, authUser.id));
      await tx.insert(auditLogs).values({
        actorUserId: authUser.id,
        action: 'ACCOUNT_DELETED',
        entityType: 'USER',
        entityId: String(authUser.id),
        metadataJson: { roleCode: authUser.roleCode, method: confirmedByPass ? 'PASSWORD' : 'CONFIRM_TEXT' },
      });
    });

    clearSessionCookie(res);
    res.json({ ok: true, deletedAt: now.toISOString() });
  });

  // 1b. Biometric Device Credentials (Real hardware biometric auth + 30-day session renewal)
  router.get('/auth/biometric/status', requireAuth, async (req: AuthRequest, res) => {
    const deviceId = String(req.query.deviceId || '').trim();
    const list = await db
      .select({
        id: biometricCredentials.id,
        deviceId: biometricCredentials.deviceId,
        deviceLabel: biometricCredentials.deviceLabel,
        isActive: biometricCredentials.isActive,
        lastUsedAt: biometricCredentials.lastUsedAt,
        createdAt: biometricCredentials.createdAt,
      })
      .from(biometricCredentials)
      .where(and(eq(biometricCredentials.userId, req.authUser!.id), eq(biometricCredentials.isActive, true)));

    const currentDeviceEnabled = deviceId ? list.some((c) => c.deviceId === deviceId) : list.length > 0;
    res.json({ enabled: currentDeviceEnabled, devices: list });
  });

  router.post('/auth/biometric/register', requireAuth, async (req: AuthRequest, res) => {
    const body = req.body as { deviceId?: string; deviceSecret?: string; deviceLabel?: string };
    const deviceId = String(body.deviceId || '').trim();
    const deviceSecret = String(body.deviceSecret || '').trim();
    const deviceLabel = String(body.deviceLabel || 'Android Biometric Device').trim().slice(0, 80);

    if (deviceId.length < 8 || deviceSecret.length < 24) {
      res.status(400).json({
        error: 'Valid deviceId and deviceSecret are required for biometric binding',
        errorAr: 'بيانات ربط البصمة بالجهاز غير مكتملة',
      });
      return;
    }

    const secretHash = hashOneTimeToken(`${deviceId}:${deviceSecret}`);
    await db
      .insert(biometricCredentials)
      .values({
        userId: req.authUser!.id,
        deviceId,
        secretHash,
        deviceLabel,
        isActive: true,
        lastUsedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [biometricCredentials.userId, biometricCredentials.deviceId],
        set: {
          secretHash,
          deviceLabel,
          isActive: true,
          lastUsedAt: new Date(),
        },
      });

    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: 'BIOMETRIC_ENABLED',
      entityType: 'USER',
      entityId: String(req.authUser!.id),
      metadataJson: { deviceId, deviceLabel },
      ipAddress: req.ip ?? '',
    });

    res.json({ ok: true, enabled: true, deviceId });
  });

  router.post('/auth/biometric/disable', requireAuth, async (req: AuthRequest, res) => {
    const deviceId = String((req.body as { deviceId?: string })?.deviceId || '').trim();
    if (deviceId) {
      await db
        .update(biometricCredentials)
        .set({ isActive: false })
        .where(and(eq(biometricCredentials.userId, req.authUser!.id), eq(biometricCredentials.deviceId, deviceId)));
    } else {
      await db
        .update(biometricCredentials)
        .set({ isActive: false })
        .where(eq(biometricCredentials.userId, req.authUser!.id));
    }

    res.json({ ok: true, enabled: false });
  });

  router.post('/auth/biometric/login', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        deviceId?: unknown;
        deviceSecret?: unknown;
        expectedPortal?: unknown;
      };
      const deviceId = String(body.deviceId || '').trim();
      const deviceSecret = String(body.deviceSecret || '').trim();
      const expectedPortal = typeof body.expectedPortal === 'string' ? body.expectedPortal.trim().toUpperCase() : undefined;

      if (deviceId.length < 8 || deviceSecret.length < 24) {
        res.status(400).json({
          error: 'Biometric device credentials are required',
          errorAr: 'يرجى تفعيل البصمة من داخل الحساب أولاً',
        });
        return;
      }

      const secretHash = hashOneTimeToken(`${deviceId}:${deviceSecret}`);
      const rows = await db
        .select({
          cred: biometricCredentials,
          user: users,
          roleCode: roles.code,
        })
        .from(biometricCredentials)
        .innerJoin(users, eq(biometricCredentials.userId, users.id))
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(
          and(
            eq(biometricCredentials.deviceId, deviceId),
            eq(biometricCredentials.secretHash, secretHash),
            eq(biometricCredentials.isActive, true),
          ),
        )
        .limit(1);

      const matched = rows[0];
      if (!matched || !matched.user.isActive) {
        res.status(401).json({
          error: 'Biometric credential is not linked or revoked',
          errorAr: 'بيانات البصمة غير مرتبطة أو تم إلغاؤها؛ سجل الدخول بكلمة المرور وأعد تفعيل البصمة',
        });
        return;
      }

      const roleCode = matched.roleCode === 'COURIER' ? 'DRIVER' : matched.roleCode;
      if (!isExpectedPortalAllowed(expectedPortal, roleCode)) {
        res.status(403).json(PORTAL_ROLE_MISMATCH_RESPONSE);
        return;
      }

      const signed = signSessionToken(
        { userId: matched.user.id, email: matched.user.email, roleCode },
        30 * 86400,
      );

      await Promise.all([
        db.insert(sessions).values({
          userId: matched.user.id,
          tokenJti: signed.jti,
          portal: expectedPortal ? `${expectedPortal}_BIOMETRIC` : 'MOBILE_BIOMETRIC',
          ipAddress: req.ip ?? '',
          userAgent: String(req.headers['user-agent'] || '').slice(0, 220),
          expiresAt: signed.expiresAt,
        }),
        db
          .update(biometricCredentials)
          .set({ lastUsedAt: new Date() })
          .where(eq(biometricCredentials.id, matched.cred.id)),
      ]);

      setSessionCookie(res, signed.token);
      wsHub.recordUserActivity(matched.user.id);
      wsHub.broadcast(
        'user:logged_in',
        {
          userId: matched.user.id,
          fullName: matched.user.fullName,
          email: matched.user.email,
          phone: matched.user.phone ?? '',
          roleCode,
          portal: expectedPortal ? `${expectedPortal}_BIOMETRIC` : 'MOBILE_BIOMETRIC',
        },
        {},
      );
      wsHub.schedulePresenceBroadcast();
      res.json({
        token: signed.token,
        user: {
          id: matched.user.id,
          email: matched.user.email,
          fullName: matched.user.fullName,
          phone: matched.user.phone ?? '',
          roleCode,
          preferredLang: matched.user.preferredLang,
        },
      });
    } catch (err) {
      console.error('Biometric login error:', err);
      res.status(500).json({
        error: 'Unable to complete biometric sign in right now. Please try again.',
        errorAr: 'تعذر إتمام الدخول بالبصمة حالياً، يرجى المحاولة مرة أخرى.',
      });
    }
  });

  router.post('/auth/biometric/reset-password', async (req, res) => {
    const body = req.body as { deviceId?: string; deviceSecret?: string; newPassword?: string };
    const deviceId = String(body.deviceId || '').trim();
    const deviceSecret = String(body.deviceSecret || '').trim();
    const newPassword = String(body.newPassword || '');

    if (deviceId.length < 8 || deviceSecret.length < 24 || newPassword.length < 6) {
      res.status(400).json({
        error: 'Biometric device proof and new password (min 6 chars) are required',
        errorAr: 'يرجى التحقق بالبصمة وإدخال كلمة مرور جديدة من 6 أحرف على الأقل',
      });
      return;
    }

    const secretHash = hashOneTimeToken(`${deviceId}:${deviceSecret}`);
    const rows = await db
      .select({ cred: biometricCredentials, user: users, roleCode: roles.code })
      .from(biometricCredentials)
      .innerJoin(users, eq(biometricCredentials.userId, users.id))
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(
        and(
          eq(biometricCredentials.deviceId, deviceId),
          eq(biometricCredentials.secretHash, secretHash),
          eq(biometricCredentials.isActive, true),
        ),
      )
      .limit(1);

    const matched = rows[0];
    if (!matched || !matched.user.isActive) {
      res.status(401).json({
        error: 'Biometric recovery failed on this device',
        errorAr: 'تعذر التحقق من بصمة هذا الجهاز لإعادة تعيين كلمة المرور',
      });
      return;
    }

    const pwHash = await hashPassword(newPassword);
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash: pwHash, updatedAt: new Date() }).where(eq(users.id, matched.user.id));
      await tx.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, matched.user.id));
    });

    const roleCode = matched.roleCode === 'COURIER' ? 'DRIVER' : matched.roleCode;
    const signed = signSessionToken({ userId: matched.user.id, email: matched.user.email, roleCode }, 30 * 86400);
    await db.insert(sessions).values({
      userId: matched.user.id,
      tokenJti: signed.jti,
      portal: 'MOBILE_BIOMETRIC_RESET',
      ipAddress: req.ip ?? '',
      userAgent: String(req.headers['user-agent'] || '').slice(0, 220),
      expiresAt: signed.expiresAt,
    });
    setSessionCookie(res, signed.token);

    res.json({
      ok: true,
      token: signed.token,
      user: {
        id: matched.user.id,
        email: matched.user.email,
        fullName: matched.user.fullName,
        phone: matched.user.phone ?? '',
        roleCode,
        preferredLang: matched.user.preferredLang,
      },
      messageAr: 'تم تحديث كلمة المرور وتسجيل دخولك بالبصمة بنجاح',
      messageEn: 'Password updated & signed in with biometrics',
    });
  });

  // 2. Password reset request & completion (never leak token to unauthenticated callers)
  router.post('/auth/forgot-password', async (req, res) => {
    const raw = String(
      (req.body as { email?: string; identifier?: string })?.email ||
        (req.body as { identifier?: string })?.identifier ||
        '',
    ).trim();
    if (!raw) {
      res.status(400).json({
        error: 'Email or phone number is required',
        errorAr: 'يرجى إدخال البريد الإلكتروني أو رقم الجوال',
      });
      return;
    }

    let user: typeof users.$inferSelect | undefined;
    if (raw.includes('@')) {
      const [found] = await db.select().from(users).where(eq(users.email, raw.toLowerCase())).limit(1);
      user = found;
    } else {
      const digits = raw.replace(/\D/g, '');
      if (digits.length < 7) {
        res.status(400).json({
          error: 'Valid email or phone number is required',
          errorAr: 'يرجى إدخال بريد إلكتروني أو رقم جوال صحيح',
        });
        return;
      }
      const candidates = new Set<string>([raw, digits, `+${digits}`]);
      if (digits.startsWith('967') && digits.length >= 12) {
        const local = digits.slice(3);
        candidates.add(local);
        candidates.add(`0${local}`);
        candidates.add(`+967${local}`);
      } else if (digits.length === 9 && digits.startsWith('7')) {
        candidates.add(`+967${digits}`);
        candidates.add(`967${digits}`);
        candidates.add(`0${digits}`);
      }
      const candidateList = Array.from(candidates);
      const digitCandidates = Array.from(
        new Set(candidateList.map((c) => c.replace(/\D/g, '')).filter((c) => c.length >= 6)),
      );
      const whereClause =
        digitCandidates.length > 0
          ? or(
              inArray(users.phone, candidateList),
              inArray(sql`regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g')`, digitCandidates),
            )
          : inArray(users.phone, candidateList);
      const phoneMatches = await db.select().from(users).where(whereClause).limit(5);
      if (phoneMatches.length > 1) {
        res.status(409).json({
          error: 'This phone number is linked to multiple accounts. Please enter your email address instead.',
          errorAr: 'رقم الجوال مرتبط بأكثر من حساب؛ يرجى إدخال البريد الإلكتروني لتحديد الحساب بدقة.',
        });
        return;
      }
      user = phoneMatches[0];
    }
    const smtpConfigured = isSmtpConfigured();
    let hasBiometricDevice = false;
    let emailDispatched = false;

    if (user) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = hashOneTimeToken(rawToken);
      await db.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60_000),
      });

      const bioRows = await db
        .select({ id: biometricCredentials.id })
        .from(biometricCredentials)
        .where(and(eq(biometricCredentials.userId, user.id), eq(biometricCredentials.isActive, true)))
        .limit(1);
      hasBiometricDevice = bioRows.length > 0;

      if (smtpConfigured) {
        const smtpResult = await dispatchSmtpEmail({
          to: user.email,
          subject: 'رمز استعادة كلمة المرور — وِصَال | WESAL',
          text: [
            `مرحباً ${user.fullName}،`,
            '',
            `رمز إعادة تعيين كلمة المرور لحسابك في منظومة وِصَال هو:`,
            rawToken,
            '',
            'الرمز صالح لمدة 30 دقيقة. إذا لم تطلب هذا الإجراء يرجى تجاهل الرسالة.',
          ].join('\n'),
        });
        emailDispatched = smtpResult.sent;
      }

      if (!emailDispatched) {
        await db.insert(supportTickets).values({
          userId: user.id,
          contactName: user.fullName,
          contactEmail: user.email,
          category: 'ACCOUNT_RECOVERY',
          priority: 'HIGH',
          subject: `طلب استعادة حساب وِصَال: ${user.email}`,
          message: 'طلب استعادة كلمة المرور من تطبيق وِصَال | WESAL — يرجى مراجعة الطلب والتواصل مع صاحب الحساب.',
          status: 'OPEN',
        });
      }

      await dispatchDomainNotification({
        eventType: 'SECURITY_PASSWORD_RESET',
        recipients: [{ userId: user.id }],
        titleAr: 'طلب استعادة كلمة المرور',
        titleEn: 'Password Reset Requested',
        bodyAr: 'تم استلام طلب لإعادة تعيين كلمة المرور لحسابك في وِصَال. إذا لم تطلب ذلك يرجى مراجعة الأمان.',
        bodyEn: 'A password reset request was submitted for your WESAL account.',
        entityType: 'SECURITY',
        targetRoute: '/profile',
        idempotencyKey: `PW_RESET:${user.id}:${Math.floor(Date.now() / 60_000)}`,
        actorRole: 'SYSTEM',
      }).catch(() => {});
    }

    res.json({
      ok: true,
      deliveryConfigured: smtpConfigured,
      emailDispatched,
      hasBiometricDevice,
      messageAr: smtpConfigured && emailDispatched
        ? 'تم إرسال رمز إعادة تعيين كلمة المرور إلى بريدك الإلكتروني.'
        : hasBiometricDevice
          ? 'تم تسجيل طلب الاستعادة لدى الدعم الفني. يمكنك أيضاً إعادة التعيين فوراً عبر زر البصمة إذا كان مفعلاً على هذا الجهاز.'
          : 'تم تسجيل طلب استعادة الحساب لدى فريق الدعم الفني تلقائياً للمراجعة الفورية، وإذا كنت مفعّلاً للبصمة على جهازك يمكنك الاستعادة بالبصمة.',
      messageEn: smtpConfigured && emailDispatched
        ? 'A password reset code has been dispatched to your email address.'
        : 'Recovery ticket logged for support review. You can also reset immediately if biometrics is enrolled on this device.',
    });
  });

  router.post('/auth/reset-password', async (req, res) => {
    const body = req.body as { identifier?: string; email?: string; token?: string; newPassword?: string };
    const rawIdentifier = String(body.identifier || body.email || '').trim();
    const token = String(body.token || '').trim();
    const newPassword = String(body.newPassword || '');

    if (!rawIdentifier || !token || newPassword.length < 6) {
      res.status(400).json({
        error: 'Identifier (email or phone), reset token, and password (min 6 chars) are required',
        errorAr: 'البريد أو رقم الهاتف والرمز وكلمة المرور الجديدة (6 أحرف على الأقل) مطلوبة',
      });
      return;
    }

    const isEmail = rawIdentifier.includes('@');
    let user: typeof users.$inferSelect | undefined;
    if (isEmail) {
      const [u] = await db.select().from(users).where(eq(users.email, rawIdentifier.toLowerCase())).limit(1);
      user = u;
    } else if (isValidPhoneInput(rawIdentifier)) {
      const { variants } = extractPhoneDigitsVariants(rawIdentifier);
      if (variants.length > 0) {
        const phoneMatches = await db.select().from(users).where(inArray(users.phone, variants)).limit(5);
        if (phoneMatches.length > 1) {
          res.status(409).json({
            error: 'This phone number is linked to multiple accounts. Please enter your email address instead.',
            errorAr: 'رقم الجوال مرتبط بأكثر من حساب؛ يرجى إدخال البريد الإلكتروني لتحديد الحساب بدقة.',
          });
          return;
        }
        user = phoneMatches[0];
      }
      if (!user) {
        const normalizedPhone = normalizePhone(rawIdentifier);
        const phoneMatches = await db.select().from(users).where(eq(users.phone, normalizedPhone)).limit(5);
        if (phoneMatches.length > 1) {
          res.status(409).json({
            error: 'This phone number is linked to multiple accounts. Please enter your email address instead.',
            errorAr: 'رقم الجوال مرتبط بأكثر من حساب؛ يرجى إدخال البريد الإلكتروني لتحديد الحساب بدقة.',
          });
          return;
        }
        user = phoneMatches[0];
      }
    }

    if (!user) {
      res.status(400).json({ error: 'Invalid or expired reset token', errorAr: 'الرمز غير صحيح أو منتهي الصلاحية' });
      return;
    }

    const tokenHash = hashOneTimeToken(token);
    const [resetRow] = await db
      .select()
      .from(passwordResetTokens)
      .where(and(eq(passwordResetTokens.userId, user.id), eq(passwordResetTokens.tokenHash, tokenHash)))
      .orderBy(desc(passwordResetTokens.createdAt))
      .limit(1);

    if (!resetRow || resetRow.usedAt || resetRow.expiresAt.getTime() < Date.now()) {
      res.status(400).json({ error: 'Invalid or expired reset token', errorAr: 'الرمز غير صحيح أو منتهي الصلاحية' });
      return;
    }

    const pwHash = await hashPassword(newPassword);
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash: pwHash, updatedAt: new Date() }).where(eq(users.id, user.id));
      await tx.update(passwordResetTokens).set({ usedAt: new Date() }).where(eq(passwordResetTokens.id, resetRow.id));
      await tx.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, user.id));
    });

    res.json({ ok: true, messageAr: 'تم تحديث كلمة المرور بنجاح', messageEn: 'Password updated successfully' });
  });

  router.post(
    '/admin/users/:id/reset-password',
    requireAuth,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      const targetUserId = Number(req.params.id);
      if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
        res.status(400).json({ error: 'Invalid user ID', errorAr: 'معرف المستخدم غير صالح' });
        return;
      }

      const [targetRow] = await db
        .select({ user: users, roleCode: roles.code })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(eq(users.id, targetUserId))
        .limit(1);

      if (!targetRow) {
        res.status(404).json({ error: 'User not found', errorAr: 'المستخدم غير موجود' });
        return;
      }

      if (targetRow.roleCode === 'SUPER_ADMIN' && req.authUser!.roleCode !== 'SUPER_ADMIN') {
        res.status(403).json({
          error: 'Only Super Admin can reset a Super Admin password',
          errorAr: 'فقط مدير النظام الأعلى يمكنه إعادة تعيين كلمة مرور مدير النظام الأعلى',
        });
        return;
      }

      const body = req.body as { newPassword?: string; reason?: string };
      const requestedPassword = String(body?.newPassword || '').trim();
      if (requestedPassword && requestedPassword.length < 8) {
        res.status(400).json({
          error: 'Password must be at least 8 characters',
          errorAr: 'يجب أن تكون كلمة المرور 8 أحرف على الأقل',
        });
        return;
      }

      const temporaryPassword =
        requestedPassword || `Wesal@${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const pwHash = await hashPassword(temporaryPassword);

      await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ passwordHash: pwHash, updatedAt: new Date() })
          .where(eq(users.id, targetUserId));
        await tx.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, targetUserId));
        await tx.insert(auditLogs).values({
          actorUserId: req.authUser!.id,
          action: 'ADMIN_USER_PASSWORD_RESET',
          entityType: 'USER',
          entityId: String(targetUserId),
          metadataJson: {
            targetEmail: targetRow.user.email,
            targetRole: targetRow.roleCode,
            reason: String(body?.reason || '').trim().slice(0, 240),
            generatedTemporary: !requestedPassword,
          },
          ipAddress: req.ip ?? '',
        });
      });

      wsHub.broadcast(
        'session:revoked',
        { userId: targetUserId, reason: 'PASSWORD_RESET_BY_ADMIN' },
        { userIds: [targetUserId] },
      );

      await dispatchDomainNotification({
        eventType: 'SECURITY_PASSWORD_RESET',
        recipients: [{ userId: targetUserId, roleCode: targetRow.roleCode }],
        titleAr: 'تمت إعادة تعيين كلمة المرور من قِبل الإدارة',
        titleEn: 'Password Reset by Administration',
        bodyAr: 'تم تعيين كلمة مرور جديدة لحسابك وإنهاء جميع الجلسات السابقة لأغراض الأمان.',
        bodyEn: 'Your account password was reset by administration and prior sessions were revoked.',
        entityType: 'USER',
        entityId: targetUserId,
        targetRoute: '/security',
        idempotencyKey: `ADMIN_PW_RESET:${targetUserId}:${Date.now()}`,
        actorRole: req.authUser!.roleCode,
      }).catch(() => {});

      res.json({
        ok: true,
        userId: targetUserId,
        temporaryPassword: requestedPassword ? undefined : temporaryPassword,
        messageAr: 'تم تحديث كلمة مرور الحساب وإنهاء جميع الجلسات النشطة بنجاح.',
        messageEn: 'Account password updated and all active sessions revoked.',
      });
    },
  );

  // 3. Phone OTP Request & Verification (honest SMS provider check, no silent fake pass)
  router.post('/auth/otp/request', requireAuth, async (req: AuthRequest, res) => {
    const phone = String((req.body as { phone?: string })?.phone || req.authUser?.phone || '').trim();
    if (!phone || phone.length < 7) {
      res.status(400).json({ error: 'Valid phone number is required', errorAr: 'يرجى إدخال رقم هاتف صحيح' });
      return;
    }

    if (!isSmsConfigured()) {
      res.status(501).json({
        providerConfigured: false,
        error: 'SMS OTP provider is not configured on this server',
        errorAr: 'مزود رسائل التحقق (SMS OTP) غير مهيأ على الخادم بعد',
      });
      return;
    }

    const code = String(crypto.randomInt(100000, 999999));
    await db.insert(otpVerifications).values({
      userId: req.authUser!.id,
      phone,
      purpose: 'PHONE_VERIFY',
      codeHash: hashOneTimeToken(code),
      expiresAt: new Date(Date.now() + 10 * 60_000),
    });

    const smsResult = await dispatchSmsOtp({ phone, code });
    if (!smsResult.sent) {
      res.status(502).json({
        providerConfigured: true,
        sent: false,
        provider: smsResult.provider,
        error: smsResult.error || 'Failed to dispatch SMS OTP via configured provider',
        errorAr: 'تعذر إرسال رسالة التحقق عبر مزود SMS المهيأ',
      });
      return;
    }

    res.json({ ok: true, providerConfigured: true, sent: true, provider: smsResult.provider, expiresInSeconds: 600 });
  });

  router.post('/auth/otp/verify', requireAuth, async (req: AuthRequest, res) => {
    const body = req.body as { phone?: string; code?: string };
    const rawPhone = String(body.phone || '').trim();
    const code = String(body.code || '').trim();
    if (!rawPhone || !code || !isValidPhoneInput(rawPhone)) {
      res.status(400).json({ error: 'Valid phone and verification code are required', errorAr: 'رقم الجوال ورمز التحقق مطلوبان' });
      return;
    }
    const normalizedPhone = normalizePhone(rawPhone);
    const { localDigits } = extractPhoneDigitsVariants(rawPhone);
    const candidatePhones = Array.from(new Set([rawPhone, normalizedPhone]));

    const [otpRow] = await db
      .select()
      .from(otpVerifications)
      .where(and(inArray(otpVerifications.phone, candidatePhones), eq(otpVerifications.codeHash, hashOneTimeToken(code))))
      .orderBy(desc(otpVerifications.createdAt))
      .limit(1);

    if (!otpRow || otpRow.verifiedAt || otpRow.expiresAt.getTime() < Date.now()) {
      res.status(400).json({ error: 'Invalid or expired OTP', errorAr: 'رمز التحقق غير صحيح أو منتهي' });
      return;
    }

    if (localDigits.length >= 7) {
      const owners = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.isActive, true),
            sql`regexp_replace(regexp_replace(coalesce(${users.phone}, ''), '[^0-9]', '', 'g'), '^(00967|967|0)', '') = ${localDigits}`,
          ),
        )
        .limit(5);
      if (owners.some((o) => o.id !== req.authUser!.id)) {
        res.status(409).json({
          error: 'Phone number is already linked to another account',
          errorAr: 'رقم الجوال مرتبط بالفعل بحساب آخر',
        });
        return;
      }
    }

    await db.update(otpVerifications).set({ verifiedAt: new Date() }).where(eq(otpVerifications.id, otpRow.id));
    await db.update(users).set({ phone: normalizedPhone || rawPhone, updatedAt: new Date() }).where(eq(users.id, req.authUser!.id));
    res.json({ ok: true, verified: true, phone: normalizedPhone || rawPhone });
  });

  // 4. Push notification token registration
  router.post('/notifications/push-token', requireAuth, async (req: AuthRequest, res) => {
    const body = req.body as { appId?: string; token?: string; platform?: string; tokenType?: string };
    const appId = String(body.appId || 'wesal').trim().slice(0, 64);
    const token = String(body.token || '').trim();
    const platform = String(body.platform || 'android').trim().slice(0, 24);
    const tokenType = String(body.tokenType || (platform === 'web' ? 'webpush' : platform === 'ios' ? 'apns' : 'fcm'))
      .trim()
      .slice(0, 24);
    if (!token) {
      res.status(400).json({ error: 'Push token is required' });
      return;
    }

    const [saved] = await db
      .insert(pushTokens)
      .values({
        userId: req.authUser!.id,
        appId,
        token,
        platform,
        tokenType,
        isActive: true,
        lastError: '',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [pushTokens.userId, pushTokens.appId],
        set: { token, platform, tokenType, isActive: true, lastError: '', updatedAt: new Date() },
      })
      .returning();

    res.json({ pushToken: saved });
  });

  // 5. Hardened local upload endpoint (PNG, JPEG, WEBP, PDF verified by magic bytes + confined path)
  router.post('/uploads', requireAuth, async (req: AuthRequest, res) => {
    const body = req.body as {
      filename?: string;
      dataBase64?: string;
      entityType?: string;
      entityId?: number;
    };

    if (!body.dataBase64 || typeof body.dataBase64 !== 'string') {
      res.status(400).json({ error: 'dataBase64 payload is required', errorAr: 'يرجى إرفاق الملف' });
      return;
    }

    const cleaned = body.dataBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleaned, 'base64');
    if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
      res.status(400).json({
        error: 'File must be between 1 byte and 2 MB',
        errorAr: 'يجب ألا يتجاوز حجم الملف 2 ميجابايت',
      });
      return;
    }

    const detected = detectSafeMimeFromBuffer(buffer);
    if (!detected) {
      res.status(415).json({
        error: 'Unsupported file signature (allowed: PNG, JPEG, WEBP, PDF)',
        errorAr: 'نوع الملف غير مدعوم (المسموح: PNG, JPEG, WEBP, PDF)',
      });
      return;
    }

    await ensureUploadsSchema();
    await fs.mkdir(UPLOAD_ROOT, { recursive: true });
    const safeFileName = `${crypto.randomUUID()}.${detected.ext}`;
    const targetPath = path.resolve(UPLOAD_ROOT, safeFileName);
    if (!targetPath.startsWith(UPLOAD_ROOT + path.sep)) {
      res.status(403).json({ error: 'Invalid storage path' });
      return;
    }

    await fs.writeFile(targetPath, buffer);

    const originalName = path.basename(String(body.filename || `upload.${detected.ext}`)).slice(0, 120);
    const [record] = await db
      .insert(uploads)
      .values({
        ownerUserId: req.authUser!.id,
        filename: safeFileName,
        originalName,
        mimeType: detected.mime,
        sizeBytes: buffer.length,
        dataBase64: buffer.toString('base64'),
        entityType: String(body.entityType || 'GENERAL').slice(0, 40),
        entityId: body.entityId ? Number(body.entityId) : null,
      })
      .returning();

    res.status(201).json({
      upload: { ...record, dataBase64: undefined },
      fileUrl: `/api/uploads/${safeFileName}`,
    });
  });

  router.get('/uploads/:filename', async (req, res) => {
    const filename = String(req.params.filename || '').trim();
    if (!isValidUploadFilename(filename)) {
      res.status(400).json({ error: 'Invalid file identifier' });
      return;
    }
    const resolved = await resolveUploadBinary(filename);
    if (!resolved) {
      res.status(404).json({ error: 'File not found', errorAr: 'الملف غير موجود على الخادم' });
      return;
    }

    const isPublic = isPublicUploadEntityType(resolved.entityType);
    if (!isPublic) {
      const authHeader = req.headers.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : null;
      const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : null;
      const cookieToken = extractCookieFromHeader(req.headers.cookie);
      const token = bearerToken || queryToken || cookieToken;
      const auth = token ? await resolveAuthUserFromToken(token) : null;
      if (!auth) {
        res.status(401).json({ error: 'Unauthorized', errorAr: 'يرجى تسجيل الدخول لعرض هذا الملف' });
        return;
      }

      let orderParticipantAllowed = false;
      const upperType = resolved.entityType.toUpperCase();
      if (
        resolved.entityId &&
        resolved.entityId > 0 &&
        ['ORDER', 'ORDER_ISSUE', 'DELIVERY', 'DELIVERY_PROOF', 'PICKUP'].includes(upperType)
      ) {
        const [ord] = await db.select().from(orders).where(eq(orders.id, resolved.entityId)).limit(1);
        if (ord) {
          orderParticipantAllowed = await canUserAccessOrder(auth.user, ord);
        }
      }

      const allowed = canAccessPrivateUpload({
        roleCode: auth.user.roleCode,
        userId: auth.user.id,
        ownerUserId: resolved.ownerUserId,
        orderParticipantAllowed,
      });
      if (!allowed) {
        res.status(403).json({ error: 'Forbidden', errorAr: 'غير مصرح لك بالوصول إلى هذا الملف' });
        return;
      }
    }

    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(resolved.originalName)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cache-Control', isPublic ? 'public, max-age=86400' : 'private, no-store');
    res.send(resolved.data);
  });

  router.get('/documents/:id/content', async (req, res) => {
    const docId = Number(req.params.id);
    if (!Number.isInteger(docId) || docId <= 0) {
      res.status(400).json({ error: 'Invalid document ID' });
      return;
    }

    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : null;
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : null;
    const cookieToken = extractCookieFromHeader(req.headers.cookie);
    const token = bearerToken || queryToken || cookieToken;
    const auth = token ? await resolveAuthUserFromToken(token) : null;
    if (!auth) {
      res.status(401).json({ error: 'Unauthorized', errorAr: 'يرجى تسجيل الدخول لعرض المستند' });
      return;
    }

    const [doc] = await db.select().from(documents).where(eq(documents.id, docId)).limit(1);
    if (!doc) {
      res.status(404).json({ error: 'Document not found', errorAr: 'المستند غير موجود' });
      return;
    }

    const isAdmin = auth.user.roleCode === 'ADMIN' || auth.user.roleCode === 'SUPER_ADMIN';
    if (!isAdmin && doc.ownerUserId !== auth.user.id) {
      res.status(403).json({ error: 'Forbidden', errorAr: 'غير مصرح لك بعرض هذا المستند' });
      return;
    }

    const rawUrl = String(doc.fileUrl || '').trim();
    if (rawUrl.startsWith('/api/uploads/')) {
      const filename = rawUrl.slice('/api/uploads/'.length).split('?')[0];
      if (!isValidUploadFilename(filename)) {
        res.status(400).json({ error: 'Invalid file identifier', errorAr: 'معرّف الملف غير صالح' });
        return;
      }
      const resolved = await resolveUploadBinary(filename);
      if (resolved) {
        res.setHeader('Content-Type', resolved.mimeType);
        res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(resolved.originalName)}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        res.setHeader('Cache-Control', 'no-store');
        res.send(resolved.data);
        return;
      }
    }

    if (/^https?:\/\//i.test(rawUrl) && !rawUrl.includes('docs.mawasil.sa/') && isSafePublicFetchUrl(rawUrl)) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const upstream = await fetch(rawUrl, { signal: controller.signal, redirect: 'error' });
        clearTimeout(timer);
        if (upstream.ok) {
          const contentType = upstream.headers.get('content-type') || '';
          if (isSafeMediaMimeType(contentType)) {
            const buf = Buffer.from(await upstream.arrayBuffer());
            if (buf.length > 0 && buf.length <= 5 * 1024 * 1024) {
              res.setHeader('Content-Type', contentType.split(';')[0].trim().toLowerCase());
              res.setHeader('Content-Disposition', 'inline');
              res.setHeader('X-Content-Type-Options', 'nosniff');
              res.setHeader('X-Frame-Options', 'SAMEORIGIN');
              res.setHeader('Cache-Control', 'no-store');
              res.send(buf);
              return;
            }
          }
        }
      } catch {
        // Fallback cleanly to verified document record sheet below
      }
    }

    const ownerRow = doc.ownerUserId
      ? (await db.select().from(users).where(eq(users.id, doc.ownerUserId)).limit(1))[0]
      : undefined;
    let entityTitle = `${doc.entityType} #${doc.entityId}`;
    let crOrId = '';
    if (doc.entityType === 'MERCHANT' && doc.entityId) {
      const [m] = await db.select().from(merchants).where(eq(merchants.id, doc.entityId)).limit(1);
      if (m) {
        entityTitle = `${m.nameAr}${m.nameEn ? ` / ${m.nameEn}` : ''}`;
        crOrId = m.crNumber || '';
      }
    } else if (doc.entityType === 'DRIVER' && doc.entityId) {
      const [d] = await db.select().from(drivers).where(eq(drivers.id, doc.entityId)).limit(1);
      if (d) {
        crOrId = d.nationalId || d.plateNumber || '';
      }
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cache-Control', 'no-store');
    res.send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>WESAL Document #${doc.id}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 24px; background: #f5f5f4; color: #111827; }
    .sheet { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #d4af37; border-radius: 14px; padding: 28px; box-shadow: 0 8px 24px rgba(0,0,0,0.06); }
    .head { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e5e7eb; padding-bottom: 16px; margin-bottom: 20px; }
    .brand { font-weight: 800; font-size: 18px; color: #101216; }
    .badge { padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; background: #fef3c7; color: #92400e; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; font-size: 13px; }
    .cell { background: #fafaf9; border: 1px solid #e7e5e4; border-radius: 8px; padding: 12px; }
    .label { color: #78716c; font-size: 11px; margin-bottom: 4px; }
    .val { font-weight: 700; word-break: break-word; }
    .note { margin-top: 18px; padding: 12px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; font-size: 12px; color: #166534; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <div class="brand">وِصَال | WESAL — وثيقة توثيق رسمية</div>
      <span class="badge">${escapeHtml(doc.status)}</span>
    </div>
    <div class="grid">
      <div class="cell"><div class="label">رقم المستند</div><div class="val">#${doc.id} — ${escapeHtml(doc.docType)}</div></div>
      <div class="cell"><div class="label">الجهة المرتبطة</div><div class="val">${escapeHtml(entityTitle)}</div></div>
      <div class="cell"><div class="label">صاحب الحساب</div><div class="val">${escapeHtml(ownerRow?.fullName || '-')} (${escapeHtml(ownerRow?.email || '-')})</div></div>
      <div class="cell"><div class="label">رقم السجل / الهوية</div><div class="val">${escapeHtml(crOrId || 'غير مرفق رقميا')}</div></div>
      <div class="cell"><div class="label">تاريخ الإدراج</div><div class="val">${escapeHtml(new Date(doc.createdAt).toLocaleString('en-GB'))}</div></div>
      <div class="cell"><div class="label">مرجع المصدر</div><div class="val">${escapeHtml(rawUrl)}</div></div>
    </div>
    <div class="note">
      هذه بطاقة تحقق إلكترونية صادرة من قاعدة بيانات وِصَال للمستند المؤرشف. إذا احتجت نسخة مصورة محدثة من الشريك، استخدم زر «طلب استكمال» أو تواصل معه لإعادة الرفع.
    </div>
  </div>
</body>
</html>`);
  });

  // 6. Per-Order Real-Time Chat (Strictly isolated to order participants & admins)
  router.get('/orders/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid order ID' });
      return;
    }
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const allowed = await canUserAccessOrder(req.authUser!, order);
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden: Not an order participant' });
      return;
    }

    const messages = await db
      .select()
      .from(orderMessages)
      .where(eq(orderMessages.orderId, orderId))
      .orderBy(orderMessages.createdAt);

    res.json({ messages });
  });

  router.post('/orders/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid order ID' });
      return;
    }
    const textMsg = String((req.body as { message?: string })?.message || '').trim();
    if (!textMsg) {
      res.status(400).json({ error: 'Message text is required', errorAr: 'يرجى كتابة الرسالة' });
      return;
    }

    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const allowed = await canUserAccessOrder(req.authUser!, order);
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden: Not an order participant' });
      return;
    }

    const [created] = await db
      .insert(orderMessages)
      .values({
        orderId,
        senderUserId: req.authUser!.id,
        senderName: req.authUser!.fullName,
        senderRole: req.authUser!.roleCode,
        message: textMsg.slice(0, 1000),
      })
      .returning();

    // Target participant userIds strictly via centralized notification engine
    const parties = await resolveOrderPartyRecipients(order);
    const chatRecipients = [
      ...(parties.customer && parties.customer.userId !== req.authUser!.id ? [parties.customer] : []),
      ...(parties.driver && parties.driver.userId !== req.authUser!.id ? [parties.driver] : []),
      ...parties.merchantStaff.filter((m) => m.userId !== req.authUser!.id),
    ];

    if (chatRecipients.length > 0) {
      await dispatchDomainNotification({
        eventType: 'CHAT_ORDER_MESSAGE',
        recipients: chatRecipients,
        titleAr: `رسالة جديدة على الطلب #${order.orderNumber}`,
        titleEn: `New message on order #${order.orderNumber}`,
        bodyAr: `${req.authUser!.fullName}: ${textMsg.slice(0, 140)}`,
        bodyEn: `${req.authUser!.fullName}: ${textMsg.slice(0, 140)}`,
        entityType: 'ORDER',
        entityId: order.id,
        targetRoute: `/orders/${order.id}`,
        idempotencyKey: `CHAT_MSG:${created.id}`,
        actorRole: req.authUser!.roleCode,
        metadataJson: { orderId, messageId: created.id, senderRole: req.authUser!.roleCode },
      }).catch(() => {});
    }

    const userIds = chatRecipients.map((r) => r.userId);
    wsHub.broadcast(
      'order:message_created',
      { orderId, message: created, storeId: order.storeId },
      { userIds, storeId: order.storeId, driverId: order.driverId },
    );

    res.status(201).json({ message: created });
  });
}
