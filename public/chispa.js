import { apiError, langHeaders, lockLive, showEmpty, t } from "./i18n.js";
import { renderParagraphs, reportParagraphs, statusParagraphs } from "./chispa-copy.js";

const view = document.querySelector("[role='tabpanel'][data-view='chispa']")
  || document.querySelector("main[data-view='chispa']")
  || document;
function field(name) {
  return view.querySelector(`[data-field="${name}"]`) || document.getElementById(name);
}

const statusEl = field("status");
const detailEl = field("detail");
const reportEl = field("report");
let currentPaymentId = "";
let lastStatus = null;
let lastReport = null;
let lastMessage = "";

function token() {
  return document.getElementById("write-token")?.value || "";
}

function showStatus(row, message) {
  lastStatus = row;
  lastMessage = message || "";
  currentPaymentId = row.open_payment?.id || currentPaymentId;
  lockLive(statusEl);
  statusEl.textContent = message || (row.can_propose
    ? t("chispa.canPropose", { sales: row.sales_settled })
    : t("chispa.needSales", { sales: row.sales_settled, min: row.min_sales }));
  const lines = statusParagraphs(row, t);
  detailEl.hidden = lines.length === 0;
  lockLive(detailEl);
  renderParagraphs(detailEl, lines);
}

function showReport(report) {
  lastReport = report;
  const lines = reportParagraphs(report, t);
  if (lines.length === 0) {
    showEmpty(reportEl, "chispa.reportEmpty");
    return;
  }
  reportEl.classList.remove("empty-state");
  lockLive(reportEl);
  renderParagraphs(reportEl, lines);
}

async function get(path) {
  const res = await fetch(path, { headers: langHeaders({ authorization: `Bearer ${token()}` }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(apiError(data.error, "error.request_failed"));
  return data;
}

async function post(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: langHeaders({
      "content-type": "application/json",
      authorization: `Bearer ${token()}`,
    }),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(apiError(data.error, "error.request_failed"));
  return data;
}

async function refresh(message) {
  const status = await get("/api/chispa/status");
  showStatus(status, message);
  const report = await get("/api/chispa/report");
  showReport(report);
}

field("refresh")?.addEventListener("click", async () => {
  try {
    await refresh();
  } catch (err) {
    lockLive(statusEl);
    statusEl.textContent = err.message;
  }
});

field("allowance")?.addEventListener("click", async () => {
  try {
    const row = await post("/api/chispa/allowance", {});
    await refresh(t("chispa.allowanceOk", { units: row.allowance_units, ledger: row.expiration_ledger }));
  } catch (err) {
    lockLive(statusEl);
    statusEl.textContent = err.message;
  }
});

field("propose")?.addEventListener("click", async () => {
  try {
    const row = await post("/api/chispa/propose", {});
    currentPaymentId = row.id;
    await refresh(row.reason);
  } catch (err) {
    lockLive(statusEl);
    statusEl.textContent = err.message;
  }
});

field("pay")?.addEventListener("click", async () => {
  try {
    if (!currentPaymentId) throw new Error(t("chispa.needPropose"));
    const row = await post("/api/chispa/pay", { payment_id: currentPaymentId });
    await refresh(row.needs_approval
      ? t("chispa.awaiting")
      : t("chispa.paid", { hash: row.spend_hash || t("chispa.pending") }));
  } catch (err) {
    lockLive(statusEl);
    statusEl.textContent = err.message;
  }
});

field("approve")?.addEventListener("click", async () => {
  try {
    if (!currentPaymentId) throw new Error(t("chispa.noPending"));
    const row = await post("/api/chispa/approve", { payment_id: currentPaymentId });
    await refresh(t("chispa.approved", { hash: row.spend_hash || t("chispa.pending") }));
  } catch (err) {
    lockLive(statusEl);
    statusEl.textContent = err.message;
  }
});

window.addEventListener("chispa-lang", () => {
  if (!token()) {
    if (lastStatus) showStatus(lastStatus, lastMessage);
    if (lastReport) showReport(lastReport);
    return;
  }
  refresh().catch((err) => {
    lockLive(statusEl);
    statusEl.textContent = err.message;
  });
});
