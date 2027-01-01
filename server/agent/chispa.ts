/**
 * ChIspA propone reabasto después de varias ventas y paga a un proveedor de prueba.
 * La tesorería conserva los fondos. El agente gasta con transfer-from.
 * Los pagos grandes esperan la aprobación del comercio.
 */
import { randomBytes } from "node:crypto";
import {
  countSettledSales,
  claimAgentPayment,
  getAgentPayment,
  insertAgentPayment,
  latestOpenProposal,
  listAgentPayments,
  listAgentSpends,
  updateAgentPayment,
  type StoredAgentPayment,
} from "../db.js";
import { checkpointPersistedDb } from "../blob-persist.js";
import { recordAgentSpend } from "../flow.js";
import { t } from "../lang.js";
import { quoteMxn } from "../quote.js";
import { expertTxUrl } from "../relayer.js";
import {
  agentConfig,
  convertPayAmount,
  needsMerchantApproval,
  requireSupplier,
  resolveSuppliers,
} from "./policy.js";
import { agentAddress, treasuryAddress } from "./accounts.js";
import {
  approveAllowance,
  canWriteWithSdk,
  confirmPayment,
  requireSdkWrites,
  transferFromAllowance,
  transferFromTreasury,
} from "./token-write.js";
import {
  confirmBeforeRetry,
  hashFromCliOutput,
  latestLedger,
  readAllowance,
  readBalance,
  readDecimals,
  runStellar,
  runStellarOk,
} from "./stellar-cli.js";

export type AgentPaymentView = {
  id: string;
  supplier_id: string;
  supplier_address: string;
  amount_cents: number;
  amount_units: string;
  decimals: number;
  quote_source: string;
  reference_per_mxn: string;
  reason: string;
  status: StoredAgentPayment["status"];
  payment_tx_hash: string | null;
  spend_hash: string | null;
  payee_hash: string | null;
  record_tx_hash: string | null;
  stellar_expert_url: string | null;
  created_at: string;
  paid_at: string | null;
  needs_approval: boolean;
};

function toView(row: StoredAgentPayment): AgentPaymentView {
  return {
    id: row.id,
    supplier_id: row.supplier_id,
    supplier_address: row.supplier_address,
    amount_cents: row.amount_cents,
    amount_units: row.amount_units,
    decimals: row.decimals,
    quote_source: row.quote_source,
    reference_per_mxn: row.reference_per_mxn,
    reason: row.reason,
    status: row.status,
    payment_tx_hash: row.payment_tx_hash,
    spend_hash: row.spend_hash,
    payee_hash: row.payee_hash,
    record_tx_hash: row.record_tx_hash,
    stellar_expert_url: row.stellar_expert_url,
    created_at: row.created_at,
    paid_at: row.paid_at,
    needs_approval: row.status === "awaiting_approval",
  };
}

function publicPayment(row: StoredAgentPayment): AgentPaymentView {
  return toView(row);
}

export async function agentStatus() {
  const cfg = agentConfig();
  const sales = countSettledSales();
  let treasury = "";
  let agent = "";
  let decimals: number | null = null;
  let treasuryBalance: string | null = null;
  let allowance: string | null = null;
  let suppliers: Array<{ id: string; address: string }> = [];
  let cli_ready = false;
  let cli_note = t(
    "stellar-cli 30.1 no está listo o faltan identidades de Testnet.",
    "stellar-cli 30.1 is not ready, or Testnet identities are missing.",
  );
  try {
    treasury = await treasuryAddress();
    agent = await agentAddress();
    decimals = await readDecimals(cfg.tokenId);
    treasuryBalance = await readBalance(cfg.tokenId, treasury);
    allowance = await readAllowance(cfg.tokenId, treasury, agent);
    suppliers = await resolveSuppliers();
    cli_ready = true;
    cli_note = t(
      "Lecturas de saldo, decimales y allowance en Stellar Testnet.",
      "Balance, decimals, and allowance reads on Stellar Testnet.",
    );
  } catch (err) {
    cli_note = err instanceof Error ? err.message : cli_note;
  }
  return {
    sales_settled: sales,
    min_sales: cfg.minSales,
    can_propose: sales >= cfg.minSales,
    restock_cents: cfg.restockCents,
    max_pay_cents: cfg.maxPayCents,
    approval_cents: cfg.approvalCents,
    token_id: cfg.tokenId,
    treasury_identity: cfg.treasuryIdentity,
    agent_identity: cfg.agentIdentity,
    treasury_address: treasury || null,
    agent_address: agent || null,
    decimals,
    treasury_balance_units: treasuryBalance,
    allowance_units: allowance,
    suppliers,
    open_payment: latestOpenProposal() ? publicPayment(latestOpenProposal()!) : null,
    cli_ready,
    cli_note,
  };
}

