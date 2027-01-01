import { apiError, langHeaders, t } from "./i18n.js";

const view = document.querySelector("[role='tabpanel'][data-view='cliente']")
  || document.querySelector("main[data-view='cliente']")
  || document;
function field(name) {
  return view.querySelector(`[data-field="${name}"]`) || document.getElementById(name);
}

const thread = field("thread");
const form = field("composer");
const input = field("text");
const emptyEl = field("chat-empty") || document.getElementById("chat-empty");
let sessionId = sessionStorage.getItem("chispa_session") || "";
let after = 0;
let seen = new Set();

function setSteps(step) {
  for (const item of document.querySelectorAll("[data-steps] [data-step]")) {
    const n = Number(item.dataset.step);
    item.classList.toggle("on", n <= step);
    item.classList.toggle("current", n === step);
    if (n === step) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  }
}

function refreshSaleUi() {
  const text = thread?.textContent || "";
  let step = 1;
  if (/\/pagar\//.test(text) || thread?.querySelector("img")) step = 2;
  if (/Pago confirmado|Payment confirmed/.test(text)) step = 3;
  setSteps(step);
  if (emptyEl) emptyEl.hidden = Boolean(thread?.querySelector(".bubble"));
}

function addBubble(text, who, imageUrl, hello = false) {
  const bubble = document.createElement("div");
  bubble.className = `bubble ${who}`;
  if (hello) bubble.dataset.hello = "1";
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
  if (imageUrl) {
    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = t("customer.qrAlt");
    bubble.append(img);
  }
  thread.append(bubble);
  thread.scrollTop = thread.scrollHeight;
  refreshSaleUi();
}

async function ensureSession() {
  const res = await fetch("/api/cliente/sesion", {
    method: "POST",
    headers: langHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(sessionId ? { session_id: sessionId } : {}),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(apiError(data.error, "error.session_failed"));
  sessionId = data.session_id;
  sessionStorage.setItem("chispa_session", sessionId);
}

async function poll() {
  if (!sessionId) return;
  const res = await fetch(`/api/cliente/mensajes?session_id=${encodeURIComponent(sessionId)}&after=${after}`, {
    headers: langHeaders(),
  });
  const data = await res.json();
  if (!res.ok) return;
  for (const row of data.messages || []) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    after = Math.max(after, row.id);
    for (const part of row.message.parts || []) {
      if (part.type === "text") addBubble(part.text, "bot");
      if (part.type === "image") addBubble(part.caption || t("customer.qrCaption"), "bot", part.url);
    }
  }
}

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) {
    input?.setAttribute("aria-invalid", "true");
    input?.focus();
    return;
  }
  input?.removeAttribute("aria-invalid");
  addBubble(text, "me");
  input.value = "";
  const res = await fetch("/api/cliente/mensaje", {
    method: "POST",
    headers: langHeaders({ "content-type": "application/json" }),
    body: JSON.stringify({
      session_id: sessionId,
      message_id: `web_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      text,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) addBubble(apiError(data.error, "customer.sendFail"), "bot");
  await poll();
});

for (const chip of view.querySelectorAll("[data-send]")) {
  chip.addEventListener("click", () => {
    input.value = t(chip.dataset.send);
    form.requestSubmit();
  });
}

await ensureSession();
addBubble(t("customer.hello"), "bot", undefined, true);
refreshSaleUi();
window.addEventListener("chispa-lang", () => {
  const hello = thread?.querySelector("[data-hello]");
  if (hello) hello.textContent = t("customer.hello");
  refreshSaleUi();
});
setInterval(() => {
  if (!document.hidden) poll().catch(() => undefined);
}, 3000);
