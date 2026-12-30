const statusEl = document.getElementById("status");
const amountEl = document.getElementById("amount");
const itemsEl = document.getElementById("items");
const expiryEl = document.getElementById("expiry");
const receiptEl = document.getElementById("receipt");
const expertEl = document.getElementById("expert");
const payBtn = document.getElementById("pay");

const receivableId = location.pathname.split("/").filter(Boolean)[1] || "";
const token = new URLSearchParams(location.search).get("t") || "";

function money(cents) {
  return (cents / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN" });
}

function render(charge) {
  amountEl.hidden = false;
  amountEl.textContent = money(charge.amount_cents);
  itemsEl.innerHTML = "";
  for (const item of charge.items) {
    const li = document.createElement("li");
    li.textContent = `${item.qty} × ${item.name} — ${money(item.line_cents)}`;
    itemsEl.append(li);
  }
  const expires = new Date(charge.expires_at);
  expiryEl.textContent = `Vence ${expires.toLocaleString("es-MX")}`;
  if (charge.status === "paid") {
    statusEl.textContent = "Pago confirmado.";
    statusEl.className = "status-ok";
    payBtn.disabled = true;
    payBtn.hidden = true;
    if (charge.receipt) {
      receiptEl.hidden = false;
      receiptEl.textContent = charge.receipt;
    }
  } else if (charge.status === "expired" || charge.expired) {
    statusEl.textContent = "Este cobro venció. Pide uno nuevo en el chat.";
    statusEl.className = "status-bad";
    payBtn.disabled = true;
  } else {
    statusEl.textContent = "Cobro abierto. Revisa el total y simula el pago.";
    statusEl.className = "muted";
    payBtn.disabled = false;
    payBtn.hidden = false;
  }
  expertEl.innerHTML = "";
  if (charge.stellar_expert_url) {
    const link = document.createElement("a");
    link.href = charge.stellar_expert_url;
    link.textContent = "Ver registro en Stellar Expert Testnet";
    link.rel = "noopener noreferrer";
    expertEl.append(link);
  }
}

async function load() {
  const res = await fetch(`/api/pagar/${encodeURIComponent(receivableId)}?t=${encodeURIComponent(token)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    statusEl.textContent = "No encontramos este cobro.";
    statusEl.className = "status-bad";
    payBtn.disabled = true;
    return;
  }
  render(data);
}

payBtn?.addEventListener("click", async () => {
  payBtn.disabled = true;
  statusEl.textContent = "Confirmando el pago simulado.";
  const res = await fetch(`/api/pagar/${encodeURIComponent(receivableId)}/simular?t=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ t: token }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    statusEl.textContent = data.error === "charge_expired" ? "Este cobro venció." : data.error || "No se pudo pagar.";
    statusEl.className = "status-bad";
    payBtn.disabled = data.error === "charge_expired";
    return;
  }
  render(data);
});

await load();
setInterval(() => {
  load().catch(() => undefined);
}, 4000);
