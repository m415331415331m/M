import crypto from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { and, eq, inArray } from 'drizzle-orm';
import { WebSocketServer, WebSocket } from 'ws';
import { db } from '../db/index.ts';
import { customers, drivers, merchants, orders, stores, storeStaff } from '../db/schema.ts';
import { resolveAuthUserFromToken } from '../middleware/auth.ts';
import { extractCookieFromHeader } from './authTokens.ts';
import { canWsClientReceiveEvent } from '../core/verificationWorkflow.ts';
import {
  buildPresenceSummary,
  type LivePresenceSummary,
  type RawSocketPresenceEntry,
} from '../core/livePresence.ts';

export interface WsBroadcastEvent {
  event:
    | 'order:created'
    | 'order:status_changed'
    | 'order:milestone'
    | 'order:reassigned'
    | 'order:message_created'
    | 'order:delay_alert'
    | 'order:delay_alarm'
    | 'driver:offer_created'
    | 'driver:offer_expired'
    | 'driver:location_updated'
    | 'courier:location_updated'
    | 'dispatch:mode_changed'
    | 'dispatch:needs_attention'
    | 'dispatch:offer_slow_warning'
    | 'notification:created'
    | 'notification:read'
    | 'notification:preferences_updated'
    | 'catalog:updated'
    | 'kyc:updated'
    | 'maintenance:updated'
    | 'settlement:requested'
    | 'settlement:updated'
    | 'wallet:updated'
    | 'compensation:updated'
    | 'user:registered'
    | 'user:logged_in'
    | 'user:updated'
    | 'presence:updated'
    | 'session:revoked'
    | 'ticket:created'
    | 'call:invite'
    | 'call:accept'
    | 'call:reject'
    | 'call:offer'
    | 'call:answer'
    | 'call:ice'
    | 'call:end'
    | 'call:busy'
    | 'call:toggle_media';
  eventId: string;
  seq: number;
  timestamp: string;
  payload: Record<string, unknown>;
}

export interface WsAudienceScope {
  userIds?: number[];
  storeId?: number | null;
  storeIds?: number[];
  driverId?: number | null;
  customerId?: number | null;
  publicEvent?: boolean;
}

interface WsClientContext {
  userId: number;
  fullName: string;
  email: string;
  phone: string;
  roleCode: string;
  storeIds: number[];
  driverId: number | null;
  portal: string;
  connectedAt: string;
  isAlive: boolean;
}

export type CallSignalHandler = (
  sender: { userId: number; roleCode: string },
  frame: Record<string, unknown>,
) => Promise<void> | void;

function inferWsPortal(rawPortal: string | undefined, userAgent: string | undefined): string {
  const explicit = String(rawPortal || '').trim();
  if (explicit) return explicit.slice(0, 64);
  const ua = String(userAgent || '').toLowerCase();
  if (ua.includes('electron')) return 'desktop';
  if (ua.includes('expo') || ua.includes('okhttp') || ua.includes('cfnetwork') || ua.includes('reactnative')) {
    return 'mobile-app';
  }
  return 'web';
}

class WsHub {
  private wss: WebSocketServer | null = null;
  private clients = new Map<WebSocket, WsClientContext>();
  private lastSeenByUser = new Map<number, string>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private presenceTimer: ReturnType<typeof setTimeout> | null = null;
  private seqCounter = 0;
  private callSignalHandler: CallSignalHandler | null = null;

  setCallSignalHandler(handler: CallSignalHandler): void {
    this.callSignalHandler = handler;
  }

  recordUserActivity(userId: number): void {
    if (Number.isInteger(userId) && userId > 0) {
      this.lastSeenByUser.set(userId, new Date().toISOString());
    }
  }

  getLastSeenAt(userId: number): string | null {
    return this.lastSeenByUser.get(userId) ?? null;
  }

  schedulePresenceBroadcast(): void {
    if (!this.wss) return;
    if (this.presenceTimer) return;
    this.presenceTimer = setTimeout(() => {
      this.presenceTimer = null;
      this.broadcast('presence:updated', { livePresence: this.getPresenceSummary() }, {});
    }, 120);
    this.presenceTimer.unref?.();
  }

