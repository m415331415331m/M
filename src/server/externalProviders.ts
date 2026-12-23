import net from 'node:net';
import tls from 'node:tls';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { pushTokens } from '../db/schema.ts';

export function isSmsConfigured(): boolean {
  return Boolean(process.env['SMS_API_KEY']?.trim());
}

export function isSmtpConfigured(): boolean {
  return Boolean(process.env['SMTP_HOST']?.trim());
}

export function isFcmConfigured(): boolean {
  return Boolean(process.env['FCM_SERVER_KEY']?.trim());
}

export function isApnsConfigured(): boolean {
  return Boolean(
    process.env['APNS_KEY_ID']?.trim() &&
      process.env['APNS_TEAM_ID']?.trim() &&
      process.env['APNS_PRIVATE_KEY']?.trim(),
  );
}

export function isWebPushConfigured(): boolean {
  return Boolean(
    process.env['WEBPUSH_VAPID_PUBLIC_KEY']?.trim() &&
      process.env['WEBPUSH_VAPID_PRIVATE_KEY']?.trim(),
  );
}

export async function dispatchSmsOtp(params: {
  phone: string;
  code: string;
  brandName?: string;
}): Promise<{ configured: boolean; sent: boolean; provider: string; error?: string }> {
  const apiKey = process.env['SMS_API_KEY']?.trim();
  if (!apiKey) {
    return { configured: false, sent: false, provider: 'none' };
  }

  const brand = params.brandName || 'WESAL';
  const message = `${brand}: رمز التحقق الخاص بك هو ${params.code} (صالح لمدة 10 دقائق).`;
  const twilioSid = process.env['TWILIO_ACCOUNT_SID']?.trim();
  const gatewayUrl = process.env['SMS_GATEWAY_URL']?.trim();
  const senderId = process.env['SMS_SENDER_ID']?.trim() || brand;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    if (twilioSid) {
      const form = new URLSearchParams({
        To: params.phone,
        From: senderId,
        Body: message,
      });
      const auth = Buffer.from(`${twilioSid}:${apiKey}`).toString('base64');
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: controller.signal,
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        return { configured: true, sent: false, provider: 'twilio', error: `Twilio HTTP ${res.status}: ${txt.slice(0, 160)}` };
      }
      return { configured: true, sent: true, provider: 'twilio' };
    }

    if (gatewayUrl && /^https:\/\//i.test(gatewayUrl)) {
      const res = await fetch(gatewayUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: params.phone,
          senderId,
          message,
          code: params.code,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        return { configured: true, sent: false, provider: 'https-gateway', error: `Gateway HTTP ${res.status}: ${txt.slice(0, 160)}` };
      }
      return { configured: true, sent: true, provider: 'https-gateway' };
    }

    return {
      configured: true,
      sent: false,
      provider: 'incomplete',
      error: 'SMS_API_KEY is set without TWILIO_ACCOUNT_SID or HTTPS SMS_GATEWAY_URL',
    };
  } catch (err) {
    return { configured: true, sent: false, provider: 'error', error: (err as Error).message };
  } finally {
    clearTimeout(timer);
  }
}

function readSmtpReply(socket: net.Socket | tls.TLSSocket): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/).filter((l) => l.length > 0);
      const last = lines[lines.length - 1];
      if (last && /^\d{3}\s/.test(last)) {
        cleanup();
        resolve(buffer);
      }
    };
    const onErr = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onErr);
    };
    socket.on('data', onData);
    socket.on('error', onErr);
  });
}

async function smtpCmd(socket: net.Socket | tls.TLSSocket, command: string, expectedPrefix: string): Promise<string> {
  socket.write(`${command}\r\n`);
  const reply = await readSmtpReply(socket);
  if (!reply.trimStart().startsWith(expectedPrefix)) {
    throw new Error(`SMTP error on command "${command.split(' ')[0]}": ${reply.trim()}`);
  }
  return reply;
}

