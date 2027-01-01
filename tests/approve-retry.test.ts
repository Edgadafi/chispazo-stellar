import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.STELLAR_QUOTE_URL = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-approve-retry-")), "agent.sqlite");
process.env.CHISPAZO_AGENT_MIN_SALES = "3";
process.env.CHISPAZO_AGENT_RESTOCK_CENTS = "8000";
process.env.CHISPAZO_AGENT_APPROVAL_CENTS = "10000";
process.env.CHISPAZO_AGENT_MAX_PAY_CENTS = "50000";
process.env.CHISPAZO_AGENT_MAX_REFERENCE_PER_MXN = "1";
process.env.CHISPAZO_AGENT_CONFIRM_ATTEMPTS = "2";
process.env.CHISPAZO_AGENT_CONFIRM_WAIT_MS = "0";

const TREASURY = `G${"A".repeat(55)}`;
const AGENT = `G${"B".repeat(55)}`;
const SUPPLIER = `G${"C".repeat(55)}`;
process.env.CHISPAZO_TREASURY_ADDRESS = TREASURY;
process.env.CHISPAZO_AGENT_ADDRESS = AGENT;
process.env.CHISPAZO_SUPPLIER_ALLOWLIST = `supplier-test:${SUPPLIER}`;

const LARGE_HASH = "33".repeat(32);

const { setTokenReader } = await import("../server/agent/token-rpc.js");
const { setTokenWriter } = await import("../server/agent/token-write.js");
const { closeDb, getAgentPayment, openDb, updateAgentPayment } = await import("../server/db.js");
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

let transfers = 0;
let confirmStatus: "SUCCESS" | "NOT_FOUND" = "SUCCESS";
setTokenWriter({
  async approve() {
    return { hash: "22".repeat(32), timedOut: false };
  },
  async transferFrom() {
    return { hash: "11".repeat(32), timedOut: false };
  },
  async transfer() {
    transfers += 1;
    await new Promise((resolve) => setTimeout(resolve, 40));
    return { hash: LARGE_HASH, timedOut: false };
  },
  async confirm() {
    return confirmStatus;
  },
});

openDb(process.env.CHISPAZO_DB_PATH);

for (let i = 0; i < 3; i++) {
  const issued = await issueReceivable({ merchantRef: "local_demo", amountCents: 10_000 });
  await simulateBankPayment({
    receivableId: issued.id,
    paymentRef: `pay_approve_retry_${i}_xxxx`,
    paidCents: 10_000,
  });
  await allocateReceivable(issued.id);
}

const large = await proposeRestock({ amountCents: 15_000, supplierId: "supplier-test" });
const waiting = await payProposal(large.id);
assert.equal(waiting.status, "awaiting_approval");

const raced = await Promise.allSettled([approvePayment(large.id), approvePayment(large.id)]);
assert.equal(transfers, 1);
assert.equal(raced.filter((item) => item.status === "fulfilled").length >= 1, true);
assert.equal(getAgentPayment(large.id)?.status, "paid");

const again = await approvePayment(large.id);
assert.equal(again.status, "paid");
assert.equal(transfers, 1);

const retry = await proposeRestock({ amountCents: 15_000, supplierId: "supplier-test" });
await payProposal(retry.id);
const row = getAgentPayment(retry.id)!;
row.status = "submitted";
row.payment_tx_hash = LARGE_HASH;
updateAgentPayment(row);
confirmStatus = "NOT_FOUND";
await assert.rejects(() => approvePayment(retry.id), /payment_pending/);
assert.equal(transfers, 1);

row.payment_tx_hash = null;
updateAgentPayment(row);
await assert.rejects(() => approvePayment(retry.id), /payment_pending/);
assert.equal(transfers, 1);

closeDb();
console.log("OK approve-retry");
