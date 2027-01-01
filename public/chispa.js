import { apiError, langHeaders, lockLive, showEmpty, t } from "./i18n.js";
import { proposeParagraphs, renderParagraphs, reportParagraphs, statusParagraphs } from "./chispa-copy.js";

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
let showingPropose = false;

function token() {
  return document.getElementById("write-token")?.value || "";
}

function looksLikeCliError(message) {
  return /ENOENT|spawn |stellar-cli|cli_note|cli_ready|cli_failed/i.test(String(message || ""));
}

function merchantError(err) {
  const message = String(err?.message || "");
  if (!message || looksLikeCliError(message)) return t("error.request_failed");
  return message;
}

function showProposeResult(status, payment) {
  lastStatus = status;
  lastMessage = "";
  showingPropose = true;
  currentPaymentId = payment?.id || status.open_payment?.id || currentPaymentId;
  const lines = proposeParagraphs({
    amount_cents: payment?.amount_cents ?? status.restock_cents,
    restock_cents: status.restock_cents,
    max_pay_cents: status.max_pay_cents,
    approval_cents: status.approval_cents,
  }, t);
  lockLive(statusEl);
  statusEl.textContent = lines.join(" ") || t("chispa.canPropose", { sales: status.sales_settled });
  detailEl.hidden = true;
  lockLive(detailEl);
  renderParagraphs(detailEl, []);
}

function showStatus(row, message) {
  lastStatus = row;
  lastMessage = message || "";
  showingPropose = false;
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
    statusEl.textContent = merchantError(err);
  }
});

field("allowance")?.addEventListener("click", async () => {
  try {
    const row = await post("/api/chispa/allowance", {});
    await refresh(t("chispa.allowanceOk", { units: row.allowance_units, ledger: row.expiration_ledger }));
  } catch (err) {
    lockLive(statusEl);
    statusEl.textContent = merchantError(err);
  }
});

field("propose")?.addEventListener("click", async () => {
  try {
    const row = await post("/api/chispa/propose", {});
    currentPaymentId = row.id;
    const status = await get("/api/chispa/status");
    showProposeResult(status, row);
    const report = await get("/api/chispa/report");
    showReport(report);
  } catch (err) {
    lockLive(statusEl);
    if (lastStatus) {
      showProposeResult(lastStatus, lastStatus.open_payment);
      return;
    }
    statusEl.textContent = merchantError(err);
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
    statusEl.textContent = merchantError(err);
  }
});

field("approve")?.addEventListener("click", async () => {
  try {
    if (!currentPaymentId) throw new Error(t("chispa.noPending"));
    const row = await post("/api/chispa/approve", { payment_id: currentPaymentId });
    await refresh(t("chispa.approved", { hash: row.spend_hash || t("chispa.pending") }));
  } catch (err) {
    lockLive(statusEl);
    statusEl.textContent = merchantError(err);
  }
});

window.addEventListener("chispa-lang", () => {
  if (!token()) {
    if (lastStatus) showStatus(lastStatus, lastMessage);
    if (lastReport) showReport(lastReport);
    return;
  }
  if (showingPropose && lastStatus) {
    Promise.all([get("/api/chispa/status"), get("/api/chispa/report")])
      .then(([status, report]) => {
        showProposeResult(status, status.open_payment || lastStatus.open_payment);
        showReport(report);
      })
      .catch((err) => {
        lockLive(statusEl);
        statusEl.textContent = merchantError(err);
      });
    return;
  }
  refresh().catch((err) => {
    lockLive(statusEl);
    statusEl.textContent = merchantError(err);
  });
});
