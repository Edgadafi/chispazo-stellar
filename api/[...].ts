/**
 * Catch-all de /api/* y de las rutas reescritas /health y /webhooks/whatsapp.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import handler from "./index.js";

function restoredUrl(req: IncomingMessage): string {
  const raw = req.url || "/";
  const url = new URL(raw, "http://localhost");
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "health") return `/health${url.search}`;
  if (parts[0] === "webhooks") return `/${parts.join("/")}${url.search}`;
  if (url.pathname.startsWith("/api/")) return `${url.pathname}${url.search}`;
  return `/api/${parts.join("/")}${url.search}`;
}

export default async function catchAll(req: IncomingMessage, res: ServerResponse) {
  req.url = restoredUrl(req);
  await handler(req, res);
}
