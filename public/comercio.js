const thread = document.getElementById("thread");
const form = document.getElementById("composer");
const input = document.getElementById("text");
const reportEl = document.getElementById("report");
const invoiceEl = document.getElementById("invoice");
let sessionId = sessionStorage.getItem("chispa_merchant_session") || "";
let after = 0;
const seen = new Set();

function token() {
  return document.getElementById("write-token")?.value || "";
}

function authHeaders(json = false) {
  const headers = { authorization: `Bearer ${token()}` };
  if (json) headers["content-type"] = "application/json";
  return headers;
}

function addBubble(text, who, extra) {
  const bubble = document.createElement("div");
  bubble.className = `bubble ${who}`;
  const pattern = /(https?:\/\/[^\s]+)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) bubble.append(text.slice(last, start));
    const link = document.createElement("a");
    link.href = match[1];
    link.textContent = match[1];
    link.rel = "noopener noreferrer";
    bubble.append(link);
    last = start + match[1].length;
  }
  if (last < text.length) bubble.append(text.slice(last));
  if (extra) bubble.append(extra);
  thread.append(bubble);
  thread.scrollTop = thread.scrollHeight;
}

async function ensureSession() {
  const res = await fetch("/api/comercio/sesion", {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify(sessionId ? { session_id: sessionId } : {}),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "session_failed");
  sessionId = data.session_id;
  sessionStorage.setItem("chispa_merchant_session", sessionId);
}

async function poll() {
  if (!sessionId || !token()) return;
  const res = await fetch(`/api/comercio/mensajes?session_id=${encodeURIComponent(sessionId)}&after=${after}`, {
    headers: authHeaders(),
  });
  const data = await res.json();
  if (!res.ok) return;
  for (const row of data.messages || []) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    after = Math.max(after, row.id);
    for (const part of row.message.parts || []) {
      if (part.type === "text") addBubble(part.text, "bot");
      if (part.type === "document") {
        const link = document.createElement("a");
        link.href = part.url;
        link.textContent = part.filename || "Descargar";
        addBubble(part.caption || "Documento", "bot", link);
      }
    }
  }
}

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  try {
    await ensureSession();
    addBubble(text, "me");
    input.value = "";
    const res = await fetch("/api/comercio/mensaje", {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({
        session_id: sessionId,
        message_id: `web_${Date.now()}_${Math.random().toString(16).slice(2)}`,
        text,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) addBubble(data.error || "No se pudo enviar", "bot");
    await poll();
  } catch (err) {
    addBubble(err instanceof Error ? err.message : "No se pudo enviar", "bot");
  }
});

function periodQuery() {
  const from = document.getElementById("from")?.value || "";
  const to = document.getElementById("to")?.value || "";
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const query = params.toString();
  return query ? `?${query}` : "";
}

document.getElementById("load-report")?.addEventListener("click", async () => {
  try {
    const res = await fetch(`/api/comercio/reporte${periodQuery()}`, { headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "report_failed");
    reportEl.textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    reportEl.textContent = err instanceof Error ? err.message : "report_failed";
  }
});

document.getElementById("download-csv")?.addEventListener("click", async () => {
  try {
    const res = await fetch(`/api/comercio/reporte.csv${periodQuery()}`, { headers: authHeaders() });
    if (!res.ok) throw new Error("csv_failed");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "reporte-chispa.csv";
    link.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    reportEl.textContent = err instanceof Error ? err.message : "csv_failed";
  }
});

async function loadFiscal() {
  const res = await fetch("/api/comercio/fiscal", { headers: authHeaders() });
  if (!res.ok) return;
  const data = await res.json();
  const issuer = document.getElementById("issuer-rfc");
  const customer = document.getElementById("customer-rfc");
  if (issuer) issuer.value = data.issuer_rfc || "";
  if (customer) customer.value = data.customer_rfc || "";
}

document.getElementById("save-fiscal")?.addEventListener("click", async () => {
  try {
    const res = await fetch("/api/comercio/fiscal", {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({
        issuer_rfc: document.getElementById("issuer-rfc")?.value || "",
        customer_rfc: document.getElementById("customer-rfc")?.value || "",
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "fiscal_failed");
    invoiceEl.textContent = "Datos fiscales guardados en el servidor. No se publican en Stellar.";
  } catch (err) {
    invoiceEl.textContent = err instanceof Error ? err.message : "fiscal_failed";
  }
});

document.getElementById("preview-invoice")?.addEventListener("click", async () => {
  try {
    const receivableId = document.getElementById("invoice-id")?.value.trim() || "";
    const res = await fetch("/api/comercio/facturar", {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({ receivable_id: receivableId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "invoice_failed");
    invoiceEl.textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    invoiceEl.textContent = err instanceof Error ? err.message : "invoice_failed";
  }
});

document.getElementById("confirm-invoice")?.addEventListener("click", async () => {
  try {
    const receivableId = document.getElementById("invoice-id")?.value.trim() || "";
    const res = await fetch("/api/comercio/confirmar", {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({ receivable_id: receivableId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "invoice_failed");
    invoiceEl.textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    invoiceEl.textContent = err instanceof Error ? err.message : "invoice_failed";
  }
});

document.getElementById("write-token")?.addEventListener("change", () => {
  loadFiscal().catch(() => undefined);
});
document.getElementById("write-token")?.addEventListener("input", () => {
  if (token().length >= 16) loadFiscal().catch(() => undefined);
});
