import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const TRANSIENT_PG_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'EPIPE', '57P01', '08006', '08003', '08001']);

export function isTransientPgError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  if (TRANSIENT_PG_CODES.has(code)) return true;
  const msg = typeof e.message === 'string' ? e.message : '';
  return (
    msg.includes('Connection terminated unexpectedly') ||
    msg.includes('terminating connection due to administrator command') ||
    msg.includes('Client has encountered a connection error') ||
    msg.includes('Connection reset by peer')
  );
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    });

    global._postgresPool.on('error', (err) => {
      if (isTransientPgError(err)) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[db] Idle PostgreSQL client disconnected (${msg}); pool will reconnect on next query.`);
        return;
      }
      console.error('[db] Unexpected error on idle SQL pool client:', err instanceof Error ? err.message : err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

let ensureIndexesPromise: Promise<void> | null = null;

export async function ensurePerformanceIndexes(): Promise<void> {
  if (!ensureIndexesPromise) {
    ensureIndexesPromise = (async () => {
      const ddlStatements = [
        `CREATE INDEX IF NOT EXISTS merchants_owner_user_idx ON merchants (owner_user_id);`,
        `CREATE INDEX IF NOT EXISTS merchants_status_idx ON merchants (verification_status);`,
        `CREATE INDEX IF NOT EXISTS drivers_status_online_idx ON drivers (verification_status, is_online);`,
        `CREATE INDEX IF NOT EXISTS drivers_zone_idx ON drivers (zone_id);`,
        `CREATE INDEX IF NOT EXISTS documents_owner_user_idx ON documents (owner_user_id);`,
        `CREATE INDEX IF NOT EXISTS orders_created_idx ON orders (created_at DESC);`,
        `CREATE INDEX IF NOT EXISTS support_tickets_user_idx ON support_tickets (user_id);`,
        `CREATE INDEX IF NOT EXISTS support_tickets_order_idx ON support_tickets (order_id);`,
      ];
      for (const stmt of ddlStatements) {
        await db.execute(sql.raw(stmt)).catch((err) => {
          console.warn('[db] Index ensure skipped:', err instanceof Error ? err.message : String(err));
        });
      }
    })();
  }
  return ensureIndexesPromise;
}

