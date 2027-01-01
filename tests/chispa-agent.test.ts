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
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-agent-")), "agent.sqlite");
process.env.CHISPAZO_AGENT_MIN_SALES = "3";
process.env.CHISPAZO_AGENT_RESTOCK_CENTS = "8000";
process.env.CHISPAZO_AGENT_APPROVAL_CENTS = "10000";
process.env.CHISPAZO_AGENT_MAX_PAY_CENTS = "50000";
process.env.CHISPAZO_AGENT_MAX_REFERENCE_PER_MXN = "1";
process.env.CHISPAZO_AGENT_CONFIRM_ATTEMPTS = "2";
process.env.CHISPAZO_AGENT_CONFIRM_WAIT_MS = "0";
process.env.CHISPAZO_TREASURY_IDENTITY = "treasury";
process.env.CHISPAZO_AGENT_IDENTITY = "chispa";
process.env.CHISPAZO_SUPPLIER_IDENTITY = "supplier-test";

const TREASURY = `G${"A".repeat(55)}`;
const AGENT = `G${"B".repeat(55)}`;
const SUPPLIER = `G${"C".repeat(55)}`;
process.env.CHISPAZO_TREASURY_ADDRESS = TREASURY;
process.env.CHISPAZO_AGENT_ADDRESS = AGENT;
const PAY_HASH = "11".repeat(32);
const APPROVE_HASH = "22".repeat(32);
const LARGE_HASH = "33".repeat(32);
const UNSIGNED = "AAAA" + "B".repeat(40);
const SIGNED = "CCCC" + "D".repeat(40);

process.env.CHISPAZO_SUPPLIER_ALLOWLIST = `supplier-test:${SUPPLIER}`;

type Call = { args: string[]; input?: string };
const calls: Call[] = [];
let transferShouldTimeout = false;
let transferTimeoutWithoutHash = false;
let transferDelayMs = 0;
let fetchStatus: "SUCCESS" | "NOT_FOUND" = "SUCCESS";

const { setCliRunner } = await import("../server/agent/stellar-cli.js");
const { setTokenReader } = await import("../server/agent/token-rpc.js");
const { setTokenWriter } = await import("../server/agent/token-write.js");
const { toSmallestUnit } = await import("../server/agent/units.js");
const { convertPayAmount, needsMerchantApproval } = await import("../server/agent/policy.js");
const { configureWriteAuth } = await import("../server/auth.js");
const { closeDb, getAgentPayment, openDb, updateAgentPayment } = await import("../server/db.js");
const { handle } = await import("../server/index.js");
const { allocateReceivable, issueReceivable, simulateBankPayment } = await import("../server/flow.js");
const {
  accountingReport,
  approvePayment,
  grantAgentAllowance,
  payProposal,
  proposeRestock,
} = await import("../server/agent/chispa.js");
const { runStellar } = await import("../server/agent/stellar-cli.js");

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

let transferFromCalls = 0;
let treasuryTransfers = 0;
setTokenWriter({
  async approve() {
    return { hash: APPROVE_HASH, timedOut: false };
  },
  async transferFrom() {
    transferFromCalls += 1;
    if (transferDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, transferDelayMs));
    if (transferTimeoutWithoutHash) {
      transferTimeoutWithoutHash = false;
      return { hash: "", timedOut: true };
    }
    if (transferShouldTimeout) {
      transferShouldTimeout = false;
      return { hash: PAY_HASH, timedOut: true };
    }
    return { hash: PAY_HASH, timedOut: false };
  },
  async transfer() {
    treasuryTransfers += 1;
    return { hash: LARGE_HASH, timedOut: false };
  },
  async confirm() {
    return fetchStatus;
  },
});