export async function dispatchSmtpEmail(params: {
  to: string;
  subject: string;
  text: string;
  from?: string;
}): Promise<{ configured: boolean; sent: boolean; error?: string }> {
  const host = process.env['SMTP_HOST']?.trim();
  if (!host) {
    return { configured: false, sent: false };
  }

  const port = Number(process.env['SMTP_PORT'] || 587);
  const user = process.env['SMTP_USER']?.trim() || '';
  const pass = process.env['SMTP_PASS']?.trim() || '';
  const fromAddr = (params.from || process.env['SMTP_FROM'] || user || `no-reply@${host}`).trim();
  const useImplicitTls = port === 465;

  let socket: net.Socket | tls.TLSSocket | null = null;
  try {
    socket = await new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
      const s = useImplicitTls
        ? tls.connect({ host, port, servername: host }, () => resolve(s))
        : net.createConnection({ host, port }, () => resolve(s));
      s.setTimeout(8000, () => reject(new Error('SMTP connection timeout')));
      s.once('error', reject);
    });

    const greeting = await readSmtpReply(socket);
    if (!greeting.trimStart().startsWith('220')) {
      throw new Error(`Unexpected SMTP greeting: ${greeting.trim()}`);
    }

    const ehloReply = await smtpCmd(socket, 'EHLO wesal.local', '250');
    if (!useImplicitTls && /STARTTLS/i.test(ehloReply)) {
      await smtpCmd(socket, 'STARTTLS', '220');
      socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const upgraded = tls.connect({ socket: socket as net.Socket, servername: host }, () => resolve(upgraded));
        upgraded.setTimeout(8000, () => reject(new Error('SMTP STARTTLS timeout')));
        upgraded.once('error', reject);
      });
      await smtpCmd(socket, 'EHLO wesal.local', '250');
    }

    if (user && pass) {
      await smtpCmd(socket, 'AUTH LOGIN', '334');
      await smtpCmd(socket, Buffer.from(user, 'utf8').toString('base64'), '334');
      await smtpCmd(socket, Buffer.from(pass, 'utf8').toString('base64'), '235');
    }

    await smtpCmd(socket, `MAIL FROM:<${fromAddr}>`, '250');
    await smtpCmd(socket, `RCPT TO:<${params.to}>`, '250');
    await smtpCmd(socket, 'DATA', '354');

    const safeSubject = params.subject.replace(/[\r\n]+/g, ' ').trim();
    const bodyLines = params.text
      .replace(/\r?\n/g, '\r\n')
      .split('\r\n')
      .map((line) => (line.startsWith('.') ? `.${line}` : line))
      .join('\r\n');
    const mimeMessage = [
      `From: WESAL <${fromAddr}>`,
      `To: <${params.to}>`,
      `Subject: =?UTF-8?B?${Buffer.from(safeSubject, 'utf8').toString('base64')}?=`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      bodyLines,
      '.',
    ].join('\r\n');

    await smtpCmd(socket, mimeMessage, '250');
    socket.write('QUIT\r\n');
    socket.end();
    return { configured: true, sent: true };
  } catch (err) {
    socket?.destroy();
    return { configured: true, sent: false, error: (err as Error).message };
  }
}

export interface FcmPushDispatchDetail {
  configured: boolean;
  attemptedCount: number;
  sentCount: number;
  invalidTokens: string[];
  transientFailure: boolean;
  httpStatus?: number;
  error?: string;
}

export async function dispatchFcmPushDetailed(params: {
  userIds: number[];
  title: string;
  body: string;
  data?: Record<string, string | number | boolean>;
}): Promise<FcmPushDispatchDetail> {
  const fcmKey = process.env['FCM_SERVER_KEY']?.trim();
  const cleanIds = Array.from(new Set(params.userIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (!fcmKey || cleanIds.length === 0) {
    return {
      configured: Boolean(fcmKey),
      attemptedCount: 0,
      sentCount: 0,
      invalidTokens: [],
      transientFailure: false,
      error: fcmKey ? undefined : 'FCM_SERVER_KEY_NOT_CONFIGURED',
    };
  }

  try {
    const tokenRows = await db
      .select({ token: pushTokens.token })
      .from(pushTokens)
      .where(and(inArray(pushTokens.userId, cleanIds), eq(pushTokens.isActive, true)));

    const registrationIds = Array.from(new Set(tokenRows.map((r) => r.token.trim()).filter(Boolean)));
    if (registrationIds.length === 0) {
      return {
        configured: true,
        attemptedCount: 0,
        sentCount: 0,
        invalidTokens: [],
        transientFailure: false,
        error: 'NO_ACTIVE_TOKENS',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch('https://fcm.googleapis.com/fcm/send', {
        method: 'POST',
        headers: {
          Authorization: `key=${fcmKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          registration_ids: registrationIds,
          priority: 'high',
          notification: {
            title: params.title,
            body: params.body,
          },
          data: params.data ?? {},
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return {
          configured: true,
          attemptedCount: registrationIds.length,
          sentCount: 0,
          invalidTokens: [],
          transientFailure: res.status >= 500 || res.status === 429,
          httpStatus: res.status,
          error: `FCM HTTP ${res.status}: ${text.slice(0, 160)}`,
        };
      }

      const json = (await res.json().catch(() => ({}))) as {
        results?: Array<{ message_id?: string; error?: string }>;
      };
      const results = Array.isArray(json.results) ? json.results : [];
      const invalidTokens: string[] = [];
      let sentCount = 0;

      if (results.length > 0) {
        results.forEach((item, idx) => {
          const tok = registrationIds[idx];
          if (item.message_id) {
            sentCount += 1;
          } else if (
            item.error &&
            ['NotRegistered', 'InvalidRegistration', 'MismatchSenderId'].includes(item.error) &&
            tok
          ) {
            invalidTokens.push(tok);
          }
        });
      } else {
        sentCount = registrationIds.length;
      }

      if (invalidTokens.length > 0) {
        await db
          .update(pushTokens)
          .set({ isActive: false, lastError: 'FCM_TOKEN_INVALID_OR_UNREGISTERED', updatedAt: new Date() })
          .where(inArray(pushTokens.token, invalidTokens))
          .catch(() => {});
      }

      return {
        configured: true,
        attemptedCount: registrationIds.length,
        sentCount,
        invalidTokens,
        transientFailure: sentCount === 0 && invalidTokens.length === 0,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return {
      configured: true,
      attemptedCount: 0,
      sentCount: 0,
      invalidTokens: [],
      transientFailure: true,
      error: (err as Error).message,
    };
  }
}

export async function dispatchFcmPushToUsers(params: {
  userIds: number[];
  title: string;
  body: string;
  data?: Record<string, string | number | boolean>;
}): Promise<{ configured: boolean; sentCount: number }> {
  const detail = await dispatchFcmPushDetailed(params);
  return { configured: detail.configured, sentCount: detail.sentCount };
}
