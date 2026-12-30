import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-merchant-")), "merchant.sqlite");
process.env.WHATSAPP_TOKEN = "";
process.env.WHATSAPP_PHONE_NUMBER_ID = "";
process.env.WHATSAPP_APP_SECRET = "";
process.env.WHATSAPP_VERIFY_TOKEN = "";
process.env.CHISPAZO_MERCHANT_NUMBER = "5215599990000";
process.env.CFDI_MODE = "demo";
process.env.FACTURAPI_API_KEY = "";
process.env.OPENAI_API_KEY = "";
process.env.CHISPAZO_AI_API_KEY = "";

const { configureWriteAuth } = await import("../server/auth.js");
const { openDb, closeDb, getInvoice } = await import("../server/db.js");
const { handle } = await import("../server/index.js");
const { parseMerchantCommand, isMerchantSender } = await import("../server/bots/merchant.js");
const { getReceivable } = await import("../server/flow.js");
const { saltedHashHex } = await import("../server/hash.js");
const { receiptPayloadFor } = await import("../server/receipts.js");
const { cfdiMode } = await import("../server/cfdi.js");

openDb(process.env.CHISPAZO_DB_PATH);
const auth = configureWriteAuth("127.0.0.1");

assert.equal(cfdiMode(), "demo");
assert.equal(isMerchantSender("5215599990000"), true);
assert.equal(isMerchantSender("5215511111111"), false);
assert.deepEqual(parseMerchantCommand("ayuda"), { kind: "help" });
assert.equal(parseMerchantCommand("facturar rx_aaaaaaaaaaaa").kind, "invoice");

const server = createServer((req, res) => {
  handle(req, res).catch(() => {
    res.writeHead(500);
    res.end();
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") throw new Error("listen_failed");
const base = `http://127.0.0.1:${address.port}`;
const bearer = { authorization: `Bearer ${auth.token}` };

const page = await fetch(`${base}/comercio`);
assert.equal(page.status, 200);
const html = await page.text();
assert.match(html, /Asistente del comercio/);
assert.doesNotMatch(html, new RegExp(auth.token));

const denied = await fetch(`${base}/api/comercio/reporte`);
assert.equal(denied.status, 401);

const sessionRes = await fetch(`${base}/api/cliente/sesion`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: "{}",
});
const session = await sessionRes.json() as { session_id: string };

async function say(text: string, messageId: string) {
  const res = await fetch(`${base}/api/cliente/mensaje`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ session_id: session.session_id, message_id: messageId, text }),
  });
  return await res.json() as { replies?: { parts: Array<{ type: string; text?: string }> } };
}

await say("1", "c1");
const paidIntent = await say("pagar", "c2");
const textPart = paidIntent.replies?.parts.find((part) => part.type === "text")?.text || "";
const link = textPart.split("\n").find((line) => line.includes("/pagar/")) || "";
const payUrl = new URL(link);
const receivableId = payUrl.pathname.split("/").pop() || "";
const payToken = payUrl.searchParams.get("t") || "";
const sim = await fetch(`${base}/api/pagar/${receivableId}/simular?t=${encodeURIComponent(payToken)}`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ t: payToken }),
});
assert.equal(sim.status, 200);

const payload = receiptPayloadFor(receivableId);
assert.ok(payload);
const receivable = getReceivable(receivableId);
assert.equal(receivable?.receipt_hash, saltedHashHex(payload!));
assert.equal(JSON.stringify(receivable).includes("XAXX010101000"), false);
assert.equal(JSON.stringify(receivable).includes("EKU9003173C9"), false);

const verifyPage = await fetch(`${base}/verificar/${receivableId}`);
assert.equal(verifyPage.status, 200);