export async function grantAgentAllowance() {
  const cfg = agentConfig();
  if (!/^[0-9]+$/.test(cfg.allowanceUnits) || cfg.allowanceUnits === "0") {
    throw new Error("allowance_invalid");
  }
  const treasury = await treasuryAddress();
  const agent = await agentAddress();
  await readBalance(cfg.tokenId, agent);
  const sequence = await latestLedger();
  const expiration = sequence + cfg.allowanceLedgers;
  if (process.env.VERCEL) requireSdkWrites();
  if (canWriteWithSdk()) {
    const written = await approveAllowance({
      tokenId: cfg.tokenId,
      from: treasury,
      spender: agent,
      amount: cfg.allowanceUnits,
      expirationLedger: expiration,
    });
    if (written.timedOut) {
      const checked = await confirmPayment(written.hash);
      if (checked !== "SUCCESS") throw new Error(`payment_pending:${written.hash}`);
    }
  } else {
    await runStellarOk([
      "token",
      "approve",
      "--id",
      cfg.tokenId,
      "--from",
      cfg.treasuryIdentity,
      "--spender",
      agent,
      "--amount",
      cfg.allowanceUnits,
      "--expiration-ledger",
      String(expiration),
      "--output",
      "json",
    ]);
  }
  const allowance = await readAllowance(cfg.tokenId, treasury, agent);
  return {
    spender: agent,
    allowance_units: allowance,
    expiration_ledger: expiration,
  };
}

export async function proposeRestock(input?: { supplierId?: string; amountCents?: number }) {
  const cfg = agentConfig();
  const sales = countSettledSales();
  if (sales < cfg.minSales) throw new Error("sales_insufficient");
  const open = latestOpenProposal();
  if (open) return publicPayment(open);

  const supplier = await requireSupplier(input?.supplierId || (await resolveSuppliers())[0]?.id || "");
  const amountCents = input?.amountCents ?? cfg.restockCents;
  const decimals = await readDecimals(cfg.tokenId);
  const quote = await quoteMxn();
  const converted = convertPayAmount({
    amountCents,
    decimals,
    referencePerMxn: quote.reference_per_mxn,
  });
  const id = "pay_" + randomBytes(6).toString("hex");
  const row: StoredAgentPayment = {
    id,
    spend_ref: id,
    supplier_id: supplier.id,
    supplier_address: supplier.address,
    amount_cents: amountCents,
    amount_units: converted.unitsText,
    decimals,
    quote_source: quote.source,
    reference_per_mxn: quote.reference_per_mxn,
    reason: t(
      `Después de ${sales} ventas, reabastecer insumos con ${supplier.id}.`,
      `After ${sales} sales, restock supplies with ${supplier.id}.`,
    ),
    status: "proposed",
    unsigned_xdr: null,
    payment_tx_hash: null,
    spend_hash: null,
    payee_hash: null,
    record_tx_hash: null,
    stellar_expert_url: null,
    created_at: new Date().toISOString(),
    paid_at: null,
  };
  insertAgentPayment(row);
  return publicPayment(row);
}

