import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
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

const TREASURY = `G${"A".repeat(55)}`;
const AGENT = `G${"B".repeat(55)}`;
const SUPPLIER = `G${"C".repeat(55)}`;
process.env.CHISPAZO_TREASURY_ADDRESS = TREASURY;
process.env.CHISPAZO_AGENT_ADDRESS = AGENT;
process.env.CHISPAZO_SUPPLIER_ALLOWLIST = `supplier-test:${SUPPLIER}`;

const PAY_HASH = "11".repeat(32);
const LARGE_HASH = "33".repeat(32);

const { withPersistedDb } = await import("../server/blob-persist.js");
const { setTokenReader } = await import("../server/agent/token-rpc.js");
const { setTokenWriter } = await import("../server/agent/token-write.js");
const { closeDb } = await import("../server/db.js");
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

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function paymentFromRedis(id: string) {
  const data = fake.store.get("chispa:demo:db");
  assert.equal(typeof data, "string");
  const path = join(mkdtempSync(join(tmpdir(), "chispazo-submit-snap-")), "demo.sqlite");
  writeFileSync(path, Buffer.from(data!, "base64"));
  const db = new DatabaseSync(path);
  const row = db.prepare("SELECT status, payment_tx_hash FROM agent_payments WHERE id = ?").get(id) as
    | { status: string; payment_tx_hash: string | null }
    | undefined;
  db.close();
  return row;
}

let transfersFrom = 0;
let treasuryTransfers = 0;
let confirmStatus: "SUCCESS" | "NOT_FOUND" = "NOT_FOUND";
let payStarted = deferred();
let payHold = deferred();
let approveStarted = deferred();
let approveHold = deferred();

setTokenWriter({
  async approve() {
    return { hash: "22".repeat(32), timedOut: false };
  },
  async transferFrom() {
    transfersFrom += 1;
    payStarted.resolve();
    await payHold.promise;
    return { hash: PAY_HASH, timedOut: true };
  },
  async transfer() {
    treasuryTransfers += 1;
    approveStarted.resolve();
    await approveHold.promise;
    return { hash: LARGE_HASH, timedOut: true };
  },
  async confirm() {
    return confirmStatus;
  },
});

await withPersistedDb(async () => {
  for (let i = 0; i < 3; i++) {
    const issued = await issueReceivable({ merchantRef: "local_demo", amountCents: 10_000 });
    await simulateBankPayment({
      receivableId: issued.id,
      paymentRef: `pay_submit_before_${i}_xxxx`,
      paidCents: 10_000,
    });
    await allocateReceivable(issued.id);
  }
});

const proposal = await withPersistedDb(() => proposeRestock());
const paying = withPersistedDb(() => payProposal(proposal.id));
const payingRejected = assert.rejects(paying, /payment_pending/);
await payStarted.promise;
const duringPay = paymentFromRedis(proposal.id);
assert.notEqual(duringPay?.status, "proposed");
assert.equal(duringPay?.status, "submitted");
payHold.resolve();
await payingRejected;
const afterPayTimeout = paymentFromRedis(proposal.id);
assert.equal(afterPayTimeout?.status, "submitted");
assert.equal(afterPayTimeout?.payment_tx_hash, PAY_HASH);
await assert.rejects(() => withPersistedDb(() => payProposal(proposal.id)), /payment_pending/);
assert.equal(transfersFrom, 1);

confirmStatus = "SUCCESS";
const settledPay = await withPersistedDb(() => payProposal(proposal.id));
assert.equal(settledPay.status, "paid");
assert.equal(transfersFrom, 1);

confirmStatus = "NOT_FOUND";
const large = await withPersistedDb(() => proposeRestock({ amountCents: 15_000, supplierId: "supplier-test" }));
await withPersistedDb(() => payProposal(large.id));
const approving = withPersistedDb(() => approvePayment(large.id));
const approvingRejected = assert.rejects(approving, /payment_pending/);
await approveStarted.promise;
const duringApprove = paymentFromRedis(large.id);
assert.notEqual(duringApprove?.status, "awaiting_approval");
assert.equal(duringApprove?.status, "submitted");
approveHold.resolve();
await approvingRejected;
const afterApproveTimeout = paymentFromRedis(large.id);
assert.equal(afterApproveTimeout?.status, "submitted");
assert.equal(afterApproveTimeout?.payment_tx_hash, LARGE_HASH);
await assert.rejects(() => withPersistedDb(() => approvePayment(large.id)), /payment_pending/);
assert.equal(treasuryTransfers, 1);

confirmStatus = "SUCCESS";
const settledApprove = await withPersistedDb(() => approvePayment(large.id));
assert.equal(settledApprove.status, "paid");
assert.equal(treasuryTransfers, 1);

closeDb();
fake.close();
console.log("OK redis-submit-before-send");
