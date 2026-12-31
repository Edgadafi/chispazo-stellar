/**
 * Recupera la ruta original cuando Vercel reescribe /api/* hacia /api.
 */
import type { IncomingMessage } from "node:http";

export function restoreApiUrl(req: IncomingMessage) {
  const raw = req.url || "/";
  const url = new URL(raw, "http://localhost");
  const mapped = url.searchParams.get("__path");
  if (!mapped) return;
  url.searchParams.delete("__path");
  const clean = mapped.replace(/^\/+/, "");
  const path = clean === "health" || clean.startsWith("webhooks/") || clean.startsWith("pagar/") || clean.startsWith("verificar/")
    ? `/${clean}`
    : `/api/${clean}`;
  const search = url.searchParams.toString();
  req.url = search ? `${path}?${search}` : path;
}