async function sendPayment(start: () => Promise<{ hash: string; timedOut: boolean }>): Promise<{
  hash: string;
  timedOut: boolean;
}> {
  const first = await start();
  if (first.timedOut && !first.hash) throw new Error("payment_unconfirmed");
  if (!first.hash) throw new Error("payment_hash_missing");
  return first;
}

async function confirmSentPayment(hash: string, timedOut: boolean): Promise<string> {
  if (!timedOut) return hash;
  const checked = await confirmSubmitted(hash);
  if (checked === "SUCCESS") return hash;
  if (checked === "FAILED") throw new Error("payment_failed");
  throw new Error(`payment_pending:${hash}`);
}

function definitePreSubmitFailure(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /simulation failed|not enough allowance|cli_not_allowed|cli_arg_invalid|identity_missing|cli_version_required/i.test(
    message,
  );
}

function releaseClaim(row: StoredAgentPayment) {
  row.status = "proposed";
  row.payment_tx_hash = null;
  updateAgentPayment(row);
}

function pendingHash(err: unknown): string | null {
  const message = err instanceof Error ? err.message : "";
  const match = message.match(/^payment_pending:([0-9a-f]{64})$/i);
  return match?.[1]?.toLowerCase() || null;
}

function rememberPending(row: StoredAgentPayment, hash: string) {
  row.status = "submitted";
  row.payment_tx_hash = hash;
  row.stellar_expert_url = expertTxUrl(hash);
  updateAgentPayment(row);
}

async function confirmSubmitted(hash: string): Promise<"SUCCESS" | "FAILED" | "NOT_FOUND"> {
  if (canWriteWithSdk()) return confirmPayment(hash);
  return confirmBeforeRetry(hash);
}

async function confirmStoredPayment(row: StoredAgentPayment): Promise<"SUCCESS" | "FAILED" | "NOT_FOUND"> {
  if (!row.payment_tx_hash) throw new Error("payment_hash_missing");
  const checked = await confirmSubmitted(row.payment_tx_hash);
  if (checked === "FAILED") {
    row.status = "failed";
    updateAgentPayment(row);
    throw new Error("payment_failed");
  }
  return checked;
}

async function payWithAllowance(row: StoredAgentPayment): Promise<{ hash: string; timedOut: boolean }> {
  const cfg = agentConfig();
  const treasury = await treasuryAddress();
  const agent = await agentAddress();
  const runOnce = async () => {
    if (process.env.VERCEL) requireSdkWrites();
    if (canWriteWithSdk()) {
      return transferFromAllowance({
        tokenId: cfg.tokenId,
        spender: agent,
        from: treasury,
        to: row.supplier_address,
        amount: row.amount_units,
      });
    }
    try {
      const result = await runStellarOk([
        "token",
        "transfer-from",
        "--id",
        cfg.tokenId,
        "--spender",
        cfg.agentIdentity,
        "--from",
        treasury,
        "--to",
        row.supplier_address,
        "--amount",
        row.amount_units,
      ]);
      return { hash: hashFromCliOutput(result.stdout, result.stderr), timedOut: false };
    } catch (err) {
      const cli = (err as { cli?: { stdout: string; stderr: string; status?: number } }).cli;
      const message = err instanceof Error ? err.message : "";
      const hash = cli ? hashFromCliOutput(cli.stdout, cli.stderr) : "";
      const ambiguous =
        cli?.status === 124 ||
        /timeout|expired|pending|cli_timeout|try_again|connection/i.test(message + (cli?.stderr || "") + (cli?.stdout || ""));
      if (ambiguous) return { hash, timedOut: true };
      throw err;
    }
  };
  return sendPayment(runOnce);
}

async function buildLargePayment(row: StoredAgentPayment): Promise<string> {
  if (process.env.VERCEL) requireSdkWrites();
  if (canWriteWithSdk()) return "sdk";
  const cfg = agentConfig();
  const treasury = await treasuryAddress();
  const built = await runStellarOk([
    "tx",
    "new",
    "payment",
    "--source",
    treasury,
    "--destination",
    row.supplier_address,
    "--amount",
    row.amount_units,
    "--asset",
    cfg.tokenId === "native" ? "native" : cfg.tokenId,
    "--build-only",
  ]);
  const xdr = built.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => /^[A-Za-z0-9+/=]+$/.test(line) && line.length > 20);
  if (!xdr) throw new Error("payment_xdr_missing");
  return xdr;
}

