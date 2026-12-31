/**
 * Rutas que no leen ni escriben SQLite. No deben tomar el lock global de Blob.
 */
const STATIC_PATHS = new Set([
  "/",
  "/cliente",
  "/chispa",
  "/comercio",
  "/stellar.js",
  "/cliente.js",
  "/chispa.js",
  "/comercio.js",
  "/verificar.js",
  "/pagar.js",
  "/panel.js",
  "/i18n.js",
  "/styles.css",
  "/logo.svg",
]);

export function needsPersistedDb(method: string, pathname: string): boolean {
  if (method !== "GET" && method !== "HEAD") return true;
  if (pathname === "/health" || pathname === "/webhooks/whatsapp") return false;
  if (STATIC_PATHS.has(pathname)) return false;
  if (/^\/pagar\/[^/]+$/.test(pathname) || /^\/verificar\/[^/]+$/.test(pathname)) return false;
  return true;
}