  attach(server: HttpServer): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server, path: '/ws' });

    if (!this.heartbeatTimer) {
      this.heartbeatTimer = setInterval(() => {
        let removedAuthenticated = false;
        for (const [client, ctx] of this.clients.entries()) {
          if (!ctx.isAlive) {
            this.clients.delete(client);
            if (ctx.userId > 0) {
              this.recordUserActivity(ctx.userId);
              removedAuthenticated = true;
            }
            client.terminate();
            continue;
          }
          ctx.isAlive = false;
          if (client.readyState === WebSocket.OPEN) {
            client.ping();
          }
        }
        if (removedAuthenticated) {
          this.schedulePresenceBroadcast();
        }
      }, 15_000);
      this.heartbeatTimer.unref?.();
    }

    this.wss.on('connection', async (socket, req: IncomingMessage) => {
      try {
        const rawUrl = req.url || '/ws';
        const url = new URL(rawUrl, 'http://localhost');
        const queryToken = url.searchParams.get('token')?.trim();
        const authHeader = req.headers.authorization;
        const bearerToken =
          authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : null;
        const cookieToken = extractCookieFromHeader(req.headers.cookie);
        const token = bearerToken || queryToken || cookieToken;

        let userId = 0;
        let fullName = '';
        let email = '';
        let phone = '';
        let roleCode = 'GUEST';
        const storeIds: number[] = [];
        let driverId: number | null = null;
        const portal = inferWsPortal(url.searchParams.get('portal') ?? undefined, req.headers['user-agent']);

        if (token) {
          const resolved = await resolveAuthUserFromToken(token);
          if (!resolved) {
            socket.close(4001, 'Unauthorized: invalid or revoked session');
            return;
          }
          userId = resolved.user.id;
          fullName = resolved.user.fullName;
          email = resolved.user.email;
          phone = resolved.user.phone ?? '';
          roleCode = resolved.user.roleCode;

          if (roleCode === 'MERCHANT' || roleCode === 'MERCHANT_STAFF') {
            const ownedMerchants = await db
              .select({ id: merchants.id })
              .from(merchants)
              .where(eq(merchants.ownerUserId, userId));
            if (ownedMerchants.length > 0) {
              const ownedStores = await db
                .select({ id: stores.id })
                .from(stores)
                .where(inArray(stores.merchantId, ownedMerchants.map((m) => m.id)));
              for (const s of ownedStores) storeIds.push(s.id);
            }
            const staffRows = await db
              .select({ storeId: storeStaff.storeId })
              .from(storeStaff)
              .where(and(eq(storeStaff.userId, userId), eq(storeStaff.isActive, true)));
            for (const sr of staffRows) {
              if (!storeIds.includes(sr.storeId)) storeIds.push(sr.storeId);
            }
          } else if (roleCode === 'DRIVER') {
            const [drv] = await db
              .select({ id: drivers.id })
              .from(drivers)
              .where(eq(drivers.userId, userId))
              .limit(1);
            driverId = drv?.id ?? null;
          }
        }

        const ctx: WsClientContext = {
          userId,
          fullName,
          email,
          phone,
          roleCode,
          storeIds,
          driverId,
          portal,
          connectedAt: new Date().toISOString(),
          isAlive: true,
        };
        this.clients.set(socket, ctx);
        if (userId > 0) {
          this.recordUserActivity(userId);
          this.schedulePresenceBroadcast();
        }

        socket.on('pong', () => {
          const entry = this.clients.get(socket);
          if (entry) entry.isAlive = true;
        });

        socket.on('message', (raw) => {
          try {
            const parsed = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
            const entry = this.clients.get(socket);
            if (entry) {
              entry.isAlive = true;
              if (entry.userId > 0) this.recordUserActivity(entry.userId);
            }
            const msgType = typeof parsed.type === 'string' ? parsed.type : '';
            if (msgType === 'ping' && socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ event: 'pong', seq: this.seqCounter, timestamp: new Date().toISOString() }));
            } else if (msgType === 'resync' && socket.readyState === WebSocket.OPEN) {
              socket.send(
                JSON.stringify({
                  event: 'resync:ack',
                  seq: this.seqCounter,
                  timestamp: new Date().toISOString(),
                }),
              );
            } else if (msgType === 'call:signal' && entry && this.callSignalHandler) {
              void Promise.resolve(this.callSignalHandler({ userId: entry.userId, roleCode: entry.roleCode }, parsed)).catch(() => {});
            }
          } catch {
            // Ignore malformed client control frames
          }
        });

        socket.send(
          JSON.stringify({
            event: 'connected',
            seq: this.seqCounter,
            timestamp: new Date().toISOString(),
            userId: ctx.userId,
            roleCode: ctx.roleCode,
          }),
        );

        socket.on('close', () => {
          const prev = this.clients.get(socket);
          this.clients.delete(socket);
          if (prev && prev.userId > 0) {
            this.recordUserActivity(prev.userId);
            this.schedulePresenceBroadcast();
          }
        });

        socket.on('error', (err) => {
          const prev = this.clients.get(socket);
          this.clients.delete(socket);
          if (prev && prev.userId > 0) {
            this.recordUserActivity(prev.userId);
            this.schedulePresenceBroadcast();
          }
          console.error('WebSocket client error:', err);
        });
      } catch (err) {
        console.error('WebSocket auth handshake error:', err);
        socket.close(4001, 'Unauthorized');
      }
    });
  }

  getConnectedCount(): number {
    return this.clients.size;
  }

  isUserConnected(userId: number): boolean {
    for (const [socket, ctx] of this.clients.entries()) {
      if (socket.readyState === WebSocket.OPEN && ctx.userId === userId) {
        return true;
      }
    }
    return false;
  }

  sendToUser(targetUserId: number, event: WsBroadcastEvent['event'], payload: Record<string, unknown>): boolean {
    if (!this.wss || !Number.isInteger(targetUserId) || targetUserId <= 0) return false;
    this.seqCounter += 1;
    const message: WsBroadcastEvent = {
      event,
      eventId: `${event}-${this.seqCounter}-${crypto.randomUUID().slice(0, 8)}`,
      seq: this.seqCounter,
      timestamp: new Date().toISOString(),
      payload,
    };
    const serialized = JSON.stringify(message);
    let delivered = false;
    for (const [client, ctx] of Array.from(this.clients.entries())) {
      if (client.readyState === WebSocket.OPEN && ctx.userId === targetUserId) {
        try {
          client.send(serialized);
          delivered = true;
        } catch {
          this.clients.delete(client);
          try {
            client.terminate();
          } catch {
            // ignore terminate error
          }
        }
      }
    }
    return delivered;
  }

  disconnectUser(targetUserId: number, reason = 'Session revoked by administrator'): number {
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) return 0;
    this.seqCounter += 1;
    const message: WsBroadcastEvent = {
      event: 'session:revoked',
      eventId: `session:revoked-${this.seqCounter}-${crypto.randomUUID().slice(0, 8)}`,
      seq: this.seqCounter,
      timestamp: new Date().toISOString(),
      payload: { userId: targetUserId, reason },
    };
    const serialized = JSON.stringify(message);
    let disconnected = 0;
    for (const [socket, ctx] of Array.from(this.clients.entries())) {
      if (ctx.userId === targetUserId) {
        if (socket.readyState === WebSocket.OPEN) {
          try {
            socket.send(serialized);
          } catch {
            // ignore send error during forced disconnect
          }
        }
        this.clients.delete(socket);
        try {
          socket.close(4001, 'Session revoked');
        } catch {
          // ignore close error
        }
        disconnected += 1;
      }
    }
    this.recordUserActivity(targetUserId);
    if (disconnected > 0) {
      this.schedulePresenceBroadcast();
    }
    return disconnected;
  }

  getPresenceSummary(): LivePresenceSummary {
    const entries: RawSocketPresenceEntry[] = [];
    for (const [socket, ctx] of this.clients.entries()) {
      entries.push({
        userId: ctx.userId,
        fullName: ctx.fullName,
        email: ctx.email,
        phone: ctx.phone,
        roleCode: ctx.roleCode,
        driverId: ctx.driverId,
        storeIds: ctx.storeIds,
        portal: ctx.portal,
        connectedAt: ctx.connectedAt,
        isOpen: socket.readyState === WebSocket.OPEN,
      });
    }
    return buildPresenceSummary(entries);
  }

  getCurrentSeq(): number {
    return this.seqCounter;
  }

  broadcast(event: WsBroadcastEvent['event'], payload: Record<string, unknown>, scope?: WsAudienceScope): void {
    if (!this.wss) return;
    this.seqCounter += 1;
    const message: WsBroadcastEvent = {
      event,
      eventId: `${event}-${this.seqCounter}-${crypto.randomUUID().slice(0, 8)}`,
      seq: this.seqCounter,
      timestamp: new Date().toISOString(),
      payload,
    };
    const serialized = JSON.stringify(message);

    for (const [client, ctx] of Array.from(this.clients.entries())) {
      if (client.readyState !== WebSocket.OPEN) continue;
      if (canWsClientReceiveEvent(ctx, event, payload, scope)) {
        try {
          client.send(serialized);
        } catch {
          this.clients.delete(client);
          try {
            client.terminate();
          } catch {
            // ignore terminate error
          }
        }
      }
    }
  }

  async broadcastDriverLocation(driverId: number, payload: Record<string, unknown>): Promise<void> {
    const activeOrderRows = await db
      .select({ customerId: orders.customerId, storeId: orders.storeId })
      .from(orders)
      .where(
        and(
          eq(orders.driverId, driverId),
          inArray(orders.status, ['COURIER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY']),
        ),
      );

    // Resolve all customer userIds & storeIds linked to active deliveries for this driver
    const userIds: number[] = [];
    const storeIds = Array.from(
      new Set(
        activeOrderRows
          .map((o) => o.storeId)
          .filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0),
      ),
    );
    if (activeOrderRows.length > 0) {
      const custIds = Array.from(
        new Set(
          activeOrderRows
            .map((o) => o.customerId)
            .filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0),
        ),
      );
      if (custIds.length > 0) {
        const custRows = await db
          .select({ userId: customers.userId })
          .from(customers)
          .where(inArray(customers.id, custIds));
        for (const c of custRows) {
          if (c.userId) userIds.push(c.userId);
        }
      }
    }

    this.broadcast('driver:location_updated', payload, {
      driverId,
      storeId: storeIds[0] ?? null,
      storeIds,
      userIds,
    });
  }
}

export const wsHub = new WsHub();
