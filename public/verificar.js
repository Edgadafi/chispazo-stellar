import { currentLang, langHeaders, lockLive, t } from "./i18n.js";

const statusEl = document.getElementById("status");
const amountEl = document.getElementById("amount");
const receiptEl = document.getElementById("receipt");
const hashesEl = document.getElementById("hashes");
const noteEl = document.getElementById("note");
const pdfEl = document.getElementById("pdf");
const expertEl = document.getElementById("expert");

const id = location.pathname.split("/").filter(Boolean).pop() || "";
let last = null;

function money(cents) {
  const locale = currentLang() === "en" ? "en-US" : "es-MX";
  return (Number(cents) / 100).toLocaleString(locale, { style: "currency", currency: "MXN" });
}

function render(data) {
  last = data;
  lockLive(statusEl);
  statusEl.textContent = data.verified ? t("verify.ok") : t("verify.bad");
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
    data.recomputed_hash ? t("verify.hashLocalRecalc", { hash: data.recomputed_hash }) : "",
    data.local_hash ? t("verify.hashLocal", { hash: data.local_hash }) : "",
    data.chain_hash ? t("verify.hashChain", { hash: data.chain_hash }) : t("verify.chain", { status: data.chain_status }),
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
    link.textContent = t("verify.expert");
    expertEl.replaceChildren(link);
  }
}

async function load() {
  const res = await fetch(`/api/verificar/${encodeURIComponent(id)}`, { headers: langHeaders() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    lockLive(statusEl);
    statusEl.textContent = data.note || t("verify.missing");
    statusEl.className = "status-bad";
    return;
  }
  render(data);
}

window.addEventListener("chispa-lang", () => {
  load().catch(() => {
    lockLive(statusEl);
    statusEl.textContent = t("verify.fail");
    statusEl.className = "status-bad";
  });
});

load().catch(() => {
  lockLive(statusEl);
  statusEl.textContent = t("verify.fail");
  statusEl.className = "status-bad";
});
