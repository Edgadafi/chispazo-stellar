import { currentLang, itemName, langHeaders, lockLive, t } from "./i18n.js";

const statusEl = document.getElementById("status");
const amountEl = document.getElementById("amount");
const itemsEl = document.getElementById("items");
const expiryEl = document.getElementById("expiry");
const receiptEl = document.getElementById("receipt");
const expertEl = document.getElementById("expert");
const payBtn = document.getElementById("pay");
const verifyEl = document.getElementById("verify");

const receivableId = location.pathname.split("/").filter(Boolean)[1] || "";
const token = new URLSearchParams(location.search).get("t") || "";
let lastCharge = null;

function money(cents) {
  const locale = currentLang() === "en" ? "en-US" : "es-MX";
  return (cents / 100).toLocaleString(locale, { style: "currency", currency: "MXN" });
}

function setSteps(step) {
  for (const item of document.querySelectorAll("[data-steps] [data-step]")) {
    const n = Number(item.dataset.step);
    item.classList.toggle("on", n <= step);
    item.classList.toggle("current", n === step);
    if (n === step) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  }
}

function render(charge) {
  lastCharge = charge;
  lockLive(statusEl);
  amountEl.hidden = false;
  amountEl.textContent = money(charge.amount_cents);
  itemsEl.innerHTML = "";
  for (const item of charge.items) {
    const li = document.createElement("li");
    li.textContent = `${item.qty} × ${itemName(item.name)} — ${money(item.line_cents)}`;
    itemsEl.append(li);
  }
  const expires = new Date(charge.expires_at);
  const locale = currentLang() === "en" ? "en-US" : "es-MX";
  expiryEl.textContent = t("pay.expires", { when: expires.toLocaleString(locale) });
  if (charge.status === "paid") {
    statusEl.textContent = t("pay.paid");
    statusEl.className = "status-ok";
    payBtn.disabled = true;
    payBtn.hidden = true;
    setSteps(3);
    if (charge.receipt) {
      receiptEl.hidden = false;
      receiptEl.textContent = charge.receipt;
    }
  } else if (charge.status === "expired" || charge.expired) {
    statusEl.textContent = t("pay.expired");
    statusEl.className = "status-bad";
    payBtn.disabled = true;
    setSteps(2);
  } else {
    statusEl.textContent = t("pay.open");
    statusEl.className = "muted";
    payBtn.disabled = false;
    payBtn.hidden = false;
    setSteps(2);
  }
  if (verifyEl) {
    verifyEl.hidden = charge.status !== "paid";
    verifyEl.querySelector("a").href = `/verificar/${encodeURIComponent(receivableId)}`;
  }
  expertEl.innerHTML = "";
  if (charge.stellar_expert_url) {
    const link = document.createElement("a");
    link.href = charge.stellar_expert_url;
    link.textContent = t("pay.expert");
    link.rel = "noopener noreferrer";
    expertEl.append(link);
  }
}

async function load() {
  const res = await fetch(`/api/pagar/${encodeURIComponent(receivableId)}?t=${encodeURIComponent(token)}`, {
    headers: langHeaders(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    lockLive(statusEl);
    statusEl.textContent = t("pay.missing");
    statusEl.className = "status-bad";
    payBtn.disabled = true;
    setSteps(2);
    return;
  }
  render(data);
}

payBtn?.addEventListener("click", async () => {
  payBtn.disabled = true;
  lockLive(statusEl);
  statusEl.className = "muted";
  statusEl.textContent = t("pay.confirming");
  const res = await fetch(`/api/pagar/${encodeURIComponent(receivableId)}/simular?t=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: langHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({ t: token }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    statusEl.textContent = data.error === "charge_expired" ? t("pay.expiredShort") : t("pay.failed");
    statusEl.className = "status-bad";
    payBtn.disabled = data.error === "charge_expired";
    return;
  }
  render(data);
});

window.addEventListener("chispa-lang", () => {
  if (lastCharge) render(lastCharge);
  else if (statusEl?.dataset.i18nLock === "1") statusEl.textContent = t("pay.missing");
});

await load();
setInterval(() => {
  if (!document.hidden && lastCharge?.status === "open") load().catch(() => undefined);
}, 5000);
