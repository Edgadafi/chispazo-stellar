import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-cfdi-once-")), "cfdi.sqlite");
process.env.CFDI_MODE = "sandbox";
process.env.FACTURAPI_API_KEY = "sk_test_cfdi_once";

const { openDb, closeDb, getInvoice, upsertInvoice } = await import("../server/db.js");
const { issueReceivable, simulateBankPayment } = await import("../server/flow.js");
const { confirmInvoice, previewInvoice } = await import("../server/cfdi.js");

openDb(process.env.CHISPAZO_DB_PATH);

async function settledReceivable(paymentRef: string) {
  const issued = await issueReceivable({ merchantRef: "local_demo", amountCents: 3500 });
  await simulateBankPayment({
    receivableId: issued.id,
    paymentRef,
    paidCents: 3500,
  });
  previewInvoice(issued.id);
  return issued.id;
}

const originalFetch = globalThis.fetch;
let invoicePosts = 0;
let xmlGets = 0;
let failNextXml = false;
let releasePost: (() => void) | undefined;
let postGate: Promise<void> | null = null;

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (url === "https://www.facturapi.io/v2/invoices" && (init?.method || "GET") === "POST") {
    invoicePosts += 1;
    if (postGate) await postGate;
    return new Response(JSON.stringify({ id: `pac_${invoicePosts}`, uuid: `uuid_${invoicePosts}` }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  const xmlMatch = url.match(/^https:\/\/www\.facturapi\.io\/v2\/invoices\/([^/]+)\/xml$/);
  if (xmlMatch) {
    xmlGets += 1;
    if (failNextXml) {
      failNextXml = false;
      return new Response("xml_failed", { status: 500 });
    }
    return new Response(`<cfdi:Comprobante Folio="${xmlMatch[1]}"/>`, { status: 200 });
  }
  return originalFetch(input, init);
}) as typeof fetch;

const raceId = await settledReceivable("pay_cfdi_race_01");
postGate = new Promise((resolve) => {
  releasePost = resolve;
});
const raced = Promise.all([confirmInvoice(raceId), confirmInvoice(raceId)]);
await new Promise((resolve) => setTimeout(resolve, 30));
assert.equal(invoicePosts, 1);
if (releasePost) releasePost();
const [first, second] = await raced;
assert.equal(first.uuid, second.uuid);
assert.equal(first.xml, second.xml);
assert.equal(invoicePosts, 1);
assert.equal(getInvoice(raceId)?.status, "issued");
assert.equal(getInvoice(raceId)?.uuid, "uuid_1");

upsertInvoice({
  receivable_id: raceId,
  status: "pending_confirm",
  mode: "sandbox",
  xml: null,
  uuid: null,
  pac_id: null,
  created_at: first.created_at,
  issued_at: null,
});
assert.equal(getInvoice(raceId)?.status, "issued");
assert.equal(getInvoice(raceId)?.uuid, "uuid_1");
assert.equal(previewInvoice(raceId).already_issued, true);

const retryId = await settledReceivable("pay_cfdi_retry_01");
failNextXml = true;
await assert.rejects(() => confirmInvoice(retryId), /cfdi_sandbox_failed/);
assert.equal(invoicePosts, 2);
assert.equal(getInvoice(retryId)?.status, "issued");
assert.equal(getInvoice(retryId)?.pac_id, "pac_2");
assert.equal(getInvoice(retryId)?.xml, null);

const retried = await confirmInvoice(retryId);
assert.equal(retried.status, "issued");
assert.equal(retried.pac_id, "pac_2");
assert.equal(retried.uuid, "uuid_2");
assert.match(retried.xml || "", /pac_2/);
assert.equal(invoicePosts, 2);
assert.equal(xmlGets, 3);

const again = await confirmInvoice(retryId);
assert.equal(again.uuid, retried.uuid);
assert.equal(invoicePosts, 2);

globalThis.fetch = originalFetch;
closeDb();
console.log("OK cfdi-once");
