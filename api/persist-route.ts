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
  "/chispa-copy.js",
  "/comercio.js",
  "/verificar.js",
  "/pagar.js",
  "/panel.js",
  "/i18n.js",
  "/styles.css",
  "/logo.svg",
  "/logo-chrome.png",
  "/logo-chrome-light.png",
  "/logo-chrome-lockup.png",
  "/logo-chrome-lockup-light.png",
]);

const WRITE_GET = [
  /^\/api\/chispa\/(status|report)$/,
  /^\/api\/comercio\/(reporte|reporte\.csv|fiscal|mensajes)$/,
  /^\/api\/comercio\/recibos\/[^/]+\.pdf$/,
  /^\/api\/comercio\/facturas\/[^/]+$/,
  /^\/api\/stellar\/receivables\/[^/]+$/,
];

export function requiresWriteAuth(method: string, pathname: string): boolean {
  if (method === "GET") return WRITE_GET.some((pattern) => pattern.test(pathname));
  if (method !== "POST") return false;
  if (pathname === "/webhooks/whatsapp") return false;
  if (pathname === "/api/cliente/sesion" || pathname === "/api/cliente/mensaje") return false;
  if (/^\/api\/pagar\/[^/]+\/simular$/.test(pathname)) return false;
  return pathname.startsWith("/api/");
}

/** El chat se consulta en bucle: solo lee, sin lock ni escritura. */
export function readsPersistedDb(method: string, pathname: string): boolean {
  return method === "GET" && pathname === "/api/cliente/mensajes";
}

/** Lecturas públicas con tope durable. Con Redis, el tope corre antes de bajar SQLite. */
export function durablePublicRead(method: string, pathname: string): boolean {
  if (method !== "GET") return false;
  if (pathname === "/api/cliente/mensajes") return true;
  return /^\/api\/pagar\/[^/]+(?:\/qr\.png)?$/.test(pathname);
}

export function needsPersistedDb(method: string, pathname: string): boolean {
  if (method === "GET") {
    if (pathname === "/health" || pathname === "/webhooks/whatsapp") return false;
    if (STATIC_PATHS.has(pathname)) return false;
    if (/^\/pagar\/[^/]+$/.test(pathname) || /^\/verificar\/[^/]+$/.test(pathname)) return false;
    if (pathname === "/api/cliente/mensajes") return true;
    if (/^\/api\/pagar\/[^/]+(?:\/qr\.png)?$/.test(pathname)) return true;
    if (/^\/api\/verificar\/[^/]+(?:\.pdf)?$/.test(pathname)) return true;
    return requiresWriteAuth(method, pathname);
  }
  if (method !== "POST") return false;
  if (pathname === "/webhooks/whatsapp") return true;
  if (pathname === "/api/cliente/sesion" || pathname === "/api/cliente/mensaje") return true;
  if (/^\/api\/pagar\/[^/]+\/simular$/.test(pathname)) return true;
  return requiresWriteAuth(method, pathname);
}
