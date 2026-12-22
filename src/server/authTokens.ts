import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';

const scryptAsync = promisify(crypto.scrypt);
const fallbackSecret = crypto.randomBytes(32);
let runtimePersistedSecret: Buffer | null = null;

export function setRuntimeSigningSecret(hexOrRaw: string): void {
  const clean = hexOrRaw.trim();
  if (clean.length >= 16) {
    runtimePersistedSecret = crypto.createHash('sha256').update(clean).digest();
  }
}

function getSigningSecret(): Buffer {
  const configured = process.env['SESSION_SECRET']?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  if (runtimePersistedSecret) {
    return runtimePersistedSecret;
  }
  return fallbackSecret;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  try {
    if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, keyHex] = parts;
    if (!salt || !keyHex || keyHex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(keyHex)) return false;
    const expected = Buffer.from(keyHex, 'hex');
    const actual = (await scryptAsync(password, salt, expected.length || 64)) as Buffer;
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function hashOneTimeToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export interface SessionTokenPayload {
  userId: number;
  email: string;
  roleCode: string;
  jti: string;
  exp: number;
}

export function signSessionToken(
  payload: Omit<SessionTokenPayload, 'exp' | 'jti'> & { jti?: string },
  ttlSeconds = 7 * 86400,
): { token: string; jti: string; expiresAt: Date } {
  const jti = payload.jti || crypto.randomUUID();
  const expSec = Math.floor(Date.now() / 1000) + ttlSeconds;
  const fullPayload: SessionTokenPayload = {
    userId: payload.userId,
    email: payload.email,
    roleCode: payload.roleCode,
    jti,
    exp: expSec,
  };
  const body = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(body).digest('base64url');
  return {
    token: `${body}.${sig}`,
    jti,
    expiresAt: new Date(expSec * 1000),
  };
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!body || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed || typeof parsed.userId !== 'number' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export const SESSION_COOKIE_NAME = 'mawasil_session';

export function extractCookieFromHeader(rawCookie: string | undefined): string | null {
  if (!rawCookie) return null;
  const pairs = rawCookie.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const name = pair.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

export function extractCookieToken(req: Request): string | null {
  return extractCookieFromHeader(req.headers.cookie);
}

export function setSessionCookie(res: Response, token: string): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    `Max-Age=${7 * 86400}`,
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    'Max-Age=0',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export const PORTAL_ROLE_MISMATCH_RESPONSE = {
  errorCode: 'PORTAL_ROLE_MISMATCH',
  error: 'This account is not of the type authorized for this portal.',
  errorAr: 'هذا الحساب ليس من نفس النوع المخصص لهذه البوابة.',
} as const;

export function isExpectedPortalAllowed(expectedPortal: string | undefined, roleCode: string): boolean {
  if (!expectedPortal) return true;
  const normalizedRole = roleCode === 'COURIER' ? 'DRIVER' : roleCode;
  switch (expectedPortal) {
    case 'CUSTOMER_APP':
    case 'WEB':
      return normalizedRole === 'CUSTOMER';
    case 'DRIVER_APP':
    case 'DRIVER':
      return normalizedRole === 'DRIVER';
    case 'MOBILE':
      return normalizedRole === 'CUSTOMER' || normalizedRole === 'DRIVER';
    case 'MERCHANT':
      return normalizedRole === 'MERCHANT' || normalizedRole === 'MERCHANT_STAFF';
    case 'ADMIN':
      return normalizedRole === 'ADMIN' || normalizedRole === 'SUPER_ADMIN';
    case 'SYSADMIN':
      return normalizedRole === 'SUPER_ADMIN';
    case 'DESKTOP':
      return ['MERCHANT', 'MERCHANT_STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(normalizedRole);
    default:
      return false;
  }
}
