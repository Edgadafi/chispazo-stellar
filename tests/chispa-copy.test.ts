import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { proposeParagraphs, reportParagraphs, statusParagraphs } from "../public/chispa-copy.js";

const DICT = {
  es: {
    "chispa.reason": "Después de {sales} ventas, reabastecer insumos con {supplier}.",
    "chispa.restockAmount": "El reabasto sugerido es de ${amount} MXN.",
    "chispa.payLimits": "Cada pago puede ser de hasta ${max} MXN. Si pasa de ${approval} MXN, el comercio tiene que aprobarlo.",
    "chispa.supplierReady": "El proveedor {id} cobra en {address}.",
    "chispa.supplierNamed": "El proveedor permitido es {id}.",
    "chispa.treasuryAccount": "La tesorería está en {address}.",
    "chispa.agentAccount": "ChIspA gasta desde {address}.",
    "chispa.treasuryBalance": "La tesorería tiene {units} unidades.",
    "chispa.allowanceUnits": "El allowance de ChIspA es de {units} unidades.",
    "chispa.openPayment": "Hay un pago abierto de ${amount} MXN a {supplier}. Estado: {status}.",
    "chispa.supplierAccount": "La cuenta del proveedor es {address}.",
    "chispa.spendHash": "Hash del gasto: {hash}.",
    "chispa.payeeHash": "Hash del proveedor: {hash}.",
    "chispa.paymentHash": "Hash del pago en Stellar: {hash}.",
    "chispa.expertLink": "Comprobante en Stellar Expert: {url}",
    "chispa.reportSales": "Hay {sales} ventas liquidadas.",
    "chispa.reportPayment": "Pago de ${amount} MXN a {supplier}. Estado: {status}.",
    "chispa.reportSpend": "Gasto de ${amount} MXN registrado el {when}.",
    "chispa.status.proposed": "propuesto",
    "chispa.status.submitted": "enviado",
    "chispa.status.awaiting": "espera aprobación",
    "chispa.status.paid": "pagado",
    "chispa.status.failed": "fallido",
  },
  en: {
    "chispa.reason": "After {sales} sales, restock supplies with {supplier}.",
    "chispa.restockAmount": "The suggested restock is ${amount} MXN.",
    "chispa.payLimits": "Each payment can be up to ${max} MXN. Above ${approval} MXN, the merchant has to approve it.",
    "chispa.supplierReady": "Supplier {id} is paid at {address}.",
    "chispa.supplierNamed": "The allowed supplier is {id}.",
    "chispa.treasuryAccount": "The treasury account is {address}.",
    "chispa.agentAccount": "ChIspA spends from {address}.",
    "chispa.treasuryBalance": "The treasury holds {units} units.",
    "chispa.allowanceUnits": "The ChIspA allowance is {units} units.",
    "chispa.openPayment": "There is an open payment of ${amount} MXN to {supplier}. Status: {status}.",
    "chispa.supplierAccount": "The supplier account is {address}.",
    "chispa.spendHash": "Spend hash: {hash}.",
    "chispa.payeeHash": "Supplier hash: {hash}.",
    "chispa.paymentHash": "Stellar payment hash: {hash}.",
    "chispa.expertLink": "Receipt on Stellar Expert: {url}",
    "chispa.reportSales": "There are {sales} settled sales.",
    "chispa.reportPayment": "Payment of ${amount} MXN to {supplier}. Status: {status}.",
    "chispa.reportSpend": "Spend of ${amount} MXN recorded on {when}.",
    "chispa.status.proposed": "proposed",
    "chispa.status.submitted": "submitted",
    "chispa.status.awaiting": "waiting for approval",
    "chispa.status.paid": "paid",
    "chispa.status.failed": "failed",
  },
};

function translator(lang: "es" | "en") {
  return (key: string, vars: Record<string, string | number> = {}) => {
    let text = DICT[lang][key as keyof typeof DICT.es] || key;
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
    return text;
  };
}

