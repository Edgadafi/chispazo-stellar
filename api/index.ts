/**
 * Función de Vercel. Reusa el mismo manejador HTTP de la demo local.
 * La persistencia vive en Blob, no en el filesystem de la función.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { configureVercelAuth } from "../server/auth.js";
import { withPersistedDb } from "../server/blob-persist.js";
import { handle } from "../server/index.js";
import { holdHttpResponse } from "./hold-response.js";
import { needsPersistedDb } from "./persist-route.js";
import { restoreApiUrl } from "./restore-url.js";

let ready = false;

function boot() {
  if (ready) return;
  if (!process.env.CHISPAZO_DB_PATH?.trim()) {
    process.env.CHISPAZO_DB_PATH = "/tmp/chispazo-demo.sqlite";
  }
  configureVercelAuth();
  ready = true;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const held = holdHttpResponse(res);
  try {
    boot();
    restoreApiUrl(req);
    const url = new URL(req.url || "/", "http://localhost");
    if (needsPersistedDb(req.method || "GET", url.pathname)) {
      await withPersistedDb(() => handle(req, res));
    } else {
      await handle(req, res);
    }
    held.flush();
  } catch (err) {
    held.discard();
    const message = err instanceof Error ? err.message : "internal_error";
    if (!res.headersSent) {
      res.writeHead(message === "blob_unconfigured" ? 503 : 500, {
        "content-type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify({ error: message === "blob_unconfigured" ? "blob_unconfigured" : "internal_error" }));
    }
  }
}
