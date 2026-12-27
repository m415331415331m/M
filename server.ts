import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiRouter } from './src/server/routes.ts';
import { createCompressionMiddleware } from './src/server/compression.ts';
import { ensurePerformanceIndexes } from './src/db/index.ts';
import { rateLimit } from './src/server/rateLimit.ts';
import { wsHub } from './src/server/wsHub.ts';
import { sweepExpiredOffersAndCascade, sweepOrderDelayAlarms } from './src/server/dispatchService.ts';
import {
  ensureNotificationSchema,
  processPendingNotificationOutbox,
  sweepSmartDelayAlerts,
} from './src/server/notificationEngine.ts';
import { ensureUploadsSchema } from './src/server/routesUploadsAndAuthExtra.ts';
import { runAutomaticPlatformIntegritySweep } from './src/server/catalogIntegrityService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  await ensureNotificationSchema().catch((err) => {
    console.warn('Notification schema ensure deferred:', err?.message || err);
  });
  await ensureUploadsSchema().catch((err) => {
    console.warn('Uploads schema ensure deferred:', err?.message || err);
  });
  await ensurePerformanceIndexes().catch((err) => {
    console.warn('Performance indexes ensure deferred:', err?.message || err);
  });
  await runAutomaticPlatformIntegritySweep({ reason: 'SERVER_STARTUP_SWEEP' }).catch((err) => {
    console.warn('Platform auto-integrity sweep deferred:', err?.message || err);
  });

  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
  app.use(createCompressionMiddleware(1024));
  app.use('/api', (req, res, next) => {
    const isDocumentPreviewPath =
      req.path.startsWith('/uploads/') || /^\/documents\/\d+\/content$/.test(req.path);
    res.setHeader('X-Frame-Options', isDocumentPreviewPath ? 'SAMEORIGIN' : 'DENY');
    if (!isDocumentPreviewPath) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('Surrogate-Control', 'no-store');
    }
    const origin = req.headers.origin;
    const isAllowed =
      !origin ||
      origin.startsWith('http://localhost:') ||
      origin.startsWith('http://127.0.0.1:') ||
      origin === 'capacitor://localhost' ||
      origin.startsWith('file://') ||
      /^https:\/\/[a-z0-9-]+\.(run\.app|ai\.studio)$/i.test(origin) ||
      /^https:\/\/ais-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(origin);

    if (origin && isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, Idempotency-Key, X-Idempotency-Key',
      );
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));
  const loginLimiter = rateLimit(120, 60_000, 'auth-login');
  const authWriteLimiter = rateLimit(40, 60_000, 'auth-write');
  app.use('/api/auth/login', loginLimiter);
  app.use('/api/auth/biometric/login', loginLimiter);
  app.use('/api/auth/register', authWriteLimiter);
  app.use('/api/auth/forgot-password', authWriteLimiter);
  app.use('/api/auth/biometric/reset-password', authWriteLimiter);
  app.use('/api', rateLimit(900, 60_000, 'api'), createApiRouter());

  // Global Express JSON error handler (prevents HTML stack traces or hung responses on malformed JSON / unexpected errors)
  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({
        error: 'Invalid JSON request body',
        errorAr: 'تنسيق البيانات المرسلة (JSON) غير صالح.',
      });
      return;
    }
    if (err?.code === '23505' || err?.cause?.code === '23505') {
      res.status(409).json({
        error: 'Record already exists',
        errorAr: 'هذا السجل موجود مسبقاً.',
      });
      return;
    }
    if (err?.code === '23503' || err?.cause?.code === '23503') {
      res.status(409).json({
        error: 'Record is referenced by existing data and cannot be deleted',
        errorAr: 'هذا السجل مرتبط ببيانات أخرى ولا يمكن حذفه حالياً.',
      });
      return;
    }
    console.error('[WESAL API Error]', err?.message || err);
    res.status(500).json({
      error: 'Internal server error',
      errorAr: 'حدث خطأ داخلي في الخادم، يرجى المحاولة لاحقاً.',
    });
  });

  wsHub.attach(server);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: process.env.DISABLE_HMR !== 'true' },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    // Hashed Vite bundles are immutable and safe to cache long-term
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        maxAge: '1y',
        immutable: true,
        fallthrough: true,
      }),
      (_req, res) => {
        res.status(404).end();
      },
    );
    app.use(
      express.static(distPath, {
        index: false,
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      }),
    );
    app.use((req, res, next) => {
      if (
        req.path.startsWith('/api/') ||
        req.path.startsWith('/ws') ||
        /\.(js|mjs|css|map|png|jpg|jpeg|webp|gif|svg|ico|woff2?|ttf|eot|json|webmanifest|txt|xml)$/i.test(
          req.path,
        )
      ) {
        res.status(404).end();
        return;
      }
      next();
    });
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`WESAL central server listening on http://0.0.0.0:${port}`);
  });

  const dispatchSweepTimer = setInterval(() => {
    void sweepExpiredOffersAndCascade().catch(() => {});
    void sweepOrderDelayAlarms().catch(() => {});
  }, 15_000);
  dispatchSweepTimer.unref?.();

  const notificationSweepTimer = setInterval(() => {
    void sweepSmartDelayAlerts().catch(() => {});
    void processPendingNotificationOutbox().catch(() => {});
  }, 60_000);
  notificationSweepTimer.unref?.();

  const integritySweepTimer = setInterval(() => {
    void runAutomaticPlatformIntegritySweep({ reason: 'SCHEDULED_AUTO_SWEEP' }).catch(() => {});
  }, 300_000);
  integritySweepTimer.unref?.();
}

process.on('unhandledRejection', (reason) => {
  console.error('[WESAL Unhandled Rejection]', reason);
});

startServer().catch((err) => {
  console.error('Failed to start WESAL server:', err);
  process.exit(1);
});
