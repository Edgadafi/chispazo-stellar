import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.STELLAR_QUOTE_URL = "";
process.env.CFDI_MODE = "demo";
process.env.FACTURAPI_API_KEY = "";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-idem-")), "idem.sqlite");

const { allocateReceivable, attachReceipt, issueReceivable, simulateBankPayment } = await import(
  "../server/flow.js"
);
const { confirmInvoice, previewInvoice } = await import("../server/cfdi.js");
const { closeDb, openDb } = await import("../server/db.js");

openDb(process.env.CHISPAZO_DB_PATH);

const first = await issueReceivable({ merchantRef: "local_demo", amountCents: 10_000 });
const paid = await simulateBankPayment({
  receivableId: first.id,
  paymentRef: "pay_idem_001",
  paidCents: 10_000,
});
assert.equal(paid.status, "settled");

const again = await simulateBankPayment({
  receivableId: first.id,
  paymentRef: "pay_idem_001",
  paidCents: 10_000,
});
assert.equal(again.settled_at, paid.settled_at);
assert.equal(again.payment_hash, paid.payment_hash);
assert.equal(again.treasury_cents, paid.treasury_cents);

const second = await issueReceivable({ merchantRef: "local_demo", amountCents: 10_000 });
await assert.rejects(
  () => simulateBankPayment({
    receivableId: second.id,
    paymentRef: "pay_idem_001",
    paidCents: 10_000,
  }),
  /payment_ref_used/,
);

const allocated = await allocateReceivable(first.id);
assert.equal(allocated.status, "allocated");
const allocatedAgain = await allocateReceivable(first.id);
assert.equal(allocatedAgain.status, "allocated");
assert.equal(allocatedAgain.settled_at, allocated.settled_at);

const payload = `recibo:${first.id}:${first.amount_cents}`;
const receipt = await attachReceipt({ receivableId: first.id, receiptPayload: payload });
const receiptAgain = await attachReceipt({ receivableId: first.id, receiptPayload: payload });
assert.equal(receiptAgain.receipt_hash, receipt.receipt_hash);
await assert.rejects(
  () => attachReceipt({ receivableId: first.id, receiptPayload: `${payload}:otro` }),
  /receipt_already_set/,
);

previewInvoice(first.id);
const issued = await confirmInvoice(first.id);
assert.equal(issued.status, "issued");
const previewAgain = previewInvoice(first.id);
assert.equal(previewAgain.already_issued, true);
const confirmAgain = await confirmInvoice(first.id);
assert.equal(confirmAgain.status, "issued");
assert.equal(confirmAgain.uuid, issued.uuid);

closeDb();
console.log("OK idempotency");
