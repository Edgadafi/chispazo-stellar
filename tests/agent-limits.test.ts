import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.STELLAR_QUOTE_URL = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-limits-")), "limits.sqlite");
process.env.CHISPAZO_AGENT_MIN_SALES = "3";
process.env.CHISPAZO_AGENT_RESTOCK_CENTS = "8000";
process.env.CHISPAZO_AGENT_APPROVAL_CENTS = "10000";
process.env.CHISPAZO_AGENT_MAX_PAY_CENTS = "50000";
process.env.CHISPAZO_AGENT_MAX_REFERENCE_PER_MXN = "1";
process.env.CHISPAZO_TREASURY_IDENTITY = "treasury";
process.env.CHISPAZO_AGENT_IDENTITY = "chispa";
process.env.CHISPAZO_SUPPLIER_IDENTITY = "supplier-test";

const TREASURY = `G${"A".repeat(55)}`;
const AGENT = `G${"B".repeat(55)}`;
const SUPPLIER = `G${"C".repeat(55)}`;
process.env.CHISPAZO_TREASURY_ADDRESS = TREASURY;
process.env.CHISPAZO_AGENT_ADDRESS = AGENT;
process.env.CHISPAZO_SUPPLIER_ALLOWLIST = `supplier-test:${SUPPLIER}`;

const { setCliRunner } = await import("../server/agent/stellar-cli.js");
const { setTokenReader } = await import("../server/agent/token-rpc.js");
const { convertPayAmount, needsMerchantApproval } = await import("../server/agent/policy.js");
const { configureWriteAuth } = await import("../server/auth.js");
const { closeDb, openDb } = await import("../server/db.js");
const { handle } = await import("../server/index.js");
const { allocateReceivable, issueReceivable, simulateBankPayment } = await import("../server/flow.js");
const { proposeRestock } = await import("../server/agent/chispa.js");

function jsonOut(value: unknown) {
  return { status: 0, stdout: JSON.stringify(value), stderr: "" };
}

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

setCliRunner(async (args) => {
  if (args[0] === "--version") return { status: 0, stdout: "stellar 30.1.0 (test)", stderr: "" };
  if (args[0] === "keys" && args[1] === "public-key") {
    const name = args[2];
    const address = name === "treasury" ? TREASURY : name === "chispa" ? AGENT : SUPPLIER;
    return { status: 0, stdout: `${address}\n`, stderr: "" };
  }
  if (args[0] === "token" && args[1] === "decimals") return jsonOut({ decimals: 7 });
  if (args[0] === "token" && args[1] === "balance") return jsonOut({ balance: "10000000000" });
  if (args[0] === "token" && args[1] === "allowance") return jsonOut({ allowance: "5000000000" });
  if (args[0] === "ledger") return jsonOut({ sequence: 1000 });
  return { status: 1, stdout: "", stderr: `unexpected ${args.join(" ")}` };
});

assert.equal(needsMerchantApproval(8000), false);
assert.equal(needsMerchantApproval(10001), true);
assert.throws(() => convertPayAmount({ amountCents: 50001, decimals: 7, referencePerMxn: "1" }), /payment_cap_exceeded/);
assert.throws(() => convertPayAmount({ amountCents: 8000, decimals: 7, referencePerMxn: "2" }), /quote_exceeded/);

openDb(process.env.CHISPAZO_DB_PATH);
configureWriteAuth("127.0.0.1");

await assert.rejects(() => proposeRestock(), /sales_insufficient/);

for (let i = 0; i < 3; i++) {
  const issued = await issueReceivable({ merchantRef: "local_demo", amountCents: 10_000 });
  await simulateBankPayment({
    receivableId: issued.id,
    paymentRef: `pay_limit_${i}_xxxx`,
    paidCents: 10_000,
  });
  await allocateReceivable(issued.id);
}

await assert.rejects(() => proposeRestock({ amountCents: 50_001 }), /payment_cap_exceeded/);
await assert.rejects(() => proposeRestock({ supplierId: "otro-proveedor" }), /supplier_not_allowed/);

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
const headers = {
  authorization: "Bearer test-write-token-32chars-ok",
  "content-type": "application/json",
};

const denied = await fetch(`${base}/api/chispa/propose`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ amount_cents: 8000 }),
});
assert.equal(denied.status, 401);

const overCap = await fetch(`${base}/api/chispa/propose`, {
  method: "POST",
  headers,
  body: JSON.stringify({ amount_cents: 50_001, supplier_id: "supplier-test" }),
});
assert.equal(overCap.status, 409);
assert.equal((await overCap.json() as { error: string }).error, "payment_cap_exceeded");

const badSupplier = await fetch(`${base}/api/chispa/propose`, {
  method: "POST",
  headers,
  body: JSON.stringify({ amount_cents: 8000, supplier_id: "otro-proveedor" }),
});
assert.equal(badSupplier.status, 409);
assert.equal((await badSupplier.json() as { error: string }).error, "supplier_not_allowed");

const large = await proposeRestock({ amountCents: 15_000, supplierId: "supplier-test" });
assert.equal(large.status, "proposed");
assert.equal(needsMerchantApproval(large.amount_cents), true);
assert.equal(large.amount_cents, 15_000);

server.close();
closeDb();
console.log("OK agent-limits");
