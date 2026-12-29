/**
 * Simulador local de pago bancario + registro de cuentas por cobrar.
 * Idempotente por payment_ref. No mueve dinero real.
 */
import { createHash, randomBytes } from "node:crypto";
import { Networks } from "@stellar/stellar-sdk";
import { allocateEtherfuse, etherfuseMode } from "./etherfuse.js";
import { quoteMxn, type MxnQuote } from "./quote.js";

export type ReceivableStatus = "issued" | "settled" | "allocated";

export type ReceivableRecord = {
  id: string;
  merchant_ref: string;
  amount_cents: number;
  status: ReceivableStatus;
  payment_ref: string | null;
  treasury_cents: number;
  tax_cents: number;
  quote: MxnQuote;
  etherfuse_mode: string | null;
  etherfuse_note: string | null;
  issued_at: string;
  settled_at: string | null;
  audit_hash: string;
  stellar_expert_url: string | null;
  chain_status: "local_only" | "submitted";
  chain_note: string;
};

type Store = {
  receivables: Map<string, ReceivableRecord>;
  payments: Map<string, string>;
};

const g = globalThis as typeof globalThis & { __chispazoStellar?: Store };

function store(): Store {
  if (!g.__chispazoStellar) {
    g.__chispazoStellar = { receivables: new Map(), payments: new Map() };
  }
  return g.__chispazoStellar;
}

function auditHash(parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex");
}

export const STELLAR_TESTNET_PASSPHRASE = Networks.TESTNET;

function expertUrl(): string | null {
  const contract = process.env.STELLAR_CONTRACT_ID?.trim() || "";
  if (!/^C[A-Z0-9]{55}$/.test(contract)) return null;
  return `https://stellar.expert/explorer/testnet/contract/${contract}`;
}

function chainNote(): { chain_status: "local_only" | "submitted"; chain_note: string } {
  const contract = process.env.STELLAR_CONTRACT_ID?.trim() || "";
  const secret = process.env.STELLAR_RELAYER_SECRET?.trim() || "";
  if (contract && secret) {
    return {
      chain_status: "local_only",
      chain_note:
        "Hay contrato y relayer configurados, pero este MVP registra el evento en el simulador. El envío firmado a Testnet queda pendiente de despliegue.",
    };
  }
  return {
    chain_status: "local_only",
    chain_note:
      "Sin contrato desplegado. El registro vive en el simulador local y no aparece en Stellar Expert.",
  };
}

function split(amountCents: number): { treasury_cents: number; tax_cents: number } {
  const tax = Math.trunc((amountCents * 1600) / 10000);
  return { tax_cents: tax, treasury_cents: amountCents - tax };
}

export async function issueReceivable(input: {
  merchantRef: string;
  amountCents: number;
}): Promise<ReceivableRecord> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > 5_000_000) {
    throw new Error("invalid_amount");
  }
  const merchant = input.merchantRef.trim().slice(0, 80) || "local_demo";
  const quote = await quoteMxn();
  const id = "rx_" + randomBytes(6).toString("hex");
  const issuedAt = new Date().toISOString();
  const chain = chainNote();
  const row: ReceivableRecord = {
    id,
    merchant_ref: merchant,
    amount_cents: input.amountCents,
    status: "issued",
    payment_ref: null,
    treasury_cents: 0,
    tax_cents: 0,
    quote,
    etherfuse_mode: null,
    etherfuse_note: null,
    issued_at: issuedAt,
    settled_at: null,
    audit_hash: auditHash([id, merchant, String(input.amountCents), quote.source, issuedAt]),
    stellar_expert_url: expertUrl(),
    ...chain,
  };
  store().receivables.set(id, row);
  return row;
}

export async function simulateBankPayment(input: {
  receivableId: string;
  paymentRef: string;
  paidCents: number;
}): Promise<ReceivableRecord> {
  const paymentRef = input.paymentRef.trim();
  if (paymentRef.length < 6 || paymentRef.length > 64) throw new Error("payment_ref_invalid");
  const existingId = store().payments.get(paymentRef);
  if (existingId) {
    const existing = store().receivables.get(existingId);
    if (!existing) throw new Error("receivable_not_found");
    if (existingId !== input.receivableId) throw new Error("payment_ref_used");
    return existing;
  }
  const row = store().receivables.get(input.receivableId);
  if (!row) throw new Error("receivable_not_found");
  if (row.status !== "issued") throw new Error("receivable_not_open");
  if (input.paidCents !== row.amount_cents) throw new Error("amount_mismatch");
  const parts = split(row.amount_cents);
  row.status = "settled";
  row.payment_ref = paymentRef;
  row.treasury_cents = parts.treasury_cents;
  row.tax_cents = parts.tax_cents;
  row.settled_at = new Date().toISOString();
  row.audit_hash = auditHash([
    row.id,
    paymentRef,
    String(row.amount_cents),
    String(row.treasury_cents),
    String(row.tax_cents),
    row.settled_at,
  ]);
  store().payments.set(paymentRef, row.id);
  return row;
}

export async function allocateReceivable(receivableId: string): Promise<ReceivableRecord> {
  const row = store().receivables.get(receivableId);
  if (!row) throw new Error("receivable_not_found");
  if (row.status === "allocated") return row;
  if (row.status !== "settled") throw new Error("receivable_not_settled");
  const allocation = await allocateEtherfuse({
    receivableId: row.id,
    treasuryCents: row.treasury_cents,
  });
  if (!allocation.accepted) throw new Error("etherfuse_rejected");
  row.status = "allocated";
  row.etherfuse_mode = allocation.mode;
  row.etherfuse_note = allocation.note;
  row.audit_hash = auditHash([row.audit_hash, allocation.mode, allocation.reference]);
  return row;
}

export function getReceivable(id: string): ReceivableRecord | null {
  return store().receivables.get(id) ?? null;
}

export function currentEtherfuseMode(): string {
  return etherfuseMode();
}
