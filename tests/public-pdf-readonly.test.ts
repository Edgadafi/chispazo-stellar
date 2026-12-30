import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-public-pdf-")), "pdf.sqlite");
process.env.WHATSAPP_TOKEN = "";
process.env.WHATSAPP_PHONE_NUMBER_ID = "";
process.env.WHATSAPP_APP_SECRET = "";
process.env.WHATSAPP_VERIFY_TOKEN = "";

const { configureWriteAuth } = await import("../server/auth.js");
const { openDb, closeDb, getReceiptPayload } = await import("../server/db.js");
const { handle } = await import("../server/index.js");
const { getReceivable } = await import("../server/flow.js");

openDb(process.env.CHISPAZO_DB_PATH);
const auth = configureWriteAuth("127.0.0.1");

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

const issuedRes = await fetch(`${base}/api/stellar/receivables`, {
  method: "POST",
  headers: { "content-type": "application/json", ...bearer },
  body: JSON.stringify({ merchant_ref: "local_demo", amount_cents: 3500 }),
});
assert.equal(issuedRes.status, 201);
const issued = await issuedRes.json() as { id: string };

const paidRes = await fetch(`${base}/api/stellar/simulate-pay`, {
  method: "POST",
  headers: { "content-type": "application/json", ...bearer },
  body: JSON.stringify({
    receivable_id: issued.id,
    payment_ref: "pay_public_pdf_01",
    paid_cents: 3500,
  }),
});
assert.equal(paidRes.status, 200);
assert.equal(getReceivable(issued.id)?.status, "settled");
assert.equal(getReceivable(issued.id)?.receipt_hash, null);
assert.equal(getReceiptPayload(issued.id), null);

const publicPdf = await fetch(`${base}/api/verificar/${issued.id}.pdf`);
assert.equal(publicPdf.status, 404);
assert.equal(getReceivable(issued.id)?.receipt_hash, null);
assert.equal(getReceiptPayload(issued.id), null);
assert.equal(getReceivable(issued.id)?.chain_status, "local_only");

const merchantDenied = await fetch(`${base}/api/comercio/recibos/${issued.id}.pdf`);
assert.equal(merchantDenied.status, 401);
assert.equal(getReceivable(issued.id)?.receipt_hash, null);

const merchantPdf = await fetch(`${base}/api/comercio/recibos/${issued.id}.pdf`, { headers: bearer });
assert.equal(merchantPdf.status, 200);
assert.equal(merchantPdf.headers.get("content-type"), "application/pdf");
assert.ok(getReceivable(issued.id)?.receipt_hash);
assert.ok(getReceiptPayload(issued.id));

const publicAfterAttach = await fetch(`${base}/api/verificar/${issued.id}.pdf`);
assert.equal(publicAfterAttach.status, 200);
assert.equal(publicAfterAttach.headers.get("content-type"), "application/pdf");
const pdfBytes = Buffer.from(await publicAfterAttach.arrayBuffer());
assert.equal(pdfBytes.subarray(0, 4).toString(), "%PDF");

server.close();
closeDb();
console.log("OK public-pdf-readonly");
