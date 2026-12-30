/**
 * Cuentas por cobrar con simulador bancario y registro opcional en Testnet.
 * Idempotente por payment_ref. No mueve pesos reales.
 * En cadena solo se publican hashes con sal.
 */
import { createHash, randomBytes } from "node:crypto";
import { Networks } from "@stellar/stellar-sdk";
import {
  getAgentSpend,
  getReceivableRow,
  getReceiptPayload,
  hashSalt,
  insertAgentSpend,
  insertReceivable,
  operationsFor,
  paymentOwner,
  rememberPayment,
  saveReceiptPayload,
  updateAgentSpendTx,
  updateReceivable,
  type StoredReceivable,
} from "./db.js";
import { allocateEtherfuse, etherfuseMode } from "./etherfuse.js";
import { fiscalSplit, saltedHash, saltedHashHex } from "./hash.js";
import { quoteMxn, type MxnQuote } from "./quote.js";
import {
  chainConfigured,
  expertContractUrl,
  submitContractCall,
} from "./relayer.js";

export type ReceivableStatus = "issued" | "settled" | "allocated";

export type ChainOperation = {
  kind: string;
  tx_hash: string;
  stellar_expert_url: string;
  status: string;
};

export type ReceivableRecord = {
  id: string;
  merchant_ref: string;
  merchant_hash: string;
  amount_cents: number;
  status: ReceivableStatus;
  payment_ref: string | null;
  payment_hash: string | null;
  treasury_cents: number;
  tax_cents: number;
  tax_is_estimate: true;
  tax_note: string;
  quote: MxnQuote;
  etherfuse_mode: string | null;
  etherfuse_note: string | null;
  issued_at: string;
  settled_at: string | null;
  receipt_hash: string | null;
  audit_hash: string;
  stellar_expert_url: string | null;
  operations: ChainOperation[];
  chain_status: "local_only" | "pending" | "submitted";
  chain_note: string;
};

export const STELLAR_TESTNET_PASSPHRASE = Networks.TESTNET;

const TAX_NOTE =
  "Estimación sobre el total con IVA incluido: total * 16 / 116. No es un cálculo fiscal.";

function auditHash(parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex");
}

function contractExpertUrl(): string | null {
  const contract = process.env.STELLAR_CONTRACT_ID?.trim() || "";
  if (!/^C[A-Z0-9]{55}$/.test(contract)) return null;
  return expertContractUrl(contract);
}

function localChain(): { chain_status: "local_only" | "pending" | "submitted"; chain_note: string } {
  if (chainConfigured()) {
    return {
      chain_status: "pending",
      chain_note: "El registro local quedó guardado. Falta confirmar la llamada en Stellar Testnet.",
    };
  }
  return {
    chain_status: "local_only",
    chain_note:
      "Sin contrato desplegado o sin secreto de relayer. El registro vive en SQLite local.",
  };
}

function submittedChain(): { chain_status: "submitted"; chain_note: string } {
  return {
    chain_status: "submitted",
    chain_note: "La llamada se firmó, envió y confirmó en Stellar Testnet.",
  };
}

function toRecord(row: StoredReceivable): ReceivableRecord {
  const operations = operationsFor(row.id);
  const last = operations.at(-1);
  return {
    id: row.id,
    merchant_ref: row.merchant_ref,
    merchant_hash: row.merchant_hash,
    amount_cents: row.amount_cents,
    status: row.status,
    payment_ref: row.payment_ref,
    payment_hash: row.payment_hash,
    treasury_cents: row.treasury_cents,
    tax_cents: row.tax_cents,
    tax_is_estimate: true,
    tax_note: TAX_NOTE,
    quote: JSON.parse(row.quote_json) as MxnQuote,
    etherfuse_mode: row.etherfuse_mode,
    etherfuse_note: row.etherfuse_note,
    issued_at: row.issued_at,
    settled_at: row.settled_at,
    receipt_hash: row.receipt_hash,
    audit_hash: row.audit_hash,
    stellar_expert_url: last?.stellar_expert_url ?? contractExpertUrl(),
    operations,
    chain_status: row.chain_status,
    chain_note: row.chain_note,
  };
}

