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
    | 'driver:offer_created'
    | 'driver:offer_expired'
    | 'driver:location_updated'
    | 'courier:location_updated'
    | 'notification:created'
    | 'catalog:updated'
    | 'kyc:updated'
    | 'maintenance:updated';
  eventId: string;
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
}

class WsHub {
  private wss: WebSocketServer | null = null;
  private clients = new Map<WebSocket, WsClientContext>();

  attach(server: HttpServer): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server, path: '/ws' });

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
        };
        this.clients.set(socket, ctx);

        socket.send(
          JSON.stringify({
            event: 'connected',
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

  broadcast(event: WsBroadcastEvent['event'], payload: Record<string, unknown>, scope?: WsAudienceScope): void {
    if (!this.wss) return;
    const message: WsBroadcastEvent = {
      event,
      eventId: `${event}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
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

    // Resolve customer userIds linked to active deliveries for this driver
    const userIds: number[] = [];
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
      userIds,
    });
  }
}

export const wsHub = new WsHub();
