import crypto from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { and, eq, inArray } from 'drizzle-orm';
import { WebSocketServer, WebSocket } from 'ws';
import { db } from '../db/index.ts';
import { drivers, merchants, orders, stores, storeStaff } from '../db/schema.ts';
import { resolveAuthUserFromToken } from '../middleware/auth.ts';
import { extractCookieFromHeader } from './authTokens.ts';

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
    | 'notification:created'
    | 'notification:read'
    | 'notification:preferences_updated'
    | 'catalog:updated'
    | 'kyc:updated'
    | 'maintenance:updated'
    | 'settlement:requested'
    | 'settlement:updated'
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
  driverId?: number | null;
  customerId?: number | null;
  publicEvent?: boolean;
}

interface WsClientContext {
  userId: number;
  roleCode: string;
  storeIds: number[];
  driverId: number | null;
  isAlive: boolean;
}

export type CallSignalHandler = (
  sender: { userId: number; roleCode: string },
  frame: Record<string, unknown>,
) => Promise<void> | void;

class WsHub {
  private wss: WebSocketServer | null = null;
  private clients = new Map<WebSocket, WsClientContext>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private seqCounter = 0;
  private callSignalHandler: CallSignalHandler | null = null;

  setCallSignalHandler(handler: CallSignalHandler): void {
    this.callSignalHandler = handler;
  }

  attach(server: HttpServer): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server, path: '/ws' });

    if (!this.heartbeatTimer) {
      this.heartbeatTimer = setInterval(() => {
        for (const [client, ctx] of this.clients.entries()) {
          if (!ctx.isAlive) {
            this.clients.delete(client);
            client.terminate();
            continue;
          }
          ctx.isAlive = false;
          if (client.readyState === WebSocket.OPEN) {
            client.ping();
          }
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

        if (!token) {
          socket.close(4001, 'Unauthorized: authentication required');
          return;
        }

        const resolved = await resolveAuthUserFromToken(token);
        if (!resolved) {
          socket.close(4001, 'Unauthorized: invalid or revoked session');
          return;
        }

        const storeIds: number[] = [];
        let driverId: number | null = null;

        if (resolved.user.roleCode === 'MERCHANT' || resolved.user.roleCode === 'MERCHANT_STAFF') {
          const ownedMerchants = await db
            .select({ id: merchants.id })
            .from(merchants)
            .where(eq(merchants.ownerUserId, resolved.user.id));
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
            .where(and(eq(storeStaff.userId, resolved.user.id), eq(storeStaff.isActive, true)));
          for (const sr of staffRows) {
            if (!storeIds.includes(sr.storeId)) storeIds.push(sr.storeId);
          }
        } else if (resolved.user.roleCode === 'DRIVER') {
          const [drv] = await db
            .select({ id: drivers.id })
            .from(drivers)
            .where(eq(drivers.userId, resolved.user.id))
            .limit(1);
          driverId = drv?.id ?? null;
        }

        const ctx: WsClientContext = {
          userId: resolved.user.id,
          roleCode: resolved.user.roleCode,
          storeIds,
          driverId,
          isAlive: true,
        };
        this.clients.set(socket, ctx);

        socket.on('pong', () => {
          const entry = this.clients.get(socket);
          if (entry) entry.isAlive = true;
        });

        socket.on('message', (raw) => {
          try {
            const parsed = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
            const entry = this.clients.get(socket);
            if (entry) entry.isAlive = true;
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
          this.clients.delete(socket);
        });

        socket.on('error', (err) => {
          this.clients.delete(socket);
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
    if (!this.wss) return false;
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
    for (const [client, ctx] of this.clients.entries()) {
      if (client.readyState === WebSocket.OPEN && ctx.userId === targetUserId) {
        client.send(serialized);
        delivered = true;
      }
    }
    return delivered;
  }

  getPresenceSummary(): {
    totalSockets: number;
    uniqueUsers: number;
    customers: number;
    merchants: number;
    drivers: number;
    admins: number;
    connectedUserIds: number[];
    connectedDriverIds: number[];
    connectedStoreIds: number[];
  } {
    const userIds = new Set<number>();
    const customerIds = new Set<number>();
    const merchantUserIds = new Set<number>();
    const driverIds = new Set<number>();
    const driverUserIds = new Set<number>();
    const adminUserIds = new Set<number>();
    const storeIds = new Set<number>();

    for (const [socket, ctx] of this.clients.entries()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      userIds.add(ctx.userId);
      if (ctx.roleCode === 'CUSTOMER') customerIds.add(ctx.userId);
      else if (ctx.roleCode === 'MERCHANT' || ctx.roleCode === 'MERCHANT_STAFF') {
        merchantUserIds.add(ctx.userId);
        for (const sid of ctx.storeIds) storeIds.add(sid);
      } else if (ctx.roleCode === 'DRIVER') {
        driverUserIds.add(ctx.userId);
        if (ctx.driverId) driverIds.add(ctx.driverId);
      } else if (ctx.roleCode === 'ADMIN' || ctx.roleCode === 'SUPER_ADMIN') {
        adminUserIds.add(ctx.userId);
      }
    }

    return {
      totalSockets: this.clients.size,
      uniqueUsers: userIds.size,
      customers: customerIds.size,
      merchants: merchantUserIds.size,
      drivers: driverUserIds.size,
      admins: adminUserIds.size,
      connectedUserIds: Array.from(userIds),
      connectedDriverIds: Array.from(driverIds),
      connectedStoreIds: Array.from(storeIds),
    };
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

    const payloadStoreId = scope?.storeId ?? (typeof payload.storeId === 'number' ? payload.storeId : null);
    const payloadDriverId = scope?.driverId ?? (typeof payload.driverId === 'number' ? payload.driverId : null);
    const targetUserIds = new Set(scope?.userIds ?? []);
    const isPublic = Boolean(scope?.publicEvent) || event === 'catalog:updated' || event === 'maintenance:updated';

    for (const [client, ctx] of this.clients.entries()) {
      if (client.readyState !== WebSocket.OPEN) continue;

      const isAdmin = ctx.roleCode === 'ADMIN' || ctx.roleCode === 'SUPER_ADMIN';
      const matchesUser = targetUserIds.has(ctx.userId);
      const matchesStore = payloadStoreId !== null && ctx.storeIds.includes(payloadStoreId);
      const matchesDriver = payloadDriverId !== null && ctx.driverId === payloadDriverId;

      if (isPublic || isAdmin || matchesUser || matchesStore || matchesDriver) {
        client.send(serialized);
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

    // Resolve customer userIds & storeIds linked to active deliveries for this driver
    const userIds: number[] = [];
    const storeId = activeOrderRows[0]?.storeId ?? null;
    if (activeOrderRows.length > 0) {
      const custIds = activeOrderRows.map((o) => o.customerId);
      const { customers } = await import('../db/schema.ts');
      const custRows = await db
        .select({ userId: customers.userId })
        .from(customers)
        .where(inArray(customers.id, custIds));
      for (const c of custRows) {
        if (c.userId) userIds.push(c.userId);
      }
    }

    this.broadcast('driver:location_updated', payload, {
      driverId,
      storeId,
      userIds,
    });
  }
}

export const wsHub = new WsHub();
