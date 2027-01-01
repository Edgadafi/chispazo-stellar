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
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-propose-nocli-")), "agent.sqlite");
process.env.CHISPAZO_AGENT_MIN_SALES = "3";
process.env.CHISPAZO_AGENT_RESTOCK_CENTS = "8000";
process.env.CHISPAZO_AGENT_MAX_PAY_CENTS = "50000";
process.env.CHISPAZO_AGENT_MAX_REFERENCE_PER_MXN = "1";
process.env.CHISPAZO_SUPPLIER_ALLOWLIST = `supplier-test:G${"C".repeat(55)}`;
process.env.STELLAR_CLI_BIN = "/nonexistent/stellar-cli-missing";

const { readDecimals, runStellar, setCliRunner } = await import("../server/agent/stellar-cli.js");
const { setTokenReader } = await import("../server/agent/token-rpc.js");
const { closeDb, openDb } = await import("../server/db.js");
const { allocateReceivable, issueReceivable, simulateBankPayment } = await import("../server/flow.js");
const { proposeRestock } = await import("../server/agent/chispa.js");

setTokenReader(null);
setCliRunner(null);

await assert.rejects(() => runStellar(["--version"]), /ENOENT|spawn/);
assert.equal(await readDecimals("native"), 7);

openDb(process.env.CHISPAZO_DB_PATH);

for (let i = 0; i < 3; i++) {
  const issued = await issueReceivable({ merchantRef: "local_demo", amountCents: 10_000 });
  await simulateBankPayment({
    receivableId: issued.id,
    paymentRef: `pay_nocli_${i}_xxxx`,
    paidCents: 10_000,
  });
  await allocateReceivable(issued.id);
}

const proposal = await proposeRestock();
assert.equal(proposal.status, "proposed");
assert.equal(proposal.decimals, 7);
assert.equal(proposal.amount_cents, 8000);
assert.equal(proposal.supplier_id, "supplier-test");

process.env.CHISPAZO_SUPPLIER_ALLOWLIST = "";
const { resolveSuppliers } = await import("../server/agent/policy.js");
await assert.rejects(() => resolveSuppliers(), (err: unknown) => {
  assert.equal(err instanceof Error ? err.message : "", "supplier_unavailable");
  assert.doesNotMatch(err instanceof Error ? err.message : "", /ENOENT|spawn stellar/);
  return true;
});

closeDb();
console.log("OK propose-no-cli");
