/**
 * Bot de cobro del cliente. El catálogo y el total viven en el servidor.
 * Sin clave de modelo responde a comandos. Con clave, el modelo solo elige la intención.
 */
import {
  CATALOG,
  catalogByNumber,
  catalogBySku,
  createCharge,
  displayItemName,
  formatMxnDisplay,
  priceCart,
  receiptText,
  type CartLine,
} from "../orders.js";
import type { OutboundPart } from "../channels/types.js";
import { publicLimits, takeLimit } from "../limits.js";
import { localeTag, t } from "../lang.js";

export type CustomerState = {
  cart: CartLine[];
  open_receivable_id: string | null;
};

export function emptyCustomerState(): CustomerState {
  return { cart: [], open_receivable_id: null };
}

export function catalogText(): string {
  const lines = [
    t("Catálogo ChIspA", "ChIspA catalog"),
    ...CATALOG.map((item) => `${item.n}. ${displayItemName(item.name)} — ${formatMxnDisplay(item.price_cents)}`),
    "",
    t(
      "Escribe el número para agregar. Ejemplos: 1  |  2x2  |  carrito  |  pagar  |  ayuda",
      "Type a number to add an item. Examples: 1  |  2x2  |  cart  |  pay  |  help",
    ),
  ];
  return lines.join("\n");
}

function cartText(cart: CartLine[]): string {
  if (cart.length === 0) {
    return t("El carrito está vacío. Escribe menú para ver el catálogo.", "The cart is empty. Type menu to see the catalog.");
  }
  const priced = priceCart(cart);
  return [
    t("Tu pedido", "Your order"),
    ...priced.items.map((item) => `${item.qty} × ${displayItemName(item.name)} — ${formatMxnDisplay(item.line_cents)}`),
    `${t("Total", "Total")} ${formatMxnDisplay(priced.total_cents)}`,
    t("Escribe pagar para generar el cobro.", "Type pay to create the charge."),
  ].join("\n");
}

function addToCart(cart: CartLine[], sku: string, qty: number): CartLine[] {
  const next = cart.map((line) => ({ ...line }));
  const existing = next.find((line) => line.sku === sku);
  if (existing) existing.qty += qty;
  else next.push({ sku, qty });
  priceCart(next);
  return next;
}

type Intent =
  | { kind: "menu" }
  | { kind: "help" }
  | { kind: "cart" }
  | { kind: "pay" }
  | { kind: "clear" }
  | { kind: "add"; sku: string; qty: number }
  | { kind: "unknown" };

export function parseCommand(raw: string): Intent {
  const text = raw.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  if (!text) return { kind: "unknown" };
  if (/^(hola|menu|catalogo|inicio|buenas|hi|hello|start)\b/.test(text)) return { kind: "menu" };
  if (/^(ayuda|help|\?)$/.test(text)) return { kind: "help" };
  if (/^(carrito|pedido|cuenta|cart|order)$/.test(text)) return { kind: "cart" };
  if (/^(pagar|listo|cobrar|checkout|pay)$/.test(text)) return { kind: "pay" };
  if (/^(cancelar|vaciar|limpiar|clear|cancel)$/.test(text)) return { kind: "clear" };

  const numbered = text.match(/^(\d+)\s*[x×]\s*(\d+)$/) || text.match(/^(\d+)\s+(\d+)$/);
  if (numbered) {
    const item = catalogByNumber(Number(numbered[1]));
    const qty = Number(numbered[2]);
    if (item) return { kind: "add", sku: item.sku, qty };
  }
  const only = text.match(/^(\d+)$/);
  if (only) {
    const item = catalogByNumber(Number(only[1]));
    if (item) return { kind: "add", sku: item.sku, qty: 1 };
  }
  for (const item of CATALOG) {
    const alias = item.name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
    if (text === alias || text === item.sku) return { kind: "add", sku: item.sku, qty: 1 };
    const withQty = text.match(new RegExp(`^(\\d+)\\s+(?:x\\s+)?${alias}$`));
    if (withQty) return { kind: "add", sku: item.sku, qty: Number(withQty[1]) };
  }
  return { kind: "unknown" };
}

