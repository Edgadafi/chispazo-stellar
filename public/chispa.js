const statusEl = document.getElementById("status");
const detailEl = document.getElementById("detail");
const reportEl = document.getElementById("report");
let currentPaymentId = "";

function token() {
  return document.getElementById("write-token")?.value || "";
}

function showStatus(row, message) {
  currentPaymentId = row.open_payment?.id || currentPaymentId;
  statusEl.textContent = message || (row.can_propose
    ? `Hay ${row.sales_settled} ventas liquidadas. ChIspA puede proponer el reabasto.`
    : `Hay ${row.sales_settled} ventas liquidadas. Hacen falta ${row.min_sales} para proponer.`);
  detailEl.hidden = false;
  detailEl.textContent = JSON.stringify(row, null, 2);
}

async function get(path) {
  const res = await fetch(path, { headers: { authorization: `Bearer ${token()}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "request_failed");
  return data;
}

async function post(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token()}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "request_failed");
  return data;
}

async function refresh(message) {
  const status = await get("/api/chispa/status");
  showStatus(status, message);
  const report = await get("/api/chispa/report");
  reportEl.textContent = JSON.stringify(report, null, 2);
}

document.getElementById("refresh")?.addEventListener("click", async () => {
  try {
    await refresh();
  } catch (err) {
    statusEl.textContent = err.message;
  }
});

document.getElementById("allowance")?.addEventListener("click", async () => {
  try {
    const row = await post("/api/chispa/allowance", {});
    await refresh(`Allowance vigente: ${row.allowance_units} unidades, vence en el ledger ${row.expiration_ledger}.`);
  } catch (err) {
    statusEl.textContent = err.message;
  }
});

document.getElementById("propose")?.addEventListener("click", async () => {
  try {
    const row = await post("/api/chispa/propose", {});
    currentPaymentId = row.id;
    await refresh(row.reason);
  } catch (err) {
    statusEl.textContent = err.message;
  }
});

document.getElementById("pay")?.addEventListener("click", async () => {
  try {
    if (!currentPaymentId) throw new Error("Primero propone el reabasto.");
    const row = await post("/api/chispa/pay", { payment_id: currentPaymentId });
    await refresh(row.needs_approval
      ? "El pago grande quedó preparado y espera aprobación del comercio."
      : `Pago enviado. Hash del gasto: ${row.spend_hash || "pendiente"}.`);
  } catch (err) {
    statusEl.textContent = err.message;
  }
});

document.getElementById("approve")?.addEventListener("click", async () => {
  try {
    if (!currentPaymentId) throw new Error("No hay un pago pendiente.");
    const row = await post("/api/chispa/approve", { payment_id: currentPaymentId });
    await refresh(`Pago aprobado. Hash del gasto: ${row.spend_hash || "pendiente"}.`);
  } catch (err) {
    statusEl.textContent = err.message;
  }
});
