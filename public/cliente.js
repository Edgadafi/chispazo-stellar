const view = document.querySelector("[role='tabpanel'][data-view='cliente']")
  || document.querySelector("main[data-view='cliente']")
  || document;
function field(name) {
  return view.querySelector(`[data-field="${name}"]`) || document.getElementById(name);
}

const thread = field("thread");
const form = field("composer");
const input = field("text");
let sessionId = sessionStorage.getItem("chispa_session") || "";
let after = 0;
let seen = new Set();

function addBubble(text, who, imageUrl) {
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
  if (imageUrl) {
    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = "Código QR del cobro";
    bubble.append(img);
  }
  thread.append(bubble);
  thread.scrollTop = thread.scrollHeight;
}

async function ensureSession() {
  const res = await fetch("/api/cliente/sesion", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(sessionId ? { session_id: sessionId } : {}),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "session_failed");
  sessionId = data.session_id;
  sessionStorage.setItem("chispa_session", sessionId);
}

async function poll() {
  if (!sessionId) return;
  const res = await fetch(`/api/cliente/mensajes?session_id=${encodeURIComponent(sessionId)}&after=${after}`);
  const data = await res.json();
  if (!res.ok) return;
  for (const row of data.messages || []) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    after = Math.max(after, row.id);
    for (const part of row.message.parts || []) {
      if (part.type === "text") addBubble(part.text, "bot");
      if (part.type === "image") addBubble(part.caption || "QR de cobro", "bot", part.url);
    }
  }
}

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  addBubble(text, "me");
  input.value = "";
  const res = await fetch("/api/cliente/mensaje", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      session_id: sessionId,
      message_id: `web_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      text,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) addBubble(data.error || "No se pudo enviar", "bot");
  await poll();
});

await ensureSession();
addBubble("Escribe menú para ver el catálogo.", "bot");
setInterval(() => {
  poll().catch(() => undefined);
}, 1500);
