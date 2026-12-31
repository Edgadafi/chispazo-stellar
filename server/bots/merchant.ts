/**
 * Asistente del comercio. Solo atiende el número autorizado y el panel con token.
 * Recibos, CFDI de prueba y reportes. RFC y datos fiscales no van a la cadena.
 */
import { confirmInvoice, previewInvoice, publicInvoice, readFiscalProfile } from "../cfdi.js";
import { getInvoice } from "../db.js";
import { formatMxnDisplay } from "../orders.js";
import { ensureReceipt, verifyReceipt } from "../receipts.js";
import { parsePeriod, salesCsv, salesReport } from "../reports.js";
import type { OutboundPart } from "../channels/types.js";
import { t } from "../lang.js";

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
    t("Asistente del comercio", "Merchant assistant"),
    t("ventas — ventas del periodo", "sales — sales for the period"),
    t("reporte — IVA estimado, tesorería y gastos del agente", "report — estimated VAT, treasury, and agent spend"),
    t("csv — exportación", "csv — export"),
    t("recibo rx_... — PDF con QR hacia /verificar", "receipt rx_... — PDF with QR to /verificar"),
    t("verificar rx_... — recalcula el hash y lo compara", "verify rx_... — recomputes the hash and compares it"),
    t("facturar rx_... — pide confirmación antes del CFDI", "invoice rx_... — asks for confirmation before the CFDI"),
    t("confirmar — emite el CFDI una sola vez", "confirm — issues the CFDI once"),
    t("cancelar — descarta la factura pendiente", "cancel — discards the pending invoice"),
    t("RFC y datos fiscales no van a la cadena.", "RFC and tax data do not go on chain."),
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
  if (/^(hola|ayuda|help|menu|inicio|hi)\b/.test(text)) return { kind: "help" };
  if (/^(confirmar|si|sí|emitir|confirm|yes|issue)\b/.test(text)) return { kind: "confirm" };
  if (/^(cancelar|no|cancel)\b/.test(text)) return { kind: "cancel" };
  if (/^(csv|exportar|export)\b/.test(text)) return { kind: "csv", ...dates(text) };
  if (/^(reporte|tesoreria|gastos|iva|report)\b/.test(text)) return { kind: "report", ...dates(text) };
  if (/^(ventas|periodo|sales)\b/.test(text)) return { kind: "sales", ...dates(text) };
  if (/^(recibo|pdf|receipt)\b/.test(text)) return { kind: "receipt", id: receivableId(text) };
  if (/^(verificar|verifica|verify)\b/.test(text)) return { kind: "verify", id: receivableId(text) };
  if (/^(facturar|cfdi|factura|invoice)\b/.test(text)) return { kind: "invoice", id: receivableId(text) };
  return { kind: "unknown" };
}