setCliRunner(async (args, input) => {
  calls.push({ args, input });
  if (args[0] === "--version") {
    return { status: 0, stdout: "stellar 30.1.0 (test)", stderr: "" };
  }
  assert.equal(args.includes("--network") || args[0] === "keys" || args[0] === "--version", true);
  if (args[0] !== "keys" && args[0] !== "--version") {
    assert.equal(args[args.indexOf("--network") + 1], "testnet");
  }
  if (args[0] === "keys" && args[1] === "public-key") {
    const name = args[2];
    const address = name === "treasury" ? TREASURY : name === "chispa" ? AGENT : SUPPLIER;
    return { status: 0, stdout: `${address}\n`, stderr: "" };
  }
  if (args[0] === "token" && args[1] === "decimals") return jsonOut({ decimals: 7 });
  if (args[0] === "token" && args[1] === "balance") return jsonOut({ balance: "10000000000" });
  if (args[0] === "token" && args[1] === "allowance") return jsonOut({ allowance: "5000000000" });
  if (args[0] === "token" && args[1] === "approve") return jsonOut({ tx_hash: APPROVE_HASH, result: null });
  if (args[0] === "ledger") return jsonOut({ sequence: 1000 });
  if (args[0] === "token" && args[1] === "transfer-from") {
    if (transferDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, transferDelayMs));
    if (transferTimeoutWithoutHash) {
      transferTimeoutWithoutHash = false;
      return { status: 124, stdout: "", stderr: "cli_timeout" };
    }
    if (transferShouldTimeout) {
      transferShouldTimeout = false;
      return {
        status: 124,
        stdout: "",
        stderr: `Signing transaction: ${PAY_HASH}\ncli_timeout`,
      };
    }
    return jsonOut({ tx_hash: PAY_HASH, result: null });
  }
  if (args[0] === "tx" && args[1] === "new" && args[2] === "payment") {
    assert.equal(args.includes("--build-only"), true);
    return { status: 0, stdout: `${UNSIGNED}\n`, stderr: "" };
  }
  if (args[0] === "tx" && args[1] === "sign") return { status: 0, stdout: `${SIGNED}\n`, stderr: "" };
  if (args[0] === "tx" && args[1] === "hash") return { status: 0, stdout: `${LARGE_HASH}\n`, stderr: "" };
  if (args[0] === "tx" && args[1] === "send") return jsonOut({ hash: LARGE_HASH, status: "SUCCESS" });
  if (args[0] === "tx" && args[1] === "fetch") {
    if (fetchStatus === "NOT_FOUND") {
      return { status: 1, stdout: "", stderr: "transaction not found on testnet network" };
    }
    return jsonOut({ status: "SUCCESS", successful: true });
  }
  return { status: 1, stdout: "", stderr: `unexpected ${args.join(" ")}` };
});

assert.equal(toSmallestUnit({ amountCents: 8000, decimals: 7, referencePerMxn: "1" }), 800_000_000n);
assert.equal(convertPayAmount({ amountCents: 8000, decimals: 7, referencePerMxn: "1" }).unitsText, "800000000");
assert.equal(needsMerchantApproval(8000), false);
assert.equal(needsMerchantApproval(15000), true);
assert.throws(() => convertPayAmount({ amountCents: 50001, decimals: 7, referencePerMxn: "1" }), /payment_cap_exceeded/);
assert.throws(() => convertPayAmount({ amountCents: 8000, decimals: 7, referencePerMxn: "2" }), /quote_exceeded/);
assert.throws(() => toSmallestUnit({ amountCents: 1, decimals: 7, referencePerMxn: "0.333333" }), /amount_not_exact/);

await assert.rejects(() => runStellar(["keys", "secret", "chispa"]), /cli_not_allowed|cli_arg_invalid/);
await assert.rejects(() => runStellar(["token", "transfer", "--id", "native"]), /cli_not_allowed/);
await assert.rejects(
  () => runStellar(["token", "balance", "--id", "native", "--account", TREASURY, "--network", "mainnet"]),
  /cli_network_locked/,
);
await assert.rejects(
  () => runStellar(["tx", "new", "payment", "--source", TREASURY, "--destination", SUPPLIER, "--amount", "1"]),
  /cli_payment_build_only/,
);

openDb(process.env.CHISPAZO_DB_PATH);
configureWriteAuth("127.0.0.1");

await assert.rejects(() => proposeRestock(), /sales_insufficient/);

for (let i = 0; i < 3; i++) {
  const issued = await issueReceivable({ merchantRef: "local_demo", amountCents: 10_000 });
  await simulateBankPayment({
    receivableId: issued.id,
    paymentRef: `pay_agent_${i}_xxxxxx`,
    paidCents: 10_000,
  });
  await allocateReceivable(issued.id);
}

const proposal = await proposeRestock();
assert.equal(proposal.status, "proposed");
assert.equal(proposal.amount_cents, 8000);
assert.equal(proposal.amount_units, "800000000");
assert.match(proposal.reason, /3 ventas/);

const allowance = await grantAgentAllowance();
assert.equal(allowance.allowance_units, "5000000000");
assert.equal(allowance.expiration_ledger, 1000 + 17_280);

transferShouldTimeout = true;
fetchStatus = "SUCCESS";
const paid = await payProposal(proposal.id);
assert.equal(paid.status, "paid");
assert.equal(paid.payment_tx_hash, PAY_HASH);
assert.equal(paid.spend_hash?.length, 64);
assert.equal(paid.record_tx_hash, null);

