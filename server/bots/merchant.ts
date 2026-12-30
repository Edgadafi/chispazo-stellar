/**
 * Asistente del comercio. Solo atiende el número autorizado y el panel con token.
 * Recibos, CFDI de prueba y reportes. RFC y datos fiscales no van a la cadena.
 */
import { confirmInvoice, previewInvoice, publicInvoice, readFiscalProfile } from "../cfdi.js";
import { getInvoice } from "../db.js";
import { formatMxn } from "../orders.js";
import { ensureReceipt, verifyReceipt } from "../receipts.js";
import { parsePeriod, salesCsv, salesReport } from "../reports.js";
import type { OutboundPart } from "../channels/types.js";

export type MerchantState = {
  pending_invoice_id: string | null;
};

export function emptyMerchantState(): MerchantState {
  return { pending_invoice_id: null };
}

export function merchantNumber(): string {
  return (process.env.CHISPAZO_MERCHANT_NUMBER || "").replace(/\D/g, "");
}

export function isMerchantSender(from: string): boolean {
  const expected = merchantNumber();
  const actual = from.replace(/\D/g, "");
  return Boolean(expected) && Boolean(actual) && actual === expected;
}

function helpText(): string {
  return [
    "Asistente del comercio",
    "ventas — ventas del periodo",
    "reporte — IVA estimado, tesorería y gastos del agente",
    "csv — exportación",
    "recibo rx_... — PDF con QR hacia /verificar",
    "verificar rx_... — recalcula el hash y lo compara",
    "facturar rx_... — pide confirmación antes del CFDI",
    "confirmar — emite el CFDI una sola vez",
    "cancelar — descarta la factura pendiente",
    "RFC y datos fiscales no van a la cadena.",
  ].join("\n");
}

type Intent =
  | { kind: "help" }
  | { kind: "sales"; from?: string; to?: string }
  | { kind: "report"; from?: string; to?: string }
  | { kind: "csv"; from?: string; to?: string }
  | { kind: "receipt"; id: string }
  | { kind: "verify"; id: string }
  | { kind: "invoice"; id: string }
  | { kind: "confirm" }
  | { kind: "cancel" }
  | { kind: "unknown" };

function dates(text: string): { from?: string; to?: string } {
  const found = [...text.matchAll(/\d{4}-\d{2}-\d{2}/g)].map((match) => match[0]!);
  return { from: found[0], to: found[1] };
}

function receivableId(text: string): string {
  const match = text.match(/\brx_[0-9a-f]{12}\b/i);
  return match?.[0] || "";
}

export function parseMerchantCommand(raw: string): Intent {
  const text = raw.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  if (!text) return { kind: "unknown" };
  if (/^(hola|ayuda|help|menu|inicio)\b/.test(text)) return { kind: "help" };
  if (/^(confirmar|si|sí|emitir)\b/.test(text)) return { kind: "confirm" };
  if (/^(cancelar|no)\b/.test(text)) return { kind: "cancel" };
  if (/^(csv|exportar)\b/.test(text)) return { kind: "csv", ...dates(text) };
  if (/^(reporte|tesoreria|gastos|iva)\b/.test(text)) return { kind: "report", ...dates(text) };
  if (/^(ventas|periodo)\b/.test(text)) return { kind: "sales", ...dates(text) };
  if (/^(recibo|pdf)\b/.test(text)) return { kind: "receipt", id: receivableId(text) };
  if (/^(verificar|verifica)\b/.test(text)) return { kind: "verify", id: receivableId(text) };
  if (/^(facturar|cfdi|factura)\b/.test(text)) return { kind: "invoice", id: receivableId(text) };
  return { kind: "unknown" };
}

function reportText(kind: "sales" | "report", from?: string, to?: string): string {
  const report = salesReport(parsePeriod(from, to));
  const lines = [
    kind === "sales" ? "Ventas por periodo" : "Reporte del comercio",
    `Ventas ${report.sales_count} · ${formatMxn(report.sales_cents)}`,
    `IVA estimado ${formatMxn(report.tax_cents)}`,
    `Tesorería ${formatMxn(report.treasury_cents)}`,
    `Gastos del agente ${formatMxn(report.agent_spend_cents)}`,
    report.tax_note,
  ];
  for (const sale of report.sales.slice(-8)) {
    lines.push(`${sale.id} ${formatMxn(sale.amount_cents)} ${sale.status}`);
  }
  return lines.join("\n");
}