async function submitApprovedPayment(row: StoredAgentPayment): Promise<{ hash: string; timedOut: boolean }> {
  if (process.env.VERCEL) requireSdkWrites();
  if (canWriteWithSdk()) {
    const cfg = agentConfig();
    const treasury = await treasuryAddress();
    return sendPayment(() => transferFromTreasury({
      tokenId: cfg.tokenId,
      from: treasury,
      to: row.supplier_address,
      amount: row.amount_units,
    }));
  }
  if (!row.unsigned_xdr) throw new Error("payment_xdr_missing");
  const cfg = agentConfig();
  const signed = await runStellarOk(
    ["tx", "sign", "--sign-with-key", cfg.treasuryIdentity],
    row.unsigned_xdr,
  );
  const signedXdr = signed.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => /^[A-Za-z0-9+/=]+$/.test(line) && line.length > 20);
  if (!signedXdr) throw new Error("payment_sign_failed");
  const hashed = await runStellarOk(["tx", "hash"], signedXdr);
  const hash = hashFromCliOutput(hashed.stdout, hashed.stderr);
  if (!hash) throw new Error("payment_hash_missing");

  const sendOnce = async () => {
    const sent = await runStellar(["tx", "send"], signedXdr);
    if (sent.status === 0) return { hash: hashFromCliOutput(sent.stdout, sent.stderr) || hash, timedOut: false };
    const text = `${sent.stderr}\n${sent.stdout}`;
    if (sent.status === 124 || /timeout|expired|pending|cli_timeout/i.test(text)) {
      return { hash, timedOut: true };
    }
    throw new Error(`cli_failed:${text.trim().slice(0, 500)}`);
  };

  return sendPayment(sendOnce);
}

async function settlePaid(row: StoredAgentPayment, paymentHash: string): Promise<AgentPaymentView> {
  row.status = "submitted";
  row.payment_tx_hash = paymentHash;
  row.stellar_expert_url = expertTxUrl(paymentHash);
  updateAgentPayment(row);
  const recorded = await recordAgentSpend({
    spendRef: row.spend_ref,
    payeeRef: row.supplier_address,
    amountCents: row.amount_cents,
  });
  row.status = "paid";
  row.spend_hash = recorded.spend_hash;
  row.payee_hash = recorded.payee_hash;
  row.record_tx_hash = recorded.tx_hash;
  row.paid_at = new Date().toISOString();
  if (recorded.tx_hash) row.stellar_expert_url = expertTxUrl(recorded.tx_hash);
  updateAgentPayment(row);
  return publicPayment(row);
}

