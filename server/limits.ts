/**
 * Topes de las rutas públicas del cliente.
 * Evitan que un visitante llene SQLite, el relayer o la cuota del modelo.
 * Los contadores viven en SQLite para que no se reinicien en cada instancia.
 */

import { openDb } from "./db.js";
import { redisPersistEnabled, takeRedisLimit } from "./redis-persist.js";

function envInt(name: string, fallback: number): number {
  const raw = Number(process.env[name] || "");
  if (Number.isInteger(raw) && raw > 0) return raw;
  return fallback;
}

export function publicLimits() {
  return {
    windowMs: envInt("CHISPAZO_RATE_WINDOW_MS", 10 * 60 * 1000),
    sessionsPerIp: envInt("CHISPAZO_SESSION_LIMIT", 20),
    maxSessionsPerClient: envInt("CHISPAZO_MAX_SESSIONS_PER_CLIENT", 20),
    messagesPerSession: envInt("CHISPAZO_MESSAGE_LIMIT", 40),
    checkoutsPerSession: envInt("CHISPAZO_CHECKOUT_LIMIT", 6),
    checkoutsPerClient: envInt("CHISPAZO_CHECKOUT_CLIENT_LIMIT", 8),
    checkoutsGlobal: envInt("CHISPAZO_CHECKOUT_GLOBAL_LIMIT", 30),
    paysPerCharge: envInt("CHISPAZO_PAY_LIMIT", 4),
    modelPerSession: envInt("CHISPAZO_AI_SESSION_LIMIT", 8),
    modelGlobal: envInt("CHISPAZO_AI_GLOBAL_LIMIT", 40),
    modelTimeoutMs: envInt("CHISPAZO_AI_TIMEOUT_MS", 4000),
    publicRelayerMax: envInt("CHISPAZO_PUBLIC_RELAYER_MAX", 2),
    publicReadsPerIp: envInt("CHISPAZO_PUBLIC_READ_LIMIT", 600),
    maxSessions: envInt("CHISPAZO_MAX_SESSIONS", 200),
    maxInbound: envInt("CHISPAZO_MAX_INBOUND", 5000),
    maxInboundPerSession: envInt("CHISPAZO_MAX_INBOUND_PER_SESSION", 200),
    maxInboundPerClient: envInt("CHISPAZO_MAX_INBOUND_PER_CLIENT", 800),
    maxOutboxPerSession: envInt("CHISPAZO_MAX_OUTBOX", 200),
    retentionMs: envInt("CHISPAZO_PUBLIC_RETENTION_MS", 24 * 60 * 60 * 1000),
  };
}

export function retentionCutoff(now = Date.now()): string {
  return new Date(now - publicLimits().retentionMs).toISOString();
}

/** Lecturas durables: Redis si está configurado; si no, SQLite. */
export async function takeDurableReadLimit(key: string, max: number, windowMs = publicLimits().windowMs): Promise<boolean> {
  if (redisPersistEnabled()) return takeRedisLimit(`chispa:rl:${key}`, max, windowMs);
  return takeLimit(key, max, windowMs);
}

const durableReadTaken = new WeakSet<object>();

/** El gate de Vercel ya cobró el tope durable. El manejador no debe cobrarlo otra vez. */
export function markDurableReadTaken(req: object): void {
  durableReadTaken.add(req);
}

export function durableReadAlreadyTaken(req: object): boolean {
  return durableReadTaken.has(req);
}

export function takeLimit(key: string, max: number, windowMs = publicLimits().windowMs): boolean {
  const conn = openDb();
  const now = Date.now();
  const current = conn.prepare("SELECT count, reset_at FROM rate_windows WHERE key = ?").get(key) as
    | { count: number; reset_at: number }
    | undefined;
  if (!current || current.reset_at <= now) {
    conn
      .prepare(
        `INSERT INTO rate_windows (key, count, reset_at) VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`,
      )
      .run(key, now + windowMs);
    return true;
  }
  if (current.count >= max) return false;
  conn.prepare("UPDATE rate_windows SET count = count + 1 WHERE key = ?").run(key);
  return true;
}

const memoryWindows = new Map<string, { count: number; resetAt: number }>();

export function takeMemoryLimit(key: string, max: number, windowMs = publicLimits().windowMs): boolean {
  const now = Date.now();
  const current = memoryWindows.get(key);
  if (!current || current.resetAt <= now) {
    memoryWindows.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (current.count >= max) return false;
  current.count += 1;
  return true;
}

export function resetLimits() {
  openDb().exec("DELETE FROM rate_windows");
  memoryWindows.clear();
}

function headerValue(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.split(",")[0]?.trim() || "";
}

export function clientKey(req: {
  socket?: { remoteAddress?: string | null };
  headers?: { [key: string]: string | string[] | undefined };
}): string {
  if (process.env.VERCEL) {
    const forwarded = headerValue(req.headers?.["x-forwarded-for"]) || headerValue(req.headers?.["x-real-ip"]);
    if (forwarded) return forwarded.replace(/^::ffff:/, "");
  }
  return (req.socket?.remoteAddress || "unknown").replace(/^::ffff:/, "");
}
