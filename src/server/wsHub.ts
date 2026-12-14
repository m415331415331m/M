import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

export interface WsBroadcastEvent {
  event:
    | 'order:created'
    | 'order:status_changed'
    | 'order:reassigned'
    | 'driver:offer_created'
    | 'driver:offer_expired'
    | 'driver:location_updated'
    | 'courier:location_updated'
    | 'notification:created'
    | 'catalog:updated';
  eventId: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

class WsHub {
  private wss: WebSocketServer | null = null;

  attach(server: HttpServer): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (socket) => {
      socket.send(
        JSON.stringify({
          event: 'connected',
          timestamp: new Date().toISOString(),
        }),
      );

      socket.on('error', (err) => {
        console.error('WebSocket client error:', err);
      });
    });
  }

  broadcast(event: WsBroadcastEvent['event'], payload: Record<string, unknown>): void {
    if (!this.wss) return;
    const message: WsBroadcastEvent = {
      event,
      eventId: `${event}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      payload,
    };
    const serialized = JSON.stringify(message);

    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }
}

export const wsHub = new WsHub();
