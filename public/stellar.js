const statusEl = document.getElementById("status");
const detailEl = document.getElementById("detail");
const expertEl = document.getElementById("expert");
let currentId = "";

function show(row) {
  currentId = row.id;
  statusEl.textContent = `Estado: ${row.status}`;
  detailEl.hidden = false;
  detailEl.textContent = JSON.stringify(
    {
      id: row.id,
      monto_centavos: row.amount_cents,
      pago: row.payment_ref,
      tesoreria_centavos: row.treasury_cents,
      reserva_fiscal_centavos: row.tax_cents,
      reserva_es_estimacion: row.tax_is_estimate,
      nota_fiscal: row.tax_note,
      merchant_hash: row.merchant_hash,
      payment_hash: row.payment_hash,
      receipt_hash: row.receipt_hash,
      operaciones: row.operations,
      cotizacion: row.quote,
      etherfuse: row.etherfuse_mode,
      nota_etherfuse: row.etherfuse_note,
      hash: row.audit_hash,
      emitida: row.issued_at,
      liquidada: row.settled_at,
      cadena: row.chain_note,
    },
    null,
    2,
  );
  if (row.stellar_expert_url) {
    expertEl.innerHTML = "";
    const link = document.createElement("a");
    link.href = row.stellar_expert_url;
    link.textContent = row.operations?.length
      ? "Ver última operación en Stellar Expert Testnet"
      : "Ver contrato en Stellar Expert Testnet";
    link.rel = "noopener noreferrer";
    expertEl.append(link);
  } else {
    expertEl.textContent = "Todavía no hay enlace a Stellar Expert: el contrato no está desplegado.";
  }
}

async function post(path, body) {
  const token = document.querySelector('meta[name="chispazo-write-token"]')?.content || "";
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "request_failed");
  return data;
}

document.getElementById("issue")?.addEventListener("click", async () => {
  try {
    const pesos = Number(document.getElementById("amount").value);
    const row = await post("/api/stellar/receivables", {
      merchant_ref: document.getElementById("merchant").value,
      amount_cents: Math.round(pesos * 100),
    });
    show(row);
  } catch (err) {
    statusEl.textContent = err.message;
  }
});

document.getElementById("pay")?.addEventListener("click", async () => {
  try {
    if (!currentId) throw new Error("Primero emite la cuenta por cobrar.");
    const pesos = Number(document.getElementById("amount").value);
    const row = await post("/api/stellar/simulate-pay", {
      receivable_id: currentId,
      payment_ref: document.getElementById("payref").value,
      paid_cents: Math.round(pesos * 100),
    });
    show(row);
  } catch (err) {
    statusEl.textContent = err.message;
  }
});

document.getElementById("alloc")?.addEventListener("click", async () => {
  try {
    if (!currentId) throw new Error("Primero liquida la cuenta por cobrar.");
    const row = await post("/api/stellar/allocate", { receivable_id: currentId });
    show(row);
  } catch (err) {
    statusEl.textContent = err.message;
  }
});