async function intentFromModel(text: string, sessionId: string): Promise<Intent | null> {
  const key = process.env.OPENAI_API_KEY?.trim() || process.env.CHISPAZO_AI_API_KEY?.trim() || "";
  if (!key) return null;
  const limits = publicLimits();
  if (!takeLimit(`ai:${sessionId}`, limits.modelPerSession)) return null;
  if (!takeLimit("ai:global", limits.modelGlobal)) return null;
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.CHISPAZO_AI_MODEL || "gpt-4o-mini";
  const catalog = CATALOG.map((item) => `${item.n}:${item.sku}:${item.name}`).join(", ");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limits.modelTimeoutMs);
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              `Eres el parser del bot de cobro. Catálogo: ${catalog}. ` +
              `Responde solo JSON {"kind":"menu"|"help"|"cart"|"pay"|"clear"|"add"|"unknown","n":number,"qty":number}. ` +
              `No inventes precios ni totales.`,
          },
          { role: "user", content: text.slice(0, 500) },
        ],
      }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const parsed = JSON.parse(body.choices?.[0]?.message?.content || "{}") as {
      kind?: string;
      n?: number;
      qty?: number;
    };
    if (parsed.kind === "add") {
      const item = catalogByNumber(Number(parsed.n));
      if (!item) return { kind: "unknown" };
      return { kind: "add", sku: item.sku, qty: Number(parsed.qty) || 1 };
    }
    if (
      parsed.kind === "menu" ||
      parsed.kind === "help" ||
      parsed.kind === "cart" ||
      parsed.kind === "pay" ||
      parsed.kind === "clear" ||
      parsed.kind === "unknown"
    ) {
      return { kind: parsed.kind };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveIntent(text: string, sessionId = "anon"): Promise<Intent> {
  const command = parseCommand(text);
  if (command.kind !== "unknown") return command;
  return (await intentFromModel(text, sessionId)) ?? command;
}

export async function handleCustomerTurn(input: {
  sessionId: string;
  text: string;
  state: CustomerState;
  publicOrigin: string;
}): Promise<{ state: CustomerState; parts: OutboundPart[] }> {
  const intent = await resolveIntent(input.text, input.sessionId);
  const state: CustomerState = {
    cart: input.state.cart.map((line) => ({ ...line })),
    open_receivable_id: input.state.open_receivable_id,
  };

  if (intent.kind === "menu" || intent.kind === "help") {
    return {
      state,
      parts: [{
        type: "text",
        text: intent.kind === "help"
          ? `${catalogText()}\n\n${t("El total lo calcula el servidor. El QR abre /pagar.", "The server calculates the total. The QR opens /pagar.")}`
          : catalogText(),
      }],
    };
  }
  if (intent.kind === "cart") {
    return { state, parts: [{ type: "text", text: cartText(state.cart) }] };
  }
  if (intent.kind === "clear") {
    state.cart = [];
    return { state, parts: [{ type: "text", text: t("Carrito vacío. Escribe menú para empezar.", "Cart cleared. Type menu to start.") }] };
  }
  if (intent.kind === "add") {
    if (!catalogBySku(intent.sku)) {
      return { state, parts: [{ type: "text", text: t("Ese producto no está en el catálogo.", "That item is not in the catalog.") }] };
    }
    try {
      state.cart = addToCart(state.cart, intent.sku, intent.qty);
    } catch {
      return { state, parts: [{ type: "text", text: t("Cantidad inválida. Usa un número del 1 al 20.", "Invalid quantity. Use a number from 1 to 20.") }] };
    }
    return { state, parts: [{ type: "text", text: cartText(state.cart) }] };
  }
  if (intent.kind === "pay") {
    if (state.cart.length === 0) {
      return { state, parts: [{ type: "text", text: t("Agrega productos antes de pagar. Escribe menú.", "Add items before paying. Type menu.") }] };
    }
    let created;
    try {
      created = await createCharge({ sessionId: input.sessionId, lines: state.cart });
    } catch (err) {
      const message = err instanceof Error ? err.message : "checkout_failed";
      if (message === "rate_limited" || message === "relayer_busy") {
        return { state, parts: [{ type: "text", text: t("Hay demasiados cobros en este momento. Espera un poco y vuelve a escribir pagar.", "Too many charges right now. Wait a moment and type pay again.") }] };
      }
      if (message === "charge_already_open") {
        return { state, parts: [{ type: "text", text: t("Ya hay un cobro abierto. Paga ese QR o espera a que venza.", "A charge is already open. Pay that QR or wait for it to expire.") }] };
      }
      throw err;
    }
    state.cart = [];
    state.open_receivable_id = created.charge.receivable_id;
    const payUrl = `${input.publicOrigin}/pagar/${created.charge.receivable_id}?t=${created.payToken}`;
    const qrUrl = `${input.publicOrigin}/api/pagar/${created.charge.receivable_id}/qr.png?t=${created.payToken}`;
    const expires = new Date(created.charge.expires_at).toLocaleString(localeTag());
    const summary = [
      `${t("Cobro", "Charge")} ${formatMxnDisplay(created.charge.amount_cents)}`,
      `${t("Vence", "Expires")} ${expires}`,
      payUrl,
      t("El pago de esta demo es simulado.", "Payment in this demo is simulated."),
    ].join("\n");
    return {
      state,
      parts: [
        { type: "text", text: summary },
        { type: "image", url: qrUrl, caption: `${t("Paga", "Pay")} ${formatMxnDisplay(created.charge.amount_cents)}` },
      ],
    };
  }
  return {
    state,
    parts: [{ type: "text", text: t("No entendí. Escribe menú, un número del catálogo, carrito o pagar.", "I did not understand. Type menu, a catalog number, cart, or pay.") }],
  };
}

export function paymentNotice(charge: Parameters<typeof receiptText>[0]): OutboundPart[] {
  return [
    { type: "text", text: t("Pago confirmado. Aquí está tu recibo.", "Payment confirmed. Here is your receipt.") },
    { type: "text", text: receiptText(charge) },
  ];
}
