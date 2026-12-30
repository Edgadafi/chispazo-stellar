import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-bot-")), "bot.sqlite");
process.env.CHISPAZO_CHARGE_TTL_SECONDS = "2";
process.env.WHATSAPP_TOKEN = "";
process.env.WHATSAPP_PHONE_NUMBER_ID = "";
process.env.WHATSAPP_APP_SECRET = "";
process.env.WHATSAPP_VERIFY_TOKEN = "";
process.env.OPENAI_API_KEY = "";
process.env.CHISPAZO_AI_API_KEY = "";

const { configureWriteAuth } = await import("../server/auth.js");
const { openDb, closeDb } = await import("../server/db.js");
const { handle } = await import("../server/index.js");
const { parseCommand } = await import("../server/bots/customer.js");
const { priceCart } = await import("../server/orders.js");
const {
  parseWhatsAppPayload,
  verifyWebhookSignature,
  whatsappConfig,
} = await import("../server/channels/whatsapp.js");
const { getReceivable } = await import("../server/flow.js");

openDb(process.env.CHISPAZO_DB_PATH);
const auth = configureWriteAuth("127.0.0.1");

assert.equal(whatsappConfig().mode, "demo");
assert.deepEqual(parseCommand("menú"), { kind: "menu" });
assert.deepEqual(parseCommand("2x2"), { kind: "add", sku: "concha", qty: 2 });
assert.equal(priceCart([{ sku: "cafe", qty: 1 }, { sku: "concha", qty: 2 }]).total_cents, 7100);

const waPayload = {
  entry: [{
    changes: [{
      value: {
        messages: [{ id: "wamid.1", from: "5215511111111", type: "text", text: { body: "menu" } }],
      },
    }],
  }],
};
assert.equal(parseWhatsAppPayload(waPayload)[0]?.text, "menu");

process.env.WHATSAPP_TOKEN = "token";
process.env.WHATSAPP_PHONE_NUMBER_ID = "123";
process.env.WHATSAPP_APP_SECRET = "app-secret";
process.env.WHATSAPP_VERIFY_TOKEN = "verify-me";
assert.equal(whatsappConfig().mode, "cloud");
const raw = Buffer.from(JSON.stringify(waPayload));
const good = "sha256=" + createHmac("sha256", "app-secret").update(raw).digest("hex");
assert.equal(verifyWebhookSignature(raw, good), true);
assert.equal(verifyWebhookSignature(raw, "sha256=00"), false);
process.env.WHATSAPP_TOKEN = "";
process.env.WHATSAPP_PHONE_NUMBER_ID = "";
process.env.WHATSAPP_APP_SECRET = "";
process.env.WHATSAPP_VERIFY_TOKEN = "";

const server = createServer((req, res) => {
  handle(req, res).catch(() => {
    res.writeHead(500);
    res.end();
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") throw new Error("listen_failed");
const base = `http://127.0.0.1:${address.port}`;

const health = await fetch(`${base}/health`);
assert.equal((await health.json() as { whatsapp: string }).whatsapp, "demo");

const denied = await fetch(`${base}/api/stellar/receivables`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ merchant_ref: "local_demo", amount_cents: 10000 }),
});
assert.equal(denied.status, 401);

const sessionRes = await fetch(`${base}/api/cliente/sesion`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: "{}",
});
assert.equal(sessionRes.status, 200);
const session = await sessionRes.json() as { session_id: string };

async function say(text: string, messageId: string) {
  const res = await fetch(`${base}/api/cliente/mensaje`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ session_id: session.session_id, message_id: messageId, text }),
  });
  return { status: res.status, body: await res.json() as { duplicate?: boolean; replies?: { parts: Array<{ type: string; text?: string; url?: string }> } } };
}

const menu = await say("menu", "m1");
assert.equal(menu.status, 200);
assert.match(menu.body.replies?.parts[0]?.text || "", /Café de olla/);

const dup = await say("menu", "m1");
assert.equal(dup.body.duplicate, true);

await say("1", "m2");
await say("2x2", "m3");
const cart = await say("carrito", "m4");
assert.match(cart.body.replies?.parts[0]?.text || "", /Total/);
assert.match(cart.body.replies?.parts[0]?.text || "", /\$71\.00/);

