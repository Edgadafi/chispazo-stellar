import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.STELLAR_QUOTE_URL = "";
process.env.STELLAR_NETWORK = "testnet";
process.env.STELLAR_RPC_URL = "https://soroban-testnet.stellar.org";
process.env.CHISPAZO_AGENT_TOKEN = "native";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-pay-nocli-")), "agent.sqlite");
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
process.env.STELLAR_CLI_BIN = "/nonexistent/stellar-cli-missing";
process.env.CHISPAZO_TREASURY_SECRET = "";
process.env.CHISPAZO_AGENT_SECRET = "";

const APPROVE_HASH = "22".repeat(32);
const PAY_HASH = "11".repeat(32);
const LARGE_HASH = "33".repeat(32);

const { runStellar, setCliRunner } = await import("../server/agent/stellar-cli.js");
const { setTokenReader } = await import("../server/agent/token-rpc.js");
const { setTokenWriter } = await import("../server/agent/token-write.js");
const { closeDb, openDb } = await import("../server/db.js");
const { allocateReceivable, issueReceivable, simulateBankPayment } = await import("../server/flow.js");
const {
  approvePayment,
  grantAgentAllowance,
  payProposal,
  proposeRestock,
} = await import("../server/agent/chispa.js");

setCliRunner(null);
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

let writes: string[] = [];
setTokenWriter({
  async approve() {
    writes.push("approve");
    return { hash: APPROVE_HASH, timedOut: false };
  },
  async transferFrom() {
    writes.push("transfer_from");
    return { hash: PAY_HASH, timedOut: false };
  },
  async transfer() {
    writes.push("transfer");
    return { hash: LARGE_HASH, timedOut: false };
  },
  async confirm() {
    return "SUCCESS";
  },
});

await assert.rejects(() => runStellar(["--version"]), /ENOENT|spawn/);

openDb(process.env.CHISPAZO_DB_PATH);

for (let i = 0; i < 3; i++) {
  const issued = await issueReceivable({ merchantRef: "local_demo", amountCents: 10_000 });
  await simulateBankPayment({
    receivableId: issued.id,
    paymentRef: `pay_nocli_write_${i}_xxxx`,
    paidCents: 10_000,
  });
  await allocateReceivable(issued.id);
}

const allowance = await grantAgentAllowance();
assert.equal(allowance.spender, AGENT);
assert.equal(allowance.allowance_units, "5000000000");

const proposal = await proposeRestock();
const paid = await payProposal(proposal.id);
assert.equal(paid.status, "paid");
assert.equal(paid.payment_tx_hash, PAY_HASH);

const large = await proposeRestock({ amountCents: 15_000, supplierId: "supplier-test" });
const waiting = await payProposal(large.id);
assert.equal(waiting.status, "awaiting_approval");
const approved = await approvePayment(large.id);
assert.equal(approved.status, "paid");
assert.equal(approved.payment_tx_hash, LARGE_HASH);
assert.deepEqual(writes, ["approve", "transfer_from", "transfer"]);

closeDb();
console.log("OK pay-no-cli");