const report = accountingReport();
assert.equal(report.agent_spends.length, 1);
assert.equal(report.agent_spends[0]?.spend_hash, paid.spend_hash);
assert.equal(report.payments[0]?.spend_hash, paid.spend_hash);

const pendingProposal = await proposeRestock();
transferShouldTimeout = true;
fetchStatus = "NOT_FOUND";
const transfersBeforePending = transferFromCalls;
await assert.rejects(() => payProposal(pendingProposal.id), /payment_pending/);
const pendingRow = getAgentPayment(pendingProposal.id);
assert.equal(pendingRow?.status, "submitted");
assert.equal(pendingRow?.payment_tx_hash, PAY_HASH);
await assert.rejects(() => payProposal(pendingProposal.id), /payment_pending/);
assert.equal(transferFromCalls, transfersBeforePending + 1);
fetchStatus = "SUCCESS";
const recovered = await payProposal(pendingProposal.id);
assert.equal(recovered.status, "paid");
assert.equal(recovered.payment_tx_hash, PAY_HASH);

const quietProposal = await proposeRestock();
transferTimeoutWithoutHash = true;
const transfersBeforeQuiet = transferFromCalls;
await assert.rejects(() => payProposal(quietProposal.id), /payment_pending/);
const quietRow = getAgentPayment(quietProposal.id);
assert.equal(quietRow?.status, "submitted");
assert.equal(quietRow?.payment_tx_hash, null);
await assert.rejects(() => payProposal(quietProposal.id), /payment_pending/);
assert.equal(transferFromCalls, transfersBeforeQuiet + 1);
quietRow!.status = "failed";
updateAgentPayment(quietRow!);

const raceProposal = await proposeRestock();
transferDelayMs = 40;
const transfersBeforeRace = transferFromCalls;
const raced = await Promise.allSettled([payProposal(raceProposal.id), payProposal(raceProposal.id)]);
transferDelayMs = 0;
assert.equal(transferFromCalls, transfersBeforeRace + 1);
assert.equal(raced.filter((item) => item.status === "fulfilled").length >= 1, true);
assert.equal(getAgentPayment(raceProposal.id)?.status, "paid");

const large = await proposeRestock({ amountCents: 15_000, supplierId: "supplier-test" });
const waiting = await payProposal(large.id);
assert.equal(waiting.status, "awaiting_approval");
assert.equal(waiting.needs_approval, true);
await assert.rejects(() => payProposal(large.id), /approval_required/);
const approved = await approvePayment(large.id);
assert.equal(approved.status, "paid");
assert.equal(approved.payment_tx_hash, LARGE_HASH);
assert.equal(treasuryTransfers, 1);
const approvedAgain = await approvePayment(large.id);
assert.equal(approvedAgain.status, "paid");
assert.equal(treasuryTransfers, 1);
assert.equal(accountingReport().agent_spends.length, 4);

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

const page = await fetch(`${base}/chispa`);
assert.equal(page.status, 200);
const html = await page.text();
assert.match(html, /Agente de reabasto/);
assert.doesNotMatch(html, /test-write-token-32chars-ok/);

const denied = await fetch(`${base}/api/chispa/status`);
assert.equal(denied.status, 401);
const deniedReport = await fetch(`${base}/api/chispa/report`);
assert.equal(deniedReport.status, 401);

const ok = await fetch(`${base}/api/chispa/report`, {
  headers: { authorization: "Bearer test-write-token-32chars-ok" },
});
assert.equal(ok.status, 200);
const body = await ok.json() as { agent_spends: Array<{ spend_hash: string }> };
assert.equal(body.agent_spends.length, 4);

const httpProposal = await proposeRestock();
transferDelayMs = 40;
const transfersBeforeHttp = transferFromCalls;
const payHeaders = {
  authorization: "Bearer test-write-token-32chars-ok",
  "content-type": "application/json",
};
const httpPays = await Promise.all([
  fetch(`${base}/api/chispa/pay`, {
    method: "POST",
    headers: payHeaders,
    body: JSON.stringify({ payment_id: httpProposal.id }),
  }),
  fetch(`${base}/api/chispa/pay`, {
    method: "POST",
    headers: payHeaders,
    body: JSON.stringify({ payment_id: httpProposal.id }),
  }),
]);
transferDelayMs = 0;
assert.equal(transferFromCalls, transfersBeforeHttp + 1);
assert.equal(httpPays.some((res) => res.status === 200), true);
assert.equal(getAgentPayment(httpProposal.id)?.status, "paid");

assert.equal(calls.some((call) => call.args.includes("mainnet")), false);
assert.equal(transferFromCalls > 0, true);
assert.equal(treasuryTransfers, 1);

server.close();
closeDb();
console.log("OK chispa-agent");
