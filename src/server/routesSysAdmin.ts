import crypto from 'node:crypto';
import os from 'node:os';
import express from 'express';
import { and, desc, eq, isNull, lt, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  categories,
  coupons,
  deliveryZones,
  drivers,
  loginAttempts,
  merchants,
  orders,
  platformSettings,
  products,
  scheduledJobs,
  sessions,
  stores,
  supportTickets,
  systemBackups,
  systemErrors,
  users,
} from '../db/schema.ts';
import { requireAuth, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { sweepExpiredOffersAndCascade } from './dispatchService.ts';
import { wsHub } from './wsHub.ts';
import { resolveRuntimeEnvironment } from '../core/runtimeEnv.ts';

export function registerSysAdminRoutes(router: express.Router) {
  const onlySysAdmin = [requireAuth, requireRole('SUPER_ADMIN')] as const;

  router.get('/sysadmin/overview', ...onlySysAdmin, async (_req, res) => {
    const start = Date.now();
    let dbConnected = false;
    let dbLatencyMs = 0;
    try {
      await db.execute(sql`SELECT 1`);
      dbConnected = true;
      dbLatencyMs = Date.now() - start;
    } catch {
      dbConnected = false;
    }

    const [
      usersCnt,
      storesCnt,
      ordersCnt,
      driversCnt,
      activeSessionsCnt,
      failedLoginsCnt,
      errorsCnt,
      jobsList,
      backupsList,
      maintenanceRow,
      versionsRow,
    ] = await Promise.all([
      db.select({ cnt: sql<number>`count(*)::int` }).from(users),
      db.select({ cnt: sql<number>`count(*)::int` }).from(stores),
      db.select({ cnt: sql<number>`count(*)::int` }).from(orders),
      db.select({ cnt: sql<number>`count(*)::int` }).from(drivers),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(sessions)
        .where(and(isNull(sessions.revokedAt), sql`${sessions.expiresAt} > now()`)),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(loginAttempts)
        .where(and(eq(loginAttempts.success, false), sql`${loginAttempts.createdAt} > now() - interval '24 hours'`)),
      db.select({ cnt: sql<number>`count(*)::int` }).from(systemErrors),
      db.select().from(scheduledJobs).orderBy(scheduledJobs.id),
      db.select().from(systemBackups).orderBy(desc(systemBackups.createdAt)).limit(10),
      db.select().from(platformSettings).where(eq(platformSettings.key, 'maintenance_mode')).limit(1),
      db.select().from(platformSettings).where(eq(platformSettings.key, 'app_versions')).limit(1),
    ]);

    const mem = process.memoryUsage();
    res.json({
      environment: resolveRuntimeEnvironment(),
      server: {
        nodeVersion: process.version,
        platform: process.platform,
        uptimeSeconds: Math.round(process.uptime()),
        rssMb: Math.round(mem.rss / 1024 / 1024),
        heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
        heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024),
        loadAvg: os.loadavg().map((n) => Number(n.toFixed(2))),
        wsClients: wsHub.getConnectedCount(),
      },
      database: {
        connected: dbConnected,
        latencyMs: dbLatencyMs,
        tables: {
          users: usersCnt[0]?.cnt ?? 0,
          stores: storesCnt[0]?.cnt ?? 0,
          orders: ordersCnt[0]?.cnt ?? 0,
          drivers: driversCnt[0]?.cnt ?? 0,
        },
      },
      security: {
        activeSessions: activeSessionsCnt[0]?.cnt ?? 0,
        failedLogins24h: failedLoginsCnt[0]?.cnt ?? 0,
      },
      errorsCount: errorsCnt[0]?.cnt ?? 0,
      jobs: jobsList,
      backups: backupsList,
      maintenanceMode: maintenanceRow[0]?.valueJson ?? { enabled: false },
      appVersions: versionsRow[0]?.valueJson ?? {},
    });
  });

  router.get('/sysadmin/sessions', ...onlySysAdmin, async (_req, res) => {
    const rows = await db
      .select({
        session: sessions,
        email: users.email,
        fullName: users.fullName,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .orderBy(desc(sessions.createdAt))
      .limit(100);

    res.json({
      sessions: rows.map((r) => ({
        ...r.session,
        email: r.email,
        fullName: r.fullName,
      })),
    });
  });

  router.post('/sysadmin/sessions/:id/revoke', ...onlySysAdmin, async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }
    const [updated] = await db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.id, id))
      .returning();

    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: 'SESSION_REVOKED',
      entityType: 'SESSION',
      entityId: String(id),
      metadataJson: { targetUserId: updated?.userId ?? null },
      ipAddress: req.ip ?? '',
    });
    res.json({ session: updated });
  });

  router.get('/sysadmin/login-attempts', ...onlySysAdmin, async (_req, res) => {
    const attempts = await db
      .select()
      .from(loginAttempts)
      .orderBy(desc(loginAttempts.createdAt))
      .limit(100);
    res.json({ attempts });
  });

  router.get('/sysadmin/errors', ...onlySysAdmin, async (_req, res) => {
    const errors = await db
      .select()
      .from(systemErrors)
      .orderBy(desc(systemErrors.createdAt))
      .limit(100);
    res.json({ errors });
  });

  router.post('/sysadmin/errors/clear', ...onlySysAdmin, async (req: AuthRequest, res) => {
    await db.delete(systemErrors);
    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: 'SYSTEM_ERRORS_CLEARED',
      entityType: 'SYSTEM',
      entityId: 'errors',
      metadataJson: {},
      ipAddress: req.ip ?? '',
    });
    res.json({ ok: true });
  });

  router.get('/sysadmin/providers', ...onlySysAdmin, async (_req, res) => {
    const [savedRow] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'service_providers'))
      .limit(1);

    const saved = (savedRow?.valueJson ?? {}) as Record<string, unknown>;
    // Never return raw secret env values — only boolean configuration availability + non-secret config
    res.json({
      providers: {
        smsOtp: {
          configured: Boolean(process.env['SMS_API_KEY']?.trim()),
          gatewayConfigured: Boolean(process.env['TWILIO_ACCOUNT_SID']?.trim() || process.env['SMS_GATEWAY_URL']?.trim()),
          providerName: String(saved.smsProviderName || 'Unconfigured'),
          senderId: String(saved.smsSenderId || ''),
        },
        maps: {
          configured: true,
          providerName: String(saved.mapsProviderName || 'OpenStreetMap + Leaflet'),
          googleMapsConfigured: Boolean(process.env['GOOGLE_MAPS_API_KEY']?.trim()),
        },
        paymentGateway: {
          configured: Boolean(process.env['PAYMENT_GATEWAY_SECRET']?.trim()),
          providerName: String(saved.paymentProviderName || 'COD + Internal Wallet'),
        },
        emailSmtp: {
          configured: Boolean(process.env['SMTP_HOST']?.trim()),
          fromAddress: String(saved.smtpFrom || process.env['SMTP_FROM'] || ''),
        },
        firebasePush: {
          configured: Boolean(
            process.env['FCM_SERVER_KEY']?.trim() ||
              process.env['FIREBASE_PROJECT_ID']?.trim() ||
              process.env['GOOGLE_APPLICATION_CREDENTIALS'],
          ),
          fcmServerKeyConfigured: Boolean(process.env['FCM_SERVER_KEY']?.trim()),
        },
      },
    });
  });

  router.post('/sysadmin/providers', ...onlySysAdmin, async (req: AuthRequest, res) => {
    const body = req.body as Record<string, unknown>;
    const sanitized = {
      smsProviderName: String(body.smsProviderName || 'Unconfigured').slice(0, 80),
      smsSenderId: String(body.smsSenderId || '').slice(0, 40),
      mapsProviderName: String(body.mapsProviderName || 'OpenStreetMap + Leaflet').slice(0, 80),
      paymentProviderName: String(body.paymentProviderName || 'COD + Internal Wallet').slice(0, 80),
      smtpFrom: String(body.smtpFrom || '').slice(0, 120),
    };
    const [saved] = await db
      .insert(platformSettings)
      .values({
        key: 'service_providers',
        valueJson: sanitized,
        updatedByUserId: req.authUser!.id,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { valueJson: sanitized, updatedByUserId: req.authUser!.id, updatedAt: new Date() },
      })
      .returning();

    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: 'SERVICE_PROVIDERS_UPDATED',
      entityType: 'SETTING',
      entityId: 'service_providers',
      metadataJson: sanitized,
      ipAddress: req.ip ?? '',
    });
    res.json({ setting: saved });
  });

  router.post('/sysadmin/maintenance', ...onlySysAdmin, async (req: AuthRequest, res) => {
    const body = req.body as { enabled?: boolean; messageAr?: string; messageEn?: string };
    const valueJson = {
      enabled: Boolean(body.enabled),
      messageAr: String(body.messageAr || 'المنصة في وضع الصيانة المجدولة حالياً، يرجى المحاولة بعد قليل.').trim(),
      messageEn: String(body.messageEn || 'Platform is currently under scheduled maintenance. Please try again shortly.').trim(),
    };
    const [saved] = await db
      .insert(platformSettings)
      .values({
        key: 'maintenance_mode',
        valueJson,
        updatedByUserId: req.authUser!.id,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { valueJson, updatedByUserId: req.authUser!.id, updatedAt: new Date() },
      })
      .returning();

    wsHub.broadcast('maintenance:updated', valueJson, { publicEvent: true });
    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: valueJson.enabled ? 'MAINTENANCE_ENABLED' : 'MAINTENANCE_DISABLED',
      entityType: 'SYSTEM',
      entityId: 'maintenance_mode',
      metadataJson: valueJson,
      ipAddress: req.ip ?? '',
    });
    res.json({ maintenanceMode: saved.valueJson });
  });

  router.post('/sysadmin/jobs/:name/run', ...onlySysAdmin, async (req: AuthRequest, res) => {
    const jobName = String(req.params.name || '').trim();
    const now = new Date();
    let details: Record<string, unknown> = {};

    if (jobName === 'expire-driver-offers') {
      const sweep = await sweepExpiredOffersAndCascade();
      details = {
        executedAt: now.toISOString(),
        action: 'Expired stale driver dispatch offers & cascaded next candidates',
        ...sweep,
      };
    } else if (jobName === 'cleanup-expired-sessions') {
      const removed = await db.delete(sessions).where(lt(sessions.expiresAt, now)).returning({ id: sessions.id });
      details = { executedAt: now.toISOString(), removedSessions: removed.length };
    } else {
      res.status(404).json({ error: 'Unknown job name' });
      return;
    }

    const [updated] = await db
      .insert(scheduledJobs)
      .values({ jobName, lastRunAt: now, status: 'SUCCESS', detailsJson: details })
      .onConflictDoUpdate({
        target: scheduledJobs.jobName,
        set: { lastRunAt: now, status: 'SUCCESS', detailsJson: details },
      })
      .returning();

    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: 'SCHEDULED_JOB_EXECUTED',
      entityType: 'JOB',
      entityId: jobName,
      metadataJson: details,
      ipAddress: req.ip ?? '',
    });
    res.json({ job: updated });
  });

  router.post('/sysadmin/backups/create', ...onlySysAdmin, async (req: AuthRequest, res) => {
    const [allZones, allMerchants, allStores, allCategories, allProducts, allCoupons, allSettings, allOrders, allTickets] =
      await Promise.all([
        db.select().from(deliveryZones),
        db.select().from(merchants),
        db.select().from(stores),
        db.select().from(categories),
        db.select().from(products),
        db.select().from(coupons),
        db.select().from(platformSettings),
        db.select().from(orders).orderBy(desc(orders.createdAt)).limit(500),
        db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)).limit(200),
      ]);

    const snapshot = {
      exportedAt: new Date().toISOString(),
      schemaVersion: 'mawasil-v2-enterprise',
      data: {
        deliveryZones: allZones,
        merchants: allMerchants,
        stores: allStores,
        categories: allCategories,
        products: allProducts,
        coupons: allCoupons,
        platformSettings: allSettings,
        orders: allOrders,
        supportTickets: allTickets,
      },
    };

    const rawJson = JSON.stringify(snapshot);
    const checksum = crypto.createHash('sha256').update(rawJson).digest('hex');
    const summaryJson = {
      zones: allZones.length,
      merchants: allMerchants.length,
      stores: allStores.length,
      products: allProducts.length,
      orders: allOrders.length,
      sizeBytes: Buffer.byteLength(rawJson, 'utf8'),
    };

    const [backupRow] = await db
      .insert(systemBackups)
      .values({
        createdByUserId: req.authUser!.id,
        summaryJson,
        checksum,
      })
      .returning();

    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: 'SYSTEM_BACKUP_CREATED',
      entityType: 'BACKUP',
      entityId: String(backupRow.id),
      metadataJson: { checksum, ...summaryJson },
      ipAddress: req.ip ?? '',
    });

    res.status(201).json({ backup: backupRow, snapshot });
  });

  router.post('/sysadmin/backups/verify', ...onlySysAdmin, async (req, res) => {
    const body = req.body as { snapshot?: unknown; expectedChecksum?: string };
    if (!body.snapshot || typeof body.snapshot !== 'object') {
      res.status(400).json({ error: 'Backup snapshot object is required' });
      return;
    }
    const serialized = JSON.stringify(body.snapshot);
    const computedChecksum = crypto.createHash('sha256').update(serialized).digest('hex');
    let matches = true;
    if (typeof body.expectedChecksum === 'string' && body.expectedChecksum.trim()) {
      const a = Buffer.from(computedChecksum, 'utf8');
      const b = Buffer.from(body.expectedChecksum.trim().toLowerCase(), 'utf8');
      matches = a.length === b.length && crypto.timingSafeEqual(a, b);
    }
    res.json({
      valid: matches,
      computedChecksum,
      sizeBytes: Buffer.byteLength(serialized, 'utf8'),
    });
  });

  const saveAppVersions = async (req: AuthRequest, res: express.Response) => {
    const rawBody = req.body;
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      res.status(400).json({ error: 'App versions payload must be a JSON object', errorAr: 'بيانات الإصدارات غير صالحة' });
      return;
    }
    const body = rawBody as Record<string, unknown>;
    const [saved] = await db
      .insert(platformSettings)
      .values({
        key: 'app_versions',
        valueJson: body,
        updatedByUserId: req.authUser!.id,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { valueJson: body, updatedByUserId: req.authUser!.id, updatedAt: new Date() },
      })
      .returning();

    await db.insert(auditLogs).values({
      actorUserId: req.authUser!.id,
      action: 'APP_VERSIONS_UPDATED',
      entityType: 'SYSTEM',
      entityId: 'app_versions',
      metadataJson: body,
      ipAddress: req.ip ?? '',
    });
    res.json({ appVersions: saved.valueJson });
  };

  router.post('/sysadmin/versions', ...onlySysAdmin, saveAppVersions);
  router.put('/sysadmin/versions', ...onlySysAdmin, saveAppVersions);
}
