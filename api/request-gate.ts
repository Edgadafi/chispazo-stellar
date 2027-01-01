/**
 * Rechaza tráfico público antes del lock global cuando la respuesta no necesita SQLite.
 */
import type { IncomingMessage } from "node:http";
import { hostAllowed, writeAuthorized } from "../server/auth.js";
import { verifyWebhookSignature } from "../server/channels/whatsapp.js";
import { clientKey, markDurableReadTaken, publicLimits, takeDurableReadLimit, takeMemoryLimit } from "../server/limits.js";
import { redisPersistEnabled } from "../server/redis-persist.js";
import { durablePublicRead, needsPersistedDb, readsPersistedDb, requiresWriteAuth } from "./persist-route.js";

const MAX_WEBHOOK_BODY = 262_144;

export type PersistGate =
  | { action: "handle" }
  | { action: "persist" }
  | { action: "persist-read" }
  | { action: "reject"; status: number; error: string };

async function readBody(req: IncomingMessage, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > max) throw new Error("body_too_large");
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function publicPath(method: string, pathname: string): boolean {
  if (method === "GET") {
    return (
      pathname === "/api/cliente/mensajes" ||
      /^\/api\/pagar\/[^/]+(?:\/qr\.png)?$/.test(pathname) ||
      /^\/api\/verificar\/[^/]+(?:\.pdf)?$/.test(pathname)
    );
  }
  return (
    pathname === "/api/cliente/sesion" ||
    pathname === "/api/cliente/mensaje" ||
    /^\/api\/pagar\/[^/]+\/simular$/.test(pathname) ||
    pathname === "/webhooks/whatsapp"
  );
}

export async function gateBeforePersist(req: IncomingMessage): Promise<PersistGate> {
  if (!hostAllowed(req.headers.host)) return { action: "handle" };
  const url = new URL(req.url || "/", "http://localhost");
  const method = req.method || "GET";
  const path = url.pathname;
  if (!needsPersistedDb(method, path)) return { action: "handle" };
  if (requiresWriteAuth(method, path) && !writeAuthorized(req.headers.authorization)) {
    return { action: "handle" };
  }
  if (method === "POST" && path === "/webhooks/whatsapp") {
    try {
      const raw = await readBody(req, MAX_WEBHOOK_BODY);
      (req as IncomingMessage & { chispaRawBody?: Buffer }).chispaRawBody = raw;
      if (!verifyWebhookSignature(raw, req.headers["x-hub-signature-256"])) {
        return { action: "reject", status: 401, error: "invalid_signature" };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "webhook_failed";
      return { action: "reject", status: message === "body_too_large" ? 413 : 400, error: message };
    }
  }
  if (publicPath(method, path) && !takeMemoryLimit(`lock:${clientKey(req)}`, publicLimits().publicReadsPerIp)) {
    return { action: "reject", status: 429, error: "rate_limited" };
  }
  // Redis puede contar sin SQLite. El tope durable corre antes de GET/MGET de la base.
  if (durablePublicRead(method, path) && redisPersistEnabled()) {
    const allowed = await takeDurableReadLimit(`read:${clientKey(req)}`, publicLimits().publicReadsPerIp);
    if (!allowed) return { action: "reject", status: 429, error: "rate_limited" };
    markDurableReadTaken(req);
  }
  if (readsPersistedDb(method, path)) return { action: "persist-read" };
  return { action: "persist" };
}