const verified = await fetch(`${base}/api/verificar/${receivableId}`);
assert.equal(verified.status, 200);
const verification = await verified.json() as {
  verified: boolean;
  recomputed_hash: string;
  local_hash: string;
  receipt_text: string;
};
assert.equal(verification.verified, true);
assert.equal(verification.recomputed_hash, verification.local_hash);
assert.match(verification.receipt_text, /Recibo ChIspA/);
assert.equal(JSON.stringify(verification).includes("XAXX010101000"), false);

const pdf = await fetch(`${base}/api/verificar/${receivableId}.pdf`);
assert.equal(pdf.status, 200);
assert.equal(pdf.headers.get("content-type"), "application/pdf");
const pdfBytes = Buffer.from(await pdf.arrayBuffer());
assert.equal(pdfBytes.subarray(0, 4).toString(), "%PDF");

const merchantDenied = await fetch(`${base}/api/comercio/mensaje`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ message_id: "m0", text: "ayuda" }),
});
assert.equal(merchantDenied.status, 401);

async function merchantSay(text: string, messageId: string) {
  const res = await fetch(`${base}/api/comercio/mensaje`, {
    method: "POST",
    headers: { "content-type": "application/json", ...bearer },
    body: JSON.stringify({ message_id: messageId, text }),
  });
  return { status: res.status, body: await res.json() as { replies?: { parts: Array<{ type: string; text?: string; url?: string }> } } };
}

const help = await merchantSay("ayuda", "m1");
assert.equal(help.status, 200);
assert.match(help.body.replies?.parts[0]?.text || "", /Asistente del comercio/);

const receipt = await merchantSay(`recibo ${receivableId}`, "m2");
assert.match(receipt.body.replies?.parts[0]?.text || "", new RegExp(`/verificar/${receivableId}`));
assert.equal(receipt.body.replies?.parts[1]?.type, "document");

const preview = await merchantSay(`facturar ${receivableId}`, "m3");
assert.match(preview.body.replies?.parts[0]?.text || "", /confirmar/);
assert.equal(getInvoice(receivableId)?.status, "pending_confirm");

const issued = await merchantSay("confirmar", "m4");
assert.match(issued.body.replies?.parts[0]?.text || "", /CFDI emitido/);
const invoice = getInvoice(receivableId);
assert.equal(invoice?.status, "issued");
assert.match(invoice?.xml || "", /SIN VALIDEZ FISCAL/);
assert.match(invoice?.xml || "", /XAXX010101000/);

const again = await fetch(`${base}/api/comercio/facturar`, {
  method: "POST",
  headers: { "content-type": "application/json", ...bearer },
  body: JSON.stringify({ receivable_id: receivableId }),
});
const againBody = await again.json() as { already_issued: boolean };
assert.equal(againBody.already_issued, true);

const confirmAgain = await fetch(`${base}/api/comercio/confirmar`, {
  method: "POST",
  headers: { "content-type": "application/json", ...bearer },
  body: JSON.stringify({ receivable_id: receivableId }),
});
assert.equal(confirmAgain.status, 200);
assert.equal(getInvoice(receivableId)?.uuid, invoice?.uuid);

const report = await fetch(`${base}/api/comercio/reporte`, { headers: bearer });
assert.equal(report.status, 200);
const reportBody = await report.json() as { sales_count: number; tax_is_estimate: boolean; sales_cents: number };
assert.equal(reportBody.sales_count, 1);
assert.equal(reportBody.tax_is_estimate, true);
assert.equal(reportBody.sales_cents, 3500);

const csv = await fetch(`${base}/api/comercio/reporte.csv`, { headers: bearer });
assert.equal(csv.status, 200);
const csvText = await csv.text();
assert.match(csvText, /iva_estimado_centavos/);
assert.equal(csvText.includes("XAXX010101000"), false);
assert.equal(csvText.includes("52155"), false);

const afterInvoice = getReceivable(receivableId);
assert.equal(JSON.stringify(afterInvoice).includes("XAXX010101000"), false);

server.close();
closeDb();
console.log("OK merchant-bot");
