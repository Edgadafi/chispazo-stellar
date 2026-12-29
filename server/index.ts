/**
 * Servidor local de la demo. Sirve la pantalla y el simulador bancario.
 * Escucha solo en loopback por defecto: el simulador no tiene autenticación.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "./db.js";
import {
  allocateReceivable,
  attachReceipt,
  getReceivable,
  issueReceivable,
  recordAgentSpend,
  simulateBankPayment,
} from "./flow.js";

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const MAX_BODY = 16_384;

const STATIC: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/stellar.js": ["stellar.js", "text/javascript; charset=utf-8"],
  "/logo.svg": ["logo.svg", "image/svg+xml"],
};

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) throw new Error("body_too_large");
  }
  try {
    const parsed = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    throw new Error("invalid_json");
  }
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const path = new URL(req.url || "/", "http://localhost").pathname;

  if (req.method === "GET") {
    const asset = STATIC[path];
    if (asset) {
      const file = await readFile(join(PUBLIC_DIR, asset[0]));
      res.writeHead(200, { "content-type": asset[1] });
      res.end(file);
      return;
    }
    if (path === "/health") return json(res, 200, { ok: true, service: "chispazo-stellar" });
    const one = path.match(/^\/api\/stellar\/receivables\/([^/]+)$/);
    if (one) {
      const row = getReceivable(decodeURIComponent(one[1]!));
      return row ? json(res, 200, row) : json(res, 404, { error: "not_found" });
    }
    return json(res, 404, { error: "not_found" });
  }

  if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") {
    return json(res, 403, { error: "cross_site_forbidden" });
  }

  try {
    const b = await readBody(req);
    if (path === "/api/stellar/receivables") {
      const row = await issueReceivable({
        merchantRef: String(b.merchant_ref || "local_demo"),
        amountCents: Number(b.amount_cents),
      });
      return json(res, 201, row);
    }
    if (path === "/api/stellar/simulate-pay") {
      return json(res, 200, await simulateBankPayment({
        receivableId: String(b.receivable_id || ""),
        paymentRef: String(b.payment_ref || ""),
        paidCents: Number(b.paid_cents),
      }));
    }
    if (path === "/api/stellar/allocate") {
      return json(res, 200, await allocateReceivable(String(b.receivable_id || "")));
    }
    if (path === "/api/stellar/receipt") {
      return json(res, 200, await attachReceipt({
        receivableId: String(b.receivable_id || ""),
        receiptPayload: String(b.receipt_payload || ""),
      }));
    }
    if (path === "/api/stellar/agent-spend") {
      return json(res, 201, await recordAgentSpend({
        spendRef: String(b.spend_ref || ""),
        payeeRef: String(b.payee_ref || ""),
        amountCents: Number(b.amount_cents),
      }));
    }
    return json(res, 404, { error: "not_found" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "stellar_failed";
    return json(res, message === "receivable_not_found" ? 404 : 409, { error: message });
  }
}

if (existsSync(".env")) process.loadEnvFile(".env");
openDb();

const port = Number(process.env.PORT || 4177);
const host = process.env.HOST || "127.0.0.1";
createServer((req, res) => {
  handle(req, res).catch(() => json(res, 500, { error: "internal_error" }));
}).listen(port, host, () => {
  console.log(`Chispazo × Stellar en http://${host}:${port}`);
});
