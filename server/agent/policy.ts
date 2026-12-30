/**
 * Política del servidor para gastos de ChIspA.
 * El tope por pago, la lista de proveedores y la conversión viven aquí.
 * El allowance on-chain sigue siendo el límite que aplica la red.
 */
import { identityAddress } from "./stellar-cli.js";
import { toSmallestUnit, unitsToString } from "./units.js";

export type Supplier = {
  id: string;
  address: string;
};

const ACCOUNT_RE = /^G[A-Z0-9]{55}$/;
const ID_RE = /^[a-z][a-z0-9-]{0,31}$/;

function envInt(name: string, fallback: number): number {
  const raw = Number(process.env[name] || "");
  if (Number.isInteger(raw) && raw > 0) return raw;
  return fallback;
}

export function agentConfig() {
  return {
    tokenId: process.env.CHISPAZO_AGENT_TOKEN?.trim() || "native",
    treasuryIdentity: process.env.CHISPAZO_TREASURY_IDENTITY?.trim() || "treasury",
    agentIdentity: process.env.CHISPAZO_AGENT_IDENTITY?.trim() || "chispa",
    maxPayCents: envInt("CHISPAZO_AGENT_MAX_PAY_CENTS", 50_000),
    approvalCents: envInt("CHISPAZO_AGENT_APPROVAL_CENTS", 10_000),
    restockCents: envInt("CHISPAZO_AGENT_RESTOCK_CENTS", 8_000),
    minSales: envInt("CHISPAZO_AGENT_MIN_SALES", 3),
    allowanceUnits: process.env.CHISPAZO_AGENT_ALLOWANCE_UNITS?.trim() || "5000000000",
    allowanceLedgers: envInt("CHISPAZO_AGENT_ALLOWANCE_LEDGERS", 17_280),
  };
}

export function parseAllowlist(raw = process.env.CHISPAZO_SUPPLIER_ALLOWLIST || ""): Supplier[] {
  const items: Supplier[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [idOrAddress, maybeAddress] = trimmed.split(":").map((value) => value.trim());
    if (maybeAddress && ID_RE.test(idOrAddress || "") && ACCOUNT_RE.test(maybeAddress)) {
      items.push({ id: idOrAddress!, address: maybeAddress });
      continue;
    }
    if (ACCOUNT_RE.test(trimmed)) {
      items.push({ id: trimmed, address: trimmed });
      continue;
    }
    if (ID_RE.test(trimmed)) {
      items.push({ id: trimmed, address: "" });
    }
  }
  return items;
}

export async function resolveSuppliers(): Promise<Supplier[]> {
  const configured = parseAllowlist();
  const fallbackId = process.env.CHISPAZO_SUPPLIER_IDENTITY?.trim() || "supplier-test";
  const source = configured.length > 0 ? configured : [{ id: fallbackId, address: "" }];
  const resolved: Supplier[] = [];
  for (const item of source) {
    if (item.address) {
      resolved.push(item);
      continue;
    }
    const address = await identityAddress(item.id);
    resolved.push({ id: item.id, address });
  }
  return resolved;
}

export async function requireSupplier(supplierId: string): Promise<Supplier> {
  const id = supplierId.trim();
  const suppliers = await resolveSuppliers();
  const found = suppliers.find((item) => item.id === id || item.address === id);
  if (!found) throw new Error("supplier_not_allowed");
  if (!ACCOUNT_RE.test(found.address)) throw new Error("supplier_invalid");
  return found;
}

export function assertPaymentCap(amountCents: number) {
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("invalid_amount");
  if (amountCents > agentConfig().maxPayCents) throw new Error("payment_cap_exceeded");
}

export function needsMerchantApproval(amountCents: number): boolean {
  return amountCents > agentConfig().approvalCents;
}

export function convertPayAmount(input: {
  amountCents: number;
  decimals: number;
  referencePerMxn: string;
}): { units: bigint; unitsText: string } {
  assertPaymentCap(input.amountCents);
  const units = toSmallestUnit(input);
  return { units, unitsText: unitsToString(units) };
}
