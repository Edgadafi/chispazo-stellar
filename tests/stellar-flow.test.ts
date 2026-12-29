import assert from "node:assert/strict";
import {
  allocateReceivable,
  issueReceivable,
  simulateBankPayment,
} from "../server/flow.js";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_QUOTE_URL = "";
process.env.ETHERFUSE_API_URL = "";
process.env.ETHERFUSE_API_KEY = "";

const issued = await issueReceivable({ merchantRef: "local_demo", amountCents: 10_000 });
assert.equal(issued.status, "issued");
assert.equal(issued.quote.source, "simulated_fallback");

const paid = await simulateBankPayment({
  receivableId: issued.id,
  paymentRef: "pay_demo_001",
  paidCents: 10_000,
});
assert.equal(paid.status, "settled");
assert.equal(paid.tax_cents, 1_600);
assert.equal(paid.treasury_cents, 8_400);

const again = await simulateBankPayment({
  receivableId: issued.id,
  paymentRef: "pay_demo_001",
  paidCents: 10_000,
});
assert.equal(again.settled_at, paid.settled_at);

const allocated = await allocateReceivable(issued.id);
assert.equal(allocated.status, "allocated");
assert.equal(allocated.etherfuse_mode, "testnet_sim");
assert.equal(allocated.stellar_expert_url, null);

console.log("OK stellar-flow");