async function publish(method: string, args: Record<string, unknown>, receivableId: string | null) {
  if (!chainConfigured()) return null;
  return submitContractCall({ method, args, receivableId });
}

export async function issueReceivable(input: {
  merchantRef: string;
  amountCents: number;
}): Promise<ReceivableRecord> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > 5_000_000) {
    throw new Error("invalid_amount");
  }
  hashSalt();
  const merchant = input.merchantRef.trim().slice(0, 80) || "local_demo";
  const quote = await quoteMxn();
  const id = "rx_" + randomBytes(6).toString("hex");
  const issuedAt = new Date().toISOString();
  const merchantHash = saltedHashHex(merchant);
  const chain = localChain();
  const row: StoredReceivable = {
    id,
    merchant_ref: merchant,
    merchant_hash: merchantHash,
    amount_cents: input.amountCents,
    status: "issued",
    payment_ref: null,
    payment_hash: null,
    treasury_cents: 0,
    tax_cents: 0,
    tax_is_estimate: 1,
    quote_json: JSON.stringify(quote),
    etherfuse_mode: null,
    etherfuse_note: null,
    issued_at: issuedAt,
    settled_at: null,
    receipt_hash: null,
    audit_hash: auditHash([id, merchantHash, String(input.amountCents), quote.source, issuedAt]),
    ...chain,
  };
  insertReceivable(row);
  const published = await publish(
    "issue_receivable",
    {
      id,
      merchant_hash: saltedHash(merchant),
      amount_cents: BigInt(input.amountCents),
      quote_source: quote.source,
    },
    id,
  );
  if (published) {
    Object.assign(row, submittedChain());
    updateReceivable(row);
  }
  return toRecord(row);
}

export async function simulateBankPayment(input: {
  receivableId: string;
  paymentRef: string;
  paidCents: number;
}): Promise<ReceivableRecord> {
  const paymentRef = input.paymentRef.trim();
  if (paymentRef.length < 6 || paymentRef.length > 64) throw new Error("payment_ref_invalid");
  const existingId = paymentOwner(paymentRef);
  if (existingId && existingId !== input.receivableId) throw new Error("payment_ref_used");
  const row = getReceivableRow(input.receivableId);
  if (!row) throw new Error("receivable_not_found");
  if (existingId === input.receivableId && row.status !== "issued") return toRecord(row);
  if (row.status !== "issued") throw new Error("receivable_not_open");
  if (input.paidCents !== row.amount_cents) throw new Error("amount_mismatch");
  const paymentHash = saltedHash(paymentRef);
  const parts = fiscalSplit(row.amount_cents);
  row.payment_ref = paymentRef;
  row.payment_hash = paymentHash.toString("hex");
  row.treasury_cents = parts.treasury_cents;
  row.tax_cents = parts.tax_cents;
  row.tax_is_estimate = 1;
  const pending = localChain();
  row.chain_status = pending.chain_status;
  row.chain_note = pending.chain_note;
  updateReceivable(row);
  if (!existingId) rememberPayment(paymentRef, row.id);
  const published = await publish(
    "settle_and_split",
    {
      id: row.id,
      payment_hash: paymentHash,
      paid_cents: BigInt(input.paidCents),
    },
    row.id,
  );
  row.status = "settled";
  row.settled_at = new Date().toISOString();
  if (published) Object.assign(row, submittedChain());
  else Object.assign(row, localChain());
  row.audit_hash = auditHash([
    row.id,
    row.payment_hash,
    String(row.amount_cents),
    String(row.treasury_cents),
    String(row.tax_cents),
    row.settled_at,
  ]);
  updateReceivable(row);
  return toRecord(row);
}

