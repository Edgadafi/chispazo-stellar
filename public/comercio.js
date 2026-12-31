import { apiError, langHeaders, lockLive, t } from "./i18n.js";

const view = document.querySelector("[role='tabpanel'][data-view='comercio']")
  || document.querySelector("main[data-view='comercio']")
  || document;
function field(name) {
  return view.querySelector(`[data-field="${name}"]`) || document.getElementById(name);
}

const thread = field("thread");
const form = field("composer");
const input = field("text");
const reportEl = field("report");
const invoiceEl = field("invoice");
let sessionId = sessionStorage.getItem("chispa_merchant_session") || "";
let after = 0;
const seen = new Set();

function token() {
  return document.getElementById("write-token")?.value || "";
}

function authHeaders(json = false) {
  const headers = langHeaders({ authorization: `Bearer ${token()}` });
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
  if (!res.ok) throw new Error(apiError(data.error, "error.session_failed"));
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
        link.textContent = part.filename || t("merchant.download");
        addBubble(part.caption || t("merchant.document"), "bot", link);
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
    if (!res.ok) addBubble(apiError(data.error, "customer.sendFail"), "bot");
    await poll();
  } catch (err) {
    addBubble(err instanceof Error ? err.message : t("customer.sendFail"), "bot");
  }
});

function periodQuery() {
  const from = field("from")?.value || "";
  const to = field("to")?.value || "";
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const query = params.toString();
  return query ? `?${query}` : "";
}

field("load-report")?.addEventListener("click", async () => {
  try {
    const res = await fetch(`/api/comercio/reporte${periodQuery()}`, { headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(apiError(data.error, "error.report_failed")), { code: data.error || "report_failed" });
    lockLive(reportEl);
    delete reportEl.dataset.errorCode;
    reportEl.textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    lockLive(reportEl);
    reportEl.dataset.errorCode = err && err.code ? err.code : "report_failed";
    reportEl.textContent = apiError(reportEl.dataset.errorCode, "error.report_failed");
  }
});

field("download-csv")?.addEventListener("click", async () => {
  try {
    const res = await fetch(`/api/comercio/reporte.csv${periodQuery()}`, { headers: authHeaders() });
    if (!res.ok) throw Object.assign(new Error(t("error.csv_failed")), { code: "csv_failed" });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "reporte-chispa.csv";
    link.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    lockLive(reportEl);
    reportEl.dataset.errorCode = err && err.code ? err.code : "csv_failed";
    reportEl.textContent = apiError(reportEl.dataset.errorCode, "error.csv_failed");
  }
});

async function loadFiscal() {
  const res = await fetch("/api/comercio/fiscal", { headers: authHeaders() });
  if (!res.ok) return;
  const data = await res.json();
  const issuer = field("issuer-rfc");
  const customer = field("customer-rfc");
  if (issuer) issuer.value = data.issuer_rfc || "";
  if (customer) customer.value = data.customer_rfc || "";
}

field("save-fiscal")?.addEventListener("click", async () => {
  try {
    const res = await fetch("/api/comercio/fiscal", {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({
        issuer_rfc: field("issuer-rfc")?.value || "",
        customer_rfc: field("customer-rfc")?.value || "",
      }),
    });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(apiError(data.error, "error.fiscal_failed")), { code: data.error || "fiscal_failed" });
    lockLive(invoiceEl);
    delete invoiceEl.dataset.errorCode;
    invoiceEl.dataset.liveKey = "merchant.fiscalSaved";
    invoiceEl.textContent = t("merchant.fiscalSaved");
  } catch (err) {
    lockLive(invoiceEl);
    delete invoiceEl.dataset.liveKey;
    invoiceEl.dataset.errorCode = err && err.code ? err.code : "fiscal_failed";
    invoiceEl.textContent = apiError(invoiceEl.dataset.errorCode, "error.fiscal_failed");
  }
});

field("preview-invoice")?.addEventListener("click", async () => {
  try {
    const receivableId = field("invoice-id")?.value.trim() || "";
    const res = await fetch("/api/comercio/facturar", {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({ receivable_id: receivableId }),
    });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(apiError(data.error, "error.invoice_failed")), { code: data.error || "invoice_failed" });
    lockLive(invoiceEl);
    delete invoiceEl.dataset.liveKey;
    delete invoiceEl.dataset.errorCode;
    invoiceEl.textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    lockLive(invoiceEl);
    delete invoiceEl.dataset.liveKey;
    invoiceEl.dataset.errorCode = err && err.code ? err.code : "invoice_failed";
    invoiceEl.textContent = apiError(invoiceEl.dataset.errorCode, "error.invoice_failed");
  }
});

field("confirm-invoice")?.addEventListener("click", async () => {
  try {
    const receivableId = field("invoice-id")?.value.trim() || "";
    const res = await fetch("/api/comercio/confirmar", {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({ receivable_id: receivableId }),
    });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(apiError(data.error, "error.invoice_failed")), { code: data.error || "invoice_failed" });
    lockLive(invoiceEl);
    delete invoiceEl.dataset.liveKey;
    delete invoiceEl.dataset.errorCode;
    invoiceEl.textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    lockLive(invoiceEl);
    delete invoiceEl.dataset.liveKey;
    invoiceEl.dataset.errorCode = err && err.code ? err.code : "invoice_failed";
    invoiceEl.textContent = apiError(invoiceEl.dataset.errorCode, "error.invoice_failed");
  }
});

window.addEventListener("chispa-lang", () => {
  if (invoiceEl?.dataset.liveKey) invoiceEl.textContent = t(invoiceEl.dataset.liveKey);
  if (invoiceEl?.dataset.errorCode) invoiceEl.textContent = apiError(invoiceEl.dataset.errorCode, "error.invoice_failed");
  if (reportEl?.dataset.errorCode) reportEl.textContent = apiError(reportEl.dataset.errorCode, "error.report_failed");
});

document.getElementById("write-token")?.addEventListener("change", () => {
  loadFiscal().catch(() => undefined);
});
document.getElementById("write-token")?.addEventListener("input", () => {
  if (token().length >= 16) loadFiscal().catch(() => undefined);
});
