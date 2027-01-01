/**
 * Servidor local de la demo. Sirve la pantalla, el bot de cobro y el simulador.
 * Las escrituras de /api/stellar piden un token. HOST público exige token y TLS.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  configureWriteAuth,
  crossSiteBlocked,
  hostAllowed,
  isLoopbackHost,
  loadTlsOptions,
  writeAuthorized,
} from "./auth.js";
import { parseLang, runWithLang } from "./lang.js";
import { openSimulatorSession, pollSimulator, postSimulatorMessage } from "./channels/simulator.js";
import { payChargeAndNotify } from "./channels/dispatch.js";
import {
  handleMerchantInbound,
  openMerchantPanelSession,
  pollMerchant,
} from "./channels/merchant.js";
import {
  allowedTestSender,
  parseWhatsAppPayload,
  verifyWebhookChallenge,
  verifyWebhookSignature,
  whatsappConfig,
} from "./channels/whatsapp.js";
import { handleInboundText } from "./channels/dispatch.js";
import { isMerchantSender } from "./bots/merchant.js";
import { confirmInvoice, previewInvoice, publicInvoice, readFiscalProfile, saveFiscalProfile } from "./cfdi.js";
import { getInvoice } from "./db.js";
import { openDb } from "./db.js";
import { ensureReceipt, receiptPdf, verifyReceipt } from "./receipts.js";
import { parsePeriod, salesCsv, salesReport } from "./reports.js";
import {
  allocateReceivable,
  attachReceipt,
  getReceivable,
  issueReceivable,
  recordAgentSpend,
  simulateBankPayment,
} from "./flow.js";
import { clientKey, durableReadAlreadyTaken, publicLimits, takeDurableReadLimit, takeLimit, takeMemoryLimit } from "./limits.js";
import { readPublicCharge } from "./orders.js";
import { qrPng } from "./qr.js";
import {
  accountingReport,
  agentStatus,
  approvePayment,
  grantAgentAllowance,
  payProposal,
  proposeRestock,
} from "./agent/chispa.js";

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "public");
const MAX_BODY = 16_384;
const MAX_WEBHOOK_BODY = 262_144;

const STATIC: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/cliente": ["cliente.html", "text/html; charset=utf-8"],
  "/chispa": ["chispa.html", "text/html; charset=utf-8"],
  "/comercio": ["comercio.html", "text/html; charset=utf-8"],
  "/stellar.js": ["stellar.js", "text/javascript; charset=utf-8"],
  "/cliente.js": ["cliente.js", "text/javascript; charset=utf-8"],
  "/chispa.js": ["chispa.js", "text/javascript; charset=utf-8"],
  "/chispa-copy.js": ["chispa-copy.js", "text/javascript; charset=utf-8"],
  "/comercio.js": ["comercio.js", "text/javascript; charset=utf-8"],
  "/verificar.js": ["verificar.js", "text/javascript; charset=utf-8"],
  "/pagar.js": ["pagar.js", "text/javascript; charset=utf-8"],
  "/panel.js": ["panel.js", "text/javascript; charset=utf-8"],
  "/i18n.js": ["i18n.js", "text/javascript; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/logo.svg": ["logo.svg", "image/svg+xml"],
  "/logo-chrome.png": ["logo-chrome.png", "image/png"],
  "/logo-chrome-light.png": ["logo-chrome-light.png", "image/png"],
  "/logo-chrome-lockup.png": ["logo-chrome-lockup.png", "image/png"],
  "/logo-chrome-lockup-light.png": ["logo-chrome-lockup-light.png", "image/png"],
};

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function text(res: ServerResponse, status: number, body: string, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "content-type": type });
  res.end(body);
}

async function readRaw(req: IncomingMessage, max = MAX_BODY): Promise<Buffer> {
  const cached = (req as IncomingMessage & { chispaRawBody?: Buffer }).chispaRawBody;
  if (cached) {
    if (cached.length > max) throw new Error("body_too_large");
    return cached;
  }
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

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readRaw(req);
  try {
    const parsed = JSON.parse(raw.toString("utf8") || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    throw new Error("invalid_json");
  }
}

function requestOrigin(req: IncomingMessage): string {
  const configured = process.env.CHISPAZO_PUBLIC_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  const host = Array.isArray(req.headers.host) ? req.headers.host[0] : req.headers.host;
  const forwarded = Array.isArray(req.headers["x-forwarded-proto"])
    ? req.headers["x-forwarded-proto"][0]
    : req.headers["x-forwarded-proto"];
  const proto = forwarded || (process.env.VERCEL || process.env.CHISPAZO_TLS_CERT ? "https" : "http");
  return `${proto}://${host || "127.0.0.1"}`;
}

async function publicReadAllowed(req: IncomingMessage, durable: boolean): Promise<boolean> {
  if (durable && durableReadAlreadyTaken(req)) return true;
  const key = `read:${clientKey(req)}`;
  const max = publicLimits().publicReadsPerIp;
  return durable ? takeDurableReadLimit(key, max) : takeMemoryLimit(key, max);
}

function payTokenFrom(url: URL, body?: Record<string, unknown>): string {
  const fromQuery = url.searchParams.get("t") || "";
  const fromBody = body && typeof body.t === "string" ? body.t : "";
  return (fromQuery || fromBody).trim();
}

async function serveStatic(res: ServerResponse, file: string, type: string) {
  const data = await readFile(join(PUBLIC_DIR, file));
  res.writeHead(200, { "content-type": type });
  res.end(data);
}

export async function handle(req: IncomingMessage, res: ServerResponse) {
  const lang = parseLang(req.headers["accept-language"], req.headers["x-chispa-lang"]);
  return runWithLang(lang, () => handleWithLang(req, res));
}

async function handleWithLang(req: IncomingMessage, res: ServerResponse) {
  if (!hostAllowed(req.headers.host)) {
    return json(res, 403, { error: "host_forbidden" });
  }

  const url = new URL(req.url || "/", "http://localhost");
  const path = url.pathname;

  if (req.method === "GET") {
    const asset = STATIC[path];
    if (asset) return serveStatic(res, asset[0], asset[1]);
    if (path === "/health") {
      if (!(await publicReadAllowed(req, false))) return json(res, 429, { error: "rate_limited" });
      return json(res, 200, {
        ok: true,
        service: "chispazo-stellar",
        whatsapp: whatsappConfig().mode,
      });
    }
    if (/^\/pagar\/[^/]+$/.test(path)) {
      if (!(await publicReadAllowed(req, false))) return json(res, 429, { error: "rate_limited" });
      return serveStatic(res, "pagar.html", "text/html; charset=utf-8");
    }
    if (/^\/verificar\/[^/]+$/.test(path)) {
      if (!(await publicReadAllowed(req, false))) return json(res, 429, { error: "rate_limited" });
      return serveStatic(res, "verificar.html", "text/html; charset=utf-8");
    }
    const verifyPdf = path.match(/^\/api\/verificar\/([^/]+)\.pdf$/);
    if (verifyPdf) {
      if (!takeLimit(`verify:${clientKey(req)}`, publicLimits().messagesPerSession)) {
        return json(res, 429, { error: "rate_limited" });
      }
      try {
        const receiptId = decodeURIComponent(verifyPdf[1]!);
        if (!/^rx_[0-9a-f]{12}$/.test(receiptId)) return json(res, 404, { error: "receipt_not_found" });
        const pdf = await receiptPdf(receiptId, requestOrigin(req));
        res.writeHead(200, {
          "content-type": "application/pdf",
          "content-disposition": `inline; filename="${receiptId}.pdf"`,
          "cache-control": "no-store",
        });
        res.end(pdf);
      } catch {
        return json(res, 404, { error: "receipt_not_found" });
      }
      return;
    }
    const verify = path.match(/^\/api\/verificar\/([^/]+)$/);
    if (verify) {
      if (!takeLimit(`verify:${clientKey(req)}`, publicLimits().messagesPerSession)) {
        return json(res, 429, { error: "rate_limited" });
      }
      const result = await verifyReceipt(decodeURIComponent(verify[1]!));
      return result.found ? json(res, 200, result) : json(res, 404, result);
    }
    const qr = path.match(/^\/api\/pagar\/([^/]+)\/qr\.png$/);
    if (qr) {
      if (!(await publicReadAllowed(req, true))) return json(res, 429, { error: "rate_limited" });
      try {
        const charge = readPublicCharge(decodeURIComponent(qr[1]!), payTokenFrom(url));
        const png = await qrPng(`${requestOrigin(req)}/pagar/${charge.receivable_id}?t=${payTokenFrom(url)}`);
        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
        res.end(png);
      } catch {
        return json(res, 404, { error: "charge_not_found" });
      }
      return;
    }
    const charge = path.match(/^\/api\/pagar\/([^/]+)$/);
    if (charge) {
      if (!(await publicReadAllowed(req, true))) return json(res, 429, { error: "rate_limited" });
      try {
        return json(res, 200, readPublicCharge(decodeURIComponent(charge[1]!), payTokenFrom(url)));
      } catch {
        return json(res, 404, { error: "charge_not_found" });
      }
    }
    if (path === "/api/cliente/mensajes") {
      if (!(await publicReadAllowed(req, true))) return json(res, 429, { error: "rate_limited" });
      try {
        const sessionId = url.searchParams.get("session_id") || "";
        const after = Number(url.searchParams.get("after") || "0");
        return json(res, 200, pollSimulator(sessionId, Number.isInteger(after) ? after : 0));
      } catch {
        return json(res, 404, { error: "session_not_found" });
      }
    }
    if (path === "/webhooks/whatsapp") {
      const challenge = verifyWebhookChallenge(url.searchParams);
      if (!challenge) return json(res, 403, { error: "webhook_verify_failed" });
      return text(res, 200, challenge);
    }
    if (path === "/api/chispa/status" || path === "/api/chispa/report") {
      if (!writeAuthorized(req.headers.authorization)) {
        return json(res, 401, { error: "unauthorized" });
      }
      if (path === "/api/chispa/status") return json(res, 200, await agentStatus());
      return json(res, 200, accountingReport());
    }
    if (
      path === "/api/comercio/reporte" ||
      path === "/api/comercio/reporte.csv" ||
      path === "/api/comercio/fiscal" ||
      path === "/api/comercio/mensajes"
    ) {
      if (!writeAuthorized(req.headers.authorization)) {
        return json(res, 401, { error: "unauthorized" });
      }
      try {
        if (path === "/api/comercio/fiscal") return json(res, 200, readFiscalProfile());
        if (path === "/api/comercio/mensajes") {
          const sessionId = url.searchParams.get("session_id") || "";
          const after = Number(url.searchParams.get("after") || "0");
          return json(res, 200, pollMerchant(sessionId, Number.isInteger(after) ? after : 0));
        }
        const period = parsePeriod(url.searchParams.get("from"), url.searchParams.get("to"));
        if (path === "/api/comercio/reporte.csv") {
          const csv = salesCsv(period);
          res.writeHead(200, {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": "attachment; filename=reporte-chispa.csv",
            "cache-control": "no-store",
          });
          res.end(csv);
          return;
        }
        return json(res, 200, salesReport(period));
      } catch (err) {
        const message = err instanceof Error ? err.message : "report_failed";
        return json(res, message === "session_not_found" ? 404 : 400, { error: message });
      }
    }
    const merchantPdf = path.match(/^\/api\/comercio\/recibos\/([^/]+)\.pdf$/);
    if (merchantPdf) {
      if (!writeAuthorized(req.headers.authorization)) {
        return json(res, 401, { error: "unauthorized" });
      }
      try {
        const receiptId = decodeURIComponent(merchantPdf[1]!);
        await ensureReceipt(receiptId);
        const pdf = await receiptPdf(receiptId, requestOrigin(req));
        res.writeHead(200, { "content-type": "application/pdf", "cache-control": "no-store" });
        res.end(pdf);
      } catch {
        return json(res, 404, { error: "receipt_not_found" });
      }
      return;
    }
    const invoiceGet = path.match(/^\/api\/comercio\/facturas\/([^/]+)$/);
    if (invoiceGet) {
      if (!writeAuthorized(req.headers.authorization)) {
        return json(res, 401, { error: "unauthorized" });
      }
      const invoice = getInvoice(decodeURIComponent(invoiceGet[1]!));
      if (!invoice) return json(res, 404, { error: "invoice_not_found" });
      return json(res, 200, { ...publicInvoice(invoice), xml: invoice.xml });
    }
    const one = path.match(/^\/api\/stellar\/receivables\/([^/]+)$/);
    if (one) {
      if (!writeAuthorized(req.headers.authorization)) {
        return json(res, 401, { error: "unauthorized" });
      }
      const row = getReceivable(decodeURIComponent(one[1]!));
      return row ? json(res, 200, row) : json(res, 404, { error: "not_found" });
    }
    return json(res, 404, { error: "not_found" });
  }

  if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });

  if (path === "/webhooks/whatsapp") {
    try {
      const raw = await readRaw(req, MAX_WEBHOOK_BODY);
      if (!verifyWebhookSignature(raw, req.headers["x-hub-signature-256"])) {
        return json(res, 401, { error: "invalid_signature" });
      }
      let parsed: unknown = {};
      try {
        parsed = JSON.parse(raw.toString("utf8") || "{}");
      } catch {
        return json(res, 400, { error: "invalid_json" });
      }
      const origin = requestOrigin(req);
      for (const message of parseWhatsAppPayload(parsed)) {
        if (isMerchantSender(message.from)) {
          await handleMerchantInbound({
            channel: "whatsapp",
            peerId: message.from,
            messageId: message.messageId,
            text: message.text,
            publicOrigin: origin,
          });
          continue;
        }
        if (!allowedTestSender(message.from)) continue;
        await handleInboundText({
          channel: "whatsapp",
          peerId: message.from,
          messageId: message.messageId,
          text: message.text,
          publicOrigin: origin,
        });
      }
      return json(res, 200, { ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "webhook_failed";
      const status =
        message === "body_too_large" ? 413
        : message === "rate_limited" || message === "relayer_busy" ? 429
        : 400;
      return json(res, status, { error: message });
    }
  }

  if (crossSiteBlocked(req.headers)) {
    return json(res, 403, { error: "cross_site_forbidden" });
  }

  const publicPay = path.match(/^\/api\/pagar\/([^/]+)\/simular$/);
  if (publicPay) {
    try {
      const body = await readBody(req);
      const charge = await payChargeAndNotify(decodeURIComponent(publicPay[1]!), payTokenFrom(url, body));
      return json(res, 200, charge);
    } catch (err) {
      const message = err instanceof Error ? err.message : "pay_failed";
      const status =
        message === "charge_not_found" ? 404
        : message === "charge_expired" ? 410
        : message === "rate_limited" || message === "relayer_busy" ? 429
        : 409;
      return json(res, status, { error: message });
    }
  }

  if (path === "/api/cliente/sesion" || path === "/api/cliente/mensaje") {
    try {
      const body = await readBody(req);
      if (path === "/api/cliente/sesion") {
        const existing = typeof body.session_id === "string" ? body.session_id : "";
        return json(res, 200, openSimulatorSession(existing || undefined, clientKey(req)));
      }
      const result = await postSimulatorMessage({
        sessionId: String(body.session_id || ""),
        messageId: String(body.message_id || ""),
        text: String(body.text || "").slice(0, 500),
        publicOrigin: requestOrigin(req),
        clientKey: clientKey(req),
      });
      return json(res, 200, result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "simulator_failed";
      const status =
        message === "session_not_found" ? 404
        : message === "rate_limited" || message === "relayer_busy" ? 429
        : 400;
      return json(res, status, { error: message });
    }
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
    if (path === "/api/chispa/allowance") {
      return json(res, 200, await grantAgentAllowance());
    }
    if (path === "/api/chispa/propose") {
      return json(res, 201, await proposeRestock({
        supplierId: typeof b.supplier_id === "string" ? b.supplier_id : undefined,
        amountCents: b.amount_cents === undefined ? undefined : Number(b.amount_cents),
      }));
    }
    if (path === "/api/chispa/pay") {
      return json(res, 200, await payProposal(String(b.payment_id || "")));
    }
    if (path === "/api/chispa/approve") {
      return json(res, 200, await approvePayment(String(b.payment_id || "")));
    }
    if (path === "/api/comercio/sesion") {
      const existing = typeof b.session_id === "string" ? b.session_id : "";
      return json(res, 200, openMerchantPanelSession(existing || undefined));
    }
    if (path === "/api/comercio/mensaje") {
      const result = await handleMerchantInbound({
        channel: "simulator",
        peerId: "web_merchant",
        messageId: String(b.message_id || ""),
        text: String(b.text || "").slice(0, 500),
        publicOrigin: requestOrigin(req),
      });
      return json(res, 200, result);
    }
    if (path === "/api/comercio/fiscal") {
      return json(res, 200, saveFiscalProfile({
        issuer_rfc: typeof b.issuer_rfc === "string" ? b.issuer_rfc : undefined,
        issuer_name: typeof b.issuer_name === "string" ? b.issuer_name : undefined,
        issuer_regime: typeof b.issuer_regime === "string" ? b.issuer_regime : undefined,
        issuer_zip: typeof b.issuer_zip === "string" ? b.issuer_zip : undefined,
        customer_rfc: typeof b.customer_rfc === "string" ? b.customer_rfc : undefined,
        customer_name: typeof b.customer_name === "string" ? b.customer_name : undefined,
        customer_regime: typeof b.customer_regime === "string" ? b.customer_regime : undefined,
        customer_zip: typeof b.customer_zip === "string" ? b.customer_zip : undefined,
        uso_cfdi: typeof b.uso_cfdi === "string" ? b.uso_cfdi : undefined,
      }));
    }
    if (path === "/api/comercio/facturar") {
      return json(res, 200, previewInvoice(String(b.receivable_id || "")));
    }
    if (path === "/api/comercio/confirmar") {
      const issued = await confirmInvoice(String(b.receivable_id || ""));
      return json(res, 200, publicInvoice(issued));
    }
    return json(res, 404, { error: "not_found" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "stellar_failed";
    const status =
      message === "receivable_not_found" || message === "payment_not_found" || message === "session_not_found" || message === "invoice_not_found" ? 404
      : message === "unauthorized" ? 401
      : message === "rate_limited" || message === "relayer_busy" ? 429
      : 409;
    return json(res, status, { error: message });
  }
}

export function startServer() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  openDb();

  const port = Number(process.env.PORT || 4177);
  const host = process.env.HOST || "127.0.0.1";
  const auth = configureWriteAuth(host);
  const tls = loadTlsOptions();
  const onRequest = (req: IncomingMessage, res: ServerResponse) => {
    handle(req, res).catch(() => json(res, 500, { error: "internal_error" }));
  };
  const server = tls ? createHttpsServer(tls, onRequest) : createHttpServer(onRequest);
  const scheme = tls ? "https" : "http";
  server.listen(port, host, () => {
    console.log(`Chispazo × Stellar en ${scheme}://${host}:${port}`);
    console.log(`Panel de demo: ${scheme}://${host}:${port}/`);
    console.log(`Simulador del cliente: ${scheme}://${host}:${port}/cliente`);
    console.log(`Agente ChIspA: ${scheme}://${host}:${port}/chispa`);
    console.log(`Asistente del comercio: ${scheme}://${host}:${port}/comercio`);
    if (isLoopbackHost(host)) {
      console.log(`Token de escritura: ${auth.token}`);
    }
  });
}

const entry = process.argv[1] ? resolve(process.argv[1]) : "";
if (entry === fileURLToPath(import.meta.url)) startServer();