const paidIntent = await say("pagar", "m5");
const textPart = paidIntent.body.replies?.parts.find((part) => part.type === "text")?.text || "";
const imagePart = paidIntent.body.replies?.parts.find((part) => part.type === "image");
assert.match(textPart, /\/pagar\/rx_/);
assert.ok(imagePart?.url?.includes("/qr.png"));
const link = textPart.split("\n").find((line) => line.includes("/pagar/")) || "";
const payUrl = new URL(link);
const receivableId = payUrl.pathname.split("/").pop() || "";
const token = payUrl.searchParams.get("t") || "";

const chargeRes = await fetch(`${base}/api/pagar/${receivableId}?t=${encodeURIComponent(token)}`);
assert.equal(chargeRes.status, 200);
const charge = await chargeRes.json() as { amount_cents: number; status: string; items: unknown[] };
assert.equal(charge.amount_cents, 7100);
assert.equal(charge.status, "open");

const qr = await fetch(`${base}/api/pagar/${receivableId}/qr.png?t=${encodeURIComponent(token)}`);
assert.equal(qr.status, 200);
assert.equal(qr.headers.get("content-type"), "image/png");

const stolen = await fetch(`${base}/api/pagar/${receivableId}?t=deadbeef`);
assert.equal(stolen.status, 404);

const sim = await fetch(`${base}/api/pagar/${receivableId}/simular?t=${encodeURIComponent(token)}`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ t: token, amount_cents: 1 }),
});
assert.equal(sim.status, 200);
const paid = await sim.json() as { status: string; amount_cents: number; receipt: string };
assert.equal(paid.status, "paid");
assert.equal(paid.amount_cents, 7100);
assert.match(paid.receipt, /Recibo ChIspA/);

const receivable = getReceivable(receivableId);
assert.equal(receivable?.merchant_ref, "local_demo");
assert.equal(receivable?.amount_cents, 7100);
assert.equal(JSON.stringify(receivable).includes("52155"), false);

const outbox = await fetch(`${base}/api/cliente/mensajes?session_id=${session.session_id}&after=0`);
const messages = await outbox.json() as { messages: Array<{ message: { parts: Array<{ text?: string }> } }> };
const joined = messages.messages.flatMap((row) => row.message.parts.map((part) => part.text || "")).join("\n");
assert.match(joined, /Pago confirmado/);
assert.match(joined, /Recibo ChIspA/);

await say("1", "m6");
const second = await say("pagar", "m7");
const secondText = second.body.replies?.parts.find((part) => part.type === "text")?.text || "";
const secondLink = secondText.split("\n").find((line) => line.includes("/pagar/")) || "";
const secondUrl = new URL(secondLink);
await new Promise((resolve) => setTimeout(resolve, 2100));
const expired = await fetch(`${base}/api/pagar/${secondUrl.pathname.split("/").pop()}?t=${secondUrl.searchParams.get("t")}`);
const expiredBody = await expired.json() as { status: string };
assert.equal(expiredBody.status, "expired");
const expiredPay = await fetch(`${base}/api/pagar/${secondUrl.pathname.split("/").pop()}/simular?t=${secondUrl.searchParams.get("t")}`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: "{}",
});
assert.equal(expiredPay.status, 410);

const verifyDenied = await fetch(`${base}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=99`);
assert.equal(verifyDenied.status, 403);

process.env.WHATSAPP_TOKEN = "token";
process.env.WHATSAPP_PHONE_NUMBER_ID = "123";
process.env.WHATSAPP_APP_SECRET = "app-secret";
process.env.WHATSAPP_VERIFY_TOKEN = "verify-me";
const verifyOk = await fetch(`${base}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=99`);
assert.equal(verifyOk.status, 200);
assert.equal(await verifyOk.text(), "99");

const unsigned = await fetch(`${base}/webhooks/whatsapp`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(waPayload),
});
assert.equal(unsigned.status, 401);

assert.equal(auth.token.length > 0, true);

server.close();
closeDb();
console.log("OK customer-bot");
