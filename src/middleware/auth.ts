import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { roles, users } from '../db/schema.ts';
import { extractCookieToken, verifySessionToken } from '../server/authTokens.ts';
import type { ActorRole } from '../core/orderEngine.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string | null;
  email: string;
  fullName: string;
  phone: string;
  roleId: number;
  roleCode: ActorRole;
  preferredLang: string;
  isActive: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
  authSource?: 'bearer' | 'cookie' | 'firebase';
}

function normalizeRoleCode(rawCode: string): ActorRole {
  if (rawCode === 'COURIER') return 'DRIVER';
  return rawCode as ActorRole;
}

async function findUserById(userId: number): Promise<AuthenticatedUser | null> {
  const rows = await db
    .select({
      id: users.id,
      uid: users.uid,
      email: users.email,
      fullName: users.fullName,
      phone: users.phone,
      roleId: users.roleId,
      roleCode: roles.code,
      preferredLang: users.preferredLang,
      isActive: users.isActive,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, userId))
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone ?? '',
    roleId: row.roleId,
    roleCode: normalizeRoleCode(row.roleCode),
    preferredLang: row.preferredLang,
    isActive: row.isActive,
  };
}

async function resolveAuthFromRequest(req: Request): Promise<{ user: AuthenticatedUser; source: 'bearer' | 'cookie' | 'firebase' } | null> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) return null;

    const session = verifySessionToken(token);
    if (session) {
      const user = await findUserById(session.userId);
      if (user && user.isActive) {
        return { user, source: 'bearer' };
      }
      return null;
    }

    try {
      const decoded = await adminAuth.verifyIdToken(token);
      if (!decoded.email) return null;
      const existing = await db
        .select({
          id: users.id,
          uid: users.uid,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          roleId: users.roleId,
          roleCode: roles.code,
          preferredLang: users.preferredLang,
          isActive: users.isActive,
        })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(eq(users.email, decoded.email.toLowerCase()))
        .limit(1);

      const row = existing[0];
      if (!row || !row.isActive) return null;
      return {
        user: {
          id: row.id,
          uid: row.uid,
          email: row.email,
          fullName: row.fullName,
          phone: row.phone ?? '',
          roleId: row.roleId,
          roleCode: normalizeRoleCode(row.roleCode),
          preferredLang: row.preferredLang,
          isActive: row.isActive,
        },
        source: 'firebase',
      };
    } catch {
      return null;
    }
  }

  const cookieToken = extractCookieToken(req);
  if (cookieToken) {
    const session = verifySessionToken(cookieToken);
    if (!session) return null;
    const user = await findUserById(session.userId);
    if (user && user.isActive) {
      return { user, source: 'cookie' };
    }
  }

  return null;
}

function isCookieMutationOriginSafe(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const resolved = await resolveAuthFromRequest(req);
  if (resolved) {
    req.authUser = resolved.user;
    req.authSource = resolved.source;
  }
  next();
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const resolved = await resolveAuthFromRequest(req);
  if (!resolved) {
    res.status(401).json({
      error: 'Unauthorized: Valid authentication required',
      errorAr: 'غير مصرح: يرجى تسجيل الدخول أولاً',
    });
    return;
  }

  if (resolved.source === 'cookie' && !isCookieMutationOriginSafe(req)) {
    res.status(403).json({
      error: 'Forbidden: Cross-site request blocked',
      errorAr: 'محظور: فشل التحقق من مصدر الطلب',
    });
    return;
  }

  req.authUser = resolved.user;
  req.authSource = resolved.source;
  next();
};

export const requireRole = (...allowedRoles: ActorRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({
        error: 'Unauthorized',
        errorAr: 'غير مصرح',
      });
      return;
    }

    if (!allowedRoles.includes(req.authUser.roleCode)) {
      res.status(403).json({
        error: `Forbidden: Role ${req.authUser.roleCode} cannot access this resource`,
        errorAr: 'محظور: صلاحيات حسابك لا تسمح بالوصول إلى هذا المورد',
      });
      return;
    }

    next();
  };
};