export async function handleMerchantTurn(input: {
  text: string;
  state: MerchantState;
  publicOrigin: string;
}): Promise<{ state: MerchantState; parts: OutboundPart[] }> {
  const intent = parseMerchantCommand(input.text);
  const state: MerchantState = { pending_invoice_id: input.state.pending_invoice_id };
  const origin = input.publicOrigin.replace(/\/$/, "");

  if (intent.kind === "help") {
    return { state, parts: [{ type: "text", text: helpText() }] };
  }
  if (intent.kind === "sales" || intent.kind === "report") {
    try {
      return { state, parts: [{ type: "text", text: reportText(intent.kind, intent.from, intent.to) }] };
    } catch {
      return { state, parts: [{ type: "text", text: "Periodo inválido. Usa AAAA-MM-DD." }] };
    }
  }
  if (intent.kind === "csv") {
    try {
      const csv = salesCsv(parsePeriod(intent.from, intent.to));
      return {
        state,
        parts: [
          { type: "text", text: "CSV listo. No incluye RFC ni teléfonos." },
          {
            type: "text",
            text: csv.trim().slice(0, 1200),
          },
        ],
      };
    } catch {
      return { state, parts: [{ type: "text", text: "Periodo inválido. Usa AAAA-MM-DD." }] };
    }
  }
  if (intent.kind === "receipt") {
    if (!intent.id) return { state, parts: [{ type: "text", text: "Indica la cuenta. Ejemplo: recibo rx_..." }] };
    try {
      await ensureReceipt(intent.id);
      const pdfUrl = `${origin}/api/verificar/${intent.id}.pdf`;
      const verifyUrl = `${origin}/verificar/${intent.id}`;
      return {
        state,
        parts: [
          { type: "text", text: `Recibo ${intent.id}\n${verifyUrl}` },
          { type: "document", url: pdfUrl, filename: `${intent.id}.pdf`, caption: "PDF con QR de verificación" },
        ],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "receipt_failed";
      return { state, parts: [{ type: "text", text: message === "receivable_not_settled" ? "Esa venta todavía no está pagada." : "No encontré ese recibo." }] };
    }
  }
  if (intent.kind === "verify") {
    if (!intent.id) return { state, parts: [{ type: "text", text: "Indica la cuenta. Ejemplo: verificar rx_..." }] };
    const result = await verifyReceipt(intent.id);
    const lines = [
      result.verified ? "Recibo verificado." : "El recibo no coincide.",
      `Cuenta ${result.id}`,
      result.recomputed_hash ? `Hash recalculado ${result.recomputed_hash}` : "",
      result.chain_hash ? `Hash del contrato ${result.chain_hash}` : `Estado de cadena ${result.chain_status}`,
      `${origin}/verificar/${intent.id}`,
      result.note,
    ].filter(Boolean);
    return { state, parts: [{ type: "text", text: lines.join("\n") }] };
  }
  if (intent.kind === "invoice") {
    if (!intent.id) return { state, parts: [{ type: "text", text: "Indica la cuenta. Ejemplo: facturar rx_..." }] };
    try {
      const preview = previewInvoice(intent.id);
      if (preview.already_issued) {
        const issued = getInvoice(intent.id);
        return {
          state: { pending_invoice_id: null },
          parts: [{ type: "text", text: `${preview.note}\nUUID ${issued?.uuid || ""}` }],
        };
      }
      state.pending_invoice_id = intent.id;
      const profile = readFiscalProfile();
      return {
        state,
        parts: [
          {
            type: "text",
            text: [
              `Vas a facturar ${intent.id} por ${formatMxn(preview.amount_cents)}.`,
              `IVA estimado ${formatMxn(preview.tax_cents)}.`,
              `Modo ${preview.mode}.`,
              `Receptor ${profile.customer_rfc}.`,
              preview.note,
              "Escribe confirmar o cancelar.",
            ].join("\n"),
          },
        ],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "invoice_failed";
      return {
        state,
        parts: [{ type: "text", text: message === "receivable_not_settled" ? "Esa venta todavía no está pagada." : "No pude preparar el CFDI." }],
      };
    }
  }
  if (intent.kind === "cancel") {
    state.pending_invoice_id = null;
    return { state, parts: [{ type: "text", text: "CFDI cancelado. No se emitió nada." }] };
  }
  if (intent.kind === "confirm") {
    const id = state.pending_invoice_id;
    if (!id) return { state, parts: [{ type: "text", text: "No hay un CFDI pendiente. Escribe facturar rx_..." }] };
    try {
      const issued = await confirmInvoice(id);
      state.pending_invoice_id = null;
      const view = publicInvoice(issued);
      return {
        state,
        parts: [
          {
            type: "text",
            text: [
              `CFDI emitido para ${id}.`,
              `UUID ${view.uuid}`,
              view.note,
              "RFC y datos fiscales no se publicaron en Stellar.",
            ].join("\n"),
          },
        ],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "invoice_failed";
      return { state, parts: [{ type: "text", text: `No se emitió el CFDI: ${message}` }] };
    }
  }
  return { state, parts: [{ type: "text", text: "No entendí. Escribe ayuda." }] };
}
