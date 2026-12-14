import type { Request, Response, NextFunction } from 'express';

const requestCounts = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxRequests = 180, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const existing = requestCounts.get(key);

    if (!existing || existing.resetAt < now) {
      requestCounts.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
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
