import assert from "node:assert/strict";
import { startFakeUpstash } from "./fake-upstash.js";

const fake = await startFakeUpstash();
process.env.UPSTASH_REDIS_REST_URL = fake.url;
process.env.UPSTASH_REDIS_REST_TOKEN = "test";
process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.STELLAR_QUOTE_URL = "";
process.env.CHISPAZO_AGENT_MIN_SALES = "3";
process.env.CHISPAZO_AGENT_RESTOCK_CENTS = "8000";
process.env.CHISPAZO_AGENT_APPROVAL_CENTS = "10000";
process.env.CHISPAZO_AGENT_MAX_PAY_CENTS = "50000";
process.env.CHISPAZO_AGENT_MAX_REFERENCE_PER_MXN = "1";
process.env.CHISPAZO_AGENT_CONFIRM_ATTEMPTS = "2";
process.env.CHISPAZO_AGENT_CONFIRM_WAIT_MS = "0";
process.env.CHISPAZO_REDIS_LOCK_MS = "400";

const TREASURY = `G${"A".repeat(55)}`;
const AGENT = `G${"B".repeat(55)}`;
const SUPPLIER = `G${"C".repeat(55)}`;
process.env.CHISPAZO_TREASURY_ADDRESS = TREASURY;
process.env.CHISPAZO_AGENT_ADDRESS = AGENT;
process.env.CHISPAZO_SUPPLIER_ALLOWLIST = `supplier-test:${SUPPLIER}`;

const PAY_HASH = "11".repeat(32);
const LARGE_HASH = "33".repeat(32);

const { withPersistedDb, withPersistedDbRead } = await import("../server/blob-persist.js");
const { setTokenReader } = await import("../server/agent/token-rpc.js");
const { setTokenWriter } = await import("../server/agent/token-write.js");
const { closeDb, getAgentPayment } = await import("../server/db.js");
const { allocateReceivable, issueReceivable, simulateBankPayment } = await import("../server/flow.js");
const { approvePayment, payProposal, proposeRestock } = await import("../server/agent/chispa.js");

setTokenReader({
  async decimals() {
    return 7;
  },
  async balance() {
    return "10000000000";
  },
  async allowance() {
    return "5000000000";
  },
  async latestLedger() {
    return 1000;
  },
});

let transfersFrom = 0;
let treasuryTransfers = 0;
setTokenWriter({
  async approve() {
    return { hash: "22".repeat(32), timedOut: false };
  },
  async transferFrom() {
    transfersFrom += 1;
    return { hash: PAY_HASH, timedOut: false };
  },
  async transfer() {
    treasuryTransfers += 1;
    return { hash: LARGE_HASH, timedOut: false };
  },
  async confirm() {
    return "SUCCESS";
  },
});

await withPersistedDb(async () => {
  for (let i = 0; i < 3; i++) {
    const issued = await issueReceivable({ merchantRef: "local_demo", amountCents: 10_000 });
    await simulateBankPayment({
      receivableId: issued.id,
      paymentRef: `pay_renew_save_${i}_xxxx`,
      paidCents: 10_000,
    });
    await allocateReceivable(issued.id);
  }
});

const proposal = await withPersistedDb(() => proposeRestock());
fake.control.failRenew = true;
const paid = await withPersistedDb(() => payProposal(proposal.id));
assert.equal(paid.status, "paid");
assert.equal(paid.payment_tx_hash, PAY_HASH);
assert.equal(transfersFrom, 1);

const storedPay = await withPersistedDbRead(async () => getAgentPayment(proposal.id));
assert.equal(storedPay?.status, "paid");
assert.equal(storedPay?.payment_tx_hash, PAY_HASH);

const retriedPay = await withPersistedDb(() => payProposal(proposal.id));
assert.equal(retriedPay.status, "paid");
assert.equal(transfersFrom, 1);

fake.control.failRenew = false;
const large = await withPersistedDb(() => proposeRestock({ amountCents: 15_000, supplierId: "supplier-test" }));
await withPersistedDb(() => payProposal(large.id));
fake.control.failRenew = true;
const approved = await withPersistedDb(() => approvePayment(large.id));
assert.equal(approved.status, "paid");
assert.equal(approved.payment_tx_hash, LARGE_HASH);
assert.equal(treasuryTransfers, 1);

const storedApprove = await withPersistedDbRead(async () => getAgentPayment(large.id));
assert.equal(storedApprove?.status, "paid");
assert.equal(storedApprove?.payment_tx_hash, LARGE_HASH);

const retriedApprove = await withPersistedDb(() => approvePayment(large.id));
assert.equal(retriedApprove.status, "paid");
assert.equal(treasuryTransfers, 1);

closeDb();
fake.close();
console.log("OK redis-renew-save");
