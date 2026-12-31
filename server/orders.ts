/**
 * Pedidos del cliente y cobros con vencimiento.
 * El total se calcula aquí. Nombres y teléfonos no salen de SQLite.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  getCustomerOrder,
  getCustomerOrderByReceivable,
  getCustomerSessionById,
  getOpenOrderForSession,
  insertCustomerOrder,
  updateCustomerOrder,
  type CustomerOrder,
} from "./db.js";
import { attachReceipt, getReceivable, issueReceivable, simulateBankPayment } from "./flow.js";
import { currentLang, localeTag } from "./lang.js";
import { publicLimits, takeLimit } from "./limits.js";
import { beginPublicRelayerJob, chainConfigured, endPublicRelayerJob } from "./relayer.js";

export type CatalogItem = {
  sku: string;
  n: number;
  name: string;
  price_cents: number;
};

export const CATALOG: CatalogItem[] = [
  { sku: "cafe", n: 1, name: "Café de olla", price_cents: 3500 },
  { sku: "concha", n: 2, name: "Concha", price_cents: 1800 },
  { sku: "jamaica", n: 3, name: "Agua de jamaica", price_cents: 2200 },
  { sku: "combo", n: 4, name: "Combo desayuno", price_cents: 6500 },
];

const CATALOG_EN: Record<string, string> = {
  cafe: "Pot coffee",
  concha: "Concha",
  jamaica: "Hibiscus water",
  combo: "Breakfast combo",
};

export function displayItemName(name: string): string {
  if (currentLang() !== "en") return name;
  const item = CATALOG.find((row) => row.name === name);
  return (item && CATALOG_EN[item.sku]) || name;
}

export type CartLine = { sku: string; qty: number };

export type PublicCharge = {
  order_id: string;
  receivable_id: string;
  amount_cents: number;
  items: Array<{ name: string; qty: number; unit_cents: number; line_cents: number }>;
  status: "open" | "paid" | "expired";
  expires_at: string;
  expired: boolean;
  paid_at: string | null;
  receipt: string | null;
  stellar_expert_url: string | null;
  tax_cents: number | null;
  treasury_cents: number | null;
  tax_is_estimate: true | null;
};

const DEFAULT_TTL_MS = 15 * 60 * 1000;

export function chargeTtlMs(): number {
  const raw = Number(process.env.CHISPAZO_CHARGE_TTL_SECONDS || "");
  if (Number.isInteger(raw) && raw > 0 && raw <= 86_400) return raw * 1000;
  return DEFAULT_TTL_MS;
}

export function catalogBySku(sku: string): CatalogItem | undefined {
  return CATALOG.find((item) => item.sku === sku);
}

export function catalogByNumber(n: number): CatalogItem | undefined {
  return CATALOG.find((item) => item.n === n);
}

export function priceCart(lines: CartLine[]): {
  items: PublicCharge["items"];
  total_cents: number;
} {
  const merged = new Map<string, number>();
  for (const line of lines) {
    const item = catalogBySku(line.sku);
    if (!item) throw new Error("unknown_item");
    if (!Number.isInteger(line.qty) || line.qty <= 0 || line.qty > 20) throw new Error("invalid_qty");
    merged.set(item.sku, (merged.get(item.sku) || 0) + line.qty);
  }
  if (merged.size === 0) throw new Error("empty_cart");
  const items = [...merged.entries()].map(([sku, qty]) => {
    const item = catalogBySku(sku)!;
    if (qty > 20) throw new Error("invalid_qty");
    return {
      name: item.name,
      qty,
      unit_cents: item.price_cents,
      line_cents: item.price_cents * qty,
    };
  });
  const total_cents = items.reduce((sum, item) => sum + item.line_cents, 0);
  if (total_cents <= 0 || total_cents > 5_000_000) throw new Error("invalid_amount");
  return { items, total_cents };
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function tokensMatch(presented: string, storedHash: string): boolean {
  const actual = Buffer.from(hashToken(presented), "hex");
  const expected = Buffer.from(storedHash, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function refreshExpiry(order: CustomerOrder): CustomerOrder {
  if (order.status === "open" && Date.parse(order.expires_at) <= Date.now()) {
    order.status = "expired";
    updateCustomerOrder(order);
  }
  return order;
}

export function formatMxn(cents: number): string {
  return (cents / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN" });
}

export function formatMxnDisplay(cents: number): string {
  return (cents / 100).toLocaleString(localeTag(), { style: "currency", currency: "MXN" });
}

export function receiptText(charge: PublicCharge): string {
  const lines = [
    "Recibo ChIspA",
    `Pedido ${charge.order_id}`,
    `Cuenta ${charge.receivable_id}`,
    ...charge.items.map((item) => `${item.qty} × ${item.name}  ${formatMxn(item.line_cents)}`),
    `Total ${formatMxn(charge.amount_cents)}`,
  ];
  if (charge.tax_cents != null && charge.treasury_cents != null) {
    lines.push(`Reserva fiscal estimada ${formatMxn(charge.tax_cents)}`);
    lines.push(`Tesorería ${formatMxn(charge.treasury_cents)}`);
    lines.push("La reserva es una estimación: total × 16 / 116.");
  }
  if (charge.stellar_expert_url) lines.push(charge.stellar_expert_url);
  lines.push("Demo. El pago bancario es simulado. No se mueve dinero real.");
  return lines.join("\n");
}

function toPublic(order: CustomerOrder): PublicCharge {
  const current = refreshExpiry(order);
  const receivable = getReceivable(current.receivable_id);
  const items = JSON.parse(current.items_json) as PublicCharge["items"];
  const paid = current.status === "paid" || receivable?.status === "settled" || receivable?.status === "allocated";
  const status: PublicCharge["status"] = paid ? "paid" : current.status === "expired" ? "expired" : "open";
  const charge: PublicCharge = {
    order_id: current.id,
    receivable_id: current.receivable_id,
    amount_cents: current.total_cents,
    items,
    status,
    expires_at: current.expires_at,
    expired: status === "expired",
    paid_at: current.paid_at ?? receivable?.settled_at ?? null,
    receipt: null,
    stellar_expert_url: receivable?.stellar_expert_url ?? null,
    tax_cents: paid ? receivable?.tax_cents ?? null : null,
    treasury_cents: paid ? receivable?.treasury_cents ?? null : null,
    tax_is_estimate: paid ? true : null,
  };
  if (status === "paid") charge.receipt = receiptText(charge);
  return charge;
}

async function withPublicRelayer<T>(work: () => Promise<T>): Promise<T> {
  if (!chainConfigured()) return work();
  beginPublicRelayerJob(publicLimits().publicRelayerMax);
  try {
    return await work();
  } finally {
    endPublicRelayerJob();
  }
}

export async function createCharge(input: {
  sessionId: string;
  lines: CartLine[];
}): Promise<{ order: CustomerOrder; payToken: string; charge: PublicCharge }> {
  const limits = publicLimits();
  if (!takeLimit(`checkout:${input.sessionId}`, limits.checkoutsPerSession)) throw new Error("rate_limited");
  const client = getCustomerSessionById(input.sessionId)?.client_key || "";
  if (client && !takeLimit(`checkout-client:${client}`, limits.checkoutsPerClient)) {
    throw new Error("rate_limited");
  }
  if (!takeLimit("checkout:global", limits.checkoutsGlobal)) throw new Error("rate_limited");
  const open = getOpenOrderForSession(input.sessionId);
  if (open) {
    refreshExpiry(open);
    if (open.status === "open") throw new Error("charge_already_open");
  }
  const priced = priceCart(input.lines);
  const receivable = await withPublicRelayer(() =>
    issueReceivable({
      merchantRef: "local_demo",
      amountCents: priced.total_cents,
    }),
  );
  const payToken = randomBytes(24).toString("hex");
  const now = new Date();
  const order: CustomerOrder = {
    id: "ord_" + randomBytes(6).toString("hex"),
    session_id: input.sessionId,
    receivable_id: receivable.id,
    pay_token_hash: hashToken(payToken),
    items_json: JSON.stringify(priced.items),
    total_cents: priced.total_cents,
    status: "open",
    expires_at: new Date(now.getTime() + chargeTtlMs()).toISOString(),
    created_at: now.toISOString(),
    paid_at: null,
    notified_at: null,
  };
  insertCustomerOrder(order);
  return { order, payToken, charge: toPublic(order) };
}

export function readPublicCharge(receivableId: string, payToken: string): PublicCharge {
  const order = getCustomerOrderByReceivable(receivableId);
  if (!order || !tokensMatch(payToken, order.pay_token_hash)) throw new Error("charge_not_found");
  return toPublic(order);
}

export function requireChargeOrder(receivableId: string, payToken: string): CustomerOrder {
  const order = getCustomerOrderByReceivable(receivableId);
  if (!order || !tokensMatch(payToken, order.pay_token_hash)) throw new Error("charge_not_found");
  return refreshExpiry(order);
}

export async function simulateCustomerPayment(receivableId: string, payToken: string): Promise<PublicCharge> {
  const order = requireChargeOrder(receivableId, payToken);
  if (order.status === "expired") throw new Error("charge_expired");
  if (order.status === "paid") return toPublic(order);
  if (!takeLimit(`pay:${order.id}`, publicLimits().paysPerCharge)) throw new Error("rate_limited");
  const paid = await withPublicRelayer(() =>
    simulateBankPayment({
      receivableId: order.receivable_id,
      paymentRef: `sim_${order.id}`,
      paidCents: order.total_cents,
    }),
  );
  const payload = receiptText({
    ...toPublic(order),
    status: "paid",
    tax_cents: paid.tax_cents,
    treasury_cents: paid.treasury_cents,
    tax_is_estimate: true,
    stellar_expert_url: paid.stellar_expert_url,
    paid_at: paid.settled_at,
  });
  await withPublicRelayer(() => attachReceipt({ receivableId: order.receivable_id, receiptPayload: payload }));
  order.status = "paid";
  order.paid_at = paid.settled_at;
  updateCustomerOrder(order);
  return toPublic(order);
}

export function markOrderNotified(orderId: string) {
  const order = getCustomerOrder(orderId);
  if (!order || order.notified_at) return;
  order.notified_at = new Date().toISOString();
  updateCustomerOrder(order);
}

export function sessionForOrder(order: CustomerOrder) {
  return getCustomerSessionById(order.session_id);
}
