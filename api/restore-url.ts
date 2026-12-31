/**
 * Recupera la ruta original cuando Vercel reescribe hacia /api.
 */
import type { IncomingMessage } from "node:http";

export function restoreApiUrl(req: IncomingMessage) {
  const raw = req.url || "/";
  const url = new URL(raw, "http://localhost");
  const page = url.searchParams.get("__page");
  if (page) {
    url.searchParams.delete("__page");
    const clean = page.replace(/^\/+/, "");
    const search = url.searchParams.toString();
    req.url = search ? `/${clean}?${search}` : `/${clean}`;
    return;
  }
  const mapped = url.searchParams.get("__path");
  if (!mapped) return;
  url.searchParams.delete("__path");
  const clean = mapped.replace(/^\/+/, "");
  const path = clean === "health" || clean.startsWith("webhooks/")
    ? `/${clean}`
    : `/api/${clean}`;
  const search = url.searchParams.toString();
  req.url = search ? `${path}?${search}` : path;
}
