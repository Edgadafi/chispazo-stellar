const PAYMENT_STATUS = {
  proposed: "chispa.status.proposed",
  submitted: "chispa.status.submitted",
  awaiting_approval: "chispa.status.awaiting",
  paid: "chispa.status.paid",
  failed: "chispa.status.failed",
};

export function mxnFromCents(cents) {
  const value = Number(cents);
  if (!Number.isFinite(value)) return "0.00";
  return (value / 100).toFixed(2);
}

function present(value) {
  return value !== null && value !== undefined && value !== "";
}

function paymentStatus(status, t) {
  const key = PAYMENT_STATUS[status];
  return key ? t(key) : String(status || "");
}

function localizedReason(reason, t) {
  const text = String(reason || "");
  const spanish = text.match(/^Después de (\d+) ventas, reabastecer insumos con (.+)\.$/);
  const english = text.match(/^After (\d+) sales, restock supplies with (.+)\.$/);
  const match = spanish || english;
  if (!match) return text;
  return t("chispa.reason", { sales: match[1], supplier: match[2] });
}

function paymentLines(payment, t) {
  if (!payment) return [];
  const lines = [
    t("chispa.openPayment", {
      amount: mxnFromCents(payment.amount_cents),
      supplier: payment.supplier_id || "",
      status: paymentStatus(payment.status, t),
    }),
  ];
  if (present(payment.reason)) lines.push(localizedReason(payment.reason, t));
  if (present(payment.supplier_address)) {
    lines.push(t("chispa.supplierAccount", { address: payment.supplier_address }));
  }
  if (present(payment.spend_hash)) lines.push(t("chispa.spendHash", { hash: payment.spend_hash }));
  if (present(payment.payment_tx_hash)) lines.push(t("chispa.paymentHash", { hash: payment.payment_tx_hash }));
  if (present(payment.stellar_expert_url) && String(payment.stellar_expert_url).startsWith("https://stellar.expert/")) {
    lines.push(t("chispa.expertLink", { url: payment.stellar_expert_url }));
  }
  return lines;
}

export function proposeParagraphs(row, t) {
  const amountCents = row?.amount_cents ?? row?.restock_cents;
  const lines = [];
  if (present(amountCents)) {
    lines.push(t("chispa.restockAmount", { amount: mxnFromCents(amountCents) }));
  }
  if (present(row?.max_pay_cents) && present(row?.approval_cents)) {
    lines.push(t("chispa.payLimits", {
      max: mxnFromCents(row.max_pay_cents),
      approval: mxnFromCents(row.approval_cents),
    }));
  }
  return lines;
}

export function statusParagraphs(row, t) {
  const lines = [];
  if (present(row.restock_cents)) {
    lines.push(t("chispa.restockAmount", { amount: mxnFromCents(row.restock_cents) }));
  }
  if (present(row.max_pay_cents) && present(row.approval_cents)) {
    lines.push(t("chispa.payLimits", {
      max: mxnFromCents(row.max_pay_cents),
      approval: mxnFromCents(row.approval_cents),
    }));
  }
  for (const supplier of row.suppliers || []) {
    if (!supplier?.id) continue;
    if (present(supplier.address)) {
      lines.push(t("chispa.supplierReady", { id: supplier.id, address: supplier.address }));
    } else {
      lines.push(t("chispa.supplierNamed", { id: supplier.id }));
    }
  }
  if (present(row.treasury_address)) {
    lines.push(t("chispa.treasuryAccount", { address: row.treasury_address }));
  }
  if (present(row.agent_address)) {
    lines.push(t("chispa.agentAccount", { address: row.agent_address }));
  }
  if (present(row.treasury_balance_units)) {
    lines.push(t("chispa.treasuryBalance", { units: row.treasury_balance_units }));
  }
  if (present(row.allowance_units)) {
    lines.push(t("chispa.allowanceUnits", { units: row.allowance_units }));
  }
  lines.push(...paymentLines(row.open_payment, t));
  return lines;
}

export function reportParagraphs(report, t) {
  const payments = report.payments || [];
  const spends = report.agent_spends || [];
  if (payments.length === 0 && spends.length === 0) return [];
  const lines = [];
  if (present(report.sales_settled)) {
    lines.push(t("chispa.reportSales", { sales: report.sales_settled }));
  }
  if (present(report.note)) lines.push(report.note);
  for (const payment of payments) {
    lines.push(t("chispa.reportPayment", {
      amount: mxnFromCents(payment.amount_cents),
      supplier: payment.supplier_id || "",
      status: paymentStatus(payment.status, t),
    }));
    if (present(payment.reason)) lines.push(localizedReason(payment.reason, t));
    if (present(payment.spend_hash)) lines.push(t("chispa.spendHash", { hash: payment.spend_hash }));
    if (present(payment.stellar_expert_url) && String(payment.stellar_expert_url).startsWith("https://stellar.expert/")) {
      lines.push(t("chispa.expertLink", { url: payment.stellar_expert_url }));
    }
  }
  for (const spend of spends) {
    lines.push(t("chispa.reportSpend", {
      amount: mxnFromCents(spend.amount_cents),
      when: spend.recorded_at || "",
    }));
    if (present(spend.spend_hash)) lines.push(t("chispa.spendHash", { hash: spend.spend_hash }));
    if (present(spend.payee_hash)) lines.push(t("chispa.payeeHash", { hash: spend.payee_hash }));
    if (present(spend.stellar_expert_url) && String(spend.stellar_expert_url).startsWith("https://stellar.expert/")) {
      lines.push(t("chispa.expertLink", { url: spend.stellar_expert_url }));
    }
  }
  return lines;
}

export function renderParagraphs(el, lines) {
  if (!el) return;
  el.replaceChildren();
  for (const line of lines) {
    const p = document.createElement("p");
    p.textContent = line;
    el.append(p);
  }
}
