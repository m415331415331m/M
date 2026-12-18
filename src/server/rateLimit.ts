import type { Request, Response, NextFunction } from 'express';

const MAX_KEYS = 10_000;
const requestCounts = new Map<string, { count: number; resetAt: number }>();

function pruneExpired(now: number): void {
  for (const [k, entry] of requestCounts) {
    if (entry.resetAt <= now) {
      requestCounts.delete(k);
    }
  }
  if (requestCounts.size > MAX_KEYS) {
    const overflow = requestCounts.size - MAX_KEYS;
    let removed = 0;
    for (const k of requestCounts.keys()) {
      requestCounts.delete(k);
      removed += 1;
      if (removed >= overflow) break;
    }
  }
}

export function rateLimit(maxRequests = 180, windowMs = 60_000, namespace = 'default') {
  let ops = 0;
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    ops += 1;
    if (ops % 250 === 0 || requestCounts.size >= MAX_KEYS) {
      pruneExpired(now);
    }

    const key = `${namespace}:${req.ip || 'unknown'}`;
    const existing = requestCounts.get(key);

    if (!existing || existing.resetAt <= now) {
      requestCounts.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please slow down.',
        errorAr: 'تم تجاوز الحد المسموح للطلبات، يرجى المحاولة بعد قليل.',
      });
      return;
    }

    existing.count += 1;
    next();
  };
}