const status = {
  sales_settled: 4,
  min_sales: 3,
  can_propose: true,
  restock_cents: 8000,
  max_pay_cents: 50000,
  approval_cents: 10000,
  token_id: "native",
  treasury_identity: "treasury",
  agent_identity: "chispa",
  treasury_address: null,
  agent_address: null,
  decimals: 7,
  treasury_balance_units: null,
  allowance_units: null,
  suppliers: [{ id: "supplier-test", address: `G${"C".repeat(55)}` }],
  open_payment: {
    id: "pay_demo",
    supplier_id: "supplier-test",
    supplier_address: `G${"C".repeat(55)}`,
    amount_cents: 8000,
    reason: "Después de 4 ventas, reabastecer insumos con supplier-test.",
    status: "proposed",
    spend_hash: null,
    payment_tx_hash: null,
    stellar_expert_url: null,
  },
  cli_ready: false,
  cli_note: "spawn stellar ENOENT",
};

const report = {
  sales_settled: 4,
  payments: [status.open_payment],
  agent_spends: [{
    spend_hash: "ab".repeat(32),
    payee_hash: "cd".repeat(32),
    amount_cents: 8000,
    recorded_at: "2027-01-01T15:00:00.000Z",
    tx_hash: null,
    stellar_expert_url: null,
  }],
  note: "Cada gasto del agente queda ligado a su hash. El reporte no incluye nombres ni teléfonos.",
};

const esStatus = statusParagraphs(status, translator("es")).join("\n");
const enStatus = statusParagraphs(status, translator("en")).join("\n");
const esPropose = proposeParagraphs(status, translator("es")).join("\n");
const enPropose = proposeParagraphs(status, translator("en")).join("\n");
const esReport = reportParagraphs(report, translator("es")).join("\n");
const enReport = reportParagraphs(report, translator("en")).join("\n");

for (const text of [esStatus, enStatus, esPropose, enPropose, esReport, enReport]) {
  assert.doesNotMatch(text, /cli_note|cli_ready|token_id|treasury_identity|agent_identity|spawn stellar|ENOENT/);
  assert.doesNotMatch(text, /^\s*\{/);
  assert.doesNotMatch(text, /null/);
}

assert.equal(esPropose, [
  "El reabasto sugerido es de $80.00 MXN.",
  "Cada pago puede ser de hasta $500.00 MXN. Si pasa de $100.00 MXN, el comercio tiene que aprobarlo.",
].join("\n"));
assert.equal(enPropose, [
  "The suggested restock is $80.00 MXN.",
  "Each payment can be up to $500.00 MXN. Above $100.00 MXN, the merchant has to approve it.",
].join("\n"));
assert.match(esStatus, /El reabasto sugerido es de \$80\.00 MXN/);
assert.match(esStatus, /Hay un pago abierto de \$80\.00 MXN a supplier-test. Estado: propuesto/);
assert.match(enStatus, /The suggested restock is \$80\.00 MXN/);
assert.match(enStatus, /There is an open payment of \$80\.00 MXN to supplier-test. Status: proposed/);
assert.match(esReport, /Pago de \$80\.00 MXN a supplier-test. Estado: propuesto/);
assert.match(esReport, /Gasto de \$80\.00 MXN registrado/);
assert.match(enReport, /Payment of \$80\.00 MXN to supplier-test. Status: proposed/);
assert.match(enReport, /After 4 sales, restock supplies with supplier-test/);
assert.doesNotMatch(enReport, /Después de 4 ventas/);
assert.match(enReport, /Spend of \$80\.00 MXN recorded/);

const chispaJs = readFileSync(new URL("../public/chispa.js", import.meta.url), "utf8");
assert.doesNotMatch(chispaJs, /JSON\.stringify\(row/);
assert.doesNotMatch(chispaJs, /JSON\.stringify\(report/);
assert.match(chispaJs, /statusParagraphs/);
assert.match(chispaJs, /reportParagraphs/);
assert.match(chispaJs, /proposeParagraphs/);
assert.match(chispaJs, /showProposeResult/);
assert.doesNotMatch(chispaJs, /statusEl\.textContent = err\.message/);
assert.match(chispaJs, /looksLikeCliError/);

console.log("OK chispa-copy");