export async function payProposal(paymentId: string): Promise<AgentPaymentView> {
  const row = getAgentPayment(paymentId);
  if (!row) throw new Error("payment_not_found");
  if (row.status === "paid") return publicPayment(row);
  if (row.status === "awaiting_approval") throw new Error("approval_required");
  if (row.status !== "proposed" && row.status !== "submitted") throw new Error("payment_not_payable");
  await requireSupplier(row.supplier_id);
  convertPayAmount({
    amountCents: row.amount_cents,
    decimals: row.decimals,
    referencePerMxn: row.reference_per_mxn,
  });

  if (row.status === "submitted") {
    if (!row.payment_tx_hash) throw new Error("payment_pending");
    const checked = await confirmStoredPayment(row);
    if (checked === "SUCCESS") return settlePaid(row, row.payment_tx_hash);
    throw new Error(`payment_pending:${row.payment_tx_hash}`);
  }

  if (needsMerchantApproval(row.amount_cents)) {
    if (!claimAgentPayment(row.id, "proposed", "awaiting_approval")) {
      const latest = getAgentPayment(row.id);
      if (latest?.status === "awaiting_approval") return publicPayment(latest);
      throw new Error("payment_pending");
    }
    row.status = "awaiting_approval";
    try {
      row.unsigned_xdr = await buildLargePayment(row);
    } catch (err) {
      row.status = "proposed";
      row.unsigned_xdr = null;
      updateAgentPayment(row);
      throw err;
    }
    updateAgentPayment(row);
    return publicPayment(row);
  }

  if (!claimAgentPayment(row.id, "proposed", "submitted")) {
    const latest = getAgentPayment(row.id);
    if (latest?.status === "paid") return publicPayment(latest);
    throw new Error("payment_pending");
  }
  row.status = "submitted";
  updateAgentPayment(row);
  await checkpointPersistedDb();

  try {
    const sent = await payWithAllowance(row);
    rememberPending(row, sent.hash);
    await checkpointPersistedDb();
    const hash = await confirmSentPayment(sent.hash, sent.timedOut);
    return settlePaid(row, hash);
  } catch (err) {
    const hash = pendingHash(err);
    if (hash) {
      rememberPending(row, hash);
      await checkpointPersistedDb();
      throw err;
    }
    if (definitePreSubmitFailure(err)) {
      releaseClaim(row);
      await checkpointPersistedDb();
      throw err;
    }
    throw new Error("payment_pending");
  }
}

export async function approvePayment(paymentId: string): Promise<AgentPaymentView> {
  const row = getAgentPayment(paymentId);
  if (!row) throw new Error("payment_not_found");
  if (row.status === "paid") return publicPayment(row);
  if (row.status !== "awaiting_approval" && row.status !== "submitted") {
    throw new Error("approval_not_pending");
  }
  await requireSupplier(row.supplier_id);
  if (!needsMerchantApproval(row.amount_cents) && row.status !== "submitted") {
    throw new Error("approval_not_required");
  }
  if (row.status === "submitted") {
    if (!row.payment_tx_hash) throw new Error("payment_pending");
    const checked = await confirmStoredPayment(row);
    if (checked === "SUCCESS") return settlePaid(row, row.payment_tx_hash);
    throw new Error(`payment_pending:${row.payment_tx_hash}`);
  }
  if (!claimAgentPayment(row.id, "awaiting_approval", "submitted")) {
    const latest = getAgentPayment(row.id);
    if (latest?.status === "paid") return publicPayment(latest);
    throw new Error("payment_pending");
  }
  row.status = "submitted";
  updateAgentPayment(row);
  await checkpointPersistedDb();
  try {
    const sent = await submitApprovedPayment(row);
    rememberPending(row, sent.hash);
    await checkpointPersistedDb();
    const hash = await confirmSentPayment(sent.hash, sent.timedOut);
    return settlePaid(row, hash);
  } catch (err) {
    const hash = pendingHash(err);
    if (hash) {
      rememberPending(row, hash);
      await checkpointPersistedDb();
      throw err;
    }
    if (definitePreSubmitFailure(err)) {
      row.status = "awaiting_approval";
      row.payment_tx_hash = null;
      updateAgentPayment(row);
      await checkpointPersistedDb();
      throw err;
    }
    throw new Error("payment_pending");
  }
}

export function accountingReport() {
  const payments = listAgentPayments().map(publicPayment);
  const spends = listAgentSpends();
  return {
    sales_settled: countSettledSales(),
    agent_spends: spends.map((spend) => ({
      spend_hash: spend.spend_hash,
      payee_hash: spend.payee_hash,
      amount_cents: spend.amount_cents,
      recorded_at: spend.recorded_at,
      tx_hash: spend.tx_hash,
      stellar_expert_url: spend.stellar_expert_url,
    })),
    payments,
    note: t(
      "Cada gasto del agente queda ligado a su hash. El reporte no incluye nombres ni teléfonos.",
      "Each agent spend is tied to its hash. The report does not include names or phone numbers.",
    ),
  };
}
