/**
 * Servidor local de la demo. Sirve la pantalla y el simulador bancario.
 * Las escrituras piden un token. HOST público exige CHISPAZO_WRITE_TOKEN.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { configureWriteAuth, crossSiteBlocked, writeAuthorized } from "./auth.js";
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

function injectWriteToken(html: string, token: string): string {
  const tag = `<meta name="chispazo-write-token" content="${token}" />`;
  return html.includes("</head>") ? html.replace("</head>", `  ${tag}\n</head>`) : `${tag}${html}`;
}

export async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  pageToken: string | null,
) {
  const path = new URL(req.url || "/", "http://localhost").pathname;

  if (req.method === "GET") {
    if (path === "/") {
      let html = await readFile(join(PUBLIC_DIR, "index.html"), "utf8");
      if (pageToken) html = injectWriteToken(html, pageToken);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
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
  if (crossSiteBlocked(req.headers)) {
    return json(res, 403, { error: "cross_site_forbidden" });
  }
  if (!writeAuthorized(req.headers.authorization)) {
    return json(res, 401, { error: "unauthorized" });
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

export function startServer() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  openDb();

  const port = Number(process.env.PORT || 4177);
  const host = process.env.HOST || "127.0.0.1";
  const auth = configureWriteAuth(host);
  const pageToken = auth.injectIntoPage ? auth.token : null;
  createServer((req, res) => {
    handle(req, res, pageToken).catch(() => json(res, 500, { error: "internal_error" }));
  }).listen(port, host, () => {
    console.log(`Chispazo × Stellar en http://${host}:${port}`);
  });
}

const entry = process.argv[1] ? resolve(process.argv[1]) : "";
if (entry === fileURLToPath(import.meta.url)) startServer();
