const statusEl = document.getElementById("status");
const amountEl = document.getElementById("amount");
const receiptEl = document.getElementById("receipt");
const hashesEl = document.getElementById("hashes");
const noteEl = document.getElementById("note");
const pdfEl = document.getElementById("pdf");
const expertEl = document.getElementById("expert");

const id = location.pathname.split("/").filter(Boolean).pop() || "";

function money(cents) {
  return (Number(cents) / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN" });
}

async function load() {
  const res = await fetch(`/api/verificar/${encodeURIComponent(id)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    statusEl.textContent = data.note || "No se encontró el recibo.";
    statusEl.className = "status-bad";
    return;
  }
  statusEl.textContent = data.verified ? "Recibo verificado." : "El recibo no coincide.";
  statusEl.className = data.verified ? "status-ok" : "status-bad";
  if (data.amount_cents != null) {
    amountEl.hidden = false;
    amountEl.textContent = money(data.amount_cents);
  }
  if (data.receipt_text) {
    receiptEl.hidden = false;
    receiptEl.textContent = data.receipt_text;
  }
  hashesEl.textContent = [
    data.recomputed_hash ? `Hash recalculado: ${data.recomputed_hash}` : "",
    data.local_hash ? `Hash local: ${data.local_hash}` : "",
    data.chain_hash ? `Hash del contrato: ${data.chain_hash}` : `Cadena: ${data.chain_status}`,
  ].filter(Boolean).join("\n");
  noteEl.textContent = data.note || "";
  if (pdfEl) {
    pdfEl.hidden = false;
    pdfEl.href = `/api/verificar/${encodeURIComponent(id)}.pdf`;
  }
  if (data.stellar_expert_url) {
    const link = document.createElement("a");
    link.href = data.stellar_expert_url;
    link.rel = "noopener noreferrer";
    link.textContent = "Ver en Stellar Expert";
    expertEl.replaceChildren(link);
  }
}

load().catch(() => {
  statusEl.textContent = "No se pudo verificar el recibo.";
  statusEl.className = "status-bad";
});
