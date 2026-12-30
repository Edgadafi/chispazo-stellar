/**
 * Reportes del comercio: ventas por periodo, IVA estimado, tesorería y gastos del agente.
 * El CSV no incluye RFC, nombres ni teléfonos.
 */
import { listAgentPayments, listAgentSpends, listReceivableRows } from "./db.js";
import { fiscalSplit } from "./hash.js";

export type Period = { from: string | null; to: string | null };

function inPeriod(iso: string | null, period: Period): boolean {
  if (!iso) return false;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return false;
  if (period.from && time < Date.parse(period.from)) return false;
  if (period.to && time > Date.parse(period.to)) return false;
  return true;
}

export function parsePeriod(fromRaw?: string | null, toRaw?: string | null): Period {
  const from = fromRaw?.trim() || "";
  const to = toRaw?.trim() || "";
  const fromIso = from ? new Date(from.length === 10 ? `${from}T00:00:00.000Z` : from).toISOString() : null;
  const toIso = to ? new Date(to.length === 10 ? `${to}T23:59:59.999Z` : to).toISOString() : null;
  if (from && !Number.isFinite(Date.parse(fromIso || ""))) throw new Error("period_invalid");
  if (to && !Number.isFinite(Date.parse(toIso || ""))) throw new Error("period_invalid");
  return { from: fromIso, to: toIso };
}

export function salesReport(period: Period = { from: null, to: null }) {
  const sales = listReceivableRows().filter((row) => {
    if (row.status !== "settled" && row.status !== "allocated") return false;
    return inPeriod(row.settled_at, period);
  });
  const totals = sales.reduce(
    (acc, row) => {
      const split = fiscalSplit(row.amount_cents);
      acc.sales_cents += row.amount_cents;
      acc.tax_cents += row.tax_cents || split.tax_cents;
      acc.treasury_cents += row.treasury_cents || split.treasury_cents;
      return acc;
    },
    { sales_cents: 0, tax_cents: 0, treasury_cents: 0 },
  );
  const unbounded = !period.from && !period.to;
  const spends = listAgentSpends().filter((spend) => unbounded || inPeriod(spend.recorded_at, period));
  const payments = listAgentPayments().filter((payment) => {
    if (payment.status !== "paid") return false;
    return unbounded || inPeriod(payment.paid_at, period);
  });
  const agent_spend_cents = spends.reduce((sum, spend) => sum + spend.amount_cents, 0);
  return {
    from: period.from,
    to: period.to,
    sales_count: sales.length,
    sales_cents: totals.sales_cents,
    tax_cents: totals.tax_cents,
    treasury_cents: totals.treasury_cents,
    tax_is_estimate: true as const,
    tax_note: "Estimación sobre el total con IVA incluido: total * 16 / 116. No es un cálculo fiscal.",
    agent_spend_cents,
    sales: sales.map((row) => ({
      id: row.id,
      status: row.status,
      amount_cents: row.amount_cents,
      tax_cents: row.tax_cents,
      treasury_cents: row.treasury_cents,
      settled_at: row.settled_at,
      receipt_hash: row.receipt_hash,
    })),
    agent_spends: spends.map((spend) => ({
      spend_hash: spend.spend_hash,
      payee_hash: spend.payee_hash,
      amount_cents: spend.amount_cents,
      recorded_at: spend.recorded_at,
      tx_hash: spend.tx_hash,
      stellar_expert_url: spend.stellar_expert_url,
    })),
    agent_payments: payments.map((payment) => ({
      id: payment.id,
      supplier_id: payment.supplier_id,
      amount_cents: payment.amount_cents,
      status: payment.status,
      payment_tx_hash: payment.payment_tx_hash,
      paid_at: payment.paid_at,
    })),
  };
}

function csvCell(value: string | number | null): string {
  const text = value == null ? "" : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function salesCsv(period: Period = { from: null, to: null }): string {
  const report = salesReport(period);
  const lines = [
    "tipo,id,estado,monto_centavos,iva_estimado_centavos,tesoreria_centavos,fecha,hash",
  ];
  for (const sale of report.sales) {
    lines.push(
      [
        "venta",
        sale.id,
        sale.status,
        sale.amount_cents,
        sale.tax_cents,
        sale.treasury_cents,
        sale.settled_at,
        sale.receipt_hash,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  for (const spend of report.agent_spends) {
    lines.push(
      ["gasto_agente", spend.spend_hash, "paid", spend.amount_cents, "", "", spend.recorded_at, spend.tx_hash]
        .map(csvCell)
        .join(","),
    );
  }
  lines.push(
    ["totales", "", "", report.sales_cents, report.tax_cents, report.treasury_cents, "", ""].map(csvCell).join(","),
  );
  return lines.join("\n") + "\n";
}
