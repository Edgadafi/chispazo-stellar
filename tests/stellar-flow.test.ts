import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.STELLAR_QUOTE_URL = "";
process.env.ETHERFUSE_API_URL = "";
process.env.ETHERFUSE_API_KEY = "";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-")), "flow.sqlite");

const { allocateReceivable, attachReceipt, issueReceivable, simulateBankPayment } = await import(
  "../server/flow.js"
);
const { fiscalSplit } = await import("../server/hash.js");
const { closeDb, openDb } = await import("../server/db.js");

openDb(process.env.CHISPAZO_DB_PATH);

const issued = await issueReceivable({ merchantRef: "local_demo", amountCents: 10_000 });
assert.equal(issued.status, "issued");
assert.equal(issued.quote.source, "simulated_fallback");
assert.equal(issued.merchant_hash.length, 64);
assert.notEqual(issued.merchant_hash, "local_demo");
assert.equal(issued.tax_is_estimate, true);

const expected = fiscalSplit(10_000);
assert.equal(expected.tax_cents, 1_379);
assert.equal(expected.treasury_cents, 8_621);

const paid = await simulateBankPayment({
  receivableId: issued.id,
  paymentRef: "pay_demo_001",
  paidCents: 10_000,
});
assert.equal(paid.status, "settled");
assert.equal(paid.tax_cents, 1_379);
assert.equal(paid.treasury_cents, 8_621);
assert.equal(paid.tax_is_estimate, true);
assert.equal(paid.payment_hash?.length, 64);

const again = await simulateBankPayment({
  receivableId: issued.id,
  paymentRef: "pay_demo_001",
  paidCents: 10_000,
});
assert.equal(again.settled_at, paid.settled_at);

const allocated = await allocateReceivable(issued.id);
assert.equal(allocated.status, "allocated");
assert.equal(allocated.etherfuse_mode, "testnet_sim");
assert.equal(allocated.operations.length, 0);
assert.equal(allocated.chain_status, "local_only");

const receipt = await attachReceipt({
  receivableId: issued.id,
  receiptPayload: `recibo:${issued.id}:${issued.amount_cents}`,
});
assert.equal(receipt.receipt_hash?.length, 64);

closeDb();
openDb(process.env.CHISPAZO_DB_PATH);
const { getReceivable } = await import("../server/flow.js");
const persisted = getReceivable(issued.id);
assert.equal(persisted?.status, "allocated");
assert.equal(persisted?.tax_cents, 1_379);
assert.equal(persisted?.receipt_hash, receipt.receipt_hash);

console.log("OK stellar-flow");
