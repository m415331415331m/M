import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { after, describe, it } from 'node:test';
import zlib from 'node:zlib';
import express from 'express';
import { createCompressionMiddleware } from './compression.ts';
import {
  dispatchFcmPushToUsers,
  dispatchSmsOtp,
  dispatchSmtpEmail,
  isFcmConfigured,
  isSmsConfigured,
  isSmtpConfigured,
} from './externalProviders.ts';

function requestHttp(
  baseUrl: string,
  path: string,
  headers: Record<string, string> = {},
  method = 'GET',
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const req = http.request(
      url,
      { method, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('HTTP Compression Middleware (Brotli & Gzip)', () => {
  const app = express();
  app.use(createCompressionMiddleware(1024));

  const largePayload = {
    ok: true,
    items: Array.from({ length: 40 }, (_, i) => ({
      id: i + 1,
      name: `متجر وِصَال التجريبي رقم ${i + 1}`,
      city: 'صنعاء',
    })),
  };

  app.get('/large-json', (_req, res) => {
    res.json(largePayload);
  });

  app.get('/small-json', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/binary-jpg', (_req, res) => {
    res.setHeader('Content-Type', 'image/jpeg');
    res.send(Buffer.alloc(2048, 0xff));
  });

  app.get('/sse', (_req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.write(`data: ${'x'.repeat(1500)}\n\n`);
    res.end();
  });

  let server: http.Server;
  let baseUrl = '';

  it('compresses large JSON with Brotli when Accept-Encoding includes br', async () => {
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as net.AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const rawRes = await requestHttp(baseUrl, '/large-json');
    assert.equal(rawRes.status, 200);
    assert.equal(rawRes.headers['content-encoding'], undefined);

    const brRes = await requestHttp(baseUrl, '/large-json', { 'Accept-Encoding': 'gzip, deflate, br' });
    assert.equal(brRes.status, 200);
    assert.equal(brRes.headers['content-encoding'], 'br');
    assert.match(String(brRes.headers['vary'] || ''), /Accept-Encoding/i);
    assert.ok(brRes.body.length < rawRes.body.length, `Expected br (${brRes.body.length}) < raw (${rawRes.body.length})`);
    const decoded = JSON.parse(zlib.brotliDecompressSync(brRes.body).toString('utf8'));
    assert.equal(decoded.items.length, 40);
  });

  it('compresses large JSON with Gzip when Accept-Encoding includes gzip only', async () => {
    const rawRes = await requestHttp(baseUrl, '/large-json');
    const gzRes = await requestHttp(baseUrl, '/large-json', { 'Accept-Encoding': 'gzip' });
    assert.equal(gzRes.status, 200);
    assert.equal(gzRes.headers['content-encoding'], 'gzip');
    assert.ok(gzRes.body.length < rawRes.body.length, `Expected gzip (${gzRes.body.length}) < raw (${rawRes.body.length})`);
    const decoded = JSON.parse(zlib.gunzipSync(gzRes.body).toString('utf8'));
    assert.equal(decoded.ok, true);
  });

  it('skips compression for payloads below threshold, binary images, SSE streams, and HEAD', async () => {
    const smallRes = await requestHttp(baseUrl, '/small-json', { 'Accept-Encoding': 'br, gzip' });
    assert.equal(smallRes.headers['content-encoding'], undefined);

    const jpgRes = await requestHttp(baseUrl, '/binary-jpg', { 'Accept-Encoding': 'br, gzip' });
    assert.equal(jpgRes.headers['content-encoding'], undefined);
    assert.equal(jpgRes.body.length, 2048);

    const sseRes = await requestHttp(baseUrl, '/sse', { 'Accept-Encoding': 'br, gzip' });
    assert.equal(sseRes.headers['content-encoding'], undefined);

    const headRes = await requestHttp(baseUrl, '/large-json', { 'Accept-Encoding': 'br, gzip' }, 'HEAD');
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers['content-encoding'], undefined);
  });

  it('streams large (>512KB) express.static JS files under Brotli and Gzip without deadlocking', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wesal-static-comp-'));
    const bigJs = `export const payload = ${JSON.stringify('A'.repeat(520_000))};\n`;
    const filePath = path.join(tmpDir, 'bundle.js');
    fs.writeFileSync(filePath, bigJs, 'utf8');

    const staticApp = express();
    staticApp.use(createCompressionMiddleware(1024));
    staticApp.use(express.static(tmpDir));

    const staticServer = await new Promise<http.Server>((resolve) => {
      const s = staticApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = staticServer.address() as net.AddressInfo;
    const sUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const brRes = await requestHttp(sUrl, '/bundle.js', { 'Accept-Encoding': 'br' });
      assert.equal(brRes.status, 200);
      assert.equal(brRes.headers['content-encoding'], 'br');
      assert.equal(zlib.brotliDecompressSync(brRes.body).toString('utf8'), bigJs);

      const gzRes = await requestHttp(sUrl, '/bundle.js', { 'Accept-Encoding': 'gzip' });
      assert.equal(gzRes.status, 200);
      assert.equal(gzRes.headers['content-encoding'], 'gzip');
      assert.equal(zlib.gunzipSync(gzRes.body).toString('utf8'), bigJs);

      const rawRes = await requestHttp(sUrl, '/bundle.js');
      assert.equal(rawRes.status, 200);
      assert.equal(rawRes.headers['content-encoding'], undefined);
      assert.equal(rawRes.body.toString('utf8'), bigJs);
    } finally {
      await new Promise<void>((resolve) => staticServer.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('External Providers Integration & Guardrails', () => {
  it('returns configured: false cleanly when optional external keys are absent', async () => {
    const prevSms = process.env['SMS_API_KEY'];
    const prevSmtp = process.env['SMTP_HOST'];
    const prevFcm = process.env['FCM_SERVER_KEY'];
    delete process.env['SMS_API_KEY'];
    delete process.env['SMTP_HOST'];
    delete process.env['FCM_SERVER_KEY'];

    try {
      assert.equal(isSmsConfigured(), false);
      assert.equal(isSmtpConfigured(), false);
      assert.equal(isFcmConfigured(), false);

      const smsRes = await dispatchSmsOtp({ phone: '+967771540727', code: '123456' });
      assert.deepEqual(smsRes, { configured: false, sent: false, provider: 'none' });

      const smtpRes = await dispatchSmtpEmail({
        to: 'user@example.com',
        subject: 'Test',
        text: 'Hello',
      });
      assert.deepEqual(smtpRes, { configured: false, sent: false });

      const fcmRes = await dispatchFcmPushToUsers({
        userIds: [1],
        title: 'Test',
        body: 'Body',
      });
      assert.deepEqual(fcmRes, { configured: false, sentCount: 0 });
    } finally {
      if (prevSms !== undefined) process.env['SMS_API_KEY'] = prevSms;
      if (prevSmtp !== undefined) process.env['SMTP_HOST'] = prevSmtp;
      if (prevFcm !== undefined) process.env['FCM_SERVER_KEY'] = prevFcm;
    }
  });

  it('delivers email through a real SMTP protocol socket session with AUTH LOGIN', async () => {
    const commands: string[] = [];
    let dataPayload = '';
    const smtpServer = net.createServer((socket) => {
      let inData = false;
      socket.write('220 wesal.test ESMTP\r\n');
      socket.on('data', (buf) => {
        const text = buf.toString('utf8');
        if (inData) {
          dataPayload += text;
          if (dataPayload.includes('\r\n.\r\n') || dataPayload.endsWith('.\r\n')) {
            inData = false;
            socket.write('250 2.0.0 OK queued\r\n');
          }
          return;
        }
        const line = text.trim();
        commands.push(line);
        if (line.startsWith('EHLO')) {
          socket.write('250-wesal.test\r\n250 AUTH LOGIN\r\n');
        } else if (line === 'AUTH LOGIN') {
          socket.write('334 VXNlcm5hbWU6\r\n');
        } else if (line === Buffer.from('mailer@wesal.test').toString('base64')) {
          socket.write('334 UGFzc3dvcmQ6\r\n');
        } else if (line === Buffer.from('secret-pass').toString('base64')) {
          socket.write('235 2.7.0 Authentication successful\r\n');
        } else if (line.startsWith('MAIL FROM:') || line.startsWith('RCPT TO:')) {
          socket.write('250 2.1.0 Ok\r\n');
        } else if (line === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (line === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        }
      });
    });

    await new Promise<void>((resolve) => smtpServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (smtpServer.address() as net.AddressInfo).port;

    const prevHost = process.env['SMTP_HOST'];
    const prevPort = process.env['SMTP_PORT'];
    const prevUser = process.env['SMTP_USER'];
    const prevPass = process.env['SMTP_PASS'];

    process.env['SMTP_HOST'] = '127.0.0.1';
    process.env['SMTP_PORT'] = String(port);
    process.env['SMTP_USER'] = 'mailer@wesal.test';
    process.env['SMTP_PASS'] = 'secret-pass';

    try {
      const result = await dispatchSmtpEmail({
        to: 'customer@wesal.test',
        subject: 'استعادة كلمة المرور — وِصَال',
        text: 'رمز الاستعادة المؤقت: 889900',
      });
      assert.equal(result.configured, true);
      assert.equal(result.sent, true);
      assert.ok(commands.some((c) => c.startsWith('MAIL FROM:<mailer@wesal.test>')));
      assert.ok(commands.some((c) => c.startsWith('RCPT TO:<customer@wesal.test>')));
      assert.ok(dataPayload.includes('889900'));
    } finally {
      if (prevHost !== undefined) process.env['SMTP_HOST'] = prevHost;
      else delete process.env['SMTP_HOST'];
      if (prevPort !== undefined) process.env['SMTP_PORT'] = prevPort;
      else delete process.env['SMTP_PORT'];
      if (prevUser !== undefined) process.env['SMTP_USER'] = prevUser;
      else delete process.env['SMTP_USER'];
      if (prevPass !== undefined) process.env['SMTP_PASS'] = prevPass;
      else delete process.env['SMTP_PASS'];
      await new Promise<void>((resolve) => smtpServer.close(() => resolve()));
    }
  });
});