export async function allocateReceivable(receivableId: string): Promise<ReceivableRecord> {
  const row = getReceivableRow(receivableId);
  if (!row) throw new Error("receivable_not_found");
  if (row.status === "allocated") return toRecord(row);
  if (row.status !== "settled") throw new Error("receivable_not_settled");
  const allocation = await allocateEtherfuse({
    receivableId: row.id,
    treasuryCents: row.treasury_cents,
  });
  if (!allocation.accepted) throw new Error("etherfuse_rejected");
  row.etherfuse_mode = allocation.mode;
  row.etherfuse_note = allocation.note;
  const pending = localChain();
  row.chain_status = pending.chain_status;
  row.chain_note = pending.chain_note;
  updateReceivable(row);
  const published = await publish(
    "allocate_to_etherfuse",
    { id: row.id, mode: allocation.mode },
    row.id,
  );
  row.status = "allocated";
  if (published) Object.assign(row, submittedChain());
  else Object.assign(row, localChain());
  row.audit_hash = auditHash([row.audit_hash, allocation.mode, allocation.reference]);
  updateReceivable(row);
  return toRecord(row);
}

export async function attachReceipt(input: {
  receivableId: string;
  receiptPayload: string;
}): Promise<ReceivableRecord> {
  const row = getReceivableRow(input.receivableId);
  if (!row) throw new Error("receivable_not_found");
  if (row.status === "issued") throw new Error("receivable_not_settled");
  const receiptHash = saltedHash(input.receiptPayload);
  const hex = receiptHash.toString("hex");
  if (row.receipt_hash && row.receipt_hash !== hex) throw new Error("receipt_already_set");
  if (!row.receipt_hash) {
    row.receipt_hash = hex;
    row.audit_hash = auditHash([row.audit_hash, hex]);
    const pending = localChain();
    row.chain_status = pending.chain_status;
    row.chain_note = pending.chain_note;
    updateReceivable(row);
    saveReceiptPayload(row.id, input.receiptPayload);
  } else if (!getReceiptPayload(row.id)) {
    saveReceiptPayload(row.id, input.receiptPayload);
  }
  if (chainConfigured() && row.chain_status !== "submitted") {
    const published = await publish("attach_receipt", { id: row.id, receipt_hash: receiptHash }, row.id);
    if (published) {
      Object.assign(row, submittedChain());
      updateReceivable(row);
    }
  }
  return toRecord(row);
}

export async function recordAgentSpend(input: {
  spendRef: string;
  payeeRef: string;
  amountCents: number;
}): Promise<{ spend_hash: string; payee_hash: string; amount_cents: number; tx_hash: string | null }> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > 5_000_000) {
    throw new Error("invalid_amount");
  }
  const spendHash = saltedHash(input.spendRef);
  const payeeHash = saltedHash(input.payeeRef);
  const spendHex = spendHash.toString("hex");
  const payeeHex = payeeHash.toString("hex");
  const existing = getAgentSpend(spendHex);
  if (existing?.tx_hash) {
    return {
      spend_hash: existing.spend_hash,
      payee_hash: existing.payee_hash,
      amount_cents: existing.amount_cents,
      tx_hash: existing.tx_hash,
    };
  }
  if (!existing) {
    insertAgentSpend({
      spendHash: spendHex,
      payeeHash: payeeHex,
      amountCents: input.amountCents,
      txHash: null,
      expertUrl: null,
    });
  }
  const published = await publish(
    "record_agent_spend",
    {
      spend_hash: spendHash,
      payee_hash: payeeHash,
      amount_cents: BigInt(input.amountCents),
    },
    null,
  );
  if (published) {
    updateAgentSpendTx({
      spendHash: spendHex,
      txHash: published.hash,
      expertUrl: published.stellar_expert_url,
    });
  }
  return {
    spend_hash: spendHex,
    payee_hash: payeeHex,
    amount_cents: input.amountCents,
    tx_hash: published?.hash ?? null,
  };
}

export function getReceivable(id: string): ReceivableRecord | null {
  const row = getReceivableRow(id);
  return row ? toRecord(row) : null;
}

export function currentEtherfuseMode(): string {
  return etherfuseMode();
}