function reportText(kind: "sales" | "report", from?: string, to?: string): string {
  const report = salesReport(parsePeriod(from, to));
  const lines = [
    kind === "sales" ? t("Ventas por periodo", "Sales by period") : t("Reporte del comercio", "Merchant report"),
    `${t("Ventas", "Sales")} ${report.sales_count} · ${formatMxnDisplay(report.sales_cents)}`,
    `${t("IVA estimado", "Estimated VAT")} ${formatMxnDisplay(report.tax_cents)}`,
    `${t("Tesorería", "Treasury")} ${formatMxnDisplay(report.treasury_cents)}`,
    `${t("Gastos del agente", "Agent spend")} ${formatMxnDisplay(report.agent_spend_cents)}`,
    t(report.tax_note, "The tax reserve is an estimate: total × 16 / 116. It is not a tax filing."),
  ];
  for (const sale of report.sales.slice(-8)) {
    lines.push(`${sale.id} ${formatMxnDisplay(sale.amount_cents)} ${sale.status}`);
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
      return { state, parts: [{ type: "text", text: t("Periodo inválido. Usa AAAA-MM-DD.", "Invalid period. Use YYYY-MM-DD.") }] };
    }
  }
  if (intent.kind === "csv") {
    try {
      const csv = salesCsv(parsePeriod(intent.from, intent.to));
      return {
        state,
        parts: [
          { type: "text", text: t("CSV listo. No incluye RFC ni teléfonos.", "CSV ready. It does not include RFC or phone numbers.") },
          {
            type: "text",
            text: csv.trim().slice(0, 1200),
          },
        ],
      };
    } catch {
      return { state, parts: [{ type: "text", text: t("Periodo inválido. Usa AAAA-MM-DD.", "Invalid period. Use YYYY-MM-DD.") }] };
    }
  }
  if (intent.kind === "receipt") {
    if (!intent.id) return { state, parts: [{ type: "text", text: t("Indica la cuenta. Ejemplo: recibo rx_...", "Name the receivable. Example: receipt rx_...") }] };
    try {
      await ensureReceipt(intent.id);
      const pdfUrl = `${origin}/api/verificar/${intent.id}.pdf`;
      const verifyUrl = `${origin}/verificar/${intent.id}`;
      return {
        state,
        parts: [
          { type: "text", text: `${t("Recibo", "Receipt")} ${intent.id}\n${verifyUrl}` },
          { type: "document", url: pdfUrl, filename: `${intent.id}.pdf`, caption: t("PDF con QR de verificación", "PDF with verification QR") },
        ],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "receipt_failed";
      return { state, parts: [{ type: "text", text: message === "receivable_not_settled" ? t("Esa venta todavía no está pagada.", "That sale is not paid yet.") : t("No encontré ese recibo.", "I could not find that receipt.") }] };
    }
  }
  if (intent.kind === "verify") {
    if (!intent.id) return { state, parts: [{ type: "text", text: t("Indica la cuenta. Ejemplo: verificar rx_...", "Name the receivable. Example: verify rx_...") }] };
    const result = await verifyReceipt(intent.id);
    const lines = [
      result.verified ? t("Recibo verificado.", "Receipt verified.") : t("El recibo no coincide.", "The receipt does not match."),
      `${t("Cuenta", "Receivable")} ${result.id}`,
      result.recomputed_hash ? `${t("Hash recalculado", "Recomputed hash")} ${result.recomputed_hash}` : "",
      result.chain_hash ? `${t("Hash del contrato", "Contract hash")} ${result.chain_hash}` : `${t("Estado de cadena", "Chain status")} ${result.chain_status}`,
      `${origin}/verificar/${intent.id}`,
      result.note,
    ].filter(Boolean);
    return { state, parts: [{ type: "text", text: lines.join("\n") }] };
  }
  if (intent.kind === "invoice") {
    if (!intent.id) return { state, parts: [{ type: "text", text: t("Indica la cuenta. Ejemplo: facturar rx_...", "Name the receivable. Example: invoice rx_...") }] };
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
              `${t("Vas a facturar", "You are about to invoice")} ${intent.id} ${t("por", "for")} ${formatMxnDisplay(preview.amount_cents)}.`,
              `${t("IVA estimado", "Estimated VAT")} ${formatMxnDisplay(preview.tax_cents)}.`,
              `${t("Modo", "Mode")} ${preview.mode}.`,
              `${t("Receptor", "Recipient")} ${profile.customer_rfc}.`,
              preview.note,
              t("Escribe confirmar o cancelar.", "Type confirm or cancel."),
            ].join("\n"),
          },
        ],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "invoice_failed";
      return {
        state,
        parts: [{ type: "text", text: message === "receivable_not_settled" ? t("Esa venta todavía no está pagada.", "That sale is not paid yet.") : t("No pude preparar el CFDI.", "I could not prepare the CFDI.") }],
      };
    }
  }
  if (intent.kind === "cancel") {
    state.pending_invoice_id = null;
    return { state, parts: [{ type: "text", text: t("CFDI cancelado. No se emitió nada.", "CFDI cancelled. Nothing was issued.") }] };
  }
  if (intent.kind === "confirm") {
    const id = state.pending_invoice_id;
    if (!id) return { state, parts: [{ type: "text", text: t("No hay un CFDI pendiente. Escribe facturar rx_...", "There is no pending CFDI. Type invoice rx_...") }] };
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
              `${t("CFDI emitido para", "CFDI issued for")} ${id}.`,
              `UUID ${view.uuid}`,
              view.note,
              t("RFC y datos fiscales no se publicaron en Stellar.", "RFC and tax data were not published on Stellar."),
            ].join("\n"),
          },
        ],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "invoice_failed";
      return { state, parts: [{ type: "text", text: `${t("No se emitió el CFDI", "The CFDI was not issued")}: ${message}` }] };
    }
  }
  return { state, parts: [{ type: "text", text: t("No entendí. Escribe ayuda.", "I did not understand. Type help.") }] };
}
